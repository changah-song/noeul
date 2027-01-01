import { Fragment, useMemo } from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { getLocalizedLanguageName, localizeStoredPlaceholder } from '../../i18n/userFacing';
import { fontFamilies, useTheme } from '../../theme';
import Appear from '../ui/Appear';
import { MOTION } from '../ui/motion';
import Placeholder from '../ui/Placeholder';
import PlayingBars from './PlayingBars';
import PlayingCover from './PlayingCover';
import SongCover from './SongCover';

const COVER = 44;
const COVER_RADIUS = 8;
const GAP = 14;

// What can be said about the playing song when its lyrics aren't here to
// open, and the one thing to do about it.
const playingNote = (found, t, { onSwitch, onSearchWeb, onRetry }) => {
    switch (found.match) {
        case 'switch': {
            const language = getLocalizedLanguageName(found.switchTo, t);
            return {
                text: t('song.playing.otherLanguage', { language }),
                action: t('song.playing.switchTo', { language }),
                onPress: () => onSwitch(found.switchTo),
            };
        }
        case 'unsupported': {
            const code = found.song?.language;
            return {
                text: code && code !== 'other'
                    ? t('song.playing.unsupported', { language: getLocalizedLanguageName(code, t) })
                    : t('song.playing.unsupportedOther'),
            };
        }
        case 'none':
            return { text: t('song.playing.none'), action: t('song.playing.searchWeb'), onPress: onSearchWeb };
        case 'error':
            return { text: t('song.playing.failed'), action: t('common.tryAgain'), onPress: onRetry };
        default:
            return null;
    }
};

/**
 * SongList — the songs kept for this language, as one list. The song playing
 * in a music app comes first (`playing`: { song, found, onOpen, onSwitch,
 * onSearchWeb, onRetry }); before the phone lets Noeul see it, `invite`
 * ({ onPress, onDismiss }) offers to. `describe(song)` is the line under a title.
 */
