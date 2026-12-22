import React from 'react';
import renderer, { act } from 'react-test-renderer';

// Guess first: a SAVED word opens with its answer under tiles; a plain lookup
// opens as before. Tapping a tile shows that part and counts it as missed;
// the timer shows the rest; closing counts what stayed covered as known.

jest.mock('@expo/vector-icons', () => ({ MaterialIcons: () => null }), { virtual: true });
jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key) => key, language: 'ko' }),
}));
jest.mock('../../contexts/AppContext', () => ({
  useAppContext: () => ({ interfaceLanguage: 'en', targetLanguage: 'en' }),
}));
jest.mock('../../contexts/LocalOwnerContext', () => ({
  useLocalOwner: () => ({ activeOwnerId: 'owner-1' }),
}));
jest.mock('../../theme', () => ({
  fontFamilies: {},
  radii: { pill: 999, md: 8, sm: 4, lg: 12 },
  spacing: { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24 },
  textStyles: new Proxy({}, { get: () => ({}) }),
  useTheme: () => ({ colors: new Proxy({}, { get: () => '#000000' }) }),
}));
jest.mock('../../services/api/client', () => ({ api: { get: jest.fn(() => new Promise(() => {})), post: jest.fn() } }));
jest.mock('../../services/appTelemetry', () => ({ logTiming: jest.fn() }));
jest.mock('../../services/Database', () => ({
  getCachedPKnown: jest.fn(async () => null),
  insertData: jest.fn(async () => {}),
  logInteractionEvent: jest.fn(async () => {}),
  lookupCacheByStems: jest.fn(async () => []),
  removeData: jest.fn(async () => {}),
  recordVocabContext: jest.fn(async () => {}),
  updateCacheRomanizations: jest.fn(async () => {}),
  vocabEntryExists: jest.fn(async () => false),
}));
jest.mock('../../services/pronunciationAudio', () => ({
  playEnglishPronunciation: jest.fn(),
  playWordPronunciation: jest.fn(),
}));
jest.mock('../../services/interfaceLanguage', () => ({ getRuntimeChineseScript: () => 'simplified' }));
jest.mock('../../services/userDataSyncQueue', () => ({ requestUserDataSync: jest.fn() }));
jest.mock('../../services/chapterTranslations', () => ({ chapterTranslations: { get: jest.fn() } }));
jest.mock('../Read/TopSection/HanjaDetails', () => ({ __esModule: true, default: () => null }));
jest.mock('../Read/TopSection/LookupLoadingSkeleton', () => ({ __esModule: true, default: () => null }));
jest.mock('../../services/dictionaryLookup', () => ({
  getEntryFallbackLanguage: () => null,
  normalizeSurfaceWordForLanguage: (word) => String(word || '').trim(),
  resolveDictionaryLookup: jest.fn(),
}));

const AsyncStorage = require('@react-native-async-storage/async-storage');
const { Text } = require('react-native');
const { resolveDictionaryLookup } = require('../../services/dictionaryLookup');
const guessFirst = require('../../services/guessFirst');
const DictionaryContent = require('../Read/TopSection/DictionaryContent').default;

const ENTRIES = {
  lantern: { stem: 'lantern', word: 'lantern', language: 'en', definition: 'a lamp in a case', gloss: 'lamp', pos: 'noun' },
  马上: { stem: '马上', word: '马上', language: 'zh', definition: 'at once; immediately', pinyin: 'mǎ shàng' },
};

// Pinyin comes in coloured spans per syllable: read nested text through.
const flatText = (children) => [].concat(children)
  .map((child) => (typeof child === 'string' || typeof child === 'number'
    ? String(child)
    : (child?.props ? flatText(child.props.children) : '')))
  .join('');
const texts = (tree) => tree.root.findAllByType(Text)
  .map((node) => flatText(node.props.children))
  .join(' | ');
const toneSpans = (tree) => tree.root.findAllByType(Text)
  .filter((node) => typeof node.props.children === 'string' && node.props.style?.color && /^[a-zü]/i.test(node.props.children.normalize('NFD')) && Object.keys(node.props.style).length === 1)
  .map((node) => [node.props.children, node.props.style.color]);
const has = (tree, testID) => tree.root.findAllByProps({ testID }).length > 0;
const press = async (tree, testID) => {
  await act(async () => {
    tree.root.findAllByProps({ testID })[0].props.onPress();
  });
};

