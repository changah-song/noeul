import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';

import { normalizeBookLanguage } from '../constants/languages';
import { translate } from '../i18n/translations';
import { bundledBookId } from './bookCoverColors';
import { getRuntimeInterfaceLanguage } from './interfaceLanguage';
import { supabase } from './supabase';

// Generated levels (with per-band distributions) for the library's books, keyed
// by public_library.id: backend/scripts/generate_public_library_levels.py.
const LIBRARY_LEVELS = require('../assets/data/public-domain/library-levels.generated.json');
// Bundled covers, genres and descriptions for the library's books.
const { LIBRARY_META } = require('../assets/data/public-domain/libraryMeta');
// Covers of the books whose whole text is in the app, by catalog id.
const { PUBLIC_DOMAIN_COVERS } = require('../assets/data/public-domain/bookCovers');

/** The cover bundled with the app for a library book or a free book, or null. */
export const bundledCoverOf = (book) => LIBRARY_META[book?.publicLibraryId]?.cover
  ?? PUBLIC_DOMAIN_COVERS[bundledBookId(book)]?.picture
  ?? null;

/**
 * The bundled cover to draw for this book instead of `book.cover`, or null.
 *
 * Most library books show the cover inside their own file once downloaded (the
 * bundled one is a small copy of it). The easy children's books' files carry
 * their publishers' covers, which we replaced, so those keep the bundled one,
 * unless the reader picked a cover of their own (then it differs from the one
 * the book came with).
 */
export const bundledCoverToShow = (book) => {
  const bundled = bundledCoverOf(book);
  const cover = cleanString(book?.cover);
  if (!bundled || !cover) return bundled;
  const isFilesOwnCover = cover === cleanString(book?.originalCover);
  return LIBRARY_META[book.publicLibraryId]?.replacesFileCover && isFilesOwnCover ? bundled : null;
};

/**
 * The cover this book shows, as an address native code can open ('' = none).
 * In a release build a bundled cover is a resource inside the app, so it is
 * copied out to a file first.
 */
export const coverFileUri = async (book) => {
  const bundled = bundledCoverToShow(book);
  if (!bundled) return cleanString(book?.cover);
  try {
    const asset = Asset.fromModule(bundled);
    await asset.downloadAsync();
    return cleanString(asset.localUri);
  } catch (error) {
    console.warn('[publicLibraryService] Could not read a bundled cover:', error?.message ?? error);
    return '';
  }
};

export const PUBLIC_LIBRARY_BUCKET = 'public-library';
export const PUBLIC_LIBRARY_DIR = `${FileSystem.documentDirectory}public-library/`;

const PUBLIC_LIBRARY_SELECT = '*';
const PUBLIC_LIBRARY_QUERY_TIMEOUT_MS = 15000;
const BOOK_DOWNLOAD_TIMEOUT_MS = 90000;
const EPUB_SIGNATURES = ['UEsD', 'UEsF', 'UEsH'];
const PDF_SIGNATURE = 'JVBER';

const withTimeout = (promise, timeoutMs, message, onTimeout = null) => new Promise((resolve, reject) => {
  const timeout = setTimeout(() => {
    const error = new Error(message);
    error.code = 'TIMEOUT';
    // Let the caller stop the underlying work (e.g. cancel a native download
    // that would otherwise keep writing to disk after we gave up on it).
    Promise.resolve()
      .then(() => onTimeout?.())
      .catch(() => {})
      .finally(() => reject(error));
  }, timeoutMs);

  promise
    .then(resolve)
    .catch(reject)
    .finally(() => clearTimeout(timeout));
});

const cleanString = (value, fallback = '') => {
  const text = String(value ?? '').trim();
  return text || fallback;
};

const isMissingRpcError = (error, functionName) => {
  const message = String(error?.message ?? error?.details ?? '').toLowerCase();
  return error?.code === 'PGRST202'
    || error?.code === '42883'
    || message.includes(functionName.toLowerCase());
};

const cleanNullableString = (value) => {
  const text = String(value ?? '').trim();
  return text || null;
};

const cleanNumber = (...values) => {
  for (const value of values) {
    if (value == null || value === '') {
      continue;
    }

    const number = typeof value === 'string'
      ? Number(value.replace(/[^\d.]/g, ''))
      : Number(value);
    if (Number.isFinite(number) && number > 0) {
      return Math.round(number);
    }
  }

  return null;
};

