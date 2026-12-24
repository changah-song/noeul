import * as FileSystem from 'expo-file-system/legacy';
import {
  assertCanUploadForOwner,
  isCurrentSyncGeneration,
} from './localOwnerCoordinator';
import { normalizeBookLanguage } from '../constants/languages';
import { makeOwnerDataDirectory } from './localDataScope';
import { resolveBookSourceUri } from './bookFiles';
import { SUPABASE_KEY, SUPABASE_URL, USER_BOOKS_BUCKET, supabase } from './supabase';

const FILE_TAG = '[bookCloudSync]';

// The largest book file kept in the cloud (the user-books bucket refuses
// bigger ones too). A bigger book stays on the device it was imported on.
export const MAX_CLOUD_BOOK_BYTES = 50 * 1024 * 1024;

// Books sync to the cloud only for an account: a guest can't sign in on
// another device, so a cloud copy would be of no use.
export const isCloudBookUser = (user) => Boolean(user?.id) && user?.is_anonymous !== true;

// The error a download gets when the book's file isn't kept in the cloud (it
// isn't among the reader's recently opened books).
export const BOOK_FILE_NOT_IN_CLOUD = 'BOOK_FILE_NOT_IN_CLOUD';
const BOOK_DOWNLOAD_TIMEOUT_MS = 45000;
const COVER_DOWNLOAD_TIMEOUT_MS = 10000;
const USER_BOOK_SELECT = `
  id,
  user_id,
  title,
  author,
  original_filename,
  file_path,
  file_url,
  cover_path,
  size_bytes,
  word_count,
  language,
  progress,
  location,
  native_position,
  uploaded_at,
  updated_at,
  deleted_at,
  file_stored,
  last_opened_at
`;

const getBooksDirectory = (ownerId) =>
  `${FileSystem.documentDirectory}${makeOwnerDataDirectory(ownerId)}cloud-books/`;

const createUuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
  const random = Math.floor(Math.random() * 16);
  const value = char === 'x' ? random : ((random & 0x3) | 0x8);
  return value.toString(16);
});

const sanitizeText = (value, fallback = '') => {
  const text = String(value || '').trim();
  return text || fallback;
};

const assertCloudWriteAllowed = ({ user, ownerId, generation }) => {
  assertCanUploadForOwner({ ownerId, user });
  if (generation != null && !isCurrentSyncGeneration(generation)) {
    throw new Error('Refusing cloud upload for stale sync generation');
  }

  return user.id;
};

const isMissingRpcError = (error, functionName) => {
  const message = String(error?.message ?? error?.details ?? '').toLowerCase();
  return error?.code === 'PGRST202'
    || error?.code === '42883'
    || message.includes(functionName.toLowerCase());
};

const sortBookRows = (rows) => [...(rows ?? [])].sort((a, b) => (
  new Date(b.updated_at ?? b.uploaded_at ?? 0) - new Date(a.updated_at ?? a.uploaded_at ?? 0)
));

const ensureBooksDirectory = async (ownerId) => {
  const booksDirectory = getBooksDirectory(ownerId);

  await FileSystem.makeDirectoryAsync(booksDirectory, { intermediates: true }).catch((error) => {
    if (!String(error?.message || '').toLowerCase().includes('already exists')) {
      throw error;
    }
  });

  return booksDirectory;
};

const withTimeout = (promise, timeoutMs, message) => new Promise((resolve, reject) => {
  const timeout = setTimeout(() => {
    reject(new Error(message));
  }, timeoutMs);

  promise
    .then(resolve)
    .catch(reject)
    .finally(() => clearTimeout(timeout));
});

const getContentTypeForUri = (uri, fallback = 'application/octet-stream') => {
  const value = String(uri || '').toLowerCase();
  if (value.startsWith('data:')) {
    const match = value.match(/^data:([^;,]+)/);
    return match?.[1] || fallback;
  }
  if (value.endsWith('.epub')) return 'application/epub+zip';
  if (value.endsWith('.pdf')) return 'application/pdf';
  if (value.endsWith('.png')) return 'image/png';
  if (value.endsWith('.webp')) return 'image/webp';
  if (value.endsWith('.jpg') || value.endsWith('.jpeg')) return 'image/jpeg';
  return fallback;
};

