// Word families for a Chinese word: its characters, each with its reading and
// meaning in this word and the other words that share it; and inside a
// character its meaning part and sound part (情 = 忄 heart + 青 qīng), each with
// the characters that share that. Everything but translations is on the phone.

import { normalizeInterfaceLanguageCode } from '../constants/languages';
import {
  getZhCharacterRows, getZhFamilyRows, getZhPartRows, getZhReadingRows, getZhWordPinyin,
} from './chineseCharacterDatabase';
import { translateContentTexts } from './contentTranslation';
import {
  bestPartIndex, cleanValue, firstFallback, groupFamily, isWithinLevel, loadReaderKnowledge, rowAsResult,
} from './familyWords';
import { getRuntimeChineseScript } from './interfaceLanguage';

const HAN_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const SIMPLIFIED = 1;
const TRADITIONAL = 2;

export const zhCharactersOf = (word) => Array.from(cleanValue(word)).filter((char) => HAN_RE.test(char));

const toneless = (syllable) => cleanValue(syllable).toLowerCase().normalize('NFD').replace(/[\u0300\u0301\u0304\u030C]/g, '');

/** The reading a character has in a word: háng in 银行, and qíng for the toneless qing of 事情. */
export const readingInWord = (readings, syllable) => (
  readings.find((reading) => cleanValue(reading.pinyin).toLowerCase() === cleanValue(syllable).toLowerCase())
  ?? readings.find((reading) => toneless(reading.pinyin) === toneless(syllable))
  ?? readings[0]
  ?? null
);

/** The characters of a word, before any lookup: [{ character, title, note }]. */
export const zhWordParts = (word) => (
  [...new Set(zhCharactersOf(word))].map((character) => ({ character, title: character, note: '' }))
);

// A book is in one script: whichever the word is in, or the reader's setting
// when its characters are the same in both (心情).
const scriptOf = (rows) => {
  if (rows.some((row) => row.scripts === TRADITIONAL)) return TRADITIONAL;
  if (rows.some((row) => row.scripts === SIMPLIFIED)) return SIMPLIFIED;
  return getRuntimeChineseScript() === 'traditional' ? TRADITIONAL : SIMPLIFIED;
};

const wordFamily = (rows, { word, character, script, theta, familiar }) => {
  const seen = new Set([word]);
  const entries = [];
  rows.forEach((row) => {
    const written = script === TRADITIONAL ? row.traditional : row.word;
    const sharedIndex = Array.from(written).indexOf(character);
    // The character alone is its own entry, a tap on it in the heading away.
    if (sharedIndex < 0 || Array.from(written).length < 2 || seen.has(written)) return;
    seen.add(written);
    entries.push({
      word: written,
      note: cleanValue(row.pinyin),
      definition: row.definition,
      sharedIndex,
      spelling: written,
      isKnown: familiar.has(row.word) || familiar.has(row.traditional) || isWithinLevel(theta, row.difficulty),
    });
  });
  return groupFamily(entries);
};

const characterFamily = (rows, { character, script, theta, familiarCharacters }) => groupFamily(
  rows
    // eslint-disable-next-line no-bitwise
    .filter((row) => row.character !== character && (row.scripts & script))
    .map((row) => ({
      word: row.character,
      note: cleanValue(row.pinyin),
      definition: row.meaning,
      sharedIndex: -1,
      spelling: row.character,
      isKnown: familiarCharacters.has(row.character) || isWithinLevel(theta, row.difficulty),
    }))
);

