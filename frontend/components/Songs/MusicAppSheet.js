import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from '../../hooks/useTranslation';
import { VIDEO, getMusicApp, setMusicApp, subscribeMusicApp } from '../../services/musicApp';
import { installedMusicApps, musicAppIcon } from '../../services/nowPlaying';
import { fontFamilies, useTheme } from '../../theme';
import { SHEET_PADDING, SheetHandle, SheetHeader, createSheetChromeStyles } from '../Read/ReaderSettingsControls';
import BottomSheet from '../ui/BottomSheet';

/**
 * MusicAppSheet — where songs play: one of the music apps on the phone, or
 * the video in Noeul. The choice is kept for every song. `onPicked` hears it
 * once the sheet is gone.
 */
const MusicAppSheet = ({ visible, onClose, onPicked = null }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const chrome = useMemo(() => createSheetChromeStyles(colors, insets), [colors, insets]);
    const styles = useMemo(() => createStyles(colors), [colors]);
    const choice = useSyncExternalStore(subscribeMusicApp, getMusicApp, getMusicApp);
    const pickedRef = useRef(null);
    const [apps, setApps] = useState([]);
    const [icons, setIcons] = useState({});

    useEffect(() => {
        if (!visible) return undefined;
        let active = true;
        const installed = installedMusicApps();
        setApps(installed);
        Promise.all(installed.map(async ({ app }) => [app, await musicAppIcon(app)]))
            .then((found) => { if (active) setIcons(Object.fromEntries(found)); });
        return () => { active = false; };
    }, [visible]);

    const pick = (next) => {
        setMusicApp(next);
        pickedRef.current = next;
        onClose();
    };
    const handleClosed = () => {
        const picked = pickedRef.current;
        pickedRef.current = null;
        if (picked) onPicked?.(picked);
    };

    const row = (key, label, icon, selected, value) => (
        <Pressable
            key={key}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: selected }}
            onPress={() => pick(value)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
            <View style={styles.icon}>{icon}</View>
            <Text style={styles.label} numberOfLines={1}>{label}</Text>
            {selected ? <Feather name="check" size={18} color={colors.text} /> : null}
        </Pressable>
    );

    return (
        <BottomSheet
            visible={visible}
            onClose={onClose}
            onClosed={handleClosed}
            colors={colors}
            insets={insets}
            closeLabel={t('common.close')}
            sheetStyle={chrome.sheet}
            top={(
                <>
                    <SheetHandle styles={chrome} />
                    <SheetHeader
                        styles={chrome}
                        colors={colors}
                        title={t('song.musicApp.title')}
                        onClose={onClose}
                        closeLabel={t('common.close')}
                    />
                </>
            )}
        >
            <ScrollView style={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
                <Text style={styles.body}>{t('song.musicApp.body')}</Text>
                {apps.map((item) => row(
                    item.app,
                    item.appName,
                    icons[item.app]
                        ? <Image source={{ uri: icons[item.app] }} style={styles.picture} />
                        : <Feather name="music" size={20} color={colors.textMuted} />,
                    choice?.app === item.app,
                    item
                ))}
                {row(
                    VIDEO,
                    t('song.musicApp.video'),
                    <Feather name="youtube" size={22} color={colors.text} />,
                    choice === VIDEO,
                    VIDEO
                )}
            </ScrollView>
        </BottomSheet>
    );
};

const createStyles = (colors) => StyleSheet.create({
    scroll: {
        flexGrow: 0,
        flexShrink: 1,
    },
    body: {
        paddingHorizontal: SHEET_PADDING,
        paddingTop: 4,
        paddingBottom: 10,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textSecondary,
    },
    row: {
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingHorizontal: SHEET_PADDING,
    },
    pressed: {
        backgroundColor: colors.surfaceMuted,
    },
    icon: {
        width: 32,
        height: 32,
        alignItems: 'center',
        justifyContent: 'center',
    },
    picture: {
        width: 32,
        height: 32,
    },
    label: {
        flex: 1,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 16,
        lineHeight: 22,
        color: colors.text,
    },
});

export default MusicAppSheet;
