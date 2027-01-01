import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, PanResponder, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { Feather, MaterialIcons } from '@expo/vector-icons';
import { fontFamilies, useTheme } from '../../theme';
import { useTranslation } from '../../hooks/useTranslation';
import { tapSelect } from '../../services/haptics';
import Glass from '../ui/Glass';
import FocusIcon from './FocusIcon';

export const PAGE_SCRUBBER_HEIGHT = 56;
// The glass the line runs in, and the focus and play buttons beside it.
const EDGE = 12;
const PILL_HEIGHT = 48;
const PILL_TOP = 4;
const PILL_PAD = 18;
// From the screen's edge to where the line starts.
const SIDE = EDGE + PILL_PAD;
const PERCENT_WIDTH = 54;
const FOCUS_SIZE = 48;
const FOCUS_GAP = 8;
const PLAY_SIZE = 48;
const PLAY_GAP = 8;
const PLAY_RIGHT = EDGE;
const PLAY_TOP = PILL_TOP;
// Where the play button sits (above the bottom inset), so the listen bar can
// grow out of it.
export const PAGE_SCRUBBER_PLAY_BUTTON = {
    size: PLAY_SIZE,
    right: PLAY_RIGHT,
    bottom: PAGE_SCRUBBER_HEIGHT - PLAY_TOP - PLAY_SIZE,
};
const THUMB = 12;
const THUMB_DRAGGING = 18;
const PREVIEW_WIDTH = 210;
const PREVIEW_HEIGHT = 250;
// Bookmarks nearer than this on the line share one mark with a count.
const BOOKMARK_MERGE_PX = 18;
// Chapter rings nearer than this to the last one shown are left out.
const MARK_MIN_GAP_PX = 7;
// A drag this close to the saved spot snaps onto it.
const SAVED_SNAP_PX = 16;

const clamp01 = (value) => Math.min(Math.max(Number(value) || 0, 0), 1);

/**
 * PageScrubber — where you are in the book, along the bottom of the reader.
 * In a piece of glass, a line with a dot (drag it, or tap the line, to move through the book),
 * rings where chapters start, bookmarks above the line (close ones share a
 * mark with a count that opens a list), and the percent. While dragging, a
 * plain page preview shows the chapter there.
 *
 * Positions are 0..1 through the story (screens/Read.js maps them to and
 * from chapters, services/storyRange.js).
 *
 * `savedAt`: while the reader is away from their saved spot (after a jump
 * they haven't confirmed), that spot is the black dot and where they are is a
 * hollow ring. A drag near the black dot snaps onto it, and letting go there
 * (or tapping it) goes back: onReturnToSaved.
 *
 * `onFocusMode`: the focus mode button before play, filled while `focusOn`.
 * `onListen`: the play button at the row's right end (track, percent, focus,
 * play).
 * `listenHidden` fades it out but keeps its room, so the line doesn't jump.
 */
