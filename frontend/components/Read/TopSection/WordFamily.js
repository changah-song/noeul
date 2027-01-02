import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useLocalOwner } from '../../../contexts/LocalOwnerContext';
import { useTranslation } from '../../../hooks/useTranslation';
import { useAppContext } from '../../../contexts/AppContext';
import { englishFallbackLabel } from '../../../i18n/contentStrings';
import { fetchWordFamilies, outlineWordParts } from '../../../services/wordFamilies';
import { fontFamilies, serifForText, spacing, useTheme } from '../../../theme';

const KNOWN_ROWS = 3;
const FRESH_ROWS = 2;
// With no word the reader knows, the new ones get the room.
const FRESH_ROWS_ALONE = 4;

// A word's parts and, for the chosen one, the words that share it: first those
// the reader knows, then new ones. Korean: 공 共 "together", 감 感 "feel".
// Chinese: 心 xīn "heart", 情 qíng "feelings", and inside 情 its meaning part 忄
// and sound part 青, each with the characters that share it. English: in- "into",
// spect "look".
// `request` is the character tapped in the heading, a new object per tap.
const WordFamily = ({ language, word, hanja = '', pinyin = '', request = null, onWordPress }) => {
    const { interfaceLanguage } = useAppContext();
    const { activeOwnerId } = useLocalOwner();
    const { t } = useTranslation();
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const outline = useMemo(() => outlineWordParts(language, { word, hanja }), [language, word, hanja]);
    const [families, setFamilies] = useState(null);
    const [selected, setSelected] = useState(null);
    // 'meaning' or 'sound': the piece chosen inside the character, if any.
    const [selectedRole, setSelectedRole] = useState(null);
    const [showAll, setShowAll] = useState(false);

    useEffect(() => {
        let isCancelled = false;
        setFamilies(null);
        const show = (result) => {
            if (!isCancelled) setFamilies(result);
        };
        fetchWordFamilies(language, {
            word, hanja, pinyin, interfaceLanguage, ownerId: activeOwnerId, onPartial: show,
        })
            .then(show)
            .catch((error) => {
                console.warn('[WordFamily] Failed to load word family:', error?.message ?? error);
            });
        return () => {
            isCancelled = true;
        };
    }, [activeOwnerId, hanja, interfaceLanguage, language, pinyin, word]);

    const select = (character, role = null) => {
        setSelected(character);
        setSelectedRole(role);
        setShowAll(false);
    };
    useEffect(() => {
        select(request?.character ?? null);
    }, [hanja, request, word]);

    const parts = families?.parts ?? outline;
    if (parts.length === 0) return null;

    const active = parts.find((part) => part.character === selected)
        ?? parts[0];
    const components = active?.components ?? [];
    const component = components.find((item) => item.role === selectedRole) ?? null;
    const { known = [], fresh = [] } = component ?? active ?? {};
    const shownKnown = showAll ? known : known.slice(0, KNOWN_ROWS);
    const shownFresh = showAll ? fresh : fresh.slice(0, known.length > 0 ? FRESH_ROWS : FRESH_ROWS_ALONE);
    const hiddenCount = known.length + fresh.length - shownKnown.length - shownFresh.length;
    // One Chinese character, or an English word with no parts, is the heading already.
    const showParts = parts.length > 1 || !(language === 'zh' || parts[0].isSelf);

    // The headings name the piece their words share. A word that is its own only
    // part has nothing to tell apart.
    const named = component || showParts ? component ?? active : null;
    const heading = (plainKey, namedKey) => (named
        ? t(namedKey, { character: language === 'en' ? named.title : named.character })
        : t(plainKey));

    // Four tiles don't fit one row: two and two, not three and a stretched one.
    const inPairs = parts.length === 4;

    const renderTile = ({ key, testID, title, note, caption, isActive, paired = false, onPress }) => (
        <Pressable
            key={key}
            testID={testID}
            accessibilityRole="button"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={[title, note, caption].filter(Boolean).join(', ')}
            onPress={onPress}
            style={({ pressed }) => [styles.part, paired && styles.partPaired, isActive && styles.partActive, pressed && styles.pressed]}
        >
            <Text style={[styles.partTitle, serifForText(title)]} numberOfLines={1}>
                {title}
                {note ? <Text style={language === 'zh' ? styles.partPinyin : styles.partHanja}>{` ${note}`}</Text> : null}
            </Text>
            <Text style={[styles.partMeaning, isActive && styles.partMeaningActive]} numberOfLines={2}>
                {caption || ' '}
            </Text>
        </Pressable>
    );

    const renderRow = (entry) => {
        const letters = Array.from(entry.word);
        const sharedEnd = entry.sharedIndex + (entry.sharedLength ?? 1);
        return (
            <Pressable
                key={`${entry.word}-${entry.note}`}
                testID={`family-word-${entry.word}`}
                accessibilityRole="button"
                accessibilityLabel={`${entry.word}, ${entry.definition}`}
                onPress={() => onWordPress?.(entry)}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
                <Text style={[styles.rowWord, serifForText(entry.word, 'regular')]}>
                    {entry.sharedIndex < 0 ? entry.word : (
                        <>
                            {letters.slice(0, entry.sharedIndex).join('')}
                            <Text style={styles.shared}>{letters.slice(entry.sharedIndex, sharedEnd).join('')}</Text>
                            {letters.slice(sharedEnd).join('')}
                        </>
                    )}
                    {entry.note ? (
                        <Text style={language === 'zh' ? styles.rowPinyin : styles.rowHanja}>{`  ${entry.note}`}</Text>
                    ) : null}
                </Text>
                <Text style={styles.rowMeaning} numberOfLines={2}>{entry.definition}</Text>
            </Pressable>
        );
    };

    return (
        <View testID="word-family" style={styles.family}>
            {showParts ? (
                <View style={styles.parts}>
                    {parts.map((part) => renderTile({
                        key: part.character,
                        testID: `family-part-${part.character}`,
                        title: part.title,
                        note: part.note,
                        caption: part.meaning,
                        isActive: part === active,
                        paired: inPairs,
                        onPress: () => select(part.character),
                    }))}
                </View>
            ) : null}

            {components.length > 0 ? (
                <>
                    <Text style={styles.heading}>{t('family.inside', { character: active.character })}</Text>
                    <View style={[styles.parts, styles.components]}>
                        {components.map((item) => renderTile({
                            key: item.role,
                            testID: `family-${item.role}-${item.character}`,
                            title: item.title,
                            note: item.note,
                            caption: t(item.role === 'sound' ? 'family.soundPart' : 'family.meaningPart'),
                            isActive: item === component,
                            // A second tap goes back to the character's own words.
                            onPress: () => select(active.character, item === component ? null : item.role),
                        }))}
                    </View>
                </>
            ) : null}
            {active?.story ? (
                <>
                    <Text style={styles.heading}>{t('family.remember', { character: active.character })}</Text>
                    <Text style={styles.story}>{active.story}</Text>
                </>
            ) : null}

            {shownKnown.length > 0 ? (
                <>
                    <Text style={styles.heading} accessibilityRole="header">{heading('hanja.youKnow', 'family.knownWith')}</Text>
                    {shownKnown.map(renderRow)}
                </>
            ) : null}
            {shownFresh.length > 0 ? (
                <>
                    <Text style={styles.heading} accessibilityRole="header">
                        {known.length > 0
                            ? heading('hanja.newToYou', 'family.newWith')
                            : heading('hanja.sharedWords', component ? 'family.charactersWith' : 'family.wordsWith')}
                    </Text>
                    {shownFresh.map(renderRow)}
                </>
            ) : null}
            {active && families && known.length + fresh.length === 0 ? (
                <Text style={styles.empty}>{t('hanja.none')}</Text>
            ) : null}
            {hiddenCount > 0 ? (
                <Pressable
                    testID="family-show-more"
                    accessibilityRole="button"
                    onPress={() => setShowAll(true)}
                    style={({ pressed }) => [styles.more, pressed && styles.pressed]}
                >
                    <Text style={styles.moreText}>{t('hanja.showMore', { count: hiddenCount })}</Text>
                </Pressable>
            ) : null}
            {families?.englishFallback ? (
                <Text style={styles.empty}>{englishFallbackLabel(interfaceLanguage, families.englishFallback)}</Text>
            ) : null}
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    // In line with the entry above (DictionaryContent's primaryEntry).
    family: {
        paddingHorizontal: 24,
    },
    parts: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: spacing.sm,
        marginTop: 18,
    },
    part: {
        flexGrow: 1,
        flexBasis: 0,
        minWidth: 92,
        minHeight: 64,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 14,
        backgroundColor: colors.surfaceMuted,
    },
    partPaired: {
        flexBasis: '45%',
    },
    partActive: {
        backgroundColor: colors.readerTappedWordSurfaceBg,
    },
    partTitle: {
        fontFamily: fontFamilies.krSerifMedium,
        fontSize: 20,
        lineHeight: 28,
        color: colors.readerBodyInk,
    },
    partHanja: {
        fontFamily: fontFamilies.krSerifRegular,
        fontSize: 15,
        color: colors.readerMutedInk,
    },
    partPinyin: {
        fontFamily: fontFamilies.sans,
        fontSize: 15,
        color: colors.readerMutedInk,
    },
    components: {
        marginTop: 6,
    },
    story: {
        marginTop: 2,
        fontFamily: fontFamilies.sans,
        fontSize: 15,
        lineHeight: 21,
        color: colors.textSecondary,
    },
    partMeaning: {
        fontFamily: fontFamilies.sans,
        fontSize: 14,
        lineHeight: 19,
        color: colors.readerMutedInk,
    },
    partMeaningActive: {
        color: colors.readerBodyInk,
    },
    heading: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 20,
        marginTop: 18,
        color: colors.readerMutedInk,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        minHeight: 46,
        paddingVertical: 6,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.readerBorder,
    },
    rowWord: {
        flexShrink: 0,
        fontFamily: fontFamilies.krSerifRegular,
        fontSize: 17,
        lineHeight: 26,
        color: colors.readerBodyInk,
    },
    shared: {
        backgroundColor: colors.readerTappedWordSurfaceBg,
    },
    rowHanja: {
        fontSize: 14,
        color: colors.readerMutedInk,
    },
    rowPinyin: {
        fontFamily: fontFamilies.sans,
        fontSize: 14,
        color: colors.readerMutedInk,
    },
    rowMeaning: {
        flex: 1,
        textAlign: 'right',
        fontFamily: fontFamilies.sans,
        fontSize: 15,
        lineHeight: 20,
        color: colors.textSecondary,
    },
    empty: {
        marginTop: 18,
        fontFamily: fontFamilies.sans,
        fontSize: 14,
        lineHeight: 20,
        color: colors.readerMutedInk,
    },
    more: {
        minHeight: 46,
        justifyContent: 'center',
    },
    moreText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        color: colors.textSecondary,
    },
    pressed: {
        opacity: 0.6,
    },
});

export default WordFamily;
