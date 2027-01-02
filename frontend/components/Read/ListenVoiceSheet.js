import { memo, useEffect, useMemo, useRef, useState } from 'react';
import skipWhileHidden from './skipWhileHidden';
import {
    Animated,
    AppState,
    BackHandler,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
    useWindowDimensions,
} from 'react-native';
import { Feather, MaterialIcons } from '@expo/vector-icons';
import { SUPPORTED_INTERFACE_LANGUAGES, normalizeInterfaceLanguageCode } from '../../constants/languages';
import usePopover from '../../hooks/usePopover';
import { useTranslation } from '../../hooks/useTranslation';
import { formatNumber } from '../../services/interfaceLanguage';
import { fontFamilies } from '../../theme';
import { LISTEN_PITCHES, bestVoiceIn, loadWorkingVoices } from '../../services/listenPlayer';
import { PHONE_VOICE, useNaturalVoices } from '../../services/naturalVoices';
import { openVoiceDownloads } from '../../services/voiceDownloads';
import BottomSheet from '../ui/BottomSheet';
import Floating from '../ui/Floating';
import Placeholder from '../ui/Placeholder';
import {
    SHEET_PADDING,
    SegmentedControl,
    SegmentedTabs,
    SettingRow,
    SheetHandle,
    SheetHeader,
    createReaderSettingsControlStyles,
    createSheetChromeStyles,
} from './ReaderSettingsControls';

const SHEET_IN_MS = 320;
const MAX_HEIGHT_RATIO = 0.72;
// As a popup: rounded and kept off the screen's edges like the listen bar
// under it, and low enough that the page still shows.
const POPUP_RADIUS = 28;
const POPUP_SIDE = 12;
const POPUP_PADDING = 16;
const POPUP_MAX_HEIGHT_RATIO = 0.58;
const POPUP_MIN_HEIGHT = 240;
const POPUP_MAX_WIDTH = 420;

// The flag of a voice locale's country, from its two letters: ko-KR → 🇰🇷.
const flagFor = (locale) => String.fromCodePoint(
    ...[...locale.split('-')[1]].map((letter) => 0x1F1E6 + letter.charCodeAt(0) - 65)
);

/**
 * ListenVoiceSheet — listen mode's voice settings, opened from the menu icon
 * in the listen bar: pitch, which of the phone's on-device voices
 * reads the book's language, and (when translations are read in another
 * language) which voice reads those, each language on a tab of its own with
 * its flag. Tapping a voice selects it and plays a short
 * sample; "Phone default" follows whatever the phone's own setting is, and on
 * an iPhone with a better voice downloaded gives way to "Best voice" with its
 * name.
 *
 * In the reader it is a popup right above the listen bar: `above` is how far up
 * from the bottom edge it sits. Without that (the audio lessons, whose button is
 * at the top) it is a bottom sheet.
 *
 * Only voices that really speak are listed: engines also list voices they
 * never downloaded, so each is heard saying a sample first (see
 * loadWorkingVoices). With no working voice at all the list gives way to a
 * prompt to download one; "Get more voices" opens the engine's downloads, and
 * the list is checked again when the reader comes back. An iPhone has no such
 * page an app may open, so there the steps are written out instead.
 *
 * Above the phone's voices are the app's own natural ones, where the phone can
 * run them: an offer to download them, then the voices (services/naturalVoices.js).
 */
