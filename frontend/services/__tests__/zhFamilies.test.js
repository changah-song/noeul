// The Chinese word families a reader sees, run on the real bundled
// zh_characters.db with the app's own queries.
jest.mock('../contentTranslation', () => ({ translateContentTexts: jest.fn() }));
jest.mock('../Database', () => ({
  getAllRelatedKnownWords: jest.fn(async () => []),
  getProfileAbility: jest.fn(async () => null),
  getSavedWordSet: jest.fn(async () => new Set()),
}));
jest.mock('../interfaceLanguage', () => ({ getRuntimeChineseScript: jest.fn(() => 'simplified') }));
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
  const mockDb = new Engine(path.join(__dirname, '../../assets/data/zh_characters.db'), { readonly: true });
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
const { fetchZhFamilies, readingInWord, withZhFamilyWord, zhWordParts } = require('../zhFamilies');

const words = (group) => group.map((entry) => entry.word);
const all = (part) => [...words(part.known), ...words(part.fresh)];
const component = (part, role) => part.components.find((item) => item.role === role);

describe('Chinese families', () => {
  test('心情: each character with its reading, meaning and words', async () => {
    const { parts } = await fetchZhFamilies({ word: '心情', pinyin: 'xīn qíng' });
    expect(parts.map((part) => [part.title, part.note])).toEqual([['心', 'xīn'], ['情', 'qíng']]);
    expect(parts[1].meaning).toContain('feelings');
    expect(all(parts[1])).toEqual(expect.arrayContaining(['事情', '爱情']));
    parts.forEach((part) => expect(all(part)).not.toContain('心情'));
  });

  test('inside 情: 忄 gives the meaning and 青 the sound, each with its characters', async () => {
    const { parts } = await fetchZhFamilies({ word: '心情' });
    const [meaning, sound] = [component(parts[1], 'meaning'), component(parts[1], 'sound')];
    expect([meaning.title, meaning.note, sound.title, sound.note]).toEqual(['忄', 'heart', '青', 'qīng']);
    expect(all(sound)).toEqual(expect.arrayContaining(['请', '清', '晴']));
    expect(all(meaning)).toEqual(expect.arrayContaining(['快', '忙']));
    expect([...all(sound), ...all(meaning)]).not.toContain('情');
  });

  test('a character is read as in the word: 行 is háng in a bank', async () => {
    const bank = await fetchZhFamilies({ word: '银行' });
    expect(bank.parts[1]).toMatchObject({ note: 'háng', meaning: expect.stringContaining('row') });
    const trip = await fetchZhFamilies({ word: '旅行', pinyin: 'lǚ xíng' });
    expect(trip.parts[1].note).toBe('xíng');
  });

  test('a syllable that lost its tone still finds its reading', () => {
    const readings = [{ pinyin: 'xíng' }, { pinyin: 'háng' }];
    expect(readingInWord(readings, 'hang').pinyin).toBe('háng');
    expect(readingInWord(readings, '').pinyin).toBe('xíng');
    expect(readingInWord([], 'x')).toBeNull();
  });

  test('a book in traditional characters gets traditional words only', async () => {
    const { parts } = await fetchZhFamilies({ word: '愛情' });
    expect(all(parts[0])).toEqual(expect.arrayContaining(['可愛']));
    expect(all(component(parts[1], 'sound'))).toContain('請');
    expect(all(component(parts[1], 'sound'))).not.toContain('请');
    const simplified = await fetchZhFamilies({ word: '爱情' });
    expect(all(component(simplified.parts[1], 'sound'))).not.toContain('請');
  });

  test('known words follow the level and the saved words', async () => {
    getProfileAbility.mockResolvedValue({ theta: -3 });
    expect((await fetchZhFamilies({ word: '心情' })).parts[1].known).toEqual([]);
    getSavedWordSet.mockResolvedValueOnce(new Set(['热情']));
    const saved = await fetchZhFamilies({ word: '心情' });
    expect(words(saved.parts[1].known)).toEqual(['热情']);
    expect(saved.bestIndex).toBe(1);
    getProfileAbility.mockResolvedValue({ theta: 3 });
    expect((await fetchZhFamilies({ word: '心情' })).parts[1].known.length).toBeGreaterThan(5);
    getProfileAbility.mockResolvedValue(null);
  });

  test('a character with no sound part has a way to remember it', async () => {
    const [part] = (await fetchZhFamilies({ word: '休' })).parts;
    expect(part.components).toEqual([]);
    expect(part.story).toContain('tree');
  });

  test('meanings are translated, pinyin never is', async () => {
    translateContentTexts.mockImplementation(async (texts) => ({
      translations: new Map(texts.map((text) => [text, `ko:${text}`])), fallback: null,
    }));
    const { parts } = await fetchZhFamilies({ word: '心情', interfaceLanguage: 'ko' });
    expect(parts[1].meaning).toMatch(/^ko:/);
    expect(component(parts[1], 'meaning').note).toBe('ko:heart');
    expect(component(parts[1], 'sound').note).toBe('qīng');
  });

  test('words with no characters have no parts', async () => {
    expect(zhWordParts('OK')).toEqual([]);
    expect(zhWordParts('妈妈')).toHaveLength(1);
    expect((await fetchZhFamilies({ word: 'OK' })).parts).toEqual([]);
  });

  test('a tapped word the dictionary lacks shows its row', () => {
    const row = { word: '爱情', note: 'ài qíng', definition: 'romance; love' };
    const found = { cachedResults: [{ stem: '爱情' }] };
    expect(withZhFamilyWord(found, row)).toBe(found);
    expect(withZhFamilyWord(null, row).cachedResults[0]).toMatchObject({ pinyin: 'ài qíng', definition: 'romance; love' });
  });
});
