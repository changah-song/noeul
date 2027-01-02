// The words handed to the notification, and its answers becoming reviews in
// the real (in-memory) database.

const mockNative = {
  answers: [],
  isEnabled: jest.fn(() => true),
  isAllowed: jest.fn(() => true),
  setEnabled: jest.fn(async () => {}),
  refresh: jest.fn(async () => {}),
  setWords: jest.fn(async () => 3),
  getAnswers: jest.fn(async () => [...mockNative.answers]),
  clearAnswers: jest.fn(async (through) => {
    mockNative.answers = mockNative.answers.filter((answer) => answer.at > through);
  }),
};
jest.mock('../../modules/saved-words-notification/src', () => ({
  __esModule: true,
  // Read late: imports run before mockNative is set.
  get default() { return mockNative; },
}));
jest.mock('../hanjaDatabase', () => ({ initializeHanjaDatabase: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../userDataSyncQueue', () => ({ requestUserDataSync: jest.fn() }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import { Linking } from 'react-native';
import {
  createDictionaryCacheTable,
  createInteractionEventsTable,
  createProfileAbilityTable,
  createTable,
  createVocabContextTable,
  createWordScoresTable,
  getVocabRowById,
  insertData,
  migrateVocabContextTable,
  migrateVocabTable,
  recordVocabContext,
  removeData,
  viewData,
} from '../Database';
import { requestUserDataSync } from '../userDataSyncQueue';
import {
  bookForSavedWord,
  buildNotificationWords,
  listenForSavedWordTaps,
  parseSavedWordUrl,
  QUEUE_LENGTH,
  recordNotificationAnswers,
  subscribeNotificationAnswers,
  syncSavedWordsNotification,
} from '../savedWordsNotification';

const OWNER = 'guest';
const PROFILE = 'ko_default';
const scope = { ownerId: OWNER, profileId: PROFILE, language: 'ko' };
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const save = async (word, def = 'meaning') => {
  await insertData(word, null, def, scope);
  return (await viewData(scope)).find((row) => row.word === word);
};

beforeEach(async () => {
  SQLite.__resetMockDatabases();
  await AsyncStorage.clear();
  await createTable();
  await migrateVocabTable();
  await createVocabContextTable();
  await migrateVocabContextTable();
  await createInteractionEventsTable();
  await createProfileAbilityTable();
  await createWordScoresTable();
  await createDictionaryCacheTable();
  mockNative.answers = [];
  jest.clearAllMocks();
});

describe('buildNotificationWords', () => {
  const now = Date.parse('2027-01-10T12:00:00Z');
  const at = (ms) => new Date(now + ms).toISOString();
  const row = (id, extra) => ({ id, word: `w${id}`, def: 'apple', level: 'mid', created_at: at(-DAY), ...extra });

  it('puts returning words first, then the newest saves, then the coming days', () => {
    const words = buildNotificationWords([
      row(1, { next_review_at: null, created_at: at(-2 * DAY) }),
      row(2, { next_review_at: at(DAY) }),
      row(3, { next_review_at: at(-HOUR) }),
      row(4, { next_review_at: null }),
      row(5, { next_review_at: at(-DAY) }),
    ], now);
    expect(words.map((word) => word.id)).toEqual([5, 3, 4, 1, 2]);
    expect(words[0]).toEqual({ id: 5, word: 'w5', reading: '', meaning: 'apple', due: now - DAY });
  });

  it('gives Chinese words their pinyin', () => {
    const readings = buildNotificationWords([
      row(1, { word: '竹子', language: 'zh', romanization: 'zhú zi' }),
      row(2, { word: '革命', language: 'zh', hanja: 'gé mìng' }),
      row(3, { word: '대나무', language: 'ko' }),
      row(4, { word: 'bamboo', language: 'en', romanization: 'bæmˈbuː' }),
    ], now).map(({ id, reading }) => [id, reading]);
    expect(Object.fromEntries(readings)).toEqual({ 1: 'zhú zi', 2: 'gé mìng', 3: '', 4: '' });
  });

  it('leaves out learned words, words with no meaning, and far-off reviews', () => {
    expect(buildNotificationWords([
      row(1, { level: 'learned' }), row(2, { def: '' }), row(3, { next_review_at: at(30 * DAY) }),
    ], now)).toEqual([]);
  });

  it('caps the list', () => {
    expect(buildNotificationWords(Array.from({ length: 200 }, (_, i) => row(i + 1)), now)).toHaveLength(QUEUE_LENGTH);
  });
});

describe('recordNotificationAnswers', () => {
  it('records each answer as a review at the time it was given', async () => {
    const known = await save('사과', 'apple');
    const unknown = await save('노릇', 'role');
    const at = Date.now() - 5 * HOUR;
    mockNative.answers = [{ id: known.id, known: true, at }, { id: unknown.id, known: false, at: at + 1000 }];
    const listener = jest.fn();
    const stop = subscribeNotificationAnswers(listener);

    expect(await recordNotificationAnswers()).toBe(2);
    stop();

    const knownRow = await getVocabRowById(known.id);
    expect(knownRow).toMatchObject({ level: 'good', correct_count: 1, last_reviewed_at: new Date(at).toISOString() });
    expect(Date.parse(knownRow.next_review_at)).toBeGreaterThan(at + DAY);
    // Synced by when the row changed, not by when the button was pressed.
    expect(Date.parse(knownRow.updated_at)).toBeGreaterThan(at + 4 * HOUR);
    const unknownRow = await getVocabRowById(unknown.id);
    expect(unknownRow).toMatchObject({ level: 'bad', wrong_count: 1 });
    expect(Math.round((Date.parse(unknownRow.next_review_at) - at) / HOUR)).toBe(24);
    expect(mockNative.answers).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(requestUserDataSync).toHaveBeenCalledWith('learn-vocab-fields');
  });

  it('counts an answer once, even if it is handed over again', async () => {
    const { id } = await save('사과', 'apple');
    const answer = { id, known: true, at: Date.now() - HOUR };
    mockNative.answers = [answer];
    await recordNotificationAnswers();
    mockNative.answers = [answer];
    expect(await recordNotificationAnswers()).toBe(0);
    expect((await getVocabRowById(id)).correct_count).toBe(1);
  });

  it('drops an answer for a word deleted since', async () => {
    const { id } = await save('사과', 'apple');
    await removeData('사과', null, 'apple', 'ko', scope);
    mockNative.answers = [{ id, known: true, at: Date.now() }];
    expect(await recordNotificationAnswers()).toBe(0);
    expect(mockNative.answers).toEqual([]);
  });
});

it('records answers before handing over the new list', async () => {
  const { id } = await save('사과', 'apple');
  await save('노릇', 'role');
  mockNative.answers = [{ id, known: false, at: Date.now() - 1000 }];
  const result = await syncSavedWordsNotification({ ...scope, t: (key) => key });
  expect(result).toEqual({ recorded: 1, today: 3 });
  const [key, words, labels] = mockNative.setWords.mock.calls[0];
  expect(key).toBe(`${OWNER}|${PROFILE}|ko`);
  // The answered word is now tomorrow's, behind the one still waiting.
  expect(words.map((word) => word.word)).toEqual(['노릇', '사과']);
  expect(words[1].due).toBeGreaterThan(Date.now());
  expect(labels.know).toBe('learn.swipeKnow');
});

describe('opening the book', () => {
  it('reads only its own links', () => {
    expect(parseSavedWordUrl('noeul://saved-word/12?n=345')).toEqual({ id: 12, showing: '345' });
    expect(parseSavedWordUrl('noeul://invite/abc')).toBeNull();
    expect(parseSavedWordUrl(null)).toBeNull();
  });

  it('prefers the book the word was met in, else the current one', async () => {
    const { id } = await save('사과', 'apple');
    const books = [{ uri: 'a' }, { uri: 'b' }];
    expect(await bookForSavedWord(id, books, 'a')).toBe(books[0]);
    await recordVocabContext({
      ...scope, word: '사과', hanja: null, definition: 'apple', sentence: '사과를 먹었다.', sourceBookUri: 'b',
    });
    expect(await bookForSavedWord(id, books, 'a')).toBe(books[1]);
    expect(await bookForSavedWord(0, books, 'gone')).toBeNull();
  });

  it('opens once for each showing, however often Android repeats the link', async () => {
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue('noeul://saved-word/12?n=1');
    const onTap = jest.fn();
    const settle = () => new Promise((resolve) => { setTimeout(resolve, 20); });
    listenForSavedWordTaps(onTap)();
    await settle();
    expect(onTap).not.toHaveBeenCalled();
    const stop = listenForSavedWordTaps(onTap);
    await settle();
    stop();
    const stopAgain = listenForSavedWordTaps(onTap);
    await settle();
    stopAgain();
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap).toHaveBeenCalledWith(12);
    expect(mockNative.refresh).toHaveBeenCalledTimes(1);
  });
});
