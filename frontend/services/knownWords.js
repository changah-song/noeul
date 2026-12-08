// "I know this word": a word the reader marks from the lookup panel loses its
// level mark everywhere (books and songs) at once, and is counted among the
// words they know. Taking the mark back brings the mark back.
//
// Stored as 'known' / 'unknown' events in the interaction log (the newer one
// decides), which is pushed to the account and pulled back on other installs
// (interactionEventsCloudSync.pullAccountKnownWords). The level model hears
// about it lightly: half a "know it" word-check answer for the reader's level
// (updateThetaFromOutcome) and for the word's family or characters
// (levelEngine.buildWordKnowledge). The word itself is simply not marked.
//
// This module keeps the known words per owner and language in memory so the
// readers and the panel can react on the spot, and tells listeners about each
// change.

import { normalizeBookLanguage } from '../constants/languages';
import { getKnownWordStems, logInteractionEvent, updateThetaFromOutcome } from './Database';
import { KNOWN_MARK_WEIGHT } from './levelEngine';

// How long the native readers take to settle a known word's colour back to
// the ink (KNOWN_FADE_MS in EpubPageView.kt / ReaderPageView.swift).
export const KNOWN_FADE_MS = 700;

const stores = new Map();
const listeners = new Set();

const cleanStem = (value) => (typeof value === 'string' ? value.trim() : '');
const languageOf = (language) => normalizeBookLanguage(language) || 'ko';
export const knownWordsKey = (ownerId, language) => `${ownerId || 'guest'}|${languageOf(language)}`;

const storeFor = (ownerId, language) => {
    const key = knownWordsKey(ownerId, language);
    if (!stores.has(key)) {
        // stems: stem → when it was marked (ISO); marked: stem → epoch ms, for
        // marks made while the app has been open (the readers play the fade
        // for those).
        stores.set(key, { stems: new Map(), marked: new Map(), loading: null, loaded: false, version: 0 });
    }
    return stores.get(key);
};

const emit = (detail) => {
    listeners.forEach((listener) => {
        try {
            listener(detail);
        } catch (error) {
            console.warn('[knownWords] listener failed:', error?.message ?? error);
        }
    });
};

/** Listen for marks, unmarks and reloads: listener({ key, ownerId, language, stem?, known? }). */
export const onKnownWordsChanged = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/**
 * knownWordsSnapshot — what is known right now for an owner and language:
 * { stems: Map<stem, iso>, marked: Map<stem, ms>, loaded, version }.
 */
export const knownWordsSnapshot = (ownerId, language) => {
    const store = storeFor(ownerId, language);
    return { stems: store.stems, marked: store.marked, loaded: store.loaded, version: store.version };
};

/** Load (once, or again with `force`) the known words from the local log. */
export const loadKnownWords = async ({ ownerId, language, force = false } = {}) => {
    const store = storeFor(ownerId, language);
    if (store.loaded && !force) return store.stems;
    if (store.loading && !force) return store.loading;
    const loading = Promise.resolve()
        .then(() => getKnownWordStems({ ownerId, language: languageOf(language) }))
        .then((rows) => {
            const next = new Map();
            (rows || []).forEach(({ stem, at }) => {
                if (cleanStem(stem)) next.set(cleanStem(stem), at);
            });
            store.loaded = true;
            // Only a change re-renders the readers (most loads find what the
            // store already holds, often nothing).
            const same = next.size === store.stems.size
                && [...next].every(([stem, at]) => store.stems.get(stem) === at);
            if (same) return store.stems;
            store.stems = next;
            store.version += 1;
            emit({ key: knownWordsKey(ownerId, language), ownerId, language: languageOf(language) });
            return next;
        })
        .catch((error) => {
            console.warn('[knownWords] could not load known words:', error?.message ?? error);
            return store.stems;
        })
        .finally(() => {
            if (store.loading === loading) store.loading = null;
        });
    store.loading = loading;
    return loading;
};

