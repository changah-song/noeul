import { AppState } from 'react-native';
import NativeNowPlaying from '../modules/now-playing/src';

// The song a music app on the phone is playing (Android, once the user has
// given notification access; modules/now-playing). Followed only while
// something in the app is watching and the app is on screen.

// A song paused this long ago isn't what is playing any more.
const PAUSED_FOR_GOOD_MS = 5 * 60 * 1000;
// Adverts between songs are shorter than this, or name no artist.
const SHORTEST_SONG_MS = 45 * 1000;

// A music app going to its next song says "at the start" a moment before it
// names the song: the old one's lyrics would jump to their top. So a sudden
// return to the start waits this long for a new name.
const RESTART_WAIT_MS = 900;
const RESTART_FROM_S = 5;
const RESTART_TO_S = 2;

const NOTHING = { supported: Boolean(NativeNowPlaying), access: false, song: null };

let state = NOTHING;
// Where in the song we are: `position` seconds at `at`, moving at `speed`.
let clock = { position: 0, at: 0, speed: 0 };
const listeners = new Set();
let nativeSubscription = null;
let appStateSubscription = null;
let goneTimer = null;
let restartTimer = null;
// Answers that come after a later start or stop are out of date.
let run = 0;

const readAccess = () => {
    try {
        return Boolean(NativeNowPlaying?.hasAccess());
    } catch {
        return false;
    }
};

const SHOWN = ['key', 'app', 'appName', 'mediaId', 'art', 'color', 'playing'];
const sameSong = (a, b) => a === b || Boolean(a && b && SHOWN.every((name) => a[name] === b[name]));

const setState = (next) => {
    const song = sameSong(state.song, next.song) ? state.song : next.song;
    if (song === state.song && next.access === state.access) return;
    state = { ...state, access: next.access, song };
    listeners.forEach((listener) => listener());
};

const toSong = (native) => {
    if (!native?.title?.trim() || !native.artist?.trim()) return null;
    const durationMs = Number(native.durationMs) > 0 ? Number(native.durationMs) : 0;
    if (durationMs > 0 && durationMs < SHORTEST_SONG_MS) return null;
    if (!native.playing && native.pausedForMs > PAUSED_FOR_GOOD_MS) return null;
    const title = native.title.trim();
    const artist = native.artist.trim();
    const duration = durationMs > 0 ? durationMs / 1000 : null;
    return {
        key: [title, artist, duration ? Math.round(duration) : ''].join('\u0002'),
        title,
        artist,
        duration,
        app: native.app,
        appName: native.appName || '',
        mediaId: native.mediaId || null,
        art: native.art ?? null,
        color: native.color ?? null,
        playing: Boolean(native.playing),
    };
};

const receive = (native) => {
    clearTimeout(goneTimer);
    clearTimeout(restartTimer);
    const song = toSong(native);
    const now = nowPlayingTime();
    // Nothing on (or an advert): the last song's place is kept, stopped.
    const held = { position: now, at: Date.now(), speed: 0 };
    const next = song ? {
        position: (Number(native.positionMs) || 0) / 1000,
        at: Date.now(),
        speed: native.moving ? Number(native.speed) || 1 : 0,
    } : held;
    const restarted = song && song.key === state.song?.key && now > RESTART_FROM_S && next.position < RESTART_TO_S;
    clock = restarted ? held : next;
    if (restarted) restartTimer = setTimeout(() => { clock = next; }, RESTART_WAIT_MS);
    setState({ access: true, song });
    if (song && !song.playing) {
        goneTimer = setTimeout(
            () => setState({ access: state.access, song: null }),
            Math.max(0, PAUSED_FOR_GOOD_MS - (Number(native.pausedForMs) || 0))
        );
    }
};

const pauseFollowing = () => {
    run += 1;
    clearTimeout(goneTimer);
    clearTimeout(restartTimer);
    nativeSubscription?.remove();
    nativeSubscription = null;
    NativeNowPlaying.stop().catch(() => {});
};

