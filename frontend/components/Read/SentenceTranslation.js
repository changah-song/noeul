import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { translationTextSize } from './readerTextSizing';
import { useTranslation } from '../../hooks/useTranslation';
import { chapterTranslations } from '../../services/chapterTranslations';
import { findWordInTranslation, markedRuns } from '../../services/wordInTranslation';
import { fontFamilies, useTheme } from '../../theme';
import Placeholder from '../ui/Placeholder';
import HiddenWords from './HiddenWords';

// Never taller than this many lines, however long the sentence: a longer
// translation scrolls, opening at the part that goes with the tapped word.
const MAX_LINES = 3;
const PADDING_TOP = 12;
const GAP_ABOVE = 12;
const NO_RANGES = [];
// How long a covered word keeps its translation back while it is being found.
const FIND_WAIT_MS = 2000;
// The iOS reader draws the book at the reader's font size exactly, ignoring
// the phone's text-size setting, so the translation must too or it outgrows
// the page. (On Android both follow the setting.)
const FOLLOW_PHONE_TEXT_SIZE = Platform.OS !== 'ios';

/** The most room the translation takes in the panel. */
export const sentenceTranslationMaxHeight = ({ readerFontSize, sourceLanguage, targetLanguage }) => (
    translationTextSize(readerFontSize, {
        bookLanguage: sourceLanguage,
        translationLanguage: targetLanguage,
    }).lineHeight * MAX_LINES + PADDING_TOP + GAP_ABOVE + 1
);

// How far through its sentence the tapped word sits, 0..1 (0 when unknown).
export const wordPositionInSentence = (sentence, word) => {
    const text = typeof sentence === 'string' ? sentence : '';
    const target = typeof word === 'string' ? word.trim() : '';
    if (!text || !target) return 0;
    const index = text.indexOf(target);
    const span = text.length - target.length;
    if (index <= 0 || span <= 0) return 0;
    return Math.min(1, index / span);
};

/**
 * SentenceTranslation — the translation of the tapped word's sentence, under
 * the definition in the word panel, with the words that say the tapped word in
 * the same red as its box on the page.
 *
 * The open chapter's sentences are fetched ahead (services/chapterTranslations.js),
 * so the translation normally shows at once; one the chapter didn't cover is
 * fetched on the spot. The red follows about a second later: the match is asked
 * for per tap (services/wordInTranslation.js), and without one the translation
 * simply stays plain. `wordOffset` is where the word sits in the sentence, for
 * a word that is in it twice.
 *
 * `covered`, for a saved word the reader is trying to recall, hides those words
 * under drifting dots (HiddenWords), leaving the rest as clues; a tap on them is
 * `onReveal`, and the dots scatter once they are shown. The
 * translation waits for the match then, or it would give the answer away.
 */
