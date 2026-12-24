import { useMemo } from 'react';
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
import { useTheme } from '../../theme';
import { createSheetFormStyles } from './sheetForm';

/**
 * EditBookSheet — a book's title, author and cover. `draft` is what is being
 * typed; `renderCover` draws the cover as it stands.
 */
const EditBookSheet = ({ visible, draft, onChangeDraft, renderCover, onPickCover, onClose, onSave }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const chrome = useMemo(() => createSheetChromeStyles(colors, insets), [colors, insets]);
    const form = useMemo(() => createSheetFormStyles(colors), [colors]);
    const change = (patch) => onChangeDraft((prev) => ({ ...prev, ...patch }));

    return (
        <BottomSheet
            visible={visible}
            onClose={onClose}
            colors={colors}
            insets={insets}
            avoidKeyboard
            closeLabel={t('common.close')}
            sheetStyle={chrome.sheet}
            top={(
                <>
                    <SheetHandle styles={chrome} />
                    <SheetHeader
                        styles={chrome}
                        colors={colors}
                        title={t('home.editBook')}
                        onClose={onClose}
                        closeLabel={t('common.close')}
                    />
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
                <Text style={form.label}>{t('common.title')}</Text>
                <TextInput
                    value={draft.title}
                    onChangeText={(title) => change({ title })}
                    style={form.input}
                    accessibilityLabel={t('common.title')}
                    placeholder={t('common.untitled')}
                    placeholderTextColor={colors.textSubtle}
                />

                <Text style={[form.label, styles.nextLabel]}>{t('common.author')}</Text>
                <TextInput
                    value={draft.author}
                    onChangeText={(author) => change({ author })}
                    style={form.input}
                    accessibilityLabel={t('common.author')}
                    placeholder={t('common.unknownAuthor')}
                    placeholderTextColor={colors.textSubtle}
                />

                <Text style={[form.label, styles.nextLabel]}>{t('common.cover')}</Text>
                <View style={styles.coverRow}>
                    {renderCover()}
                    <View style={styles.coverActions}>
                        <IconButton
                            label={t('home.changeCover')}
                            onPress={onPickCover}
                            icon={<Feather name="image" size={15} color={colors.text} />}
                            style={form.button}
                        />
                        <IconButton
                            label={t('home.removeCover')}
                            onPress={() => change({ cover: '' })}
                            icon={<Feather name="trash-2" size={15} color={colors.danger} />}
                            style={form.button}
                        />
                    </View>
                </View>

                <View style={styles.answers}>
                    <IconButton
                        label={t('common.cancel')}
                        onPress={onClose}
                        style={[form.button, styles.answer]}
                    />
                    <IconButton
                        tone="accent"
                        label={t('common.save')}
                        onPress={onSave}
                        icon={<Feather name="check" size={15} color={colors.readerTappedWordText} />}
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
        paddingTop: 4,
    },
    nextLabel: {
        marginTop: 16,
    },
    coverRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
    },
    coverActions: {
        flex: 1,
        gap: 10,
    },
    answers: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 22,
    },
    answer: {
        flex: 1,
    },
});

export default EditBookSheet;