const inferBookFormat = (...values) => {
  const joined = values
    .map((value) => String(value || '').trim().toLowerCase())
    .filter(Boolean)
    .join(' ');

  if (joined.includes('application/pdf') || /\.pdf(?:\?|$|\s)/.test(joined)) {
    return 'pdf';
  }

  return 'epub';
};

const extensionForFormat = (format) => (format === 'pdf' ? 'pdf' : 'epub');

const contentTypeForBookFormat = (format) => (
  format === 'pdf' ? 'application/pdf' : 'application/epub+zip'
);

const base64ToArrayBuffer = (base64) => {
  const clean = String(base64 || '').replace(/\s/g, '');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let index = 0; index < alphabet.length; index += 1) {
    lookup[alphabet.charCodeAt(index)] = index;
  }

  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const byteLength = Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
  const bytes = new Uint8Array(byteLength);
  let buffer = 0;
  let bits = 0;
  let byteIndex = 0;

  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index];
    if (char === '=') {
      break;
    }

    buffer = (buffer << 6) | lookup[clean.charCodeAt(index)];
    bits += 6;

    if (bits >= 8) {
      bits -= 8;
      if (byteIndex < byteLength) {
        bytes[byteIndex] = (buffer >> bits) & 0xff;
        byteIndex += 1;
      }
    }
  }

  return bytes.buffer;
};

const readUriAsArrayBuffer = async (uri) => {
  const value = String(uri || '');

  if (value.startsWith('data:')) {
    const match = value.match(/^data:[^;,]+;base64,([\s\S]+)$/);
    if (!match) {
      throw new Error('Unsupported data URI format for upload');
    }

    return base64ToArrayBuffer(match[1]);
  }

  const base64 = await FileSystem.readAsStringAsync(value, {
    encoding: FileSystem.EncodingType.Base64,
  });

  return base64ToArrayBuffer(base64);
};

const uploadStorageObject = async ({ user, ownerId, generation, path, uri, contentType }) => {
  const body = await readUriAsArrayBuffer(uri);
  assertCloudWriteAllowed({ user, ownerId, generation });
  const { error } = await supabase.storage
    .from(USER_BOOKS_BUCKET)
    .upload(path, body, {
      contentType,
      upsert: true,
    });

  if (error) {
    throw error;
  }
};

const uploadCoverIfAvailable = async ({ user, ownerId, generation, cloudBookId, coverUri }) => {
  const cover = sanitizeText(coverUri);
  if (!cover || cover.startsWith('http:') || cover.startsWith('https:')) {
    return null;
  }

  const userId = assertCloudWriteAllowed({ user, ownerId, generation });
  const coverPath = `${userId}/${cloudBookId}/cover.jpg`;

  try {
    await uploadStorageObject({
      user,
      ownerId,
      generation,
      path: coverPath,
      uri: cover,
      contentType: getContentTypeForUri(cover, 'image/jpeg'),
    });
    return coverPath;
  } catch (error) {
    console.warn(`${FILE_TAG} cover upload failed`, error);
    return null;
  }
};

const normalizeLocation = (location) => {
  if (location == null) {
    return null;
  }
  return typeof location === 'string' ? location : JSON.stringify(location);
};

const getBookProgress = (book) => {
  const progress = Number(book?.progress);
  if (!Number.isFinite(progress)) {
    return 0;
  }
  return Math.min(Math.max(progress, 0), 1);
};

const getBookWordCount = (book) => {
  const wordCount = Number(
    book?.wordCount
    ?? book?.word_count
    ?? book?.totalWords
    ?? book?.total_words
    ?? book?.estimatedWordCount
    ?? book?.estimated_word_count
  );

  return Number.isFinite(wordCount) && wordCount > 0 ? Math.round(wordCount) : null;
};

