import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from '../../hooks/useTranslation';
import { streamExplainInContext } from '../../services/api/explainInContext';
import { getUserFacingErrorMessage } from '../../i18n/userFacing';
import { fontFamilies, useTheme } from '../../theme';
import useReduceMotion from '../../hooks/useReduceMotion';
import { MOTION } from '../ui/motion';
import Placeholder from '../ui/Placeholder';
import GrammarView from './GrammarView';
import PhraseRows from './PhraseRows';
import RetryNotice from './RetryNotice';
import { SegmentedTabs, createReaderSettingsControlStyles } from './ReaderSettingsControls';

// The answer's room while it is on its way and streaming in; once it is all
// there the sheet eases once to what it needs, up to the most it may take.
const BODY_HEIGHT = 232;
const BODY_MIN_HEIGHT = 160;
const BODY_MAX_HEIGHT = 400;
// Under a definition: room for the placeholder lines.
const INLINE_MIN_HEIGHT = 96;

const NO_PHRASES = [];

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

// A long selection's explanation walks through it one chunk a line:
// "chunk — what it does". Those lines are drawn as rows (the chunk in ink,
// its note muted under it) so the walkthrough can be scanned; other lines stay
// plain paragraphs. A line still streaming in without its dash is a paragraph
// until the dash arrives.
const CHUNK_LINE = /^(.*?\S)\s+[—–]\s+(.+)$/;
export const explanationParts = (text) => clean(text)
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
        const match = line.match(CHUNK_LINE);
        return match ? { chunk: match[1], note: match[2] } : { paragraph: line };
    });

/**
 * ExplainView — the AI explanation of a word or a passage in its sentence. In a
 * sheet of its own (selected text) it has two tabs, what it means here
 * (streamed in) and its grammar, and scrolls inside a height it eases to.
 * `inline`, under a word's definition, it is the meaning alone (one word has no
 * grammar to walk through), as tall as what it says: the panel around it scrolls.
 * `onExpression` gets what the explanation is about once it is known: the
 * selection completed to whole words, or the whole idiom. Idioms and other set
 * phrases it finds in the sentence can each be saved (`onSaved` follows).
 */
