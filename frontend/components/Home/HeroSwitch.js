import { StyleSheet, Text, TouchableOpacity, View, Animated } from 'react-native';
import { Motion, fontFamilies, useTheme } from '../../theme';

const HEIGHT = 34;
const INSET = 3;
// Drawn slim; each part takes a full-size tap.
const HIT_SLOP = { top: 5, bottom: 5 };

// Wide enough for the longest label, the same for every one.
const partWidth = (labels) => {
    const widest = Math.max(...labels.map((label) => (
        Array.from(label).reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e7f ? 13 : 7.4), 0)
    )));
    return Math.max(70, Math.ceil(widest + 24));
};

/**
 * HeroSwitch — Article / Book / Classic, under Home's carousel: a slim track
 * with a clear chip. The chip follows the covers as they are swiped (`scrollX`,
 * on the native driver) rather than jumping once they settle.
 * `options` is [{ id, label }], in the carousel's order.
 */
const HeroSwitch = ({ options, activeId, scrollX, snapInterval, onPick }) => {
    const { colors } = useTheme();
    const width = partWidth(options.map((option) => option.label));
    const end = options.length - 1;
    return (
        <View
            accessibilityRole="tablist"
            style={[styles.track, { backgroundColor: colors.glassTrack, borderColor: colors.glassEdge }]}
        >
            <View pointerEvents="none" collapsable={false} style={StyleSheet.absoluteFill}>
                <Animated.View
                    style={[styles.chip, {
                        width,
                        backgroundColor: colors.glassThumb,
                        transform: [{
                            translateX: scrollX.interpolate({
                                inputRange: [0, Math.max(1, end * snapInterval)],
                                outputRange: [0, end * width],
                                extrapolate: 'clamp',
                            }),
                        }],
                    }]}
                />
            </View>
            {options.map((option, index) => {
                const selected = option.id === activeId;
                return (
                    <TouchableOpacity
                        key={option.id}
                        accessibilityRole="tab"
                        accessibilityLabel={option.label}
                        accessibilityState={{ selected }}
                        activeOpacity={Motion.pressedOpacity}
                        hitSlop={HIT_SLOP}
                        onPress={() => onPick(index)}
                        style={[styles.part, { width }]}
                        testID={`hero-${option.id}`}
                    >
                        <Text
                            numberOfLines={1}
                            style={[styles.label, { color: selected ? colors.text : colors.textSecondary }, selected && styles.labelActive]}
                        >
                            {option.label}
                        </Text>
                    </TouchableOpacity>
                );
            })}
        </View>
    );
};

const styles = StyleSheet.create({
    track: {
        alignSelf: 'center',
        flexDirection: 'row',
        padding: INSET,
        borderRadius: HEIGHT / 2,
        borderWidth: StyleSheet.hairlineWidth,
    },
    chip: {
        position: 'absolute',
        left: INSET,
        top: INSET,
        bottom: INSET,
        borderRadius: HEIGHT / 2 - INSET,
        shadowColor: '#000000',
        shadowOpacity: 0.1,
        shadowRadius: 3,
        shadowOffset: { width: 0, height: 1 },
    },
    part: {
        height: HEIGHT - INSET * 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    label: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 13,
        lineHeight: 17,
    },
    labelActive: {
        fontFamily: fontFamilies.sansSemiBold,
    },
});

export default HeroSwitch;