const toUserBookRow = ({
  userId,
  cloudBookId,
  localBook,
  pickedAsset,
  filePath,
  coverPath,
  fileStored = true,
}) => ({
  id: cloudBookId,
  user_id: userId,
  title: sanitizeText(localBook?.title),
  author: sanitizeText(localBook?.author),
  original_filename: sanitizeText(
    pickedAsset?.name || localBook?.originalFilename || localBook?.title,
    null
  ),
  file_path: filePath,
  file_url: filePath,
  cover_path: coverPath,
  size_bytes: pickedAsset?.size ?? localBook?.size ?? null,
  word_count: getBookWordCount(localBook),
  language: localBook?.language ?? null,
  progress: getBookProgress(localBook),
  location: normalizeLocation(localBook?.location),
  native_position: localBook?.nativePosition ?? null,
  deleted_at: null,
  file_stored: fileStored,
  last_opened_at: localBook?.lastOpenedAt ?? null,
});

export const cloudBookToLocalBook = (cloudBook = {}, overrides = {}) => ({
  id: overrides.id || `cloud-${cloudBook.id ?? 'book'}`,
  cloudId: cloudBook.id ?? null,
  cloudOwnerId: cloudBook.user_id ?? null,
  cloudFilePath: cloudBook.file_path ?? cloudBook.file_url ?? null,
  cloudCoverPath: cloudBook.cover_path ?? null,
  cloudSyncedAt: cloudBook.updated_at ?? cloudBook.uploaded_at ?? null,
  cloudFileStored: cloudBook.file_stored !== false,
  cloudLastOpenedAt: cloudBook.last_opened_at ?? null,
  uri: overrides.uri ?? null,
  size: cloudBook.size_bytes ?? null,
  wordCount: getBookWordCount(cloudBook),
  title: sanitizeText(cloudBook.title),
  author: sanitizeText(cloudBook.author),
  originalTitle: sanitizeText(cloudBook.title),
  originalAuthor: sanitizeText(cloudBook.author),
  originalCover: overrides.cover ?? null,
  originalFilename: cloudBook.original_filename ?? null,
  cover: overrides.cover ?? null,
  location: cloudBook.location ?? null,
  nativePosition: cloudBook.native_position ?? null,
  progress: getBookProgress(cloudBook),
  language: cloudBook.language ?? null,
  format: overrides.format || inferBookFormat(
    cloudBook.format,
    cloudBook.original_filename,
    cloudBook.file_path,
    cloudBook.file_url
  ),
  preprocessed: overrides.preprocessed ?? false,
  preprocessing: false,
  downloaded: overrides.downloaded ?? false,
});

// Write the book's row (title, cover, progress) and, with includeFile, its
// file. Without the file the row is kept as "not stored": the shelf and the
// reading position still sync, and the file follows once the book is among
// the reader's recently opened ones (see cloudBookFiles.js).
export const uploadUserBook = async ({
  user,
  ownerId,
  generation,
  localBook,
  pickedAsset,
  includeFile = true,
} = {}) => {
  if (!isCloudBookUser(user)) {
    throw new Error('Guests do not keep books in the cloud');
  }
  const userId = assertCloudWriteAllowed({ user, ownerId, generation });

  const localUri = sanitizeText(pickedAsset?.uri || localBook?.uri);
  if (!localUri) {
    throw new Error('Cannot upload book without a local file URI');
  }

  const cloudBookId = localBook?.cloudId || createUuid();
  const format = inferBookFormat(localBook?.format, pickedAsset?.name, localUri, pickedAsset?.mimeType);
  const fileExtension = extensionForFormat(format);
  const filePath = localBook?.cloudFilePath || `${userId}/${cloudBookId}/book.${fileExtension}`;

  if (includeFile) {
    await uploadStorageObject({
      user,
      ownerId,
      generation,
      path: filePath,
      uri: localUri,
      contentType: getContentTypeForUri(localUri, contentTypeForBookFormat(format)),
    });
  }
  const coverPath = await uploadCoverIfAvailable({
    user,
    ownerId,
    generation,
    cloudBookId,
    coverUri: localBook?.cover,
  });

  const row = toUserBookRow({
    userId,
    cloudBookId,
    localBook,
    pickedAsset,
    filePath,
    coverPath: coverPath || localBook?.cloudCoverPath || null,
    fileStored: includeFile,
  });

  assertCloudWriteAllowed({ user, ownerId, generation });
  try {
    const { data, error } = await supabase.rpc('upsert_user_book_metadata', {
      book: row,
    });

    if (error) {
      throw error;
    }

    return data;
  } catch (error) {
    if (!isMissingRpcError(error, 'upsert_user_book_metadata')) {
      console.warn(`${FILE_TAG} uploadUserBook metadata upsert failed`, error);
      throw error;
    }
  }

  const { data, error } = await supabase
    .from('user_books')
    .upsert(row, { onConflict: 'user_id,file_path' })
    .select(USER_BOOK_SELECT)
    .single();

  if (error) {
    console.warn(`${FILE_TAG} uploadUserBook metadata upsert failed`, error);
    throw error;
  }

  return data;
};

