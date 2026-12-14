// A saved word's hooks are asked for once, kept on the phone, and a trick
// asked for again comes back new (services/wordHooks.js).

jest.mock('../api/wordHooks', () => ({ fetchWordHook: jest.fn() }));
jest.mock('../interfaceLanguage', () => ({ getRuntimeInterfaceLanguage: () => 'en' }));

const AsyncStorage = require('@react-native-async-storage/async-storage');
const { fetchWordHook } = require('../api/wordHooks');
const {
  clearWordHook,
  getStoredWordHooks,
  requestWordHook,
  resetWordHookMemory,
  splitOnMark,
} = require('../wordHooks');

const word = { word: '사과', def: 'apple', language: 'ko' };

beforeEach(async () => {
  resetWordHookMemory();
  await AsyncStorage.clear();
  fetchWordHook.mockReset();
});

it('splits a sentence around the marked word, any case, or leaves it whole', () => {
  expect(splitOnMark('I ate an Apple today.', 'apple')).toEqual([
    { text: 'I ate an ', mark: false },
    { text: 'Apple', mark: true },
    { text: ' today.', mark: false },
  ]);
  expect(splitOnMark('사과를 먹었다.', '사과를')).toEqual([
    { text: '사과를', mark: true },
    { text: ' 먹었다.', mark: false },
  ]);
  expect(splitOnMark('No match here.', 'pear')).toEqual([{ text: 'No match here.', mark: false }]);
  expect(splitOnMark('', 'x')).toEqual([]);
});

it('keeps a trick until it is cleared, and another one avoids the ones seen', async () => {
  fetchWordHook
    .mockResolvedValueOnce({ tricks: [{ type: 'sound', text: 'first' }] })
    .mockResolvedValueOnce({ tricks: [{ type: 'picture', text: 'second' }] });
  expect(await requestWordHook(word, 'trick')).toEqual({ tricks: [{ type: 'sound', text: 'first' }] });
  // Asked again without "another": the kept one, no call.
  await requestWordHook(word, 'trick');
  expect(fetchWordHook).toHaveBeenCalledTimes(1);
  expect(fetchWordHook.mock.calls[0][0]).toMatchObject({ kind: 'trick', attempt: 0, avoid: [], word: '사과', bookLanguage: 'ko' });

  await requestWordHook(word, 'trick', { another: true });
  expect(fetchWordHook.mock.calls[1][0]).toMatchObject({ attempt: 1, avoid: ['first'] });
  expect((await getStoredWordHooks(word)).trick).toEqual({ tricks: [{ type: 'picture', text: 'second' }] });

  await clearWordHook(word, 'trick');
  expect((await getStoredWordHooks(word)).trick).toBeNull();
  // Kept across a restart (the phone's store).
  resetWordHookMemory();
  expect((await getStoredWordHooks(word)).trick).toBeNull();
});

it('shows a kept sentence translation only for the same sentence', async () => {
  fetchWordHook.mockResolvedValueOnce({ translation: 'I ate an apple.', word_in_sentence: '사과를', word_in_translation: 'apple' });
  await requestWordHook(word, 'sentence', { sentence: '사과를 먹었다.' });
  expect((await getStoredWordHooks(word, { sentence: '사과를 먹었다.' })).sentence.translation).toBe('I ate an apple.');
  expect((await getStoredWordHooks(word, { sentence: '다른 문장.' })).sentence).toBeNull();
});

describe('findInTranslation', () => {
  const { findInTranslation } = require('../wordHooks');

  it('finds the word by its own translation, then by its senses, as written there', () => {
    expect(findInTranslation('Once upon a time, there were four little rabbits.', ['rabbit', 'rabbit; hare'])).toBe('rabbits');
    expect(findInTranslation('Once upon a time, there were four little rabbits.', ['', 'old days; once upon a time'])).toBe('Once upon a time');
    expect(findInTranslation('He had to run for his life.', ['', '(v.) to run; to dash'])).toBe('run');
  });

  it('keeps to word boundaries, and lets Korean particles ride along', () => {
    expect(findInTranslation('The carrot was hidden.', ['car'])).toBe('');
    expect(findInTranslation('옛날에 토끼가 살았어요.', ['토끼'], 'ko')).toBe('토끼가');
  });

  it('matches inside unspaced text, and gives up rather than marking most of the sentence', () => {
    expect(findInTranslation('从前有四只小兔子。', ['兔子'], 'zh')).toBe('兔子');
    expect(findInTranslation('Rabbits!', ['rabbits'])).toBe('');
    expect(findInTranslation('', ['rabbit'])).toBe('');
  });
});
