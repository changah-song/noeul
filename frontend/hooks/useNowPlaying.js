import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { findPlayingSong } from '../services/api/playingSong';
import { getNowPlaying, subscribeNowPlaying } from '../services/nowPlaying';

const FINDING = { match: 'finding', switchTo: null, song: null };
const FAILED = { match: 'error', switchTo: null, song: null };
const KEPT = 40;
// A song skipped past isn't looked up.
const SETTLE_MS = 600;

// What was found for each song and language, for as long as the app runs.
const answers = new Map();
const keep = (key, answer) => {
    answers.set(key, answer);
    if (answers.size > KEPT) answers.delete(answers.keys().next().value);
};
export const clearPlayingSongAnswers = () => answers.clear();

/**
 * useNowPlaying — the song a music app is playing and what there is to read
 * of it for someone learning `language`:
 * { supported, access, song, found: { match, switchTo, song }, retry }.
 * `found.match` is 'finding', then 'show', 'switch', 'unsupported', 'none' or
 * 'error'. Nothing is looked up while not `active`.
 */
export default function useNowPlaying({ language, active = true }) {
    const now = useSyncExternalStore(subscribeNowPlaying, getNowPlaying, getNowPlaying);
    const { song } = now;
    const key = song ? `${language}\u0002${song.key}` : null;
    const [result, setResult] = useState({ key: null, answer: FINDING });
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!key || !active || answers.has(key)) return undefined;
        let wanted = true;
        const timer = setTimeout(() => {
            findPlayingSong({ title: song.title, artist: song.artist, duration: song.duration, language })
                .then((answer) => {
                    keep(key, answer);
                    if (wanted) setResult({ key, answer });
                })
                .catch((error) => {
                    console.warn('[useNowPlaying] lookup failed:', error?.message ?? error);
                    if (wanted) setResult({ key, answer: FAILED });
                });
        }, SETTLE_MS);
        return () => {
            wanted = false;
            clearTimeout(timer);
        };
        // The key stands for the song and the language.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, active, attempt]);

    const retry = useCallback(() => {
        setResult({ key: null, answer: FINDING });
        setAttempt((value) => value + 1);
    }, []);

    const found = (key && answers.get(key)) || (result.key === key ? result.answer : FINDING);
    return { ...now, found, retry };
}
