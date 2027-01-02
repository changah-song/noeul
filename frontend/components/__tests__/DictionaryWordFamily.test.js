import React from 'react';
import renderer, { act } from 'react-test-renderer';

// Opening a word from a Korean word's family, inside the reader's panel.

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
jest.mock('../../services/pronunciationAudio', () => ({
  playEnglishPronunciation: jest.fn(),
  playWordPronunciation: jest.fn(),
}));
jest.mock('../../services/interfaceLanguage', () => ({ getRuntimeChineseScript: () => 'simplified' }));
jest.mock('../../services/userDataSyncQueue', () => ({ requestUserDataSync: jest.fn() }));
jest.mock('../../services/chapterTranslations', () => ({ chapterTranslations: { get: jest.fn() } }));
jest.mock('../Read/TopSection/WordFamily', () => ({ __esModule: true, default: jest.fn(() => null) }));
jest.mock('../../services/contentTranslation', () => ({ translateContentTexts: jest.fn() }));
jest.mock('../../services/hanjaDatabase', () => ({}));
jest.mock('../../services/chineseCharacterDatabase', () => ({}));
jest.mock('../../services/enFamilyDatabase', () => ({ hasEnFamily: jest.fn(async (word) => word !== 'pillow') }));
jest.mock('../Read/TopSection/LookupLoadingSkeleton', () => ({ __esModule: true, default: () => null }));
jest.mock('../../services/dictionaryLookup', () => ({
  getEntryFallbackLanguage: () => null,
  normalizeSurfaceWordForLanguage: (word) => String(word || '').trim(),
  resolveDictionaryLookup: jest.fn(),
}));

const WordFamily = require('../Read/TopSection/WordFamily').default;
const { resolveDictionaryLookup } = require('../../services/dictionaryLookup');
const { LEVEL_MARK } = require('../../services/levelSample');
const DictionaryContent = require('../Read/TopSection/DictionaryContent').default;

const ENTRIES = {
  공감: { stem: '공감', word: '공감', hanja: '共感', definition: 'sympathy' },
  心情: { stem: '心情', word: '心情', pinyin: 'xīn qíng', definition: 'mood' },
  inspect: { stem: 'inspect', word: 'inspect', definition: 'To look' },
  pillow: { stem: 'pillow', word: 'pillow', definition: 'A cushion' },
  감상: { stem: '감상', word: '감상', hanja: '鑑賞', definition: 'appreciation' },
};
const IMPRESSION = { word: '감상', note: '感想', definition: 'feelings; thoughts' };
const shown = () => WordFamily.mock.calls[WordFamily.mock.calls.length - 1][0];

describe('DictionaryContent word family', () => {
  let tree;
  let onCanExpandChange;
  beforeEach(async () => {
    WordFamily.mockClear();
    onCanExpandChange = jest.fn();
    resolveDictionaryLookup.mockReset().mockImplementation(async ({ surface }) => ({
      cachedResults: [ENTRIES[surface]], stems: [surface], dictionaryData: [[]], needsLiveFetch: false, liveError: null,
    }));
    await act(async () => {
      tree = renderer.create(
        <DictionaryContent
          highlightedWord="공감"
          sourceBook={{ language: 'ko' }}
          isPanelExpanded
          onCanExpandChange={onCanExpandChange}
          levelMarkFor={() => LEVEL_MARK.underlined}
        />
      );
    });
  });
  afterEach(() => act(() => tree.unmount()));

  test('shows the family of the looked-up word', () => {
    expect(shown()).toMatchObject({ word: '공감', hanja: '共感' });
    expect(resolveDictionaryLookup.mock.calls[0][0].levelMark).toBe(LEVEL_MARK.underlined);
  });

  test('opens the tapped word itself, stays pulled out, and is no evidence about the level', async () => {
    onCanExpandChange.mockClear();
    await act(async () => shown().onWordPress(IMPRESSION));
    expect(shown()).toMatchObject({ word: '감상', hanja: '感想' });
    expect(JSON.stringify(tree.toJSON())).toContain('feelings; thoughts');
    expect(resolveDictionaryLookup.mock.calls[1][0]).toMatchObject({ surface: '감상', levelMark: LEVEL_MARK.none });
    expect(onCanExpandChange).not.toHaveBeenCalledWith(false);
  });

  test('the back row returns to the first word, still pulled out', async () => {
    await act(async () => shown().onWordPress(IMPRESSION));
    onCanExpandChange.mockClear();
    const back = tree.root.findAll((node) => node.props.accessibilityLabel === 'lookup.backToWord' && node.props.onPress)[0];
    await act(async () => back.props.onPress());
    expect(shown()).toMatchObject({ word: '공감', hanja: '共感' });
    expect(onCanExpandChange).not.toHaveBeenCalledWith(false);
  });

  test('Chinese: the word and its pinyin, and a tapped word the dictionary lacks still shows', async () => {
    onCanExpandChange.mockClear();
    await act(async () => tree.update(
      <DictionaryContent highlightedWord="心情" sourceBook={{ language: 'zh' }} isPanelExpanded onCanExpandChange={onCanExpandChange} />
    ));
    expect(shown()).toMatchObject({ language: 'zh', word: '心情', pinyin: 'xīn qíng' });
    // The sheet forgets the answer on a new word, so it must be given again once the entry is in.
    expect(onCanExpandChange.mock.calls).toEqual([[false], [true]]);
    resolveDictionaryLookup.mockRejectedValueOnce(new Error('offline'));
    await act(async () => shown().onWordPress({ word: '爱情', note: 'ài qíng', definition: 'romance; love' }));
    expect(shown()).toMatchObject({ language: 'zh', word: '爱情', pinyin: 'ài qíng' });
    expect(JSON.stringify(tree.toJSON())).toContain('romance');
  });

  test('English: a word with a family can be pulled out, one with nothing to show cannot', async () => {
    const show = (word, isPanelExpanded) => act(async () => tree.update(
      <DictionaryContent highlightedWord={word} sourceBook={{ language: 'en' }} isPanelExpanded={isPanelExpanded} onCanExpandChange={onCanExpandChange} />
    ));
    await show('pillow', false);
    expect(onCanExpandChange).toHaveBeenLastCalledWith(false);
    await show('inspect', false);
    expect(onCanExpandChange).toHaveBeenLastCalledWith(true);
    await show('inspect', true);
    expect(shown()).toMatchObject({ language: 'en', word: 'inspect' });
    resolveDictionaryLookup.mockRejectedValueOnce(new Error('offline'));
    await act(async () => shown().onWordPress({ word: 'respect', note: '', definition: 'an attitude of esteem' }));
    expect(shown()).toMatchObject({ language: 'en', word: 'respect' });
    expect(JSON.stringify(tree.toJSON())).toContain('esteem');
  });
});
