// The word families a reader sees, run on the real bundled hanja.db.
jest.mock('../contentTranslation', () => ({ translateContentTexts: jest.fn() }));
jest.mock('../Database', () => ({
  getAllRelatedKnownWords: jest.fn(async () => []),
  getProfileAbility: jest.fn(async () => null),
  getSavedWordSet: jest.fn(async () => new Set()),
}));
jest.mock('../hanjaDatabase', () => {
  const path = require('path');
  const Database = require('better-sqlite3');
  const mockDb = new Database(path.join(__dirname, '../../assets/data/hanja.db'), { readonly: true });
  return {
    getHanjaCharacterRows: async (character, language) => mockDb
      .prepare(`SELECT eum, hun_korean, hun_english, ${language === 'ja' ? 'NULL' : 'hun_english'} AS hun_display
                FROM hanja_characters WHERE character = ? ORDER BY eum`)
      .all(character),
    getHanjaFamilyRows: async (character, language) => mockDb
      .prepare(`SELECT hw.hangul, hw.hanja, hw.definition_english, hw.difficulty,
                ${language === 'ja' ? 'NULL' : 'hw.definition_english'} AS definition,
                MIN(hwc.eum) AS eum FROM hanja_word_characters hwc JOIN hanja_words hw ON hw.id = hwc.word_id
                WHERE hwc.character = ? GROUP BY hw.id`)
      .all(character),
  };
});

const { getAllRelatedKnownWords, getProfileAbility, getSavedWordSet } = require('../Database');
const { translateContentTexts } = require('../contentTranslation');
const {
  baseWord, fetchHanjaFamilies, hanjaCharactersOf, isSameReading, sharedSyllableIndex, sortFamily, withHanjaFamilyWord, wordParts,
} = require('../hanjaFamilies');

const words = (group) => group.map((entry) => entry.word);
const familyOf = (word, hanja, options) => fetchHanjaFamilies({ word, hanja, ...options });

