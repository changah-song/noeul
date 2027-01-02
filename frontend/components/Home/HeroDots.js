import { useMemo } from 'react';
import { Animated, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Motion, useTheme } from '../../theme';

const DOT = 7;
// How much longer than a dot the line for the cover in front is.
const STRETCH = 17;
// From one dot to the next.
const PITCH = 18;
const HEIGHT = 24;
const EDGE_TARGET = 48;
const HIT_SLOP = { top: 10, bottom: 10 };

/** Where an endless carousel is, in covers: 0 up to `count`, then 0 again. */
export const loopPosition = (scrollX, snapInterval, count) => (
    Animated.modulo(Animated.divide(scrollX, snapInterval), count)
);

/**
 * How much the cover at `index` is the one in front: 1 there, 0 from `reach`
 * covers away. The first cover also comes after the last one.
 */
export const nearFront = (position, index, count, reach = 1) => position.interpolate(
    index === 0 ? {
        inputRange: [0, reach, Math.max(reach + 0.001, count - reach), count],
        outputRange: [1, 0, 0, 1],
        extrapolate: 'clamp',
    } : {
        inputRange: [index - reach, index, index + reach],
        outputRange: [0, 1, 0],
        extrapolate: 'clamp',
    }
);

// A dot's place from the middle: the line in front pushes the others aside.
const dotOffset = (position, index, count) => position.interpolate({
    inputRange: Array.from({ length: count + 1 }, (_, front) => front),
    outputRange: Array.from({ length: count + 1 }, (_, step) => {
        const front = step % count;
        const pushed = front < index ? 1 : (front === index ? 0.5 : 0);
        return (index - (count - 1) / 2) * PITCH + (pushed - 0.5) * STRETCH;
    }),
});

const Dot = ({ position, index, count, waiting, colors, id }) => {
    const motion = useMemo(() => {
        const front = nearFront(position, index, count);
        const offset = dotOffset(position, index, count);
        const half = (side) => front.interpolate({ inputRange: [0, 1], outputRange: [0, side * STRETCH / 2] });
        return {
            opacity: front.interpolate({ inputRange: [0, 1], outputRange: [0.22, 1] }),
            left: { transform: [{ translateX: Animated.add(offset, half(-1)) }] },
            right: { transform: [{ translateX: Animated.add(offset, half(1)) }] },
            middle: { transform: [{ translateX: offset }, { scaleX: front.interpolate({ inputRange: [0, 1], outputRange: [0.001, 1] }) }] },
            waiting: {
                opacity: front.interpolate({ inputRange: [0, 0.5], outputRange: [1, 0], extrapolate: 'clamp' }),
                transform: [{ translateX: offset }],
            },
        };
    }, [count, index, position]);
    const ink = { backgroundColor: colors.text };
    return (
        <>
            {/* The line is two round ends drawn apart and what is between them:
                a width can't be moved on the native driver. */}
            <Animated.View
                needsOffscreenAlphaCompositing
                style={[StyleSheet.absoluteFill, styles.centre, { opacity: motion.opacity }]}
            >
                <Animated.View style={[styles.dot, ink, motion.left]} />
                <Animated.View style={[styles.middle, ink, motion.middle]} />
                <Animated.View style={[styles.dot, ink, motion.right]} />
            </Animated.View>
            {waiting ? (
                <View style={[StyleSheet.absoluteFill, styles.centre]}>
                    <Animated.View
                        testID={`waiting-${id}`}
                        style={[styles.dot, { backgroundColor: colors.danger }, motion.waiting]}
                    />
                </View>
            ) : null}
        </>
    );
};

/**
 * HeroDots — under Home's carousel: a dot for each cover, the one in front drawn
 * out into a line. They follow the covers as they are swiped (`position`, from
 * loopPosition). `options` is [{ id, label, waiting }], in the carousel's order;
 * `waiting` makes the dot red until its cover is in front.
 */
const HeroDots = ({ options, activeId, position, onPick }) => {
    const { colors } = useTheme();
    const count = options.length;
    return (
        <View accessibilityRole="tablist" style={styles.row}>
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                {options.map((option, index) => (
                    <Dot
                        key={option.id}
                        id={option.id}
                        position={position}
                        index={index}
                        count={count}
                        waiting={option.waiting}
                        colors={colors}
                    />
                ))}
            </View>
            {options.map((option, index) => (
                <TouchableOpacity
                    key={option.id}
                    accessibilityRole="tab"
                    accessibilityLabel={option.label}
                    accessibilityState={{ selected: option.id === activeId }}
                    activeOpacity={Motion.pressedOpacity}
                    hitSlop={HIT_SLOP}
                    onPress={() => onPick(index)}
                    style={{ width: index === 0 || index === count - 1 ? EDGE_TARGET : PITCH }}
                    testID={`hero-${option.id}`}
                />
            ))}
        </View>
    );
};

const styles = StyleSheet.create({
    row: {
        alignSelf: 'center',
        flexDirection: 'row',
        height: HEIGHT,
    },
    centre: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    dot: {
        position: 'absolute',
        width: DOT,
        height: DOT,
        borderRadius: DOT / 2,
    },
    middle: {
        position: 'absolute',
        width: STRETCH,
        height: DOT,
    },
});

export default HeroDots;
