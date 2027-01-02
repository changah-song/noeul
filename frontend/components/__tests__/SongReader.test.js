import React from 'react';
import renderer, { act } from 'react-test-renderer';

// Smoke test for the song reader's parity with the book reader: it renders the
// native reader with saved-word highlights AND level underlines, the lookup
// panel follows the book reader's tap rules, held words get the book's menu,
// and the options menu carries the shared reader settings.

jest.mock('@expo/vector-icons', () => {
  const icon = () => null;
  return { Feather: icon, MaterialIcons: icon, MaterialCommunityIcons: icon };
}, { virtual: true });
jest.mock('../ui/ColorSlider', () => () => null);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
}), { virtual: true });
jest.mock('../../contexts/AppContext', () => ({
  useAppContext: () => ({
    targetLanguage: 'ko',
    chineseScript: 'simplified',
    interfaceLanguage: 'en',
    isDarkMode: false,
  }),
}));
jest.mock('../../contexts/LocalOwnerContext', () => ({
  useLocalOwner: () => ({ activeOwnerId: 'owner-1' }),
}));
jest.mock('../../services/songPreprocess', () => ({
  ensureSongPreprocessed: jest.fn(() => Promise.resolve()),
  getSongBookUri: (id) => (id ? `song:${id}` : null),
}));
jest.mock('../Read/TopSection/TopSection', () => {
  const ReactLocal = require('react');
  return (props) => ReactLocal.createElement('LookupPanel', props);
});
jest.mock('../Read/SavedWordsPanel', () => () => null);
jest.mock('../Read/SelectionExplainPanel', () => {
  const ReactLocal = require('react');
  return (props) => ReactLocal.createElement('ExplainPanel', props);
});
// The player's network calls and the WebView player (no Supabase in CI).
jest.mock('../../services/api/songSearch', () => ({ searchSongs: jest.fn(async () => []) }));
jest.mock('../../services/api/songVideo', () => ({ findSongVideo: jest.fn(async () => null) }));
jest.mock('../../services/chapterTranslations', () => {
  const done = new Set();
  return {
    chapterTranslations: {
      peek: (text) => (done.has(text) ? `EN ${text}` : null),
      prefetchChapter: jest.fn(async ({ paragraphs }) => {
        paragraphs.forEach((text) => done.add(text));
        return { total: paragraphs.length, done: paragraphs.length };
      }),
    },
  };
});
const mockPlayerCalls = [];
jest.mock('../Songs/SongPlayer', () => {
  const ReactLocal = require('react');
  const Player = ReactLocal.forwardRef((props, ref) => {
    ReactLocal.useImperativeHandle(ref, () => ({
      play: () => mockPlayerCalls.push('play'),
      pause: () => mockPlayerCalls.push('pause'),
      seek: () => {},
      setRate: () => {},
    }));
    return ReactLocal.createElement('SongPlayer', props);
  });
  return { __esModule: true, default: Player, PLAYER_STATE: { PLAYING: 1, BUFFERING: 3 } };
});
let mockNow = { supported: true, access: true, song: null };
const mockNowListeners = new Set();
const mockPhoneCalls = [];
const mockInstalled = [{ app: 'com.spotify.music', appName: 'Spotify' }];
let mockStarts = true;
jest.mock('../../services/nowPlaying', () => ({
  getNowPlaying: () => mockNow,
  subscribeNowPlaying: (listener) => {
    mockNowListeners.add(listener);
    return () => mockNowListeners.delete(listener);
  },
  nowPlayingTime: () => 6,
  openMusicApp: () => mockPhoneCalls.push('open'),
  canPlayOnPhone: (app) => mockInstalled.some((item) => item.app === app),
  installedMusicApps: () => mockInstalled,
  musicAppIcon: async () => null,
  playOnPhone: async ({ app, title, mediaId }) => {
    mockPhoneCalls.push(`start ${app} ${title} ${mediaId}`);
    return mockStarts;
  },
  phonePlayer: {
    play: () => mockPhoneCalls.push('play'),
    pause: () => mockPhoneCalls.push('pause'),
    seek: (time) => mockPhoneCalls.push(`seek ${time}`),
    setRate: () => {},
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) },
}));
const mockMarks = { add: jest.fn(async () => ({ id: 'h1' })), rows: [] };
jest.mock('../../hooks/useBookHighlights', () => ({
  __esModule: true,
  default: (args) => {
    mockMarks.args = args;
    return {
      highlights: mockMarks.rows, forReader: mockMarks.rows, add: mockMarks.add,
      recolor: jest.fn(), setNote: jest.fn(), remove: jest.fn(), restore: jest.fn(), flash: jest.fn(),
    };
  },
}));
jest.mock('../Read/HoldMenu', () => {
  const ReactLocal = require('react');
  return (props) => ReactLocal.createElement('HoldMenu', props);
});
jest.mock('../Read/NoteEditor', () => {
  const ReactLocal = require('react');
  return (props) => ReactLocal.createElement('NoteEditor', props);
});
jest.mock('../../services/haptics', () => ({
  tapSelect: jest.fn(),
  tapCommit: jest.fn(),
  tapUndo: jest.fn(),
}));
jest.mock('../../services/Database', () => ({
  applyExposureBatch: jest.fn(() => Promise.resolve()),
  getBookSavedWords: jest.fn(() => Promise.resolve([{ id: 1, word: '사랑' }])),
  getBookWordCandidates: jest.fn(() => Promise.resolve([])),
  getSavedWords: jest.fn(() => Promise.resolve(['사랑'])),
  lookupBookHighlightSurfaces: jest.fn(() => Promise.resolve([{ surface: '사랑해' }])),
  lookupBookWordEvidence: jest.fn(() => Promise.resolve([])),
  recordVocabContextForSurface: jest.fn(() => Promise.resolve(null)),
  getProfileAbility: jest.fn(() => Promise.resolve({ theta: -2 })),
  getReaderLevel: jest.fn(() => Promise.resolve({ theta: -2, variance: 0.3, lookupRate: 0.5, guessRate: 0.05 })),
  onReaderLevelChanged: jest.fn(() => () => {}),
  lookupKnowledgeEvidence: jest.fn(() => Promise.resolve([])),
  getSavedWordFades: jest.fn(() => Promise.resolve(new Map())),
  getBookLookupWords: jest.fn(() => Promise.resolve([])),
  recordSavedWordSightings: jest.fn(() => Promise.resolve({ faded: new Map(), learned: [] })),
  resetSavedWordFade: jest.fn(() => Promise.resolve(0)),
  getWordDifficulties: jest.fn(() => Promise.resolve({})),
  lookupBookLevelSurfaces: jest.fn(() => Promise.resolve([
    { surface: '그리움', level_rank: 3, stem_count: 1 },
  ])),
}));
jest.mock('../../modules/native-epub-reader/src/NativeEpubReaderView', () => {
  const ReactLocal = require('react');
  const View = ReactLocal.forwardRef((props, ref) => ReactLocal.createElement('NativeReader', { ...props, ref }));
  return { __esModule: true, default: View, supportsImperativeFocusNav: false, sendFocusNavCommand: jest.fn() };
});

