import { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import useReduceMotion from '../../hooks/useReduceMotion';
import { MOTION } from '../ui/motion';

// The app opens on a screen that is simply there; every one after fades in.
let firstScreenShown = false;

/**
 * TabFade — a tab's screen fades in over the page colour each time it is
 * gone to, rather than replacing the last one in a single frame.
 */
const TabFade = ({ children }) => {
    const navigation = useNavigation();
    const reduceMotion = useReduceMotion();
    const reduceMotionRef = useRef(reduceMotion);
    reduceMotionRef.current = reduceMotion;
    const opacity = useRef(new Animated.Value(firstScreenShown ? 0 : 1)).current;

    useEffect(() => {
        firstScreenShown = true;
        const show = () => Animated.timing(opacity, {
            toValue: 1,
            duration: reduceMotionRef.current ? 0 : MOTION.standard - 40,
            easing: MOTION.easing,
            useNativeDriver: true,
        }).start();
        if (navigation.isFocused()) show();
        const stopFocus = navigation.addListener('focus', show);
        // Ready for the next time, once it is out of sight.
        const stopBlur = navigation.addListener('blur', () => opacity.setValue(0));
        return () => {
            stopFocus();
            stopBlur();
        };
    }, [navigation, opacity]);

    return (
        <Animated.View needsOffscreenAlphaCompositing style={[styles.fill, { opacity }]}>
            {children}
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    fill: {
        flex: 1,
    },
});

export default TabFade;
