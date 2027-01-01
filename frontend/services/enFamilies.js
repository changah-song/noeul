// Word families for an English word: its prefixes, roots, suffixes and base
// words, each with its meaning and the other words that share it (inspect = in-
// "into" + spect "look", like respect and spectator). All of it is on the phone;
// only meanings with no value in the interface language are translated.

import { normalizeInterfaceLanguageCode } from '../constants/languages';
import { translateContentTexts } from './contentTranslation';
import { getEnFamilyRows, getEnPartRows, getEnWordRow, hasEnFamily } from './enFamilyDatabase';
import {
  bestPartIndex, cleanValue, firstFallback, groupFamily, isWithinLevel, loadReaderKnowledge, rowAsResult,
} from './familyWords';

const PART_MEANING_COLUMNS = { en: 'en', ko: 'ko', zh: 'zh', 'zh-Hant': 'zh_hant' };

const normalizeWord = (word) => cleanValue(word).toLowerCase();

// A prefix is written in-, a suffix -ness; a root or a word by itself.
const titleOf = (row, word) => {
  if (row.kind === 'base') return row.name;
  const piece = row.piece || word.slice(row.start, row.start + row.length);
  return { prefix: `${piece}-`, suffix: `-${piece}` }[row.kind] ?? piece;
};

const isAffix = (row) => row.kind === 'prefix' || row.kind === 'suffix';

// The heart of the word first: -er always has more known words than spect, and
// they say less about inspector.
const openingIndex = (parts) => {
  const hasWords = (part) => part.known.length + part.fresh.length > 0;
  const stems = parts.filter((part) => !part.isAffix && hasWords(part));
  return stems.length > 0 ? parts.indexOf(stems[bestPartIndex(stems)]) : bestPartIndex(parts);
};

const fillTranslations = async (parts, language) => {
  const missing = (items, key) => items.filter((item) => !item[key]).map((item) => item.english);
  const words = parts.flatMap((part) => [...part.known, ...part.fresh]);
  const texts = [...new Set([...missing(parts, 'meaning'), ...missing(words, 'definition')].filter(Boolean))];
  if (texts.length === 0) return { parts };
  const table = await translateContentTexts(texts, language, { kind: 'other' });
  const fill = (key) => (item) => (
    item[key] ? item : { ...item, [key]: table.translations.get(item.english) || item.english }
  );
  return {
    parts: parts.map(fill('meaning')).map((part) => ({
      ...part, known: part.known.map(fill('definition')), fresh: part.fresh.map(fill('definition')),
    })),
    englishFallback: firstFallback(table),
  };
};

// Before its translation arrives a meaning shows in English.
const inEnglishForNow = (parts) => {
  const fill = (key) => (item) => (item[key] ? item : { ...item, [key]: item.english });
  return parts.map(fill('meaning')).map((part) => ({
    ...part, known: part.known.map(fill('definition')), fresh: part.fresh.map(fill('definition')),
  }));
};

/**
 * fetchEnFamilies — { parts: [{ character, title, note, meaning, known, fresh,
 * isSelf }], bestIndex, englishFallback }. `isSelf` marks a word that is its own
 * only part (happy), which needs no tile. No parts when there is nothing to show.
 */
export const fetchEnFamilies = async ({ word, interfaceLanguage = 'en', ownerId, onPartial } = {}) => {
  const language = normalizeInterfaceLanguageCode(interfaceLanguage) || 'en';
  const listed = await getEnWordRow(normalizeWord(word));
  if (!listed) return { parts: [], bestIndex: 0 };
  const [{ theta, familiar }, allRows] = await Promise.all([
    loadReaderKnowledge({ ownerId, language: 'en' }),
    getEnPartRows(listed.id, language),
  ]);
  const rows = allRows.filter((row, index) => allRows.findIndex((other) => other.id === row.id) === index);
  const meaningColumn = PART_MEANING_COLUMNS[language];
  const parts = (await Promise.all(rows.map(async (row) => {
    const family = await getEnFamilyRows(row.id, listed.id, language);
    return {
      character: String(row.id),
      title: titleOf(row, listed.word),
      note: '',
      isAffix: isAffix(row),
      isSelf: rows.length === 1 && row.name === listed.word && row.kind === 'base',
      meaning: cleanValue(row.kind === 'base'
        ? (language === 'en' ? row.definition : row.equivalent)
        : row[meaningColumn]),
      english: cleanValue(row.kind === 'base' ? row.definition : row.en),
      ...groupFamily(family.map((entry) => ({
        word: entry.word,
        note: '',
        definition: cleanValue(language === 'en' ? entry.definition : entry.equivalent),
        english: cleanValue(entry.definition),
        sharedIndex: entry.start,
        sharedLength: entry.length,
        spelling: entry.word,
        isKnown: familiar.has(entry.word) || isWithinLevel(theta, entry.difficulty),
      }))),
    };
  })));
  if (parts.every((part) => part.known.length + part.fresh.length === 0)) return { parts: [], bestIndex: 0 };
  const bestIndex = openingIndex(parts);
  if (language === 'en') return { parts, bestIndex };
  onPartial?.({ parts: inEnglishForNow(parts), bestIndex });
  return { ...(await fillTranslations(parts, language)), bestIndex };
};

export const hasEnFamilies = (word) => hasEnFamily(normalizeWord(word)).catch(() => false);

/** The lookup result for a word opened from a row: the row itself when the dictionary has nothing. */
export const withEnFamilyWord = (result, familyWord) => rowAsResult(result, familyWord);
