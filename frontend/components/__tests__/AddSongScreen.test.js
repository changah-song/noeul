import React from 'react';
import renderer, { act } from 'react-test-renderer';

// Adding a song: one tap on a search result adds it (and the caller opens it
// playing); no result leads to the web, never to a form.

jest.mock('react-native-webview', () => {
  const ReactLocal = require('react');
  const WebView = ReactLocal.forwardRef((props, ref) => {
    ReactLocal.useImperativeHandle(ref, () => ({ injectJavaScript: () => {}, goBack: () => {} }));
    return ReactLocal.createElement('WebView', props);
  });
  return { WebView };
});
jest.mock('@expo/vector-icons', () => ({ Feather: () => null }), { virtual: true });
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}), { virtual: true });
jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({
    t: (key, params) => (params ? `${key} ${Object.values(params).join(' ')}` : key),
  }),
}));
jest.mock('../../theme', () => ({
  useTheme: () => ({ colors: new Proxy({}, { get: () => '#000000' }) }),
  serifForText: () => null,
  fontFamilies: {},
  Motion: { pressedOpacity: 0.7 },
  Spacing: new Proxy({}, { get: () => 8 }),
}));
jest.mock('../../i18n/userFacing', () => ({ localizeStoredPlaceholder: (value) => value }));
jest.mock('../../services/api/songSearch', () => ({ searchSongs: jest.fn() }));

const { searchSongs } = require('../../services/api/songSearch');
const AddSongScreen = require('../Songs/AddSongScreen').default;

const palette = new Proxy({}, { get: () => '#000000' });
const spring = { id: 'r1', title: '봄날', artist: 'BTS', album: 'YNWA', lyrics: '보고 싶다', syncedLyrics: '[00:01.00]보고 싶다', duration: 274 };
const night = { id: 'r2', title: '밤편지', artist: 'IU', album: '', lyrics: '이 밤 그날의' };
const instrumental = { id: 'r3', title: '봄날 (Inst.)', artist: 'BTS', album: '', lyrics: '' };

const render = async (props = {}) => {
  let tree;
  await act(async () => {
    tree = renderer.create(
      <AddSongScreen visible language="ko" palette={palette} isInLibrary={() => false} onClose={() => {}} onAdd={() => {}} {...props} />
    );
  });
  return tree;
};

const typeQuery = async (tree, text) => {
  const input = tree.root.find((node) => node.props.accessibilityLabel === 'home.songSearchPlaceholder' && typeof node.props.onChangeText === 'function');
  await act(async () => input.props.onChangeText(text));
  await act(async () => { jest.advanceTimersByTime(700); });
  await act(async () => {});
};

describe('AddSongScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    searchSongs.mockReset();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('adds a result with one tap, timed lyrics included, and drops results without lyrics', async () => {
    searchSongs.mockResolvedValue([spring, instrumental]);
    const onAdd = jest.fn();
    const tree = await render({ onAdd });
    expect(JSON.stringify(tree.toJSON())).toContain('home.songSearchHint');

    await typeQuery(tree, '보고 싶다 이렇게');
    expect(searchSongs).toHaveBeenCalledWith({ query: '보고 싶다 이렇게', language: 'ko' });
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('봄날');
    expect(json).not.toContain('Inst.');

    const row = tree.root.find((node) => node.props.accessibilityLabel === '봄날, home.songSearchAdd' && typeof node.props.onPress === 'function');
    await act(async () => row.props.onPress());
    expect(onAdd).toHaveBeenCalledWith(spring);
  });

  it('marks a song already in the library', async () => {
    searchSongs.mockResolvedValue([spring, night]);
    const tree = await render({ isInLibrary: (song) => song.title === '밤편지' });
    await typeQuery(tree, '노래');
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === '밤편지, home.songSearchOpen').length).toBeGreaterThan(0);
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === '봄날, home.songSearchAdd').length).toBeGreaterThan(0);
  });

  it('offers the web, not a form, when nothing matches', async () => {
    searchSongs.mockResolvedValue([]);
    const tree = await render();
    await typeQuery(tree, '없는 노래 가사 한 줄');
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('home.songSearchNoMatch 없는 노래 가사 한 줄');
    expect(json).toContain('home.songWebSearch');
    expect(json).not.toContain('common.lyrics');
    expect(tree.root.findAllByType('TextInput').length).toBe(1);

    const web = tree.root.find((node) => node.props.accessibilityLabel === 'home.songWebSearch' && typeof node.props.onPress === 'function');
    await act(async () => web.props.onPress());
    const browser = tree.root.find((node) => node.props.query === '없는 노래 가사 한 줄' && typeof node.props.onAdd === 'function');
    expect(browser.props.visible).toBe(true);
  });

  it('ignores an answer to a search the reader has typed past', async () => {
    let resolveFirst;
    searchSongs
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce([night]);
    const tree = await render();
    await typeQuery(tree, '봄날');
    await typeQuery(tree, '밤편지');
    await act(async () => resolveFirst([spring]));
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('밤편지');
    expect(json).not.toContain('YNWA');
  });
});
