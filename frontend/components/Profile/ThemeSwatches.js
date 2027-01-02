import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from '../../hooks/useTranslation';
import { createTheme, useTheme } from '../../theme';

const MODES = ['light', 'sepia', 'dark'].map((mode) => ({ mode, paper: createTheme(mode).colors.bgPage }));

/** ThemeSwatches — the three looks as circles of their paper, the chosen one ringed. */
const ThemeSwatches = ({ value, onChange }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    return (
        <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t('profile.appearance')}>
            {MODES.map(({ mode, paper }) => {
                const selected = mode === value;
                return (
                    <Pressable
                        key={mode}
                        accessibilityRole="radio"
                        accessibilityLabel={t(`profile.${mode}`)}
                        accessibilityState={{ selected, checked: selected }}
                        onPress={() => onChange(mode)}
                        style={styles.target}
                        testID={`theme-${mode}`}
                    >
                        <View style={[styles.ring, { borderColor: selected ? colors.text : 'transparent' }]}>
                            <View style={[styles.paper, { backgroundColor: paper, borderColor: colors.borderStrong }]} />
                        </View>
                    </Pressable>
                );
            })}
        </View>
    );
};

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        // The last circle ends where the other rows' values do.
        marginRight: -6,
    },
    target: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    ring: {
        width: 32,
        height: 32,
        borderRadius: 16,
        borderWidth: 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    paper: {
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: 1,
    },
});

export default ThemeSwatches;
