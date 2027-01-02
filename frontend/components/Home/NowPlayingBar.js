import { memo, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { coverTint, songColor } from '../../services/coverTint';
import { Spacing, fontFamilies, serifForText, useTheme } from '../../theme';
import PlayingBars from '../Songs/PlayingBars';
import PlayingCover from '../Songs/PlayingCover';
import Fold from '../ui/Fold';
import Floating from '../ui/Floating';

const HEIGHT = 60;
const RADIUS = HEIGHT / 2;

/**
 * NowPlayingBar — the song playing in a music app, over the books: one tap
 * opens its lyrics, ✕ puts it away until the next song. It is in a pale
 * shade of the song's cover. `song` null folds it away.
 */
const NowPlayingBar = ({ song, onOpen, onHide }) => {
    const { t } = useTranslation();
    const { colors, isDarkMode } = useTheme();
    // Kept while it folds away.
    const lastRef = useRef(song);
    if (song) lastRef.current = song;
    const shown = lastRef.current;
    const color = shown ? shown.color ?? songColor(shown.title) : null;
    const background = useMemo(
        () => coverTint(color, { page: colors.bgPage, dark: isDarkMode }),
        [color, colors.bgPage, isDarkMode]
    );

    return (
        <Fold open={Boolean(song)}>
            {shown ? (
                <View style={styles.room}>
                    <Floating tone="bar" radius={RADIUS} style={[styles.bar, { backgroundColor: background }]}>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`${shown.title}, ${t('song.playing.inApp', { app: shown.appName })}`}
                            accessibilityHint={t('song.playing.showLyrics')}
                            onPress={onOpen}
                            style={({ pressed }) => [styles.open, pressed && styles.pressed]}
                        >
                            <PlayingCover song={shown} size={42} radius={21} />
                            <View style={styles.copy}>
                                <Text style={[styles.title, { color: colors.text }, serifForText(shown.title)]} numberOfLines={1}>
                                    {shown.title}
                                </Text>
                                <Text style={[styles.app, { color: colors.textSecondary }]} numberOfLines={1}>
                                    {t('song.playing.inApp', { app: shown.appName })}
                                </Text>
                            </View>
                            <PlayingBars playing={shown.playing} color={colors.text} />
                        </Pressable>
                        <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={t('song.playing.hide')}
                            onPress={onHide}
                            style={styles.hide}
                        >
                            <Feather name="x" size={18} color={colors.textSecondary} />
                        </TouchableOpacity>
                    </Floating>
                </View>
            ) : null}
        </Fold>
    );
};

const styles = StyleSheet.create({
    room: {
        paddingTop: 18,
        // Its shadow's, while it folds.
        paddingBottom: 4,
        paddingHorizontal: Spacing.screenHorizontalDense,
    },
    bar: {
        height: HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
    },
    open: {
        flex: 1,
        height: HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingLeft: 9,
    },
    pressed: {
        opacity: 0.6,
    },
    copy: {
        flex: 1,
        minWidth: 0,
    },
    title: {
        fontFamily: fontFamilies.krSerifSemiBold,
        fontSize: 16,
        lineHeight: 22,
    },
    app: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 17,
    },
    hide: {
        width: 44,
        height: 44,
        marginLeft: 4,
        marginRight: 6,
        alignItems: 'center',
        justifyContent: 'center',
    },
});

export default memo(NowPlayingBar);
