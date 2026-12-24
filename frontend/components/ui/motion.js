import { Easing } from 'react-native';

// One set of timings for everything that moves: a control's own change
// (quick), a panel or sheet coming or going (standard), and the rare long
// move (slow). Everything eases the same way: off at once, settling softly.
export const MOTION = {
    quick: 120,
    standard: 240,
    slow: 420,
    easing: Easing.bezier(0.2, 0.8, 0.2, 1),
};
