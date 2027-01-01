jest.mock('react-native-tts', () => ({}), { virtual: true });
jest.mock('../../modules/tts-voice-check/src', () => ({ checkVoices: jest.fn(async () => null) }));

const {
  createListenPlayer, voiceLocaleFor, voiceSampleFor, onDeviceVoicesFor, LISTEN_RATES, toEngineRate,
  applyVoiceCheck, bestVoiceIn, loadWorkingVoices, savedVoices,
} = require('../listenPlayer');

// A stand-in engine: speak() hands back an id, and the test fires the finish
// or cancel events the real engine would.
const fakeTts = () => {
  const handlers = {};
  let nextId = 1;
  return {
    spoken: [],
    languages: [],
    rates: [],
    addEventListener: jest.fn((name, handler) => {
      handlers[name] = handler;
      return { remove: () => { delete handlers[name]; } };
    }),
    // RN 0.81: the library's removeEventListener throws; it must not be used.
    removeEventListener: jest.fn(() => { throw new TypeError('this.removeListener is not a function'); }),
    setDefaultLanguage: jest.fn(async (locale) => { this.languages?.push(locale); return 'success'; }),
    setDefaultRate: jest.fn(async () => 'success'),
    setDefaultVoice: jest.fn(async () => 'success'),
    setDefaultPitch: jest.fn(async () => 'success'),
    speak: jest.fn(async function speak(text) {
      const id = `u${nextId++}`;
      this.spoken.push({ id, text });
      return id;
    }),
    stop: jest.fn(),
    finish(id) { handlers['tts-finish']?.({ utteranceId: id }); },
    cancel(id) { handlers['tts-cancel']?.({ utteranceId: id }); },
    error(id) { handlers['tts-error']?.({ utteranceId: id }); },
    handlers,
  };
};

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('toEngineRate', () => {
  it('passes Android the multiplier unchanged', () => {
    expect(LISTEN_RATES.map((r) => toEngineRate(r, 'android'))).toEqual(LISTEN_RATES);
  });

  it("maps every rate inside iOS's open 0-1 range, 1x at its 0.5 normal", () => {
    const mapped = LISTEN_RATES.map((r) => toEngineRate(r, 'ios'));
    expect(toEngineRate(1, 'ios')).toBe(0.5);
    mapped.forEach((v) => {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(1);
    });
    // Faster choices stay faster, and none passes ~1.6x normal.
    expect([...mapped].sort((a, b) => a - b)).toEqual(mapped);
    expect(Math.max(...mapped)).toBeLessThanOrEqual(0.65);
  });
});

