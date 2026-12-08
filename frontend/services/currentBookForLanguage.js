import { normalizeBookLanguage } from '../constants/languages';

const isDownloaded = (book) => book?.downloaded !== false && !!book?.uri;

// The book "continue reading" should open in a language mode: the current
// book when it is in that language, else the first downloaded book in it
// (the shelf lists the most recently read first), else any book in it, else
// none. The app keeps the current book to this whenever the language or the
// shelf changes, so every way into the reader (Home, Learn's "Keep reading",
// a notification) opens a book in the language being learned.
export const currentBookForLanguage = (books, currentBook, language) => {
  const target = normalizeBookLanguage(language ?? 'ko');
  const inLanguage = (Array.isArray(books) ? books : [])
    .filter((book) => book?.uri && normalizeBookLanguage(book.language ?? 'ko') === target);
  if (currentBook && inLanguage.some((book) => book.uri === currentBook)) {
    return currentBook;
  }
  return inLanguage.find(isDownloaded)?.uri ?? inLanguage[0]?.uri ?? null;
};