const cleanByteSize = (...values) => {
  for (const value of values) {
    if (value == null || value === '') {
      continue;
    }

    if (typeof value === 'number') {
      return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
    }

    const text = String(value).trim();
    const match = text.match(/([\d.]+)\s*(b|kb|mb|gb)?/i);
    if (!match) {
      continue;
    }

    const number = Number(match[1]);
    if (!Number.isFinite(number) || number <= 0) {
      continue;
    }

    const unit = String(match[2] || 'b').toLowerCase();
    const multiplier = unit === 'gb'
      ? 1024 ** 3
      : unit === 'mb'
        ? 1024 ** 2
        : unit === 'kb'
          ? 1024
          : 1;
    return Math.round(number * multiplier);
  }

  return null;
};

const cleanDifficulty = (value) => {
  const text = cleanNullableString(value);
  return text ? text.replace(/_/g, ' ') : null;
};

const safeStorageFilename = (storagePath) => (
  String(storagePath || '')
    .replace(/^\/+/, '')
    .split(/[?#]/)[0]
    .split('/')
    .filter(Boolean)
    .map((segment) => segment.replace(/[^a-zA-Z0-9._-]/g, '_'))
    .join('_')
);

const normalizeStoragePath = (storagePath) => {
  const rawPath = cleanString(storagePath).replace(/^\/+/, '');
  const bucketPrefix = `${PUBLIC_LIBRARY_BUCKET}/`;

  return rawPath.startsWith(bucketPrefix)
    ? rawPath.slice(bucketPrefix.length)
    : rawPath;
};

const getStoragePath = (book) => cleanString(
  book?.storagePath
    ?? book?.storage_path
    ?? book?.publicLibraryStoragePath
    ?? book?.file_path
    ?? book?.file_url
);

const inferFormat = (...values) => {
  const joined = values
    .map((value) => String(value || '').trim().toLowerCase())
    .filter(Boolean)
    .join(' ');

  if (joined.includes('pdf') || /\.pdf(?:\?|$|\s)/.test(joined)) {
    return 'pdf';
  }

  return 'epub';
};

const publicUrlForStoragePath = (storagePath) => {
  if (/^https?:\/\//i.test(storagePath)) {
    return storagePath;
  }

  const normalizedPath = normalizeStoragePath(storagePath);
  const { data } = supabase.storage
    .from(PUBLIC_LIBRARY_BUCKET)
    .getPublicUrl(normalizedPath);

  return data?.publicUrl ?? '';
};

export const ensurePublicLibraryDir = async () => {
  await FileSystem.makeDirectoryAsync(PUBLIC_LIBRARY_DIR, { intermediates: true })
    .catch((error) => {
      if (!String(error?.message || '').toLowerCase().includes('already exists')) {
        throw error;
      }
    });
};

export const getLocalPath = (storagePath) => {
  const filename = safeStorageFilename(normalizeStoragePath(storagePath));
  return `${PUBLIC_LIBRARY_DIR}${filename || 'book.epub'}`;
};

// In-progress downloads land here and are renamed into place only once they
// are complete and valid, so a timed-out or interrupted download never leaves
// a file at the final path that later counts as "downloaded".
const getPartialPath = (localPath) => `${localPath}.part`;

export const isBookDownloaded = async (storagePath, format = 'epub') => {
  if (!cleanString(storagePath)) {
    return false;
  }

  const localPath = getLocalPath(storagePath);
  try {
    await validateDownloadedBookFile(localPath, format, { storagePath });
    // A truncated EPUB still starts with the ZIP signature; require the
    // trailer (ZIP end-of-central-directory / PDF %%EOF) as well.
    await assertDownloadedFileComplete(localPath, format);
    return true;
  } catch (error) {
    const info = await FileSystem.getInfoAsync(localPath).catch(() => null);
    if (info?.exists) {
      console.warn('[publicLibraryService] Removing invalid cached public book:', error?.message ?? error);
      await FileSystem.deleteAsync(localPath, { idempotent: true }).catch(() => {});
    }
    return false;
  }
};

export const getDownloadedBookUri = async (storagePath, format = 'epub') => (
  await isBookDownloaded(storagePath, format) ? getLocalPath(storagePath) : null
);

export const publicLibraryRowToBook = (row = {}, overrides = {}) => {
  const storagePath = normalizeStoragePath(getStoragePath(row));
  const targetLanguage = normalizeBookLanguage(
    row.target_language
      ?? row.targetLanguage
      ?? row.language
      ?? row.lang
      ?? overrides.language
      ?? 'en'
  );
  const id = cleanString(row.id ?? row.public_library_id ?? storagePath, storagePath);
  const format = inferFormat(row.format, row.mime_type, row.content_type, storagePath);
  const title = cleanString(row.title ?? row.name);
  const author = cleanString(row.author ?? row.creator);
  const coverStoragePath = cleanNullableString(row.cover_path ?? row.cover_storage_path);
  const cover = row.cover_url
    ?? row.cover
    ?? row.cover_uri
    ?? (coverStoragePath ? publicUrlForStoragePath(coverStoragePath) : null);

  return {
    id: overrides.id ?? `public-library-${id}`,
    publicDomainId: id,
    publicLibraryId: id,
    publicLibraryStoragePath: storagePath,
    storagePath,
    publicDomain: true,
    publicLibrary: true,
    isFeatured: Boolean(row.is_featured ?? row.isFeatured),
    downloaded: overrides.downloaded ?? false,
    uri: overrides.uri ?? null,
    format,
    title,
    author,
    originalTitle: title,
    originalAuthor: author,
    originalCover: cover,
    originalFilename: cleanString(row.original_filename ?? row.filename ?? storagePath.split('/').pop(), `${title}.${format}`),
    cover,
    coverColor: row.cover_color ?? null,
    coverAccentColor: row.cover_accent_color ?? null,
    coverBackgroundColor: row.cover_background_color ?? null,
    language: targetLanguage,
    targetLanguage,
    genre: cleanNullableString(row.genre ?? row.category ?? LIBRARY_META[id]?.genre),
    difficulty: cleanDifficulty(row.difficulty ?? row.level ?? LIBRARY_LEVELS[id]?.level),
    bookLevel: LIBRARY_LEVELS[id] ?? null,
    snippet: cleanNullableString(row.description ?? row.summary ?? row.snippet ?? LIBRARY_META[id]?.snippet),
    source: cleanNullableString(
        row.source ?? row.publisher ?? translate(getRuntimeInterfaceLanguage(), 'home.publicLibrarySource')
    ),
    previewSource: cleanNullableString(row.preview_source ?? row.source),
    attributionCategory: cleanNullableString(row.attribution_category),
    attribution: cleanNullableString(row.attribution),
    wordCount: cleanNumber(row.word_count, row.wordCount, row.words),
    size: cleanByteSize(row.size_bytes, row.file_size_bytes, row.file_size, row.size),
    progress: overrides.progress ?? 0,
    location: overrides.location ?? null,
    nativePosition: overrides.nativePosition ?? null,
    preprocessed: overrides.preprocessed ?? false,
    preprocessing: false,
    publicLibraryRaw: row,
  };
};

// Library rows kept off the shelf until fixed: Jekyll and Hyde's file in the
// bucket can't be downloaded (HTTP 400).
const HIDDEN_LIBRARY_IDS = new Set([
  'd0005a28-4eac-46e1-89f7-d540e532f298',
]);
const isListedLibraryRow = (row) => !HIDDEN_LIBRARY_IDS.has(String(row?.id ?? ''));

export const fetchPublicLibrary = async (targetLanguage) => {
  const normalizedLanguage = normalizeBookLanguage(targetLanguage, 'en');
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('get_public_library', {
        target_language_value: normalizedLanguage,
      }),
      PUBLIC_LIBRARY_QUERY_TIMEOUT_MS,
      `Timed out loading public library rows for target_language=${normalizedLanguage}`
    );

    if (error) {
      throw error;
    }

    return (Array.isArray(data) ? data : []).filter(isListedLibraryRow).map((row) => publicLibraryRowToBook(row, {
      language: normalizedLanguage,
    }));
  } catch (error) {
    if (!isMissingRpcError(error, 'get_public_library')) {
      throw error;
    }
  }

  const { data, error } = await withTimeout(
    supabase
      .from('public_library')
      .select(PUBLIC_LIBRARY_SELECT)
      .eq('target_language', normalizedLanguage)
      .order('is_featured', { ascending: false })
      .order('title', { ascending: true }),
    PUBLIC_LIBRARY_QUERY_TIMEOUT_MS,
    `Timed out loading public_library rows for target_language=${normalizedLanguage}`
  );

  if (error) {
    throw error;
  }

  return (data ?? []).filter(isListedLibraryRow).map((row) => publicLibraryRowToBook(row, {
    language: normalizedLanguage,
  }));
};

