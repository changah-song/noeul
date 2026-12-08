import React from 'react';
import renderer, { act } from 'react-test-renderer';

// The lookup panel shows the dictionary's first meaning at once, then asks
// /sense_in_context/ which sense the sentence means; a different sense takes
// the first spot ("in this sentence") with the usual one under it.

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
jest.mock('../Read/TopSection/HanjaDetails', () => ({ __esModule: true, default: () => null }));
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

describe('DictionaryContent sense in context', () => {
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

  it('asks once with the shown entry and leads with the sense the sentence means', async () => {
    api.post.mockResolvedValue({
      data: { sense: { word: 'bank', pos: 'noun', gloss: '둑', definition: '강가.', english: 'An edge of a river.' }, index: 6 },
    });
    const tree = await render();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post.mock.calls[0][0]).toBe('/sense_in_context/');
    expect(api.post.mock.calls[0][1]).toEqual({
      word: 'bank', sentence: SENTENCE, language: 'ko', book_language: 'en', pos: 'noun', gloss: '은행',
    });
    const shown = texts(tree);
    const lead = shown.indexOf('lookup.inThisSentence');
    expect(lead).toBeGreaterThanOrEqual(0);
    expect(shown[lead + 1]).toBe('둑');
    expect(shown).toContain('강가.');
    // The dictionary's first meaning stays, below, as the usual one.
    expect(shown.indexOf('lookup.usualSense')).toBeGreaterThan(lead);
    expect(shown.indexOf('은행')).toBeGreaterThan(shown.indexOf('lookup.usualSense'));
  });

  it('changes nothing when the first meaning fits', async () => {
    api.post.mockResolvedValue({ data: { sense: null } });
    const tree = await render();
    expect(texts(tree)).not.toContain('lookup.inThisSentence');
    expect(texts(tree)).not.toContain('lookup.usualSense');
  });

  it('keeps the panel as it is when the request fails', async () => {
    api.post.mockRejectedValue(new Error('offline'));
    const tree = await render();
    expect(texts(tree)).toContain('은행');
    expect(texts(tree)).not.toContain('lookup.inThisSentence');
  });
});
