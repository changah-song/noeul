import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    applyGuessMiss,
    applyGuessOutcome,
    coveredPartsFor,
    isGuessFirstEnabled,
    loadGuessFirstEnabled,
    loadGuessStore,
    peekGuessStore,
    recordGuess,
    resetGuessFirstForTests,
    setGuessFirstEnabled,
} from '../guessFirst';

describe('guess first: parts', () => {
    it('covers the meaning of a new word and not of a graduated one', () => {
        expect(coveredPartsFor(undefined)).toEqual(['meaning']);
        expect(coveredPartsFor({ parts: { meaning: { graduated: true } } })).toEqual([]);
        // Kept from when Chinese sound had covers of its own: the meaning decides.
        expect(coveredPartsFor({ parts: { pinyin: { graduated: false }, meaning: { graduated: true } } })).toEqual([]);
    });
});

describe('guess first: outcomes', () => {
    it('counts covered parts never revealed as known, and revealed ones as missed', () => {
        const next = applyGuessOutcome(undefined, {
            covered: ['pinyin', 'tones', 'meaning'],
            revealed: ['tones'],
            today: '2026-12-14',
        });
        expect(next.parts.pinyin).toMatchObject({ knownDays: ['2026-12-14'], graduated: false, misses: 0 });
        expect(next.parts.meaning).toMatchObject({ knownDays: ['2026-12-14'], graduated: false });
        expect(next.parts.tones).toMatchObject({ knownDays: [], graduated: false, misses: 1, lastMissDay: '2026-12-14' });
        expect(next.lastGuessDay).toBe('2026-12-14');
    });

    it('graduates a part known on two different days, not twice on one day', () => {
        let state = applyGuessOutcome(undefined, { covered: ['meaning'], revealed: [], today: '2026-12-14' });
        state = applyGuessOutcome(state, { covered: ['meaning'], revealed: [], today: '2026-12-14' });
        expect(state.parts.meaning.graduated).toBe(false);
        state = applyGuessOutcome(state, { covered: ['meaning'], revealed: [], today: '2026-12-15' });
        expect(state.parts.meaning.graduated).toBe(true);
        expect(coveredPartsFor(state)).toEqual([]);
    });

    it('starts the count over after a miss', () => {
        let state = applyGuessOutcome(undefined, { covered: ['meaning'], revealed: [], today: '2026-12-14' });
        state = applyGuessOutcome(state, { covered: ['meaning'], revealed: ['meaning'], today: '2026-12-15' });
        state = applyGuessOutcome(state, { covered: ['meaning'], revealed: [], today: '2026-12-16' });
        expect(state.parts.meaning).toMatchObject({ knownDays: ['2026-12-16'], graduated: false, misses: 1 });
    });

    it('leaves parts that were not covered alone', () => {
        const before = { parts: { meaning: { knownDays: ['2026-12-01', '2026-12-02'], graduated: true, misses: 0 } } };
        const next = applyGuessOutcome(before, { covered: ['tones'], revealed: ['tones'], today: '2026-12-14' });
        expect(next.parts.meaning).toBe(before.parts.meaning);
    });

    it('brings a graduated part back under its cover on a miss found elsewhere', () => {
        const graduated = { parts: { meaning: { knownDays: ['2026-12-01', '2026-12-02'], graduated: true, misses: 0 } } };
        const next = applyGuessMiss(graduated, ['meaning'], '2026-12-14');
        expect(next.parts.meaning).toMatchObject({ graduated: false, knownDays: [], misses: 1 });
        expect(coveredPartsFor(next)).toEqual(['meaning']);
    });
});

describe('guess first: storage and setting', () => {
    beforeEach(async () => {
        resetGuessFirstForTests();
        await AsyncStorage.clear();
    });

    it('records a guess per reader and language and keeps it in memory', async () => {
        expect(peekGuessStore('owner-1', 'zh')).toBeNull();
        await recordGuess('owner-1', 'zh', '马上', { covered: ['pinyin', 'tones', 'meaning'], revealed: ['meaning'] });
        expect(peekGuessStore('owner-1', 'zh')['马上'].parts.meaning.misses).toBe(1);
        expect(peekGuessStore('owner-1', 'ko')).toBeNull();

        // Read back from storage, as a fresh app start would.
        resetGuessFirstForTests();
        const store = await loadGuessStore('owner-1', 'zh');
        expect(store['马上'].parts.pinyin.knownDays).toHaveLength(1);
    });

    it('ignores a session with nothing covered', async () => {
        expect(await recordGuess('owner-1', 'en', 'lantern', { covered: [], revealed: [] })).toBeNull();
        expect(await AsyncStorage.getItem('guessFirst:owner-1:en')).toBeNull();
    });

    it('is on by default and remembers being turned off', async () => {
        expect(await loadGuessFirstEnabled()).toBe(true);
        await setGuessFirstEnabled(false);
        expect(isGuessFirstEnabled()).toBe(false);
        resetGuessFirstForTests();
        expect(await loadGuessFirstEnabled()).toBe(false);
    });
});
