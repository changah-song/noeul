import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { useAppContext } from '../contexts/AppContext';
import { useLocalOwner } from '../contexts/LocalOwnerContext';
import { useTranslation } from './useTranslation';
import { beginBookOpening } from '../services/bookOpening';
import { showDialog } from '../services/dialog';
import { showMessage } from '../services/messageBar';
import { ensureNotificationPermission } from '../services/notificationPermission';
import {
    bookForSavedWord,
    isSavedWordsNotificationAvailable,
    isSavedWordsNotificationOn,
    listenForSavedWordTaps,
    syncSavedWordsNotification,
    turnOffSavedWordsNotification,
    turnOnSavedWordsNotification,
} from '../services/savedWordsNotification';
import { subscribeUserDataSyncRequests } from '../services/userDataSyncQueue';

const warn = (error) => console.warn('[savedWordsNotification]', error?.message ?? error);

// Whose words, in which language. Null until the stored settings are in: the
// placeholder profile would look like someone else's words and start the day over.
const useSyncArgs = () => {
    const { targetLanguage, activeProfileId, languageSettingsReady } = useAppContext();
    const { activeOwnerId } = useLocalOwner();
    const { t } = useTranslation();
    const args = useRef(null);
    args.current = languageSettingsReady && activeOwnerId
        ? { ownerId: activeOwnerId, profileId: activeProfileId, language: targetLanguage, t }
        : null;
    return { args, key: args.current ? [activeOwnerId, activeProfileId, targetLanguage].join('|') : null, t };
};

/**
 * useSavedWordsNotification — keeps the saved-words notification in step with
 * the app: its answers become reviews and its words follow what was saved and
 * reviewed here, whenever the app is opened, left, or returned to from the
 * notification shade. Tapping it opens the book the word came from.
 */
const useSavedWordsNotification = ({ books, setBooks, currentBook, setCurrentBook, navigationRef, ready }) => {
    const { args, key, t } = useSyncArgs();

    useEffect(() => {
        if (!key || !isSavedWordsNotificationAvailable()) return undefined;
        const sync = () => {
            if (args.current && isSavedWordsNotificationOn()) {
                syncSavedWordsNotification(args.current).catch(warn);
            }
        };
        sync();
        const change = AppState.addEventListener('change', sync);
        // Pulling the shade down over the app is not a 'change' on Android.
        const focus = AppState.addEventListener('focus', sync);
        // Learn stores its swipes just as it is left, later than the sync above
        // reads them.
        const stopListening = subscribeUserDataSyncRequests(({ reason }) => {
            if (reason.startsWith('learn-vocab')) sync();
        });
        return () => {
            change.remove();
            focus.remove();
            stopListening();
        };
    }, [args, key, t]);

    const latest = useRef(null);
    latest.current = { books, currentBook };
    useEffect(() => {
        if (!ready) return undefined;
        return listenForSavedWordTaps(async (wordId) => {
            const book = await bookForSavedWord(wordId, latest.current.books, latest.current.currentBook);
            if (!book) {
                navigationRef.navigate('Learn');
                return;
            }
            const openedAt = new Date().toISOString();
            if (navigationRef.getCurrentRoute()?.name !== 'Read' || latest.current.currentBook !== book.uri) {
                beginBookOpening(book);
            }
            setBooks((previous) => previous.map((candidate) => (
                candidate.uri === book.uri ? { ...candidate, lastOpenedAt: openedAt } : candidate
            )));
            setCurrentBook(book.uri);
            navigationRef.navigate('Read', { returnTo: 'Home' });
        });
    }, [navigationRef, ready, setBooks, setCurrentBook]);
};

/** The setting in Profile: { available, on, setOn }. */
export const useSavedWordsNotificationSetting = () => {
    const { args, t } = useSyncArgs();
    const available = isSavedWordsNotificationAvailable();
    const [on, setOnState] = useState(isSavedWordsNotificationOn);

    // It can also be blocked from the phone's own settings.
    useEffect(() => {
        if (!available) return undefined;
        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') setOnState(isSavedWordsNotificationOn());
        });
        return () => subscription.remove();
    }, [available]);

    const setOn = useCallback(async (next) => {
        if (!args.current) return;
        setOnState(next);
        try {
            if (!next) {
                await turnOffSavedWordsNotification();
                return;
            }
            await ensureNotificationPermission();
            const today = await turnOnSavedWordsNotification(args.current);
            if (!isSavedWordsNotificationOn()) {
                // Refused, now or before: only the phone's settings can allow it.
                // It stays wanted while they go there, so coming back with it
                // allowed is enough.
                setOnState(false);
                showDialog({
                    title: t('wordNotification.blockedTitle'),
                    body: t('wordNotification.blockedBody'),
                    cancelLabel: t('common.cancel'),
                    onCancel: () => turnOffSavedWordsNotification().catch(warn),
                    confirmLabel: t('wordNotification.openSettings'),
                    onConfirm: () => Linking.openSettings().catch(warn),
                });
            } else if (today === 0) {
                showMessage({ text: t('wordNotification.nothingDue') });
            }
        } catch (error) {
            warn(error);
            setOnState(isSavedWordsNotificationOn());
        }
    }, [args, t]);

    return { available, on, setOn };
};

export default useSavedWordsNotification;
