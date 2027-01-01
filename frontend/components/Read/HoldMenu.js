import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from '../../hooks/useTranslation';
import useReduceMotion from '../../hooks/useReduceMotion';
import useWindowOrigin from '../../hooks/useWindowOrigin';
import { Feather, MaterialIcons } from '@expo/vector-icons';
import { fontFamilies, useTheme } from '../../theme';
import Glass from '../ui/Glass';
import HighlightDots from './HighlightDots';
import { holdMenuPlace } from './holdMenuPlace';

export const HOLD_MENU_HEIGHT = 52;
const SIDE_PADDING = 6;
// A touch past full size and back, like something let go.
const OPEN_EASING = Easing.bezier(0.2, 0.9, 0.25, 1.12);

/**
 * HoldMenu — the glass menu over a held selection: three highlight colours,
 * a note, and icons to copy and to ask the AI. It opens out of the glass that was under the
 * finger (`lens`), just above the selection (`box`); both are window rects.
 */
const HoldMenu = ({
    visible,
    box,
    lens = null,
    topInset = 0,
    bottomInset = 0,
    // The colour of the highlight that is held, or null for plain text.
    color = null,
    hasNote = false,
    // False when the selection can't be kept (its place in the book is unknown).
    canMark = true,
    onPickColor,
    onRemove,
    onNote,
    onCopy,
    onExplain,
}) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const reduceMotion = useReduceMotion();
    const { ref, onLayout, frame } = useWindowOrigin();
    const [contentWidth, setContentWidth] = useState(0);
    const progress = useRef(new Animated.Value(0)).current;
    const [mounted, setMounted] = useState(false);

    // The last selection stays on the menu while it goes away.
    const shownRef = useRef(null);
    if (visible && box) shownRef.current = { box, lens, color, hasNote, canMark };
    const shown = shownRef.current;
    const open = Boolean(visible && box);

    const maxWidth = frame ? frame.width - 16 : 0;
    const width = contentWidth > 0 ? Math.min(contentWidth + SIDE_PADDING * 2, maxWidth) : 0;
    const ready = Boolean(frame) && width > 0;
    const place = useMemo(() => (ready && shown
        ? holdMenuPlace({ frame, box: shown.box, lens: shown.lens, width, height: HOLD_MENU_HEIGHT, topInset, bottomInset })
        : null), [bottomInset, frame, ready, shown, topInset, width]);

    useEffect(() => {
        if (open) setMounted(true);
        if (open && !ready) return undefined;
        const animation = Animated.timing(progress, {
            toValue: open ? 1 : 0,
            duration: reduceMotion ? 0 : (open ? 260 : 110),
            easing: open ? OPEN_EASING : Easing.out(Easing.quad),
            useNativeDriver: true,
        });
        animation.start(({ finished }) => {
            if (finished && !open) setMounted(false);
        });
        return () => animation.stop();
    }, [open, progress, ready, reduceMotion]);

    if (!open && !mounted) return null;

    // Out of the lens; away by fading where it stands.
    const from = open && place ? place.from : { x: 0, y: 0 };
    const button = (label, onPress, testID, icon = null) => (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [styles.textButton, icon && styles.iconButton, pressed && styles.textPressed]}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={testID}
        >
            {icon ?? <Text style={[styles.text, { color: colors.text }]} numberOfLines={1}>{label}</Text>}
        </Pressable>
    );
    const divider = <View style={[styles.divider, { backgroundColor: colors.glassEdge }]} />;

    return (
        <View ref={ref} onLayout={onLayout} collapsable={false} pointerEvents="box-none" style={styles.overlay}>
            <Animated.View
                pointerEvents={open && ready ? 'auto' : 'none'}
                style={[
                    styles.place,
                    place ? { left: place.left, top: place.top, width } : { left: 8, top: 0, width: maxWidth || 320 },
                    {
                        opacity: place
                            ? progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' })
                            : 0,
                        transform: [
                            { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [from.x, 0] }) },
                            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [from.y, 0] }) },
                            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [open ? 0.45 : 0.92, 1] }) },
                        ],
                    },
                ]}
            >
                <Glass group="reader" tone="button" radius={HOLD_MENU_HEIGHT / 2} style={styles.glass}>
                    {/* Longer words in some languages: what doesn't fit slides. */}
                    <ScrollView
                        horizontal
                        scrollEnabled={contentWidth + SIDE_PADDING * 2 > maxWidth}
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="always"
                        onContentSizeChange={(next) => setContentWidth(Math.ceil(next))}
                        contentContainerStyle={styles.row}
                        accessibilityRole="menu"
                    >
                        {shown?.canMark ? (
                            <>
                                <HighlightDots
                                    selected={shown.color}
                                    removable
                                    onPick={onPickColor}
                                    onRemove={onRemove}
                                    width={maxWidth > 0 && maxWidth < 360 ? 38 : 42}
                                />
                                {divider}
                                {button(t(shown.hasNote ? 'highlight.editNote' : 'highlight.note'), onNote, 'hold-note')}
                            </>
                        ) : null}
                        {button(t('lookup.copy'), onCopy, 'hold-copy', <Feather name="copy" size={19} color={colors.text} />)}
                        {button(t('highlight.explain'), onExplain, 'hold-explain', <MaterialIcons name="auto-awesome" size={20} color={colors.text} />)}
                    </ScrollView>
                </Glass>
            </Animated.View>
        </View>
    );
};

const styles = StyleSheet.create({
    overlay: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 48,
    },
    place: {
        position: 'absolute',
        height: HOLD_MENU_HEIGHT,
    },
    glass: {
        flex: 1,
        paddingHorizontal: SIDE_PADDING,
        justifyContent: 'center',
    },
    row: {
        alignItems: 'center',
        height: HOLD_MENU_HEIGHT,
    },
    divider: {
        width: 1,
        height: 22,
        marginHorizontal: 5,
    },
    textButton: {
        height: 44,
        paddingHorizontal: 11,
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconButton: {
        width: 44,
        paddingHorizontal: 0,
    },
    textPressed: {
        opacity: 0.5,
    },
    text: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 15,
        lineHeight: 20,
    },
});

export default memo(HoldMenu);
