import { api } from './client';

// Something to remember a saved word by (backend word_hooks.py), one kind at
// a time:
//   sentence  → { translation, word_in_sentence, word_in_translation }
//   trick     → { tricks: [{ type: 'sound'|'picture'|'story'|'link', text }] }
//   breakdown → { summary, parts: [{ piece, label, meaning }], related: [{ word, reading, meaning }] }
// Throws on a network or server error (a daily limit is a 429).
export const fetchWordHook = async ({
  kind,
  bookLanguage,
  language,
  word,
  meaning = '',
  reading = '',
  hanja = '',
  sentence = '',
  attempt = 0,
  avoid = [],
  timeout = 30000,
} = {}) => {
  const response = await api.post(
    '/word_hooks/',
    {
      kind,
      book_language: bookLanguage,
      language,
      word,
      meaning,
      reading,
      hanja,
      sentence,
      attempt,
      avoid,
    },
    { timeout, headers: { 'Content-Type': 'application/json' } }
  );
  const hook = response?.data?.hook;
  return hook && typeof hook === 'object' ? hook : null;
};
