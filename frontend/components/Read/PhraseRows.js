import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';

import { useTranslation } from '../../hooks/useTranslation';
import { isPhraseSaved, removePhrase, savePhrase } from '../../services/savedPhrases';
import { showMessage } from '../../services/messageBar';
import { Motion, fontFamilies, useTheme } from '../../theme';

const PhraseRow = ({ phrase, where, onChanged, styles }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const [saved, setSaved] = useState(false);
    const busyRef = useRef(false);
    useEffect(() => {
        let active = true;
        isPhraseSaved(phrase, where).then((value) => { if (active) setSaved(value); }, () => {});
        return () => { active = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phrase, where.ownerId, where.language]);

    const toggle = async () => {
        if (busyRef.current) return;
        busyRef.current = true;
        // Shown at once, and taken back if it can't be kept.
        setSaved(!saved);
        try {
            await (saved ? removePhrase : savePhrase)(phrase, where);
            onChanged?.();
        } catch (error) {
            console.warn('[PhraseRows] Phrase not saved:', error?.message ?? error);
            setSaved(saved);
            showMessage({ text: t('lookup.saveFailed') });
        } finally {
            busyRef.current = false;
        }
    };

    return (
        <View style={styles.row}>
            <View style={styles.copy}>
                <Text style={styles.phrase} selectable>{phrase.phrase}</Text>
                <Text style={styles.meaning} selectable>{phrase.meaning}</Text>
            </View>
            <TouchableOpacity
                testID={`save-phrase-${phrase.phrase}`}
                accessibilityRole="button"
                accessibilityLabel={`${saved ? t('lookup.saved') : t('lookup.savePhrase')}: ${phrase.phrase}`}
                accessibilityState={{ selected: saved }}
                activeOpacity={Motion.pressedOpacity}
                onPress={toggle}
                style={[styles.button, saved && styles.buttonSaved]}
            >
                <MaterialIcons
                    name={saved ? 'bookmark' : 'bookmark-border'}
                    size={18}
                    color={saved ? colors.text : colors.readerTappedWordText}
                />
                <Text style={[styles.buttonText, saved && styles.buttonTextSaved]}>
                    {saved ? t('lookup.saved') : t('lookup.savePhrase')}
                </Text>
            </TouchableOpacity>
        </View>
    );
};

/**
 * PhraseRows — the set phrases an AI explanation found in the sentence (idioms,
 * figures of speech, phrasal verbs), each with its meaning and a button to save
 * just that. `where` is services/savedPhrases.js's; `onChanged` follows a save.
 */
const PhraseRows = ({ phrases, where, onChanged }) => {
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    return phrases.map((phrase) => (
        <PhraseRow key={phrase.phrase} phrase={phrase} where={where} onChanged={onChanged} styles={styles} />
    ));
};

const createStyles = (colors) => StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 10,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.border,
    },
    copy: {
        flex: 1,
        minWidth: 0,
        gap: 1,
    },
    phrase: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        lineHeight: 23,
        color: colors.text,
    },
    meaning: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textSecondary,
    },
    // The save button of the word panel, smaller.
    button: {
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 14,
        borderRadius: 14,
        backgroundColor: colors.readerTappedWordBg,
    },
    buttonSaved: {
        backgroundColor: colors.surfaceMuted,
    },
    buttonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 19,
        color: colors.readerTappedWordText,
    },
    buttonTextSaved: {
        color: colors.text,
    },
});

export default PhraseRows;
