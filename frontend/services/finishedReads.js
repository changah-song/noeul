import { normalizeBookLanguage } from '../constants/languages';
import { isBookFinished } from './bookFinished';

// What a daily read's cover shows when it was opened before covers were kept.
const plainDailyRead = (book) => ({
  kind: book.adaptedKind === 'classic' ? 'classic' : 'article',
  language: book.language,
  title: book.title,
  bookTitle: book.adaptedKind === 'classic' ? String(book.author || '').split(' · ')[0] : '',
});

const timeOf = (book) => {
  const time = new Date(book.finishedAt || book.lastOpenedAt || 0).getTime();
  return Number.isFinite(time) ? time : 0;
};

/**
 * finishedReads — everything read to the end in `language`, latest first:
 * [{ uri, kind: 'book' | 'article' | 'classic', book, dailyRead, finishedAt }].
 * `finishedAt` is a time, or 0 when it isn't known. A book finished on another
 * device has no finishing date here, so the day it was last opened stands in.
 */
export const finishedReads = (books, language) => (books || [])
  .filter((book) => (
    book?.uri && isBookFinished(book) && normalizeBookLanguage(book.language ?? 'ko') === language
  ))
  .map((book) => {
    const dailyRead = book.adaptedReading ? book.dailyRead || plainDailyRead(book) : null;
    return { uri: book.uri, kind: dailyRead?.kind ?? 'book', book, dailyRead, finishedAt: timeOf(book) };
  })
  .sort((a, b) => b.finishedAt - a.finishedAt);
