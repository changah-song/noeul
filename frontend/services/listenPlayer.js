import { Platform } from 'react-native';
import Tts from 'react-native-tts';
import { checkVoices } from '../modules/tts-voice-check/src';
import { listenDelay } from './listenDelay';
import { PHONE_VOICE, naturalVoiceFor, speakNatural, stopNatural } from './naturalVoices';
import { markTtsEngineChanged, ttsEngineGeneration } from './ttsEngineState';

// Listen mode's voice: a small queue over the phone's own text-to-speech
// engine. The reader screen hands it sequences of utterances (the sentence,
// then for study mode each underlined word and its meaning) and waits for the
// sequence to finish before stepping the focus beam to the next sentence.
//
// The engine is free and works offline; the voice is whatever the phone has
// installed for the language (Samsung or Google TTS on a Galaxy), or one of
// the app's own natural voices once the reader has downloaded them
// (services/naturalVoices.js). Nothing here touches the network.

// BCP-47 locale the engine understands for each language code the app uses.
const VOICE_LOCALES = {
  en: 'en-US',
  ko: 'ko-KR',
  zh: 'zh-CN',
  'zh-hant': 'zh-TW',
  ja: 'ja-JP',
  fr: 'fr-FR',
  es: 'es-ES',
  ru: 'ru-RU',
  vi: 'vi-VN',
  id: 'id-ID',
  th: 'th-TH',
  ar: 'ar-SA',
  mn: 'mn-MN',
  pt: 'pt-BR',
};

export const voiceLocaleFor = (code) => {
  const raw = String(code || '').trim().replace('_', '-');
  if (!raw) return 'en-US';
  const lower = raw.toLowerCase();
  if (VOICE_LOCALES[lower]) return VOICE_LOCALES[lower];
  if (['zh-tw', 'zh-hk', 'zh-mo'].includes(lower)) return 'zh-TW';
  // Already a full locale such as ko-KR: keep its casing convention.
  if (/^[a-z]{2,3}-[a-z]{2,4}$/i.test(raw)) {
    const [language, region] = raw.split('-');
    return `${language.toLowerCase()}-${region.toUpperCase()}`;
  }
  return VOICE_LOCALES[lower.split('-')[0]] || 'en-US';
};

// iPhones list Apple's old computer voices (Bells, Zarvox, Fred...) next to
// the real ones, and for English they outnumber them. None suits a book, so
// they are never offered.
const isAppleVoice = (id) => /^com\.apple\./i.test(String(id || ''));
const isAppleOldVoice = (id) => /^com\.apple\.speech\.synthesis\.voice\./i.test(String(id || ''));

// The voices saved in the listen prefs, one id per locale. Ids the app's
// former online voice left behind ("cloud:juno") and voices no longer offered
// are dropped, so those readers go back to the phone's default voice.
export const savedVoices = (voices) => (
  voices && typeof voices === 'object'
    ? Object.fromEntries(
      Object.entries(voices).filter(([, id]) => (
        typeof id === 'string' && id && !id.startsWith('cloud:') && !isAppleOldVoice(id)
      ))
    )
    : {}
);

// Playback rates offered in the listen bar; 1 is the engine's normal speed.
export const LISTEN_RATES = [0.8, 1, 1.2, 1.5];
/** The speed after this one, and round again. */
export const nextListenRate = (rate) => LISTEN_RATES[(LISTEN_RATES.indexOf(rate) + 1) % LISTEN_RATES.length];

// The listen rates are multipliers of normal speed, which is Android's own
// scale. iOS's engine (AVSpeechUtterance) takes 0-1 instead, with 0.5 as
// normal, and react-native-tts passes the value through untouched: 0.8 played
// at near the engine's top speed, and 1 and up were refused outright (1 is
// the exclusive maximum), so the reader stayed stuck at that speed. Map onto
// iOS's scale with the inverse of the library's own Android curve
// ({0.5, 1x}, {0.75, 2x}), kept inside the engine's open range.
export const toEngineRate = (rate, os = Platform.OS) => {
  if (os !== 'ios') return rate;
  const mapped = rate < 1 ? rate / 2 : (rate + 1) / 4;
  return Math.min(0.95, Math.max(0.05, mapped));
};
// Voice pitch: lower / normal / higher. 1 is the voice's own pitch.
export const LISTEN_PITCHES = [0.85, 1, 1.15];