const SentenceTranslation = ({
    sentence,
    word = '',
    wordOffset,
    sourceLanguage,
    targetLanguage,
    readerFontSize,
    covered = false,
    onReveal,
}) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const textSize = translationTextSize(readerFontSize, {
        bookLanguage: sourceLanguage,
        translationLanguage: targetLanguage,
    });
    const styles = useMemo(() => createStyles(colors, textSize), [colors, textSize.fontSize]); // eslint-disable-line react-hooks/exhaustive-deps
    const shownSentence = typeof sentence === 'string' ? sentence.trim() : '';

    // ── The translation ──────────────────────────────────────────────────────
    const sentenceKey = `${sourceLanguage}|${targetLanguage}|${shownSentence}`;
    const ready = useMemo(
        () => (shownSentence ? chapterTranslations.peek(shownSentence, sourceLanguage, targetLanguage) : null),
        [shownSentence, sourceLanguage, targetLanguage]
    );
    const [fetched, setFetched] = useState({ key: '', text: '', failed: false });
    const [retryToken, setRetryToken] = useState(0);
    useEffect(() => {
        if (!shownSentence || ready) return undefined;
        let cancelled = false;
        const settle = (text) => {
            if (!cancelled) setFetched({ key: sentenceKey, text: text || '', failed: !text });
        };
        setFetched({ key: '', text: '', failed: false });
        chapterTranslations.translate(shownSentence, sourceLanguage, targetLanguage).then(settle, () => settle(''));
        return () => {
            cancelled = true;
        };
    }, [ready, retryToken, sentenceKey, shownSentence, sourceLanguage, targetLanguage]);
    const current = fetched.key === sentenceKey ? fetched : null;
    const translated = ready || current?.text || '';
    const failed = !translated && Boolean(current?.failed);
    const retry = useCallback(() => setRetryToken((value) => value + 1), []);

    // ── The tapped word in it ────────────────────────────────────────────────
    const matchKey = `${sentenceKey}|${word}|${wordOffset ?? ''}|${translated}`;
    const [match, setMatch] = useState({ key: '', ranges: NO_RANGES });
    useEffect(() => {
        if (!translated || !word) return undefined;
        let cancelled = false;
        findWordInTranslation({
            sentence: shownSentence,
            word,
            near: wordOffset,
            translation: translated,
            source: sourceLanguage,
            target: targetLanguage,
        }).then((ranges) => {
            if (!cancelled) setMatch({ key: matchKey, ranges });
        });
        return () => {
            cancelled = true;
        };
    }, [matchKey]); // eslint-disable-line react-hooks/exhaustive-deps
    // Another word's match never shows on this one, not even for a frame.
    const answered = match.key === matchKey;
    const ranges = answered ? match.ranges : NO_RANGES;
    const [waitedFor, setWaitedFor] = useState('');
    const finding = covered && Boolean(translated) && !answered && waitedFor !== matchKey;
    useEffect(() => {
        if (!finding) return undefined;
        const timer = setTimeout(() => setWaitedFor(matchKey), FIND_WAIT_MS);
        return () => clearTimeout(timer);
    }, [finding, matchKey]);
    const runs = useMemo(() => markedRuns(translated, ranges), [ranges, translated]);
    // The dots stay for as long as this match is shown, to scatter when it is revealed.
    const [hiddenFor, setHiddenFor] = useState('');
    if (covered && matchKey !== hiddenFor) setHiddenFor(matchKey);
    const [layout, setLayout] = useState({ text: '', lines: null });
    const noteLines = useCallback((event) => {
        setLayout({ text: translated, lines: event.nativeEvent.lines });
    }, [translated]);

    // ── A long translation opens at the tapped word ──────────────────────────
    const scrollRef = useRef(null);
    const contentHeightRef = useRef(0);
    const maxTextHeight = textSize.lineHeight * MAX_LINES;
    // Its place in the original is only an estimate; the match says where.
    const focusFraction = ranges.length > 0
        ? ranges[0][0] / Math.max(1, translated.length)
        : wordPositionInSentence(shownSentence, word);
    const matched = ranges.length > 0;
    const scrollToFocus = useCallback((animated) => {
        const { lineHeight } = textSize;
        const overflow = contentHeightRef.current - maxTextHeight;
        // Whole lines only, so no line is cut in half at the edge. A match is
        // put on the middle line.
        const wanted = matched
            ? Math.floor((contentHeightRef.current * focusFraction) / lineHeight) - 1
            : Math.round((overflow * focusFraction) / lineHeight);
        const y = overflow > 0 ? Math.min(overflow, Math.max(0, wanted * lineHeight)) : 0;
        scrollRef.current?.scrollTo?.({ y, animated });
    }, [focusFraction, matched, maxTextHeight, textSize.lineHeight]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        scrollToFocus(true);
    }, [scrollToFocus]);

    // Another sentence's translation fades in over the old one.
    const textFade = useRef(new Animated.Value(1)).current;
    useEffect(() => {
        textFade.setValue(0.25);
        Animated.timing(textFade, {
            toValue: 1,
            duration: 200,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
        }).start();
    }, [finding, textFade, translated]);

    if (!shownSentence) return null;

    return (
        <View style={styles.wrap} accessibilityLiveRegion="polite">
            <ScrollView
                ref={scrollRef}
                style={[styles.scroll, { maxHeight: maxTextHeight }]}
                onContentSizeChange={(_width, height) => {
                    contentHeightRef.current = height;
                    scrollToFocus(false);
                }}
                nestedScrollEnabled
            >
                <Animated.View style={{ opacity: textFade }}>
                    {translated && !finding ? (
                        <Text
                            style={styles.text}
                            allowFontScaling={FOLLOW_PHONE_TEXT_SIZE}
                            onTextLayout={noteLines}
                            selectable={!covered}
                            accessibilityLabel={covered
                                ? runs.map((run) => (run.marked ? '…' : run.text)).join('')
                                : undefined}
                        >
                            {runs.map((run, index) => (
                                <Text
                                    key={index}
                                    style={run.marked ? (covered ? styles.covered : styles.marked) : null}
                                    onPress={run.marked && covered ? onReveal : undefined}
                                >
                                    {run.text}
                                </Text>
                            ))}
                        </Text>
                    ) : failed ? (
                        <TouchableOpacity onPress={retry} accessibilityRole="button">
                            <Text style={styles.mutedText} allowFontScaling={FOLLOW_PHONE_TEXT_SIZE}>
                                {t('read.pinnedTranslationError')}
                                {'  '}
                                <Text style={styles.retryText} allowFontScaling={FOLLOW_PHONE_TEXT_SIZE}>{t('common.tryAgain')}</Text>
                            </Text>
                        </TouchableOpacity>
                    ) : (
                        // One line's worth, where the translation will be.
                        <View style={styles.loadingLine} accessible accessibilityLabel={t('read.pinnedTranslationLoading')}>
                            <Placeholder colors={colors} width="72%" />
                        </View>
                    )}
                    {translated && !finding && matched && hiddenFor === matchKey && layout.text === translated ? (
                        <HiddenWords
                            key={matchKey}
                            text={translated}
                            ranges={ranges}
                            lines={layout.lines}
                            hidden={covered}
                            textStyle={styles.text}
                            allowFontScaling={FOLLOW_PHONE_TEXT_SIZE}
                            color={colors.textSecondary}
                        />
                    ) : null}
                </Animated.View>
            </ScrollView>
        </View>
    );
};

const createStyles = (colors, textSize) => StyleSheet.create({
    // Keeps its height while the definition above it gives way and scrolls.
    wrap: {
        flexShrink: 0,
        marginTop: GAP_ABOVE,
        marginHorizontal: 24,
        paddingTop: PADDING_TOP,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.readerBorder,
    },
    scroll: {
        flexGrow: 0,
    },
    // The plain sans (Hangul falls back to the phone's own sans), so the
    // translation reads as a quiet aid rather than part of the book.
    text: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: textSize.fontSize,
        lineHeight: textSize.lineHeight,
        color: colors.text,
    },
    // Colour only: a heavier weight would move the line when the match comes.
    marked: {
        color: colors.readerTappedWordMark,
    },
    // Still laid out, so nothing moves when they show.
    covered: {
        color: 'transparent',
    },
    loadingLine: {
        height: textSize.lineHeight,
        justifyContent: 'center',
    },
    mutedText: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: textSize.fontSize - 1,
        lineHeight: textSize.lineHeight,
        color: colors.textMuted,
    },
    retryText: {
        fontFamily: fontFamilies.sansRegular,
        color: colors.text,
        textDecorationLine: 'underline',
    },
});

export default memo(SentenceTranslation);
