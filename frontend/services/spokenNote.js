// Chinese and Japanese run on without a space between sentences.
const NO_SPACE_AFTER = /[\s\u3000-\u30FF\u3400-\u9FFF\uFF00-\uFFEF(\u201C\u2018]$/;

/** A note with what was just said after what was already written. */
export const withSpoken = (written, spoken) => {
    const before = String(written || '');
    const said = String(spoken || '').trim();
    if (!said) return before;
    return before && !NO_SPACE_AFTER.test(before) ? `${before} ${said}` : `${before}${said}`;
};
