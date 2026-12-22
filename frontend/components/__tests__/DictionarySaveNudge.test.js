import React from 'react';
import renderer, { act } from 'react-test-renderer';

// The save nudge: a pointer at the bookmark on the first lookup after a
// skipped reading guide, and a quiet card after a run of lookups with
// nothing saved. Saving a word ends both.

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
  hasSavedWords: jest.fn(async () => false),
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
const { hasSavedWords } = require('../../services/Database');
const { markReaderGuideSkipped, readSaveNudge, SAVE_NUDGE_LOOKUPS } = require('../../services/saveNudge');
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

describe('DictionaryContent save nudge', () => {
  beforeEach(async () => {
    guessFirst.resetGuessFirstForTests();
    await AsyncStorage.clear();
    hasSavedWords.mockResolvedValue(false);
    resolveDictionaryLookup.mockReset();
    resolveDictionaryLookup.mockImplementation(async ({ surface }) => ({
      cachedResults: [ENTRIES[surface] || { ...ENTRIES.lantern, word: surface, stem: surface }],
      stems: [surface],
      dictionaryData: [],
      needsLiveFetch: false,
      liveError: null,
    }));
  });

  let tree;
  afterEach(async () => {
    await act(async () => {
      try {
        tree?.unmount();
      } catch {
        // Already unmounted.
      }
    });
    tree = null;
  });

  const panel = (word, savedWords = []) => (
    <DictionaryContent
      highlightedWord={word}
      sourceBook={{ language: 'en', uri: 'book-1' }}
      currentBook="book-1"
      savedWords={savedWords}
    />
  );
  const open = async (word, savedWords) => {
    await act(async () => {
      if (tree) tree.update(panel(word, savedWords));
      else tree = renderer.create(panel(word, savedWords));
    });
    await act(async () => {});
  };

  it('points at the bookmark on the first lookup after a skipped guide, once', async () => {
    await markReaderGuideSkipped(true);
    await open('lantern');
    expect(has(tree, 'save-nudge-coach')).toBe(true);
    expect(texts(tree)).toContain('saveNudge.coach');

    await open('meadow');
    expect(has(tree, 'save-nudge-coach')).toBe(false);
  });

  it('shows no pointer when the guide was watched', async () => {
    await markReaderGuideSkipped(false);
    await open('lantern');
    expect(has(tree, 'save-nudge-coach')).toBe(false);
  });

  it('offers the card after a run of lookups with nothing saved; Show me points at the bookmark', async () => {
    for (let index = 1; index < SAVE_NUDGE_LOOKUPS; index += 1) {
      await open(`word${index}`);
      expect(has(tree, 'save-nudge-card')).toBe(false);
    }
    await open('lantern');
    expect(has(tree, 'save-nudge-card')).toBe(true);
    await press(tree, 'save-nudge-show');
    expect(has(tree, 'save-nudge-card')).toBe(false);
    expect(has(tree, 'save-nudge-coach')).toBe(true);
  });

  it('never nudges a reader who already has saved words', async () => {
    hasSavedWords.mockResolvedValue(true);
    await markReaderGuideSkipped(true);
    for (let index = 0; index < SAVE_NUDGE_LOOKUPS; index += 1) {
      await open(`word${index}`);
      expect(has(tree, 'save-nudge-coach') || has(tree, 'save-nudge-card')).toBe(false);
    }
  });

  it('saving a word ends the nudges for good', async () => {
    await markReaderGuideSkipped(true);
    await open('lantern');
    expect(has(tree, 'save-nudge-coach')).toBe(true);
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'lookup.save' }).props.onPress();
    });
    expect(has(tree, 'save-nudge-coach')).toBe(false);
    expect((await readSaveNudge('owner-1')).everSaved).toBe(true);
  });
});
