/**
 * Startup must not get slower as saved words and example sentences pile up:
 * table setup leaves finished rows alone, and the duplicate clean-up runs
 * separately, in batches. Real in-memory SQLite (test/mocks/expoSqliteMock.js).
 */

jest.mock('../hanjaDatabase', () => ({
  initializeHanjaDatabase: jest.fn().mockResolvedValue(undefined),
}));

const mockStatements = [];
// Runs right after a matching statement, as if the app wrote in between.
let mockAfterStatement = null;
jest.mock('expo-sqlite', () => {
  const actual = jest.requireActual('../../test/mocks/expoSqliteMock.js');
  return {
    ...actual,
    openDatabaseSync: (name) => {
      const handle = actual.openDatabaseSync(name);
      const logged = (method) => async (sql, params) => {
        mockStatements.push(sql);
        const result = await handle[method](sql, params);
        await mockAfterStatement?.(sql, handle);
        return result;
      };
      return { getAllAsync: logged('getAllAsync'), runAsync: logged('runAsync') };
    },
  };
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import { dedupeVocabDefinitionKeyRows, initAllTables } from '../Database';

const raw = jest.requireActual('../../test/mocks/expoSqliteMock.js');
const db = () => raw.openDatabaseSync('fluentfable.db');
const all = (sql, params) => db().getAllAsync(sql, params);

const addWord = (word, fields = {}) => {
  const row = {
    owner_id: 'u', profile_id: 'p', language: 'ko', word, hanja: null, def: 'Meaning', def_key: 'meaning',
    created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', ...fields,
  };
  const columns = Object.keys(row);
  return db().runAsync(
    `INSERT INTO vocab (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    Object.values(row)
  );
};

const addSentence = (word, sentence, fields = {}) => {
  const row = {
    owner_id: 'u', profile_id: 'p', language: 'ko', vocab_id: 1, word, def: 'Meaning', def_key: 'meaning',
    source_book_uri: 'book', sentence, seen_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
    ...fields,
  };
  const columns = Object.keys(row);
  return db().runAsync(
    `INSERT INTO vocab_contexts (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    Object.values(row)
  );
};

const setupStatements = async () => {
  mockStatements.length = 0;
  await initAllTables();
  return mockStatements.length;
};

beforeEach(async () => {
  SQLite.__resetMockDatabases();
  await AsyncStorage.clear();
  mockAfterStatement = null;
  await initAllTables();
});

it('runs the same number of statements however many rows are saved', async () => {
  const empty = await setupStatements();
  for (let i = 0; i < 50; i += 1) await addWord(`단어${i}`);
  for (let i = 0; i < 500; i += 1) await addSentence('단어0', `문장 ${i}`);

  expect(await setupStatements()).toBe(empty);
});

it('leaves finished rows untouched', async () => {
  await addWord('사과');
  await addSentence('사과', '사과를 먹었다.');
  const before = [await all('SELECT * FROM vocab'), await all('SELECT * FROM vocab_contexts')];
  await initAllTables();
  expect([await all('SELECT * FROM vocab'), await all('SELECT * FROM vocab_contexts')]).toEqual(before);
});

it('still completes rows from before the keys and dates existed', async () => {
  await addWord('사과', { def: '  Red   Apple ', def_key: null, updated_at: null });
  await addWord('빈칸', { def: '\n', def_key: null });
  await addSentence('사과', '사과를 먹었다.', { def: 'Red Apple', def_key: null, seen_at: null, updated_at: null });
  await initAllTables();

  const [apple, blank] = await all('SELECT * FROM vocab ORDER BY id');
  expect(apple.def_key).toBe('red apple');
  expect(apple.updated_at).toBe('2026-01-01T00:00:00.000Z');
  expect(blank.def_key).toBeNull();
  const [sentence] = await all('SELECT * FROM vocab_contexts');
  expect(sentence.def_key).toBe('red apple');
  expect(sentence.seen_at).toBeTruthy();
  expect(sentence.updated_at).toBe(sentence.seen_at);
});

describe('dedupeVocabDefinitionKeyRows', () => {
  it('merges a pair that lies in different batches and moves its sentences', async () => {
    await addWord('사과', { correct_count: 2 });
    for (let i = 0; i < 450; i += 1) await addWord(`단어${i}`);
    const { lastInsertRowId } = await addWord('사과', { correct_count: 3, updated_at: '2026-02-01T00:00:00.000Z' });
    await addSentence('사과', '사과를 먹었다.', { vocab_id: 1 });

    expect(await dedupeVocabDefinitionKeyRows()).toBe(1);

    const live = await all("SELECT * FROM vocab WHERE word = '사과' AND deleted_at IS NULL");
    expect(live.map((row) => [row.id, row.correct_count])).toEqual([[lastInsertRowId, 5]]);
    expect((await all('SELECT vocab_id FROM vocab_contexts'))[0].vocab_id).toBe(lastInsertRowId);
    expect(await dedupeVocabDefinitionKeyRows()).toBe(0);
  });

  it('merges repeated sentences and keeps the same word of other owners, languages and meanings', async () => {
    await addWord('사과');
    await addWord('사과', { owner_id: 'other' });
    await addWord('사과', { language: 'zh' });
    await addWord('사과', { def: 'Apology', def_key: 'apology' });
    await addSentence('사과', '사과를 먹었다.');
    await addSentence('사과', '사과를  먹었다. ', { seen_at: '2026-03-01T00:00:00.000Z' });
    await addSentence('사과', '사과를 먹었다.', { source_book_uri: 'another' });

    expect(await dedupeVocabDefinitionKeyRows()).toBe(1);

    expect(await all('SELECT id FROM vocab WHERE deleted_at IS NULL')).toHaveLength(4);
    const live = await all('SELECT source_book_uri, seen_at FROM vocab_contexts WHERE deleted_at IS NULL ORDER BY id');
    expect(live).toHaveLength(2);
    expect(live.map((row) => row.seen_at)).toContain('2026-03-01T00:00:00.000Z');
  });

  it('does not bring back or merge into a word deleted after the scan', async () => {
    await addWord('사과', { correct_count: 2 });
    await addWord('사과', { correct_count: 3 });
    mockAfterStatement = async (sql, handle) => {
      if (!/SELECT id, owner_id[\s\S]*FROM vocab\s/.test(sql)) return;
      mockAfterStatement = null;
      await handle.runAsync("UPDATE vocab SET deleted_at = '2026-04-01' WHERE id = 2", []);
    };

    expect(await dedupeVocabDefinitionKeyRows()).toBe(0);
    expect(await all('SELECT id, correct_count, deleted_at FROM vocab ORDER BY id')).toEqual([
      { id: 1, correct_count: 2, deleted_at: null },
      { id: 2, correct_count: 3, deleted_at: '2026-04-01' },
    ]);
  });
});

describe('mergeDuplicateSavedWords', () => {
  const load = (dedupe) => {
    jest.resetModules();
    const requestUserDataSync = jest.fn();
    jest.doMock('../Database', () => ({ initAllTables: jest.fn().mockResolvedValue(undefined), dedupeVocabDefinitionKeyRows: dedupe }));
    jest.doMock('../userDataSyncQueue', () => ({ requestUserDataSync }));
    return { ...require('../databaseSetup'), requestUserDataSync };
  };

  it('runs once per launch and asks for a sync only when something was merged', async () => {
    const dedupe = jest.fn().mockResolvedValue(2);
    const setup = load(dedupe);
    await Promise.all([setup.mergeDuplicateSavedWords(), setup.mergeDuplicateSavedWords()]);
    expect(dedupe).toHaveBeenCalledTimes(1);
    expect(setup.requestUserDataSync).toHaveBeenCalledTimes(1);

    const nothing = load(jest.fn().mockResolvedValue(0));
    await nothing.mergeDuplicateSavedWords();
    expect(nothing.requestUserDataSync).not.toHaveBeenCalled();
  });

  it('a failure is logged, not thrown', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const setup = load(jest.fn().mockRejectedValue(new Error('locked')));
    await expect(setup.mergeDuplicateSavedWords()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.any(String), 'locked');
    warn.mockRestore();
  });
});
