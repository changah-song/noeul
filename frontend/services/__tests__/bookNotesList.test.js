import { bookNotesList, contentsMarks, noteFilterCounts, noteRows } from '../bookNotesList';
import { coveredHighlights, highlightsForRanges, mergedRanges } from '../bookHighlights';
import { withSpoken } from '../spokenNote';
import { holdMenuPlace } from '../../components/Read/holdMenuPlace';
import { highlightColorKey, nativeHighlightFill } from '../../components/Read/highlightColors';

const highlight = (id, spineIndex, block, startOffset, extra = {}) => ({
    id, spineIndex, blockId: `p-${block}`, startOffset, endOffset: startOffset + 10, text: id, color: 'yellow', chapterLabel: `Chapter ${spineIndex + 1}`, progress: spineIndex / 10, ...extra,
});

describe('bookNotesList', () => {
    // As the database hands them over: by offset within a file, not by paragraph.
    const items = bookNotesList({
        highlights: [
            highlight('late', 1, 12, 0),
            highlight('early', 1, 3, 40, { color: 'blue', note: 'why?' }),
            highlight('first', 0, 8, 0),
        ],
        bookmarks: [{ id: 'mark', spineIndex: 1, pageIndex: 2, firstBlockId: 'p-9', chapterLabel: 'Chapter 2', progress: 0.15 }],
        notes: [{ id: 'self', note: 'come back', chapterLabel: 'Chapter 1', progress: 0.05 }],
        snippetFor: () => 'The page begins',
    });

    it('puts everything in reading order', () => {
        expect(items.map((item) => item.id)).toEqual(['first', 'self', 'early', 'mark', 'late']);
        expect(items[3].text).toBe('The page begins');
    });

    it('counts only the filters that have something', () => {
        expect(noteFilterCounts(items)).toEqual([
            { key: 'all', count: 5 },
            { key: 'yellow', count: 2 },
            { key: 'blue', count: 1 },
            { key: 'note', count: 2 },
            { key: 'bookmark', count: 1 },
        ]);
    });

    it('heads each chapter once, and only those left by the filter', () => {
        expect(noteRows(items).filter((row) => row.kind === 'chapter').map((row) => row.title)).toEqual(['Chapter 1', 'Chapter 2']);
        expect(noteRows(items, 'bookmark').map((row) => row.title ?? row.id)).toEqual(['Chapter 2', 'mark']);
        expect(noteRows([])).toEqual([]);
    });

    it('marks the chapters of the contents that hold something', () => {
        const entries = [
            { title: 'Chapter 1', spineIndex: 0 },
            { title: 'Chapter 2', spineIndex: 1 },
            { title: 'Chapter 3', spineIndex: 2 },
        ];
        const stray = { ...items[0], chapterLabel: 'gone', spineIndex: 2, color: 'green' };
        const marks = contentsMarks(entries, [...items, stray], (spine) => spine);
        expect(marks[0]).toEqual({ colors: ['yellow'], bookmarked: false, noted: true });
        expect(marks[1]).toEqual({ colors: ['blue', 'yellow'], bookmarked: true, noted: false });
        expect(marks[2].colors).toEqual(['green']);
    });
});

describe('a held selection', () => {
    const selection = {
        spineIndex: 2,
        text: 'one two three',
        ranges: [
            { blockId: 'a', sourceStartOffset: 5, sourceEndOffset: 9, text: 'one ' },
            { blockId: 'a', sourceStartOffset: 9, sourceEndOffset: 12, text: 'two' },
            { blockId: 'b', sourceStartOffset: 0, sourceEndOffset: 5, text: 'three' },
        ],
    };
    const ranges = mergedRanges(selection);

    it('is one range a paragraph', () => {
        expect(ranges).toEqual([
            { spineIndex: 2, blockId: 'a', startOffset: 5, endOffset: 12, text: 'one two' },
            { spineIndex: 2, blockId: 'b', startOffset: 0, endOffset: 5, text: 'three' },
        ]);
        expect(mergedRanges(null)).toEqual([]);
        expect(mergedRanges({ spineIndex: 0, blockId: 'a', start: 1, end: 4, text: 'abc' })).toEqual([
            { spineIndex: 0, blockId: 'a', startOffset: 1, endOffset: 4, text: 'abc' },
        ]);
    });

    it('is a highlight only when it is exactly one', () => {
        const a = { id: 1, spineIndex: 2, blockId: 'a', startOffset: 5, endOffset: 12 };
        const b = { id: 2, spineIndex: 2, blockId: 'b', startOffset: 0, endOffset: 5 };
        expect(highlightsForRanges([a, b], ranges)).toEqual([a, b]);
        expect(highlightsForRanges([a], ranges)).toEqual([]);
        expect(highlightsForRanges([a, b], [])).toEqual([]);
    });

    it('takes the place of plain highlights it covers, never of a note', () => {
        const inside = { id: 1, spineIndex: 2, blockId: 'a', startOffset: 6, endOffset: 8 };
        const noted = { ...inside, id: 2, note: 'keep' };
        const across = { ...inside, id: 3, endOffset: 20 };
        expect(coveredHighlights([inside, noted, across], ranges)).toEqual([inside]);
    });
});

describe('withSpoken', () => {
    it('adds what was said after what was written', () => {
        expect(withSpoken('', ' hello ')).toBe('hello');
        expect(withSpoken('I think', 'she is sad')).toBe('I think she is sad');
        expect(withSpoken('one\n', 'two')).toBe('one\ntwo');
        expect(withSpoken('我觉得。', '她很难过')).toBe('我觉得。她很难过');
        expect(withSpoken('written', '')).toBe('written');
    });
});

describe('holdMenuPlace', () => {
    const frame = { x: 0, y: 0, width: 360, height: 780 };
    const at = (box, extra) => holdMenuPlace({ frame, box, width: 300, height: 52, topInset: 90, ...extra });

    it('sits above the selection, inside the screen', () => {
        expect(at({ x: 300, y: 400, width: 40, height: 30 })).toMatchObject({ top: 336, left: 52 });
    });
    it('goes below when the header is in the way, and over a selection that fills the page', () => {
        expect(at({ x: 20, y: 100, width: 300, height: 30 }).top).toBe(152);
        const over = at({ x: 20, y: 95, width: 300, height: 660 }).top;
        expect(over).toBeGreaterThan(98);
        expect(over).toBeLessThan(720);
    });
    it('grows out of the lens', () => {
        const place = at({ x: 100, y: 400, width: 100, height: 30 }, { lens: { x: 112, y: 320, width: 176, height: 60 } });
        expect(place.from).toEqual({ x: 200 - (place.left + 150), y: 350 - (place.top + 26) });
    });
});

describe('highlight colors', () => {
    it('gives the older colors a near one and the native reader its alpha first', () => {
        expect(highlightColorKey('orange')).toBe('yellow');
        expect(highlightColorKey('pink')).toBe('pink');
        expect(highlightColorKey('purple')).toBe('purple');
        expect(highlightColorKey(null)).toBe('yellow');
        expect(nativeHighlightFill('blue', 'sepia')).toBe('#606fabf0');
    });
});