const PageScrubber = ({
    progress = 0,
    chapters = [],
    bookmarks = [],
    describe,
    onSeek,
    onDragTarget,
    onSelectBookmark,
    savedAt = null,
    onReturnToSaved,
    bottomInset = 0,
    onFocusMode,
    focusOn = false,
    focusLabel,
    onListen,
    listenHidden = false,
    listenLabel,
}) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const [width, setWidth] = useState(0);
    const [dragFraction, setDragFraction] = useState(null);
    const [picker, setPicker] = useState(null);
    const startXRef = useRef(0);
    const widthRef = useRef(0);
    widthRef.current = width;
    const callbacks = useRef({});
    callbacks.current = { onSeek, onDragTarget, onReturnToSaved };
    const savedAtRef = useRef(savedAt);
    savedAtRef.current = Number.isFinite(savedAt) ? clamp01(savedAt) : null;
    const snappedRef = useRef(false);

    // After letting go the dot stays where it was dropped until the reader
    // reports arriving there (its first report can still be the chapter top).
    const [released, setReleased] = useState(null);
    const releasedTimerRef = useRef(null);
    useEffect(() => {
        if (released !== null && Math.abs(clamp01(progress) - released) < 0.03) setReleased(null);
    }, [progress, released]);
    useEffect(() => () => clearTimeout(releasedTimerRef.current), []);
    const holdReleased = (fraction) => {
        setReleased(fraction);
        clearTimeout(releasedTimerRef.current);
        releasedTimerRef.current = setTimeout(() => setReleased(null), 4000);
    };
    const holdRef = useRef(holdReleased);
    holdRef.current = holdReleased;

    const dragging = dragFraction !== null;
    const shown = dragging ? dragFraction : (released ?? clamp01(progress));
    const percent = Math.round(shown * 100);

    const fractionAt = (x) => clamp01(x / Math.max(1, widthRef.current));
    // Near the saved spot the finger snaps onto it (a tick when it does).
    const snapped = (x) => {
        const saved = savedAtRef.current;
        const onSaved = saved !== null && Math.abs(x - saved * widthRef.current) <= SAVED_SNAP_PX;
        if (onSaved !== snappedRef.current) {
            snappedRef.current = onSaved;
            if (onSaved) tapSelect();
        }
        return onSaved ? saved : fractionAt(x);
    };
    const panResponder = useMemo(() => PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
            startXRef.current = event.nativeEvent.locationX;
            snappedRef.current = false;
            const fraction = snapped(startXRef.current);
            setDragFraction(fraction);
            callbacks.current.onDragTarget?.(fraction);
        },
        onPanResponderMove: (_event, gesture) => {
            const fraction = snapped(startXRef.current + gesture.dx);
            setDragFraction(fraction);
            callbacks.current.onDragTarget?.(fraction);
        },
        onPanResponderRelease: (_event, gesture) => {
            const fraction = snapped(startXRef.current + gesture.dx);
            setDragFraction(null);
            holdRef.current(fraction);
            if (snappedRef.current && callbacks.current.onReturnToSaved) {
                snappedRef.current = false;
                callbacks.current.onReturnToSaved();
                return;
            }
            callbacks.current.onSeek?.(fraction);
        },
        onPanResponderTerminate: () => setDragFraction(null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), []);

    const marks = useMemo(() => {
        if (!width) return [];
        const shownMarks = [];
        chapters.forEach((chapter) => {
            const x = clamp01(chapter.at) * width;
            const last = shownMarks[shownMarks.length - 1];
            if (x < MARK_MIN_GAP_PX || x > width - 2) return;
            if (last && x - last.x < MARK_MIN_GAP_PX) return;
            shownMarks.push({ ...chapter, x });
        });
        return shownMarks;
    }, [chapters, width]);

    const bookmarkGroups = useMemo(() => {
        if (!width) return [];
        const groups = [];
        [...bookmarks]
            .sort((a, b) => a.at - b.at)
            .forEach((bookmark) => {
                const x = clamp01(bookmark.at) * width;
                const last = groups[groups.length - 1];
                if (last && x - last.lastX < BOOKMARK_MERGE_PX) {
                    last.items.push(bookmark);
                    last.lastX = x;
                } else {
                    groups.push({ x, lastX: x, items: [bookmark] });
                }
            });
        return groups;
    }, [bookmarks, width]);

    const preview = dragging ? describe?.(dragFraction) : null;
    const thumbSize = dragging ? THUMB_DRAGGING : THUMB;
    const thumbX = shown * width;
    const savedShown = Number.isFinite(savedAt) && width > 0;
    const savedX = savedShown ? clamp01(savedAt) * width : 0;
    const hasFocus = typeof onFocusMode === 'function';
    const hasPlay = typeof onListen === 'function';
    const trailingWidth = PERCENT_WIDTH + (hasFocus ? FOCUS_GAP + FOCUS_SIZE : 0)
        + (hasPlay ? PLAY_GAP + PLAY_SIZE : 0) + EDGE;
    const previewLeft = Math.max(-SIDE + 12, Math.min(width - PREVIEW_WIDTH + trailingWidth - 12, thumbX - PREVIEW_WIDTH / 2));

    return (
        <View pointerEvents="box-none" style={[styles.bar, { paddingBottom: bottomInset, height: PAGE_SCRUBBER_HEIGHT + bottomInset }]}>
            <View pointerEvents="box-none" style={styles.row}>
                <Glass radius={24} group="reader" style={styles.pill}>
                    <View
                        style={styles.trackArea}
                        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
                        {...panResponder.panHandlers}
                        accessible
                        accessibilityRole="adjustable"
                        accessibilityLabel={t('read.scrubberLabel')}
                        accessibilityValue={{ min: 0, max: 100, now: percent, text: t('common.percent', { value: percent }) }}
                        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                        onAccessibilityAction={(event) => {
                            const step = event.nativeEvent.actionName === 'increment' ? 0.05 : -0.05;
                            onSeek?.(clamp01(progress + step));
                        }}
                    >
                        <View pointerEvents="none" style={styles.track} />
                        <View pointerEvents="none" style={[styles.trackFill, { width: thumbX }]} />
                        {marks.map((mark) => (
                            <View
                                key={mark.key ?? mark.spineIndex}
                                pointerEvents="none"
                                style={[styles.mark, { left: mark.x - 4 }, mark.at <= shown && styles.markPassed]}
                            />
                        ))}
                        {savedShown ? (
                            <View
                                pointerEvents="none"
                                style={[
                                    styles.savedDot,
                                    { left: savedX - SAVED_DOT / 2, top: TRACK_Y - SAVED_DOT / 2 + 1 },
                                ]}
                            />
                        ) : null}
                        <View
                            pointerEvents="none"
                            style={[
                                styles.thumb,
                                {
                                    width: thumbSize,
                                    height: thumbSize,
                                    borderRadius: thumbSize / 2,
                                    left: thumbX - thumbSize / 2,
                                    top: TRACK_Y - thumbSize / 2 + 1,
                                },
                                savedShown && !dragging && styles.thumbAway,
                                dragging && styles.thumbDragging,
                            ]}
                        />
                    </View>
                    {/* Only a readout: the contents open from the progress in the
                        header, so a thumb landing past the line's end does nothing. */}
                    <View
                        style={styles.percentButton}
                        importantForAccessibility="no-hide-descendants"
                    >
                        <Text style={styles.percent}>{t('common.percent', { value: percent })}</Text>
                    </View>
                    {bookmarkGroups.map((group) => (
                        <TouchableOpacity
                            key={`${group.items[0].id}`}
                            style={[styles.bookmark, { left: PILL_PAD + group.x - 12 }]}
                            hitSlop={{ top: 6, bottom: 2, left: 4, right: 4 }}
                            onPress={() => (group.items.length > 1
                                ? setPicker(group.items)
                                : onSelectBookmark?.(group.items[0]))}
                            accessibilityRole="button"
                            accessibilityLabel={group.items.length > 1
                                ? t('read.scrubberBookmarks', { count: group.items.length })
                                : `${t('read.bookmarks')}: ${group.items[0].where}`}
                        >
                            <MaterialIcons name="bookmark" size={14} color={colors.readerBodyInk} style={styles.bookmarkIcon} />
                            {group.items.length > 1 ? (
                                <Text style={styles.bookmarkCount}>{group.items.length}</Text>
                            ) : null}
                        </TouchableOpacity>
                    ))}
                </Glass>
                {hasFocus ? (
                    <Glass radius={FOCUS_SIZE / 2} group="reader" style={styles.focusGlass}>
                        <TouchableOpacity
                            style={[styles.focusButton, focusOn && styles.focusButtonOn]}
                            onPress={onFocusMode}
                            accessibilityRole="button"
                            accessibilityState={{ selected: !!focusOn }}
                            accessibilityLabel={focusLabel}
                        >
                            <FocusIcon size={22} color={colors.inkSlate} />
                        </TouchableOpacity>
                    </Glass>
                ) : null}
                {hasPlay ? (
                    <View
                        style={[styles.playSlot, listenHidden && styles.playSlotHidden]}
                        pointerEvents={listenHidden ? 'none' : 'auto'}
                        importantForAccessibility={listenHidden ? 'no-hide-descendants' : 'auto'}
                    >
                        <TouchableOpacity
                            style={styles.playButton}
                            onPress={onListen}
                            disabled={listenHidden}
                            accessibilityRole="button"
                            accessibilityLabel={listenLabel}
                        >
                            <Feather name="play" size={18} color={colors.white} style={styles.playIcon} />
                        </TouchableOpacity>
                    </View>
                ) : null}
            </View>

            {preview ? (
                <View pointerEvents="none" style={[styles.preview, { left: SIDE + previewLeft, bottom: PAGE_SCRUBBER_HEIGHT + bottomInset + 10 }]}>
                    {preview.title ? <Text style={styles.previewTitle} numberOfLines={2}>{preview.title}</Text> : null}
                    <Text style={styles.previewText} numberOfLines={9}>{preview.text || ''}</Text>
                    <View style={styles.previewFooter}>
                        <Text style={styles.previewMeta} numberOfLines={1}>{preview.chapter || ''}</Text>
                        <Text style={styles.previewMeta}>{t('common.percent', { value: percent })}</Text>
                    </View>
                </View>
            ) : null}

            <Modal visible={Boolean(picker)} transparent animationType="fade" onRequestClose={() => setPicker(null)}>
                <Pressable style={styles.pickerBackdrop} onPress={() => setPicker(null)} accessibilityLabel={t('common.close')}>
                    <View style={[styles.picker, { marginBottom: PAGE_SCRUBBER_HEIGHT + bottomInset + 8 }]}>
                        {(picker || []).map((bookmark) => (
                            <TouchableOpacity
                                key={bookmark.id}
                                style={styles.pickerRow}
                                onPress={() => {
                                    setPicker(null);
                                    onSelectBookmark?.(bookmark);
                                }}
                                accessibilityRole="button"
                            >
                                <Text style={styles.pickerWhere}>{bookmark.where}</Text>
                                {bookmark.snippet ? (
                                    <Text style={styles.pickerSnippet} numberOfLines={2}>{bookmark.snippet}</Text>
                                ) : null}
                            </TouchableOpacity>
                        ))}
                    </View>
                </Pressable>
            </Modal>
        </View>
    );
};

