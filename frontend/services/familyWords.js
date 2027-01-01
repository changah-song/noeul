// What word families in every language share: what the reader already knows,
// how a family is grouped, and how missing meanings get translated. The
// language's own data is in hanjaFamilies.js, zhFamilies.js and enFamilies.js.

import { UNDERLINE_KNOWN_CEILING, difficultyFromPercentile, pKnown } from './abilityModel';
import { getAllRelatedKnownWords, getProfileAbility, getSavedWordSet } from './Database';

// The most words kept of each group, for one part.
export const FAMILY_GROUP_LIMIT = 8;

export const cleanValue = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * { theta, familiar }: the reader's level, and the words they saved or ticked
 * as known in the old hanja panel.
 */
export const loadReaderKnowledge = async (scope) => {
  const [ability, relations, saved] = await Promise.all([
    getProfileAbility(scope).catch(() => null),
    getAllRelatedKnownWords(scope).catch(() => []),
    getSavedWordSet(scope).catch(() => new Set()),
  ]);
  return {
    theta: Number.isFinite(Number(ability?.theta)) ? Number(ability.theta) : 0,
    familiar: new Set([...saved, ...relations.map((relation) => relation.relatedWord)]),
  };
};

/** Easy enough for the reader's level that the reader leaves it uncoloured. */
export const isWithinLevel = (theta, difficulty) => (
  pKnown(theta, difficultyFromPercentile(difficulty)) >= UNDERLINE_KNOWN_CEILING
);

/**
 * groupFamily — entries, easiest first, as { known, fresh, knownCount }. An
 * entry has `isKnown` and `spelling`; one whose spelling contains another's
 * (大學生 beside 大學) goes last in its group.
 */
export const groupFamily = (entries) => {
  const groups = { known: [], fresh: [] };
  entries.forEach(({ isKnown, spelling, ...entry }, index) => {
    const isCompound = entries.some((other, otherIndex) => (
      otherIndex !== index
      && other.spelling.length > 1
      && other.spelling.length < spelling.length
      && spelling.includes(other.spelling)
    ));
    groups[isKnown ? 'known' : 'fresh'].push({ entry, isCompound });
  });
  const order = (group) => [...group.filter((item) => !item.isCompound), ...group.filter((item) => item.isCompound)]
    .slice(0, FAMILY_GROUP_LIMIT)
    .map((item) => item.entry);
  return { known: order(groups.known), fresh: order(groups.fresh), knownCount: groups.known.length };
};

/** The part to open on: the one with the most words the reader knows, the first of equals. */
export const bestPartIndex = (parts) => parts.reduce(
  (best, part, index) => (part.knownCount > parts[best].knownCount ? index : best),
  0
);

/** The first of two fallback reasons that is set ('offline' | 'unavailable' | null). */
export const firstFallback = (...results) => results.map((result) => result?.fallback).find(Boolean) ?? null;

/** A lookup result for a word opened from a family row: the row itself when the dictionary has nothing. */
export const rowAsResult = (result, { word, definition }, fields = {}) => {
  const hasEntry = (result?.cachedResults ?? []).some(Boolean)
    || (result?.dictionaryData ?? []).some((entries) => entries?.length > 0);
  if (hasEntry) return result;
  return {
    ...result,
    stems: [word],
    cachedResults: [{ stem: word, word, definition, ...fields }],
    dictionaryData: [[]],
    needsLiveFetch: false,
    liveError: null,
  };
};
