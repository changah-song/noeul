// Audio review (Learn tab): what the voice reads for each saved word. By
// default, the word, its short meaning in the learner's language, a sentence
// the word was met in, and that sentence's translation, with short pauses in
// between, so a list can be played hands-free (on a commute).
//
// Pure helpers; the player (components/Learn/AudioReview.js) fetches the
// sentences and translations and drives the voice.

import { normalizeBookLanguage } from '../constants/languages';

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

const MEANING_MAX = 60;
// A gloss lists equivalents ("이름, 성함, 명칭, 평판"); a few are enough to hear.
const GLOSS_MAX_ITEMS = 3;
// Gaps between the parts, and after a word before the next one starts.
export const AUDIO_REVIEW_PAUSES = {
  afterWord: 450,
  afterMeaning: 800,
  afterSentence: 450,
  betweenWords: 1300,
};

// The meaning to read aloud: the first sense of a saved definition, without
// its numbering or asides, and short ("뜻 1; 뜻 2" -> "뜻 1").
export const shortMeaning = (definition) => {
  const lines = String(definition ?? '').split('\n').map(clean).filter(Boolean);
  const first = (lines[0] || '').replace(/^\d+[.)]\s*/, '');
  // Asides in parentheses and grammar notes in brackets ("[that(+ 절); …]")
  // go first, so a ";" inside them doesn't cut the sense.
  const bare = first.replace(/\[[^\]]*\]|［[^］]*］/g, ' ').replace(/\([^)]*\)|（[^）]*）/g, ' ');
  const sense = clean(bare.split(/[;；]/)[0])
    .replace(/\s+([.,:!?。])/g, '$1')
    // "것. [note]." leaves "것.." once the note is gone.
    .replace(/([.。])[.。]+/g, '$1');
  if (sense.length <= MEANING_MAX) return sense;
  const cut = sense.slice(0, MEANING_MAX);
  const lastBreak = Math.max(cut.lastIndexOf(','), cut.lastIndexOf('，'), cut.lastIndexOf(' '));
  return (lastBreak > 20 ? cut.slice(0, lastBreak) : cut).trim();
};

// The meaning to read when the dictionary has a short gloss for the word
// (the equivalents shown in the lookup panel), else the saved definition's
// first sense. Saved English definitions are long senses, so the gloss reads
// far better aloud.
export const spokenMeaning = ({ gloss, definition } = {}) => {
  const items = clean(gloss).split(/[;；]/)[0].split(/[,，、]/).map(clean).filter(Boolean);
  if (items.length > 0) return items.slice(0, GLOSS_MAX_ITEMS).join(', ');
  return shortMeaning(definition);
};

// The meaning a saved word is shown with (Learn's lists and cards, the
// writing practice, the worksheet, the reader's saved-words panel): the
// dictionary's short equivalents when this device has them (`gloss`, joined
// in from dictionary_cache by viewData), else the saved definition's first
// sense. The saved definition itself stays as it is: it is part of how a
// saved word is identified, and the word's own page shows it in full.
// A saved definition that is already short (Korean saves the equivalents,
// "honesty; integrity") is shown whole.
const SHORT_DEFINITION_MAX = 30;
// A Chinese dictionary pointer carries the pinyin of the word it points to
// ("see 開金|开金[kai1 jin1]"). Shown next to the word's own pinyin it reads as
// a second one, so it goes, and so does the Traditional half of the pair.
const POINTER_PINYIN_RE = /\s*\[(?:[A-Za-zü:]+[1-5]\s*)+\]/g;
const TRAD_SIMP_PAIR_RE = /[\u3400-\u9fff]+\|([\u3400-\u9fff]+)/g;
const withoutPointerPinyin = (meaning) => clean(
  meaning.replace(POINTER_PINYIN_RE, '').replace(TRAD_SIMP_PAIR_RE, '$1')
);

export const savedWordMeaning = (row) => {
  const definition = clean(row?.def);
  const glossMeaning = clean(row?.gloss) ? spokenMeaning({ gloss: row.gloss }) : '';
  if (glossMeaning) return withoutPointerPinyin(glossMeaning);
  if (definition.length <= SHORT_DEFINITION_MAX && !String(row?.def ?? '').trim().includes('\n')) {
    return withoutPointerPinyin(definition);
  }
  return shortMeaning(row?.def);
};

