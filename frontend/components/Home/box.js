/**
 * createBox — a value one component keeps and another shows, without the screen
 * between them drawing again each time it changes (useSyncExternalStore).
 */
const createBox = (value = null) => {
    const listeners = new Set();
    return {
        get: () => value,
        set: (next) => {
            if (next === value) return;
            value = next;
            listeners.forEach((listener) => listener());
        },
        subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
};

export default createBox;
