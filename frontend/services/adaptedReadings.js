import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';

import {
  fetchAdaptedStatus,
  generateAdaptedArticle,
  generateClassicEpisode,
} from './api/adaptedReading';
import { buildTextPackage } from './publicDomainBooks';

// Daily adapted readings on this device: the readings made so far (text in a
// file, details in a JSON file next to it, so the reader can open one from its
// URI alone), and per owner/profile/language which episode of each classic
// comes next, and the classic and today's topic picked.
//
// A reading takes 10-60 seconds to make. The request lives here, not in a
// screen, so leaving Home and coming back finds it still running (subscribe).

export const ADAPTED_URI_PREFIX = 'adapted:';
// Target languages with adapted readings (the server's adapted_reading.LANGUAGES).
export const ADAPTED_LANGUAGES = ['zh', 'ko', 'en'];
// Every reading is this long for now; the server can also do 5 and 10.
export const ADAPTED_MINUTES = 3;
const KEEP_READINGS = 30;
const STATE_KEY_PREFIX = 'adapted-readings:v1';

export const isAdaptedReadingUri = (uri) => String(uri || '').startsWith(ADAPTED_URI_PREFIX);
export const adaptedReadingUri = (id) => `${ADAPTED_URI_PREFIX}${id}`;
const idFromUri = (uri) => String(uri || '').slice(ADAPTED_URI_PREFIX.length).replace(/[^A-Za-z0-9_-]/g, '');

const readingsDirectory = () => `${FileSystem.documentDirectory}adapted-readings/`;
const textPath = (id) => `${readingsDirectory()}${id}.txt`;
const metaPath = (id) => `${readingsDirectory()}${id}.json`;
const picturePath = (file) => `${readingsDirectory()}${file}`;

const stateKey = ({ ownerId, profileId, language }) => (
  `${STATE_KEY_PREFIX}:${ownerId || 'guest'}:${profileId || 'default'}:${language || 'zh'}`
);

const emptyState = () => ({ lastStatus: null, readings: [], progress: {}, classicId: null, classicChangedOn: null, topicPick: null, topicChangedOn: null });

export const loadAdaptedState = async (scope) => {
  try {
    const raw = await AsyncStorage.getItem(stateKey(scope));
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return emptyState();
    return {
      // The last status the server sent, so the section shows offline too.
      lastStatus: parsed.lastStatus && typeof parsed.lastStatus === 'object' ? parsed.lastStatus : null,
      readings: Array.isArray(parsed.readings) ? parsed.readings : [],
      progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {},
      // The classic being read and the day it last took another's place, and
      // { day, topic, category } for the article and the day that changed.
      classicId: typeof parsed.classicId === 'string' ? parsed.classicId : null,
      classicChangedOn: typeof parsed.classicChangedOn === 'string' ? parsed.classicChangedOn : null,
      topicPick: parsed.topicPick?.day && parsed.topicPick.topic ? parsed.topicPick : null,
      topicChangedOn: typeof parsed.topicChangedOn === 'string' ? parsed.topicChangedOn : null,
    };
  } catch {
    return emptyState();
  }
};

const saveAdaptedState = (scope, state) => AsyncStorage.setItem(stateKey(scope), JSON.stringify(state));

// What the reader picked: `{ classicId, classicChangedOn }` or `{ topicPick, topicChangedOn }`.
export const savePick = async (scope, pick) => {
  await saveAdaptedState(scope, { ...await loadAdaptedState(scope), ...pick });
  emit();
};

// The episode of a classic the reader is on (1-based).
export const nextEpisodeFor = (state, bookId) => {
  const value = Number(state?.progress?.[bookId]);
  return Number.isInteger(value) && value > 0 ? value : 1;
};

// Where the reader is in a classic: the episode open to them, and its reading
// once it is written. The next one opens when this one has been read to the end,
// and not on the same day: { episode, reading, finished }.
export const standingIn = (state, bookId, { day, isFinished }) => {
  const latest = (state?.readings || [])
    .filter((item) => item.kind === 'classic' && item.bookId === bookId && Number.isInteger(item.episode))
    .reduce((best, item) => (best && best.episode >= item.episode ? best : item), null);
  const finished = Boolean(latest) && isFinished(latest.uri);
  if (latest && (!finished || latest.day === day)) return { episode: latest.episode, reading: latest, finished };
  return {
    episode: Math.max(nextEpisodeFor(state, bookId), latest ? latest.episode + 1 : 1),
    reading: null,
    finished: false,
  };
};