describe('listenPlayer', () => {
  it('speaks items in order and resolves done after the last finish', async () => {
    const tts = fakeTts();
    const player = createListenPlayer({ tts });
    const result = player.speakSequence([
      { text: '안녕하세요', locale: 'ko-KR', rate: 1 },
      { text: 'hello', locale: 'en-US', rate: 1 },
    ]);
    await flush();
    expect(tts.spoken.map((s) => s.text)).toEqual(['안녕하세요']);
    tts.finish('u1');
    await flush();
    await flush();
    expect(tts.spoken.map((s) => s.text)).toEqual(['안녕하세요', 'hello']);
    tts.finish('u2');
    await expect(result).resolves.toBe('done');
    // The voice switched once per language, not per utterance.
    expect(tts.setDefaultLanguage.mock.calls.map((c) => c[0])).toEqual(['ko-KR', 'en-US']);
    expect(tts.setDefaultRate).toHaveBeenCalledWith(toEngineRate(1), true);
  });

  it('stop() cancels the running sequence and later items never play', async () => {
    const tts = fakeTts();
    const player = createListenPlayer({ tts });
    const result = player.speakSequence([
      { text: 'one', locale: 'en-US', rate: 1 },
      { text: 'two', locale: 'en-US', rate: 1 },
    ]);
    await flush();
    player.stop();
    await expect(result).resolves.toBe('stopped');
    expect(tts.stop).toHaveBeenCalled();
    await flush();
    expect(tts.spoken.map((s) => s.text)).toEqual(['one']);
  });

  it('a new sequence supersedes the old one', async () => {
    const tts = fakeTts();
    const player = createListenPlayer({ tts });
    const first = player.speakSequence([{ text: 'first', locale: 'en-US', rate: 1 }, { text: 'never', locale: 'en-US', rate: 1 }]);
    await flush();
    const second = player.speakSequence([{ text: 'second', locale: 'en-US', rate: 1 }]);
    await flush();
    tts.finish('u1');
    await expect(first).resolves.toBe('stopped');
    tts.finish('u2');
    await expect(second).resolves.toBe('done');
    expect(tts.spoken.map((s) => s.text)).toEqual(['first', 'second']);
  });

  it('reports an engine error instead of racing on (Android)', async () => {
    const { Platform } = require('react-native');
    const originalOS = Platform.OS;
    Platform.OS = 'android';
    try {
      const tts = fakeTts();
      const player = createListenPlayer({ tts });
      const result = player.speakSequence([{ text: 'x', locale: 'mn-MN', rate: 1 }, { text: 'y', locale: 'mn-MN', rate: 1 }]);
      await flush();
      tts.error('u1');
      await expect(result).resolves.toBe('error');
      expect(tts.spoken).toHaveLength(1);
    } finally {
      Platform.OS = originalOS;
    }
  });

  it('does not subscribe to tts-error on iOS, which has no such event', () => {
    const { Platform } = require('react-native');
    const originalOS = Platform.OS;
    Platform.OS = 'ios';
    try {
      const tts = fakeTts();
      createListenPlayer({ tts });
      const events = tts.addEventListener.mock.calls.map(([name]) => name);
      expect(events).not.toContain('tts-error');
      expect(events).toEqual(expect.arrayContaining(['tts-finish', 'tts-cancel', 'tts-progress']));
    } finally {
      Platform.OS = originalOS;
    }
  });

  it('times silent gaps with the injected screen-off-safe delay, not setTimeout', async () => {
    const tts = fakeTts();
    let release;
    const delay = jest.fn(() => new Promise((resolve) => { release = resolve; }));
    const timeoutSpy = jest.spyOn(global, 'setTimeout');
    const player = createListenPlayer({ tts, delay });
    const result = player.speakSequence([
      { text: 'word', locale: 'en-US', rate: 1 },
      { pauseMs: 450 },
      { text: 'meaning', locale: 'en-US', rate: 1 },
    ]);
    await flush();
    tts.finish('u1');
    await flush();
    await flush();
    expect(delay).toHaveBeenCalledWith(450);
    const gapTimers = timeoutSpy.mock.calls.filter(([, ms]) => ms === 450);
    timeoutSpy.mockRestore();
    expect(gapTimers).toHaveLength(0);
    // The next utterance waits for the gap.
    expect(tts.spoken.map((s) => s.text)).toEqual(['word']);
    release();
    await flush();
    await flush();
    expect(tts.spoken.map((s) => s.text)).toEqual(['word', 'meaning']);
    tts.finish('u2');
    await expect(result).resolves.toBe('done');
  });

  it('does not hang when the finish event beats the speak() promise', async () => {
    const tts = fakeTts();
    // Fire the finish event synchronously inside speak, before its promise resolves.
    tts.speak = jest.fn(async function speak(text) {
      const id = 'early';
      this.spoken.push({ id, text });
      tts.handlers['tts-finish']?.({ utteranceId: id });
      return id;
    });
    const player = createListenPlayer({ tts });
    await expect(player.speakSequence([{ text: 'a', locale: 'en-US', rate: 1 }])).resolves.toBe('done');
  });

  it('runs before() hooks as each item starts', async () => {
    const tts = fakeTts();
    const player = createListenPlayer({ tts });
    const order = [];
    const result = player.speakSequence([
      { text: 'a', locale: 'en-US', rate: 1, before: () => order.push('a') },
      { text: 'b', locale: 'en-US', rate: 1, before: () => order.push('b') },
    ]);
    await flush();
    expect(order).toEqual(['a']);
    tts.finish('u1');
    await flush();
    await flush();
    expect(order).toEqual(['a', 'b']);
    tts.finish('u2');
    await result;
  });
});

