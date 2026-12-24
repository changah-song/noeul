import { Animated, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import usePresence from '../../hooks/usePresence';
import useReduceMotion from '../../hooks/useReduceMotion';
import Onboarding from '../../screens/Onboarding';
import { MOTION } from '../ui/motion';

/**
 * OnboardingLayer — the first-run flow over the page colour. When it is done
 * it fades away over the app, which is mounted underneath by then, instead of
 * being swapped for it in one frame.
 */
const OnboardingLayer = ({ visible, onDone, backgroundColor, isDarkMode }) => {
    const reduceMotion = useReduceMotion();
    const { mounted, progress } = usePresence(visible, {
        duration: MOTION.standard + 60,
        easing: MOTION.easing,
        reduceMotion,
    });
    if (!mounted) return null;

    return (
        <Animated.View
            testID="onboarding-layer"
            pointerEvents={visible ? 'auto' : 'none'}
            accessibilityElementsHidden={!visible}
            importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
            needsOffscreenAlphaCompositing
            style={[styles.layer, { backgroundColor, opacity: progress }]}
        >
            <StatusBar
                style={isDarkMode ? 'light' : 'dark'}
                backgroundColor={backgroundColor}
                translucent={false}
            />
            {/* Outside the navigator, which otherwise provides the insets. */}
            <SafeAreaProvider>
                <Onboarding onDone={onDone} />
            </SafeAreaProvider>
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    layer: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 100,
    },
});

export default OnboardingLayer;
