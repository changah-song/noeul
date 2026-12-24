import { createHostStack } from './hostStack';

// The app's own question or notice, in place of the phone's system pop-up,
// which looks like another app. DialogHost draws it. Asked one at a time: a
// second one waits for the first to be answered.
let queue = [];
let nextId = 1;
const listeners = new Set();

const emit = () => listeners.forEach((listener) => listener(queue[0] ?? null));

export const getDialog = () => queue[0] ?? null;

export const subscribeDialog = (listener) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const close = (id) => {
    const dialog = queue.find((item) => item.id === id);
    if (!dialog) return null;
    queue = queue.filter((item) => item.id !== id);
    emit();
    return dialog;
};

/**
 * showDialog — a question (`cancelLabel` and `confirmLabel`, the second run
 * by `onConfirm`), or a notice with the one answer `confirmLabel`.
 * Returns the dialog's id.
 */
export const showDialog = ({
    title,
    body = '',
    cancelLabel = null,
    confirmLabel,
    destructive = false,
    onConfirm = null,
    onCancel = null,
}) => {
    const id = nextId;
    nextId += 1;
    queue = [...queue, { id, title, body, cancelLabel, confirmLabel, destructive, onConfirm, onCancel }];
    if (queue.length === 1) emit();
    return id;
};

export const confirmDialog = (id = queue[0]?.id) => {
    close(id)?.onConfirm?.();
};

// Returns whether there was one to put away (for the back button).
export const cancelDialog = (id = queue[0]?.id) => {
    const dialog = close(id);
    dialog?.onCancel?.();
    return Boolean(dialog);
};

export const { topHost, addHost, subscribeHosts } = createHostStack();
