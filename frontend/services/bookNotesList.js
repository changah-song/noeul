// What the reader left in a book (highlights, notes on them, bookmarks and
// notes to self) as one list in reading order.

// A block's place in its file: its id ends in its number.
const blockNumber = (blockId) => {
    const match = /(\d+)\D*$/.exec(String(blockId || ''));
    return match ? Number(match[1]) : 0;
};

const byPlace = (a, b) => (
    a.spineIndex - b.spineIndex
    || a.block - b.block
    || a.offset - b.offset
    || (a.progress ?? 0) - (b.progress ?? 0)
);

const progressOf = (row) => (typeof row.progress === 'number' ? row.progress : null);

/**
 * `snippetFor(bookmark)`: the first words of a bookmarked page, when known.
 * Items: { key, kind: 'highlight' | 'bookmark' | 'note', id, color, text,
 * note, chapterLabel, progress, spineIndex, source }.
 */
export const bookNotesList = ({ highlights = [], bookmarks = [], notes = [], snippetFor } = {}) => {
    const placed = [
        ...highlights.map((row) => ({
            key: `h:${row.id}`,
            kind: 'highlight',
            id: row.id,
            color: row.color,
            text: row.text,
            note: row.note || '',
            chapterLabel: row.chapterLabel || '',
            progress: progressOf(row),
            spineIndex: row.spineIndex,
            block: blockNumber(row.blockId),
            offset: row.startOffset ?? 0,
            source: row,
        })),
        ...bookmarks.filter((row) => Number.isInteger(row?.spineIndex)).map((row) => ({
            key: `b:${row.id}`,
            kind: 'bookmark',
            id: row.id,
            color: null,
            text: snippetFor?.(row) || '',
            note: '',
            chapterLabel: row.chapterLabel || '',
            progress: progressOf(row),
            spineIndex: row.spineIndex,
            block: blockNumber(row.firstBlockId),
            offset: -1,
            source: row,
        })),
    ].sort(byPlace);

    // A note to self only knows how far through the book it was written: it
    // goes after the last thing at or before that point.
    notes.forEach((row) => {
        const item = {
            key: `n:${row.id}`,
            kind: 'note',
            id: row.id,
            color: null,
            text: '',
            note: row.note || '',
            chapterLabel: row.chapterLabel || '',
            progress: progressOf(row),
            spineIndex: null,
            source: row,
        };
        let index = placed.length;
        while (index > 0 && (placed[index - 1].progress ?? 0) > (item.progress ?? 1)) index -= 1;
        placed.splice(index, 0, item);
    });
    return placed;
};

export const NOTE_FILTERS = {
    all: () => true,
    yellow: (item) => item.kind === 'highlight' && item.color === 'yellow',
    green: (item) => item.kind === 'highlight' && item.color === 'green',
    blue: (item) => item.kind === 'highlight' && item.color === 'blue',
    purple: (item) => item.kind === 'highlight' && item.color === 'purple',
    pink: (item) => item.kind === 'highlight' && item.color === 'pink',
    note: (item) => Boolean(item.note),
    bookmark: (item) => item.kind === 'bookmark',
};

/** The filters worth showing, with how many each has. */
export const noteFilterCounts = (items) => Object.keys(NOTE_FILTERS)
    .map((key) => ({ key, count: items.filter(NOTE_FILTERS[key]).length }))
    .filter(({ key, count }) => key === 'all' || count > 0);

/** Rows for the list: a heading wherever the chapter changes, then its items. */
export const noteRows = (items, filter = 'all') => {
    const rows = [];
    let chapter = null;
    items.filter(NOTE_FILTERS[filter] ?? NOTE_FILTERS.all).forEach((item) => {
        if (rows.length === 0 || item.chapterLabel !== chapter) {
            chapter = item.chapterLabel;
            rows.push({ key: `chapter:${item.key}`, kind: 'chapter', title: chapter });
        }
        rows.push(item);
    });
    return rows;
};

/**
 * What each entry of the contents holds: { [index]: { colors, bookmarked,
 * noted } }, `indexForSpine` standing in for an item whose chapter name is
 * not in the contents.
 */
export const contentsMarks = (entries, items, indexForSpine = () => -1) => {
    const marks = {};
    items.forEach((item) => {
        const named = [];
        entries.forEach((entry, index) => {
            if (item.chapterLabel && String(entry?.title || entry?.label || '').trim() === item.chapterLabel) named.push(index);
        });
        const index = named.find((candidate) => entries[candidate].spineIndex === item.spineIndex)
            ?? named[0]
            ?? (Number.isInteger(item.spineIndex) ? indexForSpine(item.spineIndex) : -1);
        if (index < 0) return;
        const mark = marks[index] ?? (marks[index] = { colors: [], bookmarked: false, noted: false });
        if (item.color && !mark.colors.includes(item.color)) mark.colors.push(item.color);
        if (item.kind === 'bookmark') mark.bookmarked = true;
        if (item.kind === 'note') mark.noted = true;
    });
    return marks;
};
