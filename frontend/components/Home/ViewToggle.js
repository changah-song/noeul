import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import usePresence from '../../hooks/usePresence';
import useReduceMotion from '../../hooks/useReduceMotion';
import { useTranslation } from '../../hooks/useTranslation';
import { Motion, Spacing, useTheme } from '../../theme';
import { MOTION } from '../ui/motion';

const CHIP_WIDTH = 36;
const TRACK_PADDING = 2;
const HIT_SLOP = { top: 6, bottom: 6, left: 4, right: 4 };
const MODES = [
    { value: 'grid', icon: 'grid', labelKey: 'home.gridView' },
    { value: 'list', icon: 'list', labelKey: 'home.listView' },
];

/**
 * ViewToggle — covers or rows for the shelf: two icons on a track, with a
 * raised chip that slides to the one picked. It fades away where there is
 * nothing to choose (`visible`).
 */
const ViewToggle = ({ value, onChange, visible = true, segmentStyles }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const reduceMotion = useReduceMotion();
    const index = Math.max(0, MODES.findIndex((mode) => mode.value === value));
    const position = useRef(new Animated.Value(index)).current;
    const { mounted, progress } = usePresence(visible, {
        duration: MOTION.standard,
        easing: MOTION.easing,
        reduceMotion,
    });

    useEffect(() => {
        Animated.timing(position, {
            toValue: index,
            duration: reduceMotion ? 0 : MOTION.standard,
            easing: MOTION.easing,
            useNativeDriver: true,
        }).start();
    }, [index, position, reduceMotion]);

    if (!mounted) return null;

    return (
        <Animated.View
            pointerEvents={visible ? 'auto' : 'none'}
            style={[
                segmentStyles.segmentTrack,
                styles.track,
                { backgroundColor: colors.glassTrack, borderColor: colors.glassEdge, opacity: progress },
            ]}
        >
            {/* In a layer of its own, or its shadow lifts it over the icons on Android. */}
            <View pointerEvents="none" collapsable={false} style={StyleSheet.absoluteFill}>
                <Animated.View
                    style={[
                        segmentStyles.segmentChip,
                        styles.chip,
                        { backgroundColor: colors.glassThumb },
                        { transform: [{ translateX: Animated.multiply(position, CHIP_WIDTH) }] },
                    ]}
                />
            </View>
            {MODES.map((mode) => {
                const selected = mode.value === value;
                return (
                    <TouchableOpacity
                        key={mode.value}
                        accessibilityRole="button"
                        accessibilityLabel={t(mode.labelKey)}
                        accessibilityState={{ selected }}
                        activeOpacity={Motion.pressedOpacity}
                        onPress={() => onChange(mode.value)}
                        hitSlop={HIT_SLOP}
                        style={[segmentStyles.segment, styles.segment]}
                    >
                        <Feather name={mode.icon} size={17} color={selected ? colors.text : colors.textTertiary} />
                    </TouchableOpacity>
                );
            })}
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    track: {
        padding: TRACK_PADDING,
        borderRadius: 18,
        borderWidth: StyleSheet.hairlineWidth,
        marginRight: Spacing.xs,
    },
    chip: {
        top: TRACK_PADDING,
        bottom: TRACK_PADDING,
        left: TRACK_PADDING,
        width: CHIP_WIDTH,
        borderRadius: 16,
    },
    segment: {
        width: CHIP_WIDTH,
        height: 32,
        paddingHorizontal: 0,
    },
});

export default ViewToggle;
