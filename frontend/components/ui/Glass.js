import { forwardRef } from 'react';
import { Animated, StyleSheet, View, processColor } from 'react-native';
import { useTheme } from '../../theme';
import { NativeGlassTarget, NativeGlassView } from '../../modules/glass-view/src';

// What each piece of glass is for. `wash` is the colour over what shows
// through; `solid` is what that comes to over the bare page, used where there
// is nothing to look through to.
const TONES = {
    // A round button or a small capsule.
    button: { wash: 'glassButton', solid: 'glassButtonSolid', blur: 7, bend: 9, lift: 5 },
    // The Read/Learn pill: deeper, so the picked tab stands out on it.
    pill: { wash: 'glassPill', solid: 'glassPillSolid', blur: 7, bend: 12, lift: 8 },
    // A list row lifted off the list: almost no wash, so the colour it slides
    // over comes straight through.
    row: { wash: 'glassRow', solid: 'bgPage', blur: 4, bend: 14, lift: 3, clear: true },
    // A chip that slides over labels: hardly any blur, so they show bent in its
    // rim as it passes.
    lens: { wash: 'glassLens', solid: 'glassThumb', blur: 1, bend: 7, lift: 4, clear: true },
    // A panel of text: thick enough to read on.
    panel: { wash: 'glassPanel', solid: 'glassPanelSolid', blur: 24, bend: 0, lift: 14, thick: true },
};

/**
 * Glass — a floating bar, button or panel of glass with its children on it.
 * For what the page passes under (bars, buttons, pop-ups) and what slides over
 * the page (a swiped word, a slider's thumb). Plain: anything that is part of
 * the page (lists, cards, the main button), sheets and questions that dim the
 * page, and the dark message bars, which have to stand out.
 *
 * On Android what it floats over must be inside a GlassTarget, and the glass
 * outside it. That is the page's, unless both are given the same `group`.
 * `tint` ({ wash, solid }) colours this one piece (services/coverTint.js).
 */
const Glass = forwardRef(({ tone = 'button', radius = 22, group = '', tint = null, style, children, ...rest }, ref) => {
    const { colors, isDarkMode } = useTheme();
    const { wash, solid, blur, bend, lift, clear = false, thick = false } = TONES[tone];
    const washColor = tint?.wash ?? colors[wash];
    const solidColor = tint?.solid ?? colors[solid];

    if (!NativeGlassView) {
        return (
            <View
                {...rest}
                ref={ref}
                style={[
                    styles.plain,
                    { borderRadius: radius, backgroundColor: solidColor, borderColor: colors.glassEdge, elevation: lift },
                    style,
                ]}
            >
                {children}
            </View>
        );
    }

    return (
        <NativeGlassView
            {...rest}
            ref={ref}
            radius={radius}
            wash={processColor(washColor)}
            solid={processColor(solidColor)}
            page={processColor(colors.bgPage)}
            rim={processColor(colors.glassRim)}
            edge={processColor(colors.glassEdge)}
            blur={blur}
            bend={bend}
            group={group}
            clear={clear}
            thick={thick}
            dark={isDarkMode}
            style={[{ elevation: lift }, style]}
        >
            {children}
        </NativeGlassView>
    );
});

export const AnimatedGlass = Animated.createAnimatedComponent(Glass);

/** GlassTarget — the content that glass drawn over it shows. */
export const GlassTarget = ({ group = '', style, children, ...rest }) => (
    NativeGlassTarget
        ? <NativeGlassTarget {...rest} group={group} style={[styles.target, style]}>{children}</NativeGlassTarget>
        : <View {...rest} style={[styles.target, style]}>{children}</View>
);

const styles = StyleSheet.create({
    plain: {
        borderWidth: StyleSheet.hairlineWidth,
        shadowColor: '#000000',
        shadowOpacity: 0.1,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 6 },
    },
    target: {
        flex: 1,
    },
});

export default Glass;
