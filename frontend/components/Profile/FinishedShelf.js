import { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { formatNumber } from '../../services/interfaceLanguage';
import { fontFamilies, useTheme } from '../../theme';
import Book3D from '../Home/Book3D';
import BookCover from '../Home/BookCover';
import DailyReadCover from '../Home/DailyReadCover';

const SIDE = 24;
const GAP = 12;
const SHOWN = 4;
const COVER_MAX = 84;

/**
 * FinishedShelf — Profile's "Finished reads": how many, and the covers of the
 * latest. It opens the page with all of them (shared/FinishedReads.js).
 * `items` is from services/finishedReads.js.
 */
const FinishedShelf = ({ items, onPress }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const { width: screen } = useWindowDimensions();
    const width = Math.min(COVER_MAX, Math.floor((screen - SIDE * 2 - GAP * (SHOWN - 1)) / SHOWN));
    const height = Math.round(width * 1.47);
    const count = items.length > 0 ? formatNumber(items.length) : null;
    return (
        <TouchableOpacity
            activeOpacity={0.7}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={[t('finishedReads.title'), count].filter(Boolean).join(', ')}
            style={styles.section}
        >
            <View style={styles.headRow}>
                <Text style={styles.title} numberOfLines={1}>{t('finishedReads.title')}</Text>
                {count ? <Text style={styles.count}>{count}</Text> : null}
                <Feather name="chevron-right" size={18} color={colors.textTertiary} />
            </View>
            {count ? (
                <View style={styles.covers}>
                    {items.slice(0, SHOWN).map(({ uri, book, dailyRead }) => (dailyRead ? (
                        <DailyReadCover key={uri} cover={dailyRead} width={width} height={height} mini shadowOpacity={0} />
                    ) : (
                        <Book3D key={uri} width={width} height={height} radius={3} shadowOpacity={0}>
                            <BookCover book={book} width={width} height={height} titleStyle={styles.coverTitle} />
                        </Book3D>
                    )))}
                </View>
            ) : <Text style={styles.empty}>{t('finishedReads.empty')}</Text>}
        </TouchableOpacity>
    );
};

const createStyles = (colors) => StyleSheet.create({
    section: {
        paddingHorizontal: SIDE,
        paddingVertical: 18,
    },
    headRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    title: {
        flex: 1,
        minWidth: 0,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        lineHeight: 22,
        color: colors.text,
    },
    count: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 16,
        lineHeight: 22,
        color: colors.textTertiary,
    },
    covers: {
        marginTop: 14,
        flexDirection: 'row',
        gap: GAP,
    },
    coverTitle: {
        fontSize: 11,
        lineHeight: 14,
    },
    empty: {
        marginTop: 4,
        marginRight: 24,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textTertiary,
    },
});

export default FinishedShelf;
