// Learned words by the month they were learned, newest first, for Profile's
// learned list, and how many of them came this month (the "Learned" count's
// "+12 this month"). A word's learned time is when its level turned
// 'learned' (Database.getLearnedWords: learnedAt). Months are the phone's
// local calendar months.

const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

const learnedDate = (word) => {
    if (!word?.learnedAt) return null;
    const date = new Date(word.learnedAt);
    return Number.isFinite(date.getTime()) ? date : null;
};

/**
 * [{ key: 'YYYY-MM', month: Date (its first day), current: bool, words }],
 * newest month first, each month's words in the order given. Words with no
 * learned time go last, under key null.
 */
export const learnedByMonth = (words = [], now = new Date()) => {
    const currentKey = monthKey(now);
    const groups = new Map();
    let undated = null;
    (words || []).forEach((word) => {
        const date = learnedDate(word);
        if (!date) {
            if (!undated) undated = { key: null, month: null, current: false, words: [] };
            undated.words.push(word);
            return;
        }
        const key = monthKey(date);
        if (!groups.has(key)) {
            groups.set(key, {
                key,
                month: new Date(date.getFullYear(), date.getMonth(), 1),
                current: key === currentKey,
                words: [],
            });
        }
        groups.get(key).words.push(word);
    });
    const dated = [...groups.values()].sort((a, b) => (a.key < b.key ? 1 : -1));
    return undated ? [...dated, undated] : dated;
};

/** How many of `words` were learned in `now`'s month. */
export const learnedThisMonth = (words = [], now = new Date()) => {
    const currentKey = monthKey(now);
    return (words || []).filter((word) => {
        const date = learnedDate(word);
        return date && monthKey(date) === currentKey;
    }).length;
};