const ListenVoiceSheet = ({
    visible,
    onClose,
    colors,
    insets,
    above = null,
    locale,
    pitch,
    voiceId,
    previewingId,
    onChangePitch,
    onSelectVoice,
    onPreviewVoice,
    // The language translations are read in (the app's), when
    // it is not the book's; null hides that section.
    translationLocale = null,
    // What each language's voice reads, said above its list.
    voiceHint = '',
    translationVoiceHint = '',
    translationVoiceId = null,
    onSelectTranslationVoice,
    onPreviewTranslationVoice,
    // Natural voices just downloaded from here: read with them. Gets 'book' or
    // 'translation'. The sheet may be closed by then.
    onNaturalVoicesReady,
}) => {
    const { t } = useTranslation();
    const { height: windowHeight } = useWindowDimensions();
    const isPopup = above != null;
    const topInset = insets?.top ?? 0;
    const maxHeight = Math.round(isPopup
        ? Math.max(POPUP_MIN_HEIGHT, Math.min(
            windowHeight * POPUP_MAX_HEIGHT_RATIO,
            windowHeight - above - topInset - POPUP_SIDE
        ))
        : windowHeight * MAX_HEIGHT_RATIO);
    const styles = useMemo(
        () => createStyles(colors, maxHeight, isPopup ? colors.floatingPanel : colors.surface),
        [colors, maxHeight, isPopup]
    );
    // Out of the menu button, near the bar's right end.
    const { mounted, panelStyle } = usePopover(visible && isPopup, 'bottom right');
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    // Android's back button puts the popup away; a sheet sees to its own.
    useEffect(() => {
        if (!visible || !isPopup) return undefined;
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            onCloseRef.current?.();
            return true;
        });
        return () => subscription.remove();
    }, [visible, isPopup]);
    const chrome = useMemo(() => createSheetChromeStyles(colors, insets), [colors, insets]);
    const controlStyles = useMemo(() => createReaderSettingsControlStyles(colors), [colors]);
    // { defaultVoice, voices } from loadWorkingVoices; null while checking.
    const [voices, setVoices] = useState(null);
    const [translationVoices, setTranslationVoices] = useState(null);
    const natural = useNaturalVoices(locale);
    const translationNatural = useNaturalVoices(translationLocale);
    const onNaturalVoicesReadyRef = useRef(onNaturalVoicesReady);
    onNaturalVoicesReadyRef.current = onNaturalVoicesReady;
    // Which language's voices show: 'book' or 'translation'.
    const [tab, setTab] = useState('book');
    // Bumped when the reader comes back to the app (from downloading a voice).
    const [recheck, setRecheck] = useState(0);

    useEffect(() => {
        if (visible) setTab('book');
    }, [visible]);

    useEffect(() => {
        if (!visible) return undefined;
        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') setRecheck((value) => value + 1);
        });
        return () => subscription.remove();
    }, [visible]);

    // Re-check on every open and on coming back to the app: the reader may
    // have just downloaded a voice in the phone's settings. The two locales
    // are checked one after the other; both checks use the same engine.
    useEffect(() => {
        if (!visible) return undefined;
        let cancelled = false;
        setVoices(null);
        setTranslationVoices(null);
        (async () => {
            // Going through the phone's voices is heavy: let the sheet slide in first.
            await new Promise((resolve) => { setTimeout(resolve, SHEET_IN_MS); });
            if (cancelled) return;
            const own = await loadWorkingVoices(locale);
            if (cancelled) return;
            setVoices(own);
            if (translationLocale && translationLocale !== locale) {
                const other = await loadWorkingVoices(translationLocale);
                if (!cancelled) setTranslationVoices(other);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [visible, locale, translationLocale, recheck]);

    const pitchOptions = [
        { value: LISTEN_PITCHES[0], label: t('read.listenPitchLower') },
        { value: LISTEN_PITCHES[1], label: t('read.listenPitchNormal') },
        { value: LISTEN_PITCHES[2], label: t('read.listenPitchHigher') },
    ];
    // The rows of one radio list. `previewKey` keeps the two languages' sample
    // indicators apart.
    const renderRows = (rows, { selectedId, onSelect, onPreview, label, previewKey }) => (
        <View style={styles.voiceList} accessibilityRole="radiogroup" accessibilityLabel={label}>
            {rows.map((row, index) => {
                const selected = row.id === selectedId;
                const previewing = previewingId !== undefined && previewingId === `${previewKey}:${row.id}`;
                return (
                    <TouchableOpacity
                        key={row.id ?? 'default'}
                        style={[styles.voiceRow, index > 0 && styles.voiceRowDivider]}
                        onPress={() => onSelect?.(row.id)}
                        activeOpacity={0.7}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        accessibilityLabel={row.detail ? `${row.label}, ${row.detail}` : row.label}
                    >
                        <View style={[styles.radio, selected && styles.radioSelected]} />
                        <Text style={styles.voiceLabel} numberOfLines={1}>{row.label}</Text>
                        {row.detail ? <Text style={styles.voiceDetail}>{row.detail}</Text> : null}
                        <TouchableOpacity
                            style={styles.previewButton}
                            onPress={() => onPreview?.(row.id)}
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                            accessibilityRole="button"
                            accessibilityLabel={t('read.listenVoicePreview', { voice: row.label })}
                        >
                            <MaterialIcons
                                name={previewing ? 'graphic-eq' : 'play-circle-outline'}
                                size={24}
                                color={colors.inkSlate}
                            />
                        </TouchableOpacity>
                    </TouchableOpacity>
                );
            })}
        </View>
    );

    // The app's own voices for a language: what they are and a download, its
    // progress, or the voices.
    const renderNaturalVoices = (voicePack, { selectedId, onSelect, onPreview, previewKey }) => {
        const { status, progress, megabytes } = voicePack;
        const label = t('read.naturalVoices');
        if (status === 'ready') {
            const rows = voicePack.voices.map((voice) => ({
                id: voice.id,
                label: voice.label,
                detail: [
                    voice.accent && t(voice.accent === 'uk' ? 'read.voiceAccentUk' : 'read.voiceAccentUs'),
                    t(voice.gender === 'female' ? 'read.listenVoiceFemale' : 'read.listenVoiceMale'),
                ].filter(Boolean).join(' · '),
            }));
            return (
                <>
                    <Text style={styles.sectionLabel}>{label}</Text>
                    {renderRows(rows, { selectedId, onSelect, onPreview, label, previewKey })}
                    <View style={styles.packRow}>
                        <Text style={styles.packCredit}>{voicePack.credit}</Text>
                        <TouchableOpacity
                            onPress={voicePack.remove}
                            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                            accessibilityRole="button"
                        >
                            <Text style={styles.packRemove}>{t('read.naturalVoicesRemove', { size: formatNumber(megabytes) })}</Text>
                        </TouchableOpacity>
                    </View>
                </>
            );
        }
        const busy = status === 'downloading' || status === 'installing';
        return (
            <>
                <Text style={styles.sectionLabel}>{label}</Text>
                <View style={styles.missingCard}>
                    <Text style={styles.missingText}>
                        {t(status === 'failed' ? 'read.naturalVoicesFailed' : 'read.naturalVoicesAbout')}
                    </Text>
                    {busy ? (
                        <View style={styles.progressRow}>
                            <View
                                style={styles.progressTrack}
                                accessibilityRole="progressbar"
                                accessibilityLabel={t('read.naturalVoicesProgress')}
                                accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
                            >
                                <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
                            </View>
                            {status === 'downloading' ? (
                                <TouchableOpacity
                                    onPress={voicePack.cancel}
                                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                                    accessibilityRole="button"
                                >
                                    <Text style={styles.packRemove}>{t('common.cancel')}</Text>
                                </TouchableOpacity>
                            ) : null}
                        </View>
                    ) : (
                        <TouchableOpacity
                            style={styles.missingButton}
                            onPress={() => {
                                voicePack.download().then((ready) => {
                                    if (ready) onNaturalVoicesReadyRef.current?.(previewKey);
                                });
                            }}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                        >
                            <Feather name="download" size={16} color={colors.surface} />
                            <Text style={styles.missingButtonLabel}>
                                {t('read.naturalVoicesDownload', { size: formatNumber(megabytes) })}
                            </Text>
                        </TouchableOpacity>
                    )}
                </View>
            </>
        );
    };

    // One language's voices: the natural ones, then "Phone default" (when it
    // speaks) and the phone's working voices.
    const renderVoices = ({ naturalVoices, label, ...list }) => {
        const ready = naturalVoices?.status === 'ready';
        const chosen = list.chosenId;
        const naturalId = !ready || chosen === PHONE_VOICE || (chosen && !chosen.startsWith('natural:'))
            ? null
            : (naturalVoices.voices.find((voice) => voice.id === chosen) || naturalVoices.voices[0]).id;
        return (
            <>
                {naturalVoices ? renderNaturalVoices(naturalVoices, { ...list, selectedId: naturalId }) : null}
                {renderPhoneVoices({
                    ...list,
                    label: naturalVoices ? t('read.phoneVoices') : label,
                    naturalReady: ready,
                    naturalSelected: naturalId != null,
                })}
            </>
        );
    };

    const renderPhoneVoices = ({
        state, chosenId, onSelect, onPreview, label, previewKey, naturalReady, naturalSelected,
    }) => {
        if (state == null) {
            return (
                <>
                    <Text style={styles.sectionLabel}>{label}</Text>
                    {/* Rows where the voices will be, so finding them moves nothing. */}
                    <View style={styles.voiceList} accessibilityLabel={t('read.listenVoiceChecking')}>
                        <View style={styles.voiceRow}>
                            <Placeholder colors={colors} width={20} height={20} radius={10} />
                            <Text style={styles.loadingText}>{t('read.listenVoiceChecking')}</Text>
                        </View>
                        {[0, 1].map((row) => (
                            <View key={row} style={[styles.voiceRow, styles.voiceRowDivider]}>
                                <Placeholder colors={colors} width={20} height={20} radius={10} />
                                <Placeholder colors={colors} width={96} height={12} radius={6} />
                            </View>
                        ))}
                    </View>
                </>
            );
        }
        const list = state.voices;
        const defaultWorks = state.defaultVoice !== false;
        if (!defaultWorks && list.length === 0) {
            return (
                <>
                    <Text style={styles.sectionLabel}>{label}</Text>
                    <View style={styles.missingCard}>
                        <Text style={styles.missingText}>{t('read.listenVoiceMissing')}</Text>
                        <TouchableOpacity
                            style={styles.missingButton}
                            onPress={() => openVoiceDownloads(t)}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel={t('read.listenVoiceDownload')}
                        >
                            <Feather name="download" size={16} color={colors.surface} />
                            <Text style={styles.missingButtonLabel}>{t('read.listenVoiceDownload')}</Text>
                        </TouchableOpacity>
                    </View>
                </>
            );
        }
        const listedIds = new Set(list.map((voice) => voice.id));
        // A saved voice the phone no longer has reads with the default.
        // With natural voices here "no choice" means the first of those, so
        // choosing the phone's own voice is a choice of its own.
        const defaultId = naturalReady ? PHONE_VOICE : null;
        const listedId = chosenId && listedIds.has(chosenId) ? chosenId : defaultId;
        const selectedId = naturalSelected ? undefined : listedId;
        const best = bestVoiceIn(list);
        const rows = [
            ...(defaultWorks ? [{
                id: defaultId,
                label: t(best ? 'read.listenVoiceBest' : 'read.listenVoiceDefault'),
                detail: best?.name || '',
            }] : []),
            ...list.map((voice) => ({
                id: voice.id,
                label: voice.name || t('read.listenVoiceNumber', { number: voice.number }),
                detail: voice.gender ? t(voice.gender === 'female' ? 'read.listenVoiceFemale' : 'read.listenVoiceMale') : '',
            })),
        ];
        return (
            <>
                <Text style={styles.sectionLabel}>{label}</Text>
                {renderRows(rows, { selectedId, onSelect, onPreview, label, previewKey })}
                {list.length === 0 ? (
                    <Text style={styles.note}>{t('read.listenVoiceNoneOffline')}</Text>
                ) : null}
            </>
        );
    };

    const twoLanguages = !!translationLocale && translationLocale !== locale;
    const languageTabs = twoLanguages ? [
        {
            value: 'book',
            flag: flagFor(locale),
            label: t(`language.${locale.split('-')[0]}`),
            detail: t('profile.learningLanguage'),
        },
        {
            value: 'translation',
            flag: flagFor(translationLocale),
            // The app's own language, so its own name for itself.
            label: SUPPORTED_INTERFACE_LANGUAGES[normalizeInterfaceLanguageCode(translationLocale)],
            detail: t('profile.interfaceLanguage'),
        },
    ] : null;
    const showTranslation = twoLanguages && tab === 'translation';
    const hint = showTranslation ? translationVoiceHint : voiceHint;

    const body = (
        <ScrollView
            style={styles.body}
            contentContainerStyle={isPopup ? styles.popupContent : styles.bodyContent}
            // The language tabs stay in view over a long list of voices.
            stickyHeaderIndices={twoLanguages ? [1] : undefined}
        >
            <SettingRow styles={controlStyles} label={t('read.listenPitchLabel')}>
                <SegmentedControl
                    styles={controlStyles}
                    colors={colors}
                    options={pitchOptions}
                    value={pitch}
                    onChange={onChangePitch}
                    accessibilityLabel={t('read.listenPitchLabel')}
                />
            </SettingRow>

            {twoLanguages ? (
                <View style={styles.languageTabs}>
                    <SegmentedTabs
                        styles={controlStyles}
                        options={languageTabs}
                        value={tab}
                        onChange={setTab}
                        tall
                    />
                </View>
            ) : null}
            {twoLanguages && hint ? <Text style={styles.hint}>{hint}</Text> : null}
            {showTranslation ? renderVoices({
                naturalVoices: translationNatural,
                state: translationVoices,
                chosenId: translationVoiceId,
                onSelect: onSelectTranslationVoice,
                onPreview: onPreviewTranslationVoice,
                label: t('read.listenTranslationVoiceLabel'),
                previewKey: 'translation',
            }) : renderVoices({
                naturalVoices: natural,
                state: voices,
                chosenId: voiceId,
                onSelect: onSelectVoice,
                onPreview: onPreviewVoice,
                label: t('read.listenVoiceLabel'),
                previewKey: 'book',
            })}

            {Platform.OS === 'ios' ? (
                <View style={styles.moreRow}>
                    <View style={styles.moreText}>
                        <Text style={styles.moreLabel}>{t('read.listenVoiceMore')}</Text>
                        <Text style={styles.moreHint}>{t('read.listenVoiceStepsIos')}</Text>
                    </View>
                </View>
            ) : (
                <TouchableOpacity
                    style={styles.moreRow}
                    onPress={() => openVoiceDownloads(t)}
                    activeOpacity={0.7}
                    accessibilityRole="link"
                    accessibilityLabel={t('read.listenVoiceMore')}
                >
                    <View style={styles.moreText}>
                        <Text style={styles.moreLabel}>{t('read.listenVoiceMore')}</Text>
                        <Text style={styles.moreHint}>{t('read.listenVoiceMoreHint')}</Text>
                    </View>
                    <Feather name="external-link" size={16} color={colors.textSubtle} />
                </TouchableOpacity>
            )}
        </ScrollView>
    );

    if (isPopup) {
        if (!mounted) return null;
        return (
            <View
                style={styles.overlay}
                pointerEvents={visible ? 'auto' : 'none'}
                accessibilityViewIsModal
                onAccessibilityEscape={onClose}
            >
                <Pressable
                    style={StyleSheet.absoluteFill}
                    onPress={onClose}
                    accessibilityRole="button"
                    accessibilityLabel={t('common.close')}
                />
                <Animated.View
                    accessibilityLabel={t('read.listenVoiceTitle')}
                    style={[styles.popup, { bottom: above }, panelStyle]}
                >
                    <Floating tone="panel" radius={POPUP_RADIUS}>
                        <View style={[styles.popupPanel, twoLanguages && styles.sheetTwoLanguages]}>{body}</View>
                    </Floating>
                </Animated.View>
            </View>
        );
    }

    return (
        <BottomSheet
            visible={visible}
            onClose={onClose}
            colors={colors}
            insets={insets}
            closeLabel={t('common.close')}
            sheetStyle={[chrome.sheet, styles.sheet, twoLanguages && styles.sheetTwoLanguages]}
            top={(
                <>
                    <SheetHandle styles={chrome} />
                    <SheetHeader
                        styles={chrome}
                        colors={colors}
                        title={t('read.listenVoiceTitle')}
                        onClose={onClose}
                        closeLabel={t('common.close')}
                    />
                </>
            )}
        >
            {body}
        </BottomSheet>
    );
};

const createStyles = (colors, maxHeight = 560, ground = colors.surface) => StyleSheet.create({
    // Over the listen bar and anything else lifted off the page.
    overlay: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 50,
        elevation: 50,
    },
    popup: {
        position: 'absolute',
        left: POPUP_SIDE,
        right: POPUP_SIDE,
        maxWidth: POPUP_MAX_WIDTH,
        marginLeft: 'auto',
    },
    popupPanel: {
        maxHeight,
        borderRadius: POPUP_RADIUS,
        overflow: 'hidden',
    },
    sheet: {
        maxHeight,
    },
    // One height for both languages, so changing tabs never moves the sheet.
    sheetTwoLanguages: {
        height: maxHeight,
    },
    body: {
        flexGrow: 0,
        flexShrink: 1,
    },
    bodyContent: {
        paddingHorizontal: SHEET_PADDING,
        paddingTop: 4,
    },
    popupContent: {
        paddingHorizontal: POPUP_PADDING,
        paddingTop: 8,
        paddingBottom: 12,
    },
    languageTabs: {
        paddingTop: 12,
        paddingBottom: 4,
        backgroundColor: ground,
    },
    hint: {
        marginTop: 10,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.text,
    },
    sectionLabel: {
        marginTop: 16,
        marginBottom: 8,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    voiceList: {
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.divider,
        overflow: 'hidden',
    },
    voiceRow: {
        minHeight: 50,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingLeft: 14,
        paddingRight: 6,
    },
    voiceRowDivider: {
        borderTopWidth: 1,
        borderTopColor: colors.divider,
    },
    radio: {
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 1.5,
        borderColor: colors.borderStrong,
        backgroundColor: ground,
    },
    radioSelected: {
        borderWidth: 6,
        borderColor: colors.inkSlate,
    },
    voiceLabel: {
        flex: 1,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 15,
        lineHeight: 20,
        color: colors.text,
    },
    voiceDetail: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 17,
        color: colors.textTertiary,
    },
    previewButton: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    loadingText: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    missingCard: {
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.divider,
        padding: 14,
        gap: 12,
    },
    missingText: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.text,
    },
    missingButton: {
        alignSelf: 'flex-start',
        minHeight: 40,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 16,
        borderRadius: 20,
        backgroundColor: colors.inkSlate,
    },
    missingButtonLabel: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 18,
        color: colors.surface,
    },
    packRow: {
        marginTop: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    packCredit: {
        flex: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 16,
        color: colors.textTertiary,
    },
    packRemove: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 13,
        lineHeight: 18,
        color: colors.inkSlate,
    },
    progressRow: {
        minHeight: 40,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
    },
    progressTrack: {
        flex: 1,
        height: 6,
        borderRadius: 3,
        overflow: 'hidden',
        backgroundColor: colors.divider,
    },
    progressFill: {
        height: 6,
        borderRadius: 3,
        backgroundColor: colors.inkSlate,
    },
    note: {
        marginTop: 8,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    moreRow: {
        marginTop: 12,
        minHeight: 52,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    moreText: {
        flex: 1,
    },
    moreLabel: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 15,
        lineHeight: 20,
        color: colors.text,
    },
    moreHint: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 16,
        color: colors.textTertiary,
    },
});

export default memo(ListenVoiceSheet, skipWhileHidden);
