import { memo, useMemo, useRef } from 'react';
import { Image, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { coverTint, songColor } from '../../services/coverTint';
import { Spacing, fontFamilies, useTheme } from '../../theme';
import PlayingBars from '../Songs/PlayingBars';
import PlayingCover from '../Songs/PlayingCover';
import Fold from '../ui/Fold';
import Glass, { GlassTarget } from '../ui/Glass';

const HEIGHT = 60;
const RADIUS = HEIGHT / 2;
const GROUP = 'now-playing';

/**
 * NowPlayingBar — the song playing in a music app, over the books: one tap
 * opens its lyrics, ✕ puts it away until the next song. Liquid glass in the
 * colour of the song's cover, with the cover itself, blown up and blurred,
 * showing softly through it. `song` null folds it away.
 */
const NowPlayingBar = ({ song, onOpen, onHide }) => {
    const { t } = useTranslation();
    const { colors, isDarkMode } = useTheme();
    // Kept while it folds away.
    const lastRef = useRef(song);
    if (song) lastRef.current = song;
    const shown = lastRef.current;
    const color = shown ? shown.color ?? songColor(shown.title) : null;
    const tint = useMemo(
        () => coverTint(color, { page: colors.bgPage, dark: isDarkMode }),
        [color, colors.bgPage, isDarkMode]
    );

    return (
        <Fold open={Boolean(song)}>
            {shown ? (
                <View style={styles.room}>
                    <View style={styles.bar}>
                        <GlassTarget group={GROUP} pointerEvents="none" style={[styles.behind, { backgroundColor: tint.solid }]}>
                            {shown.art ? (
                                <Image
                                    source={{ uri: shown.art }}
                                    blurRadius={16}
                                    resizeMode="cover"
                                    style={[styles.art, { opacity: isDarkMode ? 0.34 : 0.2 }]}
                                    accessibilityIgnoresInvertColors
                                />
                            ) : null}
                        </GlassTarget>
                        <Glass radius={RADIUS} group={GROUP} tint={tint} style={styles.glass}>
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`${shown.title}, ${t('song.playing.inApp', { app: shown.appName })}`}
                                accessibilityHint={t('song.playing.showLyrics')}
                                onPress={onOpen}
                                style={({ pressed }) => [styles.open, pressed && styles.pressed]}
                            >
                                <PlayingCover song={shown} size={42} radius={21} />
                                <View style={styles.copy}>
                                    <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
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
                        </Glass>
                    </View>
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
    },
    // Just inside the glass, so none of it shows round the edge.
    behind: {
        position: 'absolute',
        top: 1,
        bottom: 1,
        left: 1,
        right: 1,
        borderRadius: RADIUS - 1,
        overflow: 'hidden',
    },
    art: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        width: '100%',
        height: '100%',
    },
    glass: {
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
