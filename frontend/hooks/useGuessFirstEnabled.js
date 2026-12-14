import { useEffect, useState } from 'react';
import {
    isGuessFirstEnabled,
    loadGuessFirstEnabled,
    subscribeGuessFirstEnabled,
} from '../services/guessFirst';

// Whether saved words open covered (guess first) or instantly.
export const useGuessFirstEnabled = () => {
    const [enabled, setEnabled] = useState(isGuessFirstEnabled);
    useEffect(() => {
        const unsubscribe = subscribeGuessFirstEnabled(setEnabled);
        loadGuessFirstEnabled().then(setEnabled);
        return unsubscribe;
    }, []);
    return enabled;
};
