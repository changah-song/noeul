// A short English sense for the lookup panel (and Learn): the first sense of
// an English definition, cut to its first clause, for a word with no short
// equivalent in the learner's language.

const SHORT_SENSE_MAX = 60;
export const shortEnglishSense = (definition) => {
    const first = String(definition || '').split('\n').map((line) => line.trim()).find(Boolean) || '';
    // A dropped parenthesis leaves no space before the punctuation after it
    // ("A branch office (of a bank)." → "A branch office.").
    const clause = first.split(/[;；]/)[0]
        .replace(/\s*\([^)]*\)\s*/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/\s+([.,:!?])/g, '$1')
        .trim();
    if (clause.length <= SHORT_SENSE_MAX) return clause;
    const cut = clause.slice(0, SHORT_SENSE_MAX);
    const lastBreak = Math.max(cut.lastIndexOf(','), cut.lastIndexOf('，'), cut.lastIndexOf(' '));
    return `${(lastBreak > 20 ? cut.slice(0, lastBreak) : cut).trim()}…`;
};
