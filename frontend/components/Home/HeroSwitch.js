import { StyleSheet, Text, TouchableOpacity, View, Animated } from 'react-native';
import { Motion, fontFamilies, useTheme } from '../../theme';
import Glass, { GlassTarget } from '../ui/Glass';

const HEIGHT = 38;
const INSET = 3;
// What the chip looks through to: the labels under it, nothing else.
const GROUP = 'hero-switch';
// Between two stops the chip swells a little, as a drop of glass would.
const SWELL = 1.1;
// Drawn slim; each part takes a full-size tap.
const HIT_SLOP = { top: 3, bottom: 3 };

// Wide enough for the longest label, the same for every one.
const partWidth = (labels) => {
    const widest = Math.max(...labels.map((label) => (
        Array.from(label).reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e7f ? 13 : 7.4), 0)
    )));
    return Math.max(70, Math.ceil(widest + 24));
};

/**
 * HeroSwitch — Article / Book / Classic, under Home's carousel: a track of
 * glass, like the Read/Learn pill, with a clear glass chip that bends the
 * labels it slides over. The chip follows the covers as they are swiped
 * (`scrollX`, on the native driver) rather than jumping once they settle.
 * `options` is [{ id, label }], in the carousel's order.
 */
const HeroSwitch = ({ options, activeId, scrollX, snapInterval, onPick }) => {
    const { colors } = useTheme();
    const width = partWidth(options.map((option) => option.label));
    const end = options.length - 1;
    // The sharp label shows once the chip has nearly settled on it; until then
    // only the glass shows it, bent, or there would be two of them.
    const over = (index) => scrollX.interpolate({
        inputRange: [-0.3, -0.1, 0.1, 0.3].map((stop) => (index + stop) * snapInterval),
        outputRange: [0, 1, 1, 0],
        extrapolate: 'clamp',
    });
    // The stops and the points halfway between them.
    const halves = Array.from({ length: Math.max(1, end) * 2 + 1 }, (_, half) => half);
    return (
        <View accessibilityRole="tablist" style={styles.track}>
            {/* In a view of its own: a shadow lifts glass over its siblings. */}
            <View pointerEvents="none" collapsable={false} style={StyleSheet.absoluteFill}>
                <Glass tone="pill" radius={HEIGHT / 2} group="hero-track" style={styles.fill} />
            </View>
            {/* The same labels again for the glass; screen readers get the buttons. */}
            <GlassTarget
                group={GROUP}
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[StyleSheet.absoluteFill, styles.labels]}
            >
                {options.map((option) => (
                    <View key={option.id} style={[styles.part, { width }]}>
                        <Text numberOfLines={1} style={[styles.label, { color: colors.textSecondary }]}>{option.label}</Text>
                    </View>
                ))}
            </GlassTarget>
            <Animated.View
                pointerEvents="none"
                collapsable={false}
                style={[styles.chip, {
                    width,
                    transform: [
                        {
                            translateX: scrollX.interpolate({
                                inputRange: [0, Math.max(1, end * snapInterval)],
                                outputRange: [0, end * width],
                                extrapolate: 'clamp',
                            }),
                        },
                        {
                            scale: scrollX.interpolate({
                                inputRange: halves.map((half) => (half * snapInterval) / 2),
                                outputRange: halves.map((half) => (half % 2 ? SWELL : 1)),
                                extrapolate: 'clamp',
                            }),
                        },
                    ],
                }]}
            >
                <Glass tone="lens" radius={HEIGHT / 2 - INSET} group={GROUP} style={styles.fill} />
            </Animated.View>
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
                    {/* The picked label, sharp on top of the glass. */}
                    <Animated.Text
                        numberOfLines={1}
                        style={[styles.label, styles.labelActive, { color: colors.text, opacity: over(index) }]}
                    >
                        {option.label}
                    </Animated.Text>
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
    },
    fill: {
        flex: 1,
    },
    labels: {
        flexDirection: 'row',
        padding: INSET,
    },
    chip: {
        position: 'absolute',
        left: INSET,
        top: INSET,
        bottom: INSET,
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
