import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Modal, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Confetti } from '../Goal/GoalCompleteModal';
import Book3D from './Book3D';
import DailyReadCover from './DailyReadCover';
import FinishedRibbon from './FinishedRibbon';
import { fontFamilies, radii, useTheme } from '../../theme';
import usePresence from '../../hooks/usePresence';
import useReduceMotion from '../../hooks/useReduceMotion';
import { useTranslation } from '../../hooks/useTranslation';
import { MOTION } from '../ui/motion';
import { formatNumber } from '../../services/interfaceLanguage';

const COVER_WIDTH = 104;
const COVER_HEIGHT = 152;

/**
 * BookFinishedModal — the last page of a book turned: its cover gets its
 * ribbon (the mark it keeps on the shelf), and what reading it added up to:
 * words read, days spent in it, words looked up and saved.
 * stats: { wordCount, days, lookedUp, saved }, any of them null to leave out.
 */
const BookFinishedModal = (props) => {
    const visible = Boolean(props.book);
    // The book it was about, kept while it fades away.
    const lastRef = useRef(props);
    if (visible) lastRef.current = props;
    const { book, title, author, stats, renderCover } = lastRef.current;
    const { onClose } = props;
    const reduceMotion = useReduceMotion();
    const { mounted, progress } = usePresence(visible, {
        duration: MOTION.standard,
        easing: MOTION.easing,
        reduceMotion,
    });
    const { colors } = useTheme();
    const { t } = useTranslation();
    const { width, height } = useWindowDimensions();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const appear = useRef(new Animated.Value(0)).current;
    const ribbon = useRef(new Animated.Value(0)).current;
    const statsAppear = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        if (!visible) return;
        appear.setValue(0);
        ribbon.setValue(0);
        Animated.sequence([
            Animated.timing(appear, {
                toValue: 1,
                duration: 360,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
            }),
            Animated.spring(ribbon, {
                toValue: 1,
                friction: 6,
                tension: 90,
                useNativeDriver: true,
            }),
        ]).start();
    }, [appear, ribbon, visible]);

    // The numbers come from the database a moment later; fade them in.
    const statsReady = !!stats;
    useEffect(() => {
        if (!statsReady) {
            statsAppear.setValue(0);
            return;
        }
        Animated.timing(statsAppear, {
            toValue: 1,
            duration: 280,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
        }).start();
    }, [statsAppear, statsReady]);

    if (!mounted || !book) return null;

    const tiles = [
        { key: 'words', value: stats?.wordCount, label: t('finished.statWords') },
        { key: 'days', value: stats?.days, label: t('finished.statDays') },
        { key: 'lookedUp', value: stats?.lookedUp, label: t('finished.statLookedUp') },
        { key: 'saved', value: stats?.saved, label: t('finished.statSaved') },
    ].filter((tile) => Number.isFinite(tile.value) && tile.value > 0);

    return (
        <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
            <Animated.View
                pointerEvents={visible ? 'auto' : 'none'}
                style={[styles.backdrop, { opacity: progress }]}
            >
                <View style={[StyleSheet.absoluteFill, styles.scrim]} />
                <Confetti width={width} height={height} colors={colors} />
                <Animated.View
                    style={[
                        styles.card,
                        {
                            opacity: appear,
                            transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
                        },
                    ]}
                    accessibilityLiveRegion="polite"
                >
                    <View style={styles.coverWrap}>
                        {book.dailyRead ? (
                            <DailyReadCover cover={book.dailyRead} width={COVER_WIDTH} height={COVER_HEIGHT} />
                        ) : (
                            <Book3D width={COVER_WIDTH} height={COVER_HEIGHT} radius={3}>
                                {renderCover?.(COVER_WIDTH, COVER_HEIGHT)}
                            </Book3D>
                        )}
                        <Animated.View
                            style={[
                                styles.ribbonSlot,
                                {
                                    opacity: ribbon.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 1] }),
                                    transform: [{ translateY: ribbon.interpolate({ inputRange: [0, 1], outputRange: [-26, 0] }) }],
                                },
                            ]}
                        >
                            <FinishedRibbon color={colors.accent} iconColor={colors.readerTappedWordText} />
                        </Animated.View>
                    </View>
                    <Text style={styles.title}>{t('finished.title')}</Text>
                    <Text style={styles.bookTitle} numberOfLines={2}>{title}</Text>
                    {author ? <Text style={styles.author} numberOfLines={1}>{author}</Text> : null}
                    {tiles.length > 0 ? (
                        <Animated.View style={[styles.tiles, { opacity: statsAppear }]}>
                            {tiles.map((tile) => (
                                <View key={tile.key} style={styles.tile}>
                                    <Text style={styles.tileValue}>{formatNumber(tile.value)}</Text>
                                    <Text style={styles.tileLabel} numberOfLines={2}>{tile.label}</Text>
                                </View>
                            ))}
                        </Animated.View>
                    ) : null}
                    <TouchableOpacity onPress={onClose} style={styles.button} accessibilityRole="button">
                        <Text style={styles.buttonText}>{t('finished.done')}</Text>
                    </TouchableOpacity>
                </Animated.View>
            </Animated.View>
        </Modal>
    );
};

const createStyles = (colors) => ({
    backdrop: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 28,
    },
    scrim: {
        backgroundColor: colors.overlay,
    },
    card: {
        width: '100%',
        maxWidth: 360,
        borderRadius: radii.sheet,
        backgroundColor: colors.surface,
        paddingTop: 28,
        paddingBottom: 22,
        paddingHorizontal: 22,
        alignItems: 'center',
        // A pop-up floats over the page: the one place a shadow belongs.
        shadowColor: colors.panelShadow,
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 1,
        shadowRadius: 28,
        elevation: 12,
    },
    coverWrap: {
        width: COVER_WIDTH,
        height: COVER_HEIGHT,
    },
    ribbonSlot: {
        position: 'absolute',
        top: 0,
        right: 12,
    },
    title: {
        marginTop: 22,
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 23,
        lineHeight: 28,
        color: colors.text,
        textAlign: 'center',
    },
    bookTitle: {
        marginTop: 6,
        fontFamily: fontFamilies.serifMedium,
        fontSize: 15,
        lineHeight: 22,
        color: colors.textSecondary,
        textAlign: 'center',
    },
    author: {
        marginTop: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
        textAlign: 'center',
    },
    tiles: {
        alignSelf: 'stretch',
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        rowGap: 8,
        marginTop: 22,
    },
    tile: {
        width: '48.5%',
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderRadius: radii.control,
        backgroundColor: colors.surfaceAssist,
    },
    tileValue: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 20,
        lineHeight: 26,
        color: colors.text,
    },
    tileLabel: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    button: {
        alignSelf: 'stretch',
        marginTop: 22,
        height: 52,
        borderRadius: radii.control,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.inkSlate,
    },
    buttonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        color: colors.white,
    },
});

export default BookFinishedModal;
