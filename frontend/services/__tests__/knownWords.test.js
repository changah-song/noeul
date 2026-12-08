// "I know this word" (services/knownWords.js): marks are 'known' / 'unknown'
// events in the real (in-memory) interaction log, the newer one decides, and
// the readers drop a known word's level mark.

jest.mock('../hanjaDatabase', () => ({
  initializeHanjaDatabase: jest.fn().mockResolvedValue(undefined),
}));

import * as SQLite from 'expo-sqlite';
import {
  createAbilityLogTable,
  createDictionaryCacheTable,
  createInteractionEventsTable,
  createProfileAbilityTable,
  createTable,
  getKnownWordStems,
  getUnsyncedInteractionEvents,
  knownStemsFromRows,
  lookupKnowledgeEvidence,
  migrateVocabTable,
  getReaderLevel,
  saveAccountKnownEvents,
  updateThetaFromOutcome,
} from '../Database';
import {
  isWordKnown,
  knownWordsSnapshot,
  loadKnownWords,
  markWordKnown,
  onKnownWordsChanged,
  unmarkWordKnown,
  withoutKnownTerms,
} from '../knownWords';
import { signalsFromEvidenceRows } from '../levelEngine';

const { __resetMockDatabases } = SQLite;

let owner = 0;
const nextOwner = () => {
  owner += 1;
  return `owner-${owner}`;
};

beforeEach(async () => {
  __resetMockDatabases();
  await createTable();
  await migrateVocabTable();
  await createInteractionEventsTable();
  await createProfileAbilityTable();
  await createDictionaryCacheTable();
  await createAbilityLogTable();
});

describe('withoutKnownTerms', () => {
  const terms = [
    { text: '소문을', stem: '소문', weight: 0.5 },
    { text: '그리움', stem: '그리움', weight: 0.8 },
    { text: 'gave up', weight: 0.4 },
  ];

  it('keeps everything when nothing is known', () => {
    const result = withoutKnownTerms(terms, new Map());
    expect(result.terms).toBe(terms);
    expect(result.knownTerms).toEqual([]);
  });

  it('drops a known word by its stem, whatever form the page has', () => {
    const result = withoutKnownTerms(terms, new Map([['소문', '2026-12-01T00:00:00Z']]));
    expect(result.terms.map((term) => term.text)).toEqual(['그리움', 'gave up']);
    expect(result.knownTerms).toEqual([]);
  });

  it('falls back to the surface for a term without a stem', () => {
    const result = withoutKnownTerms(terms, new Map([['gave up', 'x']]));
    expect(result.terms.map((term) => term.text)).toEqual(['소문을', '그리움']);
  });

  it('keeps a word marked just now so the reader can fade it, and says when', () => {
    const result = withoutKnownTerms(terms, new Map([['소문', 'x']]), new Map([['소문', 1234]]));
    expect(result.terms).toBe(terms);
    expect(result.knownTerms).toEqual([{ text: '소문을', at: 1234 }]);
  });

  it('takes the pinyin and gloss off a word marked just now', () => {
    const zh = [{ text: '温酒', stem: '温酒', weight: 0.9, pinyin: 'wēn jiǔ', gloss: 'warm wine' }, { text: '热水', stem: '热水' }];
    const result = withoutKnownTerms(zh, new Map([['温酒', 'x']]), new Map([['温酒', 1]]));
    expect(result.terms).toEqual([{ text: '温酒', stem: '温酒', weight: 0.9 }, zh[1]]);
  });
});

describe('known stems from the log', () => {
  it('lets the newer of known and unknown decide', () => {
    expect(knownStemsFromRows([
      { stem: '소문', event_type: 'known', last_at: '2026-12-01T10:00:00Z' },
      { stem: '소문', event_type: 'unknown', last_at: '2026-12-01T09:00:00Z' },
      { stem: '그리움', event_type: 'known', last_at: '2026-12-01T08:00:00Z' },
      { stem: '그리움', event_type: 'unknown', last_at: '2026-12-01T11:00:00Z' },
    ])).toEqual([{ stem: '소문', at: '2026-12-01T10:00:00Z' }]);
  });

  it('gives the level engine the known stems alongside the saved ones', () => {
    const { known, events } = signalsFromEvidenceRows([
      { stem: '소문', event_type: 'known', last_at: '2026-12-01T10:00:00Z', n: 1 },
      { stem: '그리움', event_type: 'known', last_at: '2026-12-01T08:00:00Z', n: 1 },
      { stem: '그리움', event_type: 'unknown', last_at: '2026-12-01T11:00:00Z', n: 1 },
    ]);
    expect([...known.keys()]).toEqual(['소문']);
    // Not replayed as the word's own signals.
    expect(events).toEqual([]);
  });
});

