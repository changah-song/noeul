// The dictionary's play buttons read a word with the phone's own voice for
// its language: no network, so the sound comes at once. A phone with no voice
// for the language says so instead of reading it with the wrong one.

const mockTts = {
  getInitStatus: jest.fn(async () => 'success'),
  setDefaultLanguage: jest.fn(async () => 'success'),
  setDefaultRate: jest.fn(async () => 'success'),
  setDefaultPitch: jest.fn(async () => 'success'),
  speak: jest.fn(async () => 'u1'),
  stop: jest.fn(),
};
jest.mock('react-native-tts', () => mockTts, { virtual: true });
jest.mock('expo-av', () => ({ Audio: { setAudioModeAsync: jest.fn(), Sound: { createAsync: jest.fn() } } }), { virtual: true });
jest.mock('@react-native-community/netinfo', () => ({ fetch: jest.fn(async () => ({ isConnected: false })) }), { virtual: true });
jest.mock('../../modules/tts-voice-check/src', () => ({ checkVoices: jest.fn(async () => null) }));

const {
  playWordPronunciation, playEnglishPronunciation, resetPronunciationStateForTests,
} = require('../pronunciationAudio');
const { markTtsEngineChanged } = require('../ttsEngineState');

beforeEach(() => {
  resetPronunciationStateForTests();
  Object.values(mockTts).forEach((fn) => fn.mockClear());
  mockTts.setDefaultLanguage.mockImplementation(async () => 'success');
});

it('reads a Korean word with the Korean voice', async () => {
  await expect(playWordPronunciation({ word: '정직', language: 'ko' })).resolves.toBe('tts');
  expect(mockTts.setDefaultLanguage).toHaveBeenCalledWith('ko-KR');
  expect(mockTts.speak).toHaveBeenCalledWith('정직');
});

it('reads Chinese with the Mandarin voice for the reader’s script', async () => {
  await playWordPronunciation({ word: '学习', language: 'zh', script: 'simplified' });
  expect(mockTts.setDefaultLanguage).toHaveBeenLastCalledWith('zh-CN');
  await playWordPronunciation({ word: '學習', language: 'zh', script: 'traditional' });
  expect(mockTts.setDefaultLanguage).toHaveBeenLastCalledWith('zh-TW');
});

it('reads an English phrase on the phone, without the network', async () => {
  await expect(playWordPronunciation({ word: 'give up', language: 'en' })).resolves.toBe('tts');
  expect(mockTts.setDefaultLanguage).toHaveBeenCalledWith('en-US');
  expect(mockTts.speak).toHaveBeenCalledWith('give up');
});

it('sets the language once, then speaks each tap at once', async () => {
  await playWordPronunciation({ word: '정직', language: 'ko' });
  await playWordPronunciation({ word: '처녀', language: 'ko' });
  expect(mockTts.setDefaultLanguage).toHaveBeenCalledTimes(1);
  expect(mockTts.speak).toHaveBeenCalledTimes(2);
});

it('sets the language again after Listen used the engine', async () => {
  await playWordPronunciation({ word: '정직', language: 'ko' });
  markTtsEngineChanged();
  await playWordPronunciation({ word: '정직', language: 'ko' });
  expect(mockTts.setDefaultLanguage).toHaveBeenCalledTimes(2);
});

it('says unavailable, and stays silent, when the phone has no voice for the language', async () => {
  mockTts.setDefaultLanguage.mockImplementation(async () => { throw new Error('lang_not_supported'); });
  await expect(playWordPronunciation({ word: '学习', language: 'zh' })).resolves.toBe('unavailable');
  expect(mockTts.speak).not.toHaveBeenCalled();
});

it('falls back to the phone voice for an English word offline', async () => {
  await expect(playEnglishPronunciation({ word: 'cumber', audioUs: 'https://x/a.mp3' })).resolves.toBe('tts');
  expect(mockTts.setDefaultLanguage).toHaveBeenCalledWith('en-US');
});

it('says nothing for an empty word', async () => {
  await expect(playWordPronunciation({ word: '  ', language: 'ko' })).resolves.toBe('unavailable');
  expect(mockTts.speak).not.toHaveBeenCalled();
});
