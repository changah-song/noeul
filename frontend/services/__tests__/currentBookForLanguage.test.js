import { currentBookForLanguage } from '../currentBookForLanguage';

const books = [
  { uri: 'file:///ko-recent.epub', language: 'ko' },
  { uri: 'file:///zh-cloud.epub', language: 'zh', downloaded: false },
  { uri: 'file:///zh-local.epub', language: 'zh' },
  { uri: 'file:///legacy.epub' },
];

describe('currentBookForLanguage', () => {
  it('keeps the current book when it is in the language', () => {
    expect(currentBookForLanguage(books, 'file:///zh-cloud.epub', 'zh')).toBe('file:///zh-cloud.epub');
  });

  it('moves to a downloaded book of the new language, not the last book of another', () => {
    expect(currentBookForLanguage(books, 'file:///ko-recent.epub', 'zh')).toBe('file:///zh-local.epub');
  });

  it('treats a book with no language as Korean', () => {
    expect(currentBookForLanguage([books[3]], null, 'ko')).toBe('file:///legacy.epub');
  });

  it('has no book for a language with none, so Learn sends the reader to the shelf', () => {
    expect(currentBookForLanguage(books, 'file:///ko-recent.epub', 'en')).toBeNull();
    expect(currentBookForLanguage(null, null, 'en')).toBeNull();
  });
});
