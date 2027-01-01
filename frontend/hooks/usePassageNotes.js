import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { DEFAULT_HIGHLIGHT_COLOR, highlightColorKey } from '../components/Read/highlightColors';
import { MOTION } from '../components/ui/motion';
import { highlightsForRanges, mergedRanges } from '../services/bookHighlights';
import { tapCommit, tapSelect, tapUndo } from '../services/haptics';
import { showMessage } from '../services/messageBar';
import useReduceMotion from './useReduceMotion';
import { useTranslation } from './useTranslation';

const LAST_COLOR_KEY = 'lastHighlightColor';
// Between the passage and the note being written on it.
const PASSAGE_GAP = 18;

/**
 * usePassageNotes — what the hold menu, the note editor and the note card do
 * to the open book's highlights (`marks`, from useBookHighlights).
 * `selection` is the held text; `dismiss` lets go of it. The note being
 * written (`draft`) and the one being read (`card`) are the reader's state.
 * `lift` moves the page so the passage stays in view above the editor.
 */
export default function usePassageNotes({
    marks,
    selection,
    dismiss,
    draft,
    setDraft,
    card,
    setCard,
    chapterLabel = null,
    progress = null,
    topInset = 0,
}) {
    const { t } = useTranslation();
    const reduceMotion = useReduceMotion();
    const [lastColor, setLastColor] = useState(DEFAULT_HIGHLIGHT_COLOR);
    useEffect(() => {
        AsyncStorage.getItem(LAST_COLOR_KEY)
            .then((stored) => { if (stored) setLastColor(highlightColorKey(stored)); })
            .catch(() => {});
    }, []);
    const rememberColor = (color) => {
        setLastColor(color);
        AsyncStorage.setItem(LAST_COLOR_KEY, color).catch(() => {});
    };

    const ranges = useMemo(() => mergedRanges(selection), [selection]);
    const held = useMemo(() => highlightsForRanges(marks.highlights, ranges), [marks.highlights, ranges]);
    const place = { chapterLabel, progress };
    const failed = (error) => {
        console.warn('[Read] Keeping the passage failed:', error?.message ?? error);
        showMessage({ text: t('highlight.failed') });
    };

    const pickColor = (color) => {
        tapCommit();
        rememberColor(color);
        const work = held.length > 0
            ? marks.recolor(held.map((row) => row.id), color)
            : marks.add(ranges, { ...place, color });
        // The colour runs in as the selection goes.
        dismiss();
        work.catch(failed);
    };

    const removeHighlights = useCallback((rows) => {
        const ids = rows.map((row) => row.id);
        tapUndo();
        marks.remove(ids)
            .then(() => showMessage({
                text: t(rows.some((row) => row.note) ? 'highlight.removedWithNote' : 'highlight.removed'),
                actionLabel: t('common.undo'),
                onAction: () => marks.restore(ids).catch(() => showMessage({ text: t('highlight.failed') })),
            }))
            .catch(() => showMessage({ text: t('highlight.failed') }));
    }, [marks, t]);
    const removeHeld = () => {
        dismiss();
        removeHighlights(held);
    };

    const copy = () => {
        Clipboard.setStringAsync(selection?.text || '')
            .then(() => {
                tapSelect();
                showMessage({ text: t('lookup.copied') });
            })
            .catch(() => showMessage({ text: t('highlight.copyFailed') }));
        dismiss();
    };

    const writeNote = () => {
        setDraft({
            // On one line, also when it runs over several paragraphs.
            quote: (held[0]?.text || selection?.text || '').replace(/\s+/g, ' ').trim(),
            note: held[0]?.note || '',
            color: held[0]?.color || lastColor,
            box: selection?.box ?? null,
            ids: held.map((row) => row.id),
            ranges,
        });
    };

    const openCard = (event = {}) => {
        const row = marks.highlights.find((item) => item.id === event.id);
        if (row?.note) setCard({ row, box: event.box ?? null });
    };
    const editCard = () => {
        if (!card) return;
        const { row, box } = card;
        setCard(null);
        setDraft({ quote: row.text, note: row.note || '', color: row.color, box, ids: [row.id], ranges: [] });
    };

    const finishNote = ({ note, color }) => {
        const written = draft;
        setDraft(null);
        dismiss();
        if (!written) return;
        const work = async () => {
            if (written.ids.length > 0) {
                if (color !== written.color) {
                    rememberColor(color);
                    await marks.recolor(written.ids, color);
                }
                if (note !== written.note) await marks.setNote(written.ids[0], note);
                return;
            }
            if (!note) return;
            tapCommit();
            rememberColor(color);
            await marks.add(written.ranges, { ...place, color, note });
        };
        work().catch(failed);
    };

    // The page slides up just enough for the passage to end above the editor.
    const lift = useRef(new Animated.Value(0)).current;
    const moveTo = useCallback((toValue) => {
        Animated.timing(lift, {
            toValue,
            duration: reduceMotion ? 0 : MOTION.standard,
            easing: MOTION.easing,
            useNativeDriver: true,
        }).start();
    }, [lift, reduceMotion]);
    const box = draft?.box ?? null;
    const keepPassageAbove = useCallback((editorTop) => {
        if (!box) return;
        const needed = box.y + box.height + PASSAGE_GAP - editorTop;
        // A long passage keeps its first lines in view.
        const room = Math.max(0, box.y - topInset - PASSAGE_GAP);
        moveTo(-Math.max(0, Math.min(needed, room)));
    }, [box, moveTo, topInset]);
    useEffect(() => {
        if (!box) moveTo(0);
    }, [box, moveTo]);

    return {
        canMark: ranges.length > 0,
        heldColor: held[0]?.color ?? null,
        heldHasNote: Boolean(held[0]?.note),
        pickColor,
        removeHeld,
        removeHighlights,
        copy,
        writeNote,
        openCard,
        editCard,
        finishNote,
        lift,
        keepPassageAbove,
    };
}
