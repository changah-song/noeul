// The sense a tapped word has in its sentence (backend /sense_in_context/).
//
// The lookup panel shows the dictionary's first sense at once. In the
// background it asks the server which of the word's senses the sentence
// means; when that is not the one shown, the panel puts it first, labelled
// "in this sentence", with the dictionary's first sense under it. One request
// per (book language, interface language, word, sentence); the server caches
// the answer too.

const clean = (value) => {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    return trimmed === 'N/A' || trimmed === 'Unknown' ? '' : trimmed;
};

// The first sense of an English definition, cut to its first clause: what the
// panel shows when a word has no short equivalent in the learner's language.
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

const CONTEXT_BOOK_LANGUAGES = new Set(['ko', 'zh', 'en']);

/** The cache key for a word in its sentence, or null when there's nothing to ask. */
export const contextSenseKey = ({ bookLanguage, interfaceLanguage, word, sentence }) => {
    const cleanWord = clean(word);
    const cleanSentence = clean(sentence);
    if (!CONTEXT_BOOK_LANGUAGES.has(bookLanguage) || !cleanWord || !cleanSentence) return null;
    return `${bookLanguage}|${interfaceLanguage}|${cleanWord}|${cleanSentence}`;
};

/**
 * contextSenseRequest — the /sense_in_context/ body, or null. English sends
 * the shown entry's part of speech and equivalents so the server knows which
 * entry the panel shows first (bank: 은행, not 둑); Chinese its script.
 */
export const contextSenseRequest = ({ bookLanguage, interfaceLanguage, word, sentence, entry, script }) => {
    if (!contextSenseKey({ bookLanguage, interfaceLanguage, word, sentence })) return null;
    const body = {
        word: clean(word),
        sentence: clean(sentence),
        language: interfaceLanguage,
        book_language: bookLanguage,
    };
    if (bookLanguage === 'en') {
        const pos = clean(entry?.pos);
        const gloss = clean(entry?.gloss);
        if (pos) body.pos = pos;
        if (gloss) body.gloss = gloss;
    }
    if (bookLanguage === 'zh' && script) body.script = script;
    return body;
};

/**
 * shownMeaning — the meaning the panel shows first for an entry: Korean the
 * definition, English the equivalents or the first sense's first clause,
 * Chinese the first of the numbered senses.
 */
export const shownMeaning = (bookLanguage, { definition, gloss } = {}) => {
    if (bookLanguage === 'en') return clean(gloss) || shortEnglishSense(definition);
    if (bookLanguage === 'zh') return clean(String(definition || '').split(/\s*;\s*/)[0]);
    return clean(definition);
};

/**
 * contextSenseDisplay — what the panel shows for the sense the sentence
 * means: { meaning, detail }, or null. Korean: the sense and its hanja.
 * Chinese: the sense and its reading. English: another entry's equivalents
 * (둑) with the sense itself as the detail, else the sense's first clause.
 */
export const contextSenseDisplay = (bookLanguage, sense) => {
    if (!sense || typeof sense !== 'object') return null;
    if (bookLanguage === 'ko') {
        const meaning = clean(sense.transWord);
        return meaning ? { meaning, detail: clean(sense.origin) } : null;
    }
    if (bookLanguage === 'zh') {
        const meaning = clean(sense.definition) || clean(sense.english);
        return meaning ? { meaning, detail: clean(sense.pinyin) } : null;
    }
    const definition = clean(sense.definition);
    const gloss = clean(sense.gloss);
    if (gloss) return { meaning: gloss, detail: definition };
    const meaning = shortEnglishSense(definition || clean(sense.english));
    return meaning ? { meaning, detail: '' } : null;
};

const bare = (value) => String(value || '').replace(/[\s.,;:!?…()'"“”‘’·-]+/g, '').toLowerCase();

/** Whether the picked sense says what the panel already shows first. */
export const sameMeaning = (a, b) => Boolean(bare(a)) && bare(a) === bare(b);
