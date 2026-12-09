import AsyncStorage from '@react-native-async-storage/async-storage';

import { api } from './api/client';
import { COMPOUND_GLOSS_JOINER, isPhraseSurface } from './readerAnnotations';

// The short translation under a word in the reader is its dictionary's first
// sense. For a word with several (배: belly / boat / pear), the sense the book
// means can be another one. For the chapter on screen, the reader sends each
// glossed word with a sentence it is in to /glosses_in_context/, which picks
// the sense (one call for the batch) and answers with that sense's short
// equivalent; the reader shows that under the word instead. Answers are kept
// per book on the phone (one sense per word per book, as the glosses are one
// per word), so a book is asked about each word once. Nothing else changes:
// the lookup panel still shows the dictionary.

export const CONTEXT_GLOSS_BATCH_MAX = 40;
// At most this many words asked about per chapter shown.
export const CONTEXT_GLOSS_CHAPTER_MAX = 120;
const STORE_PREFIX = '@context-glosses/v1';

const memory = new Map(); // storeKey -> { [surface]: gloss | '' }
const inflight = new Map();

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

const storeKeyFor = (bookUri, interfaceLanguage) => `${STORE_PREFIX}/${interfaceLanguage}/${bookUri}`;

const loadStore = async (storeKey) => {
  if (memory.has(storeKey)) return memory.get(storeKey);
  let stored = {};
  try {
    stored = JSON.parse((await AsyncStorage.getItem(storeKey)) || '{}') || {};
  } catch {
    stored = {};
  }
  memory.set(storeKey, stored);
  return stored;
};

// The sentence of `text` a surface is first in, or ''.
export const sentenceWith = (sentences, surface) => sentences.find((sentence) => sentence.includes(surface)) || '';

export const splitSentences = (text) => String(text || '')
  .replace(/([.!?。！？…])\s+/g, '$1\n')
  .split(/\n+/)
  .map((sentence) => sentence.trim())
  .filter(Boolean);

/**
 * The words of a chapter to ask about: each glossed surface in the chapter
 * (not a phrase, not a compound whose gloss is put together from its parts),
 * with its dictionary form, the gloss it shows now and the sentence it is in.
 * `surfaces`: the surfaces whose gloss shows; `annotations`: annotationsBySurface;
 * `annotationRows`: the book's rows (surface, stem, gloss, definition).
 */
export const contextGlossItems = ({ chapterText, surfaces, annotations, annotationRows, known = {}, max = CONTEXT_GLOSS_CHAPTER_MAX }) => {
  const sentences = splitSentences(chapterText);
  if (sentences.length === 0) return [];
  const stemOf = new Map();
  (annotationRows || []).forEach((row) => {
    const surface = clean(row?.surface);
    const stem = clean(row?.stem);
    if (!surface || !stem) return;
    const shown = annotations.get(surface)?.gloss;
    const rowGloss = clean(row?.gloss) || clean(row?.definition);
    if (!stemOf.has(surface) || (shown && rowGloss && shown === rowGloss)) {
      stemOf.set(surface, { stem, pos: clean(row?.pos) || null });
    }
  });
  const items = [];
  const seen = new Set();
  for (const surface of surfaces) {
    if (items.length >= max) break;
    if (!surface || seen.has(surface) || surface in known) continue;
    seen.add(surface);
    const gloss = annotations.get(surface)?.gloss;
    const source = stemOf.get(surface);
    if (!gloss || !source || isPhraseSurface(surface) || gloss.includes(COMPOUND_GLOSS_JOINER)) continue;
    const sentence = sentenceWith(sentences, surface);
    if (!sentence) continue;
    items.push({ surface, word: source.stem, pos: source.pos, gloss, sentence });
  }
  return items;
};

/**
 * The glosses for these words in the sense of their sentence, from the
 * phone's store, then the server. Resolves to the book's whole store,
 * { [surface]: gloss | '' } ('' = the first sense fits, keep the gloss).
 */
export const loadContextGlosses = async ({ bookUri, bookLanguage, interfaceLanguage, script = null, items }) => {
  const storeKey = storeKeyFor(bookUri, interfaceLanguage);
  const store = await loadStore(storeKey);
  const asking = (items || []).filter((item) => !(item.surface in store));
  for (let start = 0; start < asking.length; start += CONTEXT_GLOSS_BATCH_MAX) {
    const batch = asking.slice(start, start + CONTEXT_GLOSS_BATCH_MAX);
    const flightKey = `${storeKey}|${batch.map((item) => item.surface).join('/')}`;
    try {
      if (!inflight.has(flightKey)) {
        inflight.set(flightKey, api.post('/glosses_in_context/', {
          book_language: bookLanguage,
          language: interfaceLanguage,
          script,
          items: batch.map((item, index) => ({
            id: String(index),
            word: item.word,
            surface: item.surface,
            sentence: item.sentence,
            gloss: item.gloss,
            pos: item.pos,
          })),
        }, { timeout: 30000 }));
      }
      const response = await inflight.get(flightKey);
      const glosses = response?.data?.glosses || {};
      batch.forEach((item, index) => {
        store[item.surface] = clean(glosses[String(index)]);
      });
    } catch (error) {
      // Asked again next time; the dictionary's gloss shows meanwhile.
      console.warn('[contextGlosses] request failed:', error?.message ?? error);
    } finally {
      inflight.delete(flightKey);
    }
  }
  if (asking.length > 0) {
    try {
      await AsyncStorage.setItem(storeKey, JSON.stringify(store));
    } catch {
      // Kept in memory for this session.
    }
  }
  return store;
};

// Only the answers that change a gloss, as a Map for the reader.
export const glossOverridesFrom = (store) => new Map(
  Object.entries(store || {}).filter(([, gloss]) => Boolean(gloss))
);

// Tests only.
export const resetContextGlossMemory = () => {
  memory.clear();
  inflight.clear();
};
