import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    deleteBookHighlight,
    getBookHighlights,
    insertBookHighlight,
    restoreBookMark,
    updateBookHighlightColor,
    updateBookHighlightNote,
} from '../services/Database';
import { coveredHighlights } from '../services/bookHighlights';
import { highlightColorKey, nativeHighlightFill } from '../components/Read/highlightColors';

/**
 * useBookHighlights — the open book's highlights and the notes on them.
 * `forReader` is what the native reader draws. Each change is written first
 * and shown once it is stored; the promises reject when it couldn't be.
 */
export default function useBookHighlights({ ownerId, language, bookUri, mode }) {
    const [highlights, setHighlights] = useState([]);
    // { [id]: n } — a new number makes that highlight light up once.
    const [flashes, setFlashes] = useState({});
    const scopeRef = useRef('');
    const scope = `${ownerId}|${language}|${bookUri}`;
    scopeRef.current = scope;

    const reload = useCallback(async () => {
        if (!bookUri) {
            setHighlights([]);
            return;
        }
        const rows = await getBookHighlights(bookUri, { ownerId, language });
        // Another book was opened meanwhile.
        if (scopeRef.current !== scope) return;
        setHighlights(rows.map((row) => ({ ...row, color: highlightColorKey(row.color) })));
    }, [bookUri, language, ownerId, scope]);

    useEffect(() => {
        setHighlights([]);
        setFlashes({});
        reload().catch((error) => console.warn('[Read] Failed to load highlights:', error?.message ?? error));
    }, [reload]);

    // `note` goes on the first paragraph's row.
    const add = useCallback(async (ranges, { color, note = null, chapterLabel = null, progress = null }) => {
        const covered = coveredHighlights(highlights, ranges);
        const added = [];
        for (const [index, range] of ranges.entries()) {
            const row = await insertBookHighlight({
                ownerId,
                language,
                bookUri,
                ...range,
                color,
                note: index === 0 ? note : null,
                chapterLabel,
                progress,
            });
            if (row) added.push(row);
        }
        if (added.length > 0) {
            await Promise.all(covered.map((row) => deleteBookHighlight(row.id, { ownerId })));
        }
        await reload();
        return added;
    }, [bookUri, highlights, language, ownerId, reload]);

    const recolor = useCallback(async (ids, color) => {
        await Promise.all(ids.map((id) => updateBookHighlightColor(id, color, { ownerId })));
        await reload();
    }, [ownerId, reload]);

    const setNote = useCallback(async (id, note) => {
        await updateBookHighlightNote(id, note, { ownerId });
        await reload();
    }, [ownerId, reload]);

    const remove = useCallback(async (ids) => {
        await Promise.all(ids.map((id) => deleteBookHighlight(id, { ownerId })));
        await reload();
    }, [ownerId, reload]);

    const restore = useCallback(async (ids) => {
        await Promise.all(ids.map((id) => restoreBookMark('book_highlights', id, { ownerId })));
        await reload();
    }, [ownerId, reload]);

    const flash = useCallback((id) => {
        setFlashes((current) => ({ ...current, [id]: (current[id] || 0) + 1 }));
    }, []);

    const forReader = useMemo(() => highlights.map((row) => ({
        id: row.id,
        spineIndex: row.spineIndex,
        blockId: row.blockId,
        sourceStartOffset: row.startOffset,
        sourceEndOffset: row.endOffset,
        color: nativeHighlightFill(row.color, mode),
        noteId: row.note ? row.id : null,
        flash: flashes[row.id] || 0,
    })), [flashes, highlights, mode]);

    return useMemo(
        () => ({ highlights, forReader, add, recolor, setNote, remove, restore, flash }),
        [add, flash, forReader, highlights, recolor, remove, restore, setNote]
    );
}
