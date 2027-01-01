import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from '../../hooks/useTranslation';
import { openNowPlayingAccess } from '../../services/nowPlaying';
import { showMessage } from '../../services/messageBar';
import { fontFamilies, useTheme } from '../../theme';
import { SHEET_PADDING, SheetHandle, SheetHeader, createSheetChromeStyles } from '../Read/ReaderSettingsControls';
import { createSheetFormStyles } from '../Home/sheetForm';
import { IconButton } from '../ui';
import BottomSheet from '../ui/BottomSheet';

/**
 * NowPlayingAccessSheet — what Android's "notification access" is for here,
 * in one line, before its own screen asks for it.
 */
const NowPlayingAccessSheet = ({ visible, onClose }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const chrome = useMemo(() => createSheetChromeStyles(colors, insets), [colors, insets]);
    const form = useMemo(() => createSheetFormStyles(colors), [colors]);

    const openSettings = () => {
        onClose();
        if (!openNowPlayingAccess()) showMessage({ text: t('common.genericError') });
    };

    return (
        <BottomSheet
            visible={visible}
            onClose={onClose}
            colors={colors}
            insets={insets}
            closeLabel={t('read.notNow')}
            sheetStyle={chrome.sheet}
            top={(
                <>
                    <SheetHandle styles={chrome} />
                    <SheetHeader styles={chrome} colors={colors} title={t('song.playing.inviteTitle')} />
                </>
            )}
        >
            <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.content}
                bounces={false}
                showsVerticalScrollIndicator={false}
            >
                <Text style={[styles.body, { color: colors.textSecondary }]}>{t('song.playing.accessBody')}</Text>
                <IconButton
                    tone="accent"
                    label={t('song.playing.turnOn')}
                    onPress={openSettings}
                    style={[form.button, styles.first]}
                />
                <IconButton label={t('read.notNow')} onPress={onClose} style={form.button} />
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
        gap: 12,
    },
    body: {
        marginBottom: 4,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
    },
    first: {
        marginTop: 10,
    },
});

export default NowPlayingAccessSheet;
