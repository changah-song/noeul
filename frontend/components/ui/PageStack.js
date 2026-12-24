import { useRef } from 'react';
import { Animated, StyleSheet, View, useWindowDimensions } from 'react-native';
import usePresence from '../../hooks/usePresence';
import useReduceMotion from '../../hooks/useReduceMotion';
import { MOTION } from './motion';

// How far the screen underneath moves aside, as a share of its width.
const UNDER_SHIFT = 0.22;
const UNDER_DIM = 0.1;

/**
 * PageStack — a screen, and a full page (`page`) that slides in over it from
 * the right and back out. The screen underneath stays mounted, so it is where
 * it was left: scrolled to the same place, with the same book in front.
 *
 * `leaveAtOnce` drops the page without the slide, for when something already
 * covers the screen (a book opening over it).
 */
const PageStack = ({ page = null, leaveAtOnce = false, backgroundColor, children }) => {
    const { width } = useWindowDimensions();
    const reduceMotion = useReduceMotion();
    const visible = Boolean(page);
    const { mounted, progress } = usePresence(visible, {
        duration: MOTION.standard + 60,
        easing: MOTION.easing,
        reduceMotion,
    });
    // The page as it last was, while it slides away.
    const lastRef = useRef(page);
    if (page) lastRef.current = page;
    const shown = mounted && (visible || !leaveAtOnce);

    return (
        <View style={styles.fill}>
            <Animated.View
                style={[
                    styles.fill,
                    {
                        transform: [{
                            translateX: shown
                                ? progress.interpolate({ inputRange: [0, 1], outputRange: [0, -width * UNDER_SHIFT] })
                                : 0,
                        }],
                    },
                ]}
                accessibilityElementsHidden={visible}
                importantForAccessibility={visible ? 'no-hide-descendants' : 'auto'}
            >
                {children}
            </Animated.View>
            {shown ? (
                <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
                    <Animated.View
                        style={[
                            styles.dim,
                            { opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0, UNDER_DIM] }) },
                        ]}
                    />
                    <Animated.View
                        testID="stack-page"
                        style={[
                            styles.fill,
                            {
                                backgroundColor,
                                transform: [{
                                    translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [width, 0] }),
                                }],
                            },
                        ]}
                    >
                        {lastRef.current}
                    </Animated.View>
                </View>
            ) : null}
        </View>
    );
};

const styles = StyleSheet.create({
    fill: {
        flex: 1,
    },
    dim: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: '#000',
    },
});

export default PageStack;
