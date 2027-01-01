import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useTranslation } from './useTranslation';
import { localizeApiError } from '../i18n/contentStrings';
import { getReaderLevel, viewData } from '../services/Database';
import { roundWords, tierLabelForTheta, wordsForTheta } from '../services/levelSummary';
import { LEARNED_LEVEL } from '../services/savedWordFade';
import {
    ADAPTED_LANGUAGES,
    clearMakeError,
    isMakingReading,
    lastMakeError,
    loadAdaptedState,
    makeAdaptedReading,
    nextEpisodeFor,
    setAdaptedMinutes,
    subscribeAdaptedReadings,
    syncAdaptedStatus,
    todaysReading,
} from '../services/adaptedReadings';

const SAVED_WORDS_SENT = 400;
const RETURNING_WORDS_SENT = 4;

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

/**
 * useDailyReads — Home's daily reads: today's episode of a classic and an
 * article on a topic the reader picks, each written for their level by the
 * server (services/adaptedReadings.js). Null unless the server has the feature
 * on for this account. Making a reading takes up to a minute; it keeps running
 * if the reader leaves Home.
 *
 * `classic` and `article` are { reading, making, error, canMake, make }.
 */
const useDailyReads = ({ ownerId, profileId, language }) => {
    const { language: interfaceLanguage } = useTranslation();
    const scope = useMemo(() => ({ ownerId, profileId, language }), [ownerId, profileId, language]);
    const scopeRef = useRef(scope);
    scopeRef.current = scope;
    const [state, setState] = useState(null);
    const [status, setStatus] = useState(null);
    const [bookId, setBookId] = useState(null);
    const [topic, setTopic] = useState('');
    const [, setTick] = useState(0);

    const reload = useCallback(async () => {
        const next = await loadAdaptedState(scope);
        if (scopeRef.current === scope) setState(next);
    }, [scope]);

    useEffect(() => {
        let active = true;
        setStatus(null);
        // Another language's readings, book and topic don't carry over.
        setState(null);
        setBookId(null);
        setTopic('');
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

    // Until the server answers, and offline, what this device last knew: the
    // carousel then opens as it will stay.
    const known = status || state?.lastStatus;
    const classics = known?.classics ?? [];
    const day = utcDay();
    const latestClassic = state?.readings?.find((item) => item.kind === 'classic');
    const selectedBook = classics.find((book) => book.id === (bookId || latestClassic?.bookId)) || classics[0];

    if (!known?.enabled || !state || !ADAPTED_LANGUAGES.includes(language)) {
        return null;
    }

    const episode = selectedBook ? nextEpisodeFor(state, selectedBook.id) : 1;
    const allRead = Boolean(selectedBook) && episode > selectedBook.episodes;
    const wanted = topic.trim();

    const make = async (kind, params) => {
        clearMakeError(language, kind);
        try {
            const inputs = await readerInputs(scope);
            const meta = await makeAdaptedReading(scope, kind, { ...inputs, minutes: state.minutes, ...params });
            if (kind === 'article') setTopic('');
            return meta;
        } catch {
            return null;
        }
    };
    const read = (kind, canMake, params) => {
        const error = lastMakeError(language, kind);
        return {
            reading: todaysReading(state, kind, day),
            making: isMakingReading(language, kind),
            error: error ? localizeApiError(error, interfaceLanguage) : null,
            canMake,
            make: () => (canMake ? make(kind, params) : null),
        };
    };

    return {
        language,
        minutes: state.minutes,
        setMinutes: (value) => setAdaptedMinutes(scope, value).then(reload),
        classics,
        selectedBook,
        pickBook: setBookId,
        episode,
        allRead,
        topic,
        setTopic,
        classic: read('classic', Boolean(selectedBook) && !allRead, { bookId: selectedBook?.id, episode }),
        article: read('article', Boolean(wanted), { topic: wanted }),
    };
};

export default useDailyReads;
