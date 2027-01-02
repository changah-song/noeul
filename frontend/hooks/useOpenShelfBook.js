import { useCallback, useRef } from 'react';
import { beginBookOpening } from '../services/bookOpening';

/** Opens a book from outside Home (a notification), as tapping it there would. */
const useOpenShelfBook = ({ currentBook, setBooks, setCurrentBook, navigationRef }) => {
    const current = useRef(currentBook);
    current.current = currentBook;
    return useCallback((book) => {
        const openedAt = new Date().toISOString();
        if (navigationRef.getCurrentRoute()?.name !== 'Read' || current.current !== book.uri) {
            beginBookOpening(book);
        }
        setBooks((previous) => previous.map((candidate) => (
            candidate.uri === book.uri ? { ...candidate, lastOpenedAt: openedAt } : candidate
        )));
        setCurrentBook(book.uri);
        navigationRef.navigate('Read', { returnTo: 'Home' });
    }, [navigationRef, setBooks, setCurrentBook]);
};

export default useOpenShelfBook;
