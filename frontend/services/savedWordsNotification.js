// The saved-words notification (Android): the saved words due today, one at
// a time, in the phone's notification shade. The native module keeps it going
// while the app is closed (modules/saved-words-notification); this hands it
// the words, records the answers given on it as reviews, and opens the book
// when it is tapped.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import Native from '../modules/saved-words-notification/src';
import {
    getVocabContexts,
    getVocabRowById,
    recordReviewOutcome,
    viewData,
} from './Database';
import { normalizeBookLanguage } from '../constants/languages';
import { savedWordMeaning } from './audioReview';
import { LEARNED_LEVEL } from './savedWordFade';
import { requestUserDataSync } from './userDataSyncQueue';
import { getWordReading } from './wordReading';

// Enough for two weeks without opening the app.
export const QUEUE_LENGTH = 70;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const QUEUE_DAYS = 14;
const HANDLED_TAP_KEY = 'savedWordsNotification.handledTap';

export const isSavedWordsNotificationAvailable = () => Boolean(Native);
export const isSavedWordsNotificationOn = () => Boolean(Native?.isEnabled() && Native.isAllowed());

const time = (value) => {
    const ms = value ? new Date(value).getTime() : NaN;
    return Number.isFinite(ms) ? ms : null;
};

// Pinyin for a Chinese word; the other languages are shown as they are written.
const readingOf = (row) => (normalizeBookLanguage(row.language ?? 'ko') === 'zh' ? getWordReading(row) : '');

// Learn's order: words back for review, longest waiting first, then words never
// reviewed, newest first. Words due in the coming days follow, for the days the
// app stays closed.
export const buildNotificationWords = (rows, now = Date.now()) => {
    const words = (rows ?? [])
        .filter((row) => row?.id != null && row.word && row.level !== LEARNED_LEVEL)
        .map((row) => ({ row, due: time(row.next_review_at), meaning: savedWordMeaning(row) }))
        .filter(({ meaning, due }) => meaning && (due === null || due <= now + QUEUE_DAYS * MS_PER_DAY));
    const group = ({ due }) => (due === null ? 1 : due <= now ? 0 : 2);
    return words
        .sort((a, b) => (
            group(a) - group(b)
            || (a.due === null
                ? (time(b.row.created_at) ?? 0) - (time(a.row.created_at) ?? 0)
                : a.due - b.due)
        ))
        .slice(0, QUEUE_LENGTH)
        .map(({ row, due, meaning }) => ({
            id: row.id, word: row.word, reading: readingOf(row), meaning, due: due ?? 0,
        }));
};

// Learn reloads its list when answers given outside it have been recorded.
const answerListeners = new Set();
export const subscribeNotificationAnswers = (listener) => {
    answerListeners.add(listener);
    return () => answerListeners.delete(listener);
};

// Each answer counts as one review at the moment it was given. A word deleted
// since, or reviewed in the app after the answer, is left as it is.
export const recordNotificationAnswers = async () => {
    const answers = await Native.getAnswers();
    let recorded = 0;
    for (const { id, known, at } of answers) {
        const row = await getVocabRowById(id);
        const lastReviewed = time(row?.last_reviewed_at);
        if (row && row.level !== LEARNED_LEVEL && (lastReviewed === null || lastReviewed < at)) {
            await recordReviewOutcome(
                row.word, row.hanja, row.def, row.level, known ? 'good' : 'bad', row.language ?? 'ko',
                { ownerId: row.owner_id, profileId: row.profile_id, wordData: row, reviewedAt: at }
            );
            recorded += 1;
        }
        // One at a time: if the app is closed halfway, only the rest are left.
        await Native.clearAnswers(at);
    }
    if (recorded > 0) {
        requestUserDataSync('learn-vocab-fields');
        answerListeners.forEach((listener) => listener());
    }
    return recorded;
};

const syncOnce = async ({ ownerId, profileId, language, t }) => {
    const recorded = await recordNotificationAnswers();
    const rows = await viewData({ ownerId, profileId, language });
    const today = await Native.setWords(
        [ownerId, profileId, language].join('|'),
        buildNotificationWords(rows),
        {
            channel: t('learn.savedWords'),
            know: t('learn.swipeKnow'),
            dontKnow: t('learn.swipeDontKnow'),
            extra: t('wordNotification.extra'),
            doneTitle: t('wordNotification.doneTitle'),
            doneBody: t('wordNotification.doneBody'),
        }
    );
    return { recorded, today };
};

// One sync at a time, so no answer is read twice.
let queue = Promise.resolve();
export const syncSavedWordsNotification = (args) => {
    if (!Native || !args.ownerId || !args.language) return Promise.resolve({ recorded: 0, today: 0 });
    const run = queue.then(() => syncOnce(args));
    queue = run.catch(() => {});
    return run;
};

// Resolves to how many words are up today.
export const turnOnSavedWordsNotification = async (args) => {
    const { today } = await syncSavedWordsNotification(args);
    await Native.setEnabled(true);
    return today;
};

export const turnOffSavedWordsNotification = async () => {
    if (!Native) return;
    await Native.setEnabled(false);
    await recordNotificationAnswers();
};

// noeul://saved-word/<id>?n=<showing>
export const parseSavedWordUrl = (url) => {
    const match = /^noeul:\/\/saved-word\/(\d+)\?n=(\d+)$/.exec(String(url ?? ''));
    return match ? { id: Number(match[1]), showing: match[2] } : null;
};

// Runs onTap(wordId) for each tap on the notification, the one that started
// the app included. Android hands a restarted app the link it was first opened
// with, which must not open the book again: each showing is taken once, and
// the notification is redrawn with a new link after.
export const listenForSavedWordTaps = (onTap) => {
    if (!Native) return () => {};
    let active = true;
    const take = async (url) => {
        const tap = parseSavedWordUrl(url);
        if (!tap || !active) return;
        if (await AsyncStorage.getItem(HANDLED_TAP_KEY) === tap.showing || !active) return;
        await AsyncStorage.setItem(HANDLED_TAP_KEY, tap.showing);
        await Native.refresh();
        await onTap(tap.id);
    };
    const safely = (url) => take(url).catch((error) => {
        console.warn('[savedWordsNotification] tap:', error?.message ?? error);
    });
    Linking.getInitialURL().then(safely).catch(() => {});
    const subscription = Linking.addEventListener('url', ({ url }) => safely(url));
    return () => {
        active = false;
        subscription.remove();
    };
};

// The book on this shelf the word was last met in, else the current one.
export const bookForSavedWord = async (wordId, books, currentBookUri) => {
    const shelf = (books ?? []).filter((book) => book?.uri && book.downloaded !== false);
    const row = wordId ? await getVocabRowById(wordId) : null;
    if (row) {
        const contexts = await getVocabContexts(row.word, row.hanja, row.def, 12, row.language ?? 'ko', {
            ownerId: row.owner_id, profileId: row.profile_id,
        });
        for (const context of contexts ?? []) {
            const met = shelf.find((book) => book.uri === context.sourceBookUri);
            if (met) return met;
        }
    }
    return shelf.find((book) => book.uri === currentBookUri) ?? null;
};
