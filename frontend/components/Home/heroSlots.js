/**
 * heroSlots — the covers in Home's carousel, in order: today's article, the
 * reader's own book, and a retold classic's episode. Books are only ever in the
 * middle one: where there is no article or classic yet (Korean has articles
 * only, other languages neither), its cover says so.
 *
 * `readCover(kind)` gives the cover of a daily read, made or not.
 */
const heroSlots = ({ ownBook, readCover }) => [
    { kind: 'article', book: readCover('article') },
    ...(ownBook ? [{ kind: 'book', book: ownBook }] : []),
    { kind: 'classic', book: readCover('classic') },
];

// Whether today's read of `kind` has been read to the end, or its classic has no
// episodes left. Never where there are no daily reads.
export const isReadDone = ({ kind, reads, isReadingFinished }) => {
    const read = reads?.[kind];
    if (!read || (kind === 'classic' && !reads.selectedBook)) return false;
    if (read.reading) return isReadingFinished(read.reading.uri);
    return kind === 'classic' && Boolean(reads.allRead);
};

// Whether the article or classic can be read today and hasn't been, picked or not.
export const isReadWaiting = ({ kind, reads, isReadingFinished }) => Boolean(
    reads?.[kind] && ['on', 'signIn'].includes(reads.access)
) && !isReadDone({ kind, reads, isReadingFinished });

export default heroSlots;
