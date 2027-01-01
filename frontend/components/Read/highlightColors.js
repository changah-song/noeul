// The reader's own highlight colors. `fill` is drawn behind the text
// (translucent, so the ink shows through); `swatch` is the solid dot in the
// menu and the lists. Both as #RRGGBB(AA).
export const HIGHLIGHT_COLORS = [
    {
        key: 'yellow',
        fill: { light: '#ffcf4066', sepia: '#ffc42e80', dark: '#b88a1266' },
        swatch: { light: '#f5c33b', sepia: '#f5c33b', dark: '#d6a62a' },
    },
    {
        key: 'green',
        fill: { light: '#86d96b5c', sepia: '#7fce6470', dark: '#3f8f3a6b' },
        swatch: { light: '#6cc35a', sepia: '#6cc35a', dark: '#5cae52' },
    },
    {
        key: 'blue',
        fill: { light: '#74b4ff5c', sepia: '#6fabf060', dark: '#2f6fb070' },
        swatch: { light: '#5ba4f5', sepia: '#5ba4f5', dark: '#4b8fd6' },
    },
    {
        key: 'purple',
        fill: { light: '#b18cff57', sepia: '#a982f060', dark: '#7d5cc475' },
        swatch: { light: '#a47cf0', sepia: '#a47cf0', dark: '#9370d8' },
    },
    {
        key: 'pink',
        fill: { light: '#ff8fbc5c', sepia: '#ff7fae66', dark: '#b04a7a75' },
        swatch: { light: '#f27aa9', sepia: '#f27aa9', dark: '#d9669a' },
    },
];

export const DEFAULT_HIGHLIGHT_COLOR = 'yellow';

// An earlier version also had orange; a highlight made in it takes the nearest.
const OLDER_COLORS = { orange: 'yellow' };

export const highlightColorKey = (key) => {
    const known = OLDER_COLORS[key] || key;
    return HIGHLIGHT_COLORS.some((color) => color.key === known) ? known : DEFAULT_HIGHLIGHT_COLOR;
};

const colorFor = (key) => HIGHLIGHT_COLORS.find((color) => color.key === highlightColorKey(key));

export const highlightFill = (key, mode) => colorFor(key).fill[mode] ?? colorFor(key).fill.light;
export const highlightSwatch = (key, mode) => colorFor(key).swatch[mode] ?? colorFor(key).swatch.light;

// The native reader takes #AARRGGBB.
export const nativeHighlightFill = (key, mode) => (
    highlightFill(key, mode).replace(/^#(\w{6})(\w{2})$/, '#$2$1')
);
