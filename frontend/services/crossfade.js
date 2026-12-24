import { beginNativeCrossfade, finishNativeCrossfade } from '../modules/native-epub-reader/src/crossfade';

// A change of theme repaints everything at once. The native side keeps a
// picture of the screen as it was on top (beginCrossfade, before the change)
// and fades it off once the new colours are drawn (finishCrossfade, after).
// Without the native part (an older build) the colours just change.

let running = false;
let waiting = null;

const startWaiting = () => {
    const callbacks = waiting;
    waiting = null;
    callbacks?.forEach((callback) => callback());
};

export const beginCrossfade = () => {
    startWaiting();
    running = Boolean(beginNativeCrossfade());
    if (running) waiting = new Set();
};

export const finishCrossfade = (durationMs) => {
    if (!running) return;
    running = false;
    const callbacks = waiting;
    // The frame with the new colours has to be on screen first.
    requestAnimationFrame(async () => {
        await finishNativeCrossfade(durationMs);
        if (waiting === callbacks) startWaiting();
    });
};

/**
 * Calls back when the fade under way begins (it waits for the page to be laid
 * out), or at once when there is none. Returns a function that calls it off.
 */
export const onCrossfadeStart = (callback) => {
    if (!waiting) {
        callback();
        return () => {};
    }
    const callbacks = waiting;
    callbacks.add(callback);
    return () => callbacks.delete(callback);
};
