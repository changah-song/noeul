import { useMemo, useRef } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '../ui';
import BottomSheet from '../ui/BottomSheet';
import {
    SHEET_PADDING,
    SheetHandle,
    SheetHeader,
    createSheetChromeStyles,
} from '../Read/ReaderSettingsControls';
import { useTranslation } from '../../hooks/useTranslation';
import { fontFamilies, useTheme } from '../../theme';
import { createSheetFormStyles } from './sheetForm';

/**
 * PdfCoverSheet — which page of a PDF being added becomes its cover: the
 * first, one picked by number, or none. Closing it takes the first page.
 * `prompt` is { title, pageCount }, or null when nothing is being asked.
 */
const PdfCoverSheet = ({ prompt, pageInput, onChangePageInput, onFirstPage, onNoCover, onUsePage }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const chrome = useMemo(() => createSheetChromeStyles(colors, insets), [colors, insets]);
    const form = useMemo(() => createSheetFormStyles(colors), [colors]);
    // Kept while the sheet slides away.
    const lastPromptRef = useRef(prompt);
    if (prompt) lastPromptRef.current = prompt;
    const shown = lastPromptRef.current;

    return (
        <BottomSheet
            visible={Boolean(prompt)}
            onClose={onFirstPage}
            colors={colors}
            insets={insets}
            avoidKeyboard
            closeLabel={t('home.useFirstPage')}
            sheetStyle={chrome.sheet}
            top={(
                <>
                    <SheetHandle styles={chrome} />
                    <SheetHeader styles={chrome} colors={colors} title={t('home.pdfCover')} />
                </>
            )}
        >
            <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
                bounces={false}
                showsVerticalScrollIndicator={false}
            >
                <Text style={[styles.copy, { color: colors.textMuted }]}>
                    {shown?.pageCount
                        ? t('home.pdfPageCount', { title: shown.title, count: shown.pageCount })
                        : t('home.pdfReady', { title: shown?.title || 'PDF' })}
                </Text>

                <IconButton
                    tone="accent"
                    label={t('home.useFirstPage')}
                    onPress={onFirstPage}
                    icon={<Feather name="image" size={15} color={colors.readerTappedWordText} />}
                    style={form.button}
                />

                <Text style={[form.label, styles.nextLabel]}>{t('home.specificPage')}</Text>
                <TextInput
                    value={pageInput}
                    onChangeText={onChangePageInput}
                    onSubmitEditing={onUsePage}
                    style={form.input}
                    accessibilityLabel={t('home.specificPage')}
                    placeholder="1"
                    placeholderTextColor={colors.textSubtle}
                    keyboardType="number-pad"
                    inputMode="numeric"
                    returnKeyType="done"
                    selectTextOnFocus
                />

                <View style={styles.answers}>
                    <IconButton
                        label={t('home.noCover')}
                        onPress={onNoCover}
                        icon={<Feather name="slash" size={15} color={colors.text} />}
                        style={[form.button, styles.answer]}
                    />
                    <IconButton
                        label={t('home.usePage')}
                        onPress={onUsePage}
                        icon={<Feather name="hash" size={15} color={colors.text} />}
                        style={[form.button, styles.answer]}
                    />
                </View>
            </ScrollView>
        </BottomSheet>
    );
};

const styles = StyleSheet.create({
    scroll: {
        flexGrow: 0,
        flexShrink: 1,
    },
    content: {
        paddingHorizontal: SHEET_PADDING,
        paddingTop: 8,
    },
    copy: {
        marginBottom: 16,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
    },
    nextLabel: {
        marginTop: 20,
    },
    answers: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 12,
    },
    answer: {
        flex: 1,
    },
});

export default PdfCoverSheet;
