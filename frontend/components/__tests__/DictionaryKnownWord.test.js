import React from 'react';
import renderer, { act } from 'react-test-renderer';

// "I know this word" in the lookup panel: the check next to the bookmark marks
// the word known (services/knownWords.js), a line under the heading confirms
// it with the running count, and undo (or the check again) takes it back.

jest.mock('@expo/vector-icons', () => ({ MaterialIcons: () => null }), { virtual: true });
jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key) => key, language: 'ko' }),
}));
jest.mock('../../contexts/AppContext', () => ({
  useAppContext: () => ({ interfaceLanguage: 'ko', targetLanguage: 'en' }),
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
jest.mock('../../services/api/client', () => ({ api: { get: jest.fn(() => new Promise(() => {})), post: jest.fn(async () => ({ data: { sense: null } })) } }));
jest.mock('../../services/appTelemetry', () => ({ logTiming: jest.fn() }));
jest.mock('../../services/Database', () => ({
  getCachedPKnown: jest.fn(async () => null),
  insertData: jest.fn(async () => {}),
  getKnownWordStems: jest.fn(async () => [{ stem: 'old', at: '2026-12-01T00:00:00Z' }]),
  logInteractionEvent: jest.fn(async () => ({ inserted: true })),
  updateThetaFromOutcome: jest.fn(async () => null),
  lookupCacheByStems: jest.fn(async () => []),
  removeData: jest.fn(async () => {}),
  recordVocabContext: jest.fn(async () => {}),
  updateCacheRomanizations: jest.fn(async () => {}),
  vocabEntryExists: jest.fn(async () => false),
}));
jest.mock('../../services/haptics', () => ({ tapCommit: jest.fn(), tapUndo: jest.fn(), tapSelect: jest.fn() }));
jest.mock('../../hooks/useReduceMotion', () => ({ __esModule: true, default: () => true }));
jest.mock('../../services/pronunciationAudio', () => ({ playEnglishPronunciation: jest.fn() }));
jest.mock('../../services/userDataSyncQueue', () => ({ requestUserDataSync: jest.fn() }));
jest.mock('../../services/chapterTranslations', () => ({ chapterTranslations: { get: jest.fn() } }));
jest.mock('../Read/TopSection/HanjaDetails', () => ({ __esModule: true, default: () => null }));
jest.mock('../Read/TopSection/LookupLoadingSkeleton', () => ({ __esModule: true, default: () => null }));
jest.mock('../../services/dictionaryLookup', () => ({
  getEntryFallbackLanguage: () => null,
  normalizeSurfaceWordForLanguage: (word) => String(word || '').trim().toLowerCase(),
  resolveDictionaryLookup: jest.fn(),
}));

const { resolveDictionaryLookup } = require('../../services/dictionaryLookup');
const Database = require('../../services/Database');
const haptics = require('../../services/haptics');
const { requestUserDataSync } = require('../../services/userDataSyncQueue');
const DictionaryContent = require('../Read/TopSection/DictionaryContent').default;
const { Text } = require('react-native');

const textOf = (tree) => tree.root.findAllByType(Text)
  .map((node) => [].concat(node.props.children).filter((c) => typeof c === 'string').join(''))
  .join('|');

describe('DictionaryContent known word', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resolveDictionaryLookup.mockReset();
    resolveDictionaryLookup.mockImplementation(async () => ({
      cachedResults: [{
        stem: 'lantern', word: 'lantern', language: 'en', interface_language: 'ko',
        definition: '랜턴', gloss: '랜턴', pos: 'noun',
      }],
      stems: ['lantern'],
      dictionaryData: [],
      needsLiveFetch: false,
      liveError: null,
    }));
  });

  const render = async () => {
    let tree;
    await act(async () => {
      tree = renderer.create(
        <DictionaryContent
          highlightedWord="lanterns"
          sourceBook={{ language: 'en', uri: 'book-1' }}
          currentBook="book-1"
          sourceSentence="The lanterns swayed."
          levelMarkFor={() => 1}
        />
      );
    });
    return tree;
  };

  const button = (tree) => tree.root.findByProps({ testID: 'known-word-button' });

  it('marks the word known, with a haptic, the count and an undo', async () => {
    const tree = await render();
    expect(button(tree).props.accessibilityState).toEqual({ selected: false });
    expect(button(tree).props.accessibilityLabel).toBe('lookup.markKnown');

    await act(async () => {
      button(tree).props.onPress();
    });
    expect(button(tree).props.accessibilityState).toEqual({ selected: true });
    expect(haptics.tapCommit).toHaveBeenCalledTimes(1);
    expect(Database.logInteractionEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventType: 'known', stem: 'lantern', language: 'en', sourceBookUri: 'book-1', sentence: 'The lanterns swayed.',
    }));
    expect(Database.updateThetaFromOutcome).toHaveBeenCalledWith(expect.objectContaining({
      stem: 'lantern', signal: 'check', outcome: 1, weight: 0.5,
    }));
    expect(requestUserDataSync).toHaveBeenCalledWith('reader-word-known');
    expect(textOf(tree)).toContain('lookup.knownToast');

    // Undo from the confirmation line.
    const undo = tree.root.findAll((node) => node.props.accessibilityRole === 'button'
      && node.findAllByType(Text).some((text) => text.props.children === 'common.undo'))[0];
    await act(async () => {
      undo.props.onPress();
    });
    expect(button(tree).props.accessibilityState).toEqual({ selected: false });
    expect(haptics.tapUndo).toHaveBeenCalledTimes(1);
    expect(Database.logInteractionEvent).toHaveBeenLastCalledWith(expect.objectContaining({ eventType: 'unknown', stem: 'lantern' }));
    expect(textOf(tree)).not.toContain('lookup.knownToast');
  });
});
