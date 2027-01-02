import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import useReduceMotion from '../../hooks/useReduceMotion';

const THUMB = 20;
const RADIUS = THUMB / 2;
const BAR = 6;
// The dot of the picked shade on the thumb.
const DOT = 12;
// Held, the thumb swells a little under the finger.
const HELD_SCALE = 1.12;
const SPRING = { stiffness: 380, damping: 24, mass: 0.8, useNativeDriver: true };
// How near the thumb's centre a touch picks it up rather than calling it over.
const GRAB = 22;
// A quick drag crosses several steps at once: no more ticks than can be felt.
const TICK_GAP_MS = 35;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const toStep = (value, step) => Math.round(value / step) * step;

const Bar = ({ shades, height, style }) => (
    <View style={[styles.bar, { height, borderRadius: height / 2 }, style]}>
        {shades.map((color, index) => (
            // eslint-disable-next-line react/no-array-index-key
            <View key={index} style={[styles.shade, { backgroundColor: color }]} />
        ))}
    </View>
);

/**
 * ColorSlider — a bar of colour with a thumb to drag along it, holding a dot of
 * the shade it is on. `value` is 0–1; `onSlidingComplete` gets where it was let
 * go, to the nearest `step`. `backdrop` is the thumb's own colour.
 *
 * The dot is a round window on a second bar that slides the other way, so its
 * shade follows the finger on the native driver.
 */
const ColorSlider = ({ value, onSlidingComplete, shades, backdrop, edge, step = 0.05, accessibilityLabel }) => {
    const reduceMotion = useReduceMotion();
    const [width, setWidth] = useState(0);
    // The thumb's centre stays on the bar at both ends.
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
                // On the thumb it is picked up where it is; on the bar it comes.
                if (Math.abs(touch - drag.at) > GRAB) moveTo(touch);
                drag.from = drag.at;
                hold(1);
            },
            onPanResponderMove: (_event, gesture) => moveTo(drag.from + gesture.dx),
            onPanResponderRelease: letGo,
            onPanResponderTerminate: letGo,
        });
    }, [drag, held, x]);

    const nudge = (by) => onSlidingComplete?.(Number(clamp(toStep(value + by, step), 0, 1).toFixed(4)));
    // The point of the second bar under the thumb's centre stays at the dot's.
    const seen = {
        width,
        transform: [{
            translateX: x.interpolate({
                inputRange: [0, reach],
                outputRange: [DOT / 2 - RADIUS, DOT / 2 - RADIUS - reach],
                extrapolate: 'clamp',
            }),
        }],
    };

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
                            borderColor: edge,
                            transform: [
                                { translateX: x },
                                { scale: held.interpolate({ inputRange: [0, 1], outputRange: [1, HELD_SCALE] }) },
                            ],
                        }]}
                    >
                        <View style={styles.dot}>
                            <Animated.View style={[styles.seen, seen]}>
                                <Bar shades={shades} height={DOT} style={styles.square} />
                            </Animated.View>
                        </View>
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
        borderWidth: StyleSheet.hairlineWidth,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000000',
        shadowOpacity: 0.15,
        shadowRadius: 3,
        shadowOffset: { width: 0, height: 1 },
        elevation: 2,
    },
    dot: {
        width: DOT,
        height: DOT,
        borderRadius: DOT / 2,
        overflow: 'hidden',
    },
    seen: {
        position: 'absolute',
        left: 0,
        top: 0,
    },
    square: {
        borderRadius: 0,
    },
});

export default ColorSlider;
