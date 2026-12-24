import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import useReduceMotion from '../../hooks/useReduceMotion';
import { MOTION } from './motion';

/**
 * Fold — content that opens and closes in place, so what is under it moves
 * along rather than jumping. Closed content is not mounted. Resting open it
 * takes its natural height; only while moving is the height driven.
 */
const Fold = ({ open, children }) => {
    const reduceMotion = useReduceMotion();
    const [mounted, setMounted] = useState(open);
    const [moving, setMoving] = useState(false);
    const [height, setHeight] = useState(0);
    const heightRef = useRef(0);
    const progress = useRef(new Animated.Value(open ? 1 : 0)).current;
    const openRef = useRef(open);

    const run = useCallback((toValue) => {
        Animated.timing(progress, {
            toValue,
            duration: MOTION.standard,
            easing: MOTION.easing,
            useNativeDriver: false,
        }).start(({ finished }) => {
            if (!finished) return;
            setMoving(false);
            if (toValue === 0) setMounted(false);
        });
    }, [progress]);

    useEffect(() => {
        if (openRef.current === open) return;
        openRef.current = open;
        if (reduceMotion) {
            progress.setValue(open ? 1 : 0);
            setMoving(false);
            setMounted(open);
            return;
        }
        setMoving(true);
        if (open) {
            setMounted(true);
            // Not measured yet: the first layout starts it.
            if (heightRef.current > 0) run(1);
        } else {
            run(0);
        }
    }, [open, progress, reduceMotion, run]);

    const handleLayout = (event) => {
        const next = event?.nativeEvent?.layout?.height ?? 0;
        if (next <= 0 || next === heightRef.current) return;
        const first = heightRef.current === 0;
        heightRef.current = next;
        setHeight(next);
        if (first && moving && openRef.current) run(1);
    };

    if (!mounted && !open) return null;
    // About to open: closed until the move starts, not a frame of all of it.
    const folded = moving || (open && !mounted && !reduceMotion);

    return (
        <Animated.View
            pointerEvents={open ? 'auto' : 'none'}
            style={folded
                ? [styles.moving, { height: Animated.multiply(progress, height), opacity: progress }]
                : null}
        >
            <View style={folded ? styles.floating : null} onLayout={handleLayout}>
                {children}
            </View>
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    moving: {
        overflow: 'hidden',
    },
    // Out of the flow, so it keeps its full height inside the moving frame.
    floating: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
    },
});

export default Fold;
