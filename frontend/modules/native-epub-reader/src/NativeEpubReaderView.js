import React, { forwardRef, useMemo } from 'react';
import { Platform, Text, View } from 'react-native';
import { EventEmitter, requireNativeModule, requireNativeViewManager } from 'expo-modules-core';
import {
    joinKoreanInBlocks,
    joinKoreanInTerms,
    stripJoinersDeep,
} from './koreanLineBreak';
import { useTranslation } from '../../../hooks/useTranslation';
import { translate } from '../../../i18n/translations';
import { buildReaderNativeStrings } from '../../../i18n/nativeStrings';
import {
    getRuntimeInterfaceLanguage,
    subscribeRuntimeInterfaceLanguage,
} from '../../../services/interfaceLanguage';

const EMPTY_USER_HIGHLIGHTS = [];
const EMPTY_CHROME_INSETS = { top: 0, bottom: 0 };
// iOS has the reader view; its module doesn't define every function yet, so
// calls below feature-check each one.
const hasNativeReader = Platform.OS === 'android' || Platform.OS === 'ios';
const NativeView = hasNativeReader
    ? requireNativeViewManager('NativeEpubReader')
    : null;
const NativeModule = hasNativeReader
    ? requireNativeModule('NativeEpubReader')
    : null;

const translateRuntime = (key, params) => translate(getRuntimeInterfaceLanguage(), key, params);

const androidOnly = () => Promise.reject(new Error(translateRuntime('read.nativePdfAndroidOnly')));

export const extractPdfDocument = (options) => {
    // Its failure message is localized natively (ReaderText.pdfImportFailed).
    pushReaderInterfaceStrings();
    return NativeModule?.extractPdfDocument?.(options) ?? androidOnly();
};

// The display name of a content:// file (Android); null elsewhere.
export const contentDisplayName = async (uri) => (
    typeof NativeModule?.contentDisplayName === 'function' ? NativeModule.contentDisplayName(uri) : null
);

export const renderPdfCover = (options) => (
    NativeModule?.renderPdfCover?.(options) ?? androidOnly()
);

// Imperative focus-mode beam navigation. Stepping through the focusNavToken
// prop re-renders the whole reader screen per step; this calls straight into
// the native view (looked up by its tag). The flag lets callers fall back to
// the token prop when running against an older native binary.
export const supportsImperativeFocusNav = typeof NativeModule?.focusNav === 'function';

// Resolves with the step's result: { moved, index, text, levelWords, ... }
// for the new sentence, or { moved: false, atEnd | atStart } at a chapter
// edge. Joiners are stripped like event payloads.
export const sendFocusNavCommand = (viewTag, direction) => (
    NativeModule?.focusNav?.(viewTag, direction)?.then?.(
        (result) => (result && typeof result === 'object' ? stripJoinersDeep(result) : result)
    ) ?? androidOnly()
);

// Grow the long-press selection by one sentence ('previous' | 'next'). The
// native view re-sends onTextSelected with the longer text.
export const supportsExtendSelection = typeof NativeModule?.extendSelection === 'function';

export const sendExtendSelection = (viewTag, direction) => (
    NativeModule?.extendSelection?.(viewTag, direction) ?? androidOnly()
);

// The first-book tutorial: where one underlined word and one whole sentence
// sit on the page being read, in window dp ({ word, sentence }, each
// { x, y, width, height, text }, either missing when the page has none).
export const supportsTutorialTargets = typeof NativeModule?.tutorialTargets === 'function';

export const fetchTutorialTargets = (viewTag) => (
    NativeModule?.tutorialTargets?.(viewTag) ?? androidOnly()
);

// Imperative jump to a saved checkpoint. The restorePosition prop also carries
// the passive position echo pushed on every page event, so a jump sent that way
// can be dropped as a no-op; this command is unambiguous. The flag lets callers
// detect an older native binary that predates it.
export const supportsSeekToPosition = typeof NativeModule?.seekToPosition === 'function';

export const sendSeekToPosition = (viewTag, position) => (
    NativeModule?.seekToPosition?.(viewTag, position) ?? androidOnly()
);

// Listen mode's foreground service: a media player on the notification shade
// and lock screen that keeps the process alive while the voice reads. The
// buttons come back as { action } events: play, pause, toggle, next,
// previous, stop.
export const supportsListenSession = typeof NativeModule?.updateListenSession === 'function';

// Native-drawn text (the listen notification's buttons and channel, the
// book-finished page) in the in-app interface language. Native persists the
// map, so the listen service keeps it without JS. Only re-sent when the
// language changes; a JS reload resets the cache, so a fresh push follows.
let lastPushedReaderLanguage = null;

