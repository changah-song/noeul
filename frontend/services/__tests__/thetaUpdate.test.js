/**
 * Tests for `updateThetaFromOutcome` — the persistence half of a level change
 * through the level engine (services/levelEngine.js).
 *
 * Same in-memory-SQLite setup as the other Database tests (jest.config.js
 * moduleNameMapper swaps expo-sqlite for a real in-memory engine), so the REAL
 * `profile_ability` / `dictionary_cache` schema and the REAL upsert SQL run.
 * `hanjaDatabase` is mocked because Database.js loads a binary asset Jest can't
 * bundle.
 *
 * What we lock down here (the math itself is covered in levelEngine.test):
 *  - a review leaves the stored theta alone but increments event_count;
 *  - a word we know nothing about is skipped (no write, no re-sync churn);
 *  - an unseeded profile gets a behavior-only row created;
 *  - every write clears synced_at so the row re-pushes to the cloud;
 *  - a lookup lowers the level, and every change leaves an ability_log row.
 */

jest.mock('../hanjaDatabase', () => ({
  initializeHanjaDatabase: jest.fn().mockResolvedValue(undefined),
}));

import * as SQLite from 'expo-sqlite';
import {
  createAbilityLogTable,
  createDictionaryCacheTable,
  createInteractionEventsTable,
  createProfileAbilityTable,
  ensureProfileAbilitySeed,
  getAbilityLog,
  getProfileAbility,
  getReaderLevel,
  logInteractionEvent,
  refitReaderLevel,
  updateThetaFromOutcome,
} from '../Database';
import { seedThetaFromRank } from '../abilityModel';
import { LEVEL_ENGINE_VERSION } from '../levelEngine';
import { isLevelSample } from '../levelSample';

const { __resetMockDatabases } = SQLite;

const OWNER = 'user-theta';
const PROFILE = 'ko_default';

const cacheStem = ({ stem, language = 'ko', levelRank, interfaceLanguage = 'en' }) =>
  new Promise((resolve, reject) => {
    const db = SQLite.openDatabase('fluentfable.db');
    db.transaction((tx) => {
      tx.executeSql(
        `INSERT OR IGNORE INTO dictionary_cache
           (stem, language, interface_language, level_rank)
         VALUES (?, ?, ?, ?)`,
        [stem, language, interfaceLanguage, levelRank],
        () => resolve(),
        (_, error) => {
          reject(error);
          return true;
        }
      );
    });
  });

beforeEach(async () => {
  __resetMockDatabases();
  await createProfileAbilityTable();
  await createDictionaryCacheTable();
  await createAbilityLogTable();
  await createInteractionEventsTable();
});

