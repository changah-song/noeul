import React from 'react';
import renderer, { act } from 'react-test-renderer';

// The song playing in a music app: its bar over the books, its row in
// the Songs list, and the lookup behind both.

jest.mock('@expo/vector-icons', () => ({ Feather: () => null }), { virtual: true });
jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({
    t: (key, values) => (values ? `${key}(${Object.values(values).join(',')})` : key),
    language: 'en',
  }),
}));
let mockState = { supported: true, access: true, song: null };
const mockListeners = new Set();
jest.mock('../../services/nowPlaying', () => ({
  getNowPlaying: () => mockState,
  subscribeNowPlaying: (listener) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
  openNowPlayingAccess: jest.fn(() => true),
}));
jest.mock('../../services/api/playingSong', () => ({ findPlayingSong: jest.fn() }));

const { findPlayingSong } = require('../../services/api/playingSong');
const NowPlayingBar = require('../Home/NowPlayingBar').default;
const NowPlayingInvite = require('../Songs/NowPlayingInvite').default;
const { openNowPlayingAccess } = require('../../services/nowPlaying');
const SongList = require('../Songs/SongList').default;
const useNowPlaying = require('../../hooks/useNowPlaying').default;
const { clearPlayingSongAnswers } = require('../../hooks/useNowPlaying');

const SONG = {
  key: 'k1', title: '밤편지', artist: 'IU', duration: 253, app: 'com.spotify.music', appName: 'Spotify',
  art: null, color: '#3b4a6b', playing: true,
};
const mounted = [];
const render = async (element) => {
  let tree;
  await act(async () => { tree = renderer.create(element); });
  mounted.push(tree);
  return tree;
};
afterEach(() => act(async () => mounted.splice(0).forEach((tree) => tree.unmount())));
const texts = (tree) => tree.root.findAll((node) => node.type === 'Text').map((node) => [node.props.children].flat().join(''));
const pressText = (tree, text) => act(async () => {
  let node = tree.root.findAll((item) => item.type === 'Text' && item.props.children === text)[0];
  while (node && typeof node.props.onPress !== 'function') node = node.parent;
  node.props.onPress();
});

