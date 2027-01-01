import { memo, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { fontFamilies, spacing, useTheme } from '../../theme';
import Appear from '../ui/Appear';
import Glass from '../ui/Glass';
import PlayingCover from './PlayingCover';

export const OFFSET_STEP = 0.5;
// The same for both of the bar's faces: the lyrics under it are laid out again,
// from their top, whenever it changes height.
const ROW_HEIGHT = 60;
const PILL_HEIGHT = 48;

/** How far the lyrics are moved against the song, as the player bars show it. */
export const offsetLabel = (offset) => (
    `${offset > 0 ? '−' : offset < 0 ? '+' : ''}${Math.abs(offset).toFixed(1)}s`
);

/**
 * PhonePlayerBar — over the lyrics of a song playing in a music app on the
 * phone: play, step and repeat its lines there, and go to it. Once the app is
 * on another song (`nextSong`) it says so instead, with a button for that
 * song's lyrics when there are some (`onShowNext`).
 */
const PhonePlayerBar = ({
    playing, hasTiming, offset, appName, nextSong = null, onShowNext = null,
    onTogglePlay, onStep, onReplay, onNudge, onOpenApp,
}) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    // With its note about untimed lyrics it is taller, and stays so.
    const [height, setHeight] = useState(0);
    const areaProps = {
        style: [styles.area, { minHeight: height }],
        onLayout: (event) => setHeight(event.nativeEvent.layout.height),
    };

    const button = (icon, label, onPress, size = 18) => (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.button}>
            <Feather name={icon} size={size} color={colors.readerBodyInk} />
        </TouchableOpacity>
    );

    if (nextSong) {
        return (
            <View {...areaProps}>
                <Appear key={nextSong.key} style={styles.next}>
                    <PlayingCover song={nextSong} size={36} radius={7} />
                    <View style={styles.nextCopy}>
                        <Text style={styles.nextTitle} numberOfLines={1}>{nextSong.title}</Text>
                        <Text style={styles.nextMeta} numberOfLines={1}>
                            {t('song.playing.nowInApp', { app: nextSong.appName })}
                        </Text>
                    </View>
                    {onShowNext ? (
                        <TouchableOpacity accessibilityRole="button" onPress={onShowNext} style={styles.show}>
                            <Text style={styles.showText}>{t('song.playing.showLyrics')}</Text>
                        </TouchableOpacity>
                    ) : null}
                </Appear>
            </View>
        );
    }

    return (
        <View {...areaProps}>
            <Glass tone="pill" radius={24} group="song" style={styles.controls}>
                {hasTiming ? button('skip-back', t('song.player.previousLine'), () => onStep(-1)) : null}
                {button(playing ? 'pause' : 'play', playing ? t('song.player.pause') : t('song.player.play'), onTogglePlay, 20)}
                {hasTiming ? button('skip-forward', t('song.player.nextLine'), () => onStep(1)) : null}
                {hasTiming ? button('repeat', t('song.player.loopLine'), onReplay) : null}
                {appName ? (
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={t('song.playing.openApp', { app: appName })}
                        onPress={onOpenApp}
                        style={styles.app}
                    >
                        <Text style={styles.appText} numberOfLines={1}>{appName}</Text>
                        <Feather name="arrow-up-right" size={14} color={colors.readerMutedInk} />
                    </TouchableOpacity>
                ) : <View style={styles.app} />}
                {hasTiming ? (
                    <View style={styles.offset}>
                        {button('minus', t('song.player.lyricsEarlier'), () => onNudge(OFFSET_STEP), 16)}
                        <Text style={styles.offsetText}>{offsetLabel(offset)}</Text>
                        {button('plus', t('song.player.lyricsLater'), () => onNudge(-OFFSET_STEP), 16)}
                    </View>
                ) : null}
            </Glass>
            {hasTiming ? null : <Text style={styles.untimed}>{t('song.player.untimed')}</Text>}
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    area: {
        justifyContent: 'center',
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.readerHairline,
        backgroundColor: colors.readerPaper,
    },
    controls: {
        height: PILL_HEIGHT,
        marginHorizontal: 12,
        marginVertical: (ROW_HEIGHT - PILL_HEIGHT) / 2,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: spacing.xs,
    },
    button: {
        width: 38,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    app: {
        flex: 1,
        minWidth: 0,
        height: 44,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 3,
    },
    appText: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 13,
        lineHeight: 18,
        color: colors.readerMutedInk,
    },
    offset: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    offsetText: {
        minWidth: 36,
        textAlign: 'center',
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 16,
        color: colors.readerMutedInk,
    },
    untimed: {
        paddingHorizontal: spacing.lg,
        paddingBottom: 10,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 17,
        color: colors.readerMutedInk,
    },
    next: {
        minHeight: ROW_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingLeft: spacing.lg,
        paddingRight: spacing.sm,
    },
    nextCopy: {
        flex: 1,
        minWidth: 0,
    },
    nextTitle: {
        fontFamily: fontFamilies.krSerifSemiBold,
        fontSize: 15,
        lineHeight: 21,
        color: colors.readerBodyInk,
    },
    nextMeta: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 17,
        color: colors.readerMutedInk,
    },
    show: {
        height: 44,
        paddingHorizontal: 10,
        justifyContent: 'center',
    },
    showText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 20,
        color: colors.readerBodyInk,
        textDecorationLine: 'underline',
    },
});

export default memo(PhonePlayerBar);
