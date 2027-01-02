import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import useReduceMotion from '../../hooks/useReduceMotion';

const SCATTER_MS = 450;
// One round of the clock every swarm turns by, a whole number of times.
const CLOCK_MS = 16000;
const SWARMS = 18;
const DRIFT = 3.5;
const DOTS_PER_POINT = 1.3;
const MOST_DOTS = 220;
const STEPS = Array.from({ length: 17 }, (_, index) => index / 16);
const RTL = /^[^A-Za-zÀ-ɏ]*[֐-ࣿ]/;

// The same dots every time for the same place, so a redraw doesn't shuffle them.
const scattered = (seed) => {
    const value = Math.sin(seed * 127.1) * 43758.5453;
    return value - Math.floor(value);
};

/**
 * Which part of each drawn line is hidden. `lines` is a Text's onTextLayout,
 * `ranges` are [start, end) in `text`. `through` is the line up to the end of
 * the hidden part, which ends in a letter: the width of a text that ends in a
 * space isn't measured the same way everywhere.
 */
export const hiddenParts = (text, ranges, lines) => {
    const parts = [];
    let from = 0;
    (lines ?? []).forEach((line) => {
        const shown = String(line?.text ?? '').trim();
        const start = shown ? text.indexOf(shown, from) : -1;
        if (start < 0) return;
        const end = start + shown.length;
        from = end;
        ranges.forEach(([rangeStart, rangeEnd]) => {
            const words = text.slice(Math.max(start, rangeStart), Math.min(end, rangeEnd)).trim();
            if (rangeEnd <= start || rangeStart >= end || !words) return;
            const at = text.indexOf(words, Math.max(start, rangeStart));
            parts.push({ line, words, through: text.slice(start, at + words.length), rtl: RTL.test(shown) });
        });
    });
    return parts;
};

const Dots = ({ width, height, seed, color, clock, out }) => {
    const swarms = useMemo(() => {
        const made = Array.from({ length: SWARMS }, () => []);
        const count = Math.min(MOST_DOTS, Math.round(width * DOTS_PER_POINT));
        for (let index = 0; index < count; index += 1) {
            const size = 0.9 + scattered(index * 5.1 + seed) * 0.9;
            made[index % SWARMS].push({
                position: 'absolute',
                left: scattered(index + seed * 31) * (width - size),
                top: scattered(index * 2.3 + seed * 7) * (height - size),
                width: size,
                height: size,
                opacity: 0.55 + scattered(index * 3.7 + seed) * 0.45,
                backgroundColor: color,
            });
        }
        return made.filter((dots) => dots.length > 0);
    }, [color, height, seed, width]);

    const moves = useMemo(() => swarms.map((_, index) => {
        const phase = scattered(index * 1.9 + seed) * Math.PI * 2;
        const turns = (2 + (index % 3)) * (index % 2 ? 1 : -1);
        const along = (shape) => clock.interpolate({ inputRange: STEPS, outputRange: STEPS.map(shape) });
        // Away in every direction, flatter than wide, like the word itself.
        const angle = ((index + scattered(index + seed)) / SWARMS) * Math.PI * 2;
        const far = 14 + scattered(index * 4.3 + seed) * 20;
        const away = (distance) => out.interpolate({ inputRange: [0, 1], outputRange: [0, distance] });
        return {
            opacity: along((step) => 0.65 + 0.35 * Math.sin(step * Math.PI * 2 * (turns + 1) + phase)),
            transform: [
                { translateX: Animated.add(along((step) => DRIFT * Math.cos(step * Math.PI * 2 * turns + phase)), away(Math.cos(angle) * far * 1.4)) },
                { translateY: Animated.add(along((step) => DRIFT * 0.6 * Math.sin(step * Math.PI * 2 * turns + phase)), away(Math.sin(angle) * far * 0.7)) },
            ],
        };
    }), [clock, out, seed, swarms]);

    return swarms.map((dots, index) => (
        <Animated.View key={index} style={[StyleSheet.absoluteFill, moves[index]]}>
            {dots.map((style, dot) => <View key={dot} style={style} />)}
        </Animated.View>
    ));
};

/**
 * HiddenWords — fine dust where the hidden words of a text are, always
 * drifting; it scatters when `hidden` turns false. Lay it over the Text, whose
 * hidden words are drawn transparent, in the same parent. Nested text has no
 * layout of its own, so each part is measured by two copies of it out of sight.
 */
const HiddenWords = ({ text, ranges, lines, hidden, textStyle, allowFontScaling, color }) => {
    const reduceMotion = useReduceMotion();
    const clock = useRef(new Animated.Value(0)).current;
    const out = useRef(new Animated.Value(hidden ? 0 : 1)).current;
    const [gone, setGone] = useState(!hidden);

    useEffect(() => {
        if (hidden) {
            out.setValue(0);
            setGone(false);
            return undefined;
        }
        const scatter = Animated.timing(out, {
            toValue: 1,
            duration: reduceMotion ? 0 : SCATTER_MS,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
        });
        scatter.start(({ finished }) => { if (finished) setGone(true); });
        return () => scatter.stop();
    }, [hidden, out, reduceMotion]);

    useEffect(() => {
        if (gone || reduceMotion) return undefined;
        clock.setValue(0);
        const loop = Animated.loop(Animated.timing(clock, {
            toValue: 1,
            duration: CLOCK_MS,
            easing: Easing.linear,
            useNativeDriver: true,
        }));
        loop.start();
        return () => loop.stop();
    }, [clock, gone, reduceMotion]);

    const parts = useMemo(() => hiddenParts(text, ranges, lines), [lines, ranges, text]);
    const [widths, setWidths] = useState({});
    const measure = useCallback((copy, event) => {
        const width = event.nativeEvent.lines?.[0]?.width;
        if (width > 0) setWidths((known) => (known[copy] === width ? known : { ...known, [copy]: width }));
    }, []);
    const fade = useMemo(() => out.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), [out]);

    if (gone) return null;
    const height = Math.round((textStyle.fontSize ?? 16) * 1.2);
    const copies = [...new Set(parts.flatMap(({ words, through }) => [words, through]))];
    return (
        <View
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
        >
            <View style={styles.measure}>
                {copies.map((copy) => (
                    <Text
                        key={copy}
                        style={textStyle}
                        allowFontScaling={allowFontScaling}
                        onTextLayout={(event) => measure(copy, event)}
                    >
                        {copy}
                    </Text>
                ))}
            </View>
            {parts.map(({ line, words, through, rtl }, index) => {
                const width = widths[words];
                const reach = widths[through];
                if (!width || !reach) return null;
                return (
                    <Animated.View
                        key={index}
                        style={{
                            position: 'absolute',
                            left: rtl ? line.x + line.width - reach : line.x + reach - width,
                            top: line.y + (line.height - height) / 2,
                            width,
                            height,
                            opacity: fade,
                        }}
                    >
                        <Dots width={width} height={height} seed={index + 1} color={color} clock={clock} out={out} />
                    </Animated.View>
                );
            })}
        </View>
    );
};

const styles = StyleSheet.create({
    // Wide enough that no copy wraps.
    measure: {
        position: 'absolute',
        top: 0,
        left: 0,
        width: 4000,
        alignItems: 'flex-start',
        opacity: 0,
    },
});

export default HiddenWords;