// A short line each voice reads in the picker so the reader can compare them.
const VOICE_SAMPLES = {
  ko: '안녕하세요. 오늘도 같이 책을 읽어 볼까요?',
  zh: '你好，我们今天一起来读这本书吧。',
  ja: 'こんにちは。今日も一緒に本を読みましょう。',
  en: 'Hello. Shall we read a few pages together today?',
  pt: 'Olá! Vamos ler algumas páginas juntos hoje?',
};
export const voiceSampleFor = (locale) => {
  const language = String(locale || '').split('-')[0].toLowerCase();
  return VOICE_SAMPLES[language] || VOICE_SAMPLES.en;
};

// Engines report Mandarin and Cantonese under their ISO 639-3 codes.
const LANGUAGE_ALIASES = { cmn: 'zh', zho: 'zh', chi: 'zh', kor: 'ko', jpn: 'ja', eng: 'en' };
const splitLocale = (locale) => {
  const [language = '', region = ''] = String(locale || '').replace(/_/g, '-').toLowerCase().split('-');
  return { language: LANGUAGE_ALIASES[language] || language, region };
};

// Samsung's engine names its voices like ko-KR-SMTf00 / ko-KR-SMTm00.
const voiceGender = (name) => {
  const match = /-smt([fm])\d/i.exec(String(name || ''));
  if (!match) return null;
  return match[1].toLowerCase() === 'f' ? 'female' : 'male';
};

// How good a voice sounds, best first. Only Apple's ids tell: the large
// downloads ("premium", then "enhanced"), the small voices every iPhone has,
// then the synthetic Eloquence ones made for screen readers. react-native-tts
// reports 500 for enhanced, but plain 300 for premium, hence the ids.
const PREMIUM = 0;
const ENHANCED = 1;
const STANDARD = 2;
const SYNTHETIC = 3;
const voiceTier = (voice) => {
  const id = String(voice?.id || '');
  if (!isAppleVoice(id)) return STANDARD;
  if (/\.premium\./i.test(id)) return PREMIUM;
  if (/\.enhanced\./i.test(id) || Number(voice.quality) >= 500) return ENHANCED;
  return /\.eloquence\./i.test(id) ? SYNTHETIC : STANDARD;
};
// iPhone voices have real names ("Yuna", "Ava (Premium)", already in the
// phone's language); Android's are only ids, so those go by number.
const voiceName = (voice) => (
  isAppleVoice(voice?.id) && typeof voice.name === 'string' ? voice.name.trim() || undefined : undefined
);

// The voices the reader can pick for a locale: on this phone, for the same
// language and region, already downloaded and working offline. Engines list
// a "<locale>-language" alias for their default voice; that is the "Phone
// default" row, so it is left out here. Ordered by name, best-sounding first
// where the phone tells, so "Voice 2" stays the same voice between visits.
export const onDeviceVoicesFor = (voices, locale) => {
  const target = splitLocale(locale);
  const seen = new Set();
  return (Array.isArray(voices) ? voices : [])
    .filter((voice) => {
      const id = String(voice?.id || '');
      if (!id || seen.has(id)) return false;
      if (voice.networkConnectionRequired || voice.notInstalled) return false;
      if (/-language$/i.test(id) || isAppleOldVoice(id)) return false;
      const own = splitLocale(voice.language);
      if (own.language !== target.language) return false;
      if (target.region && own.region && own.region !== target.region) return false;
      seen.add(id);
      return true;
    })
    .sort((a, b) => voiceTier(a) - voiceTier(b)
      || String(voiceName(a) || a.id).localeCompare(String(voiceName(b) || b.id)))
    .map((voice, index) => ({
      id: String(voice.id),
      number: index + 1,
      name: voiceName(voice),
      gender: voiceGender(voice.id),
      quality: Number(voice.quality) || 0,
    }));
};

