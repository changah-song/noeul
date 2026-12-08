import AsyncStorage from '@react-native-async-storage/async-storage';

import { normalizeBookLanguage } from '../constants/languages';
import { EXAMPLE_BATCH_MAX, fetchExampleSentences } from './api/exampleSentences';
import { savedWordMeaning } from './audioReview';
import { getReaderLevel, getVocabContexts } from './Database';
import { getRuntimeInterfaceLanguage } from './interfaceLanguage';
import { describeLevel, levelRange } from './levelSummary';

// One short example sentence per saved word, for Learn's cards and the
// worksheet. The backend writes it at the reader's level from the book
// sentence the word was saved from (services/api/exampleSentences.js); this
// keeps the answers on the phone, so each word is asked for once. When the
// server has nothing (offline, a daily limit, a sentence that failed its
// checks) the word gets the clause of its book sentence that holds it,
// marked `fromBook`, so there is always something to show.

const STORE_PREFIX = '@examples/v1';
const memory = new Map(); // storeKey -> { [wordKey]: { sentence, translation } }
const inflight = new Map(); // `${storeKey}|${wordKey}` -> Promise

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

export const exampleWordKey = (word) => `${clean(word?.word)}|${savedWordMeaning(word)}`;

const storeKeyFor = (language, interfaceLanguage) => `${STORE_PREFIX}/${language}/${interfaceLanguage}`;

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

const saveStore = async (storeKey) => {
  try {
    await AsyncStorage.setItem(storeKey, JSON.stringify(memory.get(storeKey) || {}));
  } catch {
    // Asked again next time.
  }
};

// The reader's level, as the prompt names it: "B1" / "HSK 3", or for Korean
// "about 1,500 words".
export const levelForPrompt = (language, theta, variance = 0) => {
  const described = describeLevel(language, levelRange(theta, variance));
  if (!described) return 'beginner';
  if (described.beginner?.estimate) return 'beginner';
  if (described.kind === 'tiers') return described.estimate || 'beginner';
  return described.estimate ? `knows about ${described.estimate} words` : 'beginner';
};

const CLAUSE_BREAK = /[,;:!?。，、；：！？.…—–]+\s*/;
const CLAUSE_MAX = 60;

// The part of the book sentence around the word: the clause that holds it,
// cut to about 60 characters around the word when the clause is longer.
export const bookClause = (sentence, word) => {
  const text = clean(sentence).replace(/\s+/g, ' ');
  const target = clean(word);
  if (!text) return '';
  const stem = target.replace(/(하다|되다|다)$/, '') || target;
  const clauses = text.split(CLAUSE_BREAK).map((part) => part.trim()).filter(Boolean);
  const lower = (value) => value.toLowerCase();
  const clause = clauses.find((part) => lower(part).includes(lower(stem))) || text;
  if (clause.length <= CLAUSE_MAX) return clause;
  const at = Math.max(0, lower(clause).indexOf(lower(stem)));
  const start = Math.max(0, at - Math.floor((CLAUSE_MAX - stem.length) / 2));
  const piece = clause.slice(start, start + CLAUSE_MAX).trim();
  return `${start > 0 ? '…' : ''}${piece}${start + CLAUSE_MAX < clause.length ? '…' : ''}`;
};

const latestContext = async (word, ownerId) => {
  try {
    const contexts = await getVocabContexts(word.word, word.hanja, word.def, 1, word.language ?? 'ko', { ownerId });
    return contexts[0] ?? null;
  } catch {
    return null;
  }
};

/**
 * Example sentences for saved words, from the phone's store, then the server
 * for the rest (in batches), then the book's clause. Resolves to a Map of
 * exampleWordKey(word) -> { sentence, translation, fromBook }.
 */
export const getExampleSentences = async (words = [], { language, ownerId, fetchMissing = true } = {}) => {
  const lang = normalizeBookLanguage(language ?? words[0]?.language ?? 'ko');
  const interfaceLanguage = getRuntimeInterfaceLanguage() || 'en';
  const storeKey = storeKeyFor(lang, interfaceLanguage);
  const store = await loadStore(storeKey);
  const result = new Map();
  const missing = [];
  const seen = new Set();
  words.forEach((word) => {
    const key = exampleWordKey(word);
    if (!clean(word?.word) || seen.has(key)) return;
    seen.add(key);
    if (store[key]) result.set(key, { ...store[key], fromBook: false });
    else missing.push(word);
  });
  if (missing.length === 0) return result;

  const contexts = new Map(await Promise.all(missing.map(async (word) => [exampleWordKey(word), await latestContext(word, ownerId)])));

  if (fetchMissing) {
    let level = 'beginner';
    try {
      const state = await getReaderLevel({ ownerId, language: lang });
      level = levelForPrompt(lang, state.theta, state.variance);
    } catch {
      // A beginner's sentence still helps.
    }
    for (let start = 0; start < missing.length; start += EXAMPLE_BATCH_MAX) {
      const batch = missing.slice(start, start + EXAMPLE_BATCH_MAX);
      const items = batch.map((word, index) => {
        const context = contexts.get(exampleWordKey(word));
        return {
          id: String(start + index),
          word: clean(word.word),
          meaning: savedWordMeaning(word),
          sentence: clean(context?.sentence),
          book: clean(context?.sourceBookTitle || word.source_book_title),
        };
      });
      const flightKey = `${storeKey}|${items.map((item) => `${item.word}|${item.meaning}`).join('/')}`;
      try {
        if (!inflight.has(flightKey)) {
          inflight.set(flightKey, fetchExampleSentences({ bookLanguage: lang, language: interfaceLanguage, level, items }));
        }
        const examples = await inflight.get(flightKey);
        batch.forEach((word, index) => {
          const example = examples[String(start + index)];
          if (example?.sentence) {
            const value = { sentence: example.sentence, translation: clean(example.translation) };
            store[exampleWordKey(word)] = value;
            result.set(exampleWordKey(word), { ...value, fromBook: false });
          }
        });
      } catch (error) {
        console.warn('[examples] fetch failed:', error?.message ?? error);
      } finally {
        inflight.delete(flightKey);
      }
    }
    await saveStore(storeKey);
  }

  missing.forEach((word) => {
    const key = exampleWordKey(word);
    if (result.has(key)) return;
    const clause = bookClause(contexts.get(key)?.sentence, word.word);
    if (clause) result.set(key, { sentence: clause, translation: '', fromBook: true });
  });
  return result;
};

// Tests only.
export const resetExampleMemory = () => {
  memory.clear();
  inflight.clear();
};