describe('voiceLocaleFor', () => {
  it('maps app language codes to engine locales', () => {
    expect(voiceLocaleFor('ko')).toBe('ko-KR');
    expect(voiceLocaleFor('zh')).toBe('zh-CN');
    expect(voiceLocaleFor('zh-Hant')).toBe('zh-TW');
    expect(voiceLocaleFor('ja')).toBe('ja-JP');
    expect(voiceLocaleFor('pt')).toBe('pt-BR');
    expect(voiceLocaleFor('ko-KR')).toBe('ko-KR');
    expect(voiceLocaleFor('ko_kr')).toBe('ko-KR');
    expect(voiceLocaleFor('')).toBe('en-US');
    expect(voiceLocaleFor('xx')).toBe('en-US');
  });

  it('has a sample line for Japanese and Portuguese voices', () => {
    expect(voiceSampleFor('ja-JP')).toMatch(/本を読み/);
    expect(voiceSampleFor('pt-BR')).toMatch(/Vamos ler/);
    expect(voiceSampleFor('de-DE')).toBe(voiceSampleFor('en-US'));
  });

  it('offers normal speed among the rates', () => {
    expect(LISTEN_RATES).toContain(1);
  });
});


describe('listenPlayer teardown', () => {
  it('unhooks through the subscriptions, not removeEventListener', () => {
    const tts = fakeTts();
    const player = createListenPlayer({ tts });
    expect(() => player.destroy()).not.toThrow();
    expect(tts.removeEventListener).not.toHaveBeenCalled();
    expect(Object.keys(tts.handlers)).toEqual([]);
  });

  it('puts a chosen voice on after the language, and again after switching languages', async () => {
    const tts = fakeTts();
    const calls = [];
    tts.setDefaultLanguage.mockImplementation(async (locale) => { calls.push(`lang:${locale}`); });
    tts.setDefaultVoice.mockImplementation(async (id) => { calls.push(`voice:${id}`); });
    const player = createListenPlayer({ tts });
    const done = player.speakSequence([
      { text: '하나', locale: 'ko-KR', voice: 'ko-kr-x-kod-local' },
      { text: 'one', locale: 'en-US' },
      { text: '둘', locale: 'ko-KR', voice: 'ko-kr-x-kod-local' },
    ]);
    for (let i = 0; i < 3; i += 1) {
      await flush();
      tts.finish(tts.spoken[i].id);
    }
    await expect(done).resolves.toBe('done');
    expect(calls).toEqual([
      'lang:ko-KR', 'voice:ko-kr-x-kod-local',
      'lang:en-US',
      'lang:ko-KR', 'voice:ko-kr-x-kod-local',
    ]);
  });

  it('sets its language again after a pronunciation button changed the engine', async () => {
    const { markTtsEngineChanged } = require('../ttsEngineState');
    const tts = fakeTts();
    const player = createListenPlayer({ tts, delay: () => Promise.resolve() });
    const first = player.speakSequence([{ text: '첫 문장입니다', locale: 'ko-KR', rate: 1 }]);
    await flush();
    tts.finish(tts.spoken[0].id);
    await first;
    expect(tts.setDefaultLanguage).toHaveBeenCalledTimes(1);

    markTtsEngineChanged();
    const second = player.speakSequence([{ text: '두 번째 문장입니다', locale: 'ko-KR', rate: 1 }]);
    await flush();
    tts.finish(tts.spoken[1].id);
    await second;
    expect(tts.setDefaultLanguage).toHaveBeenCalledTimes(2);
    expect(tts.setDefaultRate).toHaveBeenCalledTimes(2);
  });

  it('sets the pitch once and only when it changes', async () => {
    const tts = fakeTts();
    const player = createListenPlayer({ tts });
    const done = player.speakSequence([
      { text: 'a', locale: 'en-US', pitch: 1.15 },
      { text: 'b', locale: 'en-US', pitch: 1.15 },
    ]);
    for (let i = 0; i < 2; i += 1) {
      await flush();
      tts.finish(tts.spoken[i].id);
    }
    await done;
    expect(tts.setDefaultPitch.mock.calls).toEqual([[1.15]]);
  });
});

