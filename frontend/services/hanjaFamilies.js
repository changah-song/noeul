// Word families for a Korean word written in hanja (공감 共感): its characters,
// each with its meaning and the other words that share it, sorted by what this
// reader knows. Everything comes from the phone's own databases; only meanings
// with no value in the interface language are translated (contentTranslation).

import { normalizeInterfaceLanguageCode } from '../constants/languages';
import { translateContentTexts } from './contentTranslation';
import {
  bestPartIndex, cleanValue, firstFallback, groupFamily, isWithinLevel, loadReaderKnowledge,
} from './familyWords';
import { getHanjaCharacterRows, getHanjaFamilyRows } from './hanjaDatabase';

const HANJA_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const HANGUL_RE = /^[\uAC00-\uD7A3]+$/;

// Endings that make a verb, adjective or adverb of a noun: 공감하다 is 공감
// again, not another word to learn.
const DERIVED_ENDINGS = ['스럽다', '시키다', '당하다', '하다', '되다', '롭다', '적', '히'];

export const hanjaCharactersOf = (value) => (
  Array.from(cleanValue(value).normalize('NFC')).filter((char) => HANJA_RE.test(char))
);

/** 공감하다 → 공감; a word with no such ending, or only one syllable before it, is itself. */
export const baseWord = (word) => {
  const text = cleanValue(word);
  const ending = DERIVED_ENDINGS.find((candidate) => text.endsWith(candidate) && text.length > candidate.length + 1);
  return ending ? text.slice(0, -ending.length) : text;
};

/** Where `character` sits in the word's spelling (共感 感 → 1), or -1 when it can't be told. */
export const sharedSyllableIndex = (hangul, hanja, character) => {
  const written = Array.from(cleanValue(hanja).normalize('NFC'));
  return written.length === Array.from(cleanValue(hangul)).length ? written.indexOf(character) : -1;
};

// The first sound rule writes one reading several ways (락/낙, 녀/여, 력/역).
const SOFT_INITIALS = new Set([2, 5, 11]); // ㄴ ㄹ ㅇ
export const isSameReading = (left, right) => {
  if (left === right) return true;
  if (!left || !right) return false;
  const split = (syllable) => {
    const code = syllable.charCodeAt(0) - 0xac00;
    return [Math.floor(code / 588), code % 588];
  };
  const [leftInitial, leftRest] = split(left);
  const [rightInitial, rightRest] = split(right);
  return leftRest === rightRest && SOFT_INITIALS.has(leftInitial) && SOFT_INITIALS.has(rightInitial);
};

const shortDefinition = (definition) => (
  cleanValue(definition).split(';').map((sense) => sense.trim()).filter(Boolean).slice(0, 2).join('; ')
);

/**
 * sortFamily — one character's words in two groups, easiest first:
 *   known  words the reader saved, ticked as known in the past, or easy enough
 *          for their level that the reader leaves them uncoloured
 *   fresh  the rest
 * Verb forms of a word already there, and the word itself, are left out.
 * Compounds of a family word (대학생 beside 대학) go last in their group.
 */
export const sortFamily = ({ rows, sourceWord, character, theta = 0, familiar = new Set() }) => {
  const source = baseWord(sourceWord);
  const byBase = new Map();
  [...(rows ?? [])]
    .sort((left, right) => (left.difficulty - right.difficulty) || (left.hangul.length - right.hangul.length))
    .forEach((row) => {
      const hangul = cleanValue(row.hangul);
      const base = baseWord(hangul);
      if (!HANGUL_RE.test(hangul) || hangul.length < 2 || base === source) return;
      const key = `${base}|${hanjaCharactersOf(row.hanja).join('')}`;
      const existing = byBase.get(key);
      // The plain word stands for its verb, and is as easy as the easier of them.
      if (!existing) byBase.set(key, { ...row, hangul, forms: [hangul] });
      else {
        existing.forms.push(hangul);
        if (hangul === base && existing.hangul !== base) {
          byBase.set(key, { ...row, hangul, difficulty: existing.difficulty, forms: existing.forms });
        }
      }
    });

  return groupFamily([...byBase.values()].map((word) => ({
    word: word.hangul,
    // ▽ marks an irregular reading in the source dictionary.
    note: cleanValue(word.hanja).replace(/▽/g, ''),
    definition: shortDefinition(word.definition),
    definitionEnglish: shortDefinition(word.definition_english),
    sharedIndex: sharedSyllableIndex(word.hangul, word.hanja, character),
    spelling: hanjaCharactersOf(word.hanja).join(''),
    isKnown: word.forms.some((form) => familiar.has(form)) || isWithinLevel(theta, word.difficulty),
  })));
};

