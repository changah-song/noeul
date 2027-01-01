import { useCallback, useSyncExternalStore } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import NaturalVoices from '../modules/natural-voices/src';
import { pauseAfter, speechPieces } from './speechPieces';

// Listen mode's natural voices: NeuTTS for Korean and Chinese, Phonon for
// English. They are free, made on the phone and need no network once their
// pack is downloaded. Phones that can't run them, and iPhones for now, have
// none, and read with the phone's own voices (services/listenPlayer.js).

// Where the packs are. modules/natural-voices/README.md says how they are made.
const PACKS_URL = (process.env.EXPO_PUBLIC_VOICE_PACKS_URL
  || 'https://github.com/changah-song/noeul/releases/download/voices-1').replace(/\/+$/, '');

// A changed pack gets a new id, so a phone with the old one downloads it again.
const PACKS = {
  neutts: {
    engine: 'neutts',
    id: 'neutts-1',
    credit: 'NeuTTS (Neuphonic) · FLEURS, CC BY 4.0',
    sha256: '05d43682f58a96c5b7f4049afda21f7f356bb12a25cd0ee55778125cf55d690c',
    bytes: 73_421_590,
  },
  phonon: {
    engine: 'phonon',
    id: 'phonon-1',
    credit: 'Phonon (Gradium) · Apache 2.0',
    sha256: '03cf52946a89a1cbb3902e14475c7c2c636296f1d45d7009d5aa5f20d5a9f046',
    bytes: 56_391_460,
  },
};

const voice = (engine, name, gender, accent = null) => ({
  id: `natural:${engine}:${name}`,
  engine,
  name,
  label: name[0].toUpperCase() + name.slice(1),
  gender,
  accent,
});

// The first voice of a language reads until the reader picks another.
const VOICES = {
  'ko-KR': { pack: 'neutts', language: 'ko', voices: [voice('neutts', 'junho', 'male'), voice('neutts', 'minji', 'female')] },
  'zh-CN': {
    pack: 'neutts',
    language: 'zh',
    voices: [voice('neutts', 'jun', 'male'), voice('neutts', 'lin', 'female'), voice('neutts', 'wei', 'male')],
  },
  'en-US': {
    pack: 'phonon',
    language: 'en',
    voices: [
      voice('phonon', 'Hugh', 'male', 'uk'),
      voice('phonon', 'Edwin', 'male', 'uk'),
      voice('phonon', 'Maeve', 'female', 'uk'),
      voice('phonon', 'Freya', 'female', 'uk'),
      voice('phonon', 'Easton', 'male', 'us'),
      voice('phonon', 'Sterling', 'male', 'us'),
      voice('phonon', 'Juniper', 'female', 'us'),
      voice('phonon', 'Harper', 'female', 'us'),
    ],
  },
};

// The saved choice that means the phone's own voice, natural voices or not.
export const PHONE_VOICE = 'phone';

const entryFor = (locale) => {
  const entry = VOICES[locale];
  if (!entry || !NaturalVoices) return null;
  try {
    return NaturalVoices.supportedEngines().includes(entry.pack) ? entry : null;
  } catch {
    return null;
  }
};

// Each pack's { status, progress }: 'missing', 'downloading', 'installing',
// 'failed' (then it can be tried again) or 'ready'.
const states = {};
const downloads = {};
const listeners = new Set();

const setState = (key, next) => {
  states[key] = next;
  listeners.forEach((listener) => listener());
};

