import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

// The phone's answer, asked for once and kept current for everyone: many
// small pieces need it, and one that has just appeared should already know.
let current = false;
let started = false;
const listeners = new Set();

const update = (value) => {
    const next = Boolean(value);
    if (next === current) return;
    current = next;
    listeners.forEach((listener) => listener(next));
};

const start = () => {
    if (started) return;
    started = true;
    AccessibilityInfo.isReduceMotionEnabled?.()?.then?.(update)?.catch?.(() => {});
    AccessibilityInfo.addEventListener?.('reduceMotionChanged', update);
};

/**
 * useReduceMotion — whether the phone asks for reduced motion, kept current
 * while the setting changes.
 */
export default function useReduceMotion() {
    const [reduceMotion, setReduceMotion] = useState(current);

    useEffect(() => {
        start();
        // It may have changed between the first render and now.
        setReduceMotion(current);
        listeners.add(setReduceMotion);
        return () => {
            listeners.delete(setReduceMotion);
        };
    }, []);

    return reduceMotion;
}
