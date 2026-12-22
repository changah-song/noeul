import { useCallback, useEffect, useRef, useState } from 'react';
import { hasSavedWords } from '../services/Database';
import {
    nudgeAfterLookup,
    nudgeAfterSave,
    readReaderGuideSkipped,
    readSaveNudge,
    writeSaveNudge,
} from '../services/saveNudge';

/**
 * The save nudge for the lookup panel (services/saveNudge.js). Each new word
 * the panel opens unsaved counts as a lookup; `noteSaved` ends the nudges for
 * good. Returns { show: 'coach' | 'card' | null, count, noteSaved,
 * showCoach, dismiss }.
 */
export const useSaveNudge = ({ ownerId, word, isSaved }) => {
    const [view, setView] = useState({ show: null, count: 0 });
    const stateRef = useRef(null);
    const loadRef = useRef(null);
    const ownerRef = useRef(ownerId);
    const isSavedRef = useRef(isSaved);
    isSavedRef.current = isSaved;

    const load = useCallback(() => {
        if (stateRef.current && ownerRef.current === ownerId) return Promise.resolve(stateRef.current);
        if (loadRef.current && ownerRef.current === ownerId) return loadRef.current;
        ownerRef.current = ownerId;
        loadRef.current = (async () => {
            let state = await readSaveNudge(ownerId);
            // A reader who saved words before this existed needs no nudge.
            let saved = false;
            try {
                saved = await hasSavedWords({ ownerId });
            } catch {
                saved = false;
            }
            if (!state.everSaved && saved) {
                state = nudgeAfterSave(state);
                writeSaveNudge(ownerId, state);
            }
            const guideSkipped = await readReaderGuideSkipped();
            stateRef.current = state;
            return { ...state, guideSkipped };
        })();
        return loadRef.current;
    }, [ownerId]);

    useEffect(() => {
        stateRef.current = null;
        loadRef.current = null;
        setView({ show: null, count: 0 });
    }, [ownerId]);

    useEffect(() => {
        setView({ show: null, count: 0 });
        if (!word || isSavedRef.current?.(word)) return undefined;
        let active = true;
        (async () => {
            const loaded = await load();
            if (!active) return;
            const guideSkipped = loaded.guideSkipped ?? await readReaderGuideSkipped();
            const result = nudgeAfterLookup(stateRef.current || loaded, { guideSkipped });
            stateRef.current = result.state;
            writeSaveNudge(ownerId, result.state);
            if (active && result.show) setView({ show: result.show, count: result.count });
        })().catch(() => {});
        return () => {
            active = false;
        };
    }, [word, ownerId, load]);

    const noteSaved = useCallback(() => {
        setView({ show: null, count: 0 });
        if (stateRef.current?.everSaved) return;
        const next = nudgeAfterSave(stateRef.current);
        stateRef.current = next;
        writeSaveNudge(ownerId, next);
    }, [ownerId]);

    const showCoach = useCallback(() => setView((current) => ({ ...current, show: 'coach' })), []);
    const dismiss = useCallback(() => setView({ show: null, count: 0 }), []);

    return { ...view, noteSaved, showCoach, dismiss };
};
