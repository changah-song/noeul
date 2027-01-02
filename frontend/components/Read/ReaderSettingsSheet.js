import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import skipWhileHidden from './skipWhileHidden';
import {
    Animated,
    Pressable,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
    useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTranslation } from '../../hooks/useTranslation';
import useColorFade from '../../hooks/useColorFade';
import usePopover from '../../hooks/usePopover';
import useReduceMotion from '../../hooks/useReduceMotion';
import { useGuessFirstEnabled } from '../../hooks/useGuessFirstEnabled';
import { setGuessFirstEnabled } from '../../services/guessFirst';
import { THEME_MODES, fontFamilies, layout } from '../../theme';
import { useAppContext } from '../../contexts/AppContext';
import { beginCrossfade, finishCrossfade } from '../../services/crossfade';
import Fold from '../ui/Fold';
import Floating from '../ui/Floating';
import ColorSlider from '../ui/ColorSlider';
import { MOTION } from '../ui/motion';
import { ANNOTATION_SCOPES } from '../../services/readerAnnotations';
import {
    DEFAULT_BOOK_READER_SETTINGS,
    READER_FONT_SIZE_MAX,
    READER_FONT_SIZE_MIN,
    READER_FOCUS_STYLES,
    READER_LEVEL_MARK_STYLES,
    READER_LINE_SPACING_STEPS,
    READER_PAGE_TURNS,
    READER_READING_MODES,
    READER_SCROLL_TURNS,
    buildLegendGradient,
    clampNumber,
    nearestLineSpacingIndex,
    stepFontSize,
    stepLineSpacing,
} from '../../services/readerSettings';
import {
    downloadReaderFont,
    readerFontId,
    readerFontName,
    readerFontOptions,
    useReaderFontDownload,
} from '../../services/readerFonts';
import {
    ResetLink,
    SegmentedControl,
    SegmentedTabs,
    SettingRow,
    Stepper,
    ToggleSwitch,
    createReaderSettingsControlStyles,
} from './ReaderSettingsControls';

// The most of the window the popup may take; a longer tab scrolls inside it.
export const POPUP_MAX_HEIGHT_RATIO = 0.7;
const POPUP_WIDTH = 316;
// On a narrow phone, the most of the window's width it may take.
const POPUP_MAX_WIDTH_RATIO = 0.92;
const POPUP_PADDING = 16;
const POPUP_RADIUS = 28;

export const SETTINGS_TABS = ['text', 'words'];

const PAGE_TURN_LABEL_KEYS = {
    slide: 'read.pageTurnSlide',
    curl: 'read.pageTurnCurl',
    flip: 'read.pageTurnFlip',
    cover: 'read.pageTurnCover',
};
const SCROLL_TURN_LABEL_KEYS = {
    free: 'read.scrollTurnFree',
    fold: 'read.scrollTurnFold',
    swing: 'read.scrollTurnSwing',
    rise: 'read.pageTurnSlide',
};
const FOCUS_STYLE_LABEL_KEYS = {
    glide: 'read.focusStyleGlide',
    alone: 'read.focusStyleAlone',
};

const TAB_LABEL_KEYS = {
    text: 'read.settingsTabText',
    words: 'read.settingsTabWords',
};

// Line spacing steps through READER_LINE_SPACING_STEPS with − / +, shown as
// the multiple ("1.65×"). A stored value between steps shows as the nearest.
const LINE_SPACING_MIN = READER_LINE_SPACING_STEPS[0].value;
const LINE_SPACING_MAX = READER_LINE_SPACING_STEPS[READER_LINE_SPACING_STEPS.length - 1].value;
const nearestLineSpacing = (value) => READER_LINE_SPACING_STEPS[nearestLineSpacingIndex(value)].value;

// How long an action row waits for iOS to report the sheet dismissed before
// running anyway (a dismissal without animation takes a frame or two).

const scopeOrDefault = (value, fallback) => (ANNOTATION_SCOPES.includes(value) ? value : fallback);

