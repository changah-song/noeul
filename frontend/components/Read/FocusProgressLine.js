import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { PAGE_SCRUBBER_LINE } from './PageScrubber';

// How long the line stays after a step before it fades.
const HOLD_MS = 1400;
const FADE_IN_MS = 160;
const FADE_OUT_MS = 600;
const THUMB = 8;

const clamp01 = (value) => Math.min(Math.max(Number(value) || 0, 0), 1);

/**
 * FocusProgressLine — focus mode reads with the controls hidden, and the
 * scrubber's line went with them, so a reader stepping through sentences
 * lost sight of how far through the book they were. On every sentence step
 * the line shows through on its own, exactly where the scrubber draws it (no
 * bar, no buttons, nothing to touch), slides to the new place, and fades once
 * the reader settles.
 *
 * `subscribe` pushes the focus info ({ index, count, total }) on every step;
 * `progressFor(info)` turns it into 0..1 through the book. Updates go to this
 * component only, so stepping never re-renders the reader. `active`: focus
 * mode with the controls hidden; when the scrubber itself is up, or the
 * listen bar is, this stays out of the way.
 */
const FocusProgressLine = ({ subscribe, progressFor, active, bottomInset = 0, colors, reduceMotion = false }) => {
    const [progress, setProgress] = useState(null);
    const opacity = useRef(new Animated.Value(0)).current;
    const lastIndexRef = useRef(null);
    const holdRef = useRef(null);
    const activeRef = useRef(active);
    activeRef.current = active;
    const progressForRef = useRef(progressFor);
    progressForRef.current = progressFor;

    useEffect(() => () => clearTimeout(holdRef.current), []);

    // The controls came back (or listening took over): the line goes at once,
    // and the next step that hides them starts afresh.
    useEffect(() => {
        if (active) return;
        clearTimeout(holdRef.current);
        opacity.stopAnimation();
        opacity.setValue(0);
        lastIndexRef.current = null;
    }, [active, opacity]);

    useEffect(() => subscribe((info) => {
        const index = Number.isInteger(info?.index) ? info.index : null;
        const changed = index !== null && lastIndexRef.current !== null && index !== lastIndexRef.current;
        lastIndexRef.current = index;
        if (!activeRef.current || !changed) return;
        const next = progressForRef.current?.(info);
        if (typeof next !== 'number' || !Number.isFinite(next)) return;
        setProgress(clamp01(next));
        clearTimeout(holdRef.current);
        opacity.stopAnimation();
        Animated.timing(opacity, {
            toValue: 1,
            duration: reduceMotion ? 0 : FADE_IN_MS,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
        }).start();
        holdRef.current = setTimeout(() => {
            Animated.timing(opacity, {
                toValue: 0,
                duration: reduceMotion ? 0 : FADE_OUT_MS,
                easing: Easing.in(Easing.quad),
                useNativeDriver: true,
            }).start();
        }, HOLD_MS);
    }), [subscribe, opacity, reduceMotion]);

    if (progress === null) return null;
    const percent = `${progress * 100}%`;
    return (
        <Animated.View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={[
                styles.layer,
                {
                    bottom: bottomInset + PAGE_SCRUBBER_LINE.bottom,
                    left: PAGE_SCRUBBER_LINE.left,
                    right: PAGE_SCRUBBER_LINE.right,
                    opacity,
                },
            ]}
        >
            <View style={[styles.track, { backgroundColor: colors.readerHairline }]} />
            <View style={[styles.fill, { width: percent, backgroundColor: colors.readerBodyInk }]} />
            <View
                style={[
                    styles.thumb,
                    { left: percent, marginLeft: -THUMB / 2, backgroundColor: colors.readerBodyInk },
                ]}
            />
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    layer: {
        position: 'absolute',
        height: 2,
        zIndex: 11,
    },
    track: {
        ...StyleSheet.absoluteFillObject,
        borderRadius: 1,
    },
    fill: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        borderRadius: 1,
    },
    thumb: {
        position: 'absolute',
        top: 1 - THUMB / 2,
        width: THUMB,
        height: THUMB,
        borderRadius: THUMB / 2,
    },
});

export default memo(FocusProgressLine);
