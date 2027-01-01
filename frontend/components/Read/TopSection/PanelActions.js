import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';

import { fontFamilies, useTheme } from '../../../theme';
import useReduceMotion from '../../../hooks/useReduceMotion';
import { MOTION } from '../../ui/motion';

// A heading that opens its section right under it. The arrow says so: down
// when there is something to open, up while it is open.
const SectionButton = ({ icon, label, open, onPress, testID, colors, styles }) => {
    const reduceMotion = useReduceMotion();
    const turn = useRef(new Animated.Value(open ? 1 : 0)).current;
    useEffect(() => {
        Animated.timing(turn, {
            toValue: open ? 1 : 0,
            duration: reduceMotion ? 0 : MOTION.standard,
            easing: MOTION.easing,
            useNativeDriver: true,
        }).start();
    }, [open, reduceMotion, turn]);
    const ink = open ? colors.text : colors.textSecondary;
    return (
        <Pressable
            testID={testID}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ expanded: open }}
            style={({ pressed }) => [
                styles.section,
                { borderColor: open ? colors.text : colors.borderStrong },
                pressed && styles.pressed,
            ]}
        >
            <MaterialIcons name={icon} size={16} color={ink} />
            <Text style={[styles.sectionLabel, { color: ink }]} numberOfLines={2}>{label}</Text>
            <Animated.View
                style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }}
            >
                <MaterialIcons name="expand-more" size={18} color={ink} />
            </Animated.View>
        </Pressable>
    );
};

/**
 * The row of headings under a definition. `sections`:
 * [{ key, icon, label, open, onPress }]. One alone takes the full width.
 */
export const SectionButtons = ({ sections }) => {
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    return (
        <View style={styles.sections}>
            {sections.map(({ key, ...section }) => (
                <SectionButton key={key} testID={`panel-section-${key}`} colors={colors} styles={styles} {...section} />
            ))}
        </View>
    );
};

/** The long button along the panel's bottom: saves the word, or takes it back. */
export const SaveWordButton = ({ saved, label, onPress }) => {
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const ink = saved ? colors.text : colors.readerTappedWordText;
    return (
        <Pressable
            testID="save-word"
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: saved }}
            style={({ pressed }) => [
                styles.save,
                { backgroundColor: saved ? colors.surfaceMuted : colors.readerTappedWordBg },
                pressed && styles.pressed,
            ]}
        >
            <MaterialIcons name={saved ? 'bookmark' : 'bookmark-border'} size={20} color={ink} />
            <Text style={[styles.saveLabel, { color: ink }]} numberOfLines={1}>{label}</Text>
        </Pressable>
    );
};

const createStyles = (colors) => StyleSheet.create({
    // Opaque: it stays at the top of the panel while its section scrolls under.
    sections: {
        flexDirection: 'row',
        gap: 8,
        paddingHorizontal: 24,
        paddingTop: 12,
        paddingBottom: 6,
        backgroundColor: colors.readerSurface,
    },
    // Grown from the label's own width, so the longer one isn't the one to wrap.
    section: {
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
        minHeight: 46,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingLeft: 10,
        paddingRight: 8,
        paddingVertical: 6,
        borderWidth: 1,
        borderRadius: 14,
    },
    sectionLabel: {
        flexGrow: 1,
        flexShrink: 1,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 14,
        lineHeight: 18,
    },
    save: {
        minHeight: 52,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingHorizontal: 16,
        borderRadius: 16,
    },
    saveLabel: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        lineHeight: 22,
    },
    pressed: {
        opacity: 0.7,
    },
});