const assertDownloadedFileReady = async (uri) => {
  const info = await FileSystem.getInfoAsync(uri, { size: true });
  if (!info.exists) {
    throw new Error('Downloaded public library book was not saved on this device');
  }
  if (typeof info.size === 'number' && info.size <= 0) {
    throw new Error('Downloaded public library book is empty');
  }
};

const base64ToBytes = (base64) => {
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

  return bytes;
};

const asciiPreviewForBytes = (bytes) => Array.from(bytes)
  .map((byte) => (byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.'))
  .join('');

const readFileSignature = async (uri) => {
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType?.Base64 ?? 'base64',
    position: 0,
    length: 96,
  });

  return {
    base64,
    preview: asciiPreviewForBytes(base64ToBytes(base64)).trim(),
  };
};

const describeSignature = (signature) => {
  const base64 = String(signature?.base64 || '');
  if (base64.startsWith('PGh0') || base64.startsWith('PCFET0') || base64.startsWith('PD94')) {
    return 'an HTML/XML response';
  }
  if (base64.startsWith('ey') || base64.startsWith('W3')) {
    return 'a JSON response';
  }
  return signature?.preview || base64.slice(0, 24) || 'unknown bytes';
};

const parseStorageErrorMessage = (text) => {
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return null;
  }

  try {
    const parsed = JSON.parse(trimmed);
    return parsed.message || parsed.error_description || parsed.error || trimmed.slice(0, 180);
  } catch {
    return trimmed.slice(0, 180);
  }
};

