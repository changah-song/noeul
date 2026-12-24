import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  MAX_CLOUD_BOOK_BYTES,
  downloadUserBook,
  endBookTransfer,
  fetchBookTransfer,
  getBookSourceFile,
  isCloudBookUser,
  sendBookFile,
  startBookTransfer,
} from './bookCloudSync';
import { isOwnLocalBook } from './cloudBookFiles';
import { extractBookCoverColors } from './bookCoverColors';
import { claimBookMarks, getBookMarks, hasBookMarks, sendBookMarks } from './bookMarksTransfer';
import { keepAwake } from './keepAwake';
import { isCurrentSyncGeneration } from './localOwnerCoordinator';

// Moving books to a new device.
//
// Book files stay on the device they were added on. When the reader asks to
// move, this device sends its book files to their account, where they are
// kept for a while (supabase/book_transfers.sql: 14 days), and the new device
// downloads them onto the shelf that already synced there. Bookmarks and
// notes go along (bookMarksTransfer.js). The run lives here, not in the sheet
// that shows it, so it goes on when the sheet closes.
//
// Every call takes the same context: { user, ownerId, generation, shelf },
// with `shelf` from useAppSetup (getBooks, pushBooks, pullBooks, updateBook).

// A 50 MB book on a slow connection.
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const KEEP_AWAKE_TAG = 'book-transfer';
const SENT_HERE_KEY = 'bookTransferSentHere.v1';

const IDLE = {
  ownerId: null,
  // null, 'sending' or 'getting'
  running: null,
  current: 0,
  total: 0,
  title: '',
  // How much of the whole run is done, 0 to 1.
  progress: 0,
  // The transfer as the server knows it (fetchBookTransfer), null until asked.
  status: null,
  // Whether this device is the one that sent the books (not one that
  // downloaded them), kept across launches.
  sentHere: false,
  // Whether there are bookmarks or notes here that can move.
  marksHere: false,
  // How the last run ended: { kind, moved, failed, marksFailed, leftOut: [titles] }
  result: null,
  // null, 'full' (no room in storage) or 'failed'
  error: null,
};

let state = IDLE;
let stopRequested = false;
let currentTask = null;
const listeners = new Set();

const set = (patch) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener(state));
};

export const getBookTransfer = () => state;

