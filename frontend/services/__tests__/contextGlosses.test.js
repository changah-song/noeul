const mockStore = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key) => mockStore[key] ?? null),
  setItem: jest.fn(async (key, value) => { mockStore[key] = value; }),
}));
jest.mock('../api/client', () => ({ api: { post: jest.fn() } }));

const { api } = require('../api/client');
const { annotationsBySurface, buildAnnotatedLevelTerms } = require('../readerAnnotations');
const {
  contextGlossItems,
  glossOverridesFrom,
  loadContextGlosses,
  resetContextGlossMemory,
  splitSentences,
} = require('../contextGlosses');

const rows = [
  { surface: '배를', stem: '배', gloss: '', definition: 'belly', interface_language: 'en', language: 'ko' },
  { surface: '사과를', stem: '사과', gloss: '', definition: 'apple', interface_language: 'en', language: 'ko' },
  { surface: '공동묘지', stem: '공동', gloss: '', definition: 'joint', interface_language: 'en', language: 'ko' },
  { surface: '공동묘지', stem: '묘지', gloss: '', definition: 'graveyard', interface_language: 'en', language: 'ko' },
];
const CHAPTER = '우리는 배를 타고 섬에 갔다. 섬에서 사과를 먹었다! 공동묘지를 지나 집에 왔다.';

describe('contextGlossItems', () => {
  it('splits sentences and gives each glossed word its sentence and dictionary form', () => {
    expect(splitSentences(CHAPTER)).toEqual(['우리는 배를 타고 섬에 갔다.', '섬에서 사과를 먹었다!', '공동묘지를 지나 집에 왔다.']);
    const items = contextGlossItems({
      chapterText: CHAPTER,
      surfaces: ['배를', '사과를', '공동묘지', '없는말'],
      annotations: annotationsBySurface(rows, 'en'),
      annotationRows: rows,
    });
    // The compound's gloss is put together from its parts: not asked about.
    expect(items).toEqual([
      { surface: '배를', word: '배', pos: null, gloss: 'belly', sentence: '우리는 배를 타고 섬에 갔다.' },
      { surface: '사과를', word: '사과', pos: null, gloss: 'apple', sentence: '섬에서 사과를 먹었다!' },
    ]);
  });

  it('skips words the book was already asked about', () => {
    const items = contextGlossItems({
      chapterText: CHAPTER,
      surfaces: ['배를', '사과를'],
      annotations: annotationsBySurface(rows, 'en'),
      annotationRows: rows,
      known: { 배를: 'boat' },
    });
    expect(items.map((item) => item.surface)).toEqual(['사과를']);
  });
});

describe('loadContextGlosses', () => {
  beforeEach(() => {
    resetContextGlossMemory();
    Object.keys(mockStore).forEach((key) => delete mockStore[key]);
    api.post.mockReset();
  });

  const items = [
    { surface: '배를', word: '배', gloss: 'belly', sentence: '우리는 배를 타고 섬에 갔다.' },
    { surface: '사과를', word: '사과', gloss: 'apple', sentence: '섬에서 사과를 먹었다!' },
  ];

  it('asks once per book and keeps the answers, changes and keeps alike', async () => {
    api.post.mockResolvedValueOnce({ data: { glosses: { 0: 'boat' } } });
    const store = await loadContextGlosses({ bookUri: 'book-1', bookLanguage: 'ko', interfaceLanguage: 'en', items });
    expect(api.post).toHaveBeenCalledWith('/glosses_in_context/', expect.objectContaining({
      book_language: 'ko',
      language: 'en',
      items: [
        expect.objectContaining({ id: '0', word: '배', surface: '배를', gloss: 'belly' }),
        expect.objectContaining({ id: '1', word: '사과', surface: '사과를' }),
      ],
    }), expect.any(Object));
    expect(store).toEqual({ 배를: 'boat', 사과를: '' });
    expect(glossOverridesFrom(store)).toEqual(new Map([['배를', 'boat']]));

    resetContextGlossMemory();
    await loadContextGlosses({ bookUri: 'book-1', bookLanguage: 'ko', interfaceLanguage: 'en', items });
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('keeps the dictionary gloss when the server cannot be reached, and asks again later', async () => {
    api.post.mockRejectedValueOnce(new Error('offline'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const store = await loadContextGlosses({ bookUri: 'book-2', bookLanguage: 'ko', interfaceLanguage: 'en', items });
    warn.mockRestore();
    expect(store).toEqual({});
    api.post.mockResolvedValueOnce({ data: { glosses: {} } });
    await loadContextGlosses({ bookUri: 'book-2', bookLanguage: 'ko', interfaceLanguage: 'en', items });
    expect(api.post).toHaveBeenCalledTimes(2);
  });
});

describe('buildAnnotatedLevelTerms with the book\'s senses', () => {
  it('shows the sense the book means under the word', () => {
    const terms = buildAnnotatedLevelTerms({
      levelTerms: [{ text: '배를', weight: 1 }, { text: '사과를', weight: 1 }],
      annotationRows: rows,
      gloss: true,
      interfaceLanguage: 'en',
      glossOverrides: new Map([['배를', 'boat']]),
    });
    expect(terms.map((term) => term.gloss)).toEqual(['boat', 'apple']);
  });
});