// The downloaded premium or enhanced voice to read with when the reader has
// not picked one. Asked for a language, iOS can hand back the small built-in
// voice even when a far better one is installed. Null when there is none (and
// on Android): the phone's default then reads.
export const bestVoiceIn = (voices) => {
  const first = Array.isArray(voices) ? voices[0] : null;
  return first && voiceTier(first) <= ENHANCED ? first : null;
};

// That voice's id (or null) per locale, so it isn't looked up before every
// utterance; refreshed whenever the voices are listed again.
const bestVoiceIds = new Map();

export const loadOnDeviceVoices = async (locale, tts = Tts) => {
  try {
    await tts.getInitStatus();
    const voices = onDeviceVoicesFor(await tts.voices(), locale);
    bestVoiceIds.set(locale, bestVoiceIn(voices)?.id || null);
    return voices;
  } catch {
    return [];
  }
};

const bestVoiceIdFor = async (locale, tts) => {
  if (!bestVoiceIds.has(locale)) await loadOnDeviceVoices(locale, tts);
  return bestVoiceIds.get(locale) || null;
};

// Keep the voices the check heard speak, renumbered so the picker reads
// Voice 1, 2, 3 with no gaps. `check` is checkVoices' result; when the check
// could not run (null), every listed voice stays and the default is unknown.
export const applyVoiceCheck = (voices, check) => {
  const list = Array.isArray(voices) ? voices : [];
  if (!check || typeof check !== 'object') return { defaultVoice: null, voices: list };
  return {
    defaultVoice: check.defaultVoice === true,
    voices: list
      .filter((voice) => check.voices?.[voice.id] === true)
      .map((voice, index) => ({ ...voice, number: index + 1 })),
  };
};

// Voices (and the phone default) already heard speaking this app run, per
// locale. Only successes are kept: a voice that failed is tried again on the
// next open, since the reader may have just downloaded it.
const confirmedVoices = new Map();
const DEFAULT_VOICE = '\u0000default';

// The voices the picker may offer for a locale: what the engine lists, then
// only those that really speak (engines list voices they never downloaded).
// Resolves { defaultVoice: true | false | null, voices }.
export const loadWorkingVoices = async (locale, { tts = Tts, check = checkVoices } = {}) => {
  const listed = await loadOnDeviceVoices(locale, tts);
  const known = confirmedVoices.get(locale) || new Set();
  const unknownIds = listed.map((voice) => voice.id).filter((id) => !known.has(id));
  if (!known.has(DEFAULT_VOICE) || unknownIds.length > 0) {
    const result = await check(locale, unknownIds, voiceSampleFor(locale));
    if (!result) return applyVoiceCheck(listed, null);
    if (result.defaultVoice) known.add(DEFAULT_VOICE);
    unknownIds.forEach((id) => {
      if (result.voices?.[id]) known.add(id);
    });
    confirmedVoices.set(locale, known);
  }
  return applyVoiceCheck(listed, {
    defaultVoice: known.has(DEFAULT_VOICE),
    voices: Object.fromEntries(listed.map((voice) => [voice.id, known.has(voice.id)])),
  });
};

const LANGUAGE_SETTLE_MS = 1500;

// Even very fast speech takes over ~25 ms a character; a sentence of 12+
// characters "finished" in under a sixth of that never played.
export const isImplausiblyFast = (utterance, elapsedMs) => {
  const length = String(utterance || '').trim().length;
  return length >= 12 && elapsedMs < Math.min(400, length * 4);
};

const naturalSpeech = { voiceFor: naturalVoiceFor, speak: speakNatural, stop: stopNatural };

