const mockStore = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key) => mockStore[key] ?? null),
  setItem: jest.fn(async (key, value) => { mockStore[key] = value; }),
}));
jest.mock('../api/exampleSentences', () => ({
  EXAMPLE_BATCH_MAX: 2,
  fetchExampleSentences: jest.fn(),
}));
jest.mock('../Database', () => ({
  getReaderLevel: jest.fn(async () => ({ theta: 0, variance: 0.2 })),
  getVocabContexts: jest.fn(async (word) => [{ sentence: `Long ago, in the village, the ${word} was all they had, and so they kept it close.`, sourceBookTitle: 'Tales' }]),
}));
jest.mock('../interfaceLanguage', () => ({ getRuntimeInterfaceLanguage: () => 'ko' }));
jest.mock('../levelSummary', () => ({
  levelRange: (theta) => ({ estimate: theta, low: theta, high: theta }),
  describeLevel: () => ({ kind: 'tiers', estimate: 'A2', beginner: {} }),
}));

const { fetchExampleSentences } = require('../api/exampleSentences');
const {
  bookClause,
  exampleWordKey,
  getExampleSentences,
  resetExampleMemory,
} = require('../exampleSentences');

const word = (text, def) => ({ word: text, def, language: 'en' });

describe('bookClause', () => {
  it('keeps the clause that holds the word', () => {
    expect(bookClause('Long ago, in the village, the hope was all they had.', 'hope')).toBe('the hope was all they had');
    expect(bookClause('그는 짧은 머리를 했다.', '짧다')).toBe('그는 짧은 머리를 했다');
  });

  it('cuts a long clause to about 60 characters around the word', () => {
    const long = `${'a '.repeat(60)}hope ${'b '.repeat(60)}`;
    const clause = bookClause(long, 'hope');
    expect(clause.length).toBeLessThanOrEqual(62);
    expect(clause).toContain('hope');
    expect(clause.startsWith('…')).toBe(true);
  });
});

describe('getExampleSentences', () => {
  beforeEach(() => {
    resetExampleMemory();
    Object.keys(mockStore).forEach((key) => delete mockStore[key]);
    fetchExampleSentences.mockReset();
  });

  it('asks the server in batches with the level and book sentence, then keeps the answers', async () => {
    fetchExampleSentences
      .mockResolvedValueOnce({ 0: { sentence: 'I hope so.', translation: '그러길 바라.' }, 1: { sentence: 'The bank was wet.', translation: '둑이 젖었다.' } })
      .mockResolvedValueOnce({ 2: { sentence: 'A tall tree.', translation: '키 큰 나무.' } });
    const words = [word('hope', 'hope'), word('bank', 'bank'), word('tree', 'tree')];
    const found = await getExampleSentences(words, { language: 'en', ownerId: 'u' });
    expect(fetchExampleSentences).toHaveBeenCalledTimes(2);
    const first = fetchExampleSentences.mock.calls[0][0];
    expect(first).toEqual(expect.objectContaining({ bookLanguage: 'en', language: 'ko', level: 'A2' }));
    expect(first.items[0]).toEqual(expect.objectContaining({ id: '0', word: 'hope', book: 'Tales' }));
    expect(first.items[0].sentence).toContain('the hope was all they had');
    expect(found.get(exampleWordKey(words[0]))).toEqual({ sentence: 'I hope so.', translation: '그러길 바라.', fromBook: false });
    expect(found.get(exampleWordKey(words[2])).sentence).toBe('A tall tree.');

    // Kept on the phone: asked once.
    resetExampleMemory();
    const again = await getExampleSentences(words, { language: 'en', ownerId: 'u' });
    expect(fetchExampleSentences).toHaveBeenCalledTimes(2);
    expect(again.get(exampleWordKey(words[1])).sentence).toBe('The bank was wet.');
  });

  it('falls back to the book clause when the server has nothing', async () => {
    fetchExampleSentences.mockRejectedValueOnce(new Error('offline'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const found = await getExampleSentences([word('hope', 'hope')], { language: 'en', ownerId: 'u' });
    warn.mockRestore();
    expect(found.get(exampleWordKey(word('hope', 'hope')))).toEqual({
      sentence: 'the hope was all they had',
      translation: '',
      fromBook: true,
    });
  });
});
