import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import skipWhileHidden from './skipWhileHidden';
import {
    View,
    Text,
    TouchableOpacity,
    TextInput,
    StyleSheet,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { fontFamilies } from '../../theme';
import BottomSheet from '../ui/BottomSheet';
import {
    SHEET_PADDING,
    SheetHandle,
    SheetHeader,
    createSheetChromeStyles,
} from './ReaderSettingsControls';

/**
 * BeforeYouGoSheet — a note to the reader's future self, opened by long-pressing
 * the header bookmark icon. Word candidates used to live here too, but now have
 * a dedicated home in the saved-words panel (opened from the top-bar count
 * pill), so this sheet is note-only. Saving keeps the book open — the sheet just
 * closes, and the note appears in the checkpoints sheet.
 */
const BeforeYouGoSheet = ({
    visible,
    colors,
    insets,
    onSaveNote,
    onClose,
}) => {
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const chrome = useMemo(() => createSheetChromeStyles(colors, insets), [colors, insets]);
    // The shared header with this sheet's title at 22.
    const headerStyles = useMemo(() => ({ ...chrome, title: [chrome.title, styles.title] }), [chrome, styles]);

    const [note, setNote] = useState('');
    const [saving, setSaving] = useState(false);
    const [saveFailed, setSaveFailed] = useState(false);
    const savingRef = useRef(false);

    // Empty each time it opens.
    useEffect(() => {
        if (!visible) return;
        setNote('');
        setSaveFailed(false);
    }, [visible]);

    // Close only once the note is stored: the save handler resolves null (or
    // throws) on failure, and closing then would throw away what was typed.
    const saveNote = async () => {
        if (savingRef.current) return;
        const trimmed = note.trim();
        if (!trimmed) {
            onClose?.();
            return;
        }
        savingRef.current = true;
        setSaving(true);
        setSaveFailed(false);
        let saved = false;
        try {
            const result = await onSaveNote?.(trimmed);
            saved = result != null;
        } catch {
            saved = false;
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
        if (saved) {
            onClose?.();
        } else {
            setSaveFailed(true);
        }
    };

    return (
        <BottomSheet
            visible={visible}
            onClose={onClose}
            colors={colors}
            insets={insets}
            closeLabel={t('common.close')}
            avoidKeyboard
            sheetStyle={[chrome.sheet, styles.sheet]}
            top={(
                <>
                    <SheetHandle styles={chrome} />
                    <SheetHeader
                        styles={headerStyles}
                        colors={colors}
                        title={t('read.notePromptTitle')}
                        onClose={onClose}
                        closeLabel={t('common.close')}
                    />
                </>
            )}
        >
            <View style={styles.body}>
                <Text style={styles.subtitle}>{t('read.notePromptSubtitle')}</Text>

                <Text style={styles.inputLabel}>{t('home.noteToSelfLabel')}</Text>
                <TextInput
                    style={styles.noteInput}
                    value={note}
                    onChangeText={(text) => {
                        setNote(text);
                        if (saveFailed) setSaveFailed(false);
                    }}
                    placeholder={t('read.notePlaceholder')}
                    placeholderTextColor={colors.textTertiary}
                    accessibilityLabel={t('home.noteToSelfLabel')}
                    multiline
                    textAlignVertical="top"
                    autoFocus
                />

                {saveFailed ? (
                    <Text style={styles.errorText} accessibilityRole="alert">
                        {t('lookup.saveFailed')}
                    </Text>
                ) : null}

                <View style={styles.footer}>
                    <TouchableOpacity
                        onPress={onClose}
                        style={styles.secondaryButton}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                    >
                        <Text style={styles.secondaryButtonText}>{t('common.close')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        onPress={saveNote}
                        disabled={!note.trim() || saving}
                        style={[styles.primaryButton, (!note.trim() || saving) && styles.primaryButtonDisabled]}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: !note.trim() || saving }}
                    >
                        <Feather name="check" size={18} color={colors.white} />
                        <Text style={styles.primaryButtonText}>{t('common.save')}</Text>
                    </TouchableOpacity>
                </View>
            </View>
        </BottomSheet>
    );
};

const createStyles = (colors) => StyleSheet.create({
    sheet: {
        maxHeight: '86%',
    },
    title: {
        fontSize: 22,
        lineHeight: 28,
    },
    body: {
        paddingHorizontal: SHEET_PADDING,
    },
    subtitle: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
        color: colors.textSecondary,
        marginTop: 2,
    },
    // Section-label style above the input.
    inputLabel: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
        marginTop: 18,
        marginBottom: 6,
    },
    noteInput: {
        minHeight: 132,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 14,
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 14,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 16,
        lineHeight: 24,
        color: colors.text,
        backgroundColor: colors.surface,
        marginBottom: 12,
    },
    errorText: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.danger,
        marginTop: -4,
        marginBottom: 6,
    },
    footer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginTop: 4,
    },
    secondaryButton: {
        width: 112,
        height: 52,
        paddingHorizontal: 12,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
        alignItems: 'center',
        justifyContent: 'center',
    },
    secondaryButtonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        color: colors.text,
    },
    primaryButton: {
        flex: 1,
        height: 52,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingHorizontal: 18,
        borderRadius: 14,
        backgroundColor: colors.inkSlate,
    },
    primaryButtonDisabled: { opacity: 0.4 },
    primaryButtonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        color: colors.white,
    },
});

export default memo(BeforeYouGoSheet, skipWhileHidden);
