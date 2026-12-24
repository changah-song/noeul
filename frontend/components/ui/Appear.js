import { useEffect, useRef } from 'react';
import { Animated } from 'react-native';
import useReduceMotion from '../../hooks/useReduceMotion';
import { MOTION } from './motion';

/**
 * Appear — content that fades in as it is mounted. Give it a new `key` to
 * have what replaces it fade in too. `still` puts it there at once (what the
 * screen opens with), and `delay` holds it back, so a placeholder for
 * something that arrives straight away is never seen.
 */
const Appear = ({ still = false, delay = 0, style, children, ...rest }) => {
    const reduceMotion = useReduceMotion();
    const opacity = useRef(new Animated.Value(still ? 1 : 0)).current;

    useEffect(() => {
        const animation = Animated.timing(opacity, {
            toValue: 1,
            delay,
            duration: reduceMotion ? 0 : MOTION.standard,
            easing: MOTION.easing,
            useNativeDriver: true,
        });
        animation.start();
        return () => animation.stop();
        // Once, as it is mounted.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [opacity]);

    return (
        <Animated.View {...rest} needsOffscreenAlphaCompositing style={[style, { opacity }]}>
            {children}
        </Animated.View>
    );
};

export default Appear;