export const updateUserBookMetadata = async ({ user, ownerId, generation, book } = {}) => {
  if (!book?.cloudId) {
    return null;
  }

  const userId = assertCloudWriteAllowed({ user, ownerId, generation });
  const coverPath = await uploadCoverIfAvailable({
    user,
    ownerId,
    generation,
    cloudBookId: book.cloudId,
    coverUri: book.cover,
  });
  const updatedAt = book.updatedAt || new Date().toISOString();
  const patch = {
    title: sanitizeText(book.title),
    author: sanitizeText(book.author),
    updated_at: updatedAt,
  };

  if (coverPath || Object.prototype.hasOwnProperty.call(book, 'cloudCoverPath')) {
    patch.cover_path = coverPath || book.cloudCoverPath || null;
  }

  const wordCount = getBookWordCount(book);
  if (wordCount != null) {
    patch.word_count = wordCount;
  }

  if (book.language != null) {
    patch.language = book.language;
  }

  try {
    assertCloudWriteAllowed({ user, ownerId, generation });
    const { data, error } = await supabase.rpc('upsert_user_book_metadata', {
      book: {
        id: book.cloudId,
        ...patch,
      },
    });

    if (error) {
      throw error;
    }

    return data;
  } catch (error) {
    if (!isMissingRpcError(error, 'upsert_user_book_metadata')) {
      console.warn(`${FILE_TAG} updateUserBookMetadata failed`, error);
      throw error;
    }
  }

  const { data, error } = await supabase
    .from('user_books')
    .update(patch)
    .eq('user_id', userId)
    .eq('id', book.cloudId)
    .select(USER_BOOK_SELECT)
    .single();

  if (error) {
    console.warn(`${FILE_TAG} updateUserBookMetadata failed`, error);
    throw error;
  }

  return data;
};

export const fetchUserBooks = async (userId, options = {}) => {
  if (!userId) {
    return [];
  }

  const targetLanguage = options?.targetLanguage ?? options?.language ?? null;
  const normalizedLanguage = targetLanguage != null ? normalizeBookLanguage(targetLanguage) : null;

  try {
    const { data, error } = await supabase.rpc('sync_user_books_pull', {
      target_language: normalizedLanguage,
      include_deleted: Boolean(options?.includeDeleted),
      updated_after: options?.updatedAfter ?? null,
    });

    if (error) {
      throw error;
    }

    return sortBookRows(Array.isArray(data?.books) ? data.books : []);
  } catch (error) {
    if (!isMissingRpcError(error, 'sync_user_books_pull')) {
      console.warn(`${FILE_TAG} fetchUserBooks failed`, error);
      throw error;
    }
  }

  let query = supabase
    .from('user_books')
    .select(USER_BOOK_SELECT)
    .eq('user_id', userId);

  if (!options?.includeDeleted) {
    query = query.is('deleted_at', null);
  }

  if (normalizedLanguage != null) {
    query = query.eq('language', normalizedLanguage);
  }

  const { data, error } = await query.order('updated_at', { ascending: false });

  if (error) {
    console.warn(`${FILE_TAG} fetchUserBooks failed`, error);
    throw error;
  }

  return data ?? [];
};