const stateOf = (key) => {
  if (!states[key]) {
    let installed = false;
    try {
      installed = NaturalVoices?.isInstalled(PACKS[key].id) === true;
    } catch {
      installed = false;
    }
    states[key] = { status: installed ? 'ready' : 'missing', progress: 0 };
  }
  return states[key];
};

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// Resolves true once the voices are ready. One download per pack at a time.
const downloadPack = (key) => {
  if (stateOf(key).status === 'ready') return Promise.resolve(true);
  if (downloads[key]) return downloads[key].done;
  const pack = PACKS[key];
  const target = `${FileSystem.cacheDirectory}${pack.id}.zip`;
  const download = { cancelled: false };
  const task = FileSystem.createDownloadResumable(`${PACKS_URL}/${pack.id}.zip`, target, {}, ({ totalBytesWritten }) => {
    if (download.cancelled) return;
    const progress = Math.min(1, totalBytesWritten / pack.bytes);
    // Every whole percent is plenty for the bar.
    if (progress - stateOf(key).progress >= 0.01) setState(key, { status: 'downloading', progress });
  });
  download.cancel = () => {
    download.cancelled = true;
    return task.cancelAsync().catch(() => {});
  };
  download.done = (async () => {
    setState(key, { status: 'downloading', progress: 0 });
    try {
      const result = await task.downloadAsync();
      if (download.cancelled) throw new Error('cancelled');
      if (!result?.uri || result.status !== 200) throw new Error(`HTTP ${result?.status}`);
      setState(key, { status: 'installing', progress: 1 });
      await NaturalVoices.install(pack.engine, pack.id, result.uri, pack.sha256);
      setState(key, { status: 'ready', progress: 1 });
      return true;
    } catch (error) {
      if (!download.cancelled) console.warn(`[voices] ${pack.id} was not downloaded:`, error?.message);
      await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
      setState(key, { status: download.cancelled ? 'missing' : 'failed', progress: 0 });
      return false;
    } finally {
      delete downloads[key];
    }
  })();
  downloads[key] = download;
  return download.done;
};

const removePack = async (key) => {
  await NaturalVoices.remove(PACKS[key].engine, PACKS[key].id);
  setState(key, { status: 'missing', progress: 0 });
};

// Whether this phone could read `locale` naturally, after a download.
export const naturalVoicesMissing = (locale) => {
  const entry = entryFor(locale);
  return Boolean(entry) && stateOf(entry.pack).status === 'missing';
};

// What the voice picker shows for a language; null when this phone has no
// natural voices for it.
export const useNaturalVoices = (locale) => {
  const entry = entryFor(locale);
  const key = entry?.pack;
  const state = useSyncExternalStore(subscribe, () => (key ? stateOf(key) : null));
  const download = useCallback(() => downloadPack(key), [key]);
  const cancel = useCallback(() => downloads[key]?.cancel(), [key]);
  const remove = useCallback(() => removePack(key), [key]);
  if (!entry) return null;
  return {
    ...state,
    pack: key,
    voices: entry.voices,
    megabytes: Math.round(PACKS[key].bytes / 1e6),
    credit: PACKS[key].credit,
    download,
    cancel,
    remove,
  };
};

// The natural voice that reads `locale` given the saved choice, or null for
// the phone's own voice.
export const naturalVoiceFor = (choice, locale) => {
  if (choice && !String(choice).startsWith('natural:')) return null;
  const entry = entryFor(locale);
  if (!entry || stateOf(entry.pack).status !== 'ready') return null;
  const chosen = entry.voices.find((item) => item.id === choice) || entry.voices[0];
  return { ...chosen, language: entry.language };
};

let lastId = 0;
let current = null;
let wordEvents = null;

const end = (speech, result) => {
  if (current === speech) current = null;
  speech.resolve(result);
};

// Say `text` with a voice from naturalVoiceFor. Resolves { outcome, at } like
// the native module: 'finish', 'cancel', or 'error' and how far it got.
// onProgress gets { start, end } for each word it reaches.
export const speakNatural = (text, { voice: reader, rate = 1, pitch = 1, onProgress } = {}) => {
  stopNatural();
  const pieces = speechPieces(text, { language: reader.language, timed: reader.engine !== 'phonon' });
  // A lone "*" or dash: nothing to say is not a failure.
  if (pieces.length === 0) return Promise.resolve({ outcome: 'finish', at: 0 });
  if (!wordEvents) {
    wordEvents = NaturalVoices.addListener('onWord', (event) => {
      if (event?.id === current?.id) current.onProgress?.({ start: event.start, end: event.end });
    });
  }
  lastId += 1;
  const speech = { id: lastId, onProgress };
  const spoken = new Promise((resolve) => { speech.resolve = resolve; });
  current = speech;
  Promise.resolve(NaturalVoices.speak({
    id: speech.id,
    engine: reader.engine,
    pack: PACKS[reader.engine].id,
    voice: reader.name,
    language: reader.language,
    pieces,
    rate,
    pitch,
    pauseMs: pauseAfter(text),
  })).then(
    (result) => end(speech, result || { outcome: 'error', at: 0 }),
    () => end(speech, { outcome: 'error', at: 0 })
  );
  return spoken;
};

export function stopNatural() {
  if (!current) return;
  const speech = current;
  end(speech, { outcome: 'cancel', at: 0 });
  try {
    NaturalVoices.stop();
  } catch {
    // The module went with the app; so did the sound.
  }
}