/**
 * ReaderSettingsSheet — the reader's settings, as a popup that drops from
 * the ☰ button at the top right (the same kind of popup as the contents under
 * the title). The page stays in view behind it; a tap outside it or the back
 * button closes it. It is as tall as its tab, up to a share of the screen.
 *
 * Layout, top to bottom:
 *   `actions` (surface-specific rows such as Checkpoints or Edit lyrics)
 *   segmented tabs: Text | Words
 *   scrolling tab body, each ending in a small reset-to-default icon
 *
 *   Text  — font size, font (each book language has its own), line spacing, appearance (light / sepia / dark),
 *           page turns (horizontal / vertical icons, and under them how
 *           that direction's pages turn), volume buttons turn pages (books
 *           on Android only), focus mode (glide / alone)
 *   Words — difficulty underlines (+ threshold legend), pinyin (+ scope,
 *           Chinese only), translation under words (+ scope), each line's
 *           translation (songs only)
 *
 * The sentence translation bar is always on.
 *
 * It is drawn over the reader itself rather than in a Modal of its own, so a
 * dialog opened from it never fights a closing one. The back button is the
 * reader's to handle. An action row closes the sheet and runs its onPress once
 * the sheet is gone.
 *
 * `settings` is the raw stored object; values are clamped here with the
 * shared helpers in services/readerSettings so the sheet never shows an
 * out-of-range value. Changes leave through onSettingChange(key, value) with
 * the same keys the reader already persists. `features` hides rows a surface
 * doesn't support (the song reader has no fade / translation rows).
 */