export const pushReaderInterfaceStrings = (language = getRuntimeInterfaceLanguage()) => {
    if (typeof NativeModule?.setInterfaceStrings !== 'function' || language === lastPushedReaderLanguage) {
        return;
    }
    try {
        NativeModule.setInterfaceStrings(language, buildReaderNativeStrings(language));
        lastPushedReaderLanguage = language;
    } catch (error) {
        console.warn('[NativeEpubReader] interface strings push failed:', error?.message ?? error);
    }
};

if (typeof NativeModule?.setInterfaceStrings === 'function' && typeof subscribeRuntimeInterfaceLanguage === 'function') {
    subscribeRuntimeInterfaceLanguage((language) => pushReaderInterfaceStrings(language));
}

export const updateListenSession = ({ title, subtitle, playing, cover } = {}) => {
    if (!supportsListenSession) return;
    try {
        pushReaderInterfaceStrings();
        NativeModule.updateListenSession({ title, subtitle, playing, cover });
    } catch (error) {
        console.warn('[NativeEpubReader] listen session update failed:', error?.message ?? error);
    }
};

export const stopListenSession = () => {
    if (typeof NativeModule?.stopListenSession !== 'function') return;
    try {
        NativeModule.stopListenSession();
    } catch (error) {
        console.warn('[NativeEpubReader] listen session stop failed:', error?.message ?? error);
    }
};

const listenEmitter = NativeModule ? new EventEmitter(NativeModule) : null;

export const addListenControlListener = (listener) => (
    listenEmitter?.addListener('onListenControl', listener) ?? { remove: () => {} }
);

// Listen mode: highlight the word being explained, or clear it with null. The
// native view draws it like a tapped word but sends no lookup event.
export const supportsSpokenWord = typeof NativeModule?.setSpokenWord === 'function';

export const sendSpokenWord = (viewTag, word) => (
    NativeModule?.setSpokenWord?.(viewTag, word || {}) ?? androidOnly()
);

// Listen mode: light the word the voice is reading ({ blockId, start, end },
// block-local offsets), or clear it with null.
export const supportsSpokenRange = typeof NativeModule?.setSpokenRange === 'function';

export const sendSpokenRange = (viewTag, range) => (
    NativeModule?.setSpokenRange?.(viewTag, range || {}) ?? androidOnly()
);

// The lookup panel's height over the page (dp), 0 once it closes. In scroll and
// paged modes the page slides up when the panel would cover the tapped word
// (focus mode has its own focusPanelHeight prop). A command, not a prop: every
// word tap would otherwise render the whole reader screen once more.
export const supportsLookupPanelHeight = typeof NativeModule?.setLookupPanelHeight === 'function';

export const sendLookupPanelHeight = (viewTag, height) => (
    NativeModule?.setLookupPanelHeight?.(viewTag, height) ?? androidOnly()
);

const EMPTY_SONG_LINE = {};

