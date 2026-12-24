import { useEffect, useMemo, useRef } from 'react';
import { Animated } from 'react-native';
import { MOTION } from '../components/ui/motion';
import { onCrossfadeStart } from '../services/crossfade';

/**
 * useColorFade — `color` as an animated value that eases to each new colour
 * rather than switching to it, together with the screen when that is fading to a
 * new theme. Not for a view with native-driven styles.
 */
export default function useColorFade(color, duration = MOTION.standard) {
    const progress = useRef(new Animated.Value(1)).current;
    const colorsRef = useRef({ from: color, to: color });
    if (colorsRef.current.to !== color) {
        colorsRef.current = { from: colorsRef.current.to, to: color };
        progress.setValue(0);
    }
    const { from, to } = colorsRef.current;

    useEffect(() => {
        if (from === to) return undefined;
        const animation = Animated.timing(progress, {
            toValue: 1,
            duration,
            easing: MOTION.easing,
            useNativeDriver: false,
        });
        const cancel = onCrossfadeStart(() => animation.start());
        return () => {
            cancel();
            animation.stop();
        };
    }, [duration, from, progress, to]);

    return useMemo(
        () => progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] }),
        [from, progress, to]
    );
}
