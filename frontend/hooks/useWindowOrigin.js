import { useCallback, useRef, useState } from 'react';

/**
 * useWindowOrigin — where a full-screen overlay sits in the window, so that
 * rects given in window points can be placed inside it. Put `ref` and
 * `onLayout` on the overlay; `frame` is null until it has been measured.
 */
export default function useWindowOrigin() {
    const ref = useRef(null);
    const [frame, setFrame] = useState(null);
    const onLayout = useCallback(() => {
        ref.current?.measureInWindow?.((x, y, width, height) => {
            if (![x, y, width, height].every(Number.isFinite) || width <= 0) return;
            setFrame({ x, y, width, height });
        });
    }, []);
    return { ref, onLayout, frame };
}
