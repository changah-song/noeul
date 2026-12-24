import { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalOwner } from '../contexts/LocalOwnerContext';
import {
    booksToGet,
    canTransferBooks,
    getBookTransfer,
    getBooks,
    refreshBookTransfer,
    subscribeBookTransfer,
} from '../services/bookTransfer';
import { showDialog } from '../services/dialog';
import { formatDate, formatNumber } from '../services/interfaceLanguage';
import { useTranslation } from './useTranslation';

const OFFERED_KEY = 'bookTransferOffered.v1';

export const formatTransferDate = (expiresAt) => formatDate(expiresAt, { month: 'long', day: 'numeric' });

// What services/bookTransfer.js needs to know, for this account and device.
export const useBookTransferContext = ({ user, shelf }) => {
    const { activeOwnerId, syncGeneration, syncPaused } = useLocalOwner();
    return useMemo(() => {
        const context = { user, ownerId: activeOwnerId, generation: syncGeneration, shelf };
        return shelf && !syncPaused && canTransferBooks(context) ? context : null;
    }, [activeOwnerId, shelf, syncGeneration, syncPaused, user]);
};

export const useBookTransferState = () => {
    const [transfer, setTransfer] = useState(getBookTransfer);
    useEffect(() => {
        setTransfer(getBookTransfer());
        return subscribeBookTransfer(setTransfer);
    }, []);
    return transfer;
};

/**
 * On the new device: once its shelf has synced and books sent from the other
 * device are waiting, offer to download them. Asked once for each transfer;
 * Profile has the same afterwards. `onAccept` shows the download.
 */
export const useBookTransferOffer = ({ user, shelf, books, paused = false, onAccept }) => {
    const { t } = useTranslation();
    const context = useBookTransferContext({ user, shelf });
    const onAcceptRef = useRef(onAccept);
    onAcceptRef.current = onAccept;
    const waiting = (books ?? []).some((book) => (
        book?.cloudId && book.downloaded === false && book.cloudFileStored
    ));

    // While a transfer is open, bookmarks and notes made since go up from the
    // old device and come down to the new one at each launch.
    useEffect(() => {
        if (context && !paused) refreshBookTransfer(context);
    }, [context, paused]);

    useEffect(() => {
        if (!context || !waiting || paused) return undefined;
        let active = true;
        (async () => {
            const status = await refreshBookTransfer(context);
            const ready = booksToGet(context.shelf.getBooks(), status);
            if (!active || !ready.length || getBookTransfer().running) return;
            const offer = `${context.ownerId}:${status.expiresAt}`;
            if (await AsyncStorage.getItem(OFFERED_KEY).catch(() => null) === offer || !active) return;
            AsyncStorage.setItem(OFFERED_KEY, offer).catch(() => {});
            showDialog({
                title: t('transfer.offerTitle'),
                body: t('transfer.offerBody', {
                    count: formatNumber(ready.length),
                    date: formatTransferDate(status.expiresAt),
                }),
                cancelLabel: t('transfer.later'),
                confirmLabel: t('transfer.download'),
                onConfirm: () => {
                    getBooks(context);
                    onAcceptRef.current?.();
                },
            });
        })();
        return () => {
            active = false;
        };
    }, [context, waiting, paused, t]);
};
