import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useTranslation } from './useTranslation';
import { localizeApiError } from '../i18n/contentStrings';
import { getReaderLevel, viewData } from '../services/Database';
import { roundWords, tierLabelForTheta, wordsForTheta } from '../services/levelSummary';
import { LEARNED_LEVEL } from '../services/savedWordFade';
import { GUEST_OWNER_ID } from '../services/localDataScope';
import {
    ADAPTED_LANGUAGES,
    ADAPTED_MINUTES,
    clearMakeError,
    isMakingReading,
    lastMakeError,
    loadAdaptedState,
    makeAdaptedReading,
    savePick,
    standingIn,
    subscribeAdaptedReadings,
    syncAdaptedStatus,
    todaysReading,
} from '../services/adaptedReadings';
import { topicForDay } from '../services/dailyTopics';

const SAVED_WORDS_SENT = 400;
// The app's own copy of the classics list, read only once it is needed.
const classicsPreview = (language, interfaceLanguage) => {
    const all = require('../assets/data/classic-books/catalog.json')[language];
    return all?.[interfaceLanguage] ?? all?.en ?? [];
};
const RETURNING_WORDS_SENT = 4;
export const TOPIC_MAX_LENGTH = 60;

// The server's day (UTC): the cap and "today's reading" follow it.
const utcDay = () => new Date().toISOString().slice(0, 10);

const timeOf = (value) => {
    const time = new Date(value ?? 0).getTime();
    return Number.isFinite(time) ? time : 0;
};

// What the server needs to write for this reader: their level, their saved
// words (recent first: the words they are still learning) and a few saved
// words due for review, to meet again in the reading.
export const readerInputs = async ({ ownerId, profileId, language }) => {
    const [level, rows] = await Promise.all([
        getReaderLevel({ ownerId, profileId, language }).catch(() => null),
        viewData({ ownerId, profileId, language }).catch(() => []),
    ]);
    const learning = (rows || []).filter((row) => row?.word && row.level !== LEARNED_LEVEL);
    const recent = [...learning].sort((a, b) => timeOf(b.created_at) - timeOf(a.created_at));
    const savedWords = [...new Set(recent.map((row) => row.word))].slice(0, SAVED_WORDS_SENT);
    const now = Date.now();
    const due = learning
        .filter((row) => row.next_review_at && timeOf(row.next_review_at) <= now && row.level !== 'unorganized')
        .sort((a, b) => timeOf(a.next_review_at) - timeOf(b.next_review_at));
    const returningWords = [...new Set((due.length ? due : recent).map((row) => row.word))].slice(0, RETURNING_WORDS_SENT);
    const inputs = { language, levelLabel: '', savedWords, returningWords };
    if (!Number.isFinite(level?.theta) || !level?.hasRow) return inputs;
    // In Korean and English the server works from the level itself, for its word
    // checker, and the number of words known, for its instructions.
    if (language !== 'zh') {
        return { ...inputs, level: level.theta, knownWords: roundWords(wordsForTheta(language, level.theta)) };
    }
    return { ...inputs, levelLabel: tierLabelForTheta(language, level.theta) || '' };
};

// A typed topic the way the server keeps it.
const tidyTopic = (value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, TOPIC_MAX_LENGTH);

/**
 * useDailyReads — Home's daily reads: today's episode of the classic the reader
 * picked, and an article on a topic: the day's in a category they pick, or one
 * they type. Each is written for their level by the server
 * (services/adaptedReadings.js). Null for a language without them. Making a
 * reading takes up to a minute; it keeps running if the reader leaves Home.
 *
 * Anyone can pick. `access` says whether the pick can be made: 'on', 'signIn'
 * without an account, 'off' when the server hasn't turned it on for theirs, and
 * null until it has answered.
 *
 * `classic` and `article` are each { reading, making, error, canMake, make,
 * picked, canSwitch, changedToday }: `picked` is false until there is a classic
 * or topic to make. Either can be changed once a day, made or not, until it is
 * read. A category stays picked from day to day, a typed topic doesn't. A
 * classic's next episode opens when this one is read to the end
 * (`isReadingFinished`, by address), a day later at the soonest. `classic` is null
 * in a language with no retold classics.
 */
