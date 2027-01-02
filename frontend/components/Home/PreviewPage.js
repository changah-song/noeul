import { Children, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTranslation } from '../../hooks/useTranslation';
import { Motion, Spacing, fontFamilies, useTheme } from '../../theme';
import LoadingDots from '../shared/LoadingDots';

const PICTURE_HEIGHT = 236;
const SIDE = Spacing.screenHorizontalDense;

// How high the picture at the top is on this screen.
const usePictureHeight = () => Math.min(PICTURE_HEIGHT, Math.round(useWindowDimensions().height * 0.3));

const STRIP_HEIGHT = 38;

/** A whole cover on a plain band, clear of the strip along its bottom: `children` draws it at { width, height }. */
export const CoverBand = ({ hasStrip = false, children }) => {
    const styles = usePreviewStyles();
    const room = usePictureHeight() - (hasStrip ? STRIP_HEIGHT : 0);
    const height = Math.round(room * 0.86);
    const width = Math.round(height / 1.5);
    return (
        <View style={[styles.band, hasStrip && styles.bandOverStrip]}>
            <View style={{ width, height, overflow: 'hidden' }}>{children({ width, height })}</View>
        </View>
    );
};

/** An introduction: a paragraph a line, and where it comes from under it. */
export const Introduction = ({ text, source = null }) => {
    const styles = usePreviewStyles();
    return (
        <View style={styles.section}>
            {String(text).split(/\n+/).filter(Boolean).map((paragraph) => (
                <Text key={paragraph} style={styles.paragraph}>{paragraph}</Text>
            ))}
            {source ? <Text style={styles.source}>{source}</Text> : null}
        </View>
    );
};

/** Up to three short facts side by side: [{ icon, text }]. */
export const Facts = ({ items }) => {
    const { colors } = useTheme();
    const styles = usePreviewStyles();
    return (
        <View style={styles.facts}>
            {items.map(({ icon, text }, index) => (
                <View key={icon} style={[styles.fact, index > 0 && styles.factRule]}>
                    <Feather name={icon} size={20} color={colors.text} />
                    <Text style={styles.factText} numberOfLines={3}>{text}</Text>
                </View>
            ))}
        </View>
    );
};

/**
 * PageFooter — one button that stays at the bottom with up to two lines beside
 * it: { lines, label, onPress, disabled, busy, icon }.
 */
export const PageFooter = ({ lines: given, label, onPress, disabled = false, busy = false, icon = null }) => {
    const { colors } = useTheme();
    const styles = usePreviewStyles();
    const insets = useSafeAreaInsets();
    const resting = disabled || busy;
    const lines = (given || []).filter(Boolean);
    return (
        <View style={[styles.footer, { paddingBottom: 14 + insets.bottom }]}>
            <View style={styles.footerLines} accessibilityLiveRegion="polite">
                {lines.map((line, index) => (
                    <Text
                        key={line}
                        style={index === 0 && lines.length > 1 ? styles.footerFirst : styles.footerLine}
                        numberOfLines={lines.length > 1 ? 2 : 3}
                    >
                        {line}
                    </Text>
                ))}
            </View>
            <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ disabled: Boolean(resting), busy: Boolean(busy) }}
                activeOpacity={Motion.pressedOpacity}
                disabled={Boolean(resting)}
                onPress={onPress}
                style={[styles.button, resting && styles.buttonResting]}
                testID="preview-read"
            >
                {busy
                    ? <LoadingDots size={5} gap={5} color={colors.textTertiary} />
                    : (
                        <>
                            {icon ? <Feather name={icon} size={18} color={colors.surface} /> : null}
                            <Text style={[styles.buttonText, resting && styles.buttonTextResting]} numberOfLines={1}>{label}</Text>
                        </>
                    )}
            </TouchableOpacity>
        </View>
    );
};

/**
 * PreviewPage — what a book is, before it is opened: a wide picture with a
 * line on it (`strip`), its name, what `children` say about it, and one button
 * that stays at the bottom with up to two lines beside it.
 *
 * `footer` is what PageFooter takes; `action` is a
 * button for the far end of the top, { icon, label, onPress }.
 */