const ReaderSettingsSheet = ({
    visible,
    onClose,
    colors,
    insets,
    title,
    language,
    settings,
    onSettingChange,
    onResetTextSettings,
    onResetWordSettings,
    actions = [],
    features = {},
    initialTab = 'text',
}) => {
    const { t } = useTranslation();
    // Saved words open covered in every reader: an app-wide switch, not a
    // per-book setting (services/guessFirst.js).
    const guessFirstOn = useGuessFirstEnabled();
    // The theme belongs to the whole app, so it is read from the app here
    // rather than from this surface's own settings.
    const { themeMode: appThemeMode, interfaceLanguage } = useAppContext();
    const themeMode = THEME_MODES.includes(appThemeMode) ? appThemeMode : 'light';
    const fontDownload = useReaderFontDownload(language);
    const reduceMotion = useReduceMotion();
    // Paper and ink cross-fade: a picture of the screen as it was fades off
    // the new colours once they are drawn. The menu stays open through it.
    const setThemeMode = (mode) => {
        if (mode === themeMode) return;
        if (!reduceMotion) beginCrossfade();
        onSettingChange('themeMode', mode);
    };
    useEffect(() => {
        finishCrossfade(MOTION.standard);
    }, [colors]);
    const scrimColor = useColorFade(colors.readerTocScrim);
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const popupMaxHeight = Math.round(windowHeight * POPUP_MAX_HEIGHT_RATIO);
    // In points, from the window: a percentage of the modal can come out as
    // zero on Android when the modal opens again, and the popup is not there.
    const popupWidth = Math.min(POPUP_WIDTH, Math.round(windowWidth * POPUP_MAX_WIDTH_RATIO));
    const styles = useMemo(
        () => createStyles(colors, popupMaxHeight, popupWidth),
        [colors, popupMaxHeight, popupWidth]
    );
    const controlStyles = useMemo(() => createReaderSettingsControlStyles(colors), [colors]);
    const [activeTab, setActiveTab] = useState(SETTINGS_TABS.includes(initialTab) ? initialTab : 'text');
    // Opened for a particular tab (Profile's "Underlines feel off?"): show it.
    useEffect(() => {
        if (visible && SETTINGS_TABS.includes(initialTab)) setActiveTab(initialTab);
    }, [initialTab, visible]);

    // The tab body fades in, and the popup eases to the new tab's height
    // instead of jumping to it. Resting, it is as tall as its rows.
    const tabFade = useRef(new Animated.Value(1)).current;
    const bodyHeight = useRef(new Animated.Value(0)).current;
    const bodyRef = useRef(null);
    const topHeightRef = useRef(0);
    const shownHeightRef = useRef(0);
    const [resizing, setResizing] = useState(false);
    const selectTab = useCallback((tab) => {
        if (tab === activeTab) return;
        setActiveTab(tab);
        bodyRef.current?.scrollTo?.({ y: 0, animated: false });
        tabFade.setValue(0);
        Animated.timing(tabFade, {
            toValue: 1,
            duration: MOTION.standard,
            easing: MOTION.easing,
            useNativeDriver: true,
        }).start();
        if (!reduceMotion && shownHeightRef.current > 0) {
            bodyHeight.setValue(shownHeightRef.current);
            setResizing(true);
        }
    }, [activeTab, bodyHeight, reduceMotion, tabFade]);
    const handleBodyContentSize = useCallback((_width, contentHeight) => {
        if (!resizing) return;
        const most = popupMaxHeight - topHeightRef.current;
        Animated.timing(bodyHeight, {
            toValue: Math.min(contentHeight, most),
            duration: MOTION.standard,
            easing: MOTION.easing,
            useNativeDriver: false,
        }).start(({ finished }) => {
            if (finished) setResizing(false);
        });
    }, [bodyHeight, popupMaxHeight, resizing]);
    // The two tabs came out equally tall: nothing to ease to.
    useEffect(() => {
        if (!resizing) return undefined;
        const timer = setTimeout(() => setResizing(false), MOTION.slow);
        return () => clearTimeout(timer);
    }, [resizing]);

    // Stays mounted through its way out, then unmounts.
    const { mounted, progress: slideAnim, panelStyle } = usePopover(visible, 'top right');

    // The action row tapped, waiting for the sheet to be fully gone.
    const pendingActionRef = useRef(null);
    const runPendingAction = useCallback(() => {
        const action = pendingActionRef.current;
        pendingActionRef.current = null;
        action?.();
    }, []);
    const pressAction = useCallback((action) => {
        if (typeof action?.onPress !== 'function') return;
        pendingActionRef.current = action.onPress;
        onClose?.();
    }, [onClose]);

    useEffect(() => {
        if (!mounted) runPendingAction();
    }, [mounted, runPendingAction]);

    // Opened again before the last close finished: drop that action.
    useEffect(() => {
        if (visible) pendingActionRef.current = null;
    }, [visible]);

    const underlineLegendColors = useMemo(
        () => buildLegendGradient(
            colors.readerLevelUnderlineEasy,
            colors.readerLevelUnderlineMid,
            colors.readerLevelUnderlineHard,
        ),
        [colors.readerLevelUnderlineEasy, colors.readerLevelUnderlineMid, colors.readerLevelUnderlineHard]
    );

    if (!mounted) return null;

    const source = settings && typeof settings === 'object' ? settings : {};
    const fontSize = Math.round(clampNumber(
        source.fontSize, READER_FONT_SIZE_MIN, READER_FONT_SIZE_MAX, DEFAULT_BOOK_READER_SETTINGS.fontSize
    ));
    const lineSpacing = nearestLineSpacing(source.lineSpacing);
    const readingMode = READER_READING_MODES.includes(source.readingMode)
        ? source.readingMode
        : DEFAULT_BOOK_READER_SETTINGS.readingMode;
    const pageTurn = READER_PAGE_TURNS.includes(source.pageTurn)
        ? source.pageTurn
        : DEFAULT_BOOK_READER_SETTINGS.pageTurn;
    const scrollTurn = READER_SCROLL_TURNS.includes(source.scrollTurn)
        ? source.scrollTurn
        : DEFAULT_BOOK_READER_SETTINGS.scrollTurn;
    const focusStyle = READER_FOCUS_STYLES.includes(source.focusStyle)
        ? source.focusStyle
        : DEFAULT_BOOK_READER_SETTINGS.focusStyle;
    const showMotions = features.motions !== false;
    const showReadingMode = features.readingMode !== false;
    const levelMarkStyle = READER_LEVEL_MARK_STYLES.includes(source.levelMarkStyle)
        ? source.levelMarkStyle
        : DEFAULT_BOOK_READER_SETTINGS.levelMarkStyle;
    const levelMarksEnabled = levelMarkStyle !== 'off';
    const levelMarkThreshold = Number.isFinite(Number(source.levelMarkThreshold))
        ? Math.min(1, Math.max(0, Number(source.levelMarkThreshold)))
        : 0;
    const pinyinOn = Boolean(source.pinyinAnnotations);
    const glossOn = Boolean(source.glossAnnotations);
    const hideSavedOn = source.hideSavedAnnotations !== false;
    const lineTranslationsOn = Boolean(source.lineTranslations);
    // Settings saved before the scopes were split carried one `annotationScope`.
    const legacyScope = scopeOrDefault(source.annotationScope, null);
    const pinyinScope = scopeOrDefault(source.pinyinScope, legacyScope || 'underlined');
    const glossScope = scopeOrDefault(source.glossScope, legacyScope || 'underlined');

    const showGloss = features.glossAnnotations !== false;
    const showScopes = features.annotationScope !== false;
    const showPinyin = language === 'zh' && features.pinyinAnnotations !== false;
    const hasHideSaved = features.hideSavedAnnotations !== false && (showPinyin || showGloss);
    const hideSavedShown = (showPinyin && pinyinOn) || (showGloss && glossOn);

    const scopeOptions = ANNOTATION_SCOPES.map((value) => ({
        value,
        label: value === 'all' ? t('read.annotationScopeAll') : t('read.annotationScopeUnderlined'),
    }));

    const fontOptions = readerFontOptions(language);
    const fontId = readerFontId(source.readerFonts, language);
    const fontName = (font) => readerFontName(font, { t, interfaceLanguage, language });
    const pickFont = (id) => {
        downloadReaderFont(language, id);
        if (id !== fontId) onSettingChange('readerFonts', { ...source.readerFonts, [language]: id });
    };
    // Under the fonts, about the one that isn't on the phone yet.
    const fontNote = (() => {
        if (!fontDownload) return null;
        switch (fontDownload.status) {
            case 'missing':
                return t('read.fontDownloadSize', {
                    name: fontName(fontOptions.find((font) => font.id === fontDownload.id)),
                    megabytes: fontDownload.megabytes,
                });
            case 'downloading':
                return t('read.fontDownloading', { percent: Math.round(fontDownload.progress * 100) });
            case 'failed':
                return t('read.fontDownloadFailed');
            default:
                return null;
        }
    })();

    const renderTextTab = () => (
        <>
            <SettingRow styles={controlStyles} label={t('read.fontSize')}>
                <Stepper
                    styles={controlStyles}
                    colors={colors}
                    value={fontSize}
                    onStep={(direction) => onSettingChange('fontSize', stepFontSize(fontSize, direction))}
                    atMin={fontSize <= READER_FONT_SIZE_MIN}
                    atMax={fontSize >= READER_FONT_SIZE_MAX}
                    decreaseLabel={t('read.decreaseFontSize')}
                    increaseLabel={t('read.increaseFontSize')}
                />
            </SettingRow>
            {fontOptions.length > 1 ? (
                <SettingRow
                    styles={controlStyles}
                    label={t('read.font')}
                    below={(
                        <View style={styles.fullWidthControl}>
                            <SegmentedControl
                                styles={controlStyles}
                                colors={colors}
                                value={fontId}
                                onChange={pickFont}
                                accessibilityLabel={t('read.font')}
                                stretch
                                options={fontOptions.map((font) => ({ value: font.id, label: fontName(font) }))}
                            />
                            {fontNote ? (
                                <Text
                                    style={[styles.legendHint, styles.fontNote]}
                                    accessibilityLiveRegion="polite"
                                    onPress={fontDownload.status === 'failed' ? () => pickFont(fontDownload.id) : undefined}
                                >
                                    {fontNote}
                                </Text>
                            ) : null}
                        </View>
                    )}
                >
                    {null}
                </SettingRow>
            ) : null}
            <SettingRow styles={controlStyles} label={t('read.lineSpacing')}>
                <Stepper
                    styles={controlStyles}
                    colors={colors}
                    value={`${lineSpacing}×`}
                    onStep={(direction) => onSettingChange('lineSpacing', stepLineSpacing(lineSpacing, direction))}
                    atMin={lineSpacing <= LINE_SPACING_MIN}
                    atMax={lineSpacing >= LINE_SPACING_MAX}
                    decreaseLabel={t('read.decreaseLineSpacing')}
                    increaseLabel={t('read.increaseLineSpacing')}
                />
            </SettingRow>
            <SettingRow styles={controlStyles} label={t('profile.appearance')}>
                <SegmentedControl
                    styles={controlStyles}
                    colors={colors}
                    value={themeMode}
                    onChange={setThemeMode}
                    accessibilityLabel={t('profile.appearance')}
                    options={THEME_MODES.map((mode) => ({ value: mode, label: t(`profile.${mode}`) }))}
                />
            </SettingRow>
            {/* The two named choices are too wide to share the label's line,
                so they sit under it at full width. */}
            {showReadingMode ? (
            <SettingRow
                styles={controlStyles}
                label={t('read.settingsPageTurns')}
                last={!showMotions}
                below={(
                    <View style={styles.fullWidthControl}>
                        <SegmentedControl
                            styles={controlStyles}
                            colors={colors}
                            value={readingMode}
                            onChange={(value) => onSettingChange('readingMode', value)}
                            accessibilityLabel={t('read.settingsPageTurns')}
                            stretch
                            options={[
                                { value: 'paged', label: t('read.readingHorizontal'), icon: 'swap-horiz' },
                                { value: 'scroll', label: t('read.readingVertical'), icon: 'swap-vert' },
                            ]}
                        />
                        {showMotions ? (
                            <Fold open={readingMode === 'paged'}>
                                <View style={styles.pageTurnControl}>
                                    <SegmentedControl
                                        styles={controlStyles}
                                        colors={colors}
                                        value={pageTurn}
                                        onChange={(value) => onSettingChange('pageTurn', value)}
                                        accessibilityLabel={t('read.settingsPageTurns')}
                                        stretch
                                        options={READER_PAGE_TURNS.map((value) => ({
                                            value,
                                            label: t(PAGE_TURN_LABEL_KEYS[value]),
                                        }))}
                                    />
                                </View>
                            </Fold>
                        ) : null}
                        {showMotions ? (
                            <Fold open={readingMode === 'scroll'}>
                                <View style={styles.pageTurnControl}>
                                    <SegmentedControl
                                        styles={controlStyles}
                                        colors={colors}
                                        value={scrollTurn}
                                        onChange={(value) => onSettingChange('scrollTurn', value)}
                                        accessibilityLabel={t('read.settingsPageTurns')}
                                        stretch
                                        options={READER_SCROLL_TURNS.map((value) => ({
                                            value,
                                            label: t(SCROLL_TURN_LABEL_KEYS[value]),
                                        }))}
                                    />
                                </View>
                            </Fold>
                        ) : null}
                    </View>
                )}
            >
                {null}
            </SettingRow>
            ) : null}
            {showMotions ? (
                <SettingRow styles={controlStyles} label={t('read.focusMode')} last>
                    <SegmentedControl
                        styles={controlStyles}
                        colors={colors}
                        value={focusStyle}
                        onChange={(value) => onSettingChange('focusStyle', value)}
                        accessibilityLabel={t('read.focusMode')}
                        options={READER_FOCUS_STYLES.map((value) => ({
                            value,
                            label: t(FOCUS_STYLE_LABEL_KEYS[value]),
                        }))}
                    />
                </SettingRow>
            ) : null}
            <ResetLink styles={controlStyles} colors={colors} label={t('read.resetSection')} onPress={onResetTextSettings} />
        </>
    );

    // The gradient doubles as a slider: the thumb's position is the easiest
    // shade still marked, so pushing it towards red keeps only harder words.
    const legend = (
        <View style={styles.legend}>
            <ColorSlider
                value={levelMarkThreshold}
                onSlidingComplete={(value) => onSettingChange('levelMarkThreshold', Math.round(value * 20) / 20)}
                step={0.05}
                shades={underlineLegendColors}
                backdrop={colors.floatingPanel}
                edge={colors.borderStrong}
                accessibilityLabel={t('read.settingsDifficultyUnderlines')}
            />
            <View style={styles.legendLabels}>
                <Text style={styles.legendLabel}>{t('read.settingsUnderlineNearly')}</Text>
                <Text style={[styles.legendLabel, styles.legendLabelEnd]}>{t('read.settingsUnderlineHard')}</Text>
            </View>
            <Text style={styles.legendHint}>{t('read.wordHighlightingHint')} {t('read.underlineThresholdHint')}</Text>
        </View>
    );

    const renderWordsTab = () => {
        // Row descriptors first, so the last one can drop its hairline and the
        // reset link sits clean underneath. A row that depends on a switch is
        // always listed and folds with it (`open`).
        const rows = [{
            key: 'marks',
            label: t('read.settingsDifficultyUnderlines'),
            below: legend,
            belowOpen: levelMarksEnabled,
            control: (
                <ToggleSwitch
                    styles={controlStyles}
                    colors={colors}
                    value={levelMarksEnabled}
                    onChange={(value) => onSettingChange('levelMarkStyle', value ? 'underline' : 'off')}
                    accessibilityLabel={t('read.settingsDifficultyUnderlines')}
                />
            ),
        }];
        if (showPinyin) {
            rows.push({
                key: 'pinyin',
                label: t('read.pinyinAnnotations'),
                control: (
                    <ToggleSwitch
                        styles={controlStyles}
                        colors={colors}
                        value={pinyinOn}
                        onChange={(value) => onSettingChange('pinyinAnnotations', value)}
                        accessibilityLabel={t('read.pinyinAnnotations')}
                    />
                ),
            });
            if (showScopes) {
                rows.push({
                    key: 'pinyinScope',
                    open: pinyinOn,
                    label: t('read.annotationScope'),
                    indent: true,
                    control: (
                        <SegmentedControl
                            styles={controlStyles}
                            colors={colors}
                            value={pinyinScope}
                            onChange={(value) => onSettingChange('pinyinScope', value)}
                            accessibilityLabel={`${t('read.pinyinAnnotations')} · ${t('read.annotationScope')}`}
                            options={scopeOptions}
                        />
                    ),
                });
            }
        }
        if (showGloss) {
            rows.push({
                key: 'gloss',
                label: t('read.glossAnnotations'),
                control: (
                    <ToggleSwitch
                        styles={controlStyles}
                        colors={colors}
                        value={glossOn}
                        onChange={(value) => onSettingChange('glossAnnotations', value)}
                        accessibilityLabel={t('read.glossAnnotations')}
                    />
                ),
            });
            if (showScopes) {
                rows.push({
                    key: 'glossScope',
                    open: glossOn,
                    label: t('read.annotationScope'),
                    indent: true,
                    control: (
                        <SegmentedControl
                            styles={controlStyles}
                            colors={colors}
                            value={glossScope}
                            onChange={(value) => onSettingChange('glossScope', value)}
                            accessibilityLabel={`${t('read.glossAnnotations')} · ${t('read.annotationScope')}`}
                            options={scopeOptions}
                        />
                    ),
                });
            }
        }
        if (features.lineTranslations === true) {
            rows.push({
                key: 'lineTranslations',
                label: t('song.lineTranslations'),
                control: (
                    <ToggleSwitch
                        styles={controlStyles}
                        colors={colors}
                        value={lineTranslationsOn}
                        onChange={(value) => onSettingChange('lineTranslations', value)}
                        accessibilityLabel={t('song.lineTranslations')}
                    />
                ),
            });
        }
        if (hasHideSaved) {
            rows.push({
                key: 'hideSaved',
                open: hideSavedShown,
                label: t('read.hideSavedAnnotations'),
                below: <Text style={styles.legendHint}>{t('read.hideSavedAnnotationsHint')}</Text>,
                control: (
                    <ToggleSwitch
                        styles={controlStyles}
                        colors={colors}
                        value={hideSavedOn}
                        onChange={(value) => onSettingChange('hideSavedAnnotations', value)}
                        accessibilityLabel={t('read.hideSavedAnnotations')}
                    />
                ),
            });
        }
        rows.push({
            key: 'guessFirst',
            label: t('read.guessFirst'),
            below: <Text style={styles.legendHint}>{t('read.guessFirstHint')}</Text>,
            control: (
                <ToggleSwitch
                    styles={controlStyles}
                    colors={colors}
                    value={guessFirstOn}
                    onChange={setGuessFirstEnabled}
                    accessibilityLabel={t('read.guessFirst')}
                />
            ),
        });
        return (
            <>
                {rows.map((row, index) => (
                    <Fold key={row.key} open={row.open !== false}>
                        <SettingRow
                            styles={controlStyles}
                            label={row.label}
                            indent={row.indent}
                            below={row.below}
                            belowOpen={row.belowOpen}
                            last={index === rows.length - 1}
                        >
                            {row.control}
                        </SettingRow>
                    </Fold>
                ))}
                <ResetLink styles={controlStyles} colors={colors} label={t('read.resetSection')} onPress={onResetWordSettings} />
            </>
        );
    };

    return (
            <View style={styles.overlay} pointerEvents={visible ? 'auto' : 'none'}>
                {/* Opacity on the native driver, its colour from JS: two views. */}
                <Animated.View pointerEvents="none" style={[styles.scrim, { opacity: slideAnim }]}>
                    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: scrimColor }]} />
                </Animated.View>
                <Pressable
                    style={styles.backdrop}
                    onPress={onClose}
                    accessibilityRole="button"
                    accessibilityLabel={t('common.close')}
                />
                <Animated.View
                    accessibilityViewIsModal
                    accessibilityLabel={title}
                    style={[
                        styles.popup,
                        { top: (insets?.top ?? 0) + layout.readerHeaderHeight + 2 },
                        panelStyle,
                    ]}
                >
                    <Floating tone="panel" radius={POPUP_RADIUS}>
                    <View style={styles.panel}>
                    <View
                        onLayout={(event) => {
                            topHeightRef.current = event?.nativeEvent?.layout?.height ?? 0;
                        }}
                    >
                        {actions.length > 0 ? (
                            <View style={styles.actions}>
                                {actions.map((action) => (
                                    <TouchableOpacity
                                        key={action.key}
                                        style={styles.actionRow}
                                        onPress={() => pressAction(action)}
                                        activeOpacity={0.7}
                                        accessibilityRole="button"
                                        accessibilityLabel={action.accessibilityLabel ?? action.label}
                                    >
                                        <View style={styles.actionLeft}>
                                            {action.icon}
                                            <Text
                                                style={[styles.actionLabel, action.destructive && styles.actionLabelDanger]}
                                                numberOfLines={1}
                                            >
                                                {action.label}
                                            </Text>
                                        </View>
                                        {action.destructive ? null : (
                                            <Feather name="chevron-right" size={18} color={colors.textSubtle} />
                                        )}
                                    </TouchableOpacity>
                                ))}
                            </View>
                        ) : null}

                        <SegmentedTabs
                            styles={controlStyles}
                            style={styles.tabs}
                            value={activeTab}
                            onChange={selectTab}
                            options={SETTINGS_TABS.map((tab) => ({
                                value: tab,
                                label: t(TAB_LABEL_KEYS[tab]),
                                testID: `reader-settings-tab-${tab}`,
                            }))}
                        />
                    </View>

                    <Animated.View
                        style={[styles.body, resizing && { height: bodyHeight }]}
                        onLayout={(event) => {
                            shownHeightRef.current = event?.nativeEvent?.layout?.height ?? 0;
                        }}
                    >
                        <Animated.ScrollView
                            ref={bodyRef}
                            style={[styles.bodyScroll, { opacity: tabFade }]}
                            contentContainerStyle={styles.bodyContent}
                            onContentSizeChange={handleBodyContentSize}
                            showsVerticalScrollIndicator
                            bounces={false}
                            keyboardShouldPersistTaps="handled"
                        >
                            {activeTab === 'text' ? renderTextTab() : null}
                            {activeTab === 'words' ? renderWordsTab() : null}
                        </Animated.ScrollView>
                    </Animated.View>
                    </View>
                    </Floating>
                </Animated.View>
            </View>
    );
};

