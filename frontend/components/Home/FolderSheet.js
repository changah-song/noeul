import { useEffect, useMemo, useRef, useState } from 'react';
import {
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import BottomSheet from '../ui/BottomSheet';
import {
    SHEET_PADDING,
    SheetHandle,
    SheetHeader,
    createSheetChromeStyles,
} from '../Read/ReaderSettingsControls';
import { useTranslation } from '../../hooks/useTranslation';
import { FOLDER_NAME_MAX_LENGTH } from '../../services/bookFolders';
import { fontFamilies, useTheme } from '../../theme';

// The sheet for everything folders need a name or a choice for. `request`
// says what it is doing:
//   { mode: 'move', book, bookTitle, currentFolderId }   file a book
//   { mode: 'new' }                                       make an empty folder
//   { mode: 'rename', folder }                            rename a folder
// In 'move' one tap on a folder files the book and closes the sheet; typing a
// name and pressing return makes a new folder with the book in it.
const FolderSheet = ({
    request: asked,
    folders,
    onClose,
    onPickFolder,
    onRemoveFromFolder,
    onSubmitName,
}) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const chrome = useMemo(() => createSheetChromeStyles(colors, insets), [colors, insets]);
    const [name, setName] = useState('');
    const inputRef = useRef(null);
    // What it was asked, kept while the sheet slides away.
    const lastRequestRef = useRef(asked);
    if (asked) lastRequestRef.current = asked;
    const request = lastRequestRef.current;
    const mode = request?.mode ?? null;
    const moving = mode === 'move';

    useEffect(() => {
        if (asked) setName(asked.mode === 'rename' ? asked.folder?.name ?? '' : '');
    }, [asked]);

    const trimmed = name.trim();
    const submit = () => {
        if (trimmed) onSubmitName(trimmed);
    };

    const title = moving
        ? t('home.folderMoveTitle')
        : mode === 'rename' ? t('home.folderRename') : t('home.folderNew');

    return (
        <BottomSheet
            visible={Boolean(asked)}
            onClose={onClose}
            // Naming a folder is the whole point of 'new' and 'rename', so the
            // keyboard comes up with them.
            onShown={() => { if (!moving) inputRef.current?.focus(); }}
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
                        title={title}
                        onClose={onClose}
                        closeLabel={t('common.close')}
                    />
                </>
            )}
        >
            <View style={styles.content}>
                {moving && request.bookTitle ? (
                    <Text style={[styles.subtitle, { color: colors.textMuted }]} numberOfLines={1}>
                        {request.bookTitle}
                    </Text>
                ) : null}

                {moving ? (
                    <ScrollView
                        style={styles.list}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                    >
                        {folders.map(({ folder, books }) => {
                            const current = folder.id === request.currentFolderId;
                            return (
                                <Pressable
                                    key={folder.id}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: current }}
                                    onPress={() => (current ? onClose() : onPickFolder(folder.id))}
                                    style={({ pressed }) => [
                                        styles.row,
                                        { borderBottomColor: colors.divider },
                                        pressed && { backgroundColor: colors.surfaceMuted },
                                    ]}
                                >
                                    <Feather name="folder" size={17} color={current ? colors.accent : colors.textMuted} />
                                    <Text style={[styles.rowLabel, { color: colors.text }]} numberOfLines={1}>
                                        {folder.name}
                                    </Text>
                                    <Text style={[styles.rowCount, { color: colors.textTertiary }]}>{books.length}</Text>
                                    {current ? <Feather name="check" size={16} color={colors.accent} /> : null}
                                </Pressable>
                            );
                        })}
                        {request.currentFolderId ? (
                            <Pressable
                                accessibilityRole="button"
                                onPress={onRemoveFromFolder}
                                style={({ pressed }) => [
                                    styles.row,
                                    { borderBottomColor: colors.divider },
                                    pressed && { backgroundColor: colors.surfaceMuted },
                                ]}
                            >
                                <Feather name="corner-up-left" size={17} color={colors.textMuted} />
                                <Text style={[styles.rowLabel, { color: colors.text }]}>
                                    {t('home.folderRemoveFrom')}
                                </Text>
                            </Pressable>
                        ) : null}
                    </ScrollView>
                ) : null}

                <View style={[styles.inputRow, { borderColor: colors.border }]}>
                    <Feather name={moving ? 'folder-plus' : 'folder'} size={17} color={colors.textMuted} />
                    <TextInput
                        ref={inputRef}
                        value={name}
                        onChangeText={setName}
                        onSubmitEditing={submit}
                        placeholder={moving ? t('home.folderNew') : t('home.folderNamePlaceholder')}
                        placeholderTextColor={colors.textSubtle}
                        maxLength={FOLDER_NAME_MAX_LENGTH}
                        returnKeyType="done"
                        selectTextOnFocus={mode === 'rename'}
                        style={[styles.input, { color: colors.text }]}
                    />
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('common.save')}
                        accessibilityState={{ disabled: !trimmed }}
                        disabled={!trimmed}
                        hitSlop={8}
                        onPress={submit}
                        style={[
                            styles.confirm,
                            { backgroundColor: trimmed ? colors.accent : colors.border },
                        ]}
                    >
                        <Feather name="check" size={16} color={colors.readerTappedWordText} />
                    </Pressable>
                </View>
            </View>
        </BottomSheet>
    );
};

const styles = StyleSheet.create({
    content: {
        paddingHorizontal: SHEET_PADDING,
    },
    subtitle: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        marginBottom: 8,
    },
    list: {
        maxHeight: 264,
    },
    row: {
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    rowLabel: {
        flex: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 20,
    },
    rowCount: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 18,
    },
    inputRow: {
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginTop: 14,
        paddingLeft: 14,
        paddingRight: 8,
        borderWidth: 1,
        borderRadius: 12,
    },
    input: {
        flex: 1,
        paddingVertical: 8,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
    },
    confirm: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
});

export default FolderSheet;