// The source line at the end of a reading: Wikipedia's licence needs it, and a
// classic says which chapter it retells. Written in the reading's language.
// An article's picture (Wikimedia Commons) is credited the same way.
const pictureCreditFor = (reading) => {
  const picture = reading?.cover?.picture;
  if (!picture?.license) return '';
  const chinese = !['ko', 'en'].includes(reading.language);
  const names = [picture.artist, picture.license].filter(Boolean).join(chinese ? '，' : ', ');
  if (reading.language === 'en') return ` Picture: ${names}, Wikimedia Commons.`;
  return chinese ? `图片：${names}，维基共享资源。` : ` 사진: ${names}, 위키미디어 공용.`;
};

export const attributionFor = (reading) => `${textCreditFor(reading)}${pictureCreditFor(reading)}`;

const textCreditFor = (reading) => {
  const source = reading?.source || {};
  if (reading?.language === 'en') {
    const title = source.title || reading.heading || '';
    return reading.kind === 'article'
      ? `Adapted from the Wikipedia article “${title}”, under ${source.license || 'CC BY-SA 4.0'}.`
      : `Retold from ${title}${source.author ? ` by ${source.author}` : ''} (public domain).`;
  }
  if (reading?.language === 'ko') {
    const title = source.title || reading.heading || '';
    return reading.kind === 'article'
      ? `위키백과의 ‘${title}’ 문서를 바탕으로 새로 쓴 글입니다. ${source.license || 'CC BY-SA 4.0'} 라이선스를 따릅니다.`
      : `${[source.author, title && `‘${title}’`].filter(Boolean).join(' ')} 작품을 바탕으로 새로 쓴 글입니다(퍼블릭 도메인).`;
  }
  if (reading?.kind === 'article') {
    return `改编自维基百科条目《${source.title || reading.heading || ''}》，依 ${source.license || 'CC BY-SA 4.0'} 授权。`;
  }
  const author = source.author ? `${source.author}` : '';
  return `改编自${author}${source.title ? `《${source.title}》` : ''}（公有领域）。`;
};

// Model text keeps one paragraph per line; the text reader wants blank lines.
export const normalizeReadingText = (text) => String(text || '')
  .replace(/\r\n?/g, '\n')
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean)
  .join('\n\n');

const readingMeta = (reading) => ({
  id: reading.id,
  uri: adaptedReadingUri(reading.id),
  kind: reading.kind,
  language: reading.language || 'zh',
  day: reading.day,
  // `day` is the server's, which changes at midnight UTC; its cover shows this.
  savedOn: new Date().toLocaleDateString('en-CA'),
  title: reading.title,
  heading: reading.heading,
  minutes: reading.minutes,
  bookId: reading.book_id ?? null,
  episode: reading.episode ?? null,
  topic: reading.topic ?? null,
  // It replaced another one that day, which the server allows once.
  changed: Boolean(reading.changed),
  newWords: Array.isArray(reading.new_words) ? reading.new_words : [],
  returningUsed: Array.isArray(reading.returning_used) ? reading.returning_used : [],
  source: reading.source || {},
  cover: reading.cover || {},
  attribution: attributionFor(reading),
});

// Wikimedia turns away requests that don't say what they come from.
export const PICTURE_HEADERS = { 'User-Agent': 'Noeul/1.0 (https://noeul.app)' };

// Keeps an article's picture beside its text, so its cover shows offline.
// Without it the cover asks Wikimedia for the picture each time.
const keepPicture = async (meta) => {
  const url = meta.cover.picture?.url;
  if (!url) return meta;
  const extension = /\.(png|webp)$/i.exec(url)?.[1]?.toLowerCase() ?? 'jpg';
  const file = `${meta.id}.${extension}`;
  try {
    const result = await FileSystem.downloadAsync(url, picturePath(file), { headers: PICTURE_HEADERS });
    if (result?.status !== 200) throw new Error(`picture ${result?.status}`);
    return { ...meta, cover: { ...meta.cover, picture: { ...meta.cover.picture, file } } };
  } catch {
    await FileSystem.deleteAsync(picturePath(file), { idempotent: true }).catch(() => {});
    return meta;
  }
};

