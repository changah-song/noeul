import { memo, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from '../../hooks/useTranslation';
import usePresence from '../../hooks/usePresence';
import useReduceMotion from '../../hooks/useReduceMotion';
import useWindowOrigin from '../../hooks/useWindowOrigin';
import { fontFamilies, useTheme } from '../../theme';
import { MOTION } from '../ui/motion';
import Glass from '../ui/Glass';
import { holdMenuPlace } from './holdMenuPlace';

/**
 * NoteCard — a note on a passage, read where it was made: it opens beside the
 * small mark in the margin (`box`, a window rect). Tapping anywhere else
 * closes it.
 */
const NoteCard = ({ note, box, topInset = 0, bottomInset = 0, onEdit, onClose }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const reduceMotion = useReduceMotion();
    const { ref, onLayout, frame } = useWindowOrigin();
    const [height, setHeight] = useState(0);
    const visible = Boolean(note);
    const { mounted, progress } = usePresence(visible, { duration: 180, easing: MOTION.easing, reduceMotion });
    const shownRef = useRef(null);
    if (visible) shownRef.current = { note, box };
    const shown = shownRef.current;
    const width = frame ? Math.min(300, frame.width - 16) : 300;
    const place = useMemo(() => {
        if (!frame || height <= 0 || !shown) return null;
        const at = shown.box ?? { x: frame.x + frame.width / 2, y: frame.y + frame.height / 3, width: 1, height: 1 };
        return holdMenuPlace({ frame, box: at, width, height, topInset, bottomInset });
    }, [bottomInset, frame, height, shown, topInset, width]);

    if (!mounted || !shown) return null;

    return (
        <View ref={ref} onLayout={onLayout} collapsable={false} pointerEvents={visible ? 'auto' : 'none'} style={styles.overlay}>
            <Pressable
                style={StyleSheet.absoluteFill}
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel={t('common.close')}
            />
            <Animated.View
                accessibilityViewIsModal
                onLayout={(event) => setHeight(Math.round(event.nativeEvent.layout.height))}
                style={[
                    styles.place,
                    {
                        width,
                        left: place?.left ?? 8,
                        top: place?.top ?? 0,
                        opacity: place ? progress : 0,
                        transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }],
                    },
                ]}
            >
                <Glass group="reader" tone="panel" radius={24} style={styles.glass}>
                    <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
                        <Text selectable style={[styles.note, { color: colors.text }]}>{shown.note}</Text>
                    </ScrollView>
                    <View style={styles.actions}>
                        <Pressable
                            onPress={onEdit}
                            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                            accessibilityRole="button"
                            testID="note-card-edit"
                        >
                            <Text style={[styles.actionText, { color: colors.text }]}>{t('common.edit')}</Text>
                        </Pressable>
                    </View>
                </Glass>
            </Animated.View>
        </View>
    );
};

const styles = StyleSheet.create({
    overlay: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 49,
    },
    place: {
        position: 'absolute',
    },
    glass: {
        paddingTop: 14,
        paddingBottom: 4,
        paddingLeft: 18,
        paddingRight: 8,
    },
    scroll: {
        flexGrow: 0,
        maxHeight: 230,
    },
    note: {
        paddingRight: 10,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 16,
        lineHeight: 23,
    },
    actions: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
    },
    action: {
        height: 44,
        paddingHorizontal: 12,
        justifyContent: 'center',
    },
    pressed: {
        opacity: 0.5,
    },
    actionText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 20,
    },
});

export default memo(NoteCard);
