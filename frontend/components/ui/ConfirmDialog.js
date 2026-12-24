import { memo, useMemo, useRef } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import usePresence from '../../hooks/usePresence';
import useReduceMotion from '../../hooks/useReduceMotion';
import { fontFamilies } from '../../theme';
import { MOTION } from './motion';

/**
 * ConfirmDialog — the app's one question: a title, a line of explanation and
 * two answers in plain text, the safe one first. A tap outside is the safe
 * answer. Without a `cancelLabel` it is a notice, with the one answer.
 * While `busy` it stays, unanswerable, with `busyLabel` for its answer.
 * `inline` draws it over the sheet it is asked from (which already is
 * a Modal) instead of opening a Modal of its own.
 */
const ConfirmDialog = ({
    visible,
    colors,
    title,
    body,
    cancelLabel,
    confirmLabel,
    destructive = false,
    busy = false,
    busyLabel,
    onCancel: cancel,
    onConfirm,
    inline = false,
}) => {
    const onCancel = busy ? undefined : cancel;
    const styles = useMemo(() => createStyles(colors), [colors]);
    const reduceMotion = useReduceMotion();
    const { mounted, progress } = usePresence(Boolean(visible), {
        duration: MOTION.standard,
        easing: MOTION.easing,
        reduceMotion,
    });
    // The words stay while it fades out, whatever the caller clears.
    const wordsRef = useRef({ title, body });
    if (visible) wordsRef.current = { title, body };

    if (!mounted) return null;
    const words = wordsRef.current;

    const content = (
        <View style={styles.overlay} pointerEvents={visible ? 'auto' : 'none'} accessibilityViewIsModal>
            <Animated.View pointerEvents="none" style={[styles.scrim, { opacity: progress }]} />
            <Pressable
                style={StyleSheet.absoluteFill}
                onPress={onCancel}
                accessibilityRole="button"
                accessibilityLabel={cancelLabel || confirmLabel}
            />
            <Animated.View
                accessibilityRole="alert"
                style={[
                    styles.card,
                    {
                        opacity: progress,
                        transform: [
                            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
                            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
                        ],
                    },
                ]}
            >
                {words.title ? <Text style={styles.title} accessibilityRole="header">{words.title}</Text> : null}
                {words.body ? <Text style={[styles.body, !words.title && styles.bodyAlone]}>{words.body}</Text> : null}
                <View style={styles.answers}>
                    {cancelLabel ? (
                        <TouchableOpacity
                            style={[styles.answer, busy && styles.answerWaiting]}
                            onPress={onCancel}
                            disabled={busy}
                            activeOpacity={0.6}
                            accessibilityRole="button"
                            testID="confirm-cancel"
                        >
                            <Text style={styles.answerText}>{cancelLabel}</Text>
                        </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                        style={[styles.answer, busy && styles.answerWaiting]}
                        onPress={onConfirm}
                        disabled={busy}
                        activeOpacity={0.6}
                        accessibilityRole="button"
                        testID="confirm-accept"
                    >
                        <Text style={[styles.answerText, destructive && styles.answerDanger]}>
                            {busy && busyLabel ? busyLabel : confirmLabel}
                        </Text>
                    </TouchableOpacity>
                </View>
            </Animated.View>
        </View>
    );

    if (inline) return content;
    return (
        <Modal visible transparent animationType="none" onRequestClose={onCancel} statusBarTranslucent>
            {content}
        </Modal>
    );
};

const createStyles = (colors) => StyleSheet.create({
    overlay: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 70,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 28,
    },
    scrim: {
        ...StyleSheet.absoluteFillObject,
        // Behind the keyboard too, when it has pushed the dialog up.
        bottom: -600,
        backgroundColor: colors.overlay,
    },
    card: {
        width: '100%',
        maxWidth: 340,
        borderRadius: 24,
        paddingTop: 22,
        paddingHorizontal: 20,
        paddingBottom: 14,
        backgroundColor: colors.surface,
        shadowColor: colors.panelShadow,
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 1,
        shadowRadius: 28,
        elevation: 14,
    },
    title: {
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 21,
        lineHeight: 28,
        color: colors.text,
    },
    body: {
        marginTop: 6,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
        color: colors.textMuted,
    },
    // A notice that is one sentence.
    bodyAlone: {
        marginTop: 0,
        color: colors.text,
    },
    answerWaiting: {
        opacity: 0.5,
    },
    answers: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'flex-end',
        gap: 4,
        marginTop: 14,
        marginRight: -8,
    },
    answer: {
        minHeight: 44,
        paddingHorizontal: 14,
        justifyContent: 'center',
    },
    answerText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
        color: colors.text,
    },
    answerDanger: {
        color: colors.danger,
    },
});

export default memo(ConfirmDialog);