// The line's height inside the glass: 2 thick, along its middle.
const TRACK_Y = 23;
// Where the line sits on screen, above the bottom inset: focus mode's
// FocusProgressLine draws its line in exactly this place.
export const PAGE_SCRUBBER_LINE = {
    bottom: PAGE_SCRUBBER_HEIGHT - PILL_TOP - TRACK_Y - 2,
    left: SIDE,
    right: PERCENT_WIDTH + FOCUS_GAP + FOCUS_SIZE + PLAY_GAP + PLAY_SIZE + PLAY_RIGHT,
};
const SAVED_DOT = 14;

const createStyles = (colors) => ({
    bar: {
        paddingTop: PILL_TOP,
    },
    row: {
        flexDirection: 'row',
        paddingHorizontal: EDGE,
    },
    pill: {
        flex: 1,
        height: PILL_HEIGHT,
        flexDirection: 'row',
        alignItems: 'stretch',
        paddingLeft: PILL_PAD,
    },
    trackArea: {
        flex: 1,
        position: 'relative',
    },
    track: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: TRACK_Y,
        height: 2,
        borderRadius: 1,
        backgroundColor: colors.readerHairline,
    },
    trackFill: {
        position: 'absolute',
        left: 0,
        top: TRACK_Y,
        height: 2,
        borderRadius: 1,
        backgroundColor: colors.readerBodyInk,
    },
    mark: {
        position: 'absolute',
        top: TRACK_Y - 3,
        width: 8,
        height: 8,
        borderRadius: 4,
        borderWidth: 1.5,
        borderColor: colors.borderStrong,
        backgroundColor: colors.readerPaper,
    },
    markPassed: {
        borderColor: colors.readerBodyInk,
    },
    thumb: {
        position: 'absolute',
        backgroundColor: colors.readerBodyInk,
    },
    // Away from the saved spot: where you are is a ring, the spot the dot.
    thumbAway: {
        borderWidth: 2,
        borderColor: colors.readerBodyInk,
        backgroundColor: colors.readerPaper,
    },
    savedDot: {
        position: 'absolute',
        width: SAVED_DOT,
        height: SAVED_DOT,
        borderRadius: SAVED_DOT / 2,
        borderWidth: 2,
        borderColor: colors.readerPaper,
        backgroundColor: colors.readerBodyInk,
        elevation: 2,
    },
    thumbDragging: {
        borderWidth: 6,
        borderColor: colors.readerPaper,
        backgroundColor: colors.readerBodyInk,
        elevation: 2,
    },
    percentButton: {
        width: PERCENT_WIDTH,
        alignItems: 'center',
        justifyContent: 'center',
    },
    percent: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textSecondary,
        fontVariant: ['tabular-nums'],
    },
    focusGlass: {
        width: FOCUS_SIZE,
        height: FOCUS_SIZE,
        marginLeft: FOCUS_GAP,
    },
    focusButton: {
        width: FOCUS_SIZE,
        height: FOCUS_SIZE,
        borderRadius: FOCUS_SIZE / 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    focusButtonOn: {
        backgroundColor: colors.glassTrack,
    },
    playSlot: {
        marginLeft: PLAY_GAP,
    },
    playSlotHidden: {
        opacity: 0,
    },
    playButton: {
        width: PLAY_SIZE,
        height: PLAY_SIZE,
        borderRadius: PLAY_SIZE / 2,
        backgroundColor: colors.inkSlate,
        alignItems: 'center',
        justifyContent: 'center',
    },
    // The triangle's weight sits left of its box: nudge it to look centred.
    playIcon: {
        marginLeft: 2,
    },
    bookmark: {
        position: 'absolute',
        top: 2,
        width: 24,
        height: 18,
        alignItems: 'center',
    },
    bookmarkIcon: {
        opacity: 0.75,
    },
    bookmarkCount: {
        position: 'absolute',
        left: 17,
        top: -3,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 10,
        color: colors.readerBodyInk,
    },
    preview: {
        position: 'absolute',
        width: PREVIEW_WIDTH,
        height: PREVIEW_HEIGHT,
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.readerHairline,
        backgroundColor: colors.readerPaper,
        elevation: 8,
        shadowColor: '#000',
        shadowOpacity: 0.12,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 8 },
    },
    previewTitle: {
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 13,
        lineHeight: 18,
        color: colors.readerBodyInk,
        marginBottom: 8,
    },
    previewText: {
        flex: 1,
        fontFamily: fontFamilies.serifRegular,
        fontSize: 11,
        lineHeight: 17,
        color: colors.readerBodyInk,
    },
    previewFooter: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: 8,
        marginTop: 6,
    },
    previewMeta: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 11,
        color: colors.readerMutedInk,
    },
    pickerBackdrop: {
        flex: 1,
        justifyContent: 'flex-end',
        paddingHorizontal: 16,
        backgroundColor: 'rgba(0,0,0,0.06)',
    },
    picker: {
        maxWidth: 300,
        padding: 6,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.readerHairline,
        backgroundColor: colors.readerPaper,
        elevation: 8,
    },
    pickerRow: {
        paddingHorizontal: 10,
        paddingVertical: 10,
        borderRadius: 10,
        gap: 3,
    },
    pickerWhere: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        color: colors.readerBodyInk,
    },
    pickerSnippet: {
        fontFamily: fontFamilies.serifRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.readerMutedInk,
    },
});

export default memo(PageScrubber);