describe('updateThetaFromOutcome', () => {
  it('leaves the level where it is on a correct review, but counts the event', async () => {
    // Seed a mid-level ko profile and grade an easy word correctly. Reviews
    // are the reader's own saved words, so they don't move the level.
    await ensureProfileAbilitySeed({ ownerId: OWNER, profileId: PROFILE, language: 'ko', rank: 2 });
    await cacheStem({ stem: '학교', language: 'ko', levelRank: 1 });
    const before = await getProfileAbility({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });

    const next = await updateThetaFromOutcome({
      ownerId: OWNER,
      profileId: PROFILE,
      language: 'ko',
      stem: '학교',
      outcome: 1,
    });

    const after = await getProfileAbility({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });
    expect(next).toBeCloseTo(before.theta, 10);
    expect(after.theta).toBeCloseTo(next, 10);
    expect(after.event_count).toBe(1);
    // A write clears synced_at so the mutable row re-pushes to the cloud.
    expect(after.synced_at).toBeNull();
  });

  it('leaves the level where it is on a lapse', async () => {
    await ensureProfileAbilitySeed({ ownerId: OWNER, profileId: PROFILE, language: 'ko', rank: 3 });
    await cacheStem({ stem: '학교', language: 'ko', levelRank: 1 });
    const before = await getProfileAbility({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });

    await updateThetaFromOutcome({
      ownerId: OWNER,
      profileId: PROFILE,
      language: 'ko',
      stem: '학교',
      outcome: 0,
    });

    const after = await getProfileAbility({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });
    expect(after.theta).toBeCloseTo(before.theta, 10);
    expect(after.event_count).toBe(1);
  });

  it('takes an explicit difficulty and moves on a word check but not a review', async () => {
    await ensureProfileAbilitySeed({ ownerId: 'check', profileId: PROFILE, language: 'ko', rank: 3 });
    await ensureProfileAbilitySeed({ ownerId: 'review', profileId: PROFILE, language: 'ko', rank: 3 });
    const start = seedThetaFromRank('ko', 3);

    const checked = await updateThetaFromOutcome({
      ownerId: 'check', profileId: PROFILE, language: 'ko', stem: '결막염', difficulty: 2, outcome: 1, signal: 'check',
    });
    const reviewed = await updateThetaFromOutcome({
      ownerId: 'review', profileId: PROFILE, language: 'ko', stem: '결막염', difficulty: 2, outcome: 1, signal: 'review',
    });

    expect(checked).toBeGreaterThan(start);
    expect(reviewed).toBeCloseTo(start, 10);
  });

  it('skips a word with no graded KB rank (no write, no event_count bump)', async () => {
    await ensureProfileAbilitySeed({ ownerId: OWNER, profileId: PROFILE, language: 'ko', rank: 2 });
    const before = await getProfileAbility({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });

    // "미등록" is never cached → OOV fallback → the update self-skips.
    const result = await updateThetaFromOutcome({
      ownerId: OWNER,
      profileId: PROFILE,
      language: 'ko',
      stem: '미등록',
      outcome: 1,
    });

    const after = await getProfileAbility({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });
    expect(result).toBeNull();
    expect(after.theta).toBe(before.theta);
    expect(after.event_count).toBe(0);
  });

  it('creates a behavior-only row for a profile that was never seeded', async () => {
    await cacheStem({ stem: '학교', language: 'ko', levelRank: 1 });

    const next = await updateThetaFromOutcome({
      ownerId: OWNER,
      profileId: PROFILE,
      language: 'ko',
      stem: '학교',
      outcome: 1,
    });

    const row = await getProfileAbility({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });
    expect(row).not.toBeNull();
    expect(row.self_report_rank).toBeNull(); // no self-report anchor
    expect(row.event_count).toBe(1);
    expect(row.theta).toBeCloseTo(next, 10);
  });

  it('accumulates event_count across repeated updates', async () => {
    await ensureProfileAbilitySeed({ ownerId: OWNER, profileId: PROFILE, language: 'ko', rank: 2 });
    await cacheStem({ stem: '학교', language: 'ko', levelRank: 1 });

    await updateThetaFromOutcome({ ownerId: OWNER, profileId: PROFILE, language: 'ko', stem: '학교', outcome: 1 });
    await updateThetaFromOutcome({ ownerId: OWNER, profileId: PROFILE, language: 'ko', stem: '학교', outcome: 1 });
    await updateThetaFromOutcome({ ownerId: OWNER, profileId: PROFILE, language: 'ko', stem: '학교', outcome: 0 });

    const row = await getProfileAbility({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });
    expect(row.event_count).toBe(3);
  });

  it('lowers the level on a lookup and logs why', async () => {
    await cacheStem({ stem: '소문', levelRank: 3 });
    await ensureProfileAbilitySeed({ ownerId: OWNER, profileId: PROFILE, language: 'ko', rank: 3 });
    const start = seedThetaFromRank('ko', 3);

    const next = await updateThetaFromOutcome({
      ownerId: OWNER, profileId: PROFILE, language: 'ko', stem: '소문', word: '소문을', signal: 'lookup',
      sourceBookUri: 'book://gamja',
    });

    expect(next).toBeLessThan(start);
    const [log] = await getAbilityLog({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });
    expect(log).toMatchObject({
      signal: 'lookup',
      word: '소문을',
      stem: '소문',
      outcome: 1,
      source_book_uri: 'book://gamja',
    });
    expect(log.theta_before).toBeCloseTo(start, 10);
    expect(log.theta_after).toBeCloseTo(next, 10);
    expect(log.var_after).toBeLessThan(log.var_before);
    expect(JSON.parse(log.details)).toMatchObject({ levelRank: 3 });
  });

  it('counts a word looked up again the same day once', async () => {
    await cacheStem({ stem: '소문', levelRank: 3 });
    await ensureProfileAbilitySeed({ ownerId: OWNER, profileId: PROFILE, language: 'ko', rank: 3 });
    const lookUp = async () => {
      // As dictionaryLookup does: the event is logged, then the level updates.
      await logInteractionEvent({ ownerId: OWNER, profileId: PROFILE, language: 'ko', word: '소문', stem: '소문', eventType: 'lookup' });
      return updateThetaFromOutcome({ ownerId: OWNER, profileId: PROFILE, language: 'ko', stem: '소문', signal: 'lookup' });
    };
    expect(await lookUp()).not.toBeNull();
    expect(await lookUp()).toBeNull();
    expect(await getAbilityLog({ ownerId: OWNER, profileId: PROFILE, language: 'ko' })).toHaveLength(1);
  });

  it('leaves the level alone on a lookup of a word it thinks is known', async () => {
    // Reading past such a word is never logged (it isn't underlined), so its
    // lookup alone would be one-sided evidence.
    // ...unless the word is in the level sample, whose reading past is logged.
    const [known, sampled] = ['나무', '학교'];
    expect([isLevelSample(known), isLevelSample(sampled)]).toEqual([false, true]);
    await cacheStem({ stem: known, levelRank: 1 });
    await cacheStem({ stem: sampled, levelRank: 1 });
    await ensureProfileAbilitySeed({ ownerId: OWNER, profileId: PROFILE, language: 'ko', rank: 5 });
    expect(await updateThetaFromOutcome({ ownerId: OWNER, profileId: PROFILE, language: 'ko', stem: known, signal: 'lookup' })).toBeNull();
    expect(await updateThetaFromOutcome({ ownerId: OWNER, profileId: PROFILE, language: 'ko', stem: sampled, signal: 'lookup' })).not.toBeNull();
    const logs = await getAbilityLog({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });
    expect(logs.map((row) => row.stem)).toEqual([sampled]);
    expect(JSON.parse(logs[0].details)).toMatchObject({ engine: LEVEL_ENGINE_VERSION });
  });

  it('ignores a non-binary outcome', async () => {
    await ensureProfileAbilitySeed({ ownerId: OWNER, profileId: PROFILE, language: 'ko', rank: 2 });
    await cacheStem({ stem: '학교', language: 'ko', levelRank: 1 });

    const result = await updateThetaFromOutcome({
      ownerId: OWNER, profileId: PROFILE, language: 'ko', stem: '학교', outcome: null,
    });

    const row = await getProfileAbility({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });
    expect(result).toBeNull();
    expect(row.event_count).toBe(0);
  });
});

