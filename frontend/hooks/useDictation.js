import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated } from 'react-native';
import {
    canDictate,
    cancelDictation,
    onDictation,
    requestDictationPermission,
    startDictation,
    stopDictation,
} from '../modules/note-dictation/src';

/**
 * useDictation — speech into text through the phone's own recogniser, one
 * stretch at a time: it stops by itself after a pause. `onText(text)` gets
 * everything said in this stretch so far, again and again as it firms up.
 * `level` (0 → 1) is how loud the voice is. `error`: 'permission' |
 * 'network' | 'language' | 'failed', or null.
 */
export default function useDictation(onText) {
    const [available] = useState(canDictate);
    const [listening, setListening] = useState(false);
    const [error, setError] = useState(null);
    const level = useRef(new Animated.Value(0)).current;
    const onTextRef = useRef(onText);
    onTextRef.current = onText;
    // Each start and cancel is a new turn: a permission answered late, or the
    // last words of a stretch let go, don't count for the next.
    const turnRef = useRef(0);
    const activeRef = useRef(false);

    useEffect(() => {
        if (!available) return undefined;
        const subscription = onDictation((event) => {
            if (!activeRef.current) return;
            if (event.type === 'partial' || event.type === 'final') {
                onTextRef.current?.(event.text);
            } else if (event.type === 'level') {
                Animated.timing(level, { toValue: event.level, duration: 90, useNativeDriver: true }).start();
            } else if (event.type === 'end' || event.type === 'error') {
                activeRef.current = false;
                setListening(false);
                level.setValue(0);
                if (event.type === 'error') setError(event.reason);
            }
        });
        return () => {
            subscription.remove();
            turnRef.current += 1;
            if (activeRef.current) cancelDictation();
            activeRef.current = false;
        };
    }, [available, level]);

    const start = useCallback(async (locale) => {
        turnRef.current += 1;
        const turn = turnRef.current;
        setError(null);
        const allowed = await requestDictationPermission();
        if (turn !== turnRef.current) return;
        if (!allowed) {
            setError('permission');
            return;
        }
        activeRef.current = true;
        setListening(true);
        try {
            await startDictation(locale);
        } catch {
            if (turn !== turnRef.current) return;
            activeRef.current = false;
            setListening(false);
            setError('failed');
        }
    }, []);

    // Ends the stretch; its last words still arrive.
    const stop = useCallback(() => {
        stopDictation();
    }, []);

    // Ends it at once; nothing more arrives.
    const cancel = useCallback(() => {
        turnRef.current += 1;
        if (!activeRef.current) return;
        activeRef.current = false;
        setListening(false);
        level.setValue(0);
        cancelDictation();
    }, [level]);

    return { available, listening, error, level, start, stop, cancel };
}