const translateParts = async (parts, interfaceLanguage) => {
  const components = parts.flatMap((part) => part.components);
  const families = [...parts, ...components];
  const [definitions, names, stories] = await Promise.all([
    translateContentTexts([
      ...parts.map((part) => part.meaning),
      ...families.flatMap((family) => [...family.known, ...family.fresh]).map((entry) => entry.definition),
    ].filter(Boolean), interfaceLanguage, { kind: 'zh_character_definition' }),
    translateContentTexts(
      components.filter((component) => component.role === 'meaning').map((component) => component.note).filter(Boolean),
      interfaceLanguage,
      { kind: 'radical_name' }
    ),
    translateContentTexts(
      parts.map((part) => part.story).filter(Boolean), interfaceLanguage, { kind: 'zh_character_hint' }
    ),
  ]);
  const pick = (table, text) => table.translations.get(text) || text;
  const entries = (list) => list.map((entry) => ({ ...entry, definition: pick(definitions, entry.definition) }));
  const family = (item) => ({ ...item, known: entries(item.known), fresh: entries(item.fresh) });
  return {
    parts: parts.map((part) => ({
      ...family(part),
      meaning: pick(definitions, part.meaning),
      story: part.story ? pick(stories, part.story) : null,
      components: part.components.map((component) => ({
        ...family(component),
        note: component.role === 'meaning' ? pick(names, component.note) : component.note,
      })),
    })),
    englishFallback: firstFallback(definitions, names, stories),
  };
};

/**
 * fetchZhFamilies — { parts: [{ character, title, note, meaning, known, fresh,
 * story, components: [{ character, role, title, note, known, fresh }] }],
 * bestIndex, englishFallback }. `onPartial` gets the parts before translation.
 */
export const fetchZhFamilies = async ({ word, pinyin = '', interfaceLanguage = 'en', ownerId, onPartial } = {}) => {
  const language = normalizeInterfaceLanguageCode(interfaceLanguage) || 'en';
  const outline = zhWordParts(word);
  if (outline.length === 0) return { parts: [], bestIndex: 0 };

  const characters = outline.map((part) => part.character);
  const written = zhCharactersOf(word);
  const syllablesOf = (text) => cleanValue(text).split(/\s+/).filter(Boolean);
  const [knowledge, rows] = await Promise.all([
    loadReaderKnowledge({ ownerId, language: 'zh' }),
    getZhCharacterRows(characters),
  ]);
  const byCharacter = new Map(rows.map((row) => [row.character, row]));
  const soundParts = rows.map((row) => row.sound_part).filter(Boolean);
  const [readingRows, listedPinyin] = await Promise.all([
    getZhReadingRows([...new Set([...characters, ...soundParts])]),
    syllablesOf(pinyin).length === written.length ? '' : getZhWordPinyin(word),
  ]);
  const syllables = [syllablesOf(pinyin), syllablesOf(listedPinyin)].find((list) => list.length === written.length) ?? [];
  const readingsOf = (character) => readingRows.filter((row) => row.character === character);
  const context = {
    ...knowledge,
    word,
    script: scriptOf(rows),
    // A reader who saved 心情 has met both of its characters.
    familiarCharacters: new Set([...knowledge.familiar].flatMap(zhCharactersOf)),
  };

  const parts = await Promise.all(outline.map(async (part) => {
    const { character } = part;
    const row = byCharacter.get(character);
    const reading = readingInWord(readingsOf(character), syllables[written.indexOf(character)]);
    const component = async (role, piece, note) => ({
      character: piece,
      role,
      title: piece,
      note,
      ...characterFamily(await getZhPartRows(piece, role), { ...context, character }),
    });
    const [family, ...components] = await Promise.all([
      getZhFamilyRows(character).then((found) => wordFamily(found, { ...context, character })),
      ...(row?.meaning_part ? [component('meaning', row.meaning_part, cleanValue(row.meaning_part_name))] : []),
      ...(row?.sound_part
        ? [component('sound', row.sound_part, cleanValue(readingsOf(row.sound_part)[0]?.pinyin))]
        : []),
    ]);
    return {
      ...part,
      note: cleanValue(reading?.pinyin),
      meaning: cleanValue(reading?.meaning) || cleanValue(row?.definition).split(';')[0],
      story: cleanValue(row?.story) || null,
      components,
      ...family,
    };
  }));
  const bestIndex = bestPartIndex(parts);
  if (language === 'en') return { parts, bestIndex };
  onPartial?.({ parts, bestIndex });
  return { ...(await translateParts(parts, language)), bestIndex };
};

/** The lookup result for a word opened from a row: the row itself when the dictionary has nothing. */
export const withZhFamilyWord = (result, familyWord) => rowAsResult(result, familyWord, { pinyin: familyWord.note });
