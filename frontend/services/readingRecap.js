// The "where you left off" notification (Android): the day after a book was
// closed unfinished, its title and how far it is, two sentences on the last
// pages read, and a way back in. Once, at the time this reader usually reads,
// and not at all if they have read something by then.
//
// The phone keeps it waiting while the app is closed
// (modules/saved-words-notification, ReadingRecap.kt). The sentences are written
// by the server when the book is closed (services/api/bookRecap.js); for a
// guest, or offline, it says to pick up where they left off. Off until turned
// on, and nothing is kept or sent before that.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import Native from '../modules/saved-words-notification/src';
import { isAdaptedReadingUri } from './adaptedReadings';
import { fetchBookRecap } from './api/bookRecap';
import { GUEST_OWNER_ID } from './localDataScope';

const STATE_KEY = 'reading-recap:v1';
const HANDLED_TAP_KEY = 'readingRecap.handledTap';
const MINUTE = 60 * 1000;
const DAY_MINUTES = 24 * 60;
// A day here starts at five: reading at one in the morning is still the evening.
const DAY_STARTS = 5 * 60;
// Never shown outside these hours, however late someone reads.
const EARLIEST = 8 * 60;
const LATEST = 22 * 60;
const STARTS_KEPT = 14;
// The last pages: the most sent, and the least worth a summary.
export const TEXT_SENT = 3000;
const TEXT_MIN = 120;

const supported = () => typeof Native?.setRecap === 'function';
export const isReadingRecapAvailable = supported;
export const isReadingRecapOn = () => Boolean(supported() && Native.isRecapEnabled() && Native.isRecapAllowed());
const isWanted = () => Boolean(supported() && Native.isRecapEnabled());

const emptyState = () => ({ ownerId: null, last: null, starts: [] });
const loadState = async () => {
    try {
        const state = JSON.parse(await AsyncStorage.getItem(STATE_KEY));
        return state && Array.isArray(state.starts) ? state : emptyState();
    } catch {
        return emptyState();
    }
};
const saveState = (state) => AsyncStorage.setItem(STATE_KEY, JSON.stringify(state));

// One step at a time: closing a book and opening it again seconds later must
// not leave the first one's reminder behind.
let queue = Promise.resolve();
const inTurn = (step) => {
    const run = queue.then(step);
    queue = run.catch((error) => console.warn('[readingRecap]', error?.message ?? error));
    return queue;
};

// ── What was read ────────────────────────────────────────────────────────────

const CJK = /[぀-ヿ㐀-鿿가-힯]/;

/**
 * The end of what was read in a chapter: everything before the top of the
 * screen, and about the part of the screen that fits a glance, since the last
 * page is closed without being turned. `earlier` is the end of the chapter
 * before, for someone who has only just begun this one.
 */
export const lastPagesRead = ({ blocks, anchorBlockId, anchorOffset, earlier = '' }) => {
    const readable = (blocks ?? []).filter((block) => !block?.excludeFromText && typeof block?.text === 'string' && block.text);
    const at = readable.findIndex((block) => block.id === anchorBlockId);
    if (at < 0) return '';
    const offset = Math.max(0, Number(anchorOffset) || 0);
    const before = [...readable.slice(0, at).map((block) => block.text), readable[at].text.slice(0, offset)];
    const rest = [readable[at].text.slice(offset), ...readable.slice(at + 1).map((block) => block.text)].join('\n');
    const onScreen = rest.slice(0, CJK.test(rest.slice(0, 200)) ? 180 : 550);
    const chapter = `${before.filter(Boolean).join('\n')}${offset > 0 ? '' : '\n'}${onScreen}`;
    return `${earlier}\n${chapter}`.trim().slice(-TEXT_SENT);
};

/** The end of a whole chapter, for lastPagesRead's `earlier`. */
export const endOfChapter = (blocks) => (blocks ?? [])
    .filter((block) => !block?.excludeFromText && typeof block?.text === 'string' && block.text)
    .map((block) => block.text).join('\n').slice(-TEXT_SENT / 2);

// ── When ─────────────────────────────────────────────────────────────────────

const minuteOfDay = (date) => (date.getHours() * 60 + date.getMinutes() - DAY_STARTS + DAY_MINUTES) % DAY_MINUTES;

/** Tomorrow at the time this reader usually starts reading (the middle one of `starts`). */
export const recapTime = (starts, now = new Date()) => {
    const sorted = [...starts].sort((a, b) => a - b);
    const usual = (sorted.length ? sorted[Math.floor(sorted.length / 2)] : minuteOfDay(now)) + DAY_STARTS;
    const minute = Math.min(LATEST, Math.max(EARLIEST, usual));
    // The day that began at the last five o'clock.
    const day = new Date(now.getTime() - DAY_STARTS * MINUTE);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, 0, minute).getTime();
};

// ── Opening and closing a book ───────────────────────────────────────────────