const NativeEpubReaderView = forwardRef(({
    bookManifest,
    chapterBlocks,
    chapterResources,
    chapterWindow,
    restorePosition,
    chapterTransitionDirection = 'none',
    fontSize = 18,
    lineHeight = 1.5,
    theme = 'light',
    themeTokens = {},
    renderMode = 'paged',
    readerEdgeStateEnabled = true,
    highlightTerms = [],
    // { [term]: 0..1 } — how strongly each saved word's box is drawn; a word
    // the reader keeps passing without looking it up fades. Missing = 1.
    highlightStrengths = null,
    // [{ id, spineIndex, blockId, sourceStartOffset, sourceEndOffset, color,
    // noteId, flash }] — the reader's own highlights, by the offsets a text
    // selection reported (noteId: a note mark in the margin; a new `flash`
    // number lights it up once);
    // color is '#AARRGGBB' or '#RRGGBB'. Drawn as boxes behind the text.
    userHighlights = null,
    // [{ text, weight }] — weight 0..1 positions the term on the reader's
    // green→amber→red underline gradient. Native owns the colors so the gradient
    // tracks the reader theme without a round trip through JS.
    // Optional per-term `pinyin` / `gloss` are drawn above / below the word when
    // showPinyin / showGloss are on; `annotationOnly` terms draw no underline.
    levelTerms = [],
    // [string] — graded words the reader probably knows, sampled for the level
    // model: never drawn, only reported in onExposure so reading past them is
    // logged as well as tapping them (services/levelSample.js).
    exposureTerms = [],
    showPinyin = false,
    showGloss = false,
    // The phone asks for reduced motion: word help (underlines, pinyin,
    // glosses) appears at once instead of sweeping in as a wave.
    reduceMotion = false,
    // [{ text, at }] — underlined words the reader tapped (at = tap time, epoch
    // ms). Their underline dissolves into dots and stays that way.
    tappedTerms = null,
    // Keep the screen on (listen mode).
    keepScreenOn = false,
    focusTapsInSpanOnly = false,
    clearSelectionToken = 0,
    focusSentenceCount = 1,
    focusSwipeEnabled = false,
    focusNavToken = 'none:0',
    focusPanelHeight = 0,
    // { top, bottom } — room the reader's controls take over the text. Scroll
    // mode starts and ends a chapter clear of them; in between the text
    // passes under them.
    chromeInsets = null,
    // Whether the reader's controls are away; paged mode's progress thumb
    // shows only then.
    fullscreen = false,
    // Focus mode's full screen: the phone's status and navigation bars are
    // hidden too (Android; iOS hides its status bar from Read.js).
    systemBarsHidden = false,
    // The volume buttons turn the page (down: on, up: back) instead of changing
    // the volume: a page, a screenful in scroll mode, a sentence in focus
    // mode. Android only; Apple doesn't let apps take the buttons over.
    volumeKeysTurnPages = false,
    // Listening in paged mode: the sentence read is lit on the page and the
    // page turns with the voice (the focusNav / onFocusSentenceChange contract
    // of focus mode).
    pagedFocus = false,
    // Focus mode's "Alone" (renderMode 'paged' with pagedFocus): every
    // sentence has a page to itself, turned with an up or down swipe.
    sentencePages = false,
    // How a page leaves in paged mode: 'slide' | 'curl' | 'flip' | 'cover', or
    // up over the top, which turns the pager on its side: 'fold' | 'swing' |
    // 'rise'. Those pages also move up for a lookup panel (focusPanelHeight).
    pageTurn = 'slide',
    // A song playing with timed lyrics: { blockIds, follow } lights the line
    // being sung (its blocks; the rest are dimmed) and keeps it a third of
    // the way down; a change of `follow` follows at once, even right after a
    // scroll by hand. Null: not a song playing. Android only for now.
    songLine = null,
    onPageChange,
    onChapterEnd,
    onChapterStart,
    onChapterCommit,
    onWordSelected,
    onTextSelected,
    // { active, box?, lens? } — the held selection began or stopped moving.
    // Window rects, when it stopped: of the selection, and of the glass over
    // the finger it was under.
    onSelectionDrag,
    onSelectionCleared,
    onFocusSentenceChange,
    onExposure,
    onSavedTermsShown,
    onHighlightNotePress,
    // { direction: 'forward' | 'back' } — the reader moving the text on or
    // back (a drag or fling, not a jump), once per change of way.
    onReadingDirection,
    showContextSentence = false,
    style,
}, ref) => {
    const { t, language } = useTranslation();
    // Strings for text the native view draws itself (ReaderText.kt), passed
    // like themeTokens so they arrive with the first render.
    const interfaceStrings = useMemo(
        () => ({ ...buildReaderNativeStrings(language), language }),
        [language]
    );

    // Korean books: join each word's syllables so lines break only at spaces
    // (see koreanLineBreak.js). Terms get the same treatment so they still
    // match the text, and every event payload is stripped on the way out.
    const isKorean = String(bookManifest?.language || '').toLowerCase().startsWith('ko');
    const nativeChapterBlocks = useMemo(
        () => (isKorean ? joinKoreanInBlocks(chapterBlocks || []) : (chapterBlocks || [])),
        [isKorean, chapterBlocks]
    );
    // Paged/scroll modes read the text from chapterWindow (a few chapters with
    // their blocks); chapterBlocks is the older single-chapter path.
    const nativeChapterWindow = useMemo(
        () => (isKorean
            ? (chapterWindow || []).map((entry) => (
                entry && Array.isArray(entry.blocks) ? { ...entry, blocks: joinKoreanInBlocks(entry.blocks) } : entry
            ))
            : (chapterWindow || [])),
        [isKorean, chapterWindow]
    );
    const nativeHighlightTerms = useMemo(
        () => (isKorean ? joinKoreanInTerms(highlightTerms || []) : (highlightTerms || [])),
        [isKorean, highlightTerms]
    );
    const nativeHighlightStrengths = useMemo(() => {
        const source = highlightStrengths && typeof highlightStrengths === 'object' ? highlightStrengths : {};
        if (!isKorean) return source;
        const out = {};
        Object.entries(source).forEach(([term, strength]) => {
            const [joined] = joinKoreanInTerms([term]);
            out[joined] = strength;
        });
        return out;
    }, [isKorean, highlightStrengths]);
    const nativeTappedTerms = useMemo(
        () => (isKorean ? joinKoreanInTerms(tappedTerms || []) : (tappedTerms || [])),
        [isKorean, tappedTerms]
    );
    const nativeLevelTerms = useMemo(
        () => (isKorean ? joinKoreanInTerms(levelTerms || []) : (levelTerms || [])),
        [isKorean, levelTerms]
    );
    const nativeExposureTerms = useMemo(
        () => (isKorean ? joinKoreanInTerms(exposureTerms || []) : (exposureTerms || [])),
        [isKorean, exposureTerms]
    );
    const payloadOf = (event) => {
        const payload = event?.nativeEvent || event || {};
        return isKorean ? stripJoinersDeep(payload) : payload;
    };

    if (!NativeView) {
        return (
            <View style={style}>
                <Text>{t('read.nativeReaderAndroidOnly')}</Text>
            </View>
        );
    }

    const handlePageChange = (event) => {
        onPageChange?.(payloadOf(event));
    };

    const handleChapterEnd = () => {
        onChapterEnd?.();
    };

    const handleChapterStart = () => {
        onChapterStart?.();
    };

    const handleChapterCommit = (event) => {
        onChapterCommit?.(payloadOf(event));
    };

    const handleWordSelected = (event) => {
        onWordSelected?.(payloadOf(event));
    };

    const handleTextSelected = (event) => {
        onTextSelected?.(payloadOf(event));
    };

    const handleSelectionDrag = (event) => {
        onSelectionDrag?.(payloadOf(event));
    };

    const handleSelectionCleared = (event) => {
        onSelectionCleared?.(payloadOf(event));
    };

    const handleFocusSentenceChange = (event) => {
        onFocusSentenceChange?.(payloadOf(event));
    };

    const handleExposure = (event) => {
        onExposure?.(payloadOf(event));
    };

    const handleSavedTermsShown = (event) => {
        onSavedTermsShown?.(payloadOf(event));
    };

    const handleHighlightNotePress = (event) => {
        onHighlightNotePress?.(payloadOf(event));
    };

    const handleReadingDirection = (event) => {
        onReadingDirection?.(payloadOf(event));
    };

    return (
        <NativeView
            ref={ref}
            style={style}
            bookManifest={bookManifest || {}}
            chapterBlocks={nativeChapterBlocks}
            chapterResources={chapterResources || []}
            chapterWindow={nativeChapterWindow}
            restorePosition={restorePosition || {}}
            chapterTransitionDirection={chapterTransitionDirection}
            fontSize={fontSize}
            lineHeight={lineHeight}
            theme={theme}
            themeTokens={themeTokens || {}}
            interfaceStrings={interfaceStrings}
            renderMode={renderMode}
            readerEdgeStateEnabled={readerEdgeStateEnabled}
            highlightTerms={nativeHighlightTerms}
            highlightStrengths={nativeHighlightStrengths}
            userHighlights={userHighlights || EMPTY_USER_HIGHLIGHTS}
            levelTerms={nativeLevelTerms}
            exposureTerms={nativeExposureTerms}
            showPinyin={!!showPinyin}
            showGloss={!!showGloss}
            reduceMotion={!!reduceMotion}
            showContextSentence={!!showContextSentence}
            tappedTerms={nativeTappedTerms}
            keepScreenOn={!!keepScreenOn}
            focusTapsInSpanOnly={!!focusTapsInSpanOnly}
            clearSelectionToken={clearSelectionToken}
            focusSentenceCount={focusSentenceCount}
            focusSwipeEnabled={focusSwipeEnabled}
            focusNavToken={focusNavToken}
            focusPanelHeight={focusPanelHeight}
            chromeInsets={chromeInsets || EMPTY_CHROME_INSETS}
            fullscreen={!!fullscreen}
            systemBarsHidden={!!systemBarsHidden}
            volumeKeysTurnPages={!!volumeKeysTurnPages}
            pagedFocus={!!pagedFocus}
            sentencePages={!!sentencePages}
            pageTurn={pageTurn || 'slide'}
            songLine={songLine || EMPTY_SONG_LINE}
            onPageChange={handlePageChange}
            onChapterEnd={handleChapterEnd}
            onChapterStart={handleChapterStart}
            onChapterCommit={handleChapterCommit}
            onWordSelected={handleWordSelected}
            onTextSelected={handleTextSelected}
            onSelectionDrag={handleSelectionDrag}
            onSelectionCleared={handleSelectionCleared}
            onFocusSentenceChange={handleFocusSentenceChange}
            onExposure={handleExposure}
            onSavedTermsShown={handleSavedTermsShown}
            onHighlightNotePress={handleHighlightNotePress}
            onReadingDirection={handleReadingDirection}
        />
    );
});

NativeEpubReaderView.displayName = 'NativeEpubReaderView';

export default NativeEpubReaderView;
