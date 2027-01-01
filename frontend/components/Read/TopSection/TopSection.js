import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { DICTIONARY_BOTTOM_PADDING, dictionaryBottomPadding } from '../readerTextSizing';
import * as Clipboard from 'expo-clipboard';
import { useTranslation } from '../../../hooks/useTranslation';
import { useAppContext } from '../../../contexts/AppContext';
import { getLocalizedLanguageName } from '../../../i18n/userFacing';
import {
    normalizeBookLanguage,
    normalizeInterfaceLanguageCode,
} from '../../../constants/languages';
import { fontFamilies, panelLift, useTheme } from '../../../theme';
import useReduceMotion from '../../../hooks/useReduceMotion';
import { MOTION } from '../../ui/motion';
import TranslationContent from './TranslationContent';
import DictionaryContent from './DictionaryContent';
import SentenceTranslation, { sentenceTranslationMaxHeight } from '../SentenceTranslation';

// Under the definition: the row of headings (AI explanation, Etymology) and
// the save button along the bottom.
const ACTIONS_HEIGHT = 64 + 63;
// The hint about saving words, while it shows over the definition.
const SAVE_NUDGE_HEIGHT = 96;
// The word panel hugs its content; these are only ceilings. Past them the
// panel body scrolls inside DictionaryContent while the save button stays put.
const DICTIONARY_MAX_HEIGHT = 200 + ACTIONS_HEIGHT;
// Chinese packs several readings + numbered senses inline, so it gets more room.
const DICTIONARY_ZH_MAX_HEIGHT = 240 + ACTIONS_HEIGHT;
const DICTIONARY_EXPANDED_MAX_HEIGHT = 610;
// However small the screen, some of the page stays in view above the panel.
const EXPANDED_MAX_SCREEN_SHARE = 0.76;
const TRANSLATION_MAX_SCROLL_HEIGHT = 150;
// Room under the last line of the definition, so it doesn't sit on the
// panel's bottom edge (the max height grows by the same amount).
const DICTIONARY_BOTTOM_PADDING_EXTRA = DICTIONARY_BOTTOM_PADDING - 12;
const TOP_PLACEMENT_DICTIONARY_TOP_PADDING = 22;
const TOP_PLACEMENT_DICTIONARY_BOTTOM_PADDING = 4;