/** After a cloud pull brought other installs' marks: reload this owner's loaded languages. */
export const notifyKnownWordsPulled = (ownerId) => {
    const prefix = `${ownerId || 'guest'}|`;
    stores.forEach((store, key) => {
        if (!key.startsWith(prefix) || !store.loaded) return;
        loadKnownWords({ ownerId, language: key.slice(prefix.length), force: true });
    });
};

export const isWordKnown = (ownerId, language, stem) => storeFor(ownerId, language).stems.has(cleanStem(stem));

const setKnown = async ({ ownerId, language, word = null, stem, known, sourceBookUri = null, sentence = null }) => {
    const clean = cleanStem(stem);
    if (!clean) return false;
    const lang = languageOf(language);
    const store = storeFor(ownerId, language);
    if (store.stems.has(clean) === known) return false;
    const at = new Date().toISOString();
    // New maps on every change, so the readers' memos see it.
    store.stems = new Map(store.stems);
    store.marked = new Map(store.marked);
    if (known) {
        store.stems.set(clean, at);
        store.marked.set(clean, Date.now());
    } else {
        store.stems.delete(clean);
        store.marked.delete(clean);
    }
    store.version += 1;
    emit({ key: knownWordsKey(ownerId, language), ownerId, language: lang, stem: clean, known });

    try {
        await logInteractionEvent({
            ownerId,
            language: lang,
            word: cleanStem(word) || clean,
            stem: clean,
            eventType: known ? 'known' : 'unknown',
            sourceBookUri,
            sentence,
            createdAt: at,
        });
    } catch (error) {
        console.warn('[knownWords] could not log the mark:', error?.message ?? error);
    }
    // Half a word-check answer for the level; taking the mark back answers
    // the other way, so a mistaken tap undone at once comes out about even.
    // No re-shade is asked for: other words on the page keep their marks.
    updateThetaFromOutcome({
        ownerId,
        language: lang,
        stem: clean,
        word: cleanStem(word) || clean,
        signal: 'check',
        outcome: known ? 1 : 0,
        weight: KNOWN_MARK_WEIGHT,
        sourceBookUri,
    }).catch((error) => {
        console.warn('[knownWords] level update failed:', error?.message ?? error);
    });
    return true;
};

/** Mark a word known: its level mark goes away in every reader. */
export const markWordKnown = (args) => setKnown({ ...args, known: true });

/** Take a known mark back. */
export const unmarkWordKnown = (args) => setKnown({ ...args, known: false });

const termKey = (term) => cleanStem(term?.stem) || cleanStem(term?.text);

/**
 * withoutKnownTerms — the level terms minus the words marked known. Terms
 * of words marked while the app has been open stay (with `knownTerms` for
 * them), so the native reader can settle their colour back to the ink in
 * front of the reader instead of the mark just vanishing.
 *
 * @returns {{ terms: object[], knownTerms: Array<{text: string, at: number}> }}
 */
export const withoutKnownTerms = (terms, stems, marked = new Map()) => {
    const list = Array.isArray(terms) ? terms : [];
    if (!(stems instanceof Map) || stems.size === 0) return { terms: list, knownTerms: [] };
    const kept = [];
    const knownTerms = [];
    list.forEach((term) => {
        const stem = termKey(term);
        const text = cleanStem(term?.text);
        const known = stems.has(stem) || (text && stems.has(text));
        if (!known) {
            kept.push(term);
            return;
        }
        const at = marked.get(stem) ?? (text ? marked.get(text) : undefined);
        if (at != null) {
            // It settles to plain text, so no pinyin or gloss on it either.
            const { pinyin, gloss, ...plain } = term;
            kept.push(pinyin || gloss ? plain : term);
            knownTerms.push({ text: term.text, at });
        }
    });
    const same = kept.length === list.length && kept.every((term, index) => term === list[index]);
    return { terms: same ? list : kept, knownTerms };
};
