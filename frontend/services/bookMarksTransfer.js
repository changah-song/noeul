import { rebaseAppContainerUri } from './appContainerPaths';
import { fetchTransferMarks, saveTransferMarks } from './bookCloudSync';
import { getBookMarkRows, moveBookMarks, saveBookMarkRows } from './Database';
import { isPublicDomainBookUri } from './publicDomainBooks';
import { getLocalPath } from './publicLibraryService';

// Bookmarks, highlights and book notes on the way to a new device (see
// bookTransfer.js).
//
// They live on the device, filed under the book's file path, which is another
// one on the new device. So each travels with a key that means the same book
// everywhere: the cloud id of a book the reader added, or a library book's
// place in the library. The marks of an added book whose file isn't on the new
// device yet wait under a stand-in path, until claimBookMarks gives them to the
// file, whichever way it arrives.

const CLOUD = 'cloud:';
const LIBRARY = 'library:';
const BUILT_IN = 'built-in:';
const WAITING = 'waiting:';

export const bookKey = (book) => {
  if (!book) return null;
  if (isPublicDomainBookUri(book.uri)) return `${BUILT_IN}${book.uri}`;
  const libraryPath = book.publicLibrary ? book.publicLibraryStoragePath ?? book.storagePath : null;
  if (libraryPath) return `${LIBRARY}${libraryPath}`;
  return book.cloudId ? `${CLOUD}${book.cloudId}` : null;
};

const isHere = (book) => Boolean(book?.uri) && book.downloaded !== false;

const uriForKey = (key, books) => {
  const value = String(key ?? '');
  const book = books.find((candidate) => isHere(candidate) && bookKey(candidate) === value);
  if (book) return book.uri;
  if (value.startsWith(BUILT_IN)) return value.slice(BUILT_IN.length);
  // Where the library will put it.
  if (value.startsWith(LIBRARY)) return getLocalPath(value.slice(LIBRARY.length));
  return value.startsWith(CLOUD) ? `${WAITING}${value}` : null;
};

const cloudContext = ({ user, ownerId, generation }) => ({ user, ownerId, generation });

// This device's marks as they travel, by row id. Those of a book that means
// nothing on another device (a daily read) stay.
const marksToSend = async (context) => {
  const keys = new Map((context.shelf.getBooks() ?? [])
    .filter((book) => book?.uri)
    .map((book) => [rebaseAppContainerUri(book.uri), bookKey(book)]));
  const marks = {};
  (await getBookMarkRows(context.ownerId)).forEach(({ book_uri: uri, ...row }) => {
    const key = uri.startsWith(WAITING) ? uri.slice(WAITING.length) : keys.get(rebaseAppContainerUri(uri));
    if (key) marks[row.id] = { ...row, key };
  });
  return marks;
};

/** Whether this device has marks that can move. */
export const hasBookMarks = async (context) => (
  Object.values(await marksToSend(context)).some((mark) => !mark.deleted_at)
);

/** Send this device's marks. Resolves how many went. */
export const sendBookMarks = async (context) => {
  const marks = await marksToSend(context);
  const count = Object.keys(marks).length;
  if (count) await saveTransferMarks(cloudContext(context), marks);
  return count;
};

/** Bring the marks sent from the other device here. */
export const getBookMarks = async (context) => {
  const marks = await fetchTransferMarks(cloudContext(context));
  const books = context.shelf.getBooks() ?? [];
  const rows = Object.values(marks)
    .map(({ key, ...row }) => ({ ...row, book_uri: uriForKey(key, books) }))
    .filter((row) => row.book_uri);
  if (!rows.length) return 0;
  await saveBookMarkRows(context.ownerId, rows);
  // A row that came before its book's file did keeps the stand-in path.
  for (const book of context.shelf.getBooks() ?? []) {
    if (isHere(book) && book.cloudId) await claimBookMarks(context.ownerId, book.cloudId, book.uri);
  }
  return rows.length;
};

/** A book's file has arrived at `uri`: file the marks that waited for it. */
export const claimBookMarks = async (ownerId, cloudId, uri) => {
  if (!cloudId || !uri) return;
  try {
    await moveBookMarks(ownerId, `${WAITING}${CLOUD}${cloudId}`, uri);
  } catch (error) {
    console.warn('[bookMarksTransfer] Could not file the marks of a book:', error?.message ?? error);
  }
};
