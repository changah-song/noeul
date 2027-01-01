// The reader's highlights as rows: one row per paragraph of a selection, kept
// by the positions the native selection reported.

/** A selection's ranges as one per paragraph (a page turn or a line can split one). */
export const mergedRanges = (selection) => {
    const spineIndex = selection?.spineIndex;
    const source = Array.isArray(selection?.ranges) && selection.ranges.length > 0
        ? selection.ranges
        : [{
            blockId: selection?.blockId,
            sourceStartOffset: selection?.start,
            sourceEndOffset: selection?.end,
            text: selection?.text,
        }];
    const merged = [];
    source.forEach((range) => {
        const start = range?.sourceStartOffset;
        const end = range?.sourceEndOffset;
        if (!Number.isInteger(spineIndex) || !range?.blockId || !Number.isInteger(start) || !Number.isInteger(end) || end <= start) {
            return;
        }
        const text = typeof range.text === 'string' ? range.text : '';
        const before = merged.find((item) => item.blockId === range.blockId);
        if (before) {
            before.text = start >= before.startOffset ? `${before.text}${text}` : `${text}${before.text}`;
            before.startOffset = Math.min(before.startOffset, start);
            before.endOffset = Math.max(before.endOffset, end);
            return;
        }
        merged.push({ spineIndex, blockId: range.blockId, startOffset: start, endOffset: end, text });
    });
    // A build that sends no text per range.
    if (merged.length === 1 && !merged[0].text.trim()) merged[0].text = selection?.text || '';
    return merged;
};

const sameBlock = (highlight, range) => (
    highlight.spineIndex === range.spineIndex && highlight.blockId === range.blockId
);

/**
 * The highlights a selection is exactly (holding a highlighted word selects
 * its whole highlight), or [] when any part of it is not one.
 */
export const highlightsForRanges = (highlights, ranges) => {
    const found = ranges.map((range) => highlights.find((highlight) => (
        sameBlock(highlight, range)
        && highlight.startOffset === range.startOffset
        && highlight.endOffset === range.endOffset
    )));
    return found.length > 0 && found.every(Boolean) ? found : [];
};

/** Highlights a new one lies over whole, which it takes the place of. One with a note stays. */
export const coveredHighlights = (highlights, ranges) => highlights.filter((highlight) => (
    !highlight.note && ranges.some((range) => (
        sameBlock(highlight, range)
        && highlight.startOffset >= range.startOffset
        && highlight.endOffset <= range.endOffset
    ))
));
