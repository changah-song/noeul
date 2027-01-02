import React, { memo, useEffect, useMemo, useState } from 'react';
import skipWhileHidden from './skipWhileHidden';
import {
    View,
    Text,
    ScrollView,
    StyleSheet,
} from 'react-native';
import { useTranslation } from '../../hooks/useTranslation';
import { formatDate } from '../../services/interfaceLanguage';
import { fontFamilies, serifForText } from '../../theme';
import BottomSheet from '../ui/BottomSheet';
import Placeholder from '../ui/Placeholder';
import { savedWordMeaning } from '../../services/audioReview';
import CandidateCard from '../vocab/CandidateCard';
import {
    SHEET_PADDING,
    SegmentedTabs,
    SheetEmptyState,
    SheetHandle,
    SheetHeader,
    createReaderSettingsControlStyles,
    createSheetChromeStyles,
} from './ReaderSettingsControls';

// A short saved date for the row's status column ("Oct 20").
const formatSavedDate = (value, language) => {
    if (!value) return '';
    return formatDate(value, { month: 'short', day: 'numeric' }, language);
};

/**
 * SavedWordsPanel — the reader's word tracker. Opened from the top-bar count
 * pill, it has two tabs:
 *   • Saved     — the words the reader has kept while in *this* book.
 *   • Suggested — unsaved words worth keeping (from the candidate model), each
 *                 saveable on the spot.
 * This is the on-demand home for candidates; the "before you go" exit sheet now
 * only handles the note-to-self. `title` overrides the sheet title (defaults to
 * "Saved in this book").
 */
const SavedWordsPanel = ({
    visible,
    colors,
    insets,
    savedWords = [],
    candidates = [],
    candidatesLoading = false,
    savedStems,
    onSaveCandidate,
    onClose,
    initialTab = 'saved',
    title,
}) => {
    const { t, language } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const chrome = useMemo(() => createSheetChromeStyles(colors, insets), [colors, insets]);
    const controlStyles = useMemo(() => createReaderSettingsControlStyles(colors), [colors]);
    const [tab, setTab] = useState(initialTab);

    useEffect(() => {
        if (visible) setTab(initialTab);
    }, [visible, initialTab]);

    const savedSet = savedStems instanceof Set ? savedStems : new Set();

    return (
        <BottomSheet
            visible={visible}
            onClose={onClose}
            colors={colors}
            insets={insets}
            closeLabel={t('common.close')}
            sheetStyle={[chrome.sheet, styles.sheet]}
            top={(
                <>
                    <SheetHandle styles={chrome} />
                    <SheetHeader
                        styles={chrome}
                        colors={colors}
                        title={title ?? t('read.savedPanelTitle')}
                        onClose={onClose}
                        closeLabel={t('common.close')}
                    />
                    <SegmentedTabs
                        styles={controlStyles}
                        style={styles.tabs}
                        value={tab}
                        onChange={setTab}
                        options={[
                            { value: 'saved', label: t('read.savedTab', { count: savedWords.length }) },
                            { value: 'suggested', label: t('read.suggestedTab') },
                        ]}
                    />
                </>
            )}
        >
            {tab === 'saved' ? (
                savedWords.length === 0 ? (
                    <SheetEmptyState
                        styles={chrome}
                        colors={colors}
                        icon="bookmark"
                        title={t('read.savedEmptyTitle')}
                        body={t('read.savedEmptyBody')}
                    />
                ) : (
                    <ScrollView
                        style={styles.scroll}
                        contentContainerStyle={styles.scrollContent}
                        showsVerticalScrollIndicator={false}
                    >
                        {savedWords.map((entry) => {
                            const status = entry.source === 'ai'
                                ? t('read.aiExplainedTag')
                                : formatSavedDate(entry.createdAt, language);
                            return (
                                <View key={entry.id ?? entry.word} style={styles.savedRow}>
                                    <View style={styles.savedBody}>
                                        <View style={styles.savedHeadwordRow}>
                                            <Text style={[styles.savedWord, serifForText(entry.word)]}>{entry.word}</Text>
                                            {entry.hanja ? (
                                                <Text style={styles.savedHanja}>{entry.hanja}</Text>
                                            ) : null}
                                        </View>
                                        {entry.def ? (
                                            <Text style={styles.savedDef} numberOfLines={2}>{savedWordMeaning(entry)}</Text>
                                        ) : null}
                                    </View>
                                    {status ? (
                                        <Text style={styles.savedStatus} numberOfLines={1}>{status}</Text>
                                    ) : null}
                                </View>
                            );
                        })}
                    </ScrollView>
                )
            ) : (
                candidatesLoading ? (
                    <View style={[styles.scrollContent, styles.loadingWrap]} accessibilityLabel={t('common.loading')}>
                        {[0, 1, 2].map((row) => (
                            <Placeholder key={row} colors={colors} height={84} radius={14} />
                        ))}
                    </View>
                ) : candidates.length === 0 ? (
                    <SheetEmptyState
                        styles={chrome}
                        colors={colors}
                        icon="feather"
                        title={t('read.suggestedEmptyTitle')}
                        body={t('read.suggestedEmptyBody')}
                    />
                ) : (
                    <>
                        <Text style={styles.suggestedHint}>{t('read.suggestedHint')}</Text>
                        <ScrollView
                            style={styles.scroll}
                            contentContainerStyle={[styles.scrollContent, styles.suggestedContent]}
                            showsVerticalScrollIndicator={false}
                        >
                            {candidates.map((candidate) => (
                                <CandidateCard
                                    key={candidate.stem}
                                    candidate={candidate}
                                    colors={colors}
                                    saved={savedSet.has(candidate.stem)}
                                    onSave={onSaveCandidate}
                                />
                            ))}
                        </ScrollView>
                    </>
                )
            )}
        </BottomSheet>
    );
};

const createStyles = (colors) => StyleSheet.create({
    sheet: {
        maxHeight: '86%',
        minHeight: '48%',
    },
    tabs: {
        marginTop: 12,
        marginHorizontal: SHEET_PADDING,
    },
    scroll: { flexGrow: 0 },
    scrollContent: {
        paddingHorizontal: SHEET_PADDING,
        paddingTop: 6,
        paddingBottom: 8,
    },
    suggestedContent: {
        gap: 10,
    },
    savedRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
    },
    savedBody: {
        flex: 1,
        gap: 2,
    },
    savedHeadwordRow: {
        flexDirection: 'row',
        alignItems: 'baseline',
        gap: 6,
    },
    savedWord: {
        fontFamily: fontFamilies.krSerifSemiBold,
        fontSize: 18,
        lineHeight: 26,
        color: colors.text,
    },
    savedHanja: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        color: colors.textTertiary,
    },
    savedDef: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textMuted,
    },
    savedStatus: {
        maxWidth: '35%',
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 16,
        color: colors.textTertiary,
    },
    suggestedHint: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
        marginTop: 12,
        paddingHorizontal: SHEET_PADDING,
    },
    // Three cards' worth, where the suggestions will be.
    loadingWrap: {
        marginTop: 36,
        gap: 10,
    },
});

export default memo(SavedWordsPanel, skipWhileHidden);