const ExplainView = ({
    text,
    sentence,
    language,
    interfaceLanguage,
    // For the Grammar tab's record of patterns met, and saved phrases.
    ownerId,
    bookUri,
    bookTitle,
    inline = false,
    onExpression,
    onSaved,
}) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const phrase = clean(text);
    // `expression`: what the explanation is about — the selection completed to
    // whole words (or a whole idiom), as the backend reports it.
    const [state, setState] = useState({ loading: true, gloss: '', text: '', expression: '', phrases: NO_PHRASES, error: null });
    const generationRef = useRef(0);
    // Meaning (the explanation) or Grammar (the pattern); the Grammar view
    // stays mounted once opened so switching back doesn't ask again.
    const [tab, setTab] = useState('meaning');
    const [grammarOpened, setGrammarOpened] = useState(false);
    const controlStyles = useMemo(() => createReaderSettingsControlStyles(colors), [colors]);
    const [retryToken, setRetryToken] = useState(0);
    const retry = useCallback(() => setRetryToken((value) => value + 1), []);
    useEffect(() => {
        setTab('meaning');
        setGrammarOpened(false);
    }, [phrase, sentence]);

    useEffect(() => {
        if (!phrase) return undefined;
        generationRef.current += 1;
        const generation = generationRef.current;
        const stale = () => generationRef.current !== generation;
        setState({ loading: true, gloss: '', text: '', expression: '', phrases: NO_PHRASES, error: null });
        streamExplainInContext({
            word: phrase,
            sentence: clean(sentence) || phrase,
            language,
            interfaceLanguage,
            mode: 'selection',
            onGloss: (gloss) => {
                if (!stale()) setState((prev) => ({ ...prev, gloss: clean(gloss) }));
            },
            onText: (streamed) => {
                if (!stale()) setState((prev) => ({ ...prev, text: streamed }));
            },
        })
            .then((response) => {
                if (stale()) return;
                const explanation = clean(response?.explanation);
                setState(explanation
                    ? {
                        loading: false,
                        gloss: clean(response?.gloss),
                        text: explanation,
                        expression: clean(response?.lemma),
                        phrases: Array.isArray(response?.phrases) ? response.phrases : NO_PHRASES,
                        error: null,
                    }
                    : { loading: false, gloss: '', text: '', expression: '', phrases: NO_PHRASES, error: t('lookup.explainFailed') });
            })
            .catch((error) => {
                if (stale()) return;
                setState({
                    loading: false,
                    gloss: '',
                    text: '',
                    expression: '',
                    phrases: NO_PHRASES,
                    error: getUserFacingErrorMessage(error, t, 'lookup.explainFailed', interfaceLanguage),
                });
            });
        return () => {
            generationRef.current += 1;
        };
    }, [interfaceLanguage, language, phrase, retryToken, sentence, t]);

    useEffect(() => {
        onExpression?.(state.expression);
    }, [onExpression, state.expression]);

    const where = useMemo(
        () => ({ ownerId, language, sentence: clean(sentence) || phrase, bookUri, bookTitle }),
        [bookTitle, bookUri, language, ownerId, phrase, sentence]
    );
    const parts = explanationParts(state.text);
    const waiting = state.loading && !state.text;

    const reduceMotion = useReduceMotion();
    const bodyHeight = useRef(new Animated.Value(inline ? 0 : BODY_HEIGHT)).current;
    const [contentHeight, setContentHeight] = useState(0);
    const streaming = tab === 'meaning' && state.loading;
    useEffect(() => {
        if (contentHeight <= 0 || (streaming && !inline)) return;
        const needed = Math.ceil(contentHeight);
        Animated.timing(bodyHeight, {
            toValue: inline
                ? Math.max(streaming ? INLINE_MIN_HEIGHT : 0, needed)
                : Math.min(BODY_MAX_HEIGHT, Math.max(BODY_MIN_HEIGHT, needed)),
            duration: reduceMotion ? 0 : MOTION.standard,
            easing: MOTION.easing,
            useNativeDriver: false,
        }).start();
    }, [bodyHeight, contentHeight, inline, reduceMotion, streaming]);

    const answer = (
        <>
                {tab === 'meaning' ? (
                    <>
                        {state.gloss ? <Text style={styles.gloss} selectable>{state.gloss}</Text> : null}
                        {parts.map((part, index) => (part.chunk ? (
                            <View key={index} style={styles.chunkRow}>
                                <Text style={styles.chunk} selectable>{part.chunk}</Text>
                                <Text style={styles.chunkNote} selectable>{part.note}</Text>
                            </View>
                        ) : (
                            <Text key={index} style={styles.explanation} selectable>{part.paragraph}</Text>
                        )))}
                        <PhraseRows phrases={state.phrases} where={where} onChanged={onSaved} />
                        {/* Placeholder lines where the answer will be, so the
                            sheet doesn't jump as it streams in. */}
                        {waiting ? (
                            <View
                                style={styles.placeholder}
                                accessible
                                accessibilityLabel={t('lookup.explainLoading')}
                            >
                                {state.gloss ? null : <Placeholder colors={colors} width="45%" height={16} radius={8} />}
                                <Placeholder colors={colors} width="92%" />
                                <Placeholder colors={colors} width="84%" />
                                <Placeholder colors={colors} width="68%" />
                            </View>
                        ) : null}
                        {state.error ? <RetryNotice colors={colors} text={state.error} onRetry={retry} /> : null}
                    </>
                ) : null}
                {grammarOpened ? (
                    <View style={tab === 'grammar' ? null : styles.hidden}>
                        <GrammarView
                            text={phrase}
                            sentence={clean(sentence) || phrase}
                            language={language}
                            interfaceLanguage={interfaceLanguage}
                            ownerId={ownerId}
                            bookUri={bookUri}
                            bookTitle={bookTitle}
                        />
                    </View>
                ) : null}
        </>
    );

    const tabs = [
        { value: 'meaning', label: t('grammar.tabMeaning') },
        { value: 'grammar', label: t('grammar.tabGrammar') },
    ];
    const openTab = (key) => {
        setTab(key);
        if (key === 'grammar') setGrammarOpened(true);
    };

    return (
        <>
            {inline ? null : (
                <SegmentedTabs
                    styles={controlStyles}
                    style={styles.tabs}
                    value={tab}
                    onChange={openTab}
                    options={tabs}
                />
            )}
            <Animated.View style={[styles.body, inline && styles.bodyInline, { height: bodyHeight }]}>
                {inline ? (
                    <View
                        style={[styles.bodyContent, styles.inlineContent]}
                        onLayout={(event) => setContentHeight(event.nativeEvent.layout.height)}
                    >
                        {answer}
                    </View>
                ) : (
                    <ScrollView
                        contentContainerStyle={styles.bodyContent}
                        onContentSizeChange={(_width, height) => setContentHeight(height)}
                        nestedScrollEnabled
                    >
                        {answer}
                    </ScrollView>
                )}
            </Animated.View>
        </>
    );
};

const createStyles = (colors) => StyleSheet.create({
    tabs: {
        marginTop: 10,
    },
    hidden: {
        display: 'none',
    },
    body: {
        marginTop: 10,
        flexShrink: 1,
        minHeight: 0,
    },
    bodyContent: {
        gap: 8,
        paddingBottom: 4,
    },
    gloss: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 17,
        lineHeight: 24,
        color: colors.text,
    },
    explanation: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
        color: colors.textSecondary,
    },
    chunkRow: {
        gap: 2,
    },
    chunk: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 15,
        lineHeight: 21,
        color: colors.text,
    },
    chunkNote: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textSecondary,
    },
    placeholder: {
        gap: 10,
        paddingTop: 4,
    },
    bodyInline: {
        flexShrink: 0,
        overflow: 'hidden',
    },
    // Its own height, whatever the box around it has eased to so far.
    inlineContent: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
    },
});

export default memo(ExplainView);