const fillTranslations = async (parts, interfaceLanguage) => {
  const meanings = parts.filter((part) => !part.meaning && part.meaningEnglish).map((part) => part.meaningEnglish);
  const words = parts.flatMap((part) => [...part.known, ...part.fresh])
    .filter((word) => !word.definition && word.definitionEnglish);
  if (meanings.length === 0 && words.length === 0) return { parts };
  const [meaningTable, wordTable] = await Promise.all([
    translateContentTexts(meanings, interfaceLanguage, { kind: 'hanja_meaning' }),
    translateContentTexts(words.map((word) => word.definitionEnglish), interfaceLanguage, { kind: 'hanja_word_definition' }),
  ]);
  const fillWord = (word) => (word.definition ? word : {
    ...word,
    definition: wordTable.translations.get(word.definitionEnglish) || word.definitionEnglish,
  });
  const translated = parts.map((part) => ({
    ...part,
    meaning: part.meaning || meaningTable.translations.get(part.meaningEnglish) || part.meaningEnglish,
    known: part.known.map(fillWord),
    fresh: part.fresh.map(fillWord),
  }));
  return { parts: translated, englishFallback: firstFallback(meaningTable, wordTable) };
};

/** The parts of a word as far as its spelling tells, before any lookup: [{ character, title, note }]. */
export const wordParts = (word, hanja) => {
  const seen = new Set();
  return hanjaCharactersOf(hanja)
    .map((character) => ({
      character,
      title: Array.from(cleanValue(word))[sharedSyllableIndex(baseWord(word), hanjaStem(hanja), character)] ?? '',
      note: character,
    }))
    .filter(({ character }) => !seen.has(character) && seen.add(character));
};

// 共感하다 → 共感, to line up with the base word.
const hanjaStem = (hanja) => baseWord(cleanValue(hanja));

/**
 * fetchHanjaFamilies — { parts: [{ character, title, note, meaning, known,
 * fresh }], bestIndex, englishFallback }, the last saying why some meanings
 * stayed English. `onPartial` gets the parts before translation, so a slow
 * network never holds back what the phone already has.
 */
export const fetchHanjaFamilies = async ({ word, hanja, interfaceLanguage = 'en', ownerId, onPartial } = {}) => {
  const language = normalizeInterfaceLanguageCode(interfaceLanguage) || 'en';
  const outline = wordParts(word, hanja);
  if (outline.length === 0) return { parts: [], bestIndex: 0 };

  const [{ theta, familiar }, families] = await Promise.all([
    loadReaderKnowledge({ ownerId, language: 'ko' }),
    Promise.all(outline.map(async ({ character, title }) => {
      const readings = await getHanjaCharacterRows(character, language);
      const reading = readings.find((row) => isSameReading(row.eum, title)) ?? readings[0] ?? null;
      const rows = await getHanjaFamilyRows(character, language);
      return {
        reading,
        // 樂 is 악 in music and 락 in joy: keep to the reading at hand.
        rows: readings.length > 1 && reading
          ? rows.filter((row) => isSameReading(row.eum, reading.eum))
          : rows,
      };
    })),
  ]);
  const parts = outline.map(({ character, title, note }, index) => {
    const { reading, rows } = families[index];
    return {
      character,
      title: title || reading?.eum || '',
      note,
      // A Korean reader knows a character by its gloss: 느낄 감.
      meaning: cleanValue(language === 'ko' ? reading?.hun_korean : reading?.hun_display),
      meaningEnglish: cleanValue(reading?.hun_english),
      ...sortFamily({ rows, sourceWord: word, character, theta, familiar }),
    };
  });
  const bestIndex = bestPartIndex(parts);
  if (language === 'en') return { parts, bestIndex };
  onPartial?.({ parts, bestIndex });
  return { ...(await fillTranslations(parts, language)), bestIndex };
};

/**
 * withHanjaFamilyWord — the lookup result for a word opened from a family row.
 * Many words share a spelling (감상 is 感想, 感傷 and 鑑賞), and the dictionary may
 * answer with another of them: put the row's own word first, and show the row
 * itself when the dictionary doesn't have it (or couldn't be reached).
 */
export const withHanjaFamilyWord = (result, familyWord) => {
  const wanted = hanjaCharactersOf(familyWord.note).join('');
  const isWanted = (entry) => hanjaCharactersOf(entry?.hanja || entry?.origin).join('') === wanted;
  const base = { ...result, stems: [familyWord.word], needsLiveFetch: false, liveError: null };

  const cached = (result?.cachedResults ?? []).find(isWanted);
  if (cached) return { ...base, cachedResults: [cached], dictionaryData: [[]] };
  const live = (result?.dictionaryData ?? []).find((entries) => entries?.some(isWanted));
  if (live) {
    return {
      ...base,
      cachedResults: [],
      dictionaryData: [[...live.filter(isWanted), ...live.filter((entry) => !isWanted(entry))]],
    };
  }
  return {
    ...base,
    cachedResults: [{
      stem: familyWord.word, word: familyWord.word, hanja: familyWord.note, definition: familyWord.definition,
    }],
    dictionaryData: [[]],
  };
};