describe('hanja families', () => {
  beforeEach(() => jest.clearAllMocks());

  test('verb forms go back to their noun', () => {
    expect(['공감하다', '사용되다', '자연스럽다', '음악적', '공감', '약하다', '목적'].map(baseWord))
      .toEqual(['공감', '사용', '자연', '음악', '공감', '약하다', '목적']);
  });

  test('finds the shared syllable, or gives up when spelling and hanja do not line up', () => {
    expect(sharedSyllableIndex('공감', '共感', '感')).toBe(1);
    expect(sharedSyllableIndex('감사하다', '感謝', '感')).toBe(-1);
  });

  test('the first sound rule is one reading', () => {
    expect(isSameReading('여', '녀')).toBe(true);
    expect(isSameReading('낙', '락')).toBe(true);
    expect(isSameReading('악', '락')).toBe(true);
    expect(isSameReading('공', '감')).toBe(false);
  });

  test('공감 has its two parts with the right meanings', async () => {
    const { parts } = await familyOf('공감', '共感');
    expect(parts.map((part) => [part.title, part.note, part.meaning]))
      .toEqual([['공', '共', expect.stringContaining('together')], ['감', '感', expect.stringContaining('feel')]]);
  });

  test('no family repeats the word, its verb, or a word already listed', async () => {
    const { parts } = await familyOf('공감', '共感');
    parts.forEach((part) => {
      const all = [...part.known, ...part.fresh];
      // 감상 感想 and 감상 感傷 are two words.
      const keys = all.map((entry) => `${baseWord(entry.word)} ${hanjaCharactersOf(entry.note).join('')}`);
      expect(new Set(keys).size).toBe(all.length);
      expect(words(all).map(baseWord)).not.toContain('공감');
    });
  });

  test('a higher level turns more words into known ones', async () => {
    getProfileAbility.mockResolvedValueOnce({ theta: -3 });
    const beginner = await familyOf('공감', '共感');
    getProfileAbility.mockResolvedValueOnce({ theta: 2.5 });
    const advanced = await familyOf('공감', '共感');
    const count = ({ parts }) => parts.reduce((sum, part) => sum + part.known.length, 0);
    expect(count(beginner)).toBe(0);
    expect(count(advanced)).toBeGreaterThan(5);
  });

  test('a saved word and one ticked in the old panel are known at any level', async () => {
    getProfileAbility.mockResolvedValue({ theta: -3 });
    getSavedWordSet.mockResolvedValueOnce(new Set(['감동하다']));
    getAllRelatedKnownWords.mockResolvedValueOnce([{ relatedWord: '감정' }]);
    const { parts, bestIndex } = await familyOf('공감', '共感');
    expect(words(parts[1].known).sort()).toEqual(['감동', '감정']);
    expect(bestIndex).toBe(1);
    getProfileAbility.mockResolvedValue(null);
  });

  test('compounds of a listed word come after the plain words', () => {
    const row = (hangul, hanja, difficulty) => ({ hangul, hanja, difficulty, definition: '', definition_english: 'x' });
    const { fresh } = sortFamily({
      rows: [row('대학생', '大學生', 0.5), row('대학', '大學', 0.6), row('대회', '大會', 0.7)],
      sourceWord: '대인', character: '大', theta: -3,
    });
    expect(words(fresh)).toEqual(['대학', '대회', '대학생']);
  });

  test('a repeated character is one part, and a word with no hanja has none', async () => {
    expect(wordParts('점점', '漸漸')).toHaveLength(1);
    expect(await familyOf('하늘', '')).toEqual({ parts: [], bestIndex: 0 });
  });

  test('a language with no meaning of its own is translated, and says so when it could not be', async () => {
    const { getHanjaCharacterRows } = require('../hanjaDatabase');
    const english = (await getHanjaCharacterRows('學'))[0].hun_english;
    translateContentTexts.mockImplementation(async (texts, language, { kind }) => (kind === 'hanja_meaning'
      ? { translations: new Map([[english, 'まなぶ']]), fallback: null }
      : { translations: new Map(), fallback: 'offline' }));
    const { parts, englishFallback } = await familyOf('학교', '學校', { interfaceLanguage: 'ja' });
    expect(parts[0].meaning).toBe('まなぶ');
    expect(englishFallback).toBe('offline');
  });

  test('a Korean interface shows the Korean gloss, with nothing sent to be translated', async () => {
    const { parts } = await familyOf('학교', '學校', { interfaceLanguage: 'ko' });
    expect(parts[0].meaning).toBe('배울');
    expect(translateContentTexts).not.toHaveBeenCalled();
  });
});

describe('withHanjaFamilyWord', () => {
  const impression = { word: '감상', note: '感想', definition: 'impression' };
  const appreciation = { stem: '감상', word: '감상', hanja: '鑑賞', definition: 'appreciation' };

  test('shows the tapped word, not one that is spelled the same', () => {
    expect(withHanjaFamilyWord({ cachedResults: [appreciation] }, impression).cachedResults[0])
      .toMatchObject({ hanja: '感想', definition: 'impression' });
  });
  test('keeps the dictionary entry when it is the tapped word', () => {
    const entry = { stem: '감상', hanja: '感想', definition: 'full definition' };
    expect(withHanjaFamilyWord({ cachedResults: [entry] }, impression).cachedResults).toEqual([entry]);
  });
  test('puts the right one first among live entries', () => {
    const live = [appreciation, { word: '감상', origin: '感想' }];
    expect(withHanjaFamilyWord({ cachedResults: [], dictionaryData: [live] }, impression).dictionaryData[0][0].origin).toBe('感想');
  });
  test('still shows the word when the lookup failed', () => {
    expect(withHanjaFamilyWord(null, impression).cachedResults[0].definition).toBe('impression');
  });
});