// What a daily read's cover shows (components/Home/DailyReadCover.js).
// `title` is in the language being learned; the rest is in the reader's own.
export const readCoverOf = (meta) => {
  const cover = meta.cover || {};
  return {
    kind: meta.kind,
    language: meta.language,
    day: meta.savedOn || meta.day,
    episode: meta.episode ?? null,
    title: meta.title,
    localTitle: cover.local_title || '',
    subtitle: cover.subtitle || '',
    // Before covers, a classic's heading was "西游记 · 3".
    bookTitle: cover.book_title || (meta.kind === 'classic' ? String(meta.heading || '').split(' · ')[0] : ''),
    bookLocalTitle: cover.book_local_title || '',
    art: cover.art || null,
    picture: cover.picture || null,
  };
};

// An episode's print; past the last of them, they begin again (the server's
// adapted_cover.episode_art does the same).
export const episodeArtOf = (book, episode) => book?.covers?.[episode - 1]?.art
  || book?.art?.[(episode - 1) % (book.art.length || 1)]
  || null;

// The next episode's cover, known before it is written.
export const episodeCoverOf = (book, episode, language) => {
  const cover = book?.covers?.[episode - 1] || {};
  return {
    kind: 'classic',
    language,
    day: null,
    episode,
    title: cover.title || book?.title || '',
    localTitle: cover.local_title || '',
    subtitle: cover.subtitle || '',
    bookTitle: book?.title || '',
    bookLocalTitle: book?.local_title || '',
    art: episodeArtOf(book, episode),
    picture: null,
  };
};

// Where an article's picture is: on this device, then on Wikimedia.
export const pictureUrisOf = (cover) => [
  cover?.picture?.file ? picturePath(cover.picture.file) : null,
  cover?.picture?.url || null,
].filter(Boolean);

const ensureDirectory = async () => {
  const info = await FileSystem.getInfoAsync(readingsDirectory());
  if (!info?.exists) {
    await FileSystem.makeDirectoryAsync(readingsDirectory(), { intermediates: true });
  }
};

const isKeptReading = async (id) => {
  try {
    return Boolean(JSON.parse(await FileSystem.readAsStringAsync(metaPath(id))).finished);
  } catch {
    return false;
  }
};

// The reader read it to the end: its files are kept for good, where others are
// cleared away once there are KEEP_READINGS newer ones.
export const keepFinishedReading = async (uri) => {
  if (!isAdaptedReadingUri(uri)) return;
  try {
    const path = metaPath(idFromUri(uri));
    const meta = JSON.parse(await FileSystem.readAsStringAsync(path));
    if (!meta.finished) await FileSystem.writeAsStringAsync(path, JSON.stringify({ ...meta, finished: true }));
  } catch {
    // Already cleared away.
  }
};

// Keeps a reading from the server: its files, and the reader's state (the
// classic moves on to the next episode). Saving the same reading twice is a no-op.
export const saveAdaptedReading = async (scope, reading) => {
  await ensureDirectory();
  const meta = await keepPicture(readingMeta(reading));
  await FileSystem.writeAsStringAsync(textPath(meta.id), normalizeReadingText(reading.text));
  await FileSystem.writeAsStringAsync(metaPath(meta.id), JSON.stringify(meta));

  const state = await loadAdaptedState(scope);
  const readings = [meta, ...state.readings.filter((item) => item.id !== meta.id)];
  const dropped = readings.slice(KEEP_READINGS);
  const progress = { ...state.progress };
  if (meta.kind === 'classic' && meta.bookId && Number.isInteger(meta.episode)) {
    progress[meta.bookId] = Math.max(nextEpisodeFor(state, meta.bookId), meta.episode + 1);
    // The classic left for this one waits at the same episode, unless it was read.
    const left = meta.changed && state.readings.find((item) => (
      item.kind === 'classic' && item.day === meta.day && item.bookId !== meta.bookId
    ));
    if (left && !await isKeptReading(left.id)) progress[left.bookId] = left.episode;
  }
  await saveAdaptedState(scope, { ...state, readings: readings.slice(0, KEEP_READINGS), progress });
  await Promise.all(dropped.map(async (item) => {
    // Read to the end: it stays, for the finished reads in Profile.
    if (await isKeptReading(item.id)) return;
    await Promise.all([
      textPath(item.id),
      metaPath(item.id),
      item.cover?.picture?.file ? picturePath(item.cover.picture.file) : null,
    ].filter(Boolean).map((path) => FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {})));
  }));
  emit();
  return meta;
};

