import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { useLocalOwner } from '../contexts/LocalOwnerContext';
import useOpenShelfBook from './useOpenShelfBook';
import { useTranslation } from './useTranslation';
import { showDialog } from '../services/dialog';
import { ensureNotificationPermission } from '../services/notificationPermission';
import {
    dropReadingRecap,
    endOfChapter,
    isReadingRecapAvailable,
    isReadingRecapOn,
    lastPagesRead,
    listenForReadOnTaps,
    noteReadingStarted,
    noteReadingStopped,
    setReadingNow,
    turnOffReadingRecap,
    turnOnReadingRecap,
} from '../services/readingRecap';

/**
 * useReadingRecap — the "where you left off" notification's tap opens the book
 * at the page, and it is dropped with the book or the account it was about.
 */
const useReadingRecap = ({ books, setBooks, currentBook, setCurrentBook, navigationRef, ready }) => {
    const { activeOwnerId } = useLocalOwner();
    const openBook = useOpenShelfBook({ currentBook, setBooks, setCurrentBook, navigationRef });
    const shelf = useRef(books);
    shelf.current = books;

    useEffect(() => {
        if (!ready) return undefined;
        return listenForReadOnTaps((bookUri) => {
            const book = (shelf.current ?? []).find((candidate) => candidate?.uri === bookUri && candidate.downloaded !== false);
            if (book) openBook(book);
            else navigationRef.navigate('Home');
        });
    }, [navigationRef, openBook, ready]);

    const uris = (books ?? []).map((book) => book?.uri).join('\n');
    useEffect(() => {
        if (!ready || !activeOwnerId || !uris) return;
        dropReadingRecap(({ ownerId, last }) => ownerId !== activeOwnerId || !uris.split('\n').includes(last.bookUri));
    }, [activeOwnerId, ready, uris]);
};

/**
 * useRecapPlace — tells the notification when reading starts and stops, and
 * where. `on` while a book is in front of the reader; `blocks` and `chapter`
 * are the open chapter's; `getPlace()` gives { anchorBlockId, anchorOffset,
 * progress }, or null while the reader's place isn't settled.
 */
export const useRecapPlace = ({ on, ownerId, book, blocks, chapter, getPlace }) => {
    const { t, language } = useTranslation();
    const latest = useRef(null);
    latest.current = { book, blocks, getPlace, language, t };

    // The end of the chapter before, when it was read straight through.
    const previous = useRef({});
    const earlier = useRef('');
    useEffect(() => {
        // Between two chapters nothing is loaded for a moment.
        if (chapter == null && previous.current.bookUri === book?.uri) return;
        const was = previous.current;
        if (was.bookUri !== book?.uri) earlier.current = '';
        else if (was.chapter !== chapter) earlier.current = chapter === was.chapter + 1 ? endOfChapter(was.blocks) : '';
        previous.current = { bookUri: book?.uri, chapter, blocks };
    }, [blocks, book?.uri, chapter]);

    const bookUri = book?.uri;
    useEffect(() => {
        if (!on || !bookUri || !isReadingRecapOn()) return undefined;
        setReadingNow(true);
        noteReadingStarted({ ownerId });
        return () => {
            setReadingNow(false);
            const now = latest.current;
            // By now another book may be open.
            const place = now.book?.uri === bookUri ? now.getPlace() : null;
            noteReadingStopped({
                ownerId,
                book: place ? now.book : null,
                progress: place?.progress,
                text: place ? lastPagesRead({ ...place, blocks: now.blocks, earlier: earlier.current }) : '',
                language: now.language,
                t: now.t,
            });
        };
    }, [bookUri, on, ownerId]);
};

/** The setting in Profile: { available, on, setOn }. */
export const useReadingRecapSetting = () => {
    const { t } = useTranslation();
    const available = isReadingRecapAvailable();
    const [on, setOnState] = useState(isReadingRecapOn);

    // It can also be blocked from the phone's own settings.
    useEffect(() => {
        if (!available) return undefined;
        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') setOnState(isReadingRecapOn());
        });
        return () => subscription.remove();
    }, [available]);

    const setOn = useCallback(async (next) => {
        setOnState(next);
        try {
            if (!next) {
                await turnOffReadingRecap();
                return;
            }
            await ensureNotificationPermission();
            await turnOnReadingRecap();
            if (isReadingRecapOn()) return;
            // Refused: only the phone's settings can allow it. It stays wanted
            // while they go there.
            setOnState(false);
            showDialog({
                title: t('wordNotification.blockedTitle'),
                body: t('recapNotification.blockedBody'),
                cancelLabel: t('common.cancel'),
                onCancel: () => turnOffReadingRecap().catch(() => {}),
                confirmLabel: t('wordNotification.openSettings'),
                onConfirm: () => Linking.openSettings().catch(() => {}),
            });
        } catch (error) {
            console.warn('[readingRecap]', error?.message ?? error);
            setOnState(isReadingRecapOn());
        }
    }, [t]);

    return { available, on, setOn };
};

export default useReadingRecap;
