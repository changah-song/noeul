import { useEffect, useMemo, useState } from 'react';
import { BackHandler, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { useNavigationButtonsInset } from '../../hooks/useNavigationButtonsInset';
import { formatDate } from '../../services/interfaceLanguage';
import { fontFamilies, Motion, Spacing, useTheme } from '../../theme';
import Book3D from '../Home/Book3D';
import BookCover, { getBookAuthor, getBookTitle } from '../Home/BookCover';
import DailyReadCover, { readingSerif } from '../Home/DailyReadCover';
import ShelfTabs from '../Home/ShelfTabs';

const COVER_WIDTH = 48;
const COVER_HEIGHT = 70;

// One finished read: its cover, its title, the title in the reader's own
// language (or a book's author), and what it is and when it was finished.
const FinishedRow = ({ item, onPress, styles, colors }) => {
    const { t, language } = useTranslation();
    const { book, dailyRead, kind } = item;
    const title = dailyRead ? dailyRead.title : getBookTitle(book, t);
    const under = dailyRead ? dailyRead.localTitle : getBookAuthor(book, t);
    const name = {
        book: t('home.book'),
        article: t('home.dailyReads.article'),
        classic: dailyRead?.bookLocalTitle || dailyRead?.bookTitle || t('home.dailyReads.classic'),
    }[kind];
    const meta = [
        name,
        dailyRead?.episode ? t('home.dailyReads.episodeShort', { episode: dailyRead.episode }) : null,
        item.finishedAt ? formatDate(new Date(item.finishedAt), { year: 'numeric', month: 'short', day: 'numeric' }, language) : null,
    ].filter(Boolean).join(' · ');
    return (
        <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={[title, under, meta].filter(Boolean).join(', ')}
            activeOpacity={Motion.pressedOpacity}
            onPress={() => onPress(item)}
            style={styles.row}
        >
            {dailyRead ? (
                <DailyReadCover cover={dailyRead} width={COVER_WIDTH} height={COVER_HEIGHT} mini shadowOpacity={0.4} />
            ) : (
                <Book3D width={COVER_WIDTH} height={COVER_HEIGHT} radius={2} shadowOpacity={0.4}>
                    <BookCover book={book} width={COVER_WIDTH} height={COVER_HEIGHT} artOnly />
                </Book3D>
            )}
            <View style={styles.copy}>
                <Text style={[styles.title, readingSerif(book.language)]} numberOfLines={2}>{title}</Text>
                {under ? <Text style={styles.under} numberOfLines={1}>{under}</Text> : null}
                <Text style={styles.meta} numberOfLines={1}>{meta}</Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.textSubtle} />
        </TouchableOpacity>
    );
};

/**
 * FinishedReads — the page behind Profile's "Finished reads" row: the books,
 * articles and classic episodes read to the end, latest first, all together or
 * one kind at a time. `items` is from services/finishedReads.js; `onOpen(item)`
 * reads one again.
 */
const FinishedReads = ({ items, onOpen, onClose }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const bottomInset = useNavigationButtonsInset();
    const [filter, setFilter] = useState('all');

    useEffect(() => {
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            onClose();
            return true;
        });
        return () => subscription.remove();
    }, [onClose]);

    const tabs = [
        ['all', t('finishedReads.all')],
        ['book', t('home.books')],
        ['article', t('finishedReads.articles')],
        ['classic', t('finishedReads.classics')],
    ].map(([id, label]) => ({ id, label, onPress: () => setFilter(id) }));
    const shown = filter === 'all' ? items : items.filter((item) => item.kind === filter);

    return (
        <View style={styles.page}>
            <View style={styles.header}>
                <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={t('common.back')}
                    onPress={onClose}
                    style={styles.back}
                >
                    <Feather name="chevron-left" size={22} color={colors.text} />
                </TouchableOpacity>
                <Text style={styles.heading} accessibilityRole="header">{t('finishedReads.title')}</Text>
            </View>
            <ShelfTabs tabs={tabs} activeId={filter} style={styles.tabs} />
            <FlatList
                data={shown}
                keyExtractor={(item) => item.uri}
                renderItem={({ item }) => <FinishedRow item={item} onPress={onOpen} styles={styles} colors={colors} />}
                ListEmptyComponent={<Text style={styles.empty}>{t('finishedReads.empty')}</Text>}
                contentContainerStyle={{ paddingBottom: 32 + bottomInset }}
                showsVerticalScrollIndicator={false}
            />
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    page: {
        flex: 1,
        backgroundColor: colors.bgPage,
    },
    header: {
        height: 56,
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 12,
        paddingRight: 24,
        gap: 4,
    },
    back: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    heading: {
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 21,
        lineHeight: 27,
        color: colors.text,
    },
    tabs: {
        marginHorizontal: 24,
        marginBottom: Spacing.xs,
    },
    row: {
        marginHorizontal: 24,
        paddingVertical: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
    },
    copy: {
        flex: 1,
        minWidth: 0,
    },
    title: {
        fontSize: 17,
        lineHeight: 24,
        color: colors.text,
    },
    under: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 14,
        lineHeight: 20,
        color: colors.text,
    },
    meta: {
        marginTop: 2,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12.5,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    empty: {
        marginTop: 40,
        marginHorizontal: 40,
        textAlign: 'center',
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
        color: colors.textSecondary,
    },
});

export default FinishedReads;