export const subscribeBookTransfer = (listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const canTransferBooks = ({ user, ownerId } = {}) => (
  isCloudBookUser(user) && ownerId === user.id
);

// This device's own books, newest first: if they don't all fit, the ones
// being read go.
export const booksToSend = (books, status) => (books ?? [])
  .filter((book) => isOwnLocalBook(book) && !(book.cloudId && status?.stored?.has(book.cloudId)))
  .sort((a, b) => (
    (Date.parse(b.lastOpenedAt ?? b.createdAt) || 0) - (Date.parse(a.lastOpenedAt ?? a.createdAt) || 0)
  ));

// Books waiting in the cloud whose file is not on this device.
export const booksToGet = (books, status) => (status?.active
  ? (books ?? []).filter((book) => (
    book?.cloudId && book.downloaded === false && status.stored.has(book.cloudId)
  ))
  : []);

const errorKind = (error) => (
  String(error?.message ?? '').includes('book_transfer_full') ? 'full' : 'failed'
);

const isStale = ({ generation }) => generation != null && !isCurrentSyncGeneration(generation);

const cloudContext = ({ user, ownerId, generation }) => ({ user, ownerId, generation });

// Another account's transfer is not this one's.
const takeOwner = (ownerId) => {
  if (state.ownerId !== ownerId) set({ ...IDLE, ownerId });
};

// Which side of the move this device was on last.
const rememberSentHere = (ownerId, sentHere) => {
  set({ sentHere });
  const saved = sentHere
    ? AsyncStorage.setItem(SENT_HERE_KEY, ownerId)
    : AsyncStorage.removeItem(SENT_HERE_KEY);
  saved.catch(() => {});
};

// Bookmarks and notes, the way this device moves (sendBookMarks or
// getBookMarks). Whether it worked.
const moveMarks = async (context, move) => {
  try {
    const moved = await move(context);
    if (move === sendBookMarks && moved && !isStale(context)) {
      set({ status: { ...state.status, marksAt: new Date().toISOString() } });
      if (!state.sentHere) rememberSentHere(context.ownerId, true);
    }
    return true;
  } catch (error) {
    console.warn('[bookTransfer] Could not move bookmarks and notes:', error?.message ?? error);
    return false;
  }
};

/**
 * Ask the account what is waiting, with `pull` bringing its shelf up to date
 * first (books added on the other device since). Resolves the status, or
 * null when it couldn't be read. While a transfer is open it also catches up
 * on bookmarks and notes: ones made on the old device since go up, and the
 * new one takes what is there.
 */
export const refreshBookTransfer = async (context, { pull = false } = {}) => {
  if (!canTransferBooks(context)) return null;
  if (state.running) return state.status;
  takeOwner(context.ownerId);
  try {
    if (pull) await context.shelf.pullBooks(cloudContext(context));
    const status = await fetchBookTransfer(cloudContext(context));
    const sentHere = await AsyncStorage.getItem(SENT_HERE_KEY).catch(() => null) === context.ownerId;
    const marksHere = await hasBookMarks(context).catch(() => false);
    if (isStale(context) || state.ownerId !== context.ownerId) return null;
    if (state.running) return status;
    set({ status, sentHere, marksHere, error: null });
    if (sentHere && !status.active) {
      rememberSentHere(context.ownerId, false);
    } else if (sentHere || status.marksAt) {
      const moved = await moveMarks(context, sentHere ? sendBookMarks : getBookMarks);
      if (moved && state.result?.marksFailed) set({ result: { ...state.result, marksFailed: false } });
    }
    return status;
  } catch (error) {
    console.warn('[bookTransfer] Could not read the transfer:', error?.message ?? error);
    if (state.ownerId === context.ownerId && !state.running) set({ error: 'failed' });
    return null;
  }
};

const run = async (context, kind, work) => {
  if (!canTransferBooks(context) || state.running) return null;
  takeOwner(context.ownerId);
  stopRequested = false;
  currentTask = null;
  set({ running: kind, current: 0, total: 0, title: '', progress: 0, result: null, error: null });
  keepAwake(KEEP_AWAKE_TAG, true);
  const result = { kind, moved: 0, failed: 0, marksFailed: false, leftOut: [] };
  let error = null;
  try {
    await work(result);
  } catch (runError) {
    console.warn('[bookTransfer] Run failed:', runError?.message ?? runError);
    error = errorKind(runError);
  }
  currentTask = null;
  keepAwake(KEEP_AWAKE_TAG, false);
  if (isStale(context)) {
    // Signed out or changed account meanwhile: nothing here is theirs.
    set(IDLE);
    return null;
  }
  set({ running: null, title: '', result: error ? null : result, error });
  return error ? null : result;
};

const shouldStop = (context) => stopRequested || isStale(context);

export const sendBooks = (context) => run(context, 'sending', async (result) => {
  const cloud = cloudContext(context);
  const started = await startBookTransfer(cloud);
  set({ status: started });
  await context.shelf.pushBooks(cloud);

  const books = booksToSend(context.shelf.getBooks(), started);
  // First: they are small, and go even when the run is stopped.
  result.marksFailed = !await moveMarks(context, sendBookMarks);
  let room = started.maxBytes - started.usedBytes;
  set({ total: books.length });

  for (let index = 0; index < books.length; index += 1) {
    if (shouldStop(context)) return;
    const book = books[index];
    set({ current: index + 1, title: book.title, progress: index / books.length });

    const file = await getBookSourceFile(book).catch(() => null);
    if (!file || file.size > MAX_CLOUD_BOOK_BYTES || file.size > room) {
      result.leftOut.push(book.title);
      continue;
    }
    if (!book.cloudId || !book.cloudFilePath) {
      result.failed += 1; // its row didn't go up just now
      continue;
    }
    try {
      const sent = await sendBookFile({
        ...cloud,
        book,
        file,
        onProgress: (fraction) => set({ progress: (index + fraction) / books.length }),
        onTask: (task) => {
          currentTask = task;
          if (shouldStop(context)) task.cancel();
        },
      });
      if (!sent) return;
      room -= file.size;
      result.moved += 1;
      if (!state.sentHere) rememberSentHere(context.ownerId, true);
      context.shelf.updateBook(book, { cloudFileStored: true });
      set({ status: { ...state.status, stored: new Set(state.status.stored).add(book.cloudId) } });
    } catch (error) {
      console.warn('[bookTransfer] Could not send a book:', error?.message ?? error);
      result.failed += 1;
    } finally {
      currentTask = null;
    }
  }
  set({ progress: 1 });
});

export const getBooks = (context) => run(context, 'getting', async (result) => {
  const cloud = cloudContext(context);
  await context.shelf.pullBooks(cloud);
  const status = await fetchBookTransfer(cloud);
  set({ status });

  result.marksFailed = Boolean(status.marksAt) && !await moveMarks(context, getBookMarks);

  const books = booksToGet(context.shelf.getBooks(), status);
  set({ total: books.length });

  for (let index = 0; index < books.length; index += 1) {
    if (shouldStop(context)) return;
    const { cloudId } = books[index];
    // As it is now: the reader may have added or removed it meanwhile.
    const book = context.shelf.getBooks().find((candidate) => candidate.cloudId === cloudId);
    set({ current: index + 1, title: books[index].title, progress: index / books.length });
    if (!book || book.downloaded !== false) continue;
    try {
      const local = await downloadUserBook({
        ...cloud,
        cloudBook: { ...book, cloudFileStored: true },
        timeoutMs: DOWNLOAD_TIMEOUT_MS,
      });
      const cover = local.cover ?? book.cover ?? null;
      const coverColors = cover
        ? await extractBookCoverColors({
          coverUri: cover,
          fallbackColor: book.coverAccentColor || book.coverColor,
          cacheKey: `download:${cloudId}`,
        }).catch(() => ({}))
        : {};
      if (isStale(context)) return;
      await claimBookMarks(context.ownerId, cloudId, local.uri);
      context.shelf.updateBook(book, {
        uri: local.uri,
        format: local.format,
        cover,
        originalCover: book.originalCover ?? cover,
        ...coverColors,
        cloudFileStored: true,
        preprocessed: false,
        preprocessing: false,
        downloaded: true,
        // Keeps the shelf in the order it was read in.
        lastOpenedAt: book.lastOpenedAt ?? book.cloudLastOpenedAt ?? null,
      });
      result.moved += 1;
      if (result.moved === 1) rememberSentHere(context.ownerId, false);
    } catch (error) {
      console.warn('[bookTransfer] Could not download a book:', error?.message ?? error);
      result.failed += 1;
    }
  }
  set({ progress: 1 });
});

// Stops after the book under way (an upload is cut short).
export const stopBookTransfer = () => {
  stopRequested = true;
  currentTask?.cancel();
};

export const isGettingBooks = () => state.running === 'getting';

// Delete the copies in the account now rather than when their time is up.
export const deleteTransferredCopies = async (context) => {
  if (!canTransferBooks(context) || state.running) return false;
  try {
    await endBookTransfer(cloudContext(context));
  } catch (error) {
    console.warn('[bookTransfer] Could not end the transfer:', error?.message ?? error);
    set({ error: 'failed' });
    return false;
  }
  context.shelf.getBooks()
    .filter((book) => book.cloudId && state.status?.stored?.has(book.cloudId))
    .forEach((book) => context.shelf.updateBook(book, { cloudFileStored: false }));
  set({ status: null, result: null, error: null });
  await refreshBookTransfer(context);
  return true;
};
