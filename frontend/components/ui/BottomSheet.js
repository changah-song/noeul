import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Animated,
    KeyboardAvoidingView,
    Modal,
    PanResponder,
    Platform,
    Pressable,
    StyleSheet,
    View,
    useWindowDimensions,
} from 'react-native';
import useReduceMotion from '../../hooks/useReduceMotion';
import MessageBarHost from './MessageBar';
import { MOTION } from './motion';

// How far down (a share of the sheet), or how fast (points per ms), a drag
// has to go to close the sheet rather than let it settle back.
const CLOSE_DISTANCE_RATIO = 0.28;
const CLOSE_SPEED = 0.6;
const DRAG_SLOP = 4;

/**
 * BottomSheet — the one way a sheet comes and goes: the page dims as it rises
 * from the bottom edge, and a tap outside, the back button or dragging its
 * top (`top`: grabber, title, tabs) down closes it. It stays mounted until it
 * is out of view.
 *
 * `overlay` is drawn over the sheet (a ConfirmDialog asked from it), and
 * `onBack` takes the back button while there is something to go back from.
 */
const BottomSheet = ({
    visible,
    onClose,
    onBack,
    colors,
    insets,
    sheetStyle,
    top,
    children,
    overlay = null,
    closeLabel,
    avoidKeyboard = false,
}) => {
    const reduceMotion = useReduceMotion();
    const { height: windowHeight } = useWindowDimensions();
    const [mounted, setMounted] = useState(visible);
    // Its own height, so it tucks exactly out of view. Opening waits for it.
    const [sheetHeight, setSheetHeight] = useState(0);
    const sheetHeightRef = useRef(0);
    const progress = useRef(new Animated.Value(0)).current;
    const drag = useRef(new Animated.Value(0)).current;
    const visibleRef = useRef(visible);
    visibleRef.current = visible;
    const reduceMotionRef = useRef(reduceMotion);
    reduceMotionRef.current = reduceMotion;

    const slideIn = useCallback(() => {
        Animated.timing(progress, {
            toValue: 1,
            duration: reduceMotionRef.current ? 0 : MOTION.standard + 40,
            easing: MOTION.easing,
            useNativeDriver: true,
        }).start();
    }, [progress]);

    useEffect(() => {
        if (visible) {
            setMounted(true);
            drag.setValue(0);
            // Opened again while still on its way out: it is measured already.
            if (sheetHeightRef.current > 0) slideIn();
            return;
        }
        Animated.timing(progress, {
            toValue: 0,
            duration: reduceMotionRef.current ? 0 : MOTION.standard - 40,
            easing: MOTION.easing,
            useNativeDriver: true,
        }).start(({ finished }) => {
            if (!finished || visibleRef.current) return;
            sheetHeightRef.current = 0;
            setMounted(false);
        });
    }, [visible, progress, drag, slideIn]);

    const handleLayout = useCallback((event) => {
        const height = event?.nativeEvent?.layout?.height ?? 0;
        if (height <= 0) return;
        const first = sheetHeightRef.current === 0;
        sheetHeightRef.current = height;
        setSheetHeight(height);
        if (first && visibleRef.current) slideIn();
    }, [slideIn]);

    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const panHandlers = useMemo(() => {
        const settle = () => Animated.spring(drag, {
            toValue: 0,
            bounciness: 0,
            speed: 18,
            useNativeDriver: true,
        }).start();
        return PanResponder.create({
            // From the first touch: a Modal takes any touch nobody claims, and
            // is then the only one asked about its moves. Buttons in `top` are
            // deeper, so they still get their taps.
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: (_event, { dx, dy }) => dy > DRAG_SLOP && dy > Math.abs(dx),
            onPanResponderMove: (_event, { dy }) => drag.setValue(Math.max(0, dy)),
            onPanResponderRelease: (_event, { dy, vy }) => {
                const far = dy > (sheetHeightRef.current || 400) * CLOSE_DISTANCE_RATIO;
                if (dy > 0 && (far || vy > CLOSE_SPEED)) onCloseRef.current?.();
                else settle();
            },
            onPanResponderTerminate: settle,
        }).panHandlers;
    }, [drag]);

    if (!mounted) return null;

    const travel = sheetHeight || windowHeight;
    const translateY = Animated.add(
        progress.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] }),
        drag
    );
    // The page brightens again under a drag, as far as the sheet has gone.
    const dim = Animated.multiply(
        progress,
        drag.interpolate({ inputRange: [0, travel], outputRange: [1, 0], extrapolate: 'clamp' })
    );

    const content = (
        <View style={styles.overlay}>
            <Animated.View
                pointerEvents="none"
                style={[styles.fill, { backgroundColor: colors.overlay, opacity: dim }]}
            />
            <Pressable
                style={styles.fill}
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel={closeLabel}
            />
            <Animated.View
                accessibilityViewIsModal
                style={[sheetStyle, { transform: [{ translateY }] }]}
                onLayout={handleLayout}
            >
                <View {...panHandlers} collapsable={false}>{top}</View>
                {children}
            </Animated.View>
            {overlay}
            <MessageBarHost colors={colors} bottom={insets?.bottom ?? 0} active={visible} />
        </View>
    );

    return (
        <Modal
            visible
            transparent
            animationType="none"
            onRequestClose={onBack ?? onClose}
            // Older Android only resizes for the keyboard under a solid status
            // bar; where it doesn't resize, KeyboardAvoidingView lifts the sheet.
            statusBarTranslucent={!avoidKeyboard}
        >
            {avoidKeyboard ? (
                <KeyboardAvoidingView
                    style={styles.flex}
                    behavior="padding"
                >
                    {content}
                </KeyboardAvoidingView>
            ) : content}
        </Modal>
    );
};

const styles = StyleSheet.create({
    flex: { flex: 1 },
    overlay: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    fill: {
        ...StyleSheet.absoluteFillObject,
    },
});

export default BottomSheet;
