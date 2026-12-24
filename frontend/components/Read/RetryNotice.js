import { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from '../../hooks/useTranslation';
import { fontFamilies } from '../../theme';

/**
 * RetryNotice — an answer that didn't come: what went wrong, and a button to
 * ask again.
 */
const RetryNotice = ({ colors, text, onRetry }) => {
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    return (
        <View style={styles.wrap} accessibilityLiveRegion="polite">
            <Text style={styles.text}>{text}</Text>
            <TouchableOpacity
                onPress={onRetry}
                style={styles.button}
                activeOpacity={0.7}
                accessibilityRole="button"
                testID="retry"
            >
                <Text style={styles.buttonText}>{t('common.tryAgain')}</Text>
            </TouchableOpacity>
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    wrap: {
        alignItems: 'flex-start',
        gap: 12,
        paddingTop: 2,
    },
    text: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
        color: colors.textSecondary,
    },
    button: {
        minHeight: 44,
        paddingHorizontal: 18,
        borderRadius: 14,
        justifyContent: 'center',
        backgroundColor: colors.surfaceMuted,
    },
    buttonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
        color: colors.text,
    },
});

export default RetryNotice;
