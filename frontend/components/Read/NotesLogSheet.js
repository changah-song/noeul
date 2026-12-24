import React, { memo, useMemo, useState } from 'react';
import skipWhileHidden from './skipWhileHidden';
import {
    View,
    Text,
    TouchableOpacity,
    ScrollView,
    StyleSheet,
} from 'react-native';
import { Feather, MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { localizeGeneratedSectionLabel } from '../../i18n/userFacing';
import { formatDate, formatNumber } from '../../services/interfaceLanguage';
import { fontFamilies } from '../../theme';
import BottomSheet from '../ui/BottomSheet';
import ConfirmDialog from '../ui/ConfirmDialog';
import {
    SHEET_PADDING,
    SheetEmptyState,
    SheetHandle,
    SheetHeader,
    createSheetChromeStyles,
} from './ReaderSettingsControls';

const formatNoteDate = (iso, language = undefined) => (
    formatDate(iso, { month: 'short', day: 'numeric', year: 'numeric' }, language)
);

// Bookmarks store a 0-based page index within the chapter; readers count from 1.
// The chapter's page count is only known when the bookmark was taken from a page
// event, so fall back to the bare page number when it's missing.
const pageLabel = (t, bookmark) => {
    if (!Number.isInteger(bookmark?.pageIndex)) return null;
    const page = bookmark.pageIndex + 1;
    return Number.isInteger(bookmark.pagesInChapter) && bookmark.pagesInChapter > 0
        ? t('read.bookmarkPageOf', { page, total: bookmark.pagesInChapter })
        : t('read.bookmarkPage', { page });
};

/**
 * NotesLogSheet — the reader's checkpoints: bookmarked positions plus the log of
 * notes-to-self left in a book, newest first, reached from the reader menu's
 * "Checkpoints" row. Tapping a bookmark jumps the reader back to that spot;
 * pressing its bookmark icon removes it. Notes are view + delete; new notes are
 * written by long-pressing the header bookmark icon.
 */
const NotesLogSheet = ({
    visible,
    colors,
    insets,
    bookmarks = [],
    notes = [],
    onSelectBookmark,
    onDeleteBookmark,
    onDelete,
    onClose,
}) => {
    const { t, language } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const chrome = useMemo(() => createSheetChromeStyles(colors, insets), [colors, insets]);
    const [pendingDeleteId, setPendingDeleteId] = useState(null);

    const confirmDelete = () => {
        if (pendingDeleteId != null) {
            onDelete?.(pendingDeleteId);
        }
        setPendingDeleteId(null);
    };
    const cancelDelete = () => setPendingDeleteId(null);

    return (
        <BottomSheet
            visible={visible}
            onClose={onClose}
            onBack={pendingDeleteId != null ? cancelDelete : onClose}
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
                        title={t('read.checkpoints')}
                        onClose={onClose}
                        closeLabel={t('common.close')}
                    />
                </>
            )}
            overlay={(
                <ConfirmDialog
                    inline
                    visible={visible && pendingDeleteId != null}
                    colors={colors}
                    title={t('read.deleteNoteConfirmTitle')}
                    body={t('read.deleteNoteConfirmBody')}
                    cancelLabel={t('common.cancel')}
                    confirmLabel={t('common.delete')}
                    destructive
                    onCancel={cancelDelete}
                    onConfirm={confirmDelete}
                />
            )}
        >
            {bookmarks.length === 0 && notes.length === 0 ? (
                <SheetEmptyState
                    styles={chrome}
                    colors={colors}
                    icon="bookmark"
                    title={t('read.checkpointsEmptyTitle')}
                    body={t('read.checkpointsEmptyBody')}
                />
            ) : (
                <ScrollView
                    style={styles.scroll}
                    contentContainerStyle={styles.scrollContent}
                    showsVerticalScrollIndicator={false}
                >
                    {bookmarks.length > 0 ? (
                        <View>
                            <Text style={[chrome.sectionLabel, styles.sectionLabel]}>{t('read.bookmarksSection')}</Text>
                            {bookmarks.map((bookmark) => (
                                <TouchableOpacity
                                    key={bookmark.id}
                                    style={styles.bookmarkRow}
                                    onPress={() => onSelectBookmark?.(bookmark)}
                                    activeOpacity={0.7}
                                    accessibilityRole="button"
                                >
                                    <View style={styles.bookmarkBody}>
                                        <Text style={styles.bookmarkLabel} numberOfLines={1}>
                                            {[
                                                localizeGeneratedSectionLabel(bookmark.chapterLabel, t),
                                                pageLabel(t, bookmark),
                                            ].filter(Boolean).join('  ·  ')}
                                        </Text>
                                        <Text style={styles.bookmarkMeta}>
                                            {[
                                                formatNoteDate(bookmark.createdAt, language),
                                                typeof bookmark.progress === 'number'
                                                    ? t('common.percent', { value: formatNumber(Math.round(bookmark.progress * 100)) })
                                                    : null,
                                            ].filter(Boolean).join('  ·  ')}
                                        </Text>
                                    </View>
                                    <TouchableOpacity
                                        onPress={() => onDeleteBookmark?.(bookmark.id)}
                                        style={styles.rowAction}
                                        accessibilityRole="button"
                                        accessibilityLabel={t('read.removeBookmark')}
                                    >
                                        <MaterialIcons name="bookmark" size={20} color={colors.inkSlate} />
                                    </TouchableOpacity>
                                </TouchableOpacity>
                            ))}
                        </View>
                    ) : null}

                    {notes.length > 0 ? (
                        <View style={bookmarks.length > 0 ? styles.notesSection : null}>
                            <Text style={[chrome.sectionLabel, styles.sectionLabel]}>{t('read.notesSection')}</Text>
                            {notes.map((item) => (
                                <View key={item.id} style={styles.noteRow}>
                                    <View style={styles.noteMetaRow}>
                                        <Text style={styles.noteMeta}>
                                            {[formatNoteDate(item.createdAt, language), localizeGeneratedSectionLabel(item.chapterLabel, t)]
                                                .filter(Boolean)
                                                .join('  ·  ')}
                                        </Text>
                                        {onDelete ? (
                                            <TouchableOpacity
                                                onPress={() => setPendingDeleteId(item.id)}
                                                style={styles.rowAction}
                                                accessibilityRole="button"
                                                accessibilityLabel={t('read.deleteNote')}
                                            >
                                                <Feather name="trash-2" size={16} color={colors.textSubtle} />
                                            </TouchableOpacity>
                                        ) : null}
                                    </View>
                                    <Text style={styles.noteText}>{item.note}</Text>
                                </View>
                            ))}
                        </View>
                    ) : null}
                </ScrollView>
            )}
        </BottomSheet>
    );
};

const createStyles = (colors) => StyleSheet.create({
    sheet: {
        maxHeight: '80%',
    },
    scroll: { flexGrow: 0 },
    scrollContent: {
        paddingHorizontal: SHEET_PADDING,
        paddingTop: 8,
    },
    sectionLabel: {
        marginTop: 8,
        marginBottom: 2,
    },
    bookmarkRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 60,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
    },
    bookmarkBody: {
        flex: 1,
        gap: 2,
    },
    bookmarkLabel: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 15,
        lineHeight: 20,
        color: colors.text,
    },
    bookmarkMeta: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    rowAction: {
        width: 44,
        height: 44,
        marginRight: -10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    notesSection: {
        marginTop: 16,
    },
    noteRow: {
        paddingTop: 4,
        paddingBottom: 12,
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
    },
    noteMetaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    noteMeta: {
        flex: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    noteText: {
        fontFamily: fontFamilies.krSerifRegular ?? fontFamilies.sansRegular,
        fontSize: 16,
        lineHeight: 24,
        color: colors.text,
    },
});

export default memo(NotesLogSheet, skipWhileHidden);