const useDailyReads = ({ ownerId, profileId, language, isReadingFinished = () => false }) => {
    const { language: interfaceLanguage } = useTranslation();
    const scope = useMemo(() => ({ ownerId, profileId, language }), [ownerId, profileId, language]);
    const scopeRef = useRef(scope);
    scopeRef.current = scope;
    const [state, setState] = useState(null);
    const [status, setStatus] = useState(null);
    const [, setTick] = useState(0);

    const reload = useCallback(async () => {
        const next = await loadAdaptedState(scope);
        if (scopeRef.current === scope) setState(next);
    }, [scope]);

    useEffect(() => {
        let active = true;
        setStatus(null);
        // Another language's readings and picks don't carry over.
        setState(null);
        if (!ADAPTED_LANGUAGES.includes(language)) return undefined;
        reload();
        syncAdaptedStatus(scope)
            .then((next) => {
                if (active) setStatus(next);
                reload();
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [scope, reload, language]);

    useEffect(() => subscribeAdaptedReadings(() => {
        setTick((value) => value + 1);
        reload();
    }), [reload]);

    const pick = useCallback((kind, value) => {
        clearMakeError(language, kind);
        // Shown at once, then kept.
        setState((current) => (current ? { ...current, ...value } : current));
        return savePick(scope, value);
    }, [language, scope]);

    // Until the server answers, and offline, what this device last knew: the
    // carousel then opens as it will stay.
    const known = status || state?.lastStatus;
    const isGuest = !ownerId || ownerId === GUEST_OWNER_ID;
    const access = known?.enabled ? 'on' : isGuest ? 'signIn' : known ? 'off' : null;
    const classics = known?.enabled ? known.classics ?? [] : classicsPreview(language, interfaceLanguage);
    const day = utcDay();

    if (!state || !ADAPTED_LANGUAGES.includes(language)) {
        return null;
    }

    const made = { classic: todaysReading(state, 'classic', day), article: todaysReading(state, 'article', day) };
    const standing = (bookId) => standingIn(state, bookId, { day, isFinished: isReadingFinished });
    const classicId = state.classicId || state.readings.find((item) => item.kind === 'classic')?.bookId;
    const selectedBook = classics.find((book) => book.id === classicId) ?? null;
    const topicOf = (category) => topicForDay(language, category, day);
    const kept = state.topicPick;
    const topicPick = kept?.day === day ? kept
        : topicOf(kept?.category) ? { day, category: kept.category, topic: topicOf(kept.category) } : null;
    const current = selectedBook ? standing(selectedBook.id) : { episode: 1, reading: null, finished: false };
    const allRead = Boolean(selectedBook)
        && current.episode + (current.finished ? 1 : 0) > selectedBook.episodes;

    const make = async (kind, params) => {
        clearMakeError(language, kind);
        try {
            const inputs = await readerInputs(scope);
            return await makeAdaptedReading(scope, kind, { ...inputs, minutes: ADAPTED_MINUTES, ...params });
        } catch {
            return null;
        }
    };
    const read = (kind, { reading, picked, canMake, params }) => {
        const error = lastMakeError(language, kind);
        return {
            reading,
            making: isMakingReading(language, kind),
            error: error ? localizeApiError(error, interfaceLanguage) : null,
            canMake: canMake && access === 'on',
            make: () => (canMake && access === 'on' ? make(kind, params) : null),
            picked,
        };
    };
    const classic = read('classic', {
        reading: current.reading,
        picked: Boolean(selectedBook),
        canMake: Boolean(selectedBook) && !allRead && !current.reading,
        params: { bookId: selectedBook?.id, episode: current.episode },
    });
    const changedToday = state.classicChangedOn === day || Boolean(made.classic?.changed);
    const readToday = Boolean(made.classic) && isReadingFinished(made.classic.uri);
    // "Read" on a classic's page: it is the one being followed from now on, and
    // its episode is written if it isn't yet.
    const startBook = (id) => {
        const changes = Boolean(selectedBook) && selectedBook.id !== id;
        if (classic.making || (changes && (changedToday || readToday))) return;
        if (state.classicId !== id) pick('classic', { classicId: id, ...(changes ? { classicChangedOn: day } : null) });
        const { episode, reading } = standing(id);
        const episodes = classics.find((book) => book.id === id)?.episodes ?? 0;
        if (access === 'on' && !reading && episode <= episodes) make('classic', { bookId: id, episode });
    };
    const article = read('article', {
        reading: made.article && (!topicPick || made.article.topic === topicPick.topic) ? made.article : null,
        picked: Boolean(topicPick || made.article),
        canMake: Boolean(topicPick),
        params: { topic: topicPick?.topic },
    });
    const topicChangedToday = state.topicChangedOn === day || Boolean(made.article?.changed);
    const canSwitchTopic = article.picked && !article.making && !topicChangedToday
        && !(made.article && isReadingFinished(made.article.uri));
    // "Read" on the articles' page, with a { category } or the reader's own { topic }.
    const startTopic = ({ category = null, topic: own = '' }) => {
        const topic = category ? topicOf(category) : tidyTopic(own);
        if (!topic || article.making) return;
        const changes = article.picked && topic !== (topicPick ?? made.article).topic;
        if (changes && !canSwitchTopic) return;
        if (changes || !topicPick) {
            pick('article', { topicPick: { day, category, topic }, ...(changes ? { topicChangedOn: day } : null) });
        }
        if (access === 'on' && made.article?.topic !== topic) make('article', { topic });
    };

    return {
        language,
        access,
        classics,
        selectedBook,
        startBook,
        // The episode the reader is on, in any of the classics.
        episodeOf: (id) => standing(id).episode,
        episode: current.episode,
        allRead,
        topicPick,
        // Today's topic in a category.
        topicOf,
        startTopic,
        classic: classics.length ? {
            ...classic,
            canSwitch: classic.picked && classics.length > 1 && !classic.making && !changedToday && !readToday,
            changedToday,
        } : null,
        article: {
            ...article,
            canSwitch: canSwitchTopic,
            changedToday: topicChangedToday,
        },
    };
};

export default useDailyReads;