const TopSection = ({
    onExtendSelection,
    highlightedWord,
    sourceSentence = '',
    // A tap inside a phrase ("gave up"): the single word tapped, offered on
    // the phrase's card as a chip.
    phraseWord = '',
    isNativeSelection,
    placement = 'bottom',
    isDarkMode,
    onClose,
    onWordSave,
    onWordUnsave,
    onSavedWordsChanged,
    currentBook,
    sourceBook,
    savedWords,
    // (surface) => 1 underlined, 2 in the level sample, 0 neither: recorded on
    // the lookup so the level counts it only when reading past it is logged.
    levelMarkFor,
    // Filled by the dictionary with the save/unsave of the entry on show; a
    // second tap on the open word calls it.
    saveToggleRef = null,
    // Called when the dictionary has its answer for the word (found or not),
    // with the word's { word, pinyin, gloss } in a Chinese book.
    onLookupResolved,
    translationVisualState = {},
    // The reader has no tab bar: a bottom panel pads its own way past the
    // system gesture bar.
    bottomInset = 0,
    // The tapped word's sentence, translated under the definition:
    // { sentence, wordOffset, sourceLanguage, targetLanguage, readerFontSize }.
    // Left out, the panel is the definition alone.
    sentenceTranslation = null,
}) => {
    const { t } = useTranslation();
    const { colors: themeColors } = useTheme();
    const { height: windowHeight } = useWindowDimensions();
    const styles = useMemo(() => createStyles(themeColors), [themeColors]);
    const { interfaceLanguage, targetLanguage: activeTargetLanguage } = useAppContext();
    const [visibleWord, setVisibleWord] = useState('');
    // The mode the panel was showing, kept through the fade-out so a closing
    // translation doesn't flip to (and mount) the dictionary for its last frames.
    const [visibleIsNativeSelection, setVisibleIsNativeSelection] = useState(false);
    const [isCopied, setIsCopied] = useState(false);
    const [isCopying, setIsCopying] = useState(false);
    const [isLookupExpanded, setIsLookupExpanded] = useState(false);
    const [canExpandLookup, setCanExpandLookup] = useState(false);
    // The explanation is what's open: the panel can stay open for it even where
    // the word has nothing else to pull out.
    const [explaining, setExplaining] = useState(false);
    const canOpenLookup = canExpandLookup || explaining;
    const [saveNudgeShown, setSaveNudgeShown] = useState(false);
    const [translationStatus, setTranslationStatus] = useState({
        isLoading: false,
        hasError: false,
        hasText: false,
        translatedText: '',
    });
    const copyTimeoutRef = useRef(null);
    const shownTranslationRef = useRef(null);
    const prevWordRef = useRef('');
    const canExpandLookupRef = useRef(false);
    const placementRef = useRef(placement);
    const expandedRef = useRef(false);
    expandedRef.current = isLookupExpanded;
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const translateY = useRef(new Animated.Value(24)).current;
    const dragOffset = useRef(new Animated.Value(0)).current;
    const sheetTranslateY = useRef(Animated.add(translateY, dragOffset)).current;
    const opacity = useRef(new Animated.Value(0)).current;
    const reduceMotion = useReduceMotion();
    const reduceMotionRef = useRef(reduceMotion);
    reduceMotionRef.current = reduceMotion;
    // Opening and closing the roots / characters section moves the panel's
    // ceiling between two heights. The section is drawn (contentExpanded) from
    // the first moment it is pulled out until it is fully back in, so the
    // panel always has something to show while it moves (resizing).
    const [contentExpanded, setContentExpanded] = useState(false);
    const contentExpandedRef = useRef(false);
    const [resizing, setResizing] = useState(false);
    const ceiling = useRef(new Animated.Value(0)).current;
    const panelHeightRef = useRef(0);
    // The panel's height with the section in, to close back to.
    const restHeightRef = useRef(0);
    const dragFromRef = useRef(0);
    const maxHeightsRef = useRef({ collapsed: 0, expanded: 0 });
    const showSection = useRef((shown) => {
        contentExpandedRef.current = shown;
        setContentExpanded(shown);
    }).current;
    const pullOut = useRef(() => {
        if (contentExpandedRef.current) return;
        restHeightRef.current = panelHeightRef.current;
        showSection(true);
    }).current;
    const settleHeight = useRef((expanded) => {
        const from = panelHeightRef.current;
        if (from <= 0 || reduceMotionRef.current) {
            ceiling.stopAnimation();
            setResizing(false);
            showSection(expanded);
            return;
        }
        if (expanded) pullOut();
        ceiling.setValue(from);
        setResizing(true);
        Animated.timing(ceiling, {
            toValue: expanded
                ? maxHeightsRef.current.expanded
                : (restHeightRef.current || maxHeightsRef.current.collapsed),
            duration: MOTION.standard + 60,
            easing: MOTION.easing,
            useNativeDriver: false,
        }).start(({ finished }) => {
            if (!finished) return;
            if (!expanded) showSection(false);
            setResizing(false);
        });
    }).current;
    // The grab bar: the panel follows the finger both ways. Dragging toward
    // the edge it sits on collapses an expanded panel, and otherwise closes
    // it; dragging away from that edge pulls out the roots / characters.
    const panResponder = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gestureState) => (
            Math.abs(gestureState.dy) > 8
            && Math.abs(gestureState.dy) > Math.abs(gestureState.dx)
        ),
        // The reader closes the panel on a swipe down anywhere on it; a drag
        // that began on the bar stays the bar's.
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
            ceiling.stopAnimation();
            dragFromRef.current = panelHeightRef.current;
        },
        onPanResponderMove: (_, gestureState) => {
            // Down for the bottom panel, up for the top one.
            const towardEdge = placementRef.current === 'top' ? -gestureState.dy : gestureState.dy;
            if (expandedRef.current || (towardEdge < 0 && canExpandLookupRef.current)) {
                dragOffset.setValue(0);
                if (dragFromRef.current <= 0) return;
                pullOut();
                setResizing(true);
                ceiling.setValue(Math.min(
                    maxHeightsRef.current.expanded,
                    Math.max(restHeightRef.current, dragFromRef.current - towardEdge)
                ));
                return;
            }
            if (contentExpandedRef.current) ceiling.setValue(restHeightRef.current);
            dragOffset.setValue(placementRef.current === 'top'
                ? Math.min(0, gestureState.dy)
                : Math.max(0, gestureState.dy));
        },
        onPanResponderRelease: (_, gestureState) => {
            const isTop = placementRef.current === 'top';
            const towardEdge = isTop ? -gestureState.dy : gestureState.dy;
            const flungToEdge = isTop ? gestureState.vy < -0.8 : gestureState.vy > 0.8;

            if (towardEdge < -28 && canExpandLookupRef.current && !expandedRef.current) {
                setIsLookupExpanded(true);
                return;
            }
            if (towardEdge > 28 && expandedRef.current) {
                setIsLookupExpanded(false);
                return;
            }
            // Not far enough either way: back to where it was.
            if (contentExpandedRef.current) settleHeight(expandedRef.current);
            if (expandedRef.current) return;
            if (towardEdge > 70 || (towardEdge > 20 && flungToEdge)) {
                onCloseRef.current?.();
                return;
            }
            Animated.spring(dragOffset, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
        },
        onPanResponderTerminate: () => {
            if (contentExpandedRef.current) settleHeight(expandedRef.current);
            Animated.spring(dragOffset, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
        },
    })).current;

    useEffect(() => {
        placementRef.current = placement;
    }, [placement]);

    useEffect(() => {
        if (highlightedWord && highlightedWord !== prevWordRef.current) {
            prevWordRef.current = highlightedWord;
            setIsLookupExpanded(false);
            // Another word starts at its own size, at once.
            ceiling.stopAnimation();
            showSection(false);
            setResizing(false);
            setCanExpandLookup(false);
            setExplaining(false);
            // The same object when it is already blank: no render for nothing.
            setTranslationStatus((previous) => (
                previous.isLoading || previous.hasError || previous.hasText || previous.translatedText
                    ? { isLoading: false, hasError: false, hasText: false, translatedText: '' }
                    : previous
            ));
            setIsCopied(false);
            setIsCopying(false);
        }
    }, [ceiling, highlightedWord, showSection]);

    useEffect(() => {
        if (isLookupExpanded || contentExpandedRef.current) settleHeight(isLookupExpanded);
    }, [isLookupExpanded, settleHeight]);

    useEffect(() => {
        canExpandLookupRef.current = canOpenLookup;
        if (!canOpenLookup) {
            setIsLookupExpanded(false);
        }
    }, [canOpenLookup]);

    useEffect(() => () => {
        if (copyTimeoutRef.current) {
            clearTimeout(copyTimeoutRef.current);
        }
    }, []);

    useEffect(() => {
        if (highlightedWord) {
            setVisibleWord(highlightedWord);
            dragOffset.setValue(0);
            Animated.parallel([
                Animated.timing(translateY, {
                    toValue: 0,
                    duration: 180,
                    easing: Easing.out(Easing.cubic),
                    useNativeDriver: true,
                }),
                Animated.timing(opacity, {
                    toValue: 1,
                    duration: 120,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: true,
                }),
            ]).start();
            return;
        }

        prevWordRef.current = '';
        Animated.parallel([
            Animated.timing(translateY, {
                toValue: 24,
                duration: 180,
                easing: Easing.in(Easing.cubic),
                useNativeDriver: true,
            }),
            Animated.timing(opacity, {
                toValue: 0,
                duration: 180,
                easing: Easing.in(Easing.quad),
                useNativeDriver: true,
            }),
        ]).start(({ finished }) => {
            if (finished) {
                setVisibleWord('');
                dragOffset.setValue(0);
            }
        });
    }, [dragOffset, highlightedWord, opacity, translateY]);

    useEffect(() => {
        if (highlightedWord) {
            setVisibleIsNativeSelection(Boolean(isNativeSelection));
        }
    }, [highlightedWord, isNativeSelection]);

    // Tapping a hanja character (or the grabber) opens the roots section.
    const handleRequestExpand = useCallback(() => {
        if (canExpandLookupRef.current) {
            setIsLookupExpanded(true);
        }
    }, []);

    const handleRequestCollapse = useCallback(() => setIsLookupExpanded(false), []);

    // Asking for the explanation opens the panel for it.
    const handleExplainChange = useCallback((open) => {
        setExplaining(open);
        if (open) setIsLookupExpanded(true);
    }, []);

    // One section swapped for the other: grow from the height it has now.
    const handleSectionSwap = useCallback(() => settleHeight(true), [settleHeight]);

    const toggleLookupExpanded = useCallback(() => {
        if (canExpandLookupRef.current) {
            setIsLookupExpanded((previous) => !previous);
        }
    }, []);

    const handleTranslationStatusChange = useCallback((nextStatus) => {
        setTranslationStatus((previousStatus) => {
            const normalizedStatus = {
                isLoading: Boolean(nextStatus?.isLoading),
                hasError: Boolean(nextStatus?.hasError),
                hasText: Boolean(nextStatus?.hasText),
                translatedText: typeof nextStatus?.translatedText === 'string' ? nextStatus.translatedText : '',
            };

            if (
                previousStatus.isLoading === normalizedStatus.isLoading &&
                previousStatus.hasError === normalizedStatus.hasError &&
                previousStatus.hasText === normalizedStatus.hasText &&
                previousStatus.translatedText === normalizedStatus.translatedText
            ) {
                return previousStatus;
            }

            return normalizedStatus;
        });
    }, []);

    // The tapped word shows in the render that brings it, not one render
    // later through visibleWord (which only keeps the last word on the panel
    // while it fades away).
    const shownWord = highlightedWord || visibleWord;
    if (!shownWord) {
        return null;
    }

    // The last one stays on the panel while it fades away, as the word does.
    if (highlightedWord) shownTranslationRef.current = sentenceTranslation;

    const isTranslationMode = highlightedWord ? Boolean(isNativeSelection) : visibleIsNativeSelection;
    const isTopPlacement = placement === 'top';
    const panelColors = {
        background: themeColors.readerSurface,
        border: themeColors.readerBorder,
        text: themeColors.readerBodyInk,
        accent: themeColors.readerProgressFill,
        closeIcon: themeColors.readerSubtleInk,
    };

    const dictionaryBookLanguage = normalizeBookLanguage(
        sourceBook?.language ?? activeTargetLanguage ?? 'ko'
    );
    const isChineseDictionarySheet = dictionaryBookLanguage === 'zh';
    // The panel sizes itself to its content (no fixed heights, so a one-line
    // definition never leaves blank space); each mode only sets a ceiling.
    const dictionaryMaxHeight = (isChineseDictionarySheet ? DICTIONARY_ZH_MAX_HEIGHT : DICTIONARY_MAX_HEIGHT)
        + (saveNudgeShown ? SAVE_NUDGE_HEIGHT : 0);
    const translationText = shownWord;
    const translationSourceLanguage = dictionaryBookLanguage;
    const translationTargetLanguage = normalizeInterfaceLanguageCode(interfaceLanguage);
    // Both ends named in the interface language ("Coréen → Français").
    const translationSourceLabel = getLocalizedLanguageName(translationSourceLanguage, t);
    const translationTargetLabel = getLocalizedLanguageName(translationTargetLanguage, t);
    const bottomPanelInset = !isTopPlacement && !isTranslationMode ? bottomInset : 0;
    const roomUnderText = DICTIONARY_BOTTOM_PADDING_EXTRA + bottomPanelInset;
    const shownTranslation = !isTranslationMode && shownTranslationRef.current?.sentence
        ? shownTranslationRef.current
        : null;
    // The translation comes on top of the definition's own room.
    const translationRoom = shownTranslation ? sentenceTranslationMaxHeight(shownTranslation) : 0;
    const expandedMaxHeight = Math.min(
        DICTIONARY_EXPANDED_MAX_HEIGHT + roomUnderText + translationRoom,
        Math.round(windowHeight * EXPANDED_MAX_SCREEN_SHARE)
    );
    maxHeightsRef.current = {
        collapsed: Math.min(dictionaryMaxHeight + roomUnderText + translationRoom, expandedMaxHeight),
        expanded: expandedMaxHeight,
    };
    const restingMaxHeight = contentExpanded ? maxHeightsRef.current.expanded : maxHeightsRef.current.collapsed;
    const sheetSizeStyle = isTranslationMode ? null : { maxHeight: resizing ? ceiling : restingMaxHeight };
    const sheetBottomPadding = isTranslationMode
        ? 14
        : (isTopPlacement ? TOP_PLACEMENT_DICTIONARY_BOTTOM_PADDING : dictionaryBottomPadding(bottomPanelInset));
    const forceTranslationLoading = Boolean(translationVisualState.loading);
    const forceTranslationError = Boolean(translationVisualState.error);
    const forceTranslationCopied = Boolean(translationVisualState.copied);
    const isTranslationBusy = isTranslationMode && (forceTranslationLoading || translationStatus.isLoading);
    const hasTranslationError = isTranslationMode && (forceTranslationError || translationStatus.hasError);
    const copyableTranslationText = translationStatus.translatedText.trim();
    const canCopyTranslation = isTranslationMode && !isTranslationBusy && !hasTranslationError && Boolean(copyableTranslationText);
    const isCopyConfirmed = isCopied || forceTranslationCopied;

    const handleCopy = async () => {
        if (isCopied || isCopying || !canCopyTranslation) {
            return;
        }

        setIsCopying(true);
        try {
            await Clipboard.setStringAsync(copyableTranslationText);
            setIsCopied(true);
            if (copyTimeoutRef.current) {
                clearTimeout(copyTimeoutRef.current);
            }
            copyTimeoutRef.current = setTimeout(() => {
                setIsCopied(false);
            }, 1800);
        } catch (error) {
            console.warn('[TopSection] Failed to copy translation', error);
        } finally {
            setIsCopying(false);
        }
    };

    // The strip along the panel's page-facing edge: drag it to close the
    // panel. The grey pill is drawn only when there is more to pull out (the
    // roots / characters section); it then opens that on a tap or a drag the
    // other way. There is no close button: a swipe, a tap on the page or back
    // closes the panel.
    const renderGrabber = (position) => {
        const wrapStyle = position === 'bottom' ? styles.grabberWrapBottom : styles.grabberWrap;
        const grabberLabel = explaining
            ? t('lookup.aiExplanation')
            : isChineseDictionarySheet
                ? t(isLookupExpanded ? 'lookup.hideCharacters' : 'lookup.showCharacters')
                : t(isLookupExpanded ? 'lookup.hideRoots' : 'lookup.showRoots');

        return (
            <View {...panResponder.panHandlers} style={styles.grabberRow}>
                {canOpenLookup ? (
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={grabberLabel}
                        accessibilityState={{ expanded: isLookupExpanded }}
                        activeOpacity={0.6}
                        onPress={toggleLookupExpanded}
                        style={[wrapStyle, styles.grabberTouch]}
                    >
                        <View style={styles.grabber} />
                    </TouchableOpacity>
                ) : (
                    <View style={[wrapStyle, styles.grabberTouch]} />
                )}
            </View>
        );
    };

    const renderIconButton = ({ icon, label, onPress, disabled = false, color }) => (
        <TouchableOpacity
            key={icon}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled }}
            activeOpacity={0.6}
            disabled={disabled}
            onPress={onPress}
            hitSlop={{ top: 5, bottom: 5, left: 2, right: 2 }}
            style={[styles.iconButton, disabled && styles.iconButtonDisabled]}
        >
            <MaterialIcons
                name={icon}
                size={icon === 'content-copy' || icon === 'check' ? 17 : 21}
                color={color || themeColors.text}
            />
        </TouchableOpacity>
    );

    return (
        <Animated.View
            style={[
                styles.lift,
                isTopPlacement && styles.liftTop,
                isTranslationMode && styles.liftTranslation,
                isTopPlacement && isTranslationMode && styles.liftTranslationTop,
                { backgroundColor: panelColors.background },
                {
                    opacity,
                    transform: [{ translateY: sheetTranslateY }],
                },
            ]}
        >
        {/* Its size is moved from JS and the panel itself on the native
            driver; one view can't take both. */}
        <Animated.View
            style={[styles.sizer, sheetSizeStyle]}
            onLayout={(event) => {
                panelHeightRef.current = event?.nativeEvent?.layout?.height ?? 0;
            }}
        >
        <View
            style={[
                styles.sheet,
                isTopPlacement && styles.sheetTop,
                !isTranslationMode ? styles.sheetDictionary : styles.sheetTranslationBase,
                isTopPlacement && !isTranslationMode && styles.sheetDictionaryTop,
                isTopPlacement && isTranslationMode && styles.sheetTranslationTop,
                { paddingBottom: sheetBottomPadding },
                { backgroundColor: panelColors.background, borderColor: panelColors.border },
            ]}
        >
            {isTranslationMode ? (
                <View style={styles.translationHeader}>
                    <View style={styles.translationHeaderLeft}>
                        <MaterialIcons name="translate" size={16} color={themeColors.textTertiary} />
                        <Text numberOfLines={1} style={[styles.translationLangText, { color: themeColors.textTertiary }]}>
                            {translationSourceLabel} → {translationTargetLabel}
                        </Text>
                    </View>
                    {isNativeSelection && onExtendSelection ? renderIconButton({
                        icon: 'chevron-left',
                        label: t('read.addPreviousSentence'),
                        onPress: () => onExtendSelection('previous'),
                    }) : null}
                    {isNativeSelection && onExtendSelection ? renderIconButton({
                        icon: 'chevron-right',
                        label: t('read.addNextSentence'),
                        onPress: () => onExtendSelection('next'),
                    }) : null}
                    {renderIconButton({
                        icon: isCopyConfirmed ? 'check' : 'content-copy',
                        label: isCopyConfirmed ? t('lookup.copied') : t('lookup.copy'),
                        onPress: handleCopy,
                        disabled: !canCopyTranslation && !isCopyConfirmed,
                    })}
                </View>
            ) : null}

            {!isTopPlacement && !isTranslationMode ? renderGrabber('top') : null}

            <View style={isTranslationMode ? styles.contentTranslation : styles.content}>
                {!isTranslationMode ? (
                    <DictionaryContent
                        highlightedWord={shownWord}
                        sourceSentence={sourceSentence}
                        phraseWord={phraseWord}
                        // Between the definition and the two headings.
                        translation={shownTranslation
                            ? <SentenceTranslation {...shownTranslation} word={shownWord} />
                            : null}
                        isDarkMode={isDarkMode}
                        onWordSave={onWordSave}
                        onWordUnsave={onWordUnsave}
                        onSavedWordsChanged={onSavedWordsChanged}
                        onCanExpandChange={setCanExpandLookup}
                        onRequestExpand={handleRequestExpand}
                        onRequestCollapse={handleRequestCollapse}
                        onSectionSwap={handleSectionSwap}
                        onExplainChange={handleExplainChange}
                        onSaveNudgeChange={setSaveNudgeShown}
                        isPanelExpanded={contentExpanded}
                        isPanelOpen={isLookupExpanded}
                        currentBook={currentBook}
                        sourceBook={sourceBook}
                        savedWords={savedWords}
                        levelMarkFor={levelMarkFor}
                        saveToggleRef={saveToggleRef}
                        onContentLoaded={onLookupResolved}
                    />
                ) : (
                    <TranslationContent
                        key={`${translationText}-${translationSourceLanguage}-${translationTargetLanguage}-translation`}
                        highlightedWord={translationText}
                        isDarkMode={isDarkMode}
                        sourceLanguage={translationSourceLanguage}
                        targetLanguage={translationTargetLanguage}
                        compact
                        forceLoading={forceTranslationLoading}
                        forceError={forceTranslationError}
                        forceErrorMessage={translationVisualState.errorMessage}
                        forceTranslatedText={translationVisualState.translatedText}
                        maxScrollHeight={TRANSLATION_MAX_SCROLL_HEIGHT}
                        bottomPadding={0}
                        nestedScrollEnabled
                        onStatusChange={handleTranslationStatusChange}
                    />
                )}
            </View>

            {isTopPlacement && !isTranslationMode ? renderGrabber('bottom') : null}
        </View>
        </Animated.View>
        </Animated.View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    // The shadow lives on this outer view and the clipping on the sheet
    // inside it: one view can't do both on iOS, where clipping cuts the
    // shadow off. It carries the sheet's shape so the shadow follows it.
    lift: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        ...panelLift(colors, 'up'),
    },
    sizer: {
        flexShrink: 1,
        minHeight: 0,
    },
    liftTop: {
        borderTopLeftRadius: 0,
        borderTopRightRadius: 0,
        borderBottomLeftRadius: 24,
        borderBottomRightRadius: 24,
        ...panelLift(colors, 'down'),
    },
    // The sentence translation is a floating card, not a sheet.
    liftTranslation: {
        marginHorizontal: 12,
        marginBottom: 16,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderBottomLeftRadius: 24,
        borderBottomRightRadius: 24,
        ...panelLift(colors, 'down'),
    },
    liftTranslationTop: {
        marginTop: 8,
        marginBottom: 0,
    },
    sheet: {
        flexShrink: 1,
        minHeight: 0,
        paddingHorizontal: 24,
        paddingTop: 12,
        paddingBottom: DICTIONARY_BOTTOM_PADDING,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderBottomLeftRadius: 0,
        borderBottomRightRadius: 0,
        backgroundColor: colors.surfaceElevated,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: colors.border,
        borderBottomWidth: 0,
        overflow: 'hidden',
    },
    sheetTop: {
        borderTopLeftRadius: 0,
        borderTopRightRadius: 0,
        borderBottomLeftRadius: 24,
        borderBottomRightRadius: 24,
        borderTopWidth: 0,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    sheetDictionary: {
        paddingHorizontal: 0,
        paddingTop: 0,
    },
    sheetDictionaryTop: {
        paddingTop: TOP_PLACEMENT_DICTIONARY_TOP_PADDING,
    },
    sheetTranslationBase: {
        paddingHorizontal: 14,
        paddingTop: 8,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderBottomLeftRadius: 24,
        borderBottomRightRadius: 24,
        borderWidth: StyleSheet.hairlineWidth,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    sheetTranslationTop: {
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    translationHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
        marginBottom: 2,
        marginRight: -6,
    },
    translationHeaderLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        flex: 1,
        minWidth: 0,
    },
    translationLangText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 12,
        lineHeight: 16,
        flexShrink: 1,
    },
    iconButton: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconButtonDisabled: {
        opacity: 0.35,
    },
    // No flex: 1 here. The sheet has no fixed height, so the body hugs its
    // content and only shrinks (and scrolls) once it reaches the sheet's ceiling.
    content: {
        flexGrow: 0,
        flexShrink: 1,
        minHeight: 0,
    },
    contentTranslation: {
        paddingHorizontal: 0,
        paddingTop: 0,
    },
    grabberWrap: {
        height: 16,
        paddingTop: 7,
        alignItems: 'center',
    },
    grabberWrapBottom: {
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
    grabberRow: {
        position: 'relative',
        zIndex: 2,
    },
    // A taller strip than the bar itself, so the drag is easy to start.
    grabberTouch: {
        height: 20,
    },
});

export default memo(TopSection);
