import { useEffect, useState } from 'react';
import { knownWordsKey, knownWordsSnapshot, loadKnownWords, onKnownWordsChanged } from '../services/knownWords';

/**
 * useKnownWords — the words the reader marked "I know this word" for an owner
 * and language (services/knownWords.js), kept current as words are marked,
 * unmarked or pulled from the account. Returns { stems, marked, count }:
 * stems is stem → when (Map), marked is stem → epoch ms for marks made while
 * the app has been open.
 */
const useKnownWords = ({ ownerId, language }) => {
    const key = knownWordsKey(ownerId, language);
    const [snapshot, setSnapshot] = useState(() => knownWordsSnapshot(ownerId, language));

    useEffect(() => {
        let active = true;
        const refresh = () => {
            if (!active) return;
            const next = knownWordsSnapshot(ownerId, language);
            // Same maps: keep the old snapshot, so nothing re-renders.
            setSnapshot((prev) => (
                prev.stems === next.stems && prev.marked === next.marked && prev.loaded === next.loaded ? prev : next
            ));
        };
        refresh();
        const unsubscribe = onKnownWordsChanged((detail) => {
            if (detail?.key === key) refresh();
        });
        loadKnownWords({ ownerId, language });
        return () => {
            active = false;
            unsubscribe();
        };
        // `key` covers ownerId and language.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    return { stems: snapshot.stems, marked: snapshot.marked, count: snapshot.stems.size, version: snapshot.version };
};

export default useKnownWords;
