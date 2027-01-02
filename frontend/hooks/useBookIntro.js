import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { fetchBookIntro } from '../services/api/bookIntro';

const KEY_PREFIX = 'book-intro:v1';

/**
 * useBookIntro — the introduction of a book that came without one, for its page
 * on Home. `book` is { title, author, language }, or null to ask nothing.
 *
 * { text, asking, unknown }: `unknown` once the server has said it doesn't know
 * the book. Both answers stay on the phone; when it can't be asked there is
 * nothing, and the next visit asks again.
 */
const useBookIntro = (book, interfaceLanguage) => {
    const key = book?.title
        ? [KEY_PREFIX, interfaceLanguage, book.title, book.author || ''].join('|')
        : null;
    const [answer, setAnswer] = useState({ key: null, text: null, known: false });

    useEffect(() => {
        if (!key) return undefined;
        let active = true;
        const show = (text, known) => { if (active) setAnswer({ key, text, known }); };
        (async () => {
            const stored = await AsyncStorage.getItem(key).catch(() => null);
            if (stored !== null && stored !== undefined) {
                show(stored || null, true);
                return;
            }
            const text = await fetchBookIntro({
                title: book.title,
                author: book.author || '',
                bookLanguage: book.language,
                language: interfaceLanguage,
            });
            AsyncStorage.setItem(key, text || '').catch(() => {});
            show(text, true);
        })().catch(() => show(null, false));
        return () => { active = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    const answered = Boolean(key) && answer.key === key;
    return {
        text: answered ? answer.text : null,
        asking: Boolean(key) && !answered,
        unknown: answered && answer.known && !answer.text,
    };
};

export default useBookIntro;
