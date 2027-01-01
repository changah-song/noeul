import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';

import { fontFamilies, useTheme } from '../../../theme';

/**
 * An icon at the right of the save button that opens a section of the panel
 * (AI explanation, Etymology), filled while its section is open.
 */
export const SectionButton = ({ icon, label, open, onPress, testID }) => {
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    return (
        <Pressable
            testID={testID}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ expanded: open }}
            style={({ pressed }) => [
                styles.section,
                open && { backgroundColor: colors.surfaceMuted, borderColor: colors.text },
                pressed && styles.pressed,
            ]}
        >
            <MaterialIcons name={icon} size={22} color={colors.text} />
        </Pressable>
    );
};

/** The long button in the panel's bottom row: saves the word, or takes it back. */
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
    section: {
        width: 52,
        height: 52,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: colors.borderStrong,
        borderRadius: 16,
    },
    save: {
        flex: 1,
        minWidth: 0,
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