describe('onDeviceVoicesFor', () => {
  const voices = [
    { id: 'ko-kr-x-kod-local', language: 'ko-KR', networkConnectionRequired: false, notInstalled: false },
    { id: 'ko-kr-x-ism-local', language: 'ko-KR', networkConnectionRequired: false, notInstalled: false },
    { id: 'ko-kr-x-ism-network', language: 'ko-KR', networkConnectionRequired: true, notInstalled: false },
    { id: 'ko-kr-x-kob-local', language: 'ko-KR', networkConnectionRequired: false, notInstalled: true },
    { id: 'ko-KR-language', language: 'ko-KR', networkConnectionRequired: false, notInstalled: false },
    { id: 'ko-KR-SMTf00', language: 'ko-KR', networkConnectionRequired: false, notInstalled: false },
    { id: 'cmn-cn-x-ccc-local', language: 'cmn-CN', networkConnectionRequired: false, notInstalled: false },
    { id: 'cmn-tw-x-ctc-local', language: 'cmn-TW', networkConnectionRequired: false, notInstalled: false },
    { id: 'en-us-x-iob-local', language: 'en-US', networkConnectionRequired: false, notInstalled: false },
  ];

  it('keeps only offline, installed voices of the language, numbered by name', () => {
    expect(onDeviceVoicesFor(voices, 'ko-KR')).toEqual([
      { id: 'ko-KR-SMTf00', number: 1, gender: 'female', quality: 0 },
      { id: 'ko-kr-x-ism-local', number: 2, gender: null, quality: 0 },
      { id: 'ko-kr-x-kod-local', number: 3, gender: null, quality: 0 },
    ]);
  });

  it('matches Mandarin voices reported as cmn, by region', () => {
    expect(onDeviceVoicesFor(voices, 'zh-CN').map((v) => v.id)).toEqual(['cmn-cn-x-ccc-local']);
    expect(onDeviceVoicesFor(voices, 'zh-TW').map((v) => v.id)).toEqual(['cmn-tw-x-ctc-local']);
  });

  it('copes with no voices at all', () => {
    expect(onDeviceVoicesFor(null, 'ko-KR')).toEqual([]);
  });

  it('treats a sentence "finished" instantly as an error (an engine with no voice)', async () => {
    const tts = fakeTts();
    let clock = 0;
    const player = createListenPlayer({ tts, now: () => clock });
    const sentence = 'Once upon a time there were four little rabbits.';

    const silent = player.speakSequence([{ text: sentence, locale: 'en-US', rate: 1 }]);
    await flush();
    clock += 5;
    tts.finish('u1');
    await expect(silent).resolves.toBe('error');

    const spoken = player.speakSequence([{ text: sentence, locale: 'en-US', rate: 1 }]);
    await flush();
    clock += 2500;
    tts.finish('u2');
    await expect(spoken).resolves.toBe('done');
  });
});

describe('applyVoiceCheck', () => {
  const listed = [
    { id: 'en-US-SMTf00', number: 1, gender: 'female', quality: 0 },
    { id: 'en-US-SMTm00', number: 2, gender: 'male', quality: 0 },
    { id: 'en-us-x-iob-local', number: 3, gender: null, quality: 0 },
  ];

  it('keeps only the voices heard speaking, numbered without gaps', () => {
    const result = applyVoiceCheck(listed, {
      defaultVoice: true,
      voices: { 'en-US-SMTf00': false, 'en-US-SMTm00': true, 'en-us-x-iob-local': true },
    });
    expect(result.defaultVoice).toBe(true);
    expect(result.voices.map((v) => [v.id, v.number])).toEqual([
      ['en-US-SMTm00', 1],
      ['en-us-x-iob-local', 2],
    ]);
  });

  it('reports a phone with no working voice at all', () => {
    expect(applyVoiceCheck(listed, { defaultVoice: false, voices: {} })).toEqual({ defaultVoice: false, voices: [] });
  });

  it('keeps every listed voice when the check could not run', () => {
    expect(applyVoiceCheck(listed, null)).toEqual({ defaultVoice: null, voices: listed });
  });
});

describe('loadWorkingVoices', () => {
  const engine = (voices) => ({
    getInitStatus: jest.fn(async () => 'success'),
    voices: jest.fn(async () => voices),
  });
  const voice = (id, language) => ({ id, language, networkConnectionRequired: false, notInstalled: false });

  it('lists only what the check heard, and re-checks only what failed', async () => {
    const tts = engine([voice('en-US-SMTf00', 'en-US'), voice('en-US-SMTm00', 'en-US')]);
    const check = jest.fn(async () => ({ defaultVoice: true, voices: { 'en-US-SMTf00': true, 'en-US-SMTm00': false } }));
    const first = await loadWorkingVoices('en-US', { tts, check });
    expect(first.voices.map((v) => v.id)).toEqual(['en-US-SMTf00']);
    expect(check).toHaveBeenLastCalledWith('en-US', ['en-US-SMTf00', 'en-US-SMTm00'], voiceSampleFor('en-US'));

    // The reader downloads the second voice and opens the picker again.
    check.mockImplementationOnce(async () => ({ defaultVoice: true, voices: { 'en-US-SMTm00': true } }));
    const second = await loadWorkingVoices('en-US', { tts, check });
    expect(check).toHaveBeenLastCalledWith('en-US', ['en-US-SMTm00'], voiceSampleFor('en-US'));
    expect(second.voices.map((v) => v.id)).toEqual(['en-US-SMTf00', 'en-US-SMTm00']);

    // Everything is confirmed now: no check at all.
    check.mockClear();
    await loadWorkingVoices('en-US', { tts, check });
    expect(check).not.toHaveBeenCalled();
  });

  it('falls back to the engine list when the check cannot run', async () => {
    const tts = engine([voice('ja-JP-SMTf00', 'ja-JP')]);
    const result = await loadWorkingVoices('ja-JP', { tts, check: async () => null });
    expect(result.defaultVoice).toBeNull();
    expect(result.voices.map((v) => v.id)).toEqual(['ja-JP-SMTf00']);
  });
});

