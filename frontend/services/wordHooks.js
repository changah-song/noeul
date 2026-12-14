import AsyncStorage from '@react-native-async-storage/async-storage';

import { normalizeBookLanguage } from '../constants/languages';
import { fetchWordHook } from './api/wordHooks';
import { savedWordHanja, savedWordMeaning } from './audioReview';
import { exampleWordKey } from './exampleWordKey';
import { getRuntimeInterfaceLanguage } from './interfaceLanguage';
import { getWordReading } from './wordReading';

// The things a saved word's Learn page gives the learner to remember it by
// (services/api/wordHooks.js, backend word_hooks.py): the first sentence it
// was saved from, translated with the word marked; memory tricks; and the
// word taken apart. Each is asked for when the learner wants it and then kept
// on the phone, per word and interface language, until they clear it.
//
// Per word: {
//   sentence:  { source, hook }         the translated first sentence
//   trick:     { attempt, hook }        the tricks on show
//   seenTricks: [text]                  every trick shown, so "another" is new
//   nextAttempt: n                      the attempt the next ask uses
//   breakdown: { hook }
// }

const STORE_PREFIX = '@word-hooks/v1';
const SEEN_TRICKS_MAX = 9;
const memory = new Map(); // storeKey -> { [wordKey]: entry }
const inflight = new Map(); // `${storeKey}|${wordKey}|${kind}|${attempt}` -> Promise

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

const scopeFor = (word, language) => {
  const lang = normalizeBookLanguage(language ?? word?.language ?? 'ko');
  const interfaceLanguage = getRuntimeInterfaceLanguage() || 'en';
  return { lang, interfaceLanguage, storeKey: `${STORE_PREFIX}/${lang}/${interfaceLanguage}` };
};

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
    // Kept in memory for this session; asked again after a restart.
  }
};

/** What is kept for this word: { sentence, trick, breakdown } (each may be null). */
export const getStoredWordHooks = async (word, { language, sentence = '' } = {}) => {
  const { storeKey } = scopeFor(word, language);
  const entry = (await loadStore(storeKey))[exampleWordKey(word)] || {};
  const source = clean(sentence);
  return {
    // A translation of another sentence (the word's first context changed) is not shown.
    sentence: entry.sentence && (!source || entry.sentence.source === source) ? entry.sentence.hook : null,
    trick: entry.trick?.hook ?? null,
    breakdown: entry.breakdown?.hook ?? null,
  };
};

/**
 * Ask the server for one hook and keep it. `kind` is sentence | trick |
 * breakdown; `sentence` is the book sentence the word was first saved from.
 * A trick asked for again (`another`) comes back different from every trick
 * already shown. Resolves to the hook; throws on a server error.
 */
export const requestWordHook = async (word, kind, { language, sentence = '', another = false } = {}) => {
  const { lang, interfaceLanguage, storeKey } = scopeFor(word, language);
  const store = await loadStore(storeKey);
  const key = exampleWordKey(word);
  const entry = store[key] || {};
  const attempt = kind === 'trick' ? Number(entry.nextAttempt) || 0 : 0;
  if (kind === 'trick' && !another && entry.trick?.hook) return entry.trick.hook;
  const flightKey = `${storeKey}|${key}|${kind}|${attempt}`;
  if (!inflight.has(flightKey)) {
    inflight.set(flightKey, fetchWordHook({
      kind,
      bookLanguage: lang,
      language: interfaceLanguage,
      word: clean(word?.word),
      meaning: savedWordMeaning(word),
      reading: getWordReading(word),
      hanja: savedWordHanja(word) || clean(word?.hanja),
      sentence: clean(sentence),
      attempt,
      avoid: kind === 'trick' ? (entry.seenTricks || []).slice(-SEEN_TRICKS_MAX) : [],
    }).finally(() => inflight.delete(flightKey)));
  }
  const hook = await inflight.get(flightKey);
  if (!hook) return null;
  const next = { ...(store[key] || {}) };
  if (kind === 'sentence') {
    next.sentence = { source: clean(sentence), hook };
  } else if (kind === 'trick') {
    next.trick = { attempt, hook };
    next.nextAttempt = attempt + 1;
    const texts = (hook.tricks || []).map((trick) => trick.text).filter(Boolean);
    next.seenTricks = [...(next.seenTricks || []), ...texts].slice(-SEEN_TRICKS_MAX);
  } else {
    next.breakdown = { hook };
  }
  store[key] = next;
  await saveStore(storeKey);
  return hook;
};

