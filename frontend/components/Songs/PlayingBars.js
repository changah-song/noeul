import { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import useReduceMotion from '../../hooks/useReduceMotion';

// Each bar's low point and pace, so they never move as one.
const BARS = [
    { low: 0.35, ms: 420 },
    { low: 0.55, ms: 340 },
    { low: 0.25, ms: 500 },
];
const HEIGHT = 14;
const RESTING = 0.35;

/** PlayingBars — three small bars that move while a song plays, and rest when it is paused. */
const PlayingBars = ({ playing, color }) => {
    const reduceMotion = useReduceMotion();
    const values = useRef(BARS.map(() => new Animated.Value(RESTING))).current;
    const moving = playing && !reduceMotion;

    useEffect(() => {
        if (!moving) {
            const rest = Animated.parallel(values.map((value, index) => Animated.timing(value, {
                toValue: playing ? [0.6, 1, 0.45][index] : RESTING,
                duration: 160,
                useNativeDriver: true,
            })));
            rest.start();
            return () => rest.stop();
        }
        const loops = values.map((value, index) => {
            const step = (toValue) => Animated.timing(value, {
                toValue,
                duration: BARS[index].ms,
                easing: Easing.inOut(Easing.quad),
                useNativeDriver: true,
            });
            return Animated.loop(Animated.sequence([step(1), step(BARS[index].low)]));
        });
        loops.forEach((loop) => loop.start());
        return () => loops.forEach((loop) => loop.stop());
    }, [moving, playing, values]);

    return (
        <View style={styles.bars} accessible={false} importantForAccessibility="no-hide-descendants">
            {values.map((value, index) => (
                <Animated.View
                    key={BARS[index].ms}
                    style={[styles.bar, {
                        backgroundColor: color,
                        // Grows up from its foot.
                        transform: [
                            { translateY: value.interpolate({ inputRange: [0, 1], outputRange: [HEIGHT / 2, 0] }) },
                            { scaleY: value },
                        ],
                    }]}
                />
            ))}
        </View>
    );
};

const styles = StyleSheet.create({
    bars: {
        height: HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2.5,
    },
    bar: {
        width: 3,
        height: HEIGHT,
        borderRadius: 1.5,
    },
});

export default memo(PlayingBars);