describe('listenPlayer word progress', () => {
  it('passes the engine word ranges to the playing item only', async () => {
    const tts = fakeTts();
    const player = createListenPlayer({ tts });
    const seen = [];
    const result = player.speakSequence([
      { text: 'hello there', locale: 'en-US', rate: 1, onProgress: (range) => seen.push(range) },
    ]);
    await flush();
    tts.handlers['tts-progress']({ utteranceId: 'u1', start: 6, end: 11, frame: 0 });
    tts.handlers['tts-progress']({ utteranceId: 'other', start: 0, end: 3, frame: 0 });
    tts.finish('u1');
    await result;
    // After the item is done, late events go nowhere.
    tts.handlers['tts-progress']({ utteranceId: 'u1', start: 0, end: 5, frame: 0 });
    expect(seen).toEqual([{ start: 6, end: 11 }]);
  });
});

describe('iPhone voices', () => {
  const apple = (id, name, language, quality = 300) => ({ id: `com.apple.${id}`, name, language, quality });
  const english = [
    apple('speech.synthesis.voice.Bells', 'Bells', 'en-US'),
    apple('speech.synthesis.voice.Fred', 'Fred', 'en-US'),
    apple('eloquence.en-US.Eddy', 'Eddy', 'en-US'),
    apple('voice.super-compact.en-US.Samantha', 'Samantha', 'en-US'),
    apple('voice.enhanced.en-US.Allison', 'Allison (Enhanced)', 'en-US', 500),
    // react-native-tts reports premium voices as ordinary ones.
    apple('voice.premium.en-US.Zoe', 'Zoe (Premium)', 'en-US', 300),
  ];

  let originalOS;
  const { Platform } = require('react-native');
  beforeEach(() => { originalOS = Platform.OS; Platform.OS = 'ios'; });
  afterEach(() => { Platform.OS = originalOS; });

  it('lists them by name, best first, without the old computer voices', () => {
    expect(onDeviceVoicesFor(english, 'en-US').map((v) => v.name)).toEqual([
      'Zoe (Premium)', 'Allison (Enhanced)', 'Samantha', 'Eddy',
    ]);
  });

  it('only calls a downloaded voice the best one', () => {
    expect(bestVoiceIn(onDeviceVoicesFor(english, 'en-US')).name).toBe('Zoe (Premium)');
    expect(bestVoiceIn(onDeviceVoicesFor(english.slice(0, 4), 'en-US'))).toBeNull();
    expect(bestVoiceIn([])).toBeNull();
  });

  const speakWith = async (voices, item, os = 'ios') => {
    Platform.OS = os;
    const tts = { ...fakeTts(), getInitStatus: jest.fn(async () => true), voices: jest.fn(async () => voices) };
    const player = createListenPlayer({ tts });
    const result = player.speakSequence([item, item]);
    await flush();
    tts.finish('u1');
    await flush();
    tts.finish('u2');
    await expect(result).resolves.toBe('done');
    return tts;
  };
  const word = { text: 'word', locale: 'en-US', rate: 1 };

  it('reads with the best downloaded voice until the reader picks one', async () => {
    const tts = await speakWith(english, word);
    expect(tts.setDefaultVoice.mock.calls).toEqual([['com.apple.voice.premium.en-US.Zoe']]);
    // Looked up once, not before every utterance.
    expect(tts.voices).toHaveBeenCalledTimes(1);
  });

  it("keeps the reader's own pick", async () => {
    const tts = await speakWith(english, { ...word, voice: 'com.apple.eloquence.en-US.Eddy' });
    expect(tts.setDefaultVoice.mock.calls).toEqual([['com.apple.eloquence.en-US.Eddy']]);
  });

  it('leaves the phone default alone when nothing better is downloaded, and on Android', async () => {
    expect((await speakWith(english.slice(0, 4), word)).setDefaultVoice).not.toHaveBeenCalled();
    const android = await speakWith(english, word, 'android');
    expect(android.setDefaultVoice).not.toHaveBeenCalled();
    expect(android.voices).not.toHaveBeenCalled();
  });

  it('follows the word from the location and length iOS reports', async () => {
    const tts = fakeTts();
    const player = createListenPlayer({ tts });
    const seen = [];
    const result = player.speakSequence([{ ...word, text: 'hello there', onProgress: (range) => seen.push(range) }]);
    await flush();
    tts.handlers['tts-progress']({ utteranceId: 'u1', location: 6, length: 5 });
    tts.handlers['tts-progress']({ utteranceId: 'u1' });
    tts.finish('u1');
    await result;
    expect(seen).toEqual([{ start: 6, end: 11 }]);
  });

  it('forgets a saved old computer voice', () => {
    expect(savedVoices({ 'en-US': 'com.apple.speech.synthesis.voice.Bells', 'ko-KR': 'com.apple.voice.super-compact.ko-KR.Yuna' }))
      .toEqual({ 'ko-KR': 'com.apple.voice.super-compact.ko-KR.Yuna' });
  });
});

