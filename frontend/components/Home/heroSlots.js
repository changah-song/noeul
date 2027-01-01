/**
 * heroSlots — the covers in Home's carousel, in order: today's article, the
 * reader's own book, and a classic. The classic is today's retold episode where
 * there are retold classics (Chinese), otherwise a free book near their level
 * (`classicBook`): Korean has articles only, and other languages and guests have
 * no daily reads (`reads` null).
 *
 * `readCover(kind)` gives the cover of a daily read, made or not.
 */
const heroSlots = ({ reads, ownBook, classicBook, readCover }) => {
    const readSlot = (kind) => ({ kind, book: readCover(kind) });
    const slots = [readSlot('article')];
    if (ownBook) slots.push({ kind: 'book', book: ownBook });
    if (reads?.selectedBook) slots.push(readSlot('classic'));
    else if (classicBook) slots.push({ kind: 'classic', book: classicBook });
    return slots;
};

// Whether today's read of `kind` has been read to the end, or its classic has no
// episodes left. Never for a free classic or where there are no daily reads.
export const isReadDone = ({ kind, reads, isReadingFinished }) => {
    const read = reads?.[kind];
    if (!read || (kind === 'classic' && !reads.selectedBook)) return false;
    if (read.reading) return isReadingFinished(read.reading.uri);
    return kind === 'classic' && Boolean(reads.allRead);
};

export default heroSlots;
