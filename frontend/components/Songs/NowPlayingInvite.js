import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { openNowPlayingAccess } from '../../services/nowPlaying';
import { showMessage } from '../../services/messageBar';
import { Motion, fontFamilies, radii, useTheme } from '../../theme';

/**
 * NowPlayingInvite — stays at the top of the Songs tab until the phone lets
 * Noeul see what is playing: what it is for in one line, and the way to
 * Android's own switch for it. ✕ puts it away (the tips icon brings it back).
 */
const NowPlayingInvite = ({ onDismiss }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);

    const turnOn = () => {
        if (!openNowPlayingAccess()) showMessage({ text: t('common.genericError') });
    };

    return (
        <Pressable
            accessible={false}
            onPress={turnOn}
            style={({ pressed }) => [styles.card, pressed && styles.pressed]}
            testID="now-playing-invite"
        >
            <Feather name="headphones" size={20} color={colors.text} style={styles.icon} />
            <View style={styles.copy}>
                <Text style={styles.title}>{t('song.playing.inviteTitle')}</Text>
                <Text style={styles.body}>{t('song.playing.accessBody')}</Text>
                <TouchableOpacity
                    accessibilityRole="button"
                    activeOpacity={Motion.pressedOpacity}
                    onPress={turnOn}
                    hitSlop={{ top: 4, bottom: 4 }}
                    style={styles.button}
                >
                    <Text style={styles.buttonText}>{t('song.playing.turnOn')}</Text>
                </TouchableOpacity>
            </View>
            <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('common.close')}
                onPress={onDismiss}
                style={styles.dismiss}
            >
                <Feather name="x" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
        </Pressable>
    );
};

const createStyles = (colors) => StyleSheet.create({
    card: {
        flexDirection: 'row',
        marginTop: 4,
        marginBottom: 12,
        paddingLeft: 16,
        borderRadius: radii.control,
        backgroundColor: colors.surfaceMuted,
    },
    pressed: {
        opacity: Motion.pressedOpacity,
    },
    icon: {
        marginTop: 16,
    },
    copy: {
        flex: 1,
        marginLeft: 14,
        paddingVertical: 14,
        alignItems: 'flex-start',
    },
    title: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 21,
        color: colors.text,
    },
    body: {
        marginTop: 2,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 19,
        color: colors.textSecondary,
    },
    button: {
        marginTop: 12,
        height: 36,
        paddingHorizontal: 18,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.inkSlate,
    },
    buttonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        color: colors.white,
    },
    dismiss: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
});

export default NowPlayingInvite;
