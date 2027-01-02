import { api } from './client';

// Daily adapted readings (backend adapted_reading.py): one classic episode and
// one Wikipedia article a day, rewritten for this reader's level. Making one
// takes 10-60 seconds, so the generate calls wait up to three minutes. A repeat
// of the same request the same day returns the same reading; another classic or
// topic replaces it once (`changed`), and after that is a 429 (adapted_daily_limit).

const GENERATE_TIMEOUT_MS = 180000;

// { enabled, day, minutes: [3, 5, 10], classics: [{ id, title, author, blurb,
// episodes }], today: { classic: reading|null, article: reading|null },
// making: { classic, article } }, or { enabled: false }.
export const fetchAdaptedStatus = async ({ language = 'zh' } = {}) => {
  const response = await api.get('/adapted/status/', { params: { language }, timeout: 15000 });
  return response?.data && typeof response.data === 'object' ? response.data : { enabled: false };
};

const readingFrom = (response) => {
  const reading = response?.data?.reading;
  return reading && typeof reading === 'object' && reading.text ? reading : null;
};

// `level` and `knownWords` are a Korean or English reader's level, in place of a label.
const readerFields = ({ language, minutes, levelLabel, level, knownWords, savedWords, returningWords }) => ({
  language,
  minutes,
  level_label: levelLabel || '',
  ...(Number.isFinite(level) ? { level } : null),
  ...(Number.isFinite(knownWords) && knownWords > 0 ? { known_words: knownWords } : null),
  saved_words: savedWords || [],
  returning_words: returningWords || [],
});

export const generateClassicEpisode = async ({ bookId, episode, ...reader }) => readingFrom(
  await api.post(
    '/adapted/classic/',
    { book_id: bookId, episode, ...readerFields(reader) },
    { timeout: GENERATE_TIMEOUT_MS, headers: { 'Content-Type': 'application/json' } }
  )
);

export const generateAdaptedArticle = async ({ topic, ...reader }) => readingFrom(
  await api.post(
    '/adapted/article/',
    { topic, ...readerFields(reader) },
    { timeout: GENERATE_TIMEOUT_MS, headers: { 'Content-Type': 'application/json' } }
  )
);
