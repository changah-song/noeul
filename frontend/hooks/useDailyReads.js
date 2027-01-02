import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import CLASSICS_PREVIEW from '../assets/data/classic-books/catalog.json';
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
    nextEpisodeFor,
    savePick,
    subscribeAdaptedReadings,
    syncAdaptedStatus,
    todaysReading,
} from '../services/adaptedReadings';
import { TOPIC_CATEGORIES, topicForDay } from '../services/dailyTopics';

const SAVED_WORDS_SENT = 400;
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
    // Korean levels are a number of words, not a label: the server gets the
    // level itself, for its word checker, and the words for its instructions.
    if (language === 'ko') {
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
 * picked, canSwitch, usesChange }: `picked` is false until there is a classic or
 * topic to make; once today's is made, another can take its place once
 * (`usesChange`), after which `canSwitch` is false until tomorrow. `classic` is
 * null in a language with no retold classics.
 */
const useDailyReads = ({ ownerId, profileId, language }) => {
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
    const preview = CLASSICS_PREVIEW[language]?.[interfaceLanguage] ?? CLASSICS_PREVIEW[language]?.en ?? [];
    const classics = known?.enabled ? known.classics ?? [] : preview;
    const day = utcDay();

    if (!state || !ADAPTED_LANGUAGES.includes(language)) {
        return null;
    }

    const made = { classic: todaysReading(state, 'classic', day), article: todaysReading(state, 'article', day) };
    const classicId = state.classicId || state.readings.find((item) => item.kind === 'classic')?.bookId;
    const selectedBook = classics.find((book) => book.id === classicId) ?? null;
    const topicPick = state.topicPick?.day === day ? state.topicPick : null;
    const episode = selectedBook ? nextEpisodeFor(state, selectedBook.id) : 1;
    const allRead = Boolean(selectedBook) && episode > selectedBook.episodes;

    const make = async (kind, params) => {
        clearMakeError(language, kind);
        try {
            const inputs = await readerInputs(scope);
            return await makeAdaptedReading(scope, kind, { ...inputs, minutes: ADAPTED_MINUTES, ...params });
        } catch {
            return null;
        }
    };
    const read = (kind, { isPicked, choices, picked, canMake, params }) => {
        const error = lastMakeError(language, kind);
        const making = isMakingReading(language, kind);
        const today = made[kind];
        return {
            reading: today && isPicked(today) ? today : null,
            making,
            error: error ? localizeApiError(error, interfaceLanguage) : null,
            canMake: canMake && access === 'on',
            make: () => (canMake && access === 'on' ? make(kind, params) : null),
            picked,
            canSwitch: picked && choices > 1 && !making && !today?.changed,
            usesChange: Boolean(today),
        };
    };

    return {
        language,
        access,
        classics,
        selectedBook,
        pickBook: (id) => pick('classic', { classicId: id }),
        episode,
        allRead,
        topicPick,
        pickCategory: (category) => pick('article', {
            topicPick: { day, category, topic: topicForDay(language, category, day) },
        }),
        pickTopic: (value) => {
            const topic = tidyTopic(value);
            return topic ? pick('article', { topicPick: { day, category: null, topic } }) : null;
        },
        classic: classics.length ? read('classic', {
            isPicked: (today) => !selectedBook || today.bookId === selectedBook.id,
            choices: classics.length,
            picked: Boolean(selectedBook),
            canMake: Boolean(selectedBook) && !allRead,
            params: { bookId: selectedBook?.id, episode },
        }) : null,
        article: read('article', {
            isPicked: (today) => !topicPick || today.topic === topicPick.topic,
            choices: TOPIC_CATEGORIES.length,
            picked: Boolean(topicPick || made.article),
            canMake: Boolean(topicPick),
            params: { topic: topicPick?.topic },
        }),
    };
};

export default useDailyReads;