export const todaysReading = (state, kind, day) => (
  state?.readings?.find((item) => item.kind === kind && item.day === day) ?? null
);

// The book entry the reader opens. publicDomain keeps it out of the reader's own
// cloud files and gives it library-style progress; adaptedReading keeps it off
// the shelf (Home lists it in its own section).
export const adaptedBookEntry = (meta, existing = null) => ({
  ...(existing || {}),
  id: `adapted-${meta.id}`,
  uri: meta.uri,
  title: meta.title,
  author: meta.heading || '',
  language: meta.language,
  format: 'txt',
  publicDomain: true,
  adaptedReading: true,
  adaptedKind: meta.kind,
  dailyRead: readCoverOf(meta),
  downloaded: true,
  preprocessed: existing?.preprocessed ?? false,
  preprocessing: false,
  progress: existing?.progress ?? 0,
  location: existing?.location ?? null,
  nativePosition: existing?.nativePosition ?? null,
  createdAt: existing?.createdAt ?? new Date().toISOString(),
});

export const readAdaptedTextPackage = async (uri, options = {}) => {
  const id = idFromUri(uri);
  const meta = JSON.parse(await FileSystem.readAsStringAsync(metaPath(id)));
  const text = await FileSystem.readAsStringAsync(textPath(id));
  const book = {
    id: `adapted-${id}`,
    title: meta.title,
    author: meta.heading || '',
    language: meta.language || 'zh',
    source: meta.source?.url ?? null,
    attribution: meta.attribution,
  };
  return buildTextPackage(book, `${text}\n\n${meta.attribution}`, uri, options);
};

// ─── Making a reading ────────────────────────────────────────────────────────

const listeners = new Set();
// Per language and kind: the day has one of each in every language.
const making = new Map(); // key -> promise
const errors = new Map(); // key -> last error
const makeKey = (language, kind) => `${language}:${kind}`;

function emit() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // A listener's own problem.
    }
  });
}

export const subscribeAdaptedReadings = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const isMakingReading = (language, kind) => making.has(makeKey(language, kind));
export const lastMakeError = (language, kind) => errors.get(makeKey(language, kind)) ?? null;
export const clearMakeError = (language, kind) => {
  errors.delete(makeKey(language, kind));
  emit();
};

// Asks the server for today's reading of `kind` and keeps it. One request per
// language and kind at a time; a second call while one runs gets the same promise.
export const makeAdaptedReading = (scope, kind, params) => {
  const key = makeKey(scope.language, kind);
  if (making.has(key)) return making.get(key);
  errors.delete(key);
  const request = kind === 'classic' ? generateClassicEpisode(params) : generateAdaptedArticle(params);
  const promise = request
    .then((reading) => {
      if (!reading) throw new Error('empty reading');
      return saveAdaptedReading(scope, reading);
    })
    .catch((error) => {
      errors.set(key, error);
      throw error;
    })
    .finally(() => {
      making.delete(key);
      emit();
    });
  making.set(key, promise);
  emit();
  return promise;
};

// Today's state from the server: whether the feature is on for this account,
// the classics, and any reading of today made while the app was closed (kept
// here too, so it opens offline later).
export const syncAdaptedStatus = async (scope) => {
  const status = await fetchAdaptedStatus({ language: scope.language });
  const state = await loadAdaptedState(scope);
  const lastStatus = status?.enabled
    ? { enabled: true, classics: status.classics || [] }
    : { enabled: false };
  await saveAdaptedState(scope, { ...state, lastStatus });
  if (!status?.enabled) return { enabled: false };
  const saved = [];
  for (const kind of ['classic', 'article']) {
    const reading = status.today?.[kind];
    if (reading?.id && reading.text) {
      const current = await loadAdaptedState(scope);
      if (!current.readings.some((item) => item.id === reading.id)) {
        saved.push(await saveAdaptedReading(scope, reading));
      }
    }
  }
  return { ...status, saved };
};
