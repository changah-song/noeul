import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';

// Where the little pixel sparks fly when a word is marked known: angle
// (degrees, 0 = right, -90 = up) and how far (px). Fixed, so it looks the
// same every time; the reader's page uses the same square "pixel" marks.
const SPARKS = [
    { angle: -90, distance: 17 },
    { angle: -35, distance: 15 },
    { angle: -145, distance: 15 },
    { angle: 15, distance: 13 },
    { angle: 165, distance: 13 },
    { angle: -65, distance: 20 },
];
const SPARK_SIZE = 3;
const BURST_MS = 520;

/**
 * KnownWordButton — "I know this word" in the lookup panel's heading row, next
 * to the save bookmark. Outline check when the word isn't marked; a filled
 * check in the level's "easy" colour once it is. Marking pops the check and
 * throws a few pixel sparks (skipped when the phone asks for reduced motion).
 */
const KnownWordButton = ({ known, onPress, color, mutedColor, label, reduceMotion = false }) => {
    const pop = useRef(new Animated.Value(1)).current;
    const burst = useRef(new Animated.Value(0)).current;
    const wasKnown = useRef(known);

    useEffect(() => {
        const justMarked = known && !wasKnown.current;
        wasKnown.current = known;
        if (!justMarked || reduceMotion) return;
        pop.setValue(0.6);
        burst.setValue(0);
        Animated.parallel([
            Animated.spring(pop, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }),
            Animated.timing(burst, {
                toValue: 1,
                duration: BURST_MS,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
            }),
        ]).start();
    }, [burst, known, pop, reduceMotion]);

    return (
        <TouchableOpacity
            style={styles.button}
            onPress={onPress}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: known }}
            testID="known-word-button"
        >
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                {SPARKS.map(({ angle, distance }, index) => {
                    const radians = (angle * Math.PI) / 180;
                    return (
                        <Animated.View
                            // eslint-disable-next-line react/no-array-index-key
                            key={index}
                            style={[
                                styles.spark,
                                {
                                    backgroundColor: color,
                                    opacity: burst.interpolate({
                                        inputRange: [0, 0.15, 1],
                                        outputRange: [0, 1, 0],
                                    }),
                                    transform: [
                                        { translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(radians) * distance] }) },
                                        { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(radians) * distance] }) },
                                    ],
                                },
                            ]}
                        />
                    );
                })}
            </View>
            <Animated.View style={{ transform: [{ scale: pop }] }}>
                <MaterialIcons
                    name={known ? 'check-circle' : 'check-circle-outline'}
                    size={20}
                    color={known ? color : mutedColor}
                />
            </Animated.View>
        </TouchableOpacity>
    );
};

const styles = StyleSheet.create({
    button: {
        width: 36,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    spark: {
        position: 'absolute',
        left: 18 - SPARK_SIZE / 2,
        top: 22 - SPARK_SIZE / 2,
        width: SPARK_SIZE,
        height: SPARK_SIZE,
    },
});

export default KnownWordButton;
