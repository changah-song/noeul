import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import useReduceMotion from '../../hooks/useReduceMotion';
import { fontFamilies, Motion, Spacing, useTheme } from '../../theme';
import { MOTION } from '../ui/motion';

// The underline is drawn this wide and scaled to its tab, so that it can move
// on the native driver: switching tabs keeps the JS thread busy.
const UNDERLINE_WIDTH = 100;

/**
 * ShelfTabs — the shelf's text tabs (My books / Public domain / Songs) with
 * an underline that slides to the selected one. Tab positions come from
 * onLayout, so the underline appears once they are measured.
 * `tabs` is [{ id, label, onPress }]; `style` and `tabStyle` refit the row
 * where it sits inside a panel.
 */
const ShelfTabs = ({ tabs, activeId, style, tabStyle }) => {
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const reduceMotion = useReduceMotion();
    const [layouts, setLayouts] = useState({});
    const x = useRef(new Animated.Value(0)).current;
    const scaleX = useRef(new Animated.Value(1)).current;
    const placedRef = useRef(false);
    const active = layouts[activeId];

    useEffect(() => {
        if (!active) return;
        const scale = active.width / UNDERLINE_WIDTH;
        // Scaled about its centre.
        const left = active.x - (UNDERLINE_WIDTH - active.width) / 2;
        if (!placedRef.current || reduceMotion) {
            placedRef.current = true;
            x.setValue(left);
            scaleX.setValue(scale);
            return;
        }
        Animated.parallel([[x, left], [scaleX, scale]].map(([value, toValue]) => (
            Animated.timing(value, {
                toValue,
                duration: MOTION.standard,
                easing: MOTION.easing,
                useNativeDriver: true,
            })
        ))).start();
    }, [active, reduceMotion, scaleX, x]);

    return (
        <View style={[styles.tabs, style]} accessibilityRole="tablist">
            {tabs.map((tab) => {
                const selected = tab.id === activeId;
                return (
                    <TouchableOpacity
                        key={tab.id}
                        accessibilityRole="tab"
                        accessibilityLabel={tab.label}
                        accessibilityState={{ selected }}
                        activeOpacity={Motion.pressedOpacity}
                        onPress={tab.onPress}
                        onLayout={(event) => {
                            const { x: left, width } = event.nativeEvent.layout;
                            setLayouts((current) => (
                                current[tab.id]?.x === left && current[tab.id]?.width === width
                                    ? current
                                    : { ...current, [tab.id]: { x: left, width } }
                            ));
                        }}
                        style={[styles.tab, tabStyle]}
                    >
                        <Text style={[styles.label, selected && styles.labelActive]}>{tab.label}</Text>
                    </TouchableOpacity>
                );
            })}
            {active ? (
                <Animated.View
                    pointerEvents="none"
                    style={[styles.underline, { transform: [{ translateX: x }, { scaleX }] }]}
                />
            ) : null}
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    tabs: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: Spacing.xl6,
        marginHorizontal: Spacing.screenHorizontalDense,
        marginTop: Spacing.xs,
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
        position: 'relative',
    },
    tab: {
        height: 44,
        justifyContent: 'center',
    },
    label: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 15,
        lineHeight: 20,
        color: colors.textTertiary,
    },
    labelActive: {
        fontFamily: fontFamilies.sansSemiBold,
        color: colors.text,
    },
    underline: {
        position: 'absolute',
        left: 0,
        bottom: -1,
        width: UNDERLINE_WIDTH,
        height: 2,
        backgroundColor: colors.accent,
    },
});

export default ShelfTabs;
