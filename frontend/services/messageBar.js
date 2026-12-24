// The app's own short messages ("5 words learned"), in place of the phone's
// system toasts, which look like another app and never show on iPhone. One
// message at a time; the newest one wins. MessageBarHost draws it.

const DEFAULT_MS = 3200;
// Long enough to read it and reach the button.
const WITH_ACTION_MS = 7000;

let current = null;
let nextId = 1;
let timer = null;
const listeners = new Set();

const emit = () => listeners.forEach((listener) => listener(current));

export const getMessage = () => current;

export const subscribeMessage = (listener) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export const hideMessage = (id = current?.id) => {
    if (!current || current.id !== id) return;
    clearTimeout(timer);
    current = null;
    emit();
};

/**
 * showMessage — `text`, and optionally one button: `actionLabel` with
 * `onAction` (the bar closes as it runs). Returns the message's id.
 */
export const showMessage = ({ text, actionLabel = null, onAction = null, duration } = {}) => {
    if (!text) return null;
    const hasAction = Boolean(actionLabel && onAction);
    const id = nextId;
    nextId += 1;
    clearTimeout(timer);
    current = { id, text, actionLabel: hasAction ? actionLabel : null, onAction: hasAction ? onAction : null };
    timer = setTimeout(() => hideMessage(id), duration ?? (hasAction ? WITH_ACTION_MS : DEFAULT_MS));
    emit();
    return id;
};

// Hosts, oldest first. A Modal is drawn over everything under it, so each
// sheet brings a host of its own; the last one mounted shows the message.
let hosts = [];
const hostListeners = new Set();
const emitHosts = () => hostListeners.forEach((listener) => listener());

export const topHost = () => hosts[hosts.length - 1] ?? null;

export const addHost = (host) => {
    hosts = [...hosts.filter((item) => item !== host), host];
    emitHosts();
    return () => {
        hosts = hosts.filter((item) => item !== host);
        emitHosts();
    };
};

export const subscribeHosts = (listener) => {
    hostListeners.add(listener);
    return () => {
        hostListeners.delete(listener);
    };
};
