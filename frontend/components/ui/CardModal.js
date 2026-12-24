import { useEffect, useRef } from 'react';
import { Animated, KeyboardAvoidingView, Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import usePresence from '../../hooks/usePresence';
import useReduceMotion from '../../hooks/useReduceMotion';
import { cancelDialog } from '../../services/dialog';
import DialogHost from './DialogHost';
import MessageBarHost from './MessageBar';
import { MOTION } from './motion';

// The share of the window a tall card may take.
const MAX_HEIGHT = 0.82;

/**
 * CardModal — a card in the middle of a dimmed page, with more in it than a
 * question (ConfirmDialog): a field, a list, a few numbers. It comes and goes
 * as a dialog does, keeps what it showed until it is out of view, and moves
 * up for the keyboard. A tap outside or the back button closes it, unless it
 * has to be answered (`dismissable` false; `onBack` may still take the back
 * button).
 *
 * `onShown` is called once it is there: the time to focus a field (Android
 * gives no keyboard to a window that is still opening).
 *
 * `inline` draws it in place, over the page it is rendered in, instead of
 * opening a Modal: for a card that may be asked for while another Modal is
 * closing, which iOS would never show. The back button is then not its own.
 */
const CardModal = ({
    visible,
    onClose,
    onShown,
    onBack,
    dismissable = true,
    colors,
    closeLabel,
    cardStyle,
    inline = false,
    children,
}) => {
    const reduceMotion = useReduceMotion();
    const { height: windowHeight } = useWindowDimensions();
    const shown = Boolean(visible);
    const { mounted, progress } = usePresence(shown, {
        duration: MOTION.standard,
        easing: MOTION.easing,
        reduceMotion,
    });
    const lastRef = useRef(children);
    if (shown) lastRef.current = children;

    const onShownRef = useRef(onShown);
    onShownRef.current = onShown;
    useEffect(() => {
        if (!shown || !onShownRef.current) return undefined;
        const timer = setTimeout(() => onShownRef.current?.(), MOTION.standard + 60);
        return () => clearTimeout(timer);
    }, [shown]);

    if (!mounted) return null;
    const close = () => {
        if (dismissable && shown) onClose?.();
    };

    const content = (
        <View
            style={inline ? styles.inline : styles.fill}
            pointerEvents={shown ? 'auto' : 'none'}
            // In place, the page behind is still there for a screen reader.
            accessibilityViewIsModal={inline && shown}
        >
            <Animated.View
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay, opacity: progress }]}
            />
            <KeyboardAvoidingView behavior="padding" style={styles.center}>
                {dismissable ? (
                    <Pressable
                        style={StyleSheet.absoluteFill}
                        onPress={close}
                        accessibilityRole="button"
                        accessibilityLabel={closeLabel}
                    />
                ) : null}
                <Animated.View
                    accessibilityViewIsModal
                    style={[
                        styles.card,
                        {
                            maxHeight: Math.round(windowHeight * MAX_HEIGHT),
                            backgroundColor: colors.surface,
                            shadowColor: colors.panelShadow,
                            opacity: progress,
                            transform: [
                                { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
                                { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
                            ],
                        },
                        cardStyle,
                    ]}
                >
                    {lastRef.current}
                </Animated.View>
            </KeyboardAvoidingView>
            <MessageBarHost colors={colors} bottom={24} active={shown} />
            <DialogHost colors={colors} active={shown} inline />
        </View>
    );

    if (inline) return content;
    return (
        <Modal
            visible
            transparent
            animationType="none"
            statusBarTranslucent
            onRequestClose={() => {
                // Back answers a question asked over the card first.
                if (cancelDialog()) return;
                if (onBack) onBack();
                else close();
            }}
        >
            {content}
        </Modal>
    );
};

const styles = StyleSheet.create({
    fill: {
        flex: 1,
    },
    inline: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 60,
    },
    center: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 24,
    },
    card: {
        width: '100%',
        maxWidth: 400,
        flexShrink: 1,
        borderRadius: 24,
        padding: 22,
        gap: 14,
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 1,
        shadowRadius: 28,
        elevation: 14,
    },
});

export default CardModal;