const schedule = async (state, t, now) => {
    const { last } = state;
    if (!last) return;
    const at = recapTime(state.starts, now);
    await Native.setRecap({
        title: `${last.title} · ${last.percent}%`,
        body: last.recap || t('recapNotification.body'),
        action: t('recapNotification.action'),
        channel: t('recapNotification.title'),
        link: `noeul://read-on?n=${now.getTime()}&book=${encodeURIComponent(last.bookUri)}`,
    }, at);
};

/** Something is being read: whatever was waiting isn't needed today. */
export const noteReadingStarted = ({ ownerId, now = new Date() }) => inTurn(async () => {
    if (!isWanted()) return;
    await Native.clearRecap();
    const stored = await loadState();
    const { last, starts } = stored.ownerId === ownerId ? stored : emptyState();
    const minute = minuteOfDay(now);
    // Coming back to the app a few minutes later is still the same sitting.
    const sameSitting = starts.length > 0 && Math.abs(starts[starts.length - 1] - minute) < 60;
    await saveState({ ownerId, last, starts: sameSitting ? starts : [...starts, minute].slice(-STARTS_KEPT) });
});

/**
 * The book was closed, or the app left. `book` is null after something that
 * isn't followed (an unconfirmed jump): the last book closed is then still the
 * one to be reminded of, as it is after a daily read, which is over in minutes.
 */
export const noteReadingStopped = ({ ownerId, book, progress, text, language, t, now = new Date() }) => inTurn(async () => {
    if (!isWanted()) return;
    const state = await loadState();
    if (state.ownerId !== ownerId) return;
    const followed = book?.uri && !isAdaptedReadingUri(book.uri) ? book : null;
    if (followed && (followed.finishedAt || progress >= 1)) {
        if (state.last?.bookUri === followed.uri) {
            await saveState({ ...state, last: null });
            return;
        }
    } else if (followed) {
        const same = state.last?.bookUri === followed.uri && state.last.text === text && state.last.language === language;
        state.last = {
            bookUri: followed.uri,
            title: followed.title || '',
            percent: Math.min(99, Math.max(0, Math.round((Number(progress) || 0) * 100))),
            text,
            language,
            recap: same ? state.last.recap : null,
        };
        await saveState(state);
    }
    // Waiting at once, in case the app is closed before the server answers.
    await schedule(state, t, now);
    const { last } = state;
    if (!followed || !last || last.recap || last.text.length < TEXT_MIN || ownerId === GUEST_OWNER_ID) return;
    // Not in turn: a book opened again meanwhile mustn't wait for the server.
    fetchBookRecap({ title: last.title, text: last.text, language })
        .then((recap) => recap && inTurn(async () => {
            const current = await loadState();
            if (!isWanted() || current.ownerId !== ownerId || current.last?.text !== last.text || current.last.bookUri !== last.bookUri) return;
            current.last.recap = recap;
            await saveState(current);
            // Reading again by now: closing the book will set it.
            if (!reading) await schedule(current, t, now);
        }))
        .catch((error) => console.warn('[readingRecap] no summary:', error?.message ?? error));
});

// Whether a book is on screen right now, set ahead of the steps above.
let reading = false;
export const setReadingNow = (value) => { reading = value; };

/** Another reader on this phone, or the book is gone: nothing to be reminded of. */
export const dropReadingRecap = (isStale) => inTurn(async () => {
    if (!supported()) return;
    const state = await loadState();
    if (!state.last || !isStale(state)) return;
    await Native.clearRecap();
    await saveState({ ...state, last: null });
});

export const turnOnReadingRecap = async () => {
    await Native.setRecapEnabled(true);
};

// The pages and the reading times kept for it go too.
export const turnOffReadingRecap = async () => {
    if (!supported()) return;
    await Native.setRecapEnabled(false);
    await inTurn(() => AsyncStorage.removeItem(STATE_KEY));
};

// ── The tap ──────────────────────────────────────────────────────────────────

// noeul://read-on?n=<which one>&book=<uri>
export const parseReadOnUrl = (url) => {
    const match = /^noeul:\/\/read-on\?n=(\d+)&book=([^&]+)$/.exec(String(url ?? ''));
    if (!match) return null;
    try {
        return { showing: match[1], bookUri: decodeURIComponent(match[2]) };
    } catch {
        return null;
    }
};

// Runs onTap(bookUri) for each tap, the one that started the app included.
// Android hands a restarted app its first link again: each is taken once.
export const listenForReadOnTaps = (onTap) => {
    if (!supported()) return () => {};
    let active = true;
    const take = async (url) => {
        const tap = parseReadOnUrl(url);
        if (!tap || !active) return;
        if (await AsyncStorage.getItem(HANDLED_TAP_KEY) === tap.showing || !active) return;
        await AsyncStorage.setItem(HANDLED_TAP_KEY, tap.showing);
        await onTap(tap.bookUri);
    };
    const safely = (url) => take(url).catch((error) => console.warn('[readingRecap] tap:', error?.message ?? error));
    Linking.getInitialURL().then(safely).catch(() => {});
    const subscription = Linking.addEventListener('url', ({ url }) => safely(url));
    return () => {
        active = false;
        subscription.remove();
    };
};
