import AsyncStorage from '@react-native-async-storage/async-storage';

// A gentle push to save words, for readers who look words up but never keep
// any. Saved words are what Learn, reviews and the Learned list are built
// from, and the reading guide's save step is easy to skip.
//
// Two moments, both in the lookup panel:
// - 'coach': a one-time pointer to the save button, at the first lookup
//   after the reading guide was skipped.
// - 'card': after SAVE_NUDGE_LOOKUPS lookups with nothing saved, a quiet card
//   (Show me / Not now). At most SAVE_NUDGE_MAX_CARDS times, at least
//   SAVE_NUDGE_CARD_GAP_MS apart.
// Neither shows again once the reader has saved a word.

export const SAVE_NUDGE_LOOKUPS = 8;
export const SAVE_NUDGE_MAX_CARDS = 2;
export const SAVE_NUDGE_CARD_GAP_MS = 3 * 24 * 60 * 60 * 1000;

export const EMPTY_SAVE_NUDGE = Object.freeze({
    everSaved: false,
    coachShown: false,
    lookups: 0,
    cardsShown: 0,
    lastCardAt: null,
});

/**
 * One lookup of an unsaved word. Returns the next state and what to show:
 * 'coach', 'card' or null. `count` is the lookups the card speaks of.
 */
export const nudgeAfterLookup = (state, { now = Date.now(), guideSkipped = false } = {}) => {
    const current = { ...EMPTY_SAVE_NUDGE, ...(state || {}) };
    if (current.everSaved) return { state: current, show: null, count: 0 };
    const lookups = current.lookups + 1;
    if (guideSkipped && !current.coachShown) {
        return { state: { ...current, lookups, coachShown: true }, show: 'coach', count: lookups };
    }
    const lastCard = current.lastCardAt ? new Date(current.lastCardAt).getTime() : null;
    const rested = !Number.isFinite(lastCard) || now - lastCard >= SAVE_NUDGE_CARD_GAP_MS;
    if (lookups >= SAVE_NUDGE_LOOKUPS && current.cardsShown < SAVE_NUDGE_MAX_CARDS && rested) {
        return {
            state: {
                ...current,
                lookups: 0,
                cardsShown: current.cardsShown + 1,
                lastCardAt: new Date(now).toISOString(),
            },
            show: 'card',
            count: lookups,
        };
    }
    return { state: { ...current, lookups }, show: null, count: lookups };
};

export const nudgeAfterSave = (state) => ({ ...EMPTY_SAVE_NUDGE, ...(state || {}), everSaved: true });

// ─── Storage ────────────────────────────────────────────────────────────────

const stateKey = (ownerId) => `saveNudge:${ownerId || 'guest'}`;
const GUIDE_SKIPPED_KEY = 'saveNudge:guideSkipped';

export const readSaveNudge = async (ownerId) => {
    try {
        const raw = await AsyncStorage.getItem(stateKey(ownerId));
        return raw ? { ...EMPTY_SAVE_NUDGE, ...JSON.parse(raw) } : { ...EMPTY_SAVE_NUDGE };
    } catch {
        return { ...EMPTY_SAVE_NUDGE };
    }
};

export const writeSaveNudge = async (ownerId, state) => {
    try {
        await AsyncStorage.setItem(stateKey(ownerId), JSON.stringify(state));
    } catch {
        // A lost write only means a nudge may come once more.
    }
};

/** The onboarding reading guide was closed before its end. */
export const markReaderGuideSkipped = async (skipped = true) => {
    try {
        await AsyncStorage.setItem(GUIDE_SKIPPED_KEY, skipped ? '1' : '0');
    } catch {
        // Without it the coach mark doesn't show; the card still can.
    }
};

export const readReaderGuideSkipped = async () => {
    try {
        return (await AsyncStorage.getItem(GUIDE_SKIPPED_KEY)) === '1';
    } catch {
        return false;
    }
};
