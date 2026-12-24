import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { fontFamilies, radii, useTheme } from '../../theme';
import { useTranslation } from '../../hooks/useTranslation';
import { formatDate, formatNumber } from '../../services/interfaceLanguage';
import { learnedByMonth } from '../../services/learnedByMonth';
import { getLearnedWords, getWordStats } from '../../services/Database';
import { savedWordMeaning } from '../../services/audioReview';
import CardModal from '../ui/CardModal';
import Placeholder from '../ui/Placeholder';

const OPEN_WAIT_MS = 150;

/**
 * WordStatsCard — Profile's "Your words": how many new words the reader has
 * met (looked up or saved), how many they are learning (saved, still
 * highlighted) and how many they have learned (saved words that faded out
 * while reading). The counts are read from the reader's own history
 * (Database.getWordStats), not estimated. Under "Learned", how many came
 * this month; tapping it lists the words by the month they were learned.
 */
const WordStatsCard = ({ ownerId, profileId, language, navigation }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const [stats, setStats] = useState(null);
    const [learnedWords, setLearnedWords] = useState(null);
    const [showLearned, setShowLearned] = useState(false);
    const [version, setVersion] = useState(0);

    // Counts change while reading: read them again whenever Profile is shown.
    useEffect(() => navigation?.addListener?.('focus', () => setVersion((value) => value + 1)), [navigation]);

    useEffect(() => {
        let cancelled = false;
        getWordStats({ ownerId, profileId, language })
            .then((next) => {
                if (!cancelled) setStats(next);
            })
            .catch((error) => {
                console.warn('[WordStatsCard] Failed to read word stats:', error?.message ?? error);
            });
        return () => {
            cancelled = true;
        };
    }, [language, ownerId, profileId, version]);

    // The words are read first, so the card opens at its full size. If that
    // takes a moment it opens with their place kept.
    const openLearned = useCallback(async () => {
        setLearnedWords(null);
        const timer = setTimeout(() => setShowLearned(true), OPEN_WAIT_MS);
        let words = [];
        try {
            words = await getLearnedWords({ ownerId, profileId, language });
        } catch (error) {
            console.warn('[WordStatsCard] Failed to read learned words:', error?.message ?? error);
        }
        clearTimeout(timer);
        setLearnedWords(words);
        setShowLearned(true);
    }, [language, ownerId, profileId]);

    if (!stats) {
        // The card's own shape while the counts are read.
        return (
            <View style={styles.card}>
                {['44%', '34%', '40%'].map((width, index) => (
                    <Fragment key={width}>
                        {index > 0 ? <View style={styles.cellDivider} /> : null}
                        <View style={styles.cell}>
                            <Placeholder colors={colors} width={width} height={18} style={styles.waitingValue} />
                            <Placeholder colors={colors} width="70%" height={11} />
                        </View>
                    </Fragment>
                ))}
            </View>
        );
    }

    const cells = [
        { key: 'met', value: stats.met, label: t('wordStats.met') },
        { key: 'learning', value: stats.learning, label: t('wordStats.learning') },
        {
            key: 'learned',
            value: stats.learned,
            label: t('wordStats.learned'),
            note: stats.learnedThisMonth > 0
                ? t('wordStats.learnedThisMonth', { count: formatNumber(stats.learnedThisMonth) })
                : '',
            onPress: openLearned,
        },
    ];
    const learnedGroups = learnedByMonth(learnedWords ?? []);
    const monthLabel = (group) => {
        if (group.current) return t('wordStats.thisMonth');
        return group.month ? formatDate(group.month, { month: 'long', year: 'numeric' }) : '';
    };

    return (
        <>
            <View style={styles.card}>
                {cells.map((cell, index) => {
                    const body = (
                        <>
                            <Text style={styles.value}>{formatNumber(cell.value)}</Text>
                            <View style={styles.labelRow}>
                                <Text style={styles.label} numberOfLines={2}>{cell.label}</Text>
                                {cell.onPress ? <Feather name="chevron-right" size={14} color={colors.textTertiary} /> : null}
                            </View>
                            {cell.note ? <Text style={styles.note} numberOfLines={1}>{cell.note}</Text> : null}
                        </>
                    );
                    const cellStyle = styles.cell;
                    return (
                        <Fragment key={cell.key}>
                            {/* A short vertical hairline between the cells. */}
                            {index > 0 ? <View style={styles.cellDivider} /> : null}
                            {cell.onPress ? (
                                <TouchableOpacity
                                    style={cellStyle}
                                    activeOpacity={0.7}
                                    onPress={cell.onPress}
                                    accessibilityRole="button"
                                    accessibilityLabel={[cell.label, formatNumber(cell.value), cell.note].filter(Boolean).join(', ')}
                                    accessibilityHint={t('wordStats.learnedOpenHint')}
                                >
                                    {body}
                                </TouchableOpacity>
                            ) : (
                                <View
                                    style={cellStyle}
                                    accessible
                                    accessibilityLabel={`${cell.label}, ${formatNumber(cell.value)}`}
                                >
                                    {body}
                                </View>
                            )}
                        </Fragment>
                    );
                })}
            </View>

            <CardModal
                visible={showLearned}
                onClose={() => setShowLearned(false)}
                colors={colors}
                closeLabel={t('common.done')}
                cardStyle={styles.sheet}
            >
                <View style={styles.sheetHeader}>
                    <Text style={styles.sheetTitle}>{t('wordStats.learnedTitle')}</Text>
                    <TouchableOpacity
                        onPress={() => setShowLearned(false)}
                        style={styles.closeButton}
                        accessibilityRole="button"
                        accessibilityLabel={t('common.done')}
                    >
                        <Feather name="x" size={20} color={colors.textMuted} />
                    </TouchableOpacity>
                </View>
                <Text style={styles.sheetNote}>{t('wordStats.learnedNote')}</Text>
                {!learnedWords ? (
                    <View style={styles.waitingList}>
                        {['38%', '52%', '30%'].map((width) => (
                            <View key={width} style={styles.wordRow}>
                                <Placeholder colors={colors} width={width} height={15} />
                                <Placeholder colors={colors} width="64%" height={11} style={styles.waitingDef} />
                            </View>
                        ))}
                    </View>
                ) : learnedWords.length === 0 ? (
                    <Text style={styles.empty}>{t('learn.learnedEmptyTitle')}</Text>
                ) : (
                    <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
                        {learnedGroups.map((group) => (
                            <View key={group.key ?? 'undated'} style={styles.monthGroup}>
                                {monthLabel(group) ? (
                                    <View style={styles.monthHeading} accessibilityRole="header">
                                        <Text style={styles.monthName}>{monthLabel(group)}</Text>
                                        <Text style={styles.monthCount}>{formatNumber(group.words.length)}</Text>
                                    </View>
                                ) : null}
                                {group.words.map((row, index) => (
                                    <View key={row.id} style={[styles.wordRow, index > 0 && styles.wordRowDivider]}>
                                        <Text style={styles.word}>{row.word}</Text>
                                        {row.def ? <Text style={styles.def} numberOfLines={2}>{savedWordMeaning(row)}</Text> : null}
                                    </View>
                                ))}
                            </View>
                        ))}
                    </ScrollView>
                )}
            </CardModal>
        </>
    );
};

