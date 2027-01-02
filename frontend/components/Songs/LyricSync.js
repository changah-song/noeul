import { memo, useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { fontFamilies, useTheme } from '../../theme';

const STEP = 0.5;

// `offset` is how far the lyrics run ahead of the song, in seconds.
const offsetLabel = (offset) => {
    const seconds = `${Math.abs(offset).toFixed(1)}s`;
    if (!offset) return seconds;
    return `${offset > 0 ? '+' : '−'}${seconds}`;
};

/**
 * LyricSync — takes the place of a song's player buttons, in their panel: say
 * that the lyrics are too fast or too slow for it, and they wait, or catch up,
 * by half a second a tap. The tick brings the buttons back.
 */
const LyricSync = ({ offset, onNudge, onDone }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const button = (label, by) => (
        <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`${t('common.lyrics')}: ${label}`}
            activeOpacity={0.6}
            onPress={() => onNudge(by)}
            style={styles.button}
        >
            <Text style={styles.buttonText} numberOfLines={1}>{label}</Text>
        </TouchableOpacity>
    );
    return (
        <View style={styles.row}>
            {button(t('song.player.tooFast'), -STEP)}
            <Text style={styles.offset}>{offsetLabel(offset)}</Text>
            {button(t('song.player.tooSlow'), STEP)}
            <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('common.done')}
                onPress={onDone}
                style={styles.done}
            >
                <Feather name="check" size={19} color={colors.readerBodyInk} />
            </TouchableOpacity>
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    row: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
    },
    button: {
        flex: 1,
        minWidth: 0,
        height: 44,
        paddingHorizontal: 6,
        alignItems: 'center',
        justifyContent: 'center',
    },
    buttonText: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 14,
        lineHeight: 20,
        color: colors.readerBodyInk,
    },
    offset: {
        minWidth: 52,
        textAlign: 'center',
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.readerMutedInk,
        fontVariant: ['tabular-nums'],
    },
    done: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
});

export default memo(LyricSync);
