// Pinyin tones as quiet colours, so a tone reads at a glance even when its
// mark is small: 1 brick, 2 ochre, 3 green, 4 slate, neutral grey.

const TONE_MARKS = {
    '̄': 1, // ā
    '́': 2, // á
    '̌': 3, // ǎ
    '̀': 4, // à
};

const TONE_NUMBER_RE = /[1-5]$/;

// The tone of one syllable: 1-4, 0 for the neutral tone, null when the
// syllable carries no tone at all (letters with no mark or number).
export const syllableTone = (syllable) => {
    const text = String(syllable ?? '').trim();
    if (!/[a-zü]/i.test(text.normalize('NFD'))) return null;
    const number = text.match(TONE_NUMBER_RE);
    if (number) return Number(number[0]) === 5 ? 0 : Number(number[0]);
    for (const ch of text.normalize('NFD')) {
        if (TONE_MARKS[ch]) return TONE_MARKS[ch];
    }
    return 0;
};

// "nǚ'ér de" → [{text:'nǚ',tone:3},{text:"'"},{text:'ér',tone:2},{text:' '},{text:'de',tone:0}]
// Separators (spaces, apostrophes, punctuation) carry no tone. Syllables are
// split at those separators (the dictionary spaces them); run-together pinyin
// takes its first mark's colour. When nothing in the text has a tone mark or
// number, it returns null: plain pinyin, such as a guess with its tones
// covered, must not be coloured as all neutral. Plain character classes, not
// \p{L}: older Hermes builds lack property escapes.
export const pinyinToneSegments = (pinyin) => {
    const text = String(pinyin ?? '');
    if (!text) return null;
    const parts = text.match(/[A-Za-z\u00C0-\u024F\u0300-\u036F]+[1-5]?|[^A-Za-z\u00C0-\u024F\u0300-\u036F]+/g) || [];
    const segments = parts.map((part) => {
        const tone = /[A-Za-z\u00C0-\u024F]/.test(part) ? syllableTone(part) : null;
        return tone === null ? { text: part } : { text: part, tone };
    });
    return segments.some((segment) => segment.tone > 0) ? segments : null;
};

const TONE_COLORS = {
    light: { 1: '#b0524c', 2: '#b7862e', 3: '#4f7d5c', 4: '#4d6a9c', 0: '#8a8580' },
    dark: { 1: '#d48a83', 2: '#d4ad66', 3: '#86b394', 4: '#8ea6cf', 0: '#9a958f' },
};

export const toneColor = (tone, isDarkMode = false) => {
    const set = isDarkMode ? TONE_COLORS.dark : TONE_COLORS.light;
    return set[tone] ?? null;
};
