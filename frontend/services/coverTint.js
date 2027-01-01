// A glass bar's colour, taken from a song's cover: the cover's hue, always
// pale enough (or, in the dark, deep enough) to read on and far enough from
// the page to be seen on it.

const parseHex = (hex) => {
    const match = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!match) return null;
    const value = parseInt(match[1], 16);
    return [value >> 16, (value >> 8) & 255, value & 255];
};

const toHsl = ([r, g, b]) => {
    const [red, green, blue] = [r / 255, g / 255, b / 255];
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    const range = max - min;
    const light = (max + min) / 2;
    if (range === 0) return [0, 0, light];
    const hue = max === red
        ? ((green - blue) / range + 6) % 6
        : max === green ? (blue - red) / range + 2 : (red - green) / range + 4;
    return [hue * 60, range / (1 - Math.abs(2 * light - 1)), light];
};

const fromHsl = (hue, saturation, light) => {
    const reach = saturation * Math.min(light, 1 - light);
    return [0, 8, 4].map((offset) => {
        const at = (offset + hue / 30) % 12;
        return Math.round(255 * (light - reach * Math.max(-1, Math.min(at - 3, 9 - at, 1))));
    });
};

// How much of the wash covers what shows through.
const ALPHA = 0.66;
const FALLBACK = '#3b4a6b';

/** { wash, solid } for Glass: over content, and over the bare page. */
export const coverTint = (color, { page, dark = false }) => {
    const [hue, saturation] = toHsl(parseHex(color) ?? parseHex(FALLBACK));
    // A cover with any colour to it gives the glass one that shows; a black
    // and white one leaves it grey.
    const tone = saturation < 0.08 ? saturation : Math.max(0.3, Math.min(0.55, saturation * 1.1));
    const under = parseHex(page) ?? (dark ? [17, 21, 28] : [251, 249, 248]);
    // On the sepia page a cool colour takes on some of the paper's warmth.
    const target = dark
        ? fromHsl(hue, tone * 0.7, 0.25)
        : fromHsl(hue, tone, 0.86).map((value, index) => Math.round(value * (under[index] / Math.max(...under))));
    // The wash that comes to the target over the page.
    const wash = target.map((value, index) => (
        Math.max(0, Math.min(255, Math.round((value - under[index] * (1 - ALPHA)) / ALPHA)))
    ));
    return { wash: `rgba(${wash.join(', ')}, ${ALPHA})`, solid: `rgb(${target.join(', ')})` };
};

// For a song without a cover: one of a few quiet colours, always the same one.
const COVER_COLORS = ['#3b4a6b', '#6d4f3f', '#42604f', '#6a4a63', '#7a5a2c'];
export const songColor = (title) => {
    let sum = 0;
    for (const char of String(title || '')) sum = (sum * 31 + char.codePointAt(0)) >>> 0;
    return COVER_COLORS[sum % COVER_COLORS.length];
};
