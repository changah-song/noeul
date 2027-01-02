import { api } from './client';

// What a book is about, from its title and author (backend book_intro.py): a
// paragraph a line, or null for a book it doesn't know. Throws on a network or
// server error.
export const fetchBookIntro = async ({ title, author = '', bookLanguage, language }) => {
  const response = await api.post(
    '/book_intro/',
    { title, author, book_language: bookLanguage, language },
    { timeout: 30000, headers: { 'Content-Type': 'application/json' } }
  );
  const intro = response?.data?.intro;
  return typeof intro === 'string' && intro.trim() ? intro.trim() : null;
};
