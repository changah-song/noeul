import React from 'react';
import renderer, { act } from 'react-test-renderer';

// The lookup panel shows the dictionary's meaning and nothing else: no "in
// this sentence" sense (the sentence's sense goes into the glosses under the
// text instead, services/contextGlosses.js).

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
  serifForText: () => null,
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
jest.mock('../../services/pronunciationAudio', () => ({ playEnglishPronunciation: jest.fn() }));
jest.mock('../../services/userDataSyncQueue', () => ({ requestUserDataSync: jest.fn() }));
jest.mock('../../services/chapterTranslations', () => ({ chapterTranslations: { get: jest.fn() } }));
jest.mock('../Read/TopSection/WordFamily', () => ({ __esModule: true, default: () => null }));
jest.mock('../Read/TopSection/LookupLoadingSkeleton', () => ({ __esModule: true, default: () => null }));
jest.mock('../../services/dictionaryLookup', () => ({
  getEntryFallbackLanguage: () => null,
  normalizeSurfaceWordForLanguage: (word) => String(word || '').trim().toLowerCase(),
  resolveDictionaryLookup: jest.fn(),
}));

const { Text } = require('react-native');
const { api } = require('../../services/api/client');
const { resolveDictionaryLookup } = require('../../services/dictionaryLookup');
const DictionaryContent = require('../Read/TopSection/DictionaryContent').default;

const SENTENCE = 'We sat on the bank and watched the river.';

const texts = (tree) => tree.root.findAllByType(Text)
  .map((node) => [].concat(node.props.children).filter((child) => typeof child === 'string').join(''))
  .filter(Boolean);

describe('DictionaryContent without a sense in context', () => {
  beforeEach(() => {
    api.post.mockReset();
    resolveDictionaryLookup.mockReset();
    resolveDictionaryLookup.mockResolvedValue({
      cachedResults: [{
        stem: 'bank',
        word: 'bank',
        language: 'en',
        interface_language: 'ko',
        definition: '돈을 맡기는 기관.',
        gloss: '은행',
        pos: 'noun',
      }],
      stems: ['bank'],
      dictionaryData: [],
      needsLiveFetch: false,
      liveError: null,
    });
  });

  const render = async () => {
    let tree;
    await act(async () => {
      tree = renderer.create(
        <DictionaryContent
          highlightedWord="bank"
          sourceSentence={SENTENCE}
          sourceBook={{ language: 'en', uri: 'book-1' }}
          currentBook="book-1"
        />
      );
    });
    // Let the background request settle.
    await act(async () => {});
    return tree;
  };

  it('shows the dictionary meaning and asks nothing about the sentence', async () => {
    const tree = await render();
    expect(api.post).not.toHaveBeenCalled();
    const shown = texts(tree);
    expect(shown).toContain('은행');
    expect(shown).not.toContain('lookup.inThisSentence');
    expect(shown).not.toContain('lookup.usualSense');
  });
});