const startFollowing = async () => {
    const mine = ++run;
    if (!readAccess()) {
        setState({ access: false, song: null });
        return;
    }
    setState({ access: true, song: state.song });
    nativeSubscription?.remove();
    nativeSubscription = NativeNowPlaying.addListener('onChange', (event) => {
        if (mine === run) receive(event?.song ?? null);
    });
    try {
        const song = await NativeNowPlaying.start();
        if (mine === run) receive(song ?? null);
    } catch (error) {
        console.warn('[nowPlaying] could not follow:', error?.message ?? error);
    }
};

/** Called back when the song, or the access to it, changes. */
export const subscribeNowPlaying = (listener) => {
    listeners.add(listener);
    if (NativeNowPlaying && listeners.size === 1) {
        appStateSubscription = AppState.addEventListener('change', (next) => {
            // The access is given on Android's own screen: read again on the
            // way back from it.
            if (next === 'active') startFollowing();
            else if (next === 'background') pauseFollowing();
        });
        startFollowing();
    }
    return () => {
        listeners.delete(listener);
        if (NativeNowPlaying && listeners.size === 0) {
            appStateSubscription?.remove();
            appStateSubscription = null;
            pauseFollowing();
            state = NOTHING;
        }
    };
};

/** { supported, access, song }: the same object until one of them changes. */
export const getNowPlaying = () => state;

/** Seconds into the song, now. */
export const nowPlayingTime = () => (
    Math.max(0, clock.position + ((Date.now() - clock.at) / 1000) * clock.speed)
);

const command = (name, ...args) => {
    NativeNowPlaying?.[name](...args).catch((error) => {
        console.warn(`[nowPlaying] ${name} failed:`, error?.message ?? error);
    });
};

// The same commands the song reader gives its YouTube player.
export const phonePlayer = {
    play: () => command('play'),
    pause: () => command('pause'),
    seek: (time) => {
        const position = Math.max(0, Number(time) || 0);
        // There at once; the music app says so itself a moment later.
        clearTimeout(restartTimer);
        clock = { ...clock, position, at: Date.now() };
        command('seek', position * 1000);
    },
    setRate: () => {},
};

/** The music app being followed, or else `app` (its package name). */
export const openMusicApp = (app = null) => command('openPlayer', app);

/** Whether a song can be played in this music app and followed there. */
export const canPlayOnPhone = (app) => {
    try {
        return Boolean(app) && readAccess() && Boolean(NativeNowPlaying.isInstalled?.(app));
    } catch {
        return false;
    }
};

/** The music apps on this phone: [{ app, appName }]. */
export const installedMusicApps = () => {
    try {
        return NativeNowPlaying?.installedApps?.() ?? [];
    } catch {
        return [];
    }
};

/** A music app's icon as a picture to show, or null. */
export const musicAppIcon = async (app) => {
    try {
        return (await NativeNowPlaying?.appIcon?.(app)) ?? null;
    } catch {
        return null;
    }
};

/**
 * Plays a song in a music app, without leaving Noeul where the app allows it.
 * True once it plays there, or the app was opened on it.
 */
export const playOnPhone = async ({ app, title, artist, mediaId = null }) => {
    try {
        return Boolean(await NativeNowPlaying.playSong(app, title, artist, mediaId));
    } catch (error) {
        console.warn('[nowPlaying] could not start the song:', error?.message ?? error);
        return false;
    }
};

/** Android's own screen with the switch for it. False when it can't open. */
export const openNowPlayingAccess = () => {
    try {
        return Boolean(NativeNowPlaying?.openAccessSettings());
    } catch {
        return false;
    }
};

export const nowPlayingSupported = NOTHING.supported;

/** Whether the phone already lets Noeul see what is playing. */
export const hasNowPlayingAccess = readAccess;