// downloadAsync saves an error page as if it were the file.
const assertDownloadSucceeded = async (result) => {
  if (result.status >= 400) {
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => {});
    throw new Error(`Book file download failed (HTTP ${result.status})`);
  }
  return result.uri;
};

const downloadStoragePath = async (storagePath, destinationUri, { timeoutMs = BOOK_DOWNLOAD_TIMEOUT_MS } = {}) => {
  if (/^https?:\/\//i.test(String(storagePath || ''))) {
    const result = await withTimeout(
      FileSystem.downloadAsync(storagePath, destinationUri),
      timeoutMs,
      'Timed out while downloading book file'
    );
    return assertDownloadSucceeded(result);
  }

  const { data, error } = await withTimeout(
    supabase.storage
      .from(USER_BOOKS_BUCKET)
      .createSignedUrl(storagePath, 60),
    timeoutMs,
    'Timed out while preparing book download'
  );

  if (error) {
    throw error;
  }

  const result = await withTimeout(
    FileSystem.downloadAsync(data.signedUrl, destinationUri),
    timeoutMs,
    'Timed out while downloading book file'
  );
  return assertDownloadSucceeded(result);
};

const assertDownloadedFileReady = async (uri) => {
  const info = await FileSystem.getInfoAsync(uri, { size: true });

  if (!info.exists) {
    throw new Error('Downloaded book file was not saved on this device');
  }

  if (typeof info.size === 'number' && info.size <= 0) {
    throw new Error('Downloaded book file is empty');
  }
};

export const downloadUserBook = async ({
  user,
  ownerId,
  generation,
  cloudBook,
  timeoutMs = BOOK_DOWNLOAD_TIMEOUT_MS,
} = {}) => {
  const userId = assertCloudWriteAllowed({ user, ownerId, generation });

  if (!cloudBook?.cloudId) {
    throw new Error('Cannot download book without a user id and cloud book id');
  }

  const filePath = cloudBook.cloudFilePath || cloudBook.file_path || cloudBook.file_url;
  if (!filePath) {
    throw new Error('Cloud book does not have a file path');
  }
  if (cloudBook.cloudFileStored === false || cloudBook.file_stored === false) {
    const error = new Error('This book\'s file is not kept in the cloud');
    error.code = BOOK_FILE_NOT_IN_CLOUD;
    throw error;
  }
  const format = inferBookFormat(cloudBook.format, cloudBook.originalFilename, filePath);
  const fileExtension = extensionForFormat(format);

  const booksDirectory = await ensureBooksDirectory(ownerId);
  assertCloudWriteAllowed({ user, ownerId, generation });

  const localUri = `${booksDirectory}${cloudBook.cloudId}.${fileExtension}`;
  const downloadedUri = await downloadStoragePath(filePath, localUri, { timeoutMs });
  await assertDownloadedFileReady(downloadedUri);
  assertCloudWriteAllowed({ user, ownerId, generation });
  let coverUri = cloudBook.cover ?? null;
  const coverPath = cloudBook.cloudCoverPath || cloudBook.cover_path;

  if (coverPath) {
    coverUri = await downloadStoragePath(
      coverPath,
      `${booksDirectory}${cloudBook.cloudId}-cover.jpg`,
      { timeoutMs: COVER_DOWNLOAD_TIMEOUT_MS }
    ).catch((error) => {
      console.warn(`${FILE_TAG} cover download failed`, error);
      return coverUri;
    });
  }

  return cloudBookToLocalBook(
    {
      id: cloudBook.cloudId,
      user_id: cloudBook.cloudOwnerId || userId,
      title: cloudBook.title,
      author: cloudBook.author,
      original_filename: cloudBook.originalFilename,
      file_path: filePath,
      cover_path: coverPath,
      size_bytes: cloudBook.size,
      word_count: cloudBook.wordCount ?? cloudBook.word_count ?? null,
      language: cloudBook.language,
      progress: cloudBook.progress,
      location: cloudBook.location,
      native_position: cloudBook.nativePosition,
      uploaded_at: null,
      updated_at: cloudBook.cloudSyncedAt,
    },
    {
      id: cloudBook.id || `cloud-${cloudBook.cloudId}`,
      uri: downloadedUri,
      cover: coverUri,
      downloaded: true,
      format,
      preprocessed: false,
    }
  );
};

