const EDGE = 8;
// Clear of the selection's round handles, which stick out below it.
const GAP_ABOVE = 12;
const GAP_BELOW = 22;

const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));

/**
 * Where something that belongs to a passage goes: just above it, below when
 * there is no room above, over its middle when there is none either side.
 * `box`, `lens` and `frame` are window rects; the answer is inside `frame`.
 * `from` is how far off the lens was, for it to grow out of.
 */
export const holdMenuPlace = ({ frame, box, lens = null, width, height, topInset = 0, bottomInset = 0 }) => {
    const top = topInset + EDGE;
    const bottom = frame.height - bottomInset - EDGE - height;
    const boxTop = box.y - frame.y;
    const boxBottom = boxTop + box.height;
    const centerX = box.x - frame.x + box.width / 2;
    const above = boxTop - GAP_ABOVE - height;
    const below = boxBottom + GAP_BELOW;
    const y = above >= top
        ? Math.min(above, bottom)
        : (below <= bottom ? Math.max(below, top) : clamp((boxTop + boxBottom - height) / 2, top, bottom));
    const left = clamp(centerX - width / 2, EDGE, frame.width - width - EDGE);
    const from = lens
        ? {
            x: lens.x - frame.x + lens.width / 2 - (left + width / 2),
            y: lens.y - frame.y + lens.height / 2 - (y + height / 2),
        }
        : { x: 0, y: y > boxTop ? -8 : 8 };
    return { left, top: y, from };
};
