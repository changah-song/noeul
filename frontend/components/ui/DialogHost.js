import { memo, useEffect, useRef, useState } from 'react';
import {
    addHost,
    cancelDialog,
    confirmDialog,
    getDialog,
    subscribeDialog,
    subscribeHosts,
    topHost,
} from '../../services/dialog';
import ConfirmDialog from './ConfirmDialog';

/**
 * DialogHost — where services/dialog.js questions appear. Several can be
 * mounted (the app's, an open sheet's); only the newest `active` one draws.
 * `inline` for a host inside a Modal.
 */
const DialogHost = ({ colors, active = true, inline = false }) => {
    const hostRef = useRef({}).current;
    const [isTop, setIsTop] = useState(false);
    const [dialog, setDialog] = useState(getDialog);

    useEffect(() => {
        const update = () => setIsTop(topHost() === hostRef);
        const unsubscribe = subscribeHosts(update);
        const remove = active ? addHost(hostRef) : null;
        update();
        return () => {
            unsubscribe();
            remove?.();
        };
    }, [active, hostRef]);
    useEffect(() => {
        setDialog(getDialog());
        return subscribeDialog(setDialog);
    }, []);

    // Kept while it fades out.
    const lastRef = useRef(dialog);
    if (dialog) lastRef.current = dialog;
    const shown = lastRef.current;
    if (!shown) return null;

    return (
        <ConfirmDialog
            visible={Boolean(dialog) && isTop}
            colors={colors}
            title={shown.title}
            body={shown.body}
            cancelLabel={shown.cancelLabel}
            confirmLabel={shown.confirmLabel}
            destructive={shown.destructive}
            onCancel={() => cancelDialog(shown.id)}
            onConfirm={() => confirmDialog(shown.id)}
            inline={inline}
        />
    );
};

export default memo(DialogHost);
