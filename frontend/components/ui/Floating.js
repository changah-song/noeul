import { forwardRef } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { useTheme } from '../../theme';

const TONES = {
    // A round button or a small capsule.
    button: { color: 'floating', lift: 3 },
    // A bar of controls, and the Read/Learn pill.
    bar: { color: 'floating', lift: 6 },
    // A panel of text.
    panel: { color: 'floatingPanel', lift: 12 },
};

/**
 * Floating — a button, bar or panel that lies over the page: one solid colour,
 * a hairline edge and a soft shadow. `backgroundColor` in `style` colours this
 * one piece.
 */
const Floating = forwardRef(({ tone = 'button', radius = 22, style, children, ...rest }, ref) => {
    const { colors } = useTheme();
    const { color, lift } = TONES[tone];
    return (
        <View
            {...rest}
            ref={ref}
            style={[
                styles.piece,
                {
                    borderRadius: radius,
                    backgroundColor: colors[color],
                    shadowRadius: lift * 1.5,
                    shadowOffset: { width: 0, height: lift * 0.6 },
                    elevation: lift,
                },
                style,
            ]}
        >
            {children}
            {/* Drawn over the children, so it takes no room from them. */}
            <View pointerEvents="none" style={[styles.edge, { borderRadius: radius, borderColor: colors.border }]} />
        </View>
    );
});

export const AnimatedFloating = Animated.createAnimatedComponent(Floating);

const styles = StyleSheet.create({
    piece: {
        shadowColor: '#000000',
        shadowOpacity: 0.1,
        // Cuts the children to the corners. On iPhone it would cut the shadow off too.
        overflow: Platform.OS === 'android' ? 'hidden' : 'visible',
    },
    edge: {
        ...StyleSheet.absoluteFillObject,
        borderWidth: StyleSheet.hairlineWidth,
    },
});

export default Floating;
