import { api } from './client';

// Short example sentences for saved words, written by the backend at the
// learner's level (one call per batch, cached per word on the server).
// items: [{ id, word, meaning, sentence (the book's), book }], at most 12.
// Resolves to { [id]: { sentence, translation } }; a word the server could
// not give a good sentence for is missing.
export const EXAMPLE_BATCH_MAX = 12;

export const fetchExampleSentences = async ({ bookLanguage, language, level, items, timeout = 25000 } = {}) => {
  if (!Array.isArray(items) || items.length === 0) {
    return {};
  }
  const response = await api.post(
    '/example_sentences/',
    { book_language: bookLanguage, language, level, items: items.slice(0, EXAMPLE_BATCH_MAX) },
    { timeout, headers: { 'Content-Type': 'application/json' } }
  );
  const examples = response?.data?.examples;
  return examples && typeof examples === 'object' ? examples : {};
};
