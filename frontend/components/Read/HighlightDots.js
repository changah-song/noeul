import { Pressable, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { useTheme } from '../../theme';
import { HIGHLIGHT_COLORS, highlightSwatch } from './highlightColors';

const COLOR_LABELS = {
    yellow: 'highlight.yellow',
    green: 'highlight.green',
    blue: 'highlight.blue',
    purple: 'highlight.purple',
    pink: 'highlight.pink',
};

/**
 * HighlightDots — the highlight colours to pick from. The one in use is ringed;
 * with `removable` it carries a cross, and tapping it takes the highlight off.
 * Each is `width` wide, or less in a full row; with none, they share the row.
 */
const HighlightDots = ({ selected = null, removable = false, onPick, onRemove, width = null }) => {
    const { t } = useTranslation();
    const { colors, mode } = useTheme();
    return HIGHLIGHT_COLORS.map(({ key }) => {
        const current = key === selected;
        const removes = current && removable;
        return (
            <Pressable
                key={key}
                onPress={() => (removes ? onRemove?.() : onPick?.(key))}
                style={[styles.touch, width ? { width, flexShrink: 1 } : styles.shared]}
                accessibilityRole="button"
                accessibilityState={{ selected: current }}
                accessibilityLabel={removes ? t('highlight.remove') : t(COLOR_LABELS[key])}
                testID={`highlight-${key}`}
            >
                {({ pressed }) => (
                    <View style={[styles.ring, current && { borderColor: colors.text }, pressed && styles.pressed]}>
                        <View style={[styles.dot, { backgroundColor: highlightSwatch(key, mode) }]}>
                            {removes ? <Feather name="x" size={14} color="#1b1c1c" /> : null}
                        </View>
                    </View>
                )}
            </Pressable>
        );
    });
};

const styles = StyleSheet.create({
    touch: {
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    shared: {
        flex: 1,
    },
    ring: {
        width: 32,
        height: 32,
        borderRadius: 16,
        borderWidth: 1.5,
        borderColor: 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
    },
    pressed: {
        transform: [{ scale: 1.15 }],
    },
    dot: {
        width: 25,
        height: 25,
        borderRadius: 12.5,
        alignItems: 'center',
        justifyContent: 'center',
    },
});

export default HighlightDots;