// `delay(ms)` times the silent gaps and engine timeouts. The default keeps
// time with the screen off (services/listenDelay.js); a JS setTimeout does not.
export const createListenPlayer = ({
  tts = Tts, now = Date.now, delay = listenDelay, natural = naturalSpeech,
} = {}) => {
  // A voice may have been downloaded since the last session.
  bestVoiceIds.clear();
  let session = 0;
  let currentId = null;
  let resolveCurrent = null;
  let currentLocale = null;
  let currentRate = null;
  let currentVoice = null;
  let currentPitch = null;
  // A finish event can arrive before speak()'s promise hands back the id for
  // a very short utterance; remember it so the wait does not hang.
  let lastEndedId = null;
  let lastEndedWith = null;
  // The playing item's onProgress: called with { start, end } (offsets in
  // its text) as the engine reaches each word. Engines that don't report
  // word ranges simply never call it.
  let currentProgress = null;

  const settle = (id, outcome) => {
    if (resolveCurrent && currentId != null && String(id) === String(currentId)) {
      const resolve = resolveCurrent;
      resolveCurrent = null;
      currentId = null;
      resolve(outcome);
      return;
    }
    lastEndedId = id;
    lastEndedWith = outcome;
  };
  const onFinish = (event) => settle(event?.utteranceId, 'finish');
  const onCancel = (event) => settle(event?.utteranceId, 'cancel');
  const onError = (event) => settle(event?.utteranceId, 'error');
  const onProgress = (event) => {
    // Before speak() hands back the id, the playing utterance is the only one.
    if (!currentProgress || (currentId != null && String(event?.utteranceId) !== String(currentId))) return;
    // Android reports { start, end }, iOS { location, length }.
    const start = Number(event?.start ?? event?.location);
    const end = Number(event?.end ?? (start + Number(event?.length)));
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    currentProgress({ start, end });
  };
  // Keep the subscriptions: react-native-tts's removeEventListener calls
  // NativeEventEmitter.removeListener, which React Native 0.81 removed, so
  // unhooking must go through each subscription's remove() instead.
  // iOS's engine has no 'tts-error' event (subscribing to it is an error
  // there); a failed utterance arrives as 'tts-cancel'.
  const subscriptions = [
    tts.addEventListener('tts-finish', onFinish),
    tts.addEventListener('tts-cancel', onCancel),
    ...(Platform.OS === 'ios' ? [] : [tts.addEventListener('tts-error', onError)]),
    tts.addEventListener('tts-progress', onProgress),
  ];

  const withTimeout = (promise, ms) => Promise.race([
    Promise.resolve(promise).catch(() => null),
    delay(ms),
  ]);

  // The engine generation these settings were applied in. The dictionary's
  // pronunciation button sets its own language and rate on the same engine;
  // after that, everything is set again (services/ttsEngineState.js).
  let settingsGeneration = ttsEngineGeneration();

  const prepare = async (locale, rate, voice, pitch) => {
    if (settingsGeneration !== ttsEngineGeneration()) {
      currentLocale = null;
      currentVoice = null;
      currentRate = null;
      currentPitch = null;
    }
    const before = [currentLocale, currentVoice, currentRate, currentPitch].join('|');
    await applySettings(locale, rate, voice, pitch);
    if ([currentLocale, currentVoice, currentRate, currentPitch].join('|') !== before) {
      settingsGeneration = markTtsEngineChanged();
    } else {
      settingsGeneration = ttsEngineGeneration();
    }
  };

  const applySettings = async (locale, rate, voice, pitch) => {
    const wantVoice = voice
      || (Platform.OS === 'ios' && locale
        ? await withTimeout(bestVoiceIdFor(locale, tts), LANGUAGE_SETTLE_MS)
        : null)
      || null;
    if ((locale && locale !== currentLocale) || wantVoice !== currentVoice) {
      // Set the voice before speaking; otherwise the first utterance after a
      // language change is read with the previous voice. setLanguage resets
      // the engine to that language's default voice, so a chosen voice goes
      // on after it; a voice the phone no longer has keeps the default.
      if (locale) await withTimeout(tts.setDefaultLanguage(locale), LANGUAGE_SETTLE_MS);
      if (wantVoice) await withTimeout(tts.setDefaultVoice(wantVoice), LANGUAGE_SETTLE_MS);
      currentLocale = locale || currentLocale;
      currentVoice = wantVoice;
    }
    if (Number.isFinite(rate) && rate !== currentRate) {
      // skipTransform: Android takes the multiplier as is; iOS gets it mapped
      // onto its own 0-1 scale (see toEngineRate).
      await withTimeout(tts.setDefaultRate(toEngineRate(rate), true), LANGUAGE_SETTLE_MS);
      currentRate = rate;
    }
    const wantPitch = Number.isFinite(pitch) ? pitch : 1;
    if (wantPitch !== currentPitch) {
      await withTimeout(tts.setDefaultPitch(wantPitch), LANGUAGE_SETTLE_MS);
      currentPitch = wantPitch;
    }
  };

  // Speak one utterance; resolves 'finish', 'cancel' or 'error'. A natural
  // voice that fails hands the rest of the sentence to the phone's voice.
  const speakOne = async (item, mySession) => {
    const utterance = String(item.text || '').trim();
    if (!utterance) return 'finish';
    const reader = natural.voiceFor(item.voice, item.locale);
    if (!reader) return speakWithPhone({ ...item, text: utterance }, mySession);
    const { outcome, at } = await natural.speak(utterance, {
      voice: reader, rate: item.rate, pitch: item.pitch, onProgress: item.onProgress,
    });
    if (mySession !== session) return 'cancel';
    if (outcome !== 'error') return outcome;
    const rest = utterance.slice(at).trimStart();
    const base = utterance.length - rest.length;
    return speakWithPhone({
      ...item,
      text: rest,
      onProgress: typeof item.onProgress === 'function'
        ? ({ start, end }) => item.onProgress({ start: base + start, end: base + end })
        : undefined,
    }, mySession);
  };

  const speakWithPhone = async ({ text: utterance, locale, rate, voice: choice, pitch, onProgress: progress }, mySession) => {
    // "Phone default", or a natural voice that isn't on this phone.
    const voice = !choice || choice === PHONE_VOICE || choice.startsWith('natural:') ? null : choice;
    await prepare(locale, rate, voice, pitch);
    if (mySession !== session) return 'cancel';
    lastEndedId = null;
    lastEndedWith = null;
    const waiter = new Promise((resolve) => {
      resolveCurrent = resolve;
    });
    let id;
    const startedAt = now();
    currentProgress = typeof progress === 'function' ? progress : null;
    try {
      id = await tts.speak(utterance);
    } catch {
      resolveCurrent = null;
      currentProgress = null;
      return 'error';
    }
    if (mySession !== session) {
      resolveCurrent = null;
      return 'cancel';
    }
    let outcome;
    if (lastEndedId != null && String(lastEndedId) === String(id)) {
      resolveCurrent = null;
      outcome = lastEndedWith;
    } else {
      currentId = id;
      outcome = await waiter;
    }
    // A newer sequence may already have put its own handler on.
    if (mySession === session) currentProgress = null;
    // Some engines without a voice for the language report every utterance
    // as finished at once, without a sound: the reader then raced through the
    // chapter. A sentence can't be read that fast, so count it as an error.
    if (outcome === 'finish' && isImplausiblyFast(utterance, now() - startedAt)) {
      return 'error';
    }
    return outcome;
  };

  // End whatever is playing: the engine flushes its queue and the waiting
  // sequence resolves 'cancel'.
  const interrupt = () => {
    session += 1;
    const resolve = resolveCurrent;
    resolveCurrent = null;
    currentId = null;
    currentProgress = null;
    natural.stop();
    try {
      tts.stop();
    } catch {
      // The engine may not be bound yet; nothing to stop then.
    }
    if (resolve) resolve('cancel');
  };

  return {
    // Speak the items in order. Resolves 'done' when every item finished,
    // 'stopped' when stop() or a newer sequence interrupted it, 'error' when
    // the engine failed (usually no voice installed for the language).
    async speakSequence(items = []) {
      interrupt();
      const mySession = session;
      for (const item of items) {
        if (typeof item?.before === 'function') item.before();
        // A silent gap (no text), e.g. between one word and the next.
        if (!item?.text && Number(item?.pauseMs) > 0) {
          await delay(Number(item.pauseMs));
          if (mySession !== session) return 'stopped';
          continue;
        }
        const outcome = await speakOne(item, mySession);
        if (mySession !== session || outcome === 'cancel') return 'stopped';
        if (outcome === 'error') return 'error';
      }
      return mySession === session ? 'done' : 'stopped';
    },

    stop() {
      interrupt();
    },

    destroy() {
      this.stop();
      subscriptions.forEach((subscription) => {
        try {
          subscription?.remove?.();
        } catch {
          // Already gone with the engine; nothing to unhook.
        }
      });
    },
  };
};