/** Forget one hook for this word (the tricks seen stay remembered, so a new ask is new). */
export const clearWordHook = async (word, kind, { language } = {}) => {
  const { storeKey } = scopeFor(word, language);
  const store = await loadStore(storeKey);
  const key = exampleWordKey(word);
  if (!store[key]?.[kind]) return;
  const next = { ...store[key] };
  delete next[kind];
  store[key] = next;
  await saveStore(storeKey);
};

/**
 * Split a sentence around a marked piece of it, for colouring: [{ text, mark }].
 * The mark is the first place `piece` occurs; no mark when it isn't there.
 */
export const splitOnMark = (text, piece) => {
  const value = typeof text === 'string' ? text : '';
  const target = clean(piece);
  if (!value) return [];
  if (!target) return [{ text: value, mark: false }];
  const lower = value.toLowerCase();
  const at = lower.indexOf(target.toLowerCase());
  if (at < 0) return [{ text: value, mark: false }];
  return [
    { text: value.slice(0, at), mark: false },
    { text: value.slice(at, at + target.length), mark: true },
    { text: value.slice(at + target.length), mark: false },
  ].filter((part) => part.text);
};

// Where a word shows up in its sentence's translation, when the server didn't
// say: the first of `candidates` (the word's own translation, then its
// dictionary senses) found there, as it is written in the translation. In
// spaced languages a candidate starts on a word boundary and may take an
// ending on (rabbit → rabbits, 토끼 → 토끼가); in ja/zh/th it is plain text.
// '' when none is found, or when the hit would be most of the sentence.
const UNSPACED = new Set(['ja', 'zh', 'th']);
const HANGUL = /[\u3131-\u318e\uac00-\ud7a3]/;
const isLetter = (ch) => Boolean(ch) && (ch.toLowerCase() !== ch.toUpperCase() || /[0-9\u0590-\u05ff\u0600-\u06ff\u0900-\u097f]/.test(ch) || HANGUL.test(ch));
// Endings a word may grow in the translation (rabbit → rabbits, Hase → Hasen),
// or any short Korean particle; not any letters at all (car ≠ carrot).
const ENDING = /^(s|es|e|d|ed|n|en|er|ing)$/i;
const grewBy = (extra) => !extra || ENDING.test(extra) || [...extra].every((ch) => HANGUL.test(ch));

const meaningCandidates = (value) => String(value || '')
  .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
  .split(/[;,/、，；]|\s[-–—]\s/)
  .map((piece) => piece.trim()
    .replace(/^(to|a|an|the)\s+/i, '')
    .replace(/[.!?…:"'“”‘’]+$/g, '')
    .trim())
  .filter((piece) => piece.length >= 2);

const findSpan = (text, phrase, spaced) => {
  const lower = text.toLowerCase();
  const target = phrase.toLowerCase();
  for (let at = lower.indexOf(target); at >= 0; at = lower.indexOf(target, at + 1)) {
    if (!spaced) return text.slice(at, at + target.length);
    if (isLetter(text[at - 1])) continue;
    let end = at + target.length;
    let extra = 0;
    while (extra < 3 && isLetter(text[end])) {
      end += 1;
      extra += 1;
    }
    if (isLetter(text[end]) || !grewBy(text.slice(at + target.length, end))) continue;
    return text.slice(at, end);
  }
  return '';
};

export const findInTranslation = (translation, candidates = [], language = 'en') => {
  const text = typeof translation === 'string' ? translation : '';
  if (!text) return '';
  const spaced = !UNSPACED.has(String(language || '').slice(0, 2));
  const seen = new Set();
  for (const candidate of candidates.flatMap(meaningCandidates)) {
    const key = candidate.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const span = findSpan(text, candidate, spaced);
    if (span && span.length <= text.length * 0.6) return span;
  }
  return '';
};

// Tests only.
export const resetWordHookMemory = () => {
  memory.clear();
  inflight.clear();
};
