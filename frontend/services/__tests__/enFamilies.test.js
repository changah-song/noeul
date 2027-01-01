// The English word families a reader sees, run on the real bundled
// en_families.db with the app's own queries.
jest.mock('../contentTranslation', () => ({ translateContentTexts: jest.fn() }));
jest.mock('../Database', () => ({
  getAllRelatedKnownWords: jest.fn(async () => []),
  getProfileAbility: jest.fn(async () => null),
  getSavedWordSet: jest.fn(async () => new Set()),
}));
jest.mock('expo-asset', () => ({ Asset: { fromModule: () => ({ downloadAsync: async () => {}, localUri: 'x' }) } }));
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: '/docs/',
  getInfoAsync: async () => ({ exists: true }),
  makeDirectoryAsync: async () => {},
  copyAsync: async () => {},
  deleteAsync: async () => {},
}));
jest.mock('expo-sqlite', () => {
  const path = require('path');
  const Engine = require('better-sqlite3');
  const mockDb = new Engine(path.join(__dirname, '../../assets/data/en_families.db'), { readonly: true });
  return {
    openDatabaseSync: () => ({
      getAllAsync: async (sql, params = []) => mockDb.prepare(sql).all(...params),
      runAsync: async () => ({ changes: 0 }),
      closeSync: () => {},
    }),
  };
});

const { translateContentTexts } = require('../contentTranslation');
const { getProfileAbility, getSavedWordSet } = require('../Database');
const { fetchEnFamilies, hasEnFamilies } = require('../enFamilies');

const words = (group) => group.map((entry) => entry.word);
const all = (part) => [...words(part.known), ...words(part.fresh)];
const tiles = ({ parts }) => parts.map((part) => [part.title, part.meaning]);

beforeEach(() => {
  translateContentTexts.mockReset().mockImplementation(async (texts) => ({
    translations: new Map(texts.map((text) => [text, `<${text}>`])),
  }));
});

describe('English families', () => {
  test('inspector: in- "into", spect "look" and -or, opening on the root', async () => {
    const family = await fetchEnFamilies({ word: 'Inspector' });
    expect(tiles(family)).toEqual([
      ['in-', 'in, into'], ['spect', 'to look'], ['-or', 'person or thing that does'],
    ]);
    expect(family.bestIndex).toBe(1);
    expect(all(family.parts[1])).toEqual(expect.arrayContaining(['expect', 'respect']));
    family.parts.forEach((part) => expect(all(part)).not.toContain('inspector'));
  });

  test('a row marks the shared piece as it is spelled there', async () => {
    const { parts } = await fetchEnFamilies({ word: 'happiness' });
    expect(parts.map((part) => part.title)).toEqual(['happy', '-ness']);
    const happily = [...parts[0].known, ...parts[0].fresh].find((entry) => entry.word === 'happily');
    expect('happily'.slice(happily.sharedIndex, happily.sharedIndex + happily.sharedLength)).toBe('happ');
  });

  test('a word that is its own only part needs no tile; one with nothing to show has no parts', async () => {
    expect((await fetchEnFamilies({ word: 'happy' })).parts).toMatchObject([{ title: 'happy', isSelf: true }]);
    expect((await fetchEnFamilies({ word: 'pillow' })).parts).toEqual([]);
    expect(await Promise.all(['inspect', 'happy', 'pillow', 'zzz'].map(hasEnFamilies))).toEqual([true, true, false, false]);
  });

  test('a word listed under its other spelling is found', async () => {
    const family = await fetchEnFamilies({ word: 'centers' });
    expect(family.parts[0].title).toBe('center');
  });

  test('known words: by level, and by what the reader saved', async () => {
    getProfileAbility.mockResolvedValueOnce({ theta: -3 });
    getSavedWordSet.mockResolvedValueOnce(new Set(['spectator']));
    const { parts } = await fetchEnFamilies({ word: 'inspect' });
    expect(words(parts[1].known)).toEqual(['spectator']);
    getProfileAbility.mockResolvedValueOnce({ theta: 2 });
    const later = await fetchEnFamilies({ word: 'inspect' });
    expect(words(later.parts[1].known)).toEqual(expect.arrayContaining(['expect', 'respect']));
  });

  test('Korean: meanings are on the phone, only the missing ones are translated', async () => {
    const onPartial = jest.fn();
    const { parts } = await fetchEnFamilies({ word: 'inspect', interfaceLanguage: 'ko', onPartial });
    expect(tiles({ parts })).toEqual([['in-', '안으로'], ['spect', '보다']]);
    const entries = [...parts[1].known, ...parts[1].fresh];
    expect(entries.find((entry) => entry.word === 'expect').definition).toMatch(/[가-힣]/);
    entries.forEach((entry) => expect(entry.definition).toBeTruthy());
    onPartial.mock.calls[0][0].parts[1].fresh.forEach((entry) => expect(entry.definition).toBeTruthy());
    expect(translateContentTexts.mock.calls.flatMap(([texts]) => texts)).not.toContain('to look');
  });
});
