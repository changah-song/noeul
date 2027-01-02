import { useMemo } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Motion, Spacing, fontFamilies, useTheme } from '../../theme';
import PageHeader from '../ui/PageHeader';

const SIDE = Spacing.screenHorizontalDense;
// The pictures are 420 x 630, and shown whole.
const PICTURE_WIDTH = 84;
const PICTURE_HEIGHT = PICTURE_WIDTH * 1.5;

const useStyles = () => {
    const { colors } = useTheme();
    return useMemo(() => createStyles(colors), [colors]);
};

/** The rule about changing, a line with a sign: `used` once today's change is made. */
export const ChangeNote = ({ used, text, style }) => {
    const { colors } = useTheme();
    const styles = useStyles();
    return (
        <View style={[styles.change, style]} testID="change-note">
            <Feather name={used ? 'lock' : 'repeat'} size={16} color={colors.textSecondary} />
            <Text style={styles.changeText}>{text}</Text>
        </View>
    );
};

/**
 * PictureRow — one thing to follow: its picture whole, a small line over its
 * name, and `children` under it. `mark` is the icon at the end; `selected` is
 * given where a row is chosen rather than opened.
 */
export const PictureRow = ({ picture, kicker = null, title, mark, selected, resting = false, label, onPress, testID, children }) => {
    const { colors } = useTheme();
    const styles = useStyles();
    return (
        <TouchableOpacity
            accessibilityRole={selected === undefined ? 'button' : 'radio'}
            accessibilityState={selected === undefined ? undefined : { checked: selected, disabled: resting }}
            accessibilityLabel={label}
            activeOpacity={Motion.pressedOpacity}
            disabled={resting}
            onPress={onPress}
            style={[styles.row, resting && styles.rowResting]}
            testID={testID}
        >
            <Image source={picture} accessible={false} fadeDuration={0} resizeMode="cover" style={styles.picture} />
            <View style={styles.copy}>
                {kicker ? <Text style={styles.kicker}>{kicker}</Text> : null}
                <Text style={styles.title} numberOfLines={2}>{title}</Text>
                {children}
            </View>
            <Feather name={mark} size={20} color={selected ? colors.text : colors.textTertiary} />
        </TouchableOpacity>
    );
};

/** DailyReadList — what there is to read a little of each day, in rows, with the rule about changing under them. */
const DailyReadList = ({ title, line, onBack, note, footer = null, children }) => {
    const styles = useStyles();
    const insets = useSafeAreaInsets();
    return (
        <View style={[styles.page, { paddingTop: insets.top }]}>
            <PageHeader title={title} onBack={onBack} />
            <ScrollView
                contentContainerStyle={{ paddingBottom: 28 + (footer ? 0 : insets.bottom) }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                <Text style={styles.intro}>{line}</Text>
                {children}
                {note ? <ChangeNote {...note} style={styles.note} /> : null}
            </ScrollView>
            {footer}
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    page: {
        flex: 1,
        backgroundColor: colors.bgPage,
    },
    intro: {
        paddingTop: 4,
        paddingBottom: 10,
        paddingHorizontal: SIDE,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
        color: colors.textSecondary,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
        marginHorizontal: SIDE,
        paddingVertical: 14,
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
    },
    rowResting: {
        opacity: 0.5,
    },
    picture: {
        width: PICTURE_WIDTH,
        height: PICTURE_HEIGHT,
        borderRadius: 6,
        backgroundColor: colors.surfaceMuted,
    },
    copy: {
        flex: 1,
        minWidth: 0,
        gap: 2,
    },
    kicker: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 19,
        color: colors.textSecondary,
    },
    title: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 17,
        lineHeight: 23,
        color: colors.text,
    },
    change: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderRadius: 12,
        backgroundColor: colors.surfaceMuted,
    },
    note: {
        marginTop: 20,
        marginHorizontal: SIDE,
    },
    changeText: {
        flex: 1,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 14,
        lineHeight: 20,
        color: colors.text,
    },
});

export default DailyReadList;
