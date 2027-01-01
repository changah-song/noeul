// The words of a sentence's translation that say the word tapped in it, for
// the red mark in the lookup panel. The server matches them
// (POST /word_in_translation/, a small model call, cached there and here).

import { api } from './api/client';
import { normalizeTranslationLanguageCode } from './api/googleTranslate';

const MEMORY_MAX_ENTRIES = 500;

/**
 * Where the tapped `word` starts in `sentence`, or -1. `near` is the reader's
 * own idea of it (a few characters off, since the sentence comes trimmed): it
 * picks between two of the same word. Without it, a word that appears twice
 * has no known place.
 */
export const wordStartInSentence = (sentence, word, near) => {
    if (!sentence || !word) return -1;
    const starts = [];
    for (let at = sentence.indexOf(word); at >= 0; at = sentence.indexOf(word, at + 1)) starts.push(at);
    if (starts.length === 0) return -1;
    if (!Number.isFinite(near)) return starts.length === 1 ? starts[0] : -1;
    return starts.reduce((best, at) => (Math.abs(at - near) < Math.abs(best - near) ? at : best));
};

/** The pieces as [start, end) ranges of `translation`, in order, with pieces
 * that only a space keeps apart joined. */
export const rangesOfPieces = (translation, pieces) => {
    const text = String(translation || '');
    const ranges = [];
    (pieces || []).forEach(({ text: piece, occurrence = 1 } = {}) => {
        if (!piece) return;
        let at = -1;
        for (let n = 0; n < occurrence; n += 1) {
            at = text.indexOf(piece, n === 0 ? 0 : at + piece.length);
            if (at < 0) return;
        }
        ranges.push([at, at + piece.length]);
    });
    ranges.sort((a, b) => a[0] - b[0]);
    return ranges.reduce((joined, [start, end]) => {
        const last = joined[joined.length - 1];
        if (last && (start <= last[1] || !text.slice(last[1], start).trim())) last[1] = Math.max(last[1], end);
        else joined.push([start, end]);
        return joined;
    }, []);
};

/** `text` cut into { text, marked } runs. */
export const markedRuns = (text, ranges) => {
    const runs = [];
    let at = 0;
    (ranges || []).forEach(([start, end]) => {
        if (start > at) runs.push({ text: text.slice(at, start), marked: false });
        runs.push({ text: text.slice(start, end), marked: true });
        at = end;
    });
    if (at < text.length) runs.push({ text: text.slice(at), marked: false });
    return runs;
};

const memory = new Map();

/**
 * Resolves the marked ranges of `translation` ([] when none of it says the
 * word, or when there is no answer: offline, budget spent, an older server).
 * Only real answers are kept.
 */
export const findWordInTranslation = async ({ sentence, word, near, translation, source, target }) => {
    const body = {
        sentence,
        word,
        translation,
        source: normalizeTranslationLanguageCode(source, 'ko'),
        target: normalizeTranslationLanguageCode(target, 'en'),
    };
    if (!sentence || !word || !translation || !sentence.includes(word) || body.source === body.target) return [];
    const start = wordStartInSentence(sentence, word, near);
    if (start >= 0) body.start = start;

    const key = JSON.stringify(body);
    if (memory.has(key)) return memory.get(key);
    try {
        const response = await api.post('/word_in_translation/', body, { timeout: 8000 });
        const pieces = response.data?.pieces;
        if (!Array.isArray(pieces)) return [];
        const ranges = rangesOfPieces(translation, pieces);
        memory.set(key, ranges);
        if (memory.size > MEMORY_MAX_ENTRIES) memory.delete(memory.keys().next().value);
        return ranges;
    } catch (error) {
        console.warn('[wordInTranslation] No match:', error?.message ?? error);
        return [];
    }
};
