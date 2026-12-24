// The dimming behind the reader menu moves with the screen's theme fade, which
// begins only once the page is laid out in its new colours.

const mockNative = { begin: jest.fn(() => true), finish: jest.fn() };
jest.mock('../../modules/native-epub-reader/src/crossfade', () => ({
    beginNativeCrossfade: () => mockNative.begin(),
    finishNativeCrossfade: (durationMs) => mockNative.finish(durationMs),
}));

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

describe('crossfade', () => {
    let crossfade;

    beforeEach(() => {
        jest.resetModules();
        mockNative.begin.mockReturnValue(true);
        mockNative.finish.mockReset();
        global.requestAnimationFrame = (callback) => callback();
        crossfade = require('../crossfade');
    });

    test('calls back at once when nothing is fading', () => {
        const start = jest.fn();
        crossfade.onCrossfadeStart(start);
        expect(start).toHaveBeenCalledTimes(1);
    });

    test('waits for the native fade to begin', async () => {
        let begun;
        mockNative.finish.mockReturnValue(new Promise((resolve) => { begun = resolve; }));
        const start = jest.fn();
        const calledOff = jest.fn();
        crossfade.beginCrossfade();
        crossfade.onCrossfadeStart(start);
        crossfade.onCrossfadeStart(calledOff)();
        crossfade.finishCrossfade(240);
        await flush();
        expect(mockNative.finish).toHaveBeenCalledWith(240);
        expect(start).not.toHaveBeenCalled();
        begun();
        await flush();
        expect(start).toHaveBeenCalledTimes(1);
        expect(calledOff).not.toHaveBeenCalled();
    });

    test('a second change lets go of whatever waited for the first', () => {
        const start = jest.fn();
        crossfade.beginCrossfade();
        crossfade.onCrossfadeStart(start);
        crossfade.beginCrossfade();
        expect(start).toHaveBeenCalledTimes(1);
    });

    test('without the native part the colours just change', () => {
        mockNative.begin.mockReturnValue(false);
        const start = jest.fn();
        crossfade.beginCrossfade();
        crossfade.onCrossfadeStart(start);
        crossfade.finishCrossfade(240);
        expect(start).toHaveBeenCalledTimes(1);
        expect(mockNative.finish).not.toHaveBeenCalled();
    });
});
