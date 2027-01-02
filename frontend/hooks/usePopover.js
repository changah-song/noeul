import { MOTION } from '../components/ui/motion';
import usePresence from './usePresence';
import useReduceMotion from './useReduceMotion';

/**
 * usePopover — the reader's popup panels (the menu, the contents, the voices)
 * grow out of the corner nearest the button that opened them (`origin`, such
 * as 'top right') and shrink back into it. `panelStyle` goes on the panel;
 * `progress` (0 → 1) dims the page behind.
 */
export default function usePopover(visible, origin) {
    const reduceMotion = useReduceMotion();
    const { mounted, progress } = usePresence(Boolean(visible), {
        duration: visible ? MOTION.standard : 160,
        easing: MOTION.easing,
        reduceMotion,
    });
    const panelStyle = {
        opacity: progress,
        transformOrigin: origin,
        transform: [
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [origin.startsWith('bottom') ? 8 : -8, 0] }) },
            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) },
        ],
    };
    return { mounted, progress, panelStyle };
}