export const updateUserBookProgress = async ({ user, ownerId, generation, book } = {}) => {
  if (!book?.cloudId) {
    return;
  }

  const userId = assertCloudWriteAllowed({ user, ownerId, generation });
  const wordCount = getBookWordCount(book);
  const patch = {
    progress: getBookProgress(book),
    location: normalizeLocation(book.location),
    native_position: book.nativePosition ?? null,
    updated_at: new Date().toISOString(),
  };

  if (wordCount != null) {
    patch.word_count = wordCount;
  }

  try {
    assertCloudWriteAllowed({ user, ownerId, generation });
    const { error } = await supabase.rpc('update_user_book_progress', {
      book_id: book.cloudId,
      progress_value: patch.progress,
      location_value: patch.location,
      native_position_value: patch.native_position,
      word_count_value: wordCount,
    });

    if (error) {
      throw error;
    }

    return;
  } catch (error) {
    if (!isMissingRpcError(error, 'update_user_book_progress')) {
      console.warn(`${FILE_TAG} updateUserBookProgress failed`, error);
      throw error;
    }
  }

  const { error } = await supabase
    .from('user_books')
    .update(patch)
    .eq('user_id', userId)
    .eq('id', book.cloudId);

  if (error) {
    console.warn(`${FILE_TAG} updateUserBookProgress failed`, error);
    throw error;
  }
};

