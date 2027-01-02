import { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { fontFamilies, useTheme } from '../../theme';

/**
 * PageHeader — the top of a page that opens over a screen: back, its title, and
 * an optional button at the far end (`children`).
 */
const PageHeader = ({ title, onBack, children }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    return (
        <View style={styles.header}>
            <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('common.back')}
                onPress={onBack}
                style={styles.button}
            >
                <Feather name="chevron-left" size={24} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
            {children}
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    header: {
        height: 56,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        gap: 2,
    },
    button: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    title: {
        flex: 1,
        minWidth: 0,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 17,
        lineHeight: 23,
        color: colors.text,
    },
});

export default PageHeader;
