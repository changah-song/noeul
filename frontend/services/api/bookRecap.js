import { api } from './client';

// Two sentences in the reader's language on the last pages they read (backend
// book_recap.py), or null. Throws on a network or server error.
export const fetchBookRecap = async ({ title, text, language }) => {
  const response = await api.post(
    '/book_recap/',
    { title, text, language },
    { timeout: 25000, headers: { 'Content-Type': 'application/json' } }
  );
  const recap = response?.data?.recap;
  return typeof recap === 'string' && recap.trim() ? recap.trim() : null;
};
