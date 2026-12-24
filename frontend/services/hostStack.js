// Where something drawn over the app (a message, a question) should appear. A
// Modal covers everything under it, so each sheet brings a host of its own;
// the last one mounted is the one that draws.
export const createHostStack = () => {
    let hosts = [];
    const listeners = new Set();
    const emit = () => listeners.forEach((listener) => listener());
    return {
        topHost: () => hosts[hosts.length - 1] ?? null,
        addHost: (host) => {
            hosts = [...hosts.filter((item) => item !== host), host];
            emit();
            return () => {
                hosts = hosts.filter((item) => item !== host);
                emit();
            };
        },
        subscribeHosts: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
};
