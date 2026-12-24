import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import useReduceMotion from '../../hooks/useReduceMotion';
import { MOTION } from '../ui/motion';

// How far a step moves as it comes or goes.
const SHIFT = 36;

/**
 * StepSlide — one step of a flow at a time. When `index` changes, the step
 * that was there moves off and fades while the new one comes in from the side
 * it lies on: from the right going on, from the left going back.
 */
const StepSlide = ({ index, children }) => {
    const reduceMotion = useReduceMotion();
    const [, setSettled] = useState(0);
    const lastRef = useRef({ index, content: children });
    const moveRef = useRef(null);
    if (lastRef.current.index !== index) {
        // A value of its own for each move, so the first frame already has
        // both steps where they start from.
        moveRef.current = reduceMotion ? null : {
            from: lastRef.current.index,
            content: lastRef.current.content,
            side: index > lastRef.current.index ? 1 : -1,
            progress: new Animated.Value(0),
        };
    }
    lastRef.current = { index, content: children };
    const move = moveRef.current;

    useEffect(() => {
        const current = moveRef.current;
        if (!current) return undefined;
        const animation = Animated.timing(current.progress, {
            toValue: 1,
            duration: MOTION.standard + 60,
            easing: MOTION.easing,
            useNativeDriver: true,
        });
        animation.start(({ finished }) => {
            if (!finished || moveRef.current !== current) return;
            moveRef.current = null;
            setSettled((count) => count + 1);
        });
        return () => animation.stop();
    }, [index]);

    const between = (inputRange, outputRange) => move.progress.interpolate({ inputRange, outputRange });

    return (
        <View style={styles.fill}>
            {move ? (
                <Animated.View
                    key={move.from}
                    testID="step-leaving"
                    pointerEvents="none"
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    needsOffscreenAlphaCompositing
                    style={[
                        StyleSheet.absoluteFill,
                        {
                            opacity: between([0, 0.4, 1], [1, 0, 0]),
                            transform: [{ translateX: between([0, 1], [0, -move.side * SHIFT]) }],
                        },
                    ]}
                >
                    {move.content}
                </Animated.View>
            ) : null}
            <Animated.View
                key={index}
                needsOffscreenAlphaCompositing
                style={[
                    StyleSheet.absoluteFill,
                    move
                        ? {
                            opacity: between([0, 0.4, 1], [0, 0, 1]),
                            transform: [{ translateX: between([0, 1], [move.side * SHIFT, 0]) }],
                        }
                        : { opacity: 1, transform: [{ translateX: 0 }] },
                ]}
            >
                {children}
            </Animated.View>
        </View>
    );
};

const styles = StyleSheet.create({
    fill: {
        flex: 1,
    },
});

export default StepSlide;