describe('marking a word known', () => {
  it('logs it, tells listeners at once, and takes it back on unmark', async () => {
    const ownerId = nextOwner();
    const heard = [];
    const stop = onKnownWordsChanged((detail) => heard.push(detail));

    const marking = markWordKnown({ ownerId, language: 'ko', word: '소문', stem: '소문', sentence: '소문을 들었다.' });
    // The readers hear about it before the log write lands.
    expect(isWordKnown(ownerId, 'ko', '소문')).toBe(true);
    expect(knownWordsSnapshot(ownerId, 'ko').marked.has('소문')).toBe(true);
    await marking;

    expect(await getKnownWordStems({ ownerId, language: 'ko' })).toEqual([
      { stem: '소문', at: expect.any(String) },
    ]);
    const unsynced = await getUnsyncedInteractionEvents(ownerId);
    expect(unsynced.map((row) => row.event_type)).toEqual(['known']);
    expect(unsynced[0].sentence).toBe('소문을 들었다.');
    // The level model reads it with the rest of the evidence.
    const evidence = await lookupKnowledgeEvidence(ownerId, 'ko');
    expect(evidence.map((row) => row.event_type)).toContain('known');

    // Marking twice changes nothing.
    expect(await markWordKnown({ ownerId, language: 'ko', stem: '소문' })).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 5));
    await unmarkWordKnown({ ownerId, language: 'ko', stem: '소문' });
    expect(isWordKnown(ownerId, 'ko', '소문')).toBe(false);
    expect(await getKnownWordStems({ ownerId, language: 'ko' })).toEqual([]);
    expect(heard.filter((d) => d.stem === '소문').map((d) => d.known)).toEqual([true, false]);
    stop();
  });

  it('keeps languages apart', async () => {
    const ownerId = nextOwner();
    await markWordKnown({ ownerId, language: 'en', stem: 'run' });
    expect(isWordKnown(ownerId, 'en', 'run')).toBe(true);
    expect(isWordKnown(ownerId, 'ko', 'run')).toBe(false);
    expect(await getKnownWordStems({ ownerId, language: 'ko' })).toEqual([]);
  });
});

describe('marks from another install', () => {
  it('are saved as synced events and picked up on reload', async () => {
    const ownerId = nextOwner();
    await loadKnownWords({ ownerId, language: 'zh' });
    expect(knownWordsSnapshot(ownerId, 'zh').stems.size).toBe(0);

    const rows = [
      { client_event_id: 'evt_a', profile_id: null, language: 'zh', word: '学习', stem: '学习', event_type: 'known', created_at: '2026-12-01T10:00:00Z' },
      { client_event_id: 'evt_b', profile_id: null, language: 'zh', word: '朋友', stem: '朋友', event_type: 'known', created_at: '2026-12-01T10:00:00Z' },
      { client_event_id: 'evt_c', profile_id: null, language: 'zh', word: '朋友', stem: '朋友', event_type: 'unknown', created_at: '2026-12-02T10:00:00Z' },
      // Not a known/unknown event: ignored.
      { client_event_id: 'evt_d', language: 'zh', stem: '书', event_type: 'lookup' },
    ];
    expect(await saveAccountKnownEvents(ownerId, rows)).toBe(3);
    // Pulling the same rows again adds nothing.
    await saveAccountKnownEvents(ownerId, rows);
    expect(await getUnsyncedInteractionEvents(ownerId)).toEqual([]);

    const stems = await loadKnownWords({ ownerId, language: 'zh', force: true });
    expect([...stems.keys()]).toEqual(['学习']);
  });
});

describe('the level hears about it lightly', () => {
  it('moves the level half as far as a word-check answer', async () => {
    const full = nextOwner();
    const half = nextOwner();
    const before = (await getReaderLevel({ ownerId: full, language: 'ko' })).theta;
    await updateThetaFromOutcome({ ownerId: full, language: 'ko', stem: '소문', signal: 'check', outcome: 1, difficulty: 2 });
    await updateThetaFromOutcome({ ownerId: half, language: 'ko', stem: '소문', signal: 'check', outcome: 1, difficulty: 2, weight: 0.5 });
    const fullMove = (await getReaderLevel({ ownerId: full, language: 'ko' })).theta - before;
    const halfMove = (await getReaderLevel({ ownerId: half, language: 'ko' })).theta - before;
    expect(fullMove).toBeGreaterThan(0);
    expect(halfMove).toBeGreaterThan(0);
    expect(halfMove).toBeLessThan(fullMove);
  });
});
