import React from 'react';
import renderer, { act } from 'react-test-renderer';

// The in-app lyrics browser hands the page's selection back as the song's
// title, artist or lyrics, whichever button the reader taps.

const injected = [];
jest.mock('react-native-webview', () => {
  const ReactLocal = require('react');
  const WebView = ReactLocal.forwardRef((props, ref) => {
    ReactLocal.useImperativeHandle(ref, () => ({
      injectJavaScript: (code) => injected.push(code),
      goBack: () => {},
    }));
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
}));

const LyricWebSearch = require('../Songs/LyricWebSearch').default;
const { cleanNameSelection, lyricSearchUrl } = require('../Songs/LyricWebSearch');

const pressByLabel = (tree, label) => act(async () => {
  tree.root.find((node) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function').props.onPress();
});

const pageSends = (tree, message) => act(async () => {
  tree.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify(message) } });
});

describe('LyricWebSearch', () => {
  beforeEach(() => {
    injected.length = 0;
  });

  const addButton = (tree) => tree.root.find((node) => node.props.accessibilityLabel === 'song.web.addAndPlay' && typeof node.props.onPress === 'function');

  it('fills the title, artist and lyrics slots from the page, then adds the song', async () => {
    const onAdd = jest.fn();
    let tree;
    await act(async () => {
      tree = renderer.create(
        <LyricWebSearch visible query="밤편지" language="ko" onClose={() => {}} onAdd={onAdd} />
      );
    });
    // Nothing to add yet.
    expect(addButton(tree).props.disabled).toBe(true);

    await pressByLabel(tree, 'song.web.useAs common.title');
    expect(injected.pop()).toContain('"title"');
    await pageSends(tree, { type: 'selection', target: 'title', text: '  밤편지\n' });

    await pressByLabel(tree, 'song.web.useAs common.artist');
    expect(injected.pop()).toContain('"artist"');
    await pageSends(tree, { type: 'selection', target: 'artist', text: 'IU\n(아이유)' });
    // A title without lyrics can't be added.
    expect(addButton(tree).props.disabled).toBe(true);

    await pressByLabel(tree, 'song.web.useAs common.lyrics');
    expect(injected.pop()).toContain('"lyrics"');
    await pageSends(tree, { type: 'selection', target: 'lyrics', text: '이 밤 그날의\r\n\n\n\n반딧불을' });

    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('밤편지');
    expect(json).toContain('IU (아이유)');
    expect(json).toContain('이 밤 그날의');
    expect(addButton(tree).props.disabled).toBe(false);
    await act(async () => addButton(tree).props.onPress());
    expect(onAdd).toHaveBeenCalledWith({ title: '밤편지', artist: 'IU (아이유)', lyrics: '이 밤 그날의\n\n반딧불을' });
  });

  it('a new selection replaces what a slot had, and an empty one is refused', async () => {
    const onAdd = jest.fn();
    let tree;
    await act(async () => {
      tree = renderer.create(<LyricWebSearch visible query="" language="ko" onClose={() => {}} onAdd={onAdd} />);
    });
    await pageSends(tree, { type: 'selection', target: 'title', text: 'Wrong' });
    await pageSends(tree, { type: 'selection', target: 'title', text: 'Right' });
    await pageSends(tree, { type: 'selection', target: 'lyrics', text: '   ' });
    // Said in the app's own message bar.
    expect(require('../../services/messageBar').getMessage().text).toBe('song.web.selectFirst');
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('Right');
    expect(json).not.toContain('Wrong');
    expect(addButton(tree).props.disabled).toBe(true);
  });

  it('cleans names and builds the search', () => {
    expect(cleanNameSelection(' Through\n the   Night ')).toBe('Through the Night');
    expect(lyricSearchUrl('밤편지', 'ko')).toBe(`https://www.google.com/search?q=${encodeURIComponent('밤편지 가사')}`);
  });
});
