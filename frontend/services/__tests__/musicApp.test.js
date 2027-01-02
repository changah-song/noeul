// Which app a song plays in.

let mockInstalled = [];
jest.mock('../nowPlaying', () => ({
    canPlayOnPhone: (app) => mockInstalled.some((item) => item.app === app),
    installedMusicApps: () => mockInstalled,
}));
const mockStore = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
    __esModule: true,
    default: {
        getItem: jest.fn(async (key) => mockStore[key] ?? null),
        setItem: jest.fn(async (key, value) => { mockStore[key] = value; }),
    },
}));

const SPOTIFY = { app: 'com.spotify.music', appName: 'Spotify' };
const MELON = { app: 'com.iloen.melon', appName: 'Melon' };
const { VIDEO, musicAppForSong, playsInMusicApp } = require('../musicApp');

describe('musicApp', () => {
    beforeEach(() => { mockInstalled = [SPOTIFY, MELON]; });
    const onSpotify = { phone: { ...SPOTIFY, mediaId: 'spotify:track:1' } };

    it('the chosen app comes before the one the song played in', () => {
        expect(musicAppForSong(onSpotify, MELON)).toEqual({ ...MELON, mediaId: null });
        expect(musicAppForSong(onSpotify, SPOTIFY)).toEqual(onSpotify.phone);
        expect(musicAppForSong(onSpotify, null)).toEqual(onSpotify.phone);
    });

    it('a chosen app that is gone gives way', () => {
        mockInstalled = [SPOTIFY];
        expect(musicAppForSong({}, MELON)).toEqual({ ...SPOTIFY, mediaId: null });
    });

    it('with nothing to go by and more than one app, the user is asked', () => {
        expect(musicAppForSong({}, null)).toBeNull();
        expect(musicAppForSong({}, null, MELON)).toEqual({ ...MELON, mediaId: null });
    });

    it('a song opens in its app once one is chosen, unless the video was picked', () => {
        expect(playsInMusicApp({}, null)).toBe(false);
        expect(playsInMusicApp({}, MELON)).toBe(true);
        expect(playsInMusicApp(onSpotify, null)).toBe(true);
        expect(playsInMusicApp(onSpotify, VIDEO)).toBe(false);
        expect(playsInMusicApp({ ...onSpotify, playWith: 'phone' }, VIDEO)).toBe(true);
        expect(playsInMusicApp({ ...onSpotify, playWith: 'video' }, MELON)).toBe(false);
    });

    it('the choice is there again after a restart', async () => {
        require('../musicApp').setMusicApp(MELON);
        await jest.isolateModulesAsync(async () => {
            const fresh = require('../musicApp');
            const heard = jest.fn();
            fresh.subscribeMusicApp(heard);
            await new Promise((resolve) => { setTimeout(resolve, 0); });
            expect(fresh.getMusicApp()).toEqual(MELON);
            expect(heard).toHaveBeenCalled();
        });
    });
});