// The form shown beside a saved word: its hanja (Korean). Chinese words have
// none of their own; a Latin value there is a reading that slipped in, and
// the row already shows the pinyin with the meaning.
export const savedWordHanja = (row) => {
  const hanja = clean(row?.hanja);
  if (!hanja || hanja === 'N/A') return '';
  if (normalizeBookLanguage(row?.language ?? 'ko') === 'zh'
    && (!/[\u3400-\u9fff]/.test(hanja) || hanja === clean(row?.word))) {
    return '';
  }
  return hanja;
};

// The sentence to read: of the sentences the word was met in, the shortest
// reasonable one (shorter sentences carry fewer other hard words). Very
// short fragments and very long passages are skipped when anything else is
// there.
const SENTENCE_MIN = 12;
const SENTENCE_MAX = 160;
export const pickSentence = (contexts = [], word = '') => {
  const target = clean(word).toLowerCase();
  const sentences = [...new Set((Array.isArray(contexts) ? contexts : [])
    .map((context) => clean(typeof context === 'string' ? context : context?.sentence))
    .filter(Boolean))];
  if (sentences.length === 0) return null;
  const withWord = target
    ? sentences.filter((sentence) => sentence.toLowerCase().includes(target))
    : [];
  const pool = withWord.length > 0 ? withWord : sentences;
  const fitting = pool.filter((sentence) => sentence.length >= SENTENCE_MIN && sentence.length <= SENTENCE_MAX);
  const candidates = fitting.length > 0 ? fitting : pool;
  return [...candidates].sort((a, b) => a.length - b.length)[0];
};

// How many times the word and its meaning are read before the sentence.
export const AUDIO_REVIEW_REPEATS = [1, 2, 3, 5];

const speaker = ({ rate, pitch = 1, voices = {} }) => {
  const items = [];
  const say = (text, locale, pauseMs) => {
    const spoken = clean(text);
    if (!spoken) return;
    items.push({ text: spoken, locale, rate, pitch, voice: voices?.[locale] || null });
    if (pauseMs) items.push({ pauseMs });
  };
  return { items, say };
};

// The word and its meaning, `repeat` times (utterances for
// listenPlayer.speakSequence).
export const buildAudioReviewWordPart = ({
  word,
  meaning,
  targetLocale,
  interfaceLocale,
  repeat = 1,
  ...voice
}) => {
  const { items, say } = speaker(voice);
  const times = Math.max(1, Math.min(10, Math.round(Number(repeat) || 1)));
  for (let index = 0; index < times; index += 1) {
    say(word, targetLocale, AUDIO_REVIEW_PAUSES.afterWord);
    say(meaning, interfaceLocale, AUDIO_REVIEW_PAUSES.afterMeaning);
  }
  return items;
};

// The sentence and its translation, then the pause before the next word.
// Missing parts (no sentence, no translation yet) are skipped.
export const buildAudioReviewSentencePart = ({
  sentence,
  translation,
  targetLocale,
  interfaceLocale,
  ...voice
}) => {
  const { items, say } = speaker(voice);
  say(sentence, targetLocale, AUDIO_REVIEW_PAUSES.afterSentence);
  say(translation, interfaceLocale, 0);
  items.push({ pauseMs: AUDIO_REVIEW_PAUSES.betweenWords });
  return items;
};

// The utterances for one word: the word part, then the sentence part.
export const buildAudioReviewScript = (args) => [
  ...buildAudioReviewWordPart(args),
  ...buildAudioReviewSentencePart(args),
];

// Words met in the same sentence, moved next to each other (where the first
// of them was), so audio review reads that sentence once for all of them.
// `sentenceOf(item)` is the sentence an item will be read with, or null.
export const groupBySentence = (items, sentenceOf) => {
  const groups = new Map();
  items.forEach((item, index) => {
    const sentence = clean(sentenceOf(item, index));
    const key = sentence ? `s:${sentence}` : `i:${index}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });
  return [...groups.values()].flat();
};
