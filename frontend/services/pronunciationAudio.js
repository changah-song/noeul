import NetInfo from '@react-native-community/netinfo';
import { Audio } from 'expo-av';
import Tts from 'react-native-tts';
import { toEngineRate, voiceLocaleFor } from './listenPlayer';
import { markTtsEngineChanged, ttsEngineGeneration } from './ttsEngineState';

let activeSound = null;
// Incremented per playback request. A request that resolves after a newer one
// started (e.g. a quick second tap) must not become the active sound.
let playbackRequestId = 0;

const cleanValue = (value) => (typeof value === 'string' ? value.trim() : '');

const isOnline = async () => {
  const state = await NetInfo.fetch();
  if (state.isConnected === false) {
    return false;
  }
  if (state.isInternetReachable === false) {
    return false;
  }
  return true;
};

const unloadActiveSound = async () => {
  if (!activeSound) {
    return;
  }

  const sound = activeSound;
  activeSound = null;
  try {
    await sound.unloadAsync();
  } catch {
    // Best effort cleanup only.
  }
};

// Unload one specific sound, clearing activeSound only if it is still that
// sound — a finished older sound must never stop the one now playing.
const unloadSound = async (sound) => {
  if (!sound) {
    return;
  }
  if (activeSound === sound) {
    activeSound = null;
  }
  try {
    await sound.unloadAsync();
  } catch {
    // Best effort cleanup only.
  }
};

const streamAudioUrl = async (url) => {
  const requestId = ++playbackRequestId;
  await unloadActiveSound();
  await Audio.setAudioModeAsync({
    allowsRecordingIOS: false,
    playsInSilentModeIOS: true,
    staysActiveInBackground: false,
    shouldDuckAndroid: true,
  });

  const { sound } = await Audio.Sound.createAsync(
    { uri: url },
    { shouldPlay: true }
  );
  if (requestId !== playbackRequestId) {
    // A newer tap superseded this one while it was loading.
    await unloadSound(sound);
    return;
  }
  activeSound = sound;
  sound.setOnPlaybackStatusUpdate((status) => {
    if (status?.didJustFinish) {
      unloadSound(sound);
    }
  });
};

// A word is read a touch slower than speech, so a learner hears every sound.
const WORD_RATE = 0.9;
const ENGINE_SETTLE_MS = 1500;
// The language this module last set on the engine, and the engine generation
// it was set in (services/ttsEngineState.js): while neither changed, a tap
// speaks at once without setting anything.
let preparedLocale = null;
let preparedGeneration = -1;

// The promise, or undefined after ms; the timer is cleared either way.
const withTimeout = (promise, ms, timeoutValue = undefined) => {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(timeoutValue), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};

export const resetPronunciationStateForTests = () => {
  preparedLocale = null;
  preparedGeneration = -1;
  playbackRequestId = 0;
  activeSound = null;
};

// Speak the word with the phone's own voice for `locale` (no network). Resolves
// true when it was handed to the engine, false when the phone can't say it:
// no engine, or no voice installed for the language (rather than reading a
// Korean word with an English voice).
const speakWithDeviceVoice = async (word, locale = 'en-US') => {
  const text = cleanValue(word);
  if (!text) {
    return false;
  }

  const requestId = ++playbackRequestId;
  await unloadActiveSound();
  // No engine the app can reach (or none installed): say so rather than
  // staying silent.
  const ready = await withTimeout(
    Promise.resolve(Tts.getInitStatus()).then(() => true, () => false),
    2500,
    true
  );
  if (!ready) {
    return false;
  }
  try {
    Tts.stop();
  } catch {
    // Nothing playing yet.
  }
  if (preparedLocale !== locale || preparedGeneration !== ttsEngineGeneration()) {
    // Set the voice before speaking, otherwise the first word after a
    // language change is read with the previous language. Bounded so an
    // engine that never settles can't swallow the tap.
    try {
      await withTimeout(Tts.setDefaultLanguage(locale), ENGINE_SETTLE_MS);
    } catch {
      // The phone has no voice for this language.
      preparedLocale = null;
      return false;
    }
    try {
      await withTimeout(Tts.setDefaultRate(toEngineRate(WORD_RATE), true), ENGINE_SETTLE_MS);
      await withTimeout(Tts.setDefaultPitch(1), ENGINE_SETTLE_MS);
    } catch {
      // Keep the engine's own rate and pitch.
    }
    preparedLocale = locale;
    // Listen sets its own voice and rate again before its next sentence.
    preparedGeneration = markTtsEngineChanged();
  }
  if (requestId !== playbackRequestId) {
    return true;
  }
  try {
    await Tts.speak(text);
  } catch {
    return false;
  }
  return true;
};

// Any target language's word or phrase, read by the phone's voice for it:
// Korean and Chinese words, English phrases, a Learn word. Resolves 'tts',
// or 'unavailable' when the phone has no voice for the language.
export const playWordPronunciation = async ({ word, language = 'en', script = null } = {}) => {
  const code = String(language || 'en').toLowerCase();
  const locale = code === 'zh' && script === 'traditional'
    ? voiceLocaleFor('zh-hant')
    : voiceLocaleFor(code);
  const spoke = await speakWithDeviceVoice(word, locale);
  return spoke ? 'tts' : 'unavailable';
};

export const playEnglishPronunciation = async ({
  word,
  audioUs,
  audioUk,
  preferredAccent = 'us',
} = {}) => {
  const isUk = preferredAccent === 'uk';
  const audioUrl = isUk ? cleanValue(audioUk) : cleanValue(audioUs);
  const ttsLanguage = isUk ? 'en-GB' : 'en-US';

  if (audioUrl && await isOnline()) {
    try {
      await streamAudioUrl(audioUrl);
      return 'stream';
    } catch {
      // Fall through to local TTS if streaming fails.
    }
  }

  const spoke = await speakWithDeviceVoice(word, ttsLanguage);
  return spoke ? 'tts' : 'unavailable';
};
