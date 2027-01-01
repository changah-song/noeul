import { isStaleListenFocusEvent } from '../listenFocusEvent';

const reading = { index: 7, spineIndex: 3 };

describe('isStaleListenFocusEvent', () => {
    it('ignores a late event for a sentence the voice already passed', () => {
        expect(isStaleListenFocusEvent({ event: { index: 6 }, previous: reading, spineIndex: 3 })).toBe(true);
        expect(isStaleListenFocusEvent({ event: { index: 7 }, previous: reading, spineIndex: 3 })).toBe(true);
    });

    it('follows a sentence ahead of the voice', () => {
        expect(isStaleListenFocusEvent({ event: { index: 8 }, previous: reading, spineIndex: 3 })).toBe(false);
    });

    // Regression: swiping back moved the lit sentence but not the voice.
    it('follows a swipe or tap back, which the reader marks as a jump', () => {
        expect(isStaleListenFocusEvent({ event: { index: 6, jump: true }, previous: reading, spineIndex: 3 })).toBe(false);
    });

    it('follows anything in another chapter, or when listening starts', () => {
        expect(isStaleListenFocusEvent({ event: { index: 0 }, previous: reading, spineIndex: 4 })).toBe(false);
        expect(isStaleListenFocusEvent({ event: { index: 2 }, previous: reading, spineIndex: 3, starting: true })).toBe(false);
        expect(isStaleListenFocusEvent({ event: { index: 2 }, previous: null, spineIndex: 3 })).toBe(false);
    });

    // Regression: after leaving focus mode and entering it further back, play
    // read the sentence from before instead of the one on screen.
    it('follows any sentence while the voice is stopped', () => {
        expect(isStaleListenFocusEvent({ event: { index: 5 }, previous: reading, spineIndex: 3, playing: false })).toBe(false);
    });
});
