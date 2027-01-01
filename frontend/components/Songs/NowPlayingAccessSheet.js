import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from '../../hooks/useTranslation';
import { openNowPlayingAccess } from '../../services/nowPlaying';
import { showMessage } from '../../services/messageBar';
import { fontFamilies, useTheme } from '../../theme';
import { SHEET_PADDING, SheetHandle, SheetHeader, createSheetChromeStyles } from '../Read/ReaderSettingsControls';
import { createSheetFormStyles } from '../Home/sheetForm';
import { IconButton } from '../ui';
import BottomSheet from '../ui/BottomSheet';

const POINTS = [
    { icon: 'music', key: 'song.playing.accessSees' },
    { icon: 'bell-off', key: 'song.playing.accessNever' },
    { icon: 'toggle-left', key: 'song.playing.accessUndo' },
];

/**
 * NowPlayingAccessSheet — what Android's "notification access" is for here,
 * before its own screen (whose warning is about far more) asks for it. Only
 * the user can give it, on that screen.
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
                    <SheetHeader styles={chrome} colors={colors} title={t('song.playing.accessTitle')} />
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
                {POINTS.map(({ icon, key }) => (
                    <View key={key} style={styles.point}>
                        <Feather name={icon} size={18} color={colors.textSecondary} style={styles.pointIcon} />
                        <Text style={[styles.pointText, { color: colors.text }]}>{t(key)}</Text>
                    </View>
                ))}
                <IconButton
                    tone="accent"
                    label={t('song.playing.accessOpen')}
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
    point: {
        flexDirection: 'row',
        gap: 12,
    },
    pointIcon: {
        marginTop: 2,
    },
    pointText: {
        flex: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
    },
    first: {
        marginTop: 10,
    },
});

export default NowPlayingAccessSheet;
