import React from 'react';
import { Animated, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';

// The finish of the song screens: the player and the lyrics move as one, the
// video is covered until it has a picture, and a search keeps its results.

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
jest.mock('../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key) => key }) }));
jest.mock('../../hooks/useReduceMotion', () => ({ __esModule: true, default: () => mockReduceMotion }));
jest.mock('../../services/api/songSearch', () => ({ searchSongs: jest.fn() }));

let mockReduceMotion = false;

const SongStage = require('../Songs/SongStage').default;
const SongPlayer = require('../Songs/SongPlayer').default;
const AddSongScreen = require('../Songs/AddSongScreen').default;
const { searchSongs } = require('../../services/api/songSearch');

const colors = new Proxy({}, { get: () => '#101010' });
const flat = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
const byTestID = (tree, id) => tree.root.findAll((node) => node.props.testID === id && typeof node.type !== 'string');
const layout = (node, height) => act(async () => node.props.onLayout({ nativeEvent: { layout: { width: 400, height } } }));

beforeEach(() => {
  jest.useFakeTimers();
  mockReduceMotion = false;
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('SongStage', () => {
  const Lyrics = <Text>lyrics</Text>;
  const Player = <Text>player</Text>;
  const room = (tree) => flat(byTestID(tree, 'song-lyrics')[0].props.style).bottom;
  const area = (tree) => byTestID(tree, 'song-player-area')[0];
  const render = async (player) => {
    let tree;
    await act(async () => { tree = renderer.create(<SongStage player={player}>{Lyrics}</SongStage>); });
    return tree;
  };
  // Animations wait to be finished by hand.
  const holdAnimations = () => {
    const done = [];
    jest.spyOn(Animated, 'parallel').mockImplementation(() => ({
      start: (callback) => done.push(callback),
      stop: () => {},
    }));
    return () => act(async () => { done.splice(0).forEach((callback) => callback({ finished: true })); });
  };

  it('gives the lyrics their new height only once the player is down', async () => {
    const finish = holdAnimations();
    const tree = await render(null);
    expect(area(tree)).toBeUndefined();
    await act(async () => tree.update(<SongStage player={Player}>{Lyrics}</SongStage>));
    await layout(area(tree), 280);
    expect(room(tree)).toBe(0);
    await finish();
    expect(room(tree)).toBe(280);
  });

  it('gives the height back before the player goes, and keeps the player until it has gone', async () => {
    const tree = await render(Player);
    // There from the start: no way down.
    await layout(area(tree), 280);
    expect(room(tree)).toBe(280);

    const finish = holdAnimations();
    await act(async () => tree.update(<SongStage player={null}>{Lyrics}</SongStage>));
    expect(room(tree)).toBe(0);
    expect(area(tree).props.pointerEvents).toBe('none');
    expect(JSON.stringify(tree.toJSON())).toContain('player');
    await finish();
    expect(area(tree)).toBeUndefined();
  });

  it('stays open when it is opened again on its way out', async () => {
    const tree = await render(Player);
    await layout(area(tree), 280);
    const finish = holdAnimations();
    await act(async () => tree.update(<SongStage player={null}>{Lyrics}</SongStage>));
    await act(async () => tree.update(<SongStage player={Player}>{Lyrics}</SongStage>));
    await finish();
    expect(area(tree)).toBeDefined();
    expect(room(tree)).toBe(280);
  });

  it('is simply there, or gone, with reduced motion', async () => {
    mockReduceMotion = true;
    const parallel = jest.spyOn(Animated, 'parallel');
    const tree = await render(null);
    await act(async () => tree.update(<SongStage player={Player}>{Lyrics}</SongStage>));
    await layout(area(tree), 280);
    expect(room(tree)).toBe(280);
    await act(async () => tree.update(<SongStage player={null}>{Lyrics}</SongStage>));
    expect(area(tree)).toBeUndefined();
    expect(parallel).not.toHaveBeenCalled();
  });
});

describe('SongPlayer', () => {
  beforeEach(() => {
    jest.spyOn(Animated, 'timing').mockImplementation(() => ({
      start: (callback) => callback?.({ finished: true }),
      stop: () => {},
    }));
    jest.spyOn(Animated, 'loop').mockImplementation(() => ({ start: () => {}, stop: () => {} }));
  });
  const covered = (tree) => byTestID(tree, 'song-player-cover').length > 0;
  const render = async () => {
    let tree;
    await act(async () => { tree = renderer.create(<SongPlayer videoId="v1" colors={colors} />); });
    return tree;
  };

  it('covers the black page until the video is ready', async () => {
    const tree = await render();
    expect(covered(tree)).toBe(true);
    await act(async () => tree.root.findByType('WebView').props.onMessage({ nativeEvent: { data: '{"type":"ready"}' } }));
    await act(async () => { jest.advanceTimersByTime(1500); });
    expect(covered(tree)).toBe(false);
    await act(async () => tree.unmount());
  });

  it('does not cover it for ever', async () => {
    const tree = await render();
    await act(async () => { jest.advanceTimersByTime(8000); });
    expect(covered(tree)).toBe(false);
    await act(async () => tree.unmount());
  });
});

describe('AddSongScreen', () => {
  it('keeps the last results while the next ones are looked up', async () => {
    searchSongs
      .mockResolvedValueOnce([{ id: 'r1', title: 'First song', artist: 'A', lyrics: 'la' }])
      .mockImplementationOnce(() => new Promise(() => {}));
    let tree;
    await act(async () => {
      tree = renderer.create(
        <AddSongScreen visible language="ko" palette={colors} isInLibrary={() => false} onClose={() => {}} onAdd={() => {}} />
      );
    });
    const type = async (text) => {
      const input = tree.root.find((node) => node.props.accessibilityLabel === 'home.songSearchPlaceholder' && typeof node.props.onChangeText === 'function');
      await act(async () => input.props.onChangeText(text));
      await act(async () => { jest.advanceTimersByTime(700); });
    };
    await type('first');
    expect(JSON.stringify(tree.toJSON())).toContain('First song');
    await type('first so');
    expect(JSON.stringify(tree.toJSON())).toContain('First song');
    await act(async () => tree.unmount());
  });
});