describe('refitReaderLevel', () => {
  it('sets the level and both tap rates from the whole log, and logs why', async () => {
    const words = ['소문', '공부', '학교', '나무', '바다', '사과'];
    for (const [i, stem] of words.entries()) await cacheStem({ stem, levelRank: 1 + (i % 6) });
    await ensureProfileAbilitySeed({ ownerId: OWNER, profileId: PROFILE, language: 'ko', rank: 1 });
    const day = (d, s) => new Date(Date.UTC(2026, 9, 20 + d, 10, 0, s)).toISOString();
    // Reads every day, passing the easy words and tapping the hardest.
    for (let d = 0; d < 6; d += 1) {
      for (const [i, stem] of words.entries()) {
        const tapped = i >= 5;
        await logInteractionEvent({
          ownerId: OWNER, profileId: PROFILE, language: 'ko', word: stem, stem,
          eventType: tapped ? 'lookup' : 'exposure', outcome: tapped ? null : 1,
          grade: tapped ? 1 : null, sourceBookUri: 'book://a', createdAt: day(d, i),
        });
      }
    }
    const state = await refitReaderLevel({ ownerId: OWNER, profileId: PROFILE, language: 'ko', now: Date.UTC(2026, 9, 27) });
    expect(state.theta).toBeGreaterThan(seedThetaFromRank('ko', 1));
    expect(state.knownTapRate).toBeGreaterThan(0);

    const level = await getReaderLevel({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });
    expect(level.theta).toBeCloseTo(state.theta, 6);
    expect(level.knownTapRate).toBeCloseTo(state.knownTapRate, 3);
    const [log] = await getAbilityLog({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });
    expect(log.signal).toBe('refit');
    expect(JSON.parse(log.details)).toMatchObject({ engine: LEVEL_ENGINE_VERSION, events: 36 });
  });

  it('reads the saved words and logs the learned save rates', async () => {
    const words = ['소문', '공부', '학교', '나무', '바다', '사과'];
    for (const [i, stem] of words.entries()) await cacheStem({ stem, levelRank: 1 + (i % 6) });
    await ensureProfileAbilitySeed({ ownerId: OWNER, profileId: PROFILE, language: 'ko', rank: 1 });
    const day = (d, s) => new Date(Date.UTC(2026, 9, 20 + d, 10, 0, s)).toISOString();
    // Taps every word, but saves only the two hardest the first day.
    for (let d = 0; d < 6; d += 1) {
      for (const [i, stem] of words.entries()) {
        await logInteractionEvent({
          ownerId: OWNER, profileId: PROFILE, language: 'ko', word: stem, stem,
          eventType: 'lookup', outcome: null, grade: 1, sourceBookUri: 'book://a', createdAt: day(d, i),
        });
      }
    }
    await new Promise((resolve, reject) => {
      SQLite.openDatabase('fluentfable.db').transaction((tx) => {
        tx.executeSql('CREATE TABLE IF NOT EXISTS vocab (id INTEGER PRIMARY KEY, owner_id TEXT, word TEXT, language TEXT, created_at TEXT)');
        tx.executeSql('INSERT INTO vocab (owner_id, word, language, created_at) VALUES (?, ?, ?, ?)', [OWNER, '바다', 'ko', day(0, 30)]);
        tx.executeSql('INSERT INTO vocab (owner_id, word, language, created_at) VALUES (?, ?, ?, ?)', [OWNER, '사과', 'ko', day(0, 31)]);
      }, reject, resolve);
    });
    await refitReaderLevel({ ownerId: OWNER, profileId: PROFILE, language: 'ko', now: Date.UTC(2026, 9, 27) });
    const [log] = await getAbilityLog({ ownerId: OWNER, profileId: PROFILE, language: 'ko' });
    const details = JSON.parse(log.details);
    expect(details.saveRate).toBeGreaterThan(0);
    expect(details.knownSaveRate).toBeLessThan(details.saveRate);
  });

  it('does nothing for a reader with no log', async () => {
    expect(await refitReaderLevel({ ownerId: OWNER, profileId: PROFILE, language: 'ko' })).toBeNull();
  });

  it('moves a reader still at a level picked before engine 2.4 to its place today', async () => {
    const { getVocabTiers, thetaForTier } = require('../vocabSizeLevels');
    const zh = getVocabTiers('zh');
    // An old HSK 4 pick: theta 0, logged without an engine tag.
    const db = SQLite.openDatabase('fluentfable.db');
    await new Promise((resolve) => db.transaction((tx) => {
      tx.executeSql(
        `INSERT INTO ability_log (client_log_id, owner_id, profile_id, language, signal, theta_before, theta_after, created_at)
         VALUES ('old-seed', ?, 'zh_default', 'zh', 'seed', 0, 0, '2026-10-01T00:00:00Z')`,
        [OWNER],
        () => resolve()
      );
    }));
    const state = await refitReaderLevel({ ownerId: OWNER, profileId: 'zh_default', language: 'zh' });
    expect(state.theta).toBeCloseTo(thetaForTier('zh', zh[3].threshold), 6);
    const [log] = await getAbilityLog({ ownerId: OWNER, profileId: 'zh_default', language: 'zh' });
    expect(log.signal).toBe('seed');
    expect(JSON.parse(log.details)).toMatchObject({ migratedFrom: 0, engine: LEVEL_ENGINE_VERSION });
    // Once moved, it stays put.
    expect(await refitReaderLevel({ ownerId: OWNER, profileId: 'zh_default', language: 'zh' })).toBeNull();
  });
});
