import { memo, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { fontFamilies, spacing, useTheme } from '../../theme';
import LoadingDots from '../shared/LoadingDots';
import Appear from '../ui/Appear';
import Floating from '../ui/Floating';
import LyricSync from './LyricSync';
import PlayingCover from './PlayingCover';

const ROW_HEIGHT = 60;
const PILL_HEIGHT = 48;

/**
 * PhonePlayerBar — over the lyrics of a song playing in a music app on the
 * phone: play, step and repeat its lines there, and go to it. Once the app is
 * on another song (`nextSong`) it says so instead, with a button for that
 * song's lyrics when there are some (`onShowNext`).
 *
 * `onStart` plays this song in the chosen app, `startAppName` (null when that
 * can't be done);
 * `idle` is the app closed, or quiet so long that starting the song is all
 * there is to do. `onAdd` keeps the song in the list; it is null for one that
 * was kept already.
 */
const PhonePlayerBar = ({
    playing, hasTiming, offset, appName, startAppName = appName, nextSong = null, onShowNext = null,
    idle = false, starting = false, onStart = null, onAdd = null,
    onTogglePlay, onStep, onReplay, onNudge, onOpenApp,
}) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    // Its faces take one height, the tallest so far: the lyrics under it are
    // laid out again, from their top, whenever it changes.
    const [height, setHeight] = useState(0);
    const areaProps = {
        style: [styles.area, { minHeight: height }],
        onLayout: (event) => setHeight(event.nativeEvent.layout.height),
    };
    // Kept a moment ago, from here: the button says so in its place.
    const addableRef = useRef(Boolean(onAdd));
    if (onAdd) addableRef.current = true;
    // The lyrics' timing, in place of the buttons.
    const [timing, setTiming] = useState(false);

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
                    {onStart && !starting ? button('play', t('song.playing.playOn', { app: startAppName }), onStart, 20) : null}
                    {starting ? <View style={styles.button}><LoadingDots size={5} gap={4} color={colors.readerBodyInk} /></View> : null}
                    {onShowNext ? (
                        <TouchableOpacity accessibilityRole="button" onPress={onShowNext} style={styles.show}>
                            <Text style={styles.showText}>{t('song.playing.showLyrics')}</Text>
                        </TouchableOpacity>
                    ) : null}
                </Appear>
            </View>
        );
    }

    if (timing && hasTiming && !idle) {
        return (
            <View {...areaProps}>
                <Floating tone="bar" radius={24} style={styles.controls}>
                    <LyricSync offset={offset} onNudge={onNudge} onDone={() => setTiming(false)} />
                </Floating>
            </View>
        );
    }

    return (
        <View {...areaProps}>
            <Floating tone="bar" radius={24} style={styles.controls}>
                {idle ? (
                    <TouchableOpacity
                        accessibilityRole="button"
                        disabled={starting}
                        onPress={onStart}
                        style={styles.start}
                    >
                        <View style={styles.startIcon}>
                            {starting
                                ? <LoadingDots size={5} gap={4} color={colors.readerBodyInk} />
                                : <Feather name="play" size={20} color={colors.readerBodyInk} />}
                        </View>
                        <Text style={styles.startText} numberOfLines={1}>{t('song.playing.playOn', { app: startAppName })}</Text>
                    </TouchableOpacity>
                ) : (
                    <>
                        {hasTiming ? button('skip-back', t('song.player.previousLine'), () => onStep(-1)) : null}
                        {button(playing ? 'pause' : 'play', playing ? t('song.player.pause') : t('song.player.play'), onTogglePlay, 20)}
                        {hasTiming ? button('skip-forward', t('song.player.nextLine'), () => onStep(1)) : null}
                        {hasTiming ? button('repeat', t('song.player.loopLine'), onReplay) : null}
                        {hasTiming ? button('clock', t('song.player.timing'), () => setTiming(true), 17) : null}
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
                    </>
                )}
                {onAdd || addableRef.current ? (
                    <TouchableOpacity
                        accessibilityRole="button"
                        disabled={!onAdd}
                        onPress={onAdd}
                        activeOpacity={0.7}
                        style={styles.add}
                    >
                        <Feather name={onAdd ? 'plus' : 'check'} size={16} color={onAdd ? colors.readerBodyInk : colors.readerMutedInk} />
                        <Text style={[styles.addText, !onAdd && styles.addedText]} numberOfLines={1}>
                            {t(onAdd ? 'common.add' : 'song.playing.added')}
                        </Text>
                    </TouchableOpacity>
                ) : null}
            </Floating>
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
    start: {
        flex: 1,
        minWidth: 0,
        height: 44,
        flexDirection: 'row',
        alignItems: 'center',
    },
    startIcon: {
        width: 38,
        alignItems: 'center',
    },
    startText: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 14,
        lineHeight: 20,
        color: colors.readerBodyInk,
    },
    add: {
        height: 44,
        maxWidth: 130,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 12,
    },
    addText: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 20,
        color: colors.readerBodyInk,
    },
    addedText: {
        color: colors.readerMutedInk,
    },
    untimed: {
        paddingHorizontal: 20,
        paddingTop: 2,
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
