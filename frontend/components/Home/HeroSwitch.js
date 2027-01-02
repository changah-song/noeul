import { StyleSheet, Text, TouchableOpacity, View, Animated } from 'react-native';
import { Motion, fontFamilies, useTheme } from '../../theme';

const HEIGHT = 30;
const INSET = 2;
// Drawn slim; each part takes a full-size tap.
const HIT_SLOP = { top: 9, bottom: 9 };

// Wide enough for the longest label, the same for every one.
const partWidth = (labels) => {
    const widest = Math.max(...labels.map((label) => (
        Array.from(label).reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e7f ? 12 : 6.8), 0)
    )));
    return Math.max(60, Math.ceil(widest + 24));
};

/**
 * HeroSwitch — Article / Book / Classic, under Home's carousel: a track with a
 * chip that slides along it. The chip follows the covers as they are swiped
 * (`scrollX`, on the native driver) rather than jumping once they settle.
 * `options` is [{ id, label, waiting }], in the carousel's order; `waiting` puts a
 * red dot by the label.
 */
const HeroSwitch = ({ options, activeId, scrollX, snapInterval, onPick }) => {
    const { colors } = useTheme();
    const width = partWidth(options.map((option) => option.label));
    const end = options.length - 1;
    // A label takes its picked look as the chip comes under it.
    const near = (index, outputRange) => scrollX.interpolate({
        inputRange: [-0.6, -0.2, 0.2, 0.6].map((stop) => (index + stop) * snapInterval),
        outputRange,
        extrapolate: 'clamp',
    });
    return (
        <View accessibilityRole="tablist" style={[styles.track, { backgroundColor: colors.surfaceMuted }]}>
            <Animated.View
                pointerEvents="none"
                style={[styles.chip, {
                    width,
                    backgroundColor: colors.segmentChip,
                    transform: [{
                        translateX: scrollX.interpolate({
                            inputRange: [0, Math.max(1, end * snapInterval)],
                            outputRange: [0, end * width],
                            extrapolate: 'clamp',
                        }),
                    }],
                }]}
            />
            {options.map((option, index) => (
                <TouchableOpacity
                    key={option.id}
                    accessibilityRole="tab"
                    accessibilityLabel={option.label}
                    accessibilityState={{ selected: option.id === activeId }}
                    activeOpacity={Motion.pressedOpacity}
                    hitSlop={HIT_SLOP}
                    onPress={() => onPick(index)}
                    style={[styles.part, { width }]}
                    testID={`hero-${option.id}`}
                >
                    <Animated.Text
                        numberOfLines={1}
                        style={[styles.label, { color: colors.textSecondary, opacity: near(index, [1, 0, 0, 1]) }]}
                    >
                        {option.label}
                    </Animated.Text>
                    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.picked]}>
                        <Animated.Text
                            numberOfLines={1}
                            style={[styles.label, styles.labelActive, { color: colors.text, opacity: near(index, [0, 1, 1, 0]) }]}
                        >
                            {option.label}
                        </Animated.Text>
                    </View>
                    {option.waiting ? (
                        // By the label's top right corner, which the width leaves room for.
                        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dotRow]}>
                            <Text numberOfLines={1} style={[styles.label, styles.labelActive, styles.unseen]}>{option.label}</Text>
                            <View testID={`waiting-${option.id}`} style={[styles.dot, { backgroundColor: colors.danger }]} />
                        </View>
                    ) : null}
                </TouchableOpacity>
            ))}
        </View>
    );
};

const styles = StyleSheet.create({
    track: {
        alignSelf: 'center',
        flexDirection: 'row',
        padding: INSET,
        borderRadius: HEIGHT / 2,
    },
    chip: {
        position: 'absolute',
        left: INSET,
        top: INSET,
        bottom: INSET,
        borderRadius: HEIGHT / 2 - INSET,
    },
    part: {
        height: HEIGHT - INSET * 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    label: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 12,
        lineHeight: 16,
    },
    labelActive: {
        fontFamily: fontFamilies.sansSemiBold,
    },
    picked: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    // The dot sits after a copy of the label, without moving the label itself.
    dotRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
    },
    unseen: {
        opacity: 0,
    },
    dot: {
        width: 5,
        height: 5,
        borderRadius: 3,
        marginLeft: 1,
        marginRight: -6,
        marginTop: -10,
    },
});

export default HeroSwitch;
