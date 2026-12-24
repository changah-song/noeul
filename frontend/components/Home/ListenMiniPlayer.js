import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { fontFamilies, Motion, useTheme } from '../../theme';
import { useTranslation } from '../../hooks/useTranslation';
import Fold from '../ui/Fold';
import {
    getReaderListen,
    runReaderListenCommand,
    subscribeReaderListen,
} from '../../services/readerListenState';

/**
 * ListenMiniPlayer — the reader's listen mode, carried onto Home while it is
 * on (services/readerListenState.js): the book and chapter, previous /
 * play-pause / next and stop. Tapping the title goes back to the reader.
 * Subscribes on its own, so Home doesn't re-render as the voice plays.
 */
const ListenMiniPlayer = ({ onOpenReader }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const [listen, setListen] = useState(getReaderListen);
    useEffect(() => subscribeReaderListen(setListen), []);

    // What it was playing, kept while it folds away.
    const lastRef = useRef(listen);
    if (listen.active) lastRef.current = listen;
    const shown = lastRef.current;

    return (
        <Fold open={Boolean(listen.active)}>
            <View style={styles.player}>
                <TouchableOpacity
                    style={styles.titleButton}
                    onPress={onOpenReader}
                    activeOpacity={Motion.pressedOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('read.listen')}: ${shown.title}`}
                >
                    <MaterialIcons name="headphones" size={18} color={colors.textMuted} />
                    <View style={styles.titleStack}>
                        <Text style={styles.title} numberOfLines={1}>{shown.title}</Text>
                        {shown.subtitle ? (
                            <Text style={styles.subtitle} numberOfLines={1}>{shown.subtitle}</Text>
                        ) : null}
                    </View>
                </TouchableOpacity>
                <TouchableOpacity
                    style={styles.control}
                    onPress={() => runReaderListenCommand('previous')}
                    activeOpacity={Motion.pressedOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={t('read.focusPreviousSentence')}
                >
                    <MaterialIcons name="skip-previous" size={24} color={colors.inkSlate} />
                </TouchableOpacity>
                <TouchableOpacity
                    style={styles.playButton}
                    onPress={() => runReaderListenCommand('toggle')}
                    activeOpacity={Motion.pressedOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={shown.playing ? t('read.listenPause') : t('read.listenPlay')}
                >
                    <MaterialIcons name={shown.playing ? 'pause' : 'play-arrow'} size={24} color={colors.backgroundWarm} />
                </TouchableOpacity>
                <TouchableOpacity
                    style={styles.control}
                    onPress={() => runReaderListenCommand('next')}
                    activeOpacity={Motion.pressedOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={t('read.focusNextSentence')}
                >
                    <MaterialIcons name="skip-next" size={24} color={colors.inkSlate} />
                </TouchableOpacity>
                <TouchableOpacity
                    style={styles.control}
                    onPress={() => runReaderListenCommand('stop')}
                    activeOpacity={Motion.pressedOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={t('read.listenStop')}
                >
                    <MaterialIcons name="close" size={20} color={colors.textMuted} />
                </TouchableOpacity>
            </View>
        </Fold>
    );
};

const createStyles = (colors) => StyleSheet.create({
    player: {
        marginHorizontal: 16,
        marginTop: 4,
        marginBottom: 8,
        minHeight: 60,
        paddingLeft: 14,
        paddingRight: 6,
        borderRadius: 16,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
        backgroundColor: colors.surfaceElevated,
        borderWidth: 1,
        borderColor: colors.border,
    },
    titleButton: {
        flex: 1,
        minWidth: 0,
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    titleStack: {
        flex: 1,
        minWidth: 0,
    },
    title: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 19,
        color: colors.text,
    },
    subtitle: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 16,
        color: colors.textMuted,
    },
    control: {
        width: 40,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    playButton: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.inkSlate,
    },
});

export default memo(ListenMiniPlayer);