const PreviewPage = ({ onBack, backLabel, action = null, picture, strip = null, title, under = null, footer, children }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = usePreviewStyles();
    // As numbers, there from the first frame: a SafeAreaView measures itself
    // first, and the page would drop as it comes in.
    const insets = useSafeAreaInsets();
    const pictureHeight = usePictureHeight();

    return (
        <View style={[styles.page, { paddingTop: insets.top }]}>
            <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                <View style={styles.top}>
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={backLabel || t('common.back')}
                        activeOpacity={Motion.pressedOpacity}
                        onPress={onBack}
                        style={styles.round}
                    >
                        <Feather name="arrow-left" size={21} color={colors.text} />
                    </TouchableOpacity>
                    {action ? (
                        <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={action.label}
                            activeOpacity={Motion.pressedOpacity}
                            onPress={action.onPress}
                            style={styles.round}
                        >
                            <Feather name={action.icon} size={21} color={colors.text} />
                        </TouchableOpacity>
                    ) : null}
                </View>
                <View style={[styles.picture, { height: pictureHeight }]}>
                    {picture}
                    {strip ? <Text style={styles.strip} numberOfLines={2}>{strip}</Text> : null}
                </View>
                <View style={styles.names}>
                    <Text style={styles.title} accessibilityRole="header">{title}</Text>
                    {under ? <Text style={styles.under}>{under}</Text> : null}
                </View>
                {Children.toArray(children)}
            </ScrollView>
            <PageFooter {...footer} />
        </View>
    );
};

const usePreviewStyles = () => {
    const { colors } = useTheme();
    return useMemo(() => createStyles(colors), [colors]);
};

const createStyles = (colors) => StyleSheet.create({
    page: {
        flex: 1,
        backgroundColor: colors.bgPage,
    },
    content: {
        paddingBottom: 28,
    },
    top: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingTop: 6,
        paddingHorizontal: 16,
    },
    round: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.surfaceMuted,
    },
    picture: {
        marginTop: 12,
        marginHorizontal: 16,
        borderRadius: 14,
        overflow: 'hidden',
        backgroundColor: colors.surfaceMuted,
    },
    band: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.surfaceMuted,
    },
    bandOverStrip: {
        paddingBottom: STRIP_HEIGHT,
    },
    // Over a picture, so the same in every theme.
    strip: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingVertical: 10,
        paddingHorizontal: 16,
        textAlign: 'center',
        fontFamily: fontFamilies.sansMedium,
        fontSize: 13,
        lineHeight: 18,
        color: '#ffffff',
        backgroundColor: 'rgba(27, 28, 28, 0.72)',
    },
    names: {
        paddingTop: 20,
        paddingHorizontal: SIDE,
    },
    title: {
        fontFamily: fontFamilies.sansBold,
        fontSize: 26,
        lineHeight: 33,
        letterSpacing: -0.4,
        color: colors.text,
    },
    under: {
        marginTop: 5,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 21,
        color: colors.textSecondary,
    },
    facts: {
        flexDirection: 'row',
        paddingTop: 20,
        paddingHorizontal: 16,
    },
    fact: {
        flex: 1,
        alignItems: 'center',
        gap: 7,
        paddingVertical: 8,
        paddingHorizontal: 6,
    },
    factRule: {
        borderLeftWidth: 1,
        borderLeftColor: colors.border,
    },
    factText: {
        textAlign: 'center',
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 19,
        color: colors.text,
    },
    section: {
        paddingTop: 22,
        paddingHorizontal: SIDE,
        gap: 12,
    },
    paragraph: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 16,
        lineHeight: 25,
        color: colors.text,
    },
    source: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    footer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingTop: 14,
        paddingHorizontal: SIDE,
        borderTopWidth: 1,
        borderTopColor: colors.divider,
        backgroundColor: colors.floating,
    },
    footerLines: {
        flex: 1,
        minWidth: 0,
        gap: 2,
    },
    footerFirst: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 19,
        color: colors.text,
    },
    footerLine: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textSecondary,
    },
    button: {
        width: 160,
        minHeight: 52,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingHorizontal: 14,
        borderRadius: 26,
        backgroundColor: colors.inkSlate,
    },
    buttonResting: {
        backgroundColor: colors.surfaceMuted,
    },
    buttonText: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansBold,
        fontSize: 16,
        lineHeight: 21,
        color: colors.surface,
    },
    buttonTextResting: {
        color: colors.textTertiary,
    },
});

export default PreviewPage;