const createStyles = (colors, popupMaxHeight = 520, popupWidth = POPUP_WIDTH) => StyleSheet.create({
    // Over the header and anything lifted off the page.
    overlay: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 50,
        elevation: 50,
    },
    // Barely there: the page stays readable behind the popup.
    scrim: {
        ...StyleSheet.absoluteFillObject,
    },
    backdrop: {
        ...StyleSheet.absoluteFillObject,
    },
    popup: {
        position: 'absolute',
        right: 8,
        width: popupWidth,
    },
    panel: {
        maxHeight: popupMaxHeight,
        borderRadius: POPUP_RADIUS,
        overflow: 'hidden',
    },
    actions: {
        paddingTop: 2,
        paddingHorizontal: POPUP_PADDING,
    },
    actionRow: {
        minHeight: 46,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
    },
    actionLeft: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    actionLabel: {
        flex: 1,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 15,
        lineHeight: 20,
        color: colors.text,
    },
    actionLabelDanger: {
        color: colors.danger,
    },
    tabs: {
        marginTop: 12,
        marginHorizontal: POPUP_PADDING,
    },
    // As tall as the tab's rows; it only scrolls once the popup is at its ceiling.
    body: {
        flexGrow: 0,
        flexShrink: 1,
    },
    bodyScroll: {
        flexGrow: 0,
        flexShrink: 1,
    },
    bodyContent: {
        paddingHorizontal: POPUP_PADDING,
        paddingTop: 4,
        paddingBottom: 10,
    },
    fullWidthControl: {
        paddingBottom: 14,
    },
    pageTurnControl: {
        paddingTop: 8,
    },
    fontNote: {
        paddingTop: 6,
    },
    legend: {
        paddingBottom: 14,
        gap: 6,
    },
    legendLabels: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: 12,
    },
    legendLabel: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 16,
        color: colors.textTertiary,
    },
    legendLabelEnd: {
        textAlign: 'right',
    },
    legendHint: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 17,
        color: colors.textTertiary,
    },
});

export default memo(ReaderSettingsSheet, skipWhileHidden);
