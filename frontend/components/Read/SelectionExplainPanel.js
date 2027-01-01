import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import { fontFamilies, panelLift, spacing, useTheme } from '../../theme';
import ExplainView from './ExplainView';

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * SelectionExplainPanel — the AI explanation of a long-pressed selection, in a
 * bottom sheet like the definition panel: idioms, phrases and archaic words the
 * dictionary doesn't cover, explained in the sentence they appear in. The short
 * meaning streams in first, then the longer explanation. Saving is the word
 * panel's job, so there is no save button here. Tapping the page (or swiping
 * the sheet down) closes it.
 */
const ExplainSheet = ({ text, bottomInset = 0, ...explain }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    // A cut-off selection ("Gabl") is shown as the word it belongs to.
    const [expression, setExpression] = useState('');

    return (
        <View style={[styles.sheet, { paddingBottom: 18 + bottomInset }]}>
            <View style={styles.grabberWrap}>
                <View style={styles.grabber} />
            </View>
            <View style={styles.header}>
                <MaterialIcons name="auto-awesome" size={15} color={colors.textTertiary} />
                <Text style={styles.headerLabel}>{t('selection.aiExplain')}</Text>
            </View>
            <Text style={styles.phrase} selectable numberOfLines={3}>{expression || clean(text)}</Text>
            <ExplainView {...explain} text={text} onExpression={setExpression} />
        </View>
    );
};

// The sheet slides up and fades in, and back out when closed, like the
// definition panel (TopSection). It keeps the last selection on screen while it
// slides away, since the reader clears `text` at once.
const SHOW_MS = 180;
const SelectionExplainPanel = (props) => {
    const phrase = clean(props.text);
    const sentence = props.sentence;
    const [shown, setShown] = useState(() => (phrase ? { text: phrase, sentence } : null));
    const translateY = useRef(new Animated.Value(24)).current;
    const opacity = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        if (phrase) {
            setShown({ text: phrase, sentence });
            Animated.parallel([
                Animated.timing(translateY, {
                    toValue: 0, duration: SHOW_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true,
                }),
                Animated.timing(opacity, {
                    toValue: 1, duration: 120, easing: Easing.out(Easing.quad), useNativeDriver: true,
                }),
            ]).start();
            return;
        }
        Animated.parallel([
            Animated.timing(translateY, {
                toValue: 24, duration: SHOW_MS, easing: Easing.in(Easing.cubic), useNativeDriver: true,
            }),
            Animated.timing(opacity, {
                toValue: 0, duration: SHOW_MS, easing: Easing.in(Easing.quad), useNativeDriver: true,
            }),
        ]).start(({ finished }) => {
            if (finished) setShown(null);
        });
    }, [opacity, phrase, sentence, translateY]);

    if (!shown) return null;
    return (
        <Animated.View
            style={{ opacity, transform: [{ translateY }] }}
            pointerEvents={phrase ? 'auto' : 'none'}
        >
            <ExplainSheet {...props} text={shown.text} sentence={shown.sentence} />
        </Animated.View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    // Matches the definition panel's bottom sheet (TopSection).
    sheet: {
        paddingHorizontal: 24,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        backgroundColor: colors.surfaceElevated,
        borderWidth: StyleSheet.hairlineWidth,
        borderBottomWidth: 0,
        borderColor: colors.border,
        ...panelLift(colors, 'up'),
        maxHeight: 560,
    },
    // The bottom sheet's grabber, as on the definition panel.
    grabberWrap: {
        height: 22,
        paddingTop: 9,
        alignItems: 'center',
    },
    grabber: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: colors.border,
    },
    header: {
        marginTop: 2,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
    },
    headerLabel: {
        flex: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 12,
        color: colors.textTertiary,
    },
    phrase: {
        marginTop: 8,
        fontFamily: fontFamilies.displayMedium,
        fontSize: 22,
        lineHeight: 28,
        color: colors.text,
    },
});

export default memo(SelectionExplainPanel);
