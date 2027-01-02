import AsyncStorage from '@react-native-async-storage/async-storage';
import { canPlayOnPhone, installedMusicApps } from './nowPlaying';

// Where the user has songs play: one of the phone's music apps
// ({ app, appName }), VIDEO (the video in Noeul), or null, not chosen yet.
export const VIDEO = 'video';
const KEY = 'musicApp';

let choice = null;
let loading = null;
const listeners = new Set();

const setChoice = (next) => {
    choice = next;
    listeners.forEach((listener) => listener());
};

const parse = (saved) => {
    if (saved === VIDEO) return VIDEO;
    try {
        const { app, appName } = JSON.parse(saved) ?? {};
        return typeof app === 'string' ? { app, appName: String(appName || '') } : null;
    } catch {
        return null;
    }
};

const load = () => {
    loading ??= AsyncStorage.getItem(KEY)
        // One made in the meantime stands.
        .then((saved) => { if (saved && !choice) setChoice(parse(saved)); })
        .catch(() => {});
};

export const subscribeMusicApp = (listener) => {
    listeners.add(listener);
    load();
    return () => listeners.delete(listener);
};

export const getMusicApp = () => choice;

export const setMusicApp = (next) => {
    setChoice(next === VIDEO ? VIDEO : { app: next.app, appName: next.appName });
    AsyncStorage.setItem(KEY, next === VIDEO ? VIDEO : JSON.stringify(choice)).catch(() => {});
};

/**
 * The music app a song would play in: the chosen one, or else the one it
 * played in before, the one in use (`used`), or the only one there is. Null
 * when there is none, or the user has to say which.
 */
export const musicAppForSong = (song, chosen, used = null) => {
    const installed = installedMusicApps();
    const known = [chosen === VIDEO ? null : chosen, song?.phone, used, installed.length === 1 ? installed[0] : null]
        .find((option) => canPlayOnPhone(option?.app));
    if (!known) return null;
    // What the app itself calls the song, to start exactly that one.
    const mediaId = song?.phone?.app === known.app ? song.phone.mediaId ?? null : null;
    return { app: known.app, appName: known.appName, mediaId };
};

/** Whether a song opens in its music app rather than with its video. */
export const playsInMusicApp = (song, chosen) => {
    if (song?.playWith === VIDEO) return false;
    if (song?.playWith !== 'phone') {
        if (chosen === VIDEO) return false;
        if (!chosen && !song?.phone) return false;
    }
    return Boolean(musicAppForSong(song, chosen));
};
