// The word families of the reader's panel, by the book's language.

import { fetchEnFamilies, hasEnFamilies, withEnFamilyWord } from './enFamilies';
import { fetchHanjaFamilies, withHanjaFamilyWord, wordParts } from './hanjaFamilies';
import { fetchZhFamilies, withZhFamilyWord, zhWordParts } from './zhFamilies';

const FAMILIES = {
  ko: { outline: ({ word, hanja }) => wordParts(word, hanja), fetch: fetchHanjaFamilies, withWord: withHanjaFamilyWord },
  zh: { outline: ({ word }) => zhWordParts(word), fetch: fetchZhFamilies, withWord: withZhFamilyWord },
  // Spelling doesn't give away an English word's parts.
  en: { outline: () => [], fetch: fetchEnFamilies, withWord: withEnFamilyWord },
};

export const hasWordFamilies = (language) => language in FAMILIES;

/** Whether an English word has a family to pull the panel out for. Resolves false when that can't be told. */
export const hasEnglishFamily = (word) => hasEnFamilies(word);

/** A word's parts as far as its spelling tells, before any lookup. */
export const outlineWordParts = (language, request) => FAMILIES[language]?.outline(request) ?? [];

export const fetchWordFamilies = (language, request) => (
  FAMILIES[language]?.fetch(request) ?? Promise.resolve({ parts: [], bestIndex: 0 })
);

/** The lookup result for a word opened from a family row, which must show that very word. */
export const withFamilyWord = (language, result, familyWord) => (
  familyWord && hasWordFamilies(language) ? FAMILIES[language].withWord(result, familyWord) : result
);