describe('NowPlayingBar', () => {
  it('opens the lyrics, and can be put away', async () => {
    const onOpen = jest.fn();
    const onHide = jest.fn();
    const tree = await render(<NowPlayingBar song={SONG} onOpen={onOpen} onHide={onHide} />);
    expect(texts(tree)).toEqual(expect.arrayContaining(['밤편지', 'song.playing.inApp(Spotify)']));
    await pressText(tree, '밤편지');
    expect(onOpen).toHaveBeenCalledTimes(1);
    const hide = tree.root.findAll((node) => node.props.accessibilityLabel === 'song.playing.hide' && node.props.onPress)[0];
    await act(async () => hide.props.onPress());
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('is not there with nothing playing', async () => {
    const tree = await render(<NowPlayingBar song={null} onOpen={() => {}} onHide={() => {}} />);
    expect(tree.toJSON()).toBeNull();
  });
});

describe('SongList', () => {
  const songs = [{ id: 's1', title: 'Yellow', artist: 'Coldplay' }, { id: 's2', title: '봄날', artist: 'BTS' }];
  const list = (props) => (
    <SongList songs={songs} loaded describe={(song) => song.artist} onOpenSong={() => {}} {...props} />
  );
  const playing = (found, rest) => ({ song: SONG, found: { switchTo: null, song: null, ...found }, ...rest });

  it('puts the playing song first and opens a kept song', async () => {
    const onOpenSong = jest.fn();
    const onOpen = jest.fn();
    const tree = await render(list({ onOpenSong, playing: playing({ match: 'show' }, { onOpen }) }));
    const shown = texts(tree).filter((text) => ['밤편지', 'Yellow', '봄날'].includes(text));
    expect(shown).toEqual(['밤편지', 'Yellow', '봄날']);
    await pressText(tree, '밤편지');
    expect(onOpen).toHaveBeenCalled();
    await pressText(tree, '봄날');
    expect(onOpenSong).toHaveBeenCalledWith('s2');
  });

  it('the playing song can be added without opening it, until it is one of the songs', async () => {
    const onAdd = jest.fn();
    const tree = await render(list({ playing: playing({ match: 'show' }, { onOpen: () => {}, onAdd }) }));
    await pressText(tree, 'common.add');
    expect(onAdd).toHaveBeenCalledTimes(1);
    const kept = await render(list({ playing: playing({ match: 'show' }, { onOpen: () => {}, onAdd: null }) }));
    expect(texts(kept)).not.toContain('common.add');
  });

  it('offers to switch when the song is in another language Noeul teaches', async () => {
    const onSwitch = jest.fn();
    const tree = await render(list({ playing: playing({ match: 'switch', switchTo: 'ko' }, { onSwitch }) }));
    await pressText(tree, 'song.playing.switchTo(language.ko)');
    expect(onSwitch).toHaveBeenCalledWith('ko');
  });

  it('says when it is a language without word lookups, or there are no lyrics', async () => {
    const other = await render(list({ playing: playing({ match: 'unsupported', song: { language: 'ja' } }) }));
    expect(texts(other)).toContain('song.playing.unsupported(language.ja)');
    const onSearchWeb = jest.fn();
    const none = await render(list({ playing: playing({ match: 'none' }, { onSearchWeb }) }));
    await pressText(none, 'song.playing.searchWeb');
    expect(onSearchWeb).toHaveBeenCalled();
  });
});

it('the invite goes straight to the phone\'s switch, and ✕ puts it away', async () => {
  const onDismiss = jest.fn();
  const tree = await render(<NowPlayingInvite onDismiss={onDismiss} />);
  await pressText(tree, 'song.playing.turnOn');
  expect(openNowPlayingAccess).toHaveBeenCalled();
  const close = tree.root.findAll((node) => node.props.accessibilityLabel === 'common.close' && node.props.onPress)[0];
  await act(async () => { close.props.onPress(); });
  expect(onDismiss).toHaveBeenCalled();
});

describe('useNowPlaying', () => {
  let found;
  let retry;
  const Probe = ({ language, active = true }) => {
    const now = useNowPlaying({ language, active });
    found = now.found;
    retry = now.retry;
    return null;
  };
  const wait = (ms) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
  const play = (song) => act(async () => {
    mockState = { ...mockState, song };
    mockListeners.forEach((listener) => listener());
  });

  beforeEach(() => {
    jest.useFakeTimers();
    clearPlayingSongAnswers();
    findPlayingSong.mockReset();
    mockState = { supported: true, access: true, song: SONG };
  });
  afterEach(() => jest.useRealTimers());

  it('looks a song up once, and again for another language', async () => {
    findPlayingSong.mockResolvedValue({ match: 'show', switchTo: null, song: { lyrics: 'a' } });
    const tree = await render(<Probe language="ko" />);
    expect(found.match).toBe('finding');
    await wait(700);
    expect(found.match).toBe('show');
    await play({ ...SONG, playing: false });
    await wait(700);
    expect(findPlayingSong).toHaveBeenCalledTimes(1);
    findPlayingSong.mockResolvedValue({ match: 'switch', switchTo: 'ko', song: {} });
    await act(async () => tree.update(<Probe language="en" />));
    expect(found.match).toBe('finding');
    await wait(700);
    expect(found.match).toBe('switch');
  });

  it('skips songs skipped past, and never shows one song\'s answer for another', async () => {
    findPlayingSong.mockImplementation(async ({ title }) => ({ match: title === 'B' ? 'none' : 'show', switchTo: null, song: {} }));
    await render(<Probe language="ko" />);
    await wait(200);
    await play({ ...SONG, key: 'k2', title: 'B' });
    await wait(700);
    expect(findPlayingSong).toHaveBeenCalledTimes(1);
    expect(found.match).toBe('none');
  });

  it('can be tried again after a failure', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    findPlayingSong.mockRejectedValueOnce(new Error('offline'));
    await render(<Probe language="ko" />);
    await wait(700);
    expect(found.match).toBe('error');
    findPlayingSong.mockResolvedValue({ match: 'show', switchTo: null, song: {} });
    await act(async () => retry());
    await wait(700);
    expect(found.match).toBe('show');
    warn.mockRestore();
  });
});
