import { useEffect, useRef } from 'react';
import { Animated, Easing } from 'react-native';
import useReduceMotion from '../../hooks/useReduceMotion';

const BREATH_MS = 900;

/**
 * Placeholder — a quiet block the size of what is on its way, breathing
 * slowly, in place of a spinner.
 */
const Placeholder = ({ colors, width = '100%', height = 12, radius = 6, style }) => {
    const reduceMotion = useReduceMotion();
    const opacity = useRef(new Animated.Value(1)).current;

    useEffect(() => {
        if (reduceMotion) {
            opacity.setValue(1);
            return undefined;
        }
        const breathe = (toValue) => Animated.timing(opacity, {
            toValue,
            duration: BREATH_MS,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
        });
        const loop = Animated.loop(Animated.sequence([breathe(0.45), breathe(1)]));
        loop.start();
        return () => loop.stop();
    }, [opacity, reduceMotion]);

    return (
        <Animated.View
            accessible={false}
            style={[{ width, height, borderRadius: radius, backgroundColor: colors.surfaceMuted, opacity }, style]}
        />
    );
};

export default Placeholder;