export const softDeleteUserBook = async ({ user, ownerId, generation, cloudBookId } = {}) => {
  if (!cloudBookId) {
    return;
  }

  const userId = assertCloudWriteAllowed({ user, ownerId, generation });
  try {
    assertCloudWriteAllowed({ user, ownerId, generation });
    const { error } = await supabase.rpc('soft_delete_user_book', {
      book_id: cloudBookId,
    });

    if (error) {
      throw error;
    }

    return;
  } catch (error) {
    if (!isMissingRpcError(error, 'soft_delete_user_book')) {
      console.warn(`${FILE_TAG} softDeleteUserBook failed`, error);
      throw error;
    }
  }

  const { error } = await supabase
    .from('user_books')
    .update({
      deleted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .eq('id', cloudBookId);

  if (error) {
    console.warn(`${FILE_TAG} softDeleteUserBook failed`, error);
    throw error;
  }
};

// The reader opened this book (at openedAt). The cloud keeps the newest time.
export const markUserBookOpened = async ({ user, ownerId, generation, cloudBookId, openedAt } = {}) => {
  if (!cloudBookId || !isCloudBookUser(user)) {
    return;
  }

  assertCloudWriteAllowed({ user, ownerId, generation });
  const { error } = await supabase.rpc('mark_user_book_opened', {
    book_id: cloudBookId,
    opened_at: openedAt ?? null,
  });

  if (error) {
    throw error;
  }
};

// Drop the files of books outside the reader's recent ones, and say which
// books should have their file in the cloud: { limit, keep, stored } with
// keep and stored as Sets of cloud book ids.
export const syncUserBookFiles = async ({ user, ownerId, generation } = {}) => {
  if (!isCloudBookUser(user)) {
    return null;
  }

  assertCloudWriteAllowed({ user, ownerId, generation });
  const { data, error } = await supabase.rpc('sync_user_book_files');

  if (error) {
    throw error;
  }

  return {
    limit: Number.isFinite(Number(data?.limit)) ? Number(data.limit) : null,
    keep: new Set(Array.isArray(data?.keep) ? data.keep : []),
    stored: new Set(Array.isArray(data?.stored) ? data.stored : []),
  };
};

// ─── Moving books to a new device (see bookTransfer.js) ──────────────────────

const callTransferRpc = async ({ user, ownerId, generation }, name, params) => {
  assertCloudWriteAllowed({ user, ownerId, generation });
  const { data, error } = await supabase.rpc(name, params);
  if (error) throw error;
  return data;
};

const toTransferStatus = (data) => ({
  active: data?.active === true,
  expiresAt: data?.expires_at ?? null,
  marksAt: data?.marks_at ?? null,
  maxBytes: Number(data?.max_bytes) || 0,
  usedBytes: Number(data?.used_bytes) || 0,
  // Cloud ids of the books whose file is waiting in the cloud.
  stored: new Set(Array.isArray(data?.stored) ? data.stored : []),
});

export const fetchBookTransfer = async (context) => (
  toTransferStatus(await callTransferRpc(context, 'book_transfer_status'))
);

export const startBookTransfer = async (context) => (
  toTransferStatus(await callTransferRpc(context, 'start_book_transfer'))
);

export const endBookTransfer = (context) => callTransferRpc(context, 'end_book_transfer');

// Bookmarks, highlights and notes, by row id (see bookMarksTransfer.js).
export const saveTransferMarks = (context, marks) => (
  callTransferRpc(context, 'save_transfer_marks', { new_marks: marks })
);

export const fetchTransferMarks = async (context) => (
  await callTransferRpc(context, 'read_transfer_marks') ?? {}
);

// The file to send for a book: { uri, size }, or null when it is gone.
export const getBookSourceFile = async (book) => {
  const uri = await resolveBookSourceUri(book.uri);
  const info = await FileSystem.getInfoAsync(uri).catch(() => null);
  return info?.exists && info.size > 0 ? { uri, size: info.size } : null;
};

const UPLOAD_STALL_MS = 60 * 1000;

/**
 * Upload a book's file, straight from disk (a large PDF read into JS would
 * freeze the app), and tell the cloud it is there. `onTask` gets
 * { cancel } for the upload under way; a cancelled upload resolves false.
 */
export const sendBookFile = async ({ user, ownerId, generation, book, file, onProgress, onTask } = {}) => {
  const context = { user, ownerId, generation };
  assertCloudWriteAllowed(context);
  const { data, error } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (error || !token) throw error ?? new Error('Not signed in');

  let stalled = false;
  let cancelled = false;
  let timer = null;
  let task = null;
  const watch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      task.cancelAsync().catch(() => {});
    }, UPLOAD_STALL_MS);
  };

  const path = book.cloudFilePath.split('/').map(encodeURIComponent).join('/');
  task = FileSystem.createUploadTask(
    `${SUPABASE_URL}/storage/v1/object/${USER_BOOKS_BUCKET}/${path}`,
    file.uri,
    {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      sessionType: FileSystem.FileSystemSessionType.FOREGROUND,
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_KEY,
        'Content-Type': contentTypeForBookFormat(inferBookFormat(book.format, book.cloudFilePath)),
        'x-upsert': 'true',
      },
    },
    ({ totalBytesSent, totalBytesExpectedToSend }) => {
      watch();
      if (totalBytesExpectedToSend > 0) onProgress?.(totalBytesSent / totalBytesExpectedToSend);
    }
  );
  onTask?.({
    cancel: () => {
      cancelled = true;
      return task.cancelAsync().catch(() => {});
    },
  });

  let result;
  try {
    watch();
    result = await task.uploadAsync();
  } catch (uploadError) {
    if (cancelled) return false;
    throw uploadError;
  } finally {
    clearTimeout(timer);
  }
  if (cancelled) return false;
  if (stalled || !result) throw new Error('Book upload timed out');
  if (result.status >= 300) {
    throw new Error(`Book upload failed (HTTP ${result.status}): ${String(result.body ?? '').slice(0, 200)}`);
  }

  await callTransferRpc(context, 'mark_user_book_file_sent', { book_id: book.cloudId });
  return true;
};