describe('savedVoices', () => {
  it('keeps phone voice ids and drops the old online voice', () => {
    expect(savedVoices({ 'en-US': 'cloud:juno', 'ko-KR': 'ko-KR-SMTf00', 'ja-JP': '' })).toEqual({ 'ko-KR': 'ko-KR-SMTf00' });
    expect(savedVoices(null)).toEqual({});
    expect(savedVoices('nope')).toEqual({});
  });
});

describe('natural voices', () => {
  const natural = (result) => ({
    voiceFor: jest.fn((choice) => (choice === 'phone' ? null : { name: 'junho' })),
    speak: jest.fn(async () => result),
    stop: jest.fn(),
  });

  it('reads with the natural voice and leaves the phone engine alone', async () => {
    const tts = fakeTts();
    const voices = natural({ outcome: 'finish', at: 0 });
    const player = createListenPlayer({ tts, natural: voices });
    await expect(player.speakSequence([{ text: ' 안녕하세요. ', locale: 'ko-KR', rate: 1.2, pitch: 1 }])).resolves.toBe('done');
    expect(voices.speak).toHaveBeenCalledWith('안녕하세요.', expect.objectContaining({ voice: { name: 'junho' }, rate: 1.2 }));
    expect(tts.spoken).toEqual([]);
  });

  it("hands the rest of a failed sentence to the phone's voice, words still in place", async () => {
    const tts = fakeTts();
    const onProgress = jest.fn();
    const player = createListenPlayer({ tts, natural: natural({ outcome: 'error', at: 6 }), now: () => 0 });
    const done = player.speakSequence([{ text: 'first, second', locale: 'en-US', rate: 1, voice: 'natural:phonon:Hugh', onProgress }]);
    await flush();
    await flush();
    expect(tts.spoken.map((item) => item.text)).toEqual(['second']);
    expect(tts.setDefaultVoice).not.toHaveBeenCalled();
    tts.handlers['tts-progress']({ utteranceId: 'u1', start: 0, end: 6 });
    expect(onProgress).toHaveBeenCalledWith({ start: 7, end: 13 });
    tts.finish('u1');
    await expect(done).resolves.toBe('done');
  });

  it("uses the phone's default voice when the reader chose it", async () => {
    const tts = fakeTts();
    const voices = natural({ outcome: 'finish', at: 0 });
    const player = createListenPlayer({ tts, natural: voices });
    const done = player.speakSequence([{ text: 'hi', locale: 'en-US', rate: 1, voice: 'phone' }]);
    await flush();
    await flush();
    expect(voices.speak).not.toHaveBeenCalled();
    expect(tts.setDefaultVoice).not.toHaveBeenCalled();
    tts.finish('u1');
    await expect(done).resolves.toBe('done');
    player.stop();
    expect(voices.stop).toHaveBeenCalled();
  });
});