const getDownloadFailureDetail = async (url) => {
  try {
    const response = await fetch(url);
    const text = await response.text();
    return parseStorageErrorMessage(text);
  } catch {
    return null;
  }
};

const makeDownloadHttpError = async ({ status, storagePath, url }) => {
  const detail = await getDownloadFailureDetail(url);
  const parts = [
    `Public library download failed with HTTP ${status}`,
    detail,
    storagePath ? `storage_path=${storagePath}` : null,
  ].filter(Boolean);
  return new Error(parts.join(': '));
};

const ZIP_EOCD = [0x50, 0x4b, 0x05, 0x06];
const PDF_EOF = [0x25, 0x25, 0x45, 0x4f, 0x46]; // "%%EOF"
// EOCD is 22 bytes plus an optional comment of up to 64 KiB; EPUBs normally
// have no comment, so the last few KB is plenty. PDFs may have trailing junk
// after %%EOF, so search the tail too.
const TRAILER_SCAN_BYTES = 4096;

const containsSequence = (bytes, sequence) => {
  if (!bytes || bytes.length < sequence.length) return false;
  for (let start = bytes.length - sequence.length; start >= 0; start -= 1) {
    let matched = true;
    for (let offset = 0; offset < sequence.length; offset += 1) {
      if (bytes[start + offset] !== sequence[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
};

// Pure check on the last bytes of a file: does it end like a complete book?
export const hasCompleteBookTrailer = (tailBytes, format = 'epub') => (
  String(format).toLowerCase() === 'pdf'
    ? containsSequence(tailBytes, PDF_EOF)
    : containsSequence(tailBytes, ZIP_EOCD)
);

async function assertDownloadedFileComplete(uri, format = 'epub') {
  const info = await FileSystem.getInfoAsync(uri, { size: true });
  const size = typeof info?.size === 'number' ? info.size : null;
  if (!size) {
    // Size unknown: can't seek to the tail; the header check already passed.
    return;
  }
  const length = Math.min(size, TRAILER_SCAN_BYTES);
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType?.Base64 ?? 'base64',
    position: size - length,
    length,
  });
  if (!hasCompleteBookTrailer(base64ToBytes(base64), inferFormat(format, uri))) {
    throw new Error('Downloaded public library book is incomplete');
  }
}

async function validateDownloadedBookFile(uri, format = 'epub', context = {}) {
  await assertDownloadedFileReady(uri);

  const signature = await readFileSignature(uri);
  const normalizedFormat = inferFormat(format, uri);
  const valid = normalizedFormat === 'pdf'
    ? signature.base64.startsWith(PDF_SIGNATURE)
    : EPUB_SIGNATURES.some((prefix) => signature.base64.startsWith(prefix));

  if (!valid) {
    const sourceHint = [
      context.storagePath ? `storage_path=${context.storagePath}` : null,
      context.url ? `url=${context.url}` : null,
    ].filter(Boolean).join(', ');
    throw new Error(
      `Downloaded public library ${normalizedFormat.toUpperCase()} is not a valid ${normalizedFormat.toUpperCase()} file. ` +
      `First bytes look like ${describeSignature(signature)}${sourceHint ? `. ${sourceHint}` : ''}`
    );
  }
}

const downloadUrlToFile = async ({ url, localPath, format, storagePath, onProgress }) => {
  const partialPath = getPartialPath(localPath);
  const removePartial = () => FileSystem.deleteAsync(partialPath, { idempotent: true }).catch(() => {});
  await removePartial();

  const downloadResumable = FileSystem.createDownloadResumable(
    url,
    partialPath,
    {},
    onProgress
  );

  let result;
  try {
    result = await withTimeout(
      downloadResumable.downloadAsync(),
      BOOK_DOWNLOAD_TIMEOUT_MS,
      'Timed out while downloading public library book',
      () => downloadResumable.cancelAsync?.()
    );
  } catch (error) {
    await removePartial();
    throw error;
  }
  if (!result?.uri) {
    // downloadAsync resolves undefined when the task was cancelled.
    await removePartial();
    throw new Error('Public library download was cancelled');
  }
  if (typeof result.status === 'number' && (result.status < 200 || result.status >= 300)) {
    await removePartial();
    throw await makeDownloadHttpError({ status: result.status, storagePath, url });
  }

  try {
    await validateDownloadedBookFile(partialPath, format, { storagePath, url });
    await assertDownloadedFileComplete(partialPath, format);
    await FileSystem.deleteAsync(localPath, { idempotent: true }).catch(() => {});
    await FileSystem.moveAsync({ from: partialPath, to: localPath });
  } catch (error) {
    await removePartial();
    throw error;
  }

  return localPath;
};

export const downloadPublicBook = async (book, onProgress) => {
  const storagePath = getStoragePath(book);
  if (!storagePath) {
    throw new Error('Public library book is missing its storage path');
  }

  await ensurePublicLibraryDir();
  const format = inferFormat(book?.format, storagePath, book?.mime_type, book?.content_type);
  const localPath = getLocalPath(storagePath);
  if (await isBookDownloaded(storagePath, format)) {
    return localPath;
  }

  const url = publicUrlForStoragePath(storagePath);
  if (!url) {
    throw new Error('Public library book is missing its download URL');
  }

  return downloadUrlToFile({ url, localPath, format, storagePath, onProgress });
};

export const downloadFeaturedBooks = async (targetLanguage, onBookDownloaded) => {
  const normalizedLanguage = normalizeBookLanguage(targetLanguage, 'en');
  let data = null;

  try {
    const result = await withTimeout(
      supabase.rpc('get_featured_public_library', {
        target_language_value: normalizedLanguage,
      }),
      PUBLIC_LIBRARY_QUERY_TIMEOUT_MS,
      `Timed out loading featured public library rows for target_language=${normalizedLanguage}`
    );

    if (result.error) {
      throw result.error;
    }

    data = Array.isArray(result.data) ? result.data : [];
  } catch (error) {
    if (!isMissingRpcError(error, 'get_featured_public_library')) {
      throw error;
    }

    const fallback = await withTimeout(
      supabase
        .from('public_library')
        .select(PUBLIC_LIBRARY_SELECT)
        .eq('target_language', normalizedLanguage)
        .eq('is_featured', true)
        .order('title', { ascending: true }),
      PUBLIC_LIBRARY_QUERY_TIMEOUT_MS,
      `Timed out loading featured public_library rows for target_language=${normalizedLanguage}`
    );

    if (fallback.error) {
      throw fallback.error;
    }

    data = fallback.data ?? [];
  }

  const downloadedBooks = [];
  const failures = [];
  for (const row of data ?? []) {
    const book = publicLibraryRowToBook(row, { language: normalizedLanguage });
    try {
      const alreadyDownloaded = await isBookDownloaded(book.storagePath, book.format);
      const uri = alreadyDownloaded
        ? getLocalPath(book.storagePath)
        : await downloadPublicBook(book);
      const localBook = publicLibraryRowToBook(row, {
        language: normalizedLanguage,
        downloaded: true,
        uri,
      });
      downloadedBooks.push(localBook);
      onBookDownloaded?.(localBook);
    } catch (error) {
      failures.push({ book, error });
      console.warn(
        `[publicLibraryService] Failed to pre-download featured public book "${book.title}" ` +
        `from storage_path="${book.storagePath}": ${error?.message || error}`
      );
    }
  }

  if (failures.length > 0 && downloadedBooks.length === 0) {
    const firstFailure = failures[0];
    throw new Error(
      `Could not pre-download ${failures.length} featured public books. ` +
      `First failure: "${firstFailure.book.title}" (${firstFailure.book.storagePath}): ` +
      `${firstFailure.error?.message || firstFailure.error}`
    );
  }

  return downloadedBooks;
};
