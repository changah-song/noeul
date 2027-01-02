// The song a music app is playing: what counts as one, and where in it we are.

const mockNative = {
    access: true,
    listener: null,
    playing: null,
    hasAccess: jest.fn(() => mockNative.access),
    isInstalled: jest.fn((app) => app === 'com.spotify.music'),
    playSong: jest.fn(async () => true),
    start: jest.fn(async () => mockNative.playing),
    stop: jest.fn(async () => {}),
    play: jest.fn(async () => {}),
    pause: jest.fn(async () => {}),
    seek: jest.fn(async () => {}),
    addListener: jest.fn((_name, listener) => {
        mockNative.listener = listener;
        return { remove: () => { mockNative.listener = null; } };
    }),
};
jest.mock('../../modules/now-playing/src', () => ({ __esModule: true, default: mockNative }));
let mockAppStateListener = null;
jest.mock('react-native', () => ({
    AppState: {
        addEventListener: (_name, listener) => {
            mockAppStateListener = listener;
            return { remove: () => { mockAppStateListener = null; } };
        },
    },
}));

const {
    canPlayOnPhone, getNowPlaying, nowPlayingTime, phonePlayer, playOnPhone, subscribeNowPlaying,
} = require('../nowPlaying');
const { coverTint } = require('../coverTint');

const SONG = {
    app: 'com.spotify.music', appName: 'Spotify', title: '밤편지', artist: 'IU', durationMs: 253000,
    playing: true, moving: true, speed: 1, positionMs: 60000, pausedForMs: 0, art: null, color: null,
};

describe('nowPlaying', () => {
    let unsubscribe;
    const changed = jest.fn();
    const begin = async (playing, access = true) => {
        Object.assign(mockNative, { playing, access });
        unsubscribe = subscribeNowPlaying(changed);
        await jest.advanceTimersByTimeAsync(0);
    };
    beforeEach(() => {
        jest.useFakeTimers();
        changed.mockClear();
        Object.values(mockNative).forEach((value) => value?.mockClear?.());
    });
    afterEach(() => {
        unsubscribe?.();
        jest.useRealTimers();
    });

    it('gives the song and runs its place on the clock', async () => {
        await begin(SONG);
        expect(getNowPlaying()).toMatchObject({ access: true, song: { title: '밤편지', duration: 253, playing: true } });
        jest.advanceTimersByTime(2500);
        expect(nowPlayingTime()).toBeCloseTo(62.5, 1);
    });

    it('asks nothing without access, and looks again on the way back from settings', async () => {
        await begin(SONG, false);
        expect(mockNative.start).not.toHaveBeenCalled();
        expect(getNowPlaying()).toMatchObject({ access: false, song: null });
        mockNative.access = true;
        mockAppStateListener('active');
        await jest.advanceTimersByTimeAsync(0);
        expect(getNowPlaying().song.title).toBe('밤편지');
    });

    it('is not a song: an advert, a clip without an artist, one paused long ago', async () => {
        await begin({ ...SONG, title: 'Advertisement', durationMs: 30000 });
        expect(getNowPlaying().song).toBeNull();
        mockNative.listener({ song: { ...SONG, artist: '' } });
        expect(getNowPlaying().song).toBeNull();
        mockNative.listener({ song: { ...SONG, playing: false, moving: false, pausedForMs: 6 * 60000 } });
        expect(getNowPlaying().song).toBeNull();
    });

    it('lets a song go five minutes after it is paused, keeping its place', async () => {
        await begin(SONG);
        mockNative.listener({ song: { ...SONG, playing: false, moving: false, positionMs: 70000 } });
        jest.advanceTimersByTime(4 * 60000);
        expect(getNowPlaying().song.playing).toBe(false);
        jest.advanceTimersByTime(61000);
        expect(getNowPlaying().song).toBeNull();
        expect(nowPlayingTime()).toBe(70);
    });

    it('only tells the screens when something they show has changed', async () => {
        await begin(SONG);
        changed.mockClear();
        mockNative.listener({ song: { ...SONG, positionMs: 90000 } });
        expect(changed).not.toHaveBeenCalled();
        expect(nowPlayingTime()).toBe(90);
        mockNative.listener({ song: { ...SONG, art: 'file:///a.jpg' } });
        expect(changed).toHaveBeenCalledTimes(1);
    });

    it('keeps the place when the next song starts before it is named', async () => {
        await begin(SONG);
        mockNative.listener({ song: { ...SONG, positionMs: 0 } });
        expect(nowPlayingTime()).toBe(60);
        jest.advanceTimersByTime(300);
        mockNative.listener({ song: { ...SONG, title: '좋은 날', positionMs: 300 } });
        expect(getNowPlaying().song.title).toBe('좋은 날');
        expect(nowPlayingTime()).toBeCloseTo(0.3, 1);
    });

    it('starts over, a moment later, when the same song is played again', async () => {
        await begin(SONG);
        mockNative.listener({ song: { ...SONG, positionMs: 0 } });
        jest.advanceTimersByTime(1000);
        expect(nowPlayingTime()).toBeCloseTo(1, 1);
    });

    it('moves at once when it is asked to, in the music app too', async () => {
        await begin(SONG);
        phonePlayer.seek(12.5);
        expect(nowPlayingTime()).toBe(12.5);
        expect(mockNative.seek).toHaveBeenCalledWith(12500);
    });

    it('plays a song in an app that is there, when it can be followed', async () => {
        mockNative.access = true;
        expect(canPlayOnPhone('com.spotify.music')).toBe(true);
        expect(canPlayOnPhone('com.iloen.melon')).toBe(false);
        expect(canPlayOnPhone(undefined)).toBe(false);
        mockNative.access = false;
        expect(canPlayOnPhone('com.spotify.music')).toBe(false);
        const song = { app: 'com.spotify.music', title: '밤편지', artist: 'IU', mediaId: 'spotify:track:1' };
        expect(await playOnPhone(song)).toBe(true);
        expect(mockNative.playSong).toHaveBeenCalledWith('com.spotify.music', '밤편지', 'IU', 'spotify:track:1');
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        mockNative.playSong.mockRejectedValueOnce(new Error('gone'));
        expect(await playOnPhone(song)).toBe(false);
        warn.mockRestore();
    });

    it('stops following in the background and when nothing watches', async () => {
        await begin(SONG);
        mockAppStateListener('background');
        expect(mockNative.stop).toHaveBeenCalledTimes(1);
        expect(mockNative.listener).toBeNull();
    });
});

describe('coverTint', () => {
    const light = (rgb) => {
        const [r, g, b] = rgb.match(/\d+/g).map(Number).map((v) => {
            const c = v / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

    it('reads in light, sepia and dark whatever the cover', () => {
        ['#000000', '#ffffff', '#ff0000', '#00ff44', '#3b4a6b', '#f7e017', null, 'nonsense'].forEach((color) => {
            const day = coverTint(color, { page: '#fbf9f8' });
            const sepia = coverTint(color, { page: '#f4ecd8' });
            const night = coverTint(color, { page: '#11151c', dark: true });
            expect(contrast(light(day), light('rgb(68, 71, 75)'))).toBeGreaterThan(4.5);
            expect(contrast(light(sepia), light('rgb(87, 72, 57)'))).toBeGreaterThan(4.5);
            expect(contrast(light(night), light('rgb(197, 198, 203)'))).toBeGreaterThan(4.5);
        });
    });
});