const SongList = ({ songs, loaded, describe, onOpenSong, playing = null, invite = null }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);

    const rows = [];

    if (playing) {
        const { song, found } = playing;
        const note = playingNote(found, t, playing);
        const canOpen = found.match === 'show';
        rows.push({
            key: 'playing',
            node: (
                <View>
                    <Pressable
                        accessibilityRole={canOpen ? 'button' : undefined}
                        disabled={!canOpen}
                        onPress={playing.onOpen}
                        style={({ pressed }) => [styles.row, note && styles.rowWithNote, pressed && styles.pressed]}
                    >
                        <PlayingCover song={song} size={COVER} radius={COVER_RADIUS} />
                        <View style={styles.copy}>
                            <Text style={styles.title} numberOfLines={1}>{song.title}</Text>
                            <Text style={styles.meta} numberOfLines={1}>
                                {[t('song.playing.inApp', { app: song.appName }), song.artist].join(' · ')}
                            </Text>
                        </View>
                        <PlayingBars playing={song.playing} color={colors.textSecondary} />
                    </Pressable>
                    {note ? (
                        <Appear key={found.match} style={styles.note}>
                            <Text style={styles.noteText}>{note.text}</Text>
                            {note.action ? (
                                <TouchableOpacity
                                    accessibilityRole="button"
                                    onPress={note.onPress}
                                    hitSlop={{ left: 8, right: 8 }}
                                    style={styles.noteAction}
                                >
                                    <Text style={styles.noteActionText}>{note.action}</Text>
                                </TouchableOpacity>
                            ) : null}
                        </Appear>
                    ) : null}
                </View>
            ),
        });
    } else if (invite) {
        rows.push({
            key: 'invite',
            node: (
                <View style={styles.inviteRow}>
                    <Pressable
                        accessibilityRole="button"
                        onPress={invite.onPress}
                        style={({ pressed }) => [styles.row, styles.grow, pressed && styles.pressed]}
                    >
                        <View style={styles.inviteTile}>
                            <Feather name="headphones" size={19} color={colors.textSecondary} />
                        </View>
                        <View style={styles.copy}>
                            <Text style={styles.title} numberOfLines={1}>{t('song.playing.inviteTitle')}</Text>
                            <Text style={styles.meta} numberOfLines={2}>{t('song.playing.inviteBody')}</Text>
                        </View>
                    </Pressable>
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={t('song.playing.inviteDismiss')}
                        onPress={invite.onDismiss}
                        style={styles.dismiss}
                    >
                        <Feather name="x" size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                </View>
            ),
        });
    }

    if (loaded) {
        songs.forEach((song) => {
            const title = localizeStoredPlaceholder(song.title, t);
            rows.push({
                key: song.id,
                node: (
                    <Pressable
                        accessibilityRole="button"
                        onPress={() => onOpenSong(song.id)}
                        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                    >
                        <SongCover
                            song={song}
                            size={COVER}
                            radius={COVER_RADIUS}
                            fallback={(
                                <View style={styles.tile}>
                                    <Text style={styles.tileText} numberOfLines={1}>
                                        {[...String(song.title || '').trim()][0] || '♪'}
                                    </Text>
                                </View>
                            )}
                        />
                        <View style={styles.copy}>
                            <Text style={styles.title} numberOfLines={1}>{title}</Text>
                            <Text style={styles.meta} numberOfLines={1}>{describe(song)}</Text>
                        </View>
                    </Pressable>
                ),
            });
        });
    }

    return (
        <View>
            {rows.map(({ key, node }, index) => (
                <Fragment key={key}>
                    {index > 0 ? <View style={styles.line} /> : null}
                    {node}
                </Fragment>
            ))}
            {!loaded ? (
                <Appear
                    delay={MOTION.quick}
                    accessible
                    accessibilityRole="progressbar"
                    accessibilityLabel={t('home.loadingSongs')}
                >
                    {['58%', '42%', '50%'].map((width) => (
                        <View key={width} style={styles.row}>
                            <Placeholder colors={colors} width={COVER} height={COVER} radius={COVER_RADIUS} />
                            <View style={[styles.copy, styles.waiting]}>
                                <Placeholder colors={colors} width={width} height={14} />
                                <Placeholder colors={colors} width="34%" height={10} />
                            </View>
                        </View>
                    ))}
                </Appear>
            ) : null}
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: GAP,
        paddingVertical: 9,
    },
    rowWithNote: {
        paddingBottom: 2,
    },
    grow: {
        flex: 1,
    },
    pressed: {
        opacity: 0.55,
    },
    // From the title on, so the covers run down the side as one column.
    line: {
        height: StyleSheet.hairlineWidth,
        marginLeft: COVER + GAP,
        backgroundColor: colors.border,
    },
    copy: {
        flex: 1,
        minWidth: 0,
    },
    waiting: {
        gap: 8,
    },
    title: {
        fontFamily: fontFamilies.krSerifSemiBold,
        fontSize: 16,
        lineHeight: 22,
        color: colors.text,
    },
    meta: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 17,
        color: colors.textMuted,
    },
    tile: {
        width: COVER,
        height: COVER,
        borderRadius: COVER_RADIUS,
        backgroundColor: colors.frame,
        alignItems: 'center',
        justifyContent: 'center',
    },
    tileText: {
        fontFamily: fontFamilies.krSerifSemiBold,
        fontSize: 20,
        lineHeight: 26,
        color: colors.surface,
        includeFontPadding: false,
    },
    note: {
        marginLeft: COVER + GAP,
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: 12,
        paddingBottom: 4,
    },
    noteText: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 19,
        color: colors.textSecondary,
    },
    noteAction: {
        minHeight: 40,
        justifyContent: 'center',
    },
    noteActionText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 19,
        color: colors.text,
        textDecorationLine: 'underline',
    },
    inviteRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    inviteTile: {
        width: COVER,
        height: COVER,
        borderRadius: COVER_RADIUS,
        backgroundColor: colors.surfaceMuted,
        alignItems: 'center',
        justifyContent: 'center',
    },
    dismiss: {
        width: 44,
        height: 44,
        marginRight: -13,
        alignItems: 'center',
        justifyContent: 'center',
    },
});

export default SongList;
