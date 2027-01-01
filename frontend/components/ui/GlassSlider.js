import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import useReduceMotion from '../../hooks/useReduceMotion';

const THUMB = 38;
const RADIUS = THUMB / 2;
const BAR = 6;
// How much larger the bar looks through the glass.
const ZOOM = 1.9;
// At rest, the glass holds a dot of the shade picked instead of the bar.
const DOT = 16;
// Held, the circle swells a little under the finger.
const HELD_SCALE = 1.22;
const SPRING = { stiffness: 380, damping: 24, mass: 0.8, useNativeDriver: true };
// A quick drag crosses several steps at once: no more ticks than can be felt.
const TICK_GAP_MS = 35;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const toStep = (value, step) => Math.round(value / step) * step;

const channels = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
// Shades in between, for the large bar: seen close, the bar's own steps show.
const blend = (shades) => shades.flatMap((shade, index) => {
    const next = shades[index + 1];
    if (!next || !/^#[0-9a-f]{6}$/i.test(shade) || !/^#[0-9a-f]{6}$/i.test(next)) return [shade];
    const from = channels(shade);
    const to = channels(next);
    return [0, 0.25, 0.5, 0.75].map((part) => (
        `rgb(${from.map((value, at) => Math.round(value + (to[at] - value) * part)).join(', ')})`
    ));
});

const Bar = ({ shades, height, style }) => (
    // Faded as one piece, or the steps' overlaps would show in the glow.
    <View needsOffscreenAlphaCompositing style={[styles.bar, { height, borderRadius: height / 2 }, style]}>
        {shades.map((color, index) => (
            // eslint-disable-next-line react/no-array-index-key
            <View key={index} style={[styles.shade, { backgroundColor: color }]} />
        ))}
    </View>
);

/**
 * GlassSlider — a bar of colour with a circle of clear glass to drag along it.
 * While it is held, the bar shows through the circle, larger, so the shade
 * under it is the one being picked; let go, that draws in to a dot. `value` is 0–1; `onSlidingComplete` gets where it was let go,
 * to the nearest `step`.
 *
 * What is in the circle is a second, larger bar that slides the other way, so
 * it needs no native glass and looks the same on every phone. `backdrop` is
 * the colour the slider lies on.
 */
const GlassSlider = ({ value, onSlidingComplete, shades, backdrop, rim, edge, step = 0.05, accessibilityLabel }) => {
    const reduceMotion = useReduceMotion();
    const [width, setWidth] = useState(0);
    // The circle's centre stays on the bar at both ends.
    const reach = Math.max(1, width - THUMB);
    const x = useRef(new Animated.Value(0)).current;
    const held = useRef(new Animated.Value(0)).current;
    const drag = useRef({ active: false, from: 0, at: 0, step: 0, tickedAt: 0, placed: false }).current;
    const live = useRef({});
    live.current = { reach, step, value, onSlidingComplete, reduceMotion };

    // Follows the setting, except under a finger.
    useEffect(() => {
        if (width === 0 || drag.active) return;
        const at = clamp(value, 0, 1) * reach;
        // Just let go there, and still settling.
        if (Math.abs(at - drag.at) < 0.5 && drag.placed) return;
        drag.placed = true;
        drag.at = at;
        x.setValue(at);
    }, [drag, reach, value, width, x]);

    const pan = useMemo(() => {
        const moveTo = (position) => {
            const { reach: end, step: size } = live.current;
            drag.at = clamp(position, 0, end);
            x.setValue(drag.at);
            const step = Math.round(drag.at / end / size);
            const now = Date.now();
            if (step !== drag.step && now - drag.tickedAt >= TICK_GAP_MS) {
                drag.tickedAt = now;
                Haptics.selectionAsync().catch(() => {});
            }
            drag.step = step;
        };
        const hold = (toValue) => {
            if (live.current.reduceMotion) held.setValue(0);
            else Animated.spring(held, { toValue, ...SPRING }).start();
        };
        const letGo = () => {
            const { reach: end, step: size, onSlidingComplete: done } = live.current;
            drag.active = false;
            const next = clamp(toStep(drag.at / end, size), 0, 1);
            drag.at = next * end;
            Animated.spring(x, { toValue: drag.at, ...SPRING }).start();
            hold(0);
            done?.(Number(next.toFixed(4)));
        };
        return PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: () => true,
            // Not given up to the pop-up's own scrolling half way.
            onPanResponderTerminationRequest: () => false,
            onPanResponderGrant: (event) => {
                x.stopAnimation();
                drag.active = true;
                drag.step = Math.round(drag.at / live.current.reach / live.current.step);
                const touch = event.nativeEvent.locationX - RADIUS;
                // On the circle it is picked up where it is; on the bar it comes.
                if (Math.abs(touch - drag.at) > RADIUS + 6) moveTo(touch);
                drag.from = drag.at;
                hold(1);
            },
            onPanResponderMove: (_event, gesture) => moveTo(drag.from + gesture.dx),
            onPanResponderRelease: letGo,
            onPanResponderTerminate: letGo,
        });
    }, [drag, held, x]);

    const smooth = useMemo(() => blend(shades), [shades]);
    const nudge = (by) => onSlidingComplete?.(Number(clamp(toStep(value + by, step), 0, 1).toFixed(4)));
    const range = { inputRange: [0, reach], extrapolate: 'clamp' };
    // The point of the large bar under the circle's centre stays at its centre.
    const seenThrough = x.interpolate({
        ...range,
        outputRange: [RADIUS - RADIUS * ZOOM, RADIUS - (reach + RADIUS) * ZOOM],
    });
    const seen = { width: width * ZOOM, transform: [{ translateX: seenThrough }] };
    const whileHeld = { inputRange: [0, 1], extrapolate: 'clamp' };
    const barOpacity = held.interpolate({ ...whileHeld, outputRange: [0, 1] });
    const dotScale = held.interpolate({ ...whileHeld, outputRange: [1, (BAR * ZOOM) / DOT] });

    return (
        <View
            {...pan.panHandlers}
            onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
            style={styles.slider}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={accessibilityLabel}
            accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(event) => nudge(event.nativeEvent.actionName === 'increment' ? step : -step)}
        >
            {/* Touches are measured on the slider itself. */}
            <View pointerEvents="none" style={styles.layer}>
                <Bar shades={shades} height={BAR} />
                {width > 0 ? (
                    <Animated.View
                        style={[styles.thumb, {
                            backgroundColor: backdrop,
                            transform: [
                                { translateX: x },
                                { scale: held.interpolate({ inputRange: [0, 1], outputRange: [1, HELD_SCALE] }) },
                            ],
                        }]}
                    >
                        <View style={styles.lens}>
                            {/* Its colour spreads through the glass. */}
                            <Animated.View style={[styles.seen, seen]}>
                                <Bar shades={smooth} height={THUMB} style={styles.glow} />
                            </Animated.View>
                            {/* The dot is a round window on the same large bar,
                                so the two are one colour and melt together. */}
                            <Animated.View style={[styles.dot, { transform: [{ scale: dotScale }] }]}>
                                <View style={styles.dotView}>
                                    <Animated.View style={[styles.seen, seen]}>
                                        <Bar shades={smooth} height={DOT} style={styles.square} />
                                    </Animated.View>
                                </View>
                            </Animated.View>
                            <Animated.View
                                needsOffscreenAlphaCompositing
                                style={[styles.seenBar, { opacity: barOpacity }]}
                            >
                                <Animated.View style={[styles.seen, seen]}>
                                    <Bar shades={smooth} height={BAR * ZOOM} />
                                </Animated.View>
                            </Animated.View>
                            {/* The glass is thicker towards its edge. */}
                            <View style={[styles.ring, { borderWidth: 6 }]} />
                            <View style={[styles.ring, { borderWidth: 3 }]} />
                        </View>
                        {/* Light along the top of the rim, and the edge itself. */}
                        <View style={[styles.rim, { borderColor: rim }]} />
                        <View style={[styles.glint, { backgroundColor: rim }]} />
                        <View style={[styles.edge, { borderColor: edge }]} />
                    </Animated.View>
                ) : null}
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    slider: {
        height: 44,
        justifyContent: 'center',
    },
    layer: {
        ...StyleSheet.absoluteFillObject,
        justifyContent: 'center',
    },
    bar: {
        flexDirection: 'row',
        overflow: 'hidden',
    },
    shade: {
        flex: 1,
        // Over the next one's edge, so no seam shows between them.
        marginRight: -1,
    },
    thumb: {
        position: 'absolute',
        left: 0,
        top: (44 - THUMB) / 2,
        width: THUMB,
        height: THUMB,
        borderRadius: RADIUS,
        shadowColor: '#000000',
        shadowOpacity: 0.2,
        shadowRadius: 5,
        shadowOffset: { width: 0, height: 2 },
        elevation: 4,
    },
    lens: {
        ...StyleSheet.absoluteFillObject,
        borderRadius: RADIUS,
        overflow: 'hidden',
        justifyContent: 'center',
    },
    seen: {
        position: 'absolute',
        left: 0,
        justifyContent: 'center',
    },
    seenBar: {
        ...StyleSheet.absoluteFillObject,
        justifyContent: 'center',
    },
    dot: {
        position: 'absolute',
        left: (THUMB - DOT) / 2,
        width: DOT,
        height: DOT,
        borderRadius: DOT / 2,
        overflow: 'hidden',
    },
    // The thumb's own width again, so the bar lies in it as in the lens.
    dotView: {
        position: 'absolute',
        left: -(THUMB - DOT) / 2,
        width: THUMB,
        height: DOT,
        justifyContent: 'center',
    },
    square: {
        borderRadius: 0,
    },
    glow: {
        position: 'absolute',
        left: 0,
        right: 0,
        opacity: 0.13,
    },
    ring: {
        ...StyleSheet.absoluteFillObject,
        borderRadius: RADIUS,
        borderColor: 'rgba(24, 30, 42, 0.055)',
    },
    rim: {
        position: 'absolute',
        left: 1,
        right: 1,
        top: 1,
        bottom: 1,
        borderRadius: RADIUS,
        borderWidth: 1.5,
    },
    glint: {
        position: 'absolute',
        top: 5,
        left: 10,
        width: 9,
        height: 3,
        borderRadius: 2,
        opacity: 0.85,
        transform: [{ rotate: '-18deg' }],
    },
    edge: {
        ...StyleSheet.absoluteFillObject,
        borderRadius: RADIUS,
        borderWidth: StyleSheet.hairlineWidth,
    },
});

export default GlassSlider;
