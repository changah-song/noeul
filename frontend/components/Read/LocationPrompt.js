import { memo, useMemo, useRef } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { fontFamilies, useTheme } from '../../theme';
import { useTranslation } from '../../hooks/useTranslation';
import usePresence from '../../hooks/usePresence';
import useReduceMotion from '../../hooks/useReduceMotion';
import Glass from '../ui/Glass';
import { MOTION } from '../ui/motion';

/**
 * LocationPrompt — after a sudden jump in the book (the scrubber, the
 * contents, a leap into another chapter), asks whether this is the reader's
 * new spot. Yes saves it; No keeps the old one, which stays marked with a black
 * dot on the scrubber to get back to (screens/Read.js holds it). `onHeight`
 * hears the card's height, for what has to make room above it.
 *
 * After a link in the text (a footnote, a contents entry) there is nothing to
 * ask: with `onReturn` it is one row, the way back to where the link was
 * tapped and a close button that stays here.
 */
const LocationPrompt = ({ visible, bottom = 24, onConfirm, onDecline, onReturn, onHeight }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const reduceMotion = useReduceMotion();
    const { mounted, progress: enter } = usePresence(Boolean(visible), {
        duration: MOTION.standard,
        easing: MOTION.easing,
        reduceMotion,
    });
    // Which of the two it was, kept while it fades out.
    const linkRef = useRef(false);
    if (visible) linkRef.current = Boolean(onReturn);

    if (!mounted) return null;
    const translateY = enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });
    if (linkRef.current) {
        return (
            <View
                pointerEvents={visible ? 'box-none' : 'none'}
                style={[styles.layer, { bottom }]}
                onLayout={onHeight ? (event) => onHeight(Math.round(event?.nativeEvent?.layout?.height ?? 0)) : undefined}
            >
                <Animated.View style={{ opacity: enter, transform: [{ translateY }] }}>
                <Glass group="reader" tone="panel" radius={24}>
                <View style={[styles.card, styles.linkCard]}>
                    <TouchableOpacity
                        style={[styles.button, styles.buttonMain, styles.linkBack]}
                        onPress={onReturn}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                    >
                        <Feather name="corner-up-left" size={17} color={colors.backgroundWarm} />
                        <Text style={[styles.buttonText, styles.buttonMainText, styles.linkBackText]} numberOfLines={1}>
                            {t('read.linkBack')}
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.button, styles.buttonQuiet, styles.linkStay]}
                        onPress={onConfirm}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel={t('read.linkStay')}
                    >
                        <Feather name="x" size={18} color={colors.text} />
                    </TouchableOpacity>
                </View>
                </Glass>
                </Animated.View>
            </View>
        );
    }
    return (
        <View
            pointerEvents={visible ? 'box-none' : 'none'}
            style={[styles.layer, { bottom }]}
            onLayout={onHeight ? (event) => onHeight(Math.round(event?.nativeEvent?.layout?.height ?? 0)) : undefined}
        >
            <Animated.View
                accessibilityLiveRegion="polite"
                style={{ opacity: enter, transform: [{ translateY }] }}
            >
                <Glass group="reader" tone="panel" radius={24}>
                <View style={styles.card}>
                <Text style={styles.title}>{t('read.newSpotTitle')}</Text>
                <Text style={styles.body}>{t('read.newSpotBody')}</Text>
                <View style={styles.actions}>
                    <TouchableOpacity
                        style={[styles.button, styles.buttonQuiet]}
                        onPress={onDecline}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                    >
                        <Text style={[styles.buttonText, styles.buttonQuietText]} numberOfLines={1}>
                            {t('read.newSpotNo')}
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.button, styles.buttonMain]}
                        onPress={onConfirm}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                    >
                        <Text style={[styles.buttonText, styles.buttonMainText]} numberOfLines={1}>
                            {t('read.newSpotYes')}
                        </Text>
                    </TouchableOpacity>
                </View>
                </View>
                </Glass>
            </Animated.View>
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    layer: {
        position: 'absolute',
        left: 16,
        right: 16,
        zIndex: 40,
        elevation: 40,
    },
    card: {
        paddingTop: 16,
        paddingHorizontal: 18,
        paddingBottom: 14,
        gap: 6,
    },
    linkCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingTop: 8,
        paddingHorizontal: 8,
        paddingBottom: 8,
    },
    linkBack: {
        flexDirection: 'row',
        gap: 8,
    },
    linkBackText: {
        flexShrink: 1,
    },
    linkStay: {
        flex: 0,
        width: 42,
        paddingHorizontal: 0,
    },
    title: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        lineHeight: 21,
        color: colors.text,
    },
    body: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 19,
        color: colors.textMuted,
    },
    actions: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 8,
    },
    button: {
        flex: 1,
        minHeight: 42,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 10,
    },
    buttonQuiet: {
        backgroundColor: colors.surfaceMuted,
    },
    buttonMain: {
        backgroundColor: colors.inkSlate,
    },
    buttonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
    },
    buttonQuietText: {
        color: colors.text,
    },
    buttonMainText: {
        color: colors.backgroundWarm,
    },
});

export default memo(LocationPrompt);