const createStyles = (colors) => ({
    card: {
        marginHorizontal: 24,
        borderRadius: radii.control,
        borderWidth: 1,
        borderColor: colors.divider,
        backgroundColor: colors.surface,
        flexDirection: 'row',
        // Cells stretch to the tallest one and keep their numbers on one top
        // line, so a label that wraps to two lines can't push its number up.
        alignItems: 'stretch',
        overflow: 'hidden',
    },
    cell: {
        flex: 1,
        minWidth: 0,
        minHeight: 72,
        justifyContent: 'flex-start',
        paddingVertical: 12,
        paddingHorizontal: 16,
    },
    cellDivider: {
        alignSelf: 'center',
        width: 1,
        height: 40,
        backgroundColor: colors.divider,
    },
    value: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 20,
        lineHeight: 26,
        color: colors.text,
    },
    // "+12 this month" under the Learned count.
    note: {
        marginTop: 2,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 16,
        color: colors.textMuted,
        fontVariant: ['tabular-nums'],
    },
    monthGroup: {
        paddingBottom: 4,
    },
    // A month's name and its count, small caps-like over its words.
    monthHeading: {
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        paddingTop: 14,
        paddingBottom: 6,
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
    },
    monthName: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 12,
        lineHeight: 16,
        letterSpacing: 0.6,
        textTransform: 'uppercase',
        color: colors.textTertiary,
    },
    monthCount: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 16,
        color: colors.textTertiary,
        fontVariant: ['tabular-nums'],
    },
    labelRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
    },
    label: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    sheet: {
        gap: 0,
    },
    waitingValue: {
        marginTop: 4,
        marginBottom: 9,
    },
    waitingList: {
        paddingTop: 6,
    },
    waitingDef: {
        marginTop: 6,
    },
    sheetHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    sheetTitle: {
        flex: 1,
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 21,
        lineHeight: 28,
        color: colors.text,
    },
    closeButton: {
        width: 44,
        height: 44,
        marginRight: -12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sheetNote: {
        marginBottom: 8,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textMuted,
    },
    empty: {
        paddingVertical: 20,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 20,
        color: colors.textTertiary,
    },
    list: {
        flexGrow: 0,
        flexShrink: 1,
    },
    wordRow: {
        paddingVertical: 10,
        gap: 2,
    },
    wordRowDivider: {
        borderTopWidth: 1,
        borderTopColor: colors.divider,
    },
    word: {
        fontFamily: fontFamilies.krSerifSemiBold,
        fontSize: 17,
        lineHeight: 24,
        color: colors.text,
    },
    def: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textMuted,
    },
});

export default WordStatsCard;