describe('DictionaryContent guess first', () => {
  beforeEach(async () => {
    guessFirst.resetGuessFirstForTests();
    await AsyncStorage.clear();
    resolveDictionaryLookup.mockReset();
    resolveDictionaryLookup.mockImplementation(async ({ surface }) => ({
      cachedResults: [ENTRIES[surface]],
      stems: [surface],
      dictionaryData: [],
      needsLiveFetch: false,
      liveError: null,
    }));
  });

  let mounted = [];
  afterEach(async () => {
    await act(async () => {
      mounted.forEach((tree) => {
        try {
          tree.unmount();
        } catch {
          // Already unmounted by the test.
        }
      });
    });
    mounted = [];
    jest.useRealTimers();
  });

  const render = async ({ word = 'lantern', language = 'en', savedWords = [] } = {}) => {
    let tree;
    await act(async () => {
      tree = renderer.create(
        <DictionaryContent
          highlightedWord={word}
          sourceBook={{ language, uri: 'book-1' }}
          currentBook="book-1"
          savedWords={savedWords}
        />
      );
    });
    mounted.push(tree);
    return tree;
  };

  it('opens a word that is not saved instantly', async () => {
    const tree = await render();
    expect(has(tree, 'guess-tile-meaning')).toBe(false);
    expect(texts(tree)).toContain('lamp');
  });

  it('covers a saved word\'s meaning until its tile is tapped, and records the miss on close', async () => {
    const tree = await render({ savedWords: ['lantern'] });
    expect(has(tree, 'guess-tile-meaning')).toBe(true);
    expect(has(tree, 'guess-bar')).toBe(true);
    expect(texts(tree)).not.toContain('lamp');

    await press(tree, 'guess-tile-meaning');
    expect(texts(tree)).toContain('lamp');
    expect(has(tree, 'guess-bar')).toBe(false);

    await act(async () => {
      tree.unmount();
    });
    await act(async () => {});
    const store = guessFirst.peekGuessStore('owner-1', 'en');
    expect(store.lantern.parts.meaning).toMatchObject({ misses: 1, graduated: false });
  });

  it('counts a saved word closed with its meaning still covered as known', async () => {
    const tree = await render({ savedWords: ['lantern'] });
    await act(async () => {
      tree.unmount();
    });
    await act(async () => {});
    const store = guessFirst.peekGuessStore('owner-1', 'en');
    expect(store.lantern.parts.meaning.misses).toBe(0);
    expect(store.lantern.parts.meaning.knownDays).toHaveLength(1);
  });

  it('shows everything when the time runs out', async () => {
    jest.useFakeTimers();
    const tree = await render({ savedWords: ['lantern'] });
    expect(texts(tree)).not.toContain('lamp');
    await act(async () => {
      jest.advanceTimersByTime(guessFirst.GUESS_REVEAL_MS + 50);
    });
    expect(texts(tree)).toContain('lamp');
    expect(has(tree, 'guess-tile-meaning')).toBe(false);
  });

  it('does not cover a word saved while its panel is open', async () => {
    const tree = await render();
    expect(texts(tree)).toContain('lamp');
    await act(async () => {
      tree.update(
        <DictionaryContent
          highlightedWord="lantern"
          sourceBook={{ language: 'en', uri: 'book-1' }}
          currentBook="book-1"
          savedWords={['lantern']}
        />
      );
    });
    expect(has(tree, 'guess-tile-meaning')).toBe(false);
    expect(texts(tree)).toContain('lamp');
  });

  it('opens a graduated word instantly', async () => {
    await AsyncStorage.setItem('guessFirst:owner-1:en', JSON.stringify({
      lantern: { parts: { meaning: { knownDays: ['2026-12-01', '2026-12-02'], graduated: true, misses: 0 } } },
    }));
    const tree = await render({ savedWords: ['lantern'] });
    expect(has(tree, 'guess-tile-meaning')).toBe(false);
    expect(texts(tree)).toContain('lamp');
  });

  it('opens saved words instantly when the setting is off', async () => {
    await guessFirst.setGuessFirstEnabled(false);
    const tree = await render({ savedWords: ['lantern'] });
    expect(has(tree, 'guess-tile-meaning')).toBe(false);
  });

  it('Chinese: Tones alone shows the whole pinyin but counts only the tones as missed', async () => {
    const tree = await render({ word: '马上', language: 'zh', savedWords: ['马上'] });
    expect(has(tree, 'guess-tile-pinyin')).toBe(true);
    expect(has(tree, 'guess-tile-tones')).toBe(true);
    expect(texts(tree)).not.toContain('ma shang');
    expect(texts(tree)).not.toContain('mǎ shàng');

    await press(tree, 'guess-tile-tones');
    expect(texts(tree)).toContain('mǎ shàng');
    expect(has(tree, 'guess-tile-pinyin')).toBe(false);
    expect(has(tree, 'guess-tile-meaning')).toBe(true);

    await act(async () => {
      tree.unmount();
    });
    await act(async () => {});
    const { parts } = guessFirst.peekGuessStore('owner-1', 'zh')['马上'];
    expect(parts.tones.misses).toBe(1);
    expect(parts.pinyin.misses).toBe(0);
    expect(parts.meaning.misses).toBe(0);
  });

  it('Chinese: Pinyin shows the syllables without their tones', async () => {
    const tree = await render({ word: '马上', language: 'zh', savedWords: ['马上'] });
    await press(tree, 'guess-tile-pinyin');
    expect(texts(tree)).toContain('ma shang');
    expect(has(tree, 'guess-tile-tones')).toBe(true);
    await press(tree, 'guess-tile-tones');
    expect(texts(tree)).toContain('mǎ shàng');
    expect(toneSpans(tree)).toEqual([['mǎ', '#4f7d5c'], ['shàng', '#4d6a9c']]);
  });

  it('Chinese: the pinyin shows each tone in its colour', async () => {
    const tree = await render({ word: '马上', language: 'zh' });
    expect(texts(tree)).toContain('mǎ shàng');
    expect(toneSpans(tree)).toEqual([['mǎ', '#4f7d5c'], ['shàng', '#4d6a9c']]);
  });

  it('Chinese: pinyin with its tones covered is not coloured', async () => {
    const tree = await render({ word: '马上', language: 'zh', savedWords: ['马上'] });
    await press(tree, 'guess-tile-pinyin');
    expect(texts(tree)).toContain('ma shang');
    expect(toneSpans(tree)).toEqual([]);
  });
});
