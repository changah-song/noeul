import { memo, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { localizeGeneratedSectionLabel } from '../../i18n/userFacing';
import { formatNumber } from '../../services/interfaceLanguage';
import { noteFilterCounts, noteRows } from '../../services/bookNotesList';
import { fontFamilies, useTheme } from '../../theme';
import { highlightFill, highlightSwatch } from './highlightColors';

const FILTER_LABELS = {
    all: 'notes.all',
    yellow: 'highlight.yellow',
    green: 'highlight.green',
    blue: 'highlight.blue',
    purple: 'highlight.purple',
    pink: 'highlight.pink',
    note: 'notes.withNote',
    bookmark: 'read.bookmarks',
};
const REMOVE_LABELS = {
    highlight: 'highlight.remove',
    bookmark: 'read.removeBookmark',
    note: 'read.deleteNote',
};

/**
 * BookNotesList — everything kept from the book (services/bookNotesList):
 * chapter by chapter in reading order, narrowed by the chips on top. A tap
 * goes to the passage; the bin takes it out (the reader offers Undo).
 */
const BookNotesList = ({ items, currentChapter = '', onSelect, onRemove }) => {
    const { t } = useTranslation();
    const { colors, mode } = useTheme();
    const [filter, setFilter] = useState('all');
    const filters = useMemo(() => noteFilterCounts(items), [items]);
    const shownFilter = filters.some(({ key }) => key === filter) ? filter : 'all';
    const rows = useMemo(() => noteRows(items, shownFilter), [items, shownFilter]);
    // The last one under a chip was removed: back to everything.
    useEffect(() => {
        if (shownFilter !== filter) setFilter(shownFilter);
    }, [filter, shownFilter]);

    if (items.length === 0) {
        return (
            <View style={styles.empty}>
                <Text style={[styles.emptyTitle, { color: colors.text }]}>{t('notes.emptyTitle')}</Text>
                <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>{t('notes.emptyBody')}</Text>
            </View>
        );
    }

    const renderChip = ({ key, count }) => {
        const selected = key === shownFilter;
        const ink = selected ? colors.readerPaper : colors.textSecondary;
        const icon = key === 'note' ? 'message-square' : (key === 'bookmark' ? 'bookmark' : null);
        const swatch = key !== 'all' && !icon;
        return (
            <Pressable
                key={key}
                onPress={() => setFilter(key)}
                style={[
                    styles.chip,
                    selected
                        ? { backgroundColor: colors.inkSlate, borderColor: colors.inkSlate }
                        : { borderColor: colors.border },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${t(FILTER_LABELS[key])}, ${formatNumber(count)}`}
                testID={`notes-filter-${key}`}
            >
                {swatch ? <View style={[styles.chipDot, { backgroundColor: highlightSwatch(key, mode) }]} /> : null}
                {icon ? <Feather name={icon} size={14} color={ink} /> : null}
                <Text style={[styles.chipText, { color: ink }]}>
                    {key === 'all' ? `${t('notes.all')} ${formatNumber(count)}` : formatNumber(count)}
                </Text>
            </Pressable>
        );
    };

    const renderRow = ({ item, index }) => {
        if (item.kind === 'chapter') {
            const here = item.title && item.title === currentChapter;
            return (
                <View style={styles.chapter} accessibilityRole="header">
                    <Text style={[styles.chapterText, { color: colors.textTertiary }]} numberOfLines={1}>
                        {localizeGeneratedSectionLabel(item.title, t) || t('read.untitledSection')}
                    </Text>
                    {here ? <Text style={[styles.hereText, { color: colors.textTertiary }]}>{t('read.youAreHere')}</Text> : null}
                </View>
            );
        }
        const where = item.progress != null
            ? t('common.percent', { value: formatNumber(Math.round(item.progress * 100)) })
            : '';
        return (
            <View
                style={[
                    styles.item,
                    { borderBottomColor: colors.glassEdge },
                    (!rows[index + 1] || rows[index + 1].kind === 'chapter') && styles.lastItem,
                ]}
            >
                <Pressable
                    disabled={item.kind === 'note'}
                    onPress={() => onSelect?.(item)}
                    style={({ pressed }) => [styles.itemBody, pressed && styles.pressed]}
                    accessibilityRole={item.kind === 'note' ? 'text' : 'button'}
                    testID={`notes-item-${item.id}`}
                >
                    {item.kind === 'highlight' ? (
                        <Text style={[styles.quote, { color: colors.readerBodyInk }]} numberOfLines={4}>
                            <Text style={{ backgroundColor: highlightFill(item.color, mode) }}>{item.text}</Text>
                        </Text>
                    ) : null}
                    {item.kind === 'bookmark' ? (
                        <View style={styles.bookmark}>
                            <MaterialCommunityIcons name="bookmark" size={17} color={colors.textTertiary} style={styles.bookmarkIcon} />
                            <Text style={[styles.quote, styles.bookmarkText, { color: colors.textSecondary }]} numberOfLines={2}>
                                {item.text || t('notes.bookmark')}
                            </Text>
                        </View>
                    ) : null}
                    {item.note ? <Text style={[styles.note, { color: colors.text }]}>{item.note}</Text> : null}
                    {where ? <Text style={[styles.where, { color: colors.textTertiary }]}>{where}</Text> : null}
                </Pressable>
                <Pressable
                    onPress={() => onRemove?.(item)}
                    style={({ pressed }) => [styles.bin, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={t(REMOVE_LABELS[item.kind])}
                    testID={`notes-remove-${item.id}`}
                >
                    <Feather name="trash-2" size={17} color={colors.textTertiary} />
                </Pressable>
            </View>
        );
    };

    return (
        <>
            {filters.length > 1 ? (
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.chips}
                    contentContainerStyle={styles.chipsContent}
                >
                    {filters.map(renderChip)}
                </ScrollView>
            ) : null}
            <FlatList
                data={rows}
                keyExtractor={(row) => row.key}
                renderItem={renderRow}
                style={styles.list}
                contentContainerStyle={styles.listContent}
                showsVerticalScrollIndicator={false}
                initialNumToRender={12}
            />
        </>
    );
};

const styles = StyleSheet.create({
    chips: {
        flexGrow: 0,
        flexShrink: 0,
    },
    chipsContent: {
        gap: 6,
        paddingHorizontal: 12,
        paddingTop: 10,
        paddingBottom: 4,
    },
    chip: {
        height: 40,
        minWidth: 48,
        paddingHorizontal: 12,
        borderRadius: 20,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
    },
    chipDot: {
        width: 12,
        height: 12,
        borderRadius: 6,
    },
    chipText: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 14,
        lineHeight: 19,
        fontVariant: ['tabular-nums'],
    },
    list: {
        flexGrow: 0,
        flexShrink: 1,
    },
    listContent: {
        paddingLeft: 20,
        paddingRight: 8,
        paddingBottom: 12,
    },
    chapter: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: 12,
        marginTop: 14,
        marginRight: 12,
    },
    chapterText: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 20,
    },
    hereText: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 20,
    },
    item: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    lastItem: {
        borderBottomWidth: 0,
    },
    itemBody: {
        flex: 1,
        minWidth: 0,
        paddingVertical: 12,
        paddingRight: 4,
    },
    pressed: {
        opacity: 0.5,
    },
    quote: {
        fontFamily: fontFamilies.krSerifRegular,
        fontSize: 16,
        lineHeight: 25,
    },
    bookmark: {
        flexDirection: 'row',
        gap: 8,
    },
    bookmarkIcon: {
        marginTop: 4,
    },
    bookmarkText: {
        flex: 1,
        fontSize: 15,
    },
    note: {
        marginTop: 5,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
    },
    where: {
        marginTop: 3,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        fontVariant: ['tabular-nums'],
    },
    bin: {
        width: 44,
        height: 44,
        marginTop: 4,
        alignItems: 'center',
        justifyContent: 'center',
    },
    empty: {
        paddingHorizontal: 20,
        paddingVertical: 26,
        gap: 6,
    },
    emptyTitle: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        lineHeight: 22,
    },
    emptyBody: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
    },
});

export default memo(BookNotesList);
