import AsyncStorage from '@react-native-async-storage/async-storage';
import { dayKey } from './readingGoal';

// Guess first: a word the reader SAVED opens in the reader with its answer
// covered, so they try to recall it before they see it. Plain lookups (words
// not saved) stay instant. The answer is one tile: tapping it shows the answer
// and marks the word as not known; closing the panel with it still covered
// means the reader knew it. After GUESS_REVEAL_MS everything shows on its own
// (it is never a wait), and what was still covered then counts as not known.
//
// A part the reader knew on GRADUATE_AFTER_DAYS different days "graduates" and
// shows straight away from then on; a later miss brings the cover back.

export const GUESS_REVEAL_MS = 8000;
export const GRADUATE_AFTER_DAYS = 2;
// Days a part was known, kept only as far back as graduation needs (plus one).
const KNOWN_DAYS_KEPT = GRADUATE_AFTER_DAYS + 1;

// What is covered: the meaning, and in Chinese the pinyin and tones with it.
const GUESS_PARTS = ['meaning'];

const emptyPart = () => ({ knownDays: [], graduated: false, misses: 0, lastMissDay: null });

// The parts still covered for a word (none once every part has graduated).
export const coveredPartsFor = (wordState) => (
    GUESS_PARTS.filter((part) => !wordState?.parts?.[part]?.graduated)
);

const missPart = (part, today) => ({
    ...part,
    knownDays: [],
    graduated: false,
    misses: (part.misses || 0) + 1,
    lastMissDay: today,
});

const knowPart = (part, today) => {
    const knownDays = [...new Set([...(part.knownDays || []), today])].sort().slice(-KNOWN_DAYS_KEPT);
    return {
        ...part,
        knownDays,
        graduated: knownDays.length >= GRADUATE_AFTER_DAYS,
    };
};

/**
 * applyGuessOutcome — the word's state after one guess.
 *  covered:  the parts that were covered when the panel opened
 *  revealed: the covered parts the reader uncovered (a tile tap, "show
 *            all", or the timer running out)
 * Parts covered and never revealed were known. Graduated parts were not
 * covered, so they are left alone.
 */
export const applyGuessOutcome = (wordState, { covered = [], revealed = [], today = dayKey() } = {}) => {
    const parts = { ...(wordState?.parts || {}) };
    const revealedSet = new Set(revealed);
    covered.forEach((name) => {
        const part = parts[name] || emptyPart();
        parts[name] = revealedSet.has(name) ? missPart(part, today) : knowPart(part, today);
    });
    return { ...(wordState || {}), parts, lastGuessDay: today };
};

// A miss found somewhere else (a flashcard, say): the parts go back under
// their covers, graduated or not.
export const applyGuessMiss = (wordState, parts, today = dayKey()) => {
    const next = { ...(wordState?.parts || {}) };
    parts.forEach((name) => {
        next[name] = missPart(next[name] || emptyPart(), today);
    });
    return { ...(wordState || {}), parts: next };
};

// ─── Storage ────────────────────────────────────────────────────────────────
// One AsyncStorage record per reader and language: { [word]: wordState }.
// Kept in memory once read, so the panel can cover a word in its first frame.

const storeKey = (ownerId, language) => `guessFirst:${ownerId || 'guest'}:${language}`;
const stores = new Map();
const loading = new Map();

export const loadGuessStore = async (ownerId, language) => {
    const key = storeKey(ownerId, language);
    if (stores.has(key)) return stores.get(key);
    if (!loading.has(key)) {
        loading.set(key, AsyncStorage.getItem(key)
            .then((raw) => {
                let parsed = {};
                try {
                    parsed = raw ? JSON.parse(raw) : {};
                } catch {
                    parsed = {};
                }
                const store = parsed && typeof parsed === 'object' ? parsed : {};
                stores.set(key, store);
                return store;
            })
            .catch(() => {
                stores.set(key, {});
                return stores.get(key);
            })
            .finally(() => loading.delete(key)));
    }
    return loading.get(key);
};

// The store if it has been read already, else null.
export const peekGuessStore = (ownerId, language) => stores.get(storeKey(ownerId, language)) || null;

const writeWordState = (ownerId, language, word, wordState) => {
    const key = storeKey(ownerId, language);
    const store = { ...(stores.get(key) || {}), [word]: wordState };
    stores.set(key, store);
    return AsyncStorage.setItem(key, JSON.stringify(store)).catch(() => {});
};

export const recordGuess = async (ownerId, language, word, outcome) => {
    if (!word || !outcome?.covered?.length) return null;
    const store = await loadGuessStore(ownerId, language);
    const next = applyGuessOutcome(store[word], outcome);
    await writeWordState(ownerId, language, word, next);
    return next;
};

export const recordGuessMiss = async (ownerId, language, word, parts = GUESS_PARTS) => {
    if (!word) return null;
    const store = await loadGuessStore(ownerId, language);
    const next = applyGuessMiss(store[word], parts);
    await writeWordState(ownerId, language, word, next);
    return next;
};

// ─── Setting ────────────────────────────────────────────────────────────────
// On by default. Off, saved words open like any other (instant lookup).

const ENABLED_KEY = 'guessFirst:enabled';
let enabled = true;
let enabledLoaded = false;
const listeners = new Set();

export const isGuessFirstEnabled = () => enabled;

export const loadGuessFirstEnabled = async () => {
    if (!enabledLoaded) {
        try {
            const raw = await AsyncStorage.getItem(ENABLED_KEY);
            enabled = raw !== 'false';
        } catch {
            enabled = true;
        }
        enabledLoaded = true;
        listeners.forEach((listener) => listener(enabled));
    }
    return enabled;
};

export const setGuessFirstEnabled = (value) => {
    enabled = Boolean(value);
    enabledLoaded = true;
    listeners.forEach((listener) => listener(enabled));
    return AsyncStorage.setItem(ENABLED_KEY, enabled ? 'true' : 'false').catch(() => {});
};

export const subscribeGuessFirstEnabled = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

// Tests only.
export const resetGuessFirstForTests = () => {
    stores.clear();
    loading.clear();
    enabled = true;
    enabledLoaded = false;
    listeners.clear();
};