require('react-native').Platform.OS = 'android';
const SongReader = require('../Songs/SongReader').default;
const Database = require('../../services/Database');

const flush = () => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});

const pressByLabel = (tree, label) => act(async () => {
  tree.root
    .findAll((node) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0]
    .props.onPress();
});

// The first render loads the whole reader, which can pass the default five
// seconds on a cold, busy machine.
jest.setTimeout(30000);

describe('SongReader', () => {
  let tree;
  const song = { id: 's1', title: '노래', artist: 'IU', lyrics: '사랑해\n그리움', savedTerms: [] };

  beforeEach(async () => {
    await act(async () => {
      tree = renderer.create(<SongReader song={song} onClose={() => {}} />);
    });
    await flush();
  });

  afterEach(async () => {
    await act(async () => tree.unmount());
  });

  const reader = () => tree.root.findByType('NativeReader');
  const panel = () => tree.root.findByType('LookupPanel');

  it('draws saved-word highlights and level underlines from the song index', () => {
    expect(reader().props.renderMode).toBe('continuous');
    expect(reader().props.highlightTerms).toEqual(expect.arrayContaining(['사랑', '사랑해']));
    expect(reader().props.levelTerms.map((term) => term.text)).toEqual(['그리움']);
    expect(Database.lookupBookLevelSurfaces).toHaveBeenCalledWith(
      'owner-1',
      'song:s1',
      expect.any(Number),
      { language: 'ko' }
    );
  });

  it('closes the open lookup panel on the next word tap instead of opening a new lookup', async () => {
    await act(async () => reader().props.onWordSelected({ text: '그리움', sentence: '그리움' }));
    expect(panel().props.highlightedWord).toBe('그리움');

    await act(async () => reader().props.onWordSelected({ text: '사랑해', sentence: '사랑해' }));
    expect(panel().props.highlightedWord).toBe('');
  });

  it('saves the open word on a second tap, as the book reader does', async () => {
    await act(async () => reader().props.onWordSelected({ text: '그리움', sentence: '그리움' }));
    const toggle = jest.fn();
    panel().props.saveToggleRef.current = toggle;

    // Native marks a second tap on the same word with `again`.
    await act(async () => reader().props.onWordSelected({ text: '그리움', sentence: '그리움', again: true }));
    expect(toggle).toHaveBeenCalledTimes(1);
    // The panel stays open on the word.
    expect(panel().props.highlightedWord).toBe('그리움');

    // A tap on another copy of the word (no `again`) only closes the panel.
    await act(async () => reader().props.onWordSelected({ text: '그리움', sentence: '그리움' }));
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(panel().props.highlightedWord).toBe('');
  });

  describe('with words held', () => {
    const held = {
      text: '그리움', spineIndex: 0, blockId: 'song-lyric-line-1', sourceStartOffset: 0, sourceEndOffset: 3,
      box: { x: 10, y: 200, width: 60, height: 24 },
    };
    const menu = () => tree.root.findByType('HoldMenu');

    it('brings up the book\'s menu, and explains only when asked', async () => {
      await act(async () => reader().props.onTextSelected(held));
      expect(panel().props.highlightedWord).toBe('');
      expect(menu().props).toMatchObject({ visible: true, canMark: true, box: held.box });
      const explain = () => tree.root.findByType('ExplainPanel').props;
      expect(explain().text).toBe('');

      await act(async () => menu().props.onExplain());
      expect(menu().props.visible).toBe(false);
      // Native sent no sentence: the lyric line the selection sits in.
      expect(explain()).toMatchObject({ text: '그리움', sentence: '그리움' });

      // The next word tap only closes it.
      await act(async () => reader().props.onWordSelected({ text: '사랑해', sentence: '사랑해' }));
      expect(explain().text).toBe('');
      expect(panel().props.highlightedWord).toBe('');
    });

    it('steps aside while the selection is dragged', async () => {
      await act(async () => reader().props.onTextSelected(held));
      await act(async () => reader().props.onSelectionDrag({ active: true }));
      expect(menu().props.visible).toBe(false);
      await act(async () => reader().props.onSelectionDrag({ active: false }));
      expect(menu().props.visible).toBe(true);
    });

    it('highlights them in the song, and keeps a song only being looked at', async () => {
      const onAdd = jest.fn();
      await act(async () => tree.update(<SongReader song={song} onAdd={onAdd} onClose={() => {}} />));
      await act(async () => reader().props.onTextSelected(held));
      await act(async () => menu().props.onPickColor('yellow'));
      await flush();
      expect(mockMarks.args.bookUri).toBe('song:s1');
      expect(mockMarks.add).toHaveBeenCalledTimes(1);
      expect(onAdd).toHaveBeenCalledTimes(1);
    });

    it('opens the note editor on them', async () => {
      await act(async () => reader().props.onTextSelected(held));
      await act(async () => menu().props.onNote());
      await flush();
      expect(tree.root.findByType('NoteEditor').props.draft).toBeTruthy();
      expect(menu().props.visible).toBe(false);
    });
  });

  it('draws each line\'s translation under it as an inert block', () => {
    const blocks = reader().props.chapterBlocks;
    expect(blocks.map((block) => block.text)).toEqual(['사랑해', 'EN 사랑해', '그리움', 'EN 그리움']);
    expect(blocks[1].styleTokens.inert).toBe(true);
    expect(blocks[0].styleTokens.inert).toBeUndefined();
  });

  it('only scrolls, with no focus button and no page turns to set', async () => {
    expect(reader().props.renderMode).toBe('continuous');
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'Focus mode')).toHaveLength(0);
    await pressByLabel(tree, 'Song options');
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('Font size');
    expect(json).not.toContain('Page turns');
  });

  it('keeps saved words in the menu, as the book reader does', async () => {
    expect(tree.root.findAll((node) => /^Saved/.test(node.props.accessibilityLabel || ''))).toHaveLength(0);
    await pressByLabel(tree, 'Song options');
    expect(JSON.stringify(tree.toJSON())).toContain('Saved (1)');
    await pressByLabel(tree, 'Words');
    expect(JSON.stringify(tree.toJSON())).toContain('Line translations');
  });

  it('plays a synced song in the native reader, with the sung line lit there', async () => {
    const synced = {
      ...song,
      id: 's2',
      video: { id: 'vid', rules: 2 },
      syncedLyrics: '[00:01.00]사랑해\n[00:05.00]그리움',
    };
    await act(async () => tree.update(<SongReader song={synced} onClose={() => {}} />));
    await flush();
    expect(tree.root.findAllByType('NativeReader')).toHaveLength(1);
    expect(reader().props.renderMode).toBe('continuous');
    // Before the first line is sung nothing is lit.
    expect(reader().props.songLine).toEqual({ blockIds: [], follow: 0 });
  });

  it('turns lyric tracking off while the song plays, and back on', async () => {
    const synced = {
      ...song,
      id: 's3',
      video: { id: 'vid', rules: 2 },
      syncedLyrics: '[00:01.00]사랑해\n[00:05.00]그리움',
    };
    await act(async () => tree.update(<SongReader song={synced} onClose={() => {}} />));
    await flush();
    expect(reader().props.songLine).not.toBeNull();

    await pressByLabel(tree, 'Follow the song');
    expect(reader().props.songLine).toBeNull();
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'Lyric timing')).toHaveLength(0);

    await pressByLabel(tree, 'Follow the song');
    expect(reader().props.songLine).toEqual({ blockIds: [], follow: 0 });
  });

  it('says when no video is the song, and offers a pasted link (no editing)', async () => {
    // The default song has no video yet and the lookup finds none.
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('No YouTube video matches this title and artist.');
    expect(json).toContain('노래 · IU');
    expect(json).toContain('Paste a YouTube link');
    expect(json).not.toContain('Edit title & artist');
  });

  it('plays a just-added song once its player is ready, and only then', async () => {
    const userVideo = { id: 'vid1', title: '', channel: '', duration: null, source: 'user' };
    mockPlayerCalls.length = 0;
    await act(async () => tree.update(<SongReader song={{ ...song, id: 'a1', video: userVideo }} autoPlay onClose={() => {}} />));
    await flush();
    const player = () => tree.root.find((node) => node.type === 'SongPlayer');
    await act(async () => player().props.onReady({}));
    expect(mockPlayerCalls).toEqual(['play']);
    // A second ready (the page reloading) doesn't start it again.
    await act(async () => player().props.onReady({}));
    expect(mockPlayerCalls).toEqual(['play']);

    mockPlayerCalls.length = 0;
    await act(async () => tree.update(<SongReader song={{ ...song, id: 'a2', video: userVideo }} onClose={() => {}} />));
    await flush();
    await act(async () => player().props.onReady({}));
    expect(mockPlayerCalls).toEqual([]);
  });

  it('plays a YouTube link the reader pastes', async () => {
    const onSongUpdate = jest.fn();
    await act(async () => tree.update(<SongReader song={{ ...song, id: 's4' }} onClose={() => {}} onSongUpdate={onSongUpdate} />));
    await flush();
    await pressByLabel(tree, 'Paste a YouTube link');
    const input = tree.root.find((node) => node.props.accessibilityLabel === 'Paste a YouTube link' && typeof node.props.onChangeText === 'function');
    await act(async () => input.props.onChangeText('https://youtu.be/BzYnNdJhZQw?si=x'));
    await pressByLabel(tree, 'Play');
    expect(onSongUpdate).toHaveBeenLastCalledWith({
      video: { id: 'BzYnNdJhZQw', title: '', channel: '', duration: null, source: 'user' },
    });
  });

  it('says in its own dialog when a pasted link is not a video', async () => {
    const { getDialog, cancelDialog } = require('../../services/dialog');
    await pressByLabel(tree, 'Paste a YouTube link');
    const input = tree.root.find((node) => node.props.accessibilityLabel === 'Paste a YouTube link' && typeof node.props.onChangeText === 'function');
    await act(async () => input.props.onChangeText('abc'));
    await pressByLabel(tree, 'Play');
    expect(getDialog()).toEqual(expect.objectContaining({ body: "That isn't a YouTube video link." }));
    await act(async () => cancelDialog());
  });

  it('asks in its own dialog before deleting the song', async () => {
    const { getDialog, confirmDialog } = require('../../services/dialog');
    const onSongDelete = jest.fn();
    await act(async () => tree.update(<SongReader song={song} onClose={() => {}} onSongDelete={onSongDelete} />));
    const sheet = tree.root.find((node) => Array.isArray(node.props.actions) && node.props.onSettingChange);
    await act(async () => sheet.props.actions.find((action) => action.key === 'delete').onPress());
    expect(getDialog()).toEqual(expect.objectContaining({ title: 'Delete song', destructive: true }));
    expect(onSongDelete).not.toHaveBeenCalled();
    await act(async () => confirmDialog());
    expect(onSongDelete).toHaveBeenCalledTimes(1);
  });

  it('keeps the translations\' rows free until they come', async () => {
    const { chapterTranslations } = require('../../services/chapterTranslations');
    let arrive;
    chapterTranslations.prefetchChapter.mockImplementationOnce(() => new Promise((resolve) => { arrive = resolve; }));
    await act(async () => tree.update(<SongReader song={{ ...song, id: 'w1', lyrics: '새로운 줄' }} onClose={() => {}} />));
    await flush();
    expect(reader().props.chapterBlocks).toHaveLength(2);
    expect(reader().props.chapterBlocks[1].text).toBe(' ');
    // They never came: the row goes.
    await act(async () => arrive());
    await flush();
    expect(reader().props.chapterBlocks).toHaveLength(1);
  });

  it('asks again for a video found under older, looser rules', async () => {
    const { findSongVideo } = require('../../services/api/songVideo');
    findSongVideo.mockClear();
    await act(async () => tree.update(<SongReader song={{ ...song, id: 's5', video: { id: 'old' } }} onClose={() => {}} />));
    await flush();
    expect(findSongVideo).toHaveBeenCalledWith(expect.objectContaining({ title: '노래', artist: 'IU' }));
    findSongVideo.mockClear();
    await act(async () => tree.update(<SongReader song={{ ...song, id: 's6', video: { id: 'mine', source: 'user' } }} onClose={() => {}} />));
    await flush();
    expect(findSongVideo).not.toHaveBeenCalled();
  });

  it('opens the shared reader options menu', async () => {
    await pressByLabel(tree, 'Song options');
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('Song settings');
    expect(json).not.toContain('Edit lyrics');
    expect(json).toContain('Delete song');
    expect(json).toContain('Font size');
  });

  describe('with the song playing in a music app', () => {
    const timed = {
      ...song, id: 's9', syncedLyrics: '[00:01.00]사랑해\n[00:05.00]그리움', video: { id: 'abc', rules: 99 },
    };
    const phoneSong = { key: 'p1', title: '노래', artist: 'IU', appName: 'Spotify', playing: true };
    const follow = { title: '노래', artist: 'IU' };
    const open = async (props) => {
      await act(async () => { tree = renderer.create(<SongReader song={timed} follow={follow} onClose={() => {}} {...props} />); });
      await flush();
    };
    const play = (next) => act(async () => {
      mockNow = { ...mockNow, song: next };
      mockNowListeners.forEach((listener) => listener());
    });
    const shown = () => tree.root.findAll((node) => node.type === 'Text').map((node) => [node.props.children].flat().join(''));
    const sungBlocks = () => tree.root.findAllByType('NativeReader')[0].props.songLine?.blockIds;

    beforeEach(() => {
      mockPhoneCalls.length = 0;
      mockNow = { supported: true, access: true, song: phoneSong };
    });
    afterEach(() => act(async () => tree.unmount()));

    it('follows the music app with no video, and plays and steps it there', async () => {
      await open();
      expect(tree.root.findAllByType('SongPlayer')).toHaveLength(0);
      expect(sungBlocks()[0]).toBe('song-lyric-line-1');
      await pressByLabel(tree, 'Previous line');
      expect(mockPhoneCalls).toEqual(['seek 1', 'play']);
      mockPhoneCalls.length = 0;
      await pressByLabel(tree, 'Pause');
      await pressByLabel(tree, 'Open Spotify');
      expect(mockPhoneCalls).toEqual(['pause', 'open']);
    });

    it('keeps the lyrics when the app moves on, and offers the next song\'s', async () => {
      const onShowPlaying = jest.fn();
      await open({ onShowPlaying });
      await play({ ...phoneSong, key: 'p2', title: 'Scarborough Fair' });
      expect(shown()).toEqual(expect.arrayContaining(['Scarborough Fair', 'Now playing in Spotify']));
      expect(sungBlocks()).toBeUndefined();
      await act(async () => tree.root.findAll((node) => node.type === 'Text' && node.props.children === 'Show lyrics')[0]
        .parent.parent.props.onPress?.());
      const button = tree.root.findAll((node) => node.props.onPress === onShowPlaying)[0];
      await act(async () => button.props.onPress());
      expect(onShowPlaying).toHaveBeenCalled();
      // And back again.
      await play(phoneSong);
      expect(sungBlocks()[0]).toBe('song-lyric-line-1');
    });

    const phone = { app: 'com.spotify.music', appName: 'Spotify', mediaId: 'spotify:track:1' };

    it('starts a song followed before in its app again, once it is closed', async () => {
      mockNow = { ...mockNow, song: null };
      await open({ song: { ...timed, phone } });
      expect(tree.root.findAllByType('SongPlayer')).toHaveLength(0);
      // The clock is the last song's, so no line is lit by it.
      expect(sungBlocks()).toBeUndefined();
      expect(shown()).toContain('Play on Spotify');
      await act(async () => tree.root.findAll((node) => node.type === 'Text' && node.props.children === 'Play on Spotify')[0]
        .parent.parent.props.onPress?.());
      const start = tree.root.findAll((node) => node.props.accessibilityRole === 'button' && node.props.onPress
        && node.findAll((text) => text.type === 'Text' && text.props.children === 'Play on Spotify').length > 0)[0];
      await act(async () => start.props.onPress());
      expect(mockPhoneCalls).toEqual(['start com.spotify.music 노래 spotify:track:1']);
      await play(phoneSong);
      expect(sungBlocks()[0]).toBe('song-lyric-line-1');
    });

    it('a song that has only had its video can move to the music app', async () => {
      const onPlayWith = jest.fn();
      const musicApp = { app: 'com.spotify.music', appName: 'Spotify' };
      await open({ follow: null, onPlayWith, musicApp });
      await pressByLabel(tree, 'Song options');
      const toSpotify = tree.root.findAll((node) => node.props.onPress
        && node.findAll((text) => text.type === 'Text' && text.props.children === 'Play on Spotify').length > 0);
      await act(async () => toSpotify[toSpotify.length - 1].props.onPress());
      // The menu runs it once it has closed.
      await act(async () => new Promise((resolve) => { setTimeout(resolve, 500); }));
      expect(onPlayWith).toHaveBeenCalledWith('phone');
    });

    it('asks which music app when it can\'t tell, and plays there', async () => {
      mockInstalled.push({ app: 'com.iloen.melon', appName: 'Melon' });
      const onPlayWith = jest.fn();
      await open({ follow: null, onPlayWith });
      // Each window runs what was pressed once it has closed.
      const press = async (label) => {
        await pressByLabel(tree, label);
        await act(async () => new Promise((resolve) => { setTimeout(resolve, 600); }));
        await flush();
      };
      await pressByLabel(tree, 'Song options');
      await press('Play in a music app');
      expect(shown()).toEqual(expect.arrayContaining(['Spotify', 'Melon', 'Video in Noeul']));
      await press('Melon');
      mockInstalled.pop();
      expect(onPlayWith).toHaveBeenCalledWith('phone', { app: 'com.iloen.melon', appName: 'Melon' });
    });

    it('moves to another app at once when that one is picked', async () => {
      mockInstalled.push({ app: 'com.iloen.melon', appName: 'Melon' });
      mockNow = { ...mockNow, song: { ...phoneSong, app: 'com.spotify.music' } };
      const melon = { app: 'com.iloen.melon', appName: 'Melon', mediaId: null };
      const view = (props) => <SongReader song={{ ...timed, phone }} follow={follow} onClose={() => {}} {...props} />;
      // As Home does: the choice is the song's app from the moment it is made.
      const onPlayWith = jest.fn(() => tree.update(view({ onPlayWith, musicApp: melon })));
      await open({ song: { ...timed, phone }, onPlayWith, musicApp: phone });
      const press = async (label) => {
        await pressByLabel(tree, label);
        await act(async () => new Promise((resolve) => { setTimeout(resolve, 600); }));
        await flush();
      };
      await pressByLabel(tree, 'Song options');
      await press('Music app');
      await press('Melon');
      mockInstalled.pop();
      expect(mockPhoneCalls).toContain('start com.iloen.melon 노래 null');
    });

    it('can be added to the songs, which it is not by being read', async () => {
      const onAdd = jest.fn();
      await open({ song: { ...timed, phone }, onAdd });
      const add = tree.root.findAll((node) => node.props.onPress === onAdd)[0];
      await act(async () => add.props.onPress());
      expect(onAdd).toHaveBeenCalledTimes(1);
      await act(async () => tree.update(<SongReader song={{ ...timed, phone }} follow={follow} onClose={() => {}} />));
      expect(shown()).toContain('Added');
      expect(tree.root.findAll((node) => node.props.onPress === onAdd)).toHaveLength(0);
    });

    it('lyrics said to be too fast wait, and too slow ones catch up', async () => {
      const onSongUpdate = jest.fn();
      await open({ onSongUpdate });
      // 6 s in, the second line (5 s) is lit.
      expect(sungBlocks()[0]).toBe('song-lyric-line-1');
      // In the play panel, in place of its buttons.
      expect(shown()).not.toContain('Too fast');
      await pressByLabel(tree, 'Lyric timing');
      expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'Pause')).toHaveLength(0);
      for (let tap = 0; tap < 3; tap += 1) await pressByLabel(tree, 'Lyrics: Too fast');
      expect(shown()).toContain('−1.5s');
      expect(sungBlocks()[0]).toBe('song-lyric-line-0');
      for (let tap = 0; tap < 4; tap += 1) await pressByLabel(tree, 'Lyrics: Too slow');
      expect(shown()).toContain('+0.5s');
      expect(sungBlocks()[0]).toBe('song-lyric-line-1');
      await pressByLabel(tree, 'Done');
      expect(shown()).not.toContain('Too fast');
      await act(async () => new Promise((resolve) => { setTimeout(resolve, 1250); }));
      expect(onSongUpdate).toHaveBeenCalledWith({ phoneLyricOffset: 0.5 });
    });

    it('hides its bar without stopping the music', async () => {
      await open();
      await pressByLabel(tree, 'Hide the player');
      expect(mockPhoneCalls).toEqual([]);
      expect(sungBlocks()).toBeUndefined();
    });
  });
});
