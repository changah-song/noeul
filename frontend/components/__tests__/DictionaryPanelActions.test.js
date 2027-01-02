import React from 'react';
import renderer, { act } from 'react-test-renderer';

// The definition panel's buttons: AI explanation and Etymology open their
// section under themselves, one at a time; Save word is always at the bottom.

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
jest.mock('../Read/TopSection/LookupLoadingSkeleton', () => ({ __esModule: true, default: () => null }));
jest.mock('../../services/dictionaryLookup', () => ({
  getEntryFallbackLanguage: () => null,
  normalizeSurfaceWordForLanguage: (word) => String(word || '').trim(),
  resolveDictionaryLookup: jest.fn(),
}));

jest.mock('../../services/wordFamilies', () => ({
  ...jest.requireActual('../../services/wordFamilies'),
  hasEnglishFamily: jest.fn(async (word) => word === 'report'),
}));
jest.mock('../Read/ExplainView', () => ({ __esModule: true, default: jest.fn(() => null) }));

const WordFamily = require('../Read/TopSection/WordFamily').default;
const ExplainView = require('../Read/ExplainView').default;
const { resolveDictionaryLookup } = require('../../services/dictionaryLookup');
const { insertData, removeData } = require('../../services/Database');
const { StyleSheet } = require('react-native');
const DictionaryContent = require('../Read/TopSection/DictionaryContent').default;

const ENTRIES = {
  공감: { stem: '공감', word: '공감', hanja: '共感', definition: 'sympathy' },
  report: { stem: 'report', word: 'report', language: 'en', pos: 'noun', gloss: 'an account', definition: 'a spoken or written account\na loud noise' },
  lantern: { stem: 'lantern', word: 'lantern', language: 'en', pos: 'noun', gloss: 'a lamp', definition: 'a lamp in a case\na lighthouse chamber' },
  나무: { stem: '나무', word: '나무', hanja: '', definition: 'tree' },
};
const SENTENCE = '그 말에 공감했다.';

// Stands in for the sheet: opens and closes as TopSection does.
const Panel = ({ word, language = 'ko', phraseWord, sentence = SENTENCE, savedWords = [], saveToggleRef }) => {
  const [open, setOpen] = React.useState(false);
  const expand = React.useCallback(() => setOpen(true), []);
  const collapse = React.useCallback(() => setOpen(false), []);
  const explain = React.useCallback((next) => { if (next) setOpen(true); }, []);
  return (
    <DictionaryContent
      highlightedWord={word}
      sourceSentence={sentence}
      phraseWord={phraseWord}
      sourceBook={{ language, uri: 'book-1' }}
      currentBook="book-1"
      savedWords={savedWords}
      saveToggleRef={saveToggleRef}
      isPanelExpanded={open}
      onRequestExpand={expand}
      onRequestCollapse={collapse}
      onExplainChange={explain}
    />
  );
};

describe('DictionaryContent panel buttons', () => {
  let tree;
  const find = (testID) => tree.root.findAll((node) => node.props.testID === testID && node.props.onPress && node.props.accessibilityRole)[0];
  const press = (testID) => act(async () => { find(testID).props.onPress(); });
  const isOpen = (testID) => find(testID).props.accessibilityState.expanded;
  const explainShown = () => {
    const [view] = tree.root.findAllByType(ExplainView);
    if (!view) return false;
    for (let node = view.parent; node; node = node.parent) {
      if (StyleSheet.flatten(node.props.style)?.display === 'none') return false;
    }
    return true;
  };
  const familyShown = () => tree.root.findAllByType(WordFamily).length > 0;
  const open = async (props) => {
    await act(async () => { tree = renderer.create(<Panel {...props} />); });
    await act(async () => {});
  };

  beforeEach(() => {
    insertData.mockClear();
    removeData.mockClear();
    resolveDictionaryLookup.mockReset().mockImplementation(async ({ surface }) => ({
      cachedResults: ENTRIES[surface] ? [ENTRIES[surface]] : [],
      stems: ENTRIES[surface] ? [surface] : [],
      dictionaryData: ENTRIES[surface] ? [[]] : [],
      needsLiveFetch: false,
      liveError: null,
    }));
  });
  afterEach(() => act(() => tree.unmount()));

  test('each button opens its own section, the other one closes, a second tap closes it', async () => {
    await open({ word: '공감' });
    expect([explainShown(), familyShown()]).toEqual([false, false]);

    await press('panel-section-explain');
    expect([explainShown(), familyShown()]).toEqual([true, false]);
    expect([isOpen('panel-section-explain'), isOpen('panel-section-family')]).toEqual([true, false]);

    await press('panel-section-family');
    expect([explainShown(), familyShown()]).toEqual([false, true]);
    expect([isOpen('panel-section-explain'), isOpen('panel-section-family')]).toEqual([false, true]);

    await press('panel-section-family');
    expect([explainShown(), familyShown()]).toEqual([false, false]);
  });

  test('an explanation already asked for is kept, not asked for again', async () => {
    await open({ word: '공감' });
    await press('panel-section-explain');
    const view = tree.root.findByType(ExplainView);
    await press('panel-section-explain');
    expect(explainShown()).toBe(false);
    await press('panel-section-explain');
    expect(tree.root.findByType(ExplainView).instance).toBe(view.instance);
    expect(tree.root.findAllByType(ExplainView)).toHaveLength(1);
    expect(explainShown()).toBe(true);
  });

  test('no Etymology for a word without hanja, no AI explanation without a sentence', async () => {
    await open({ word: '나무' });
    expect([Boolean(find('panel-section-explain')), Boolean(find('panel-section-family'))]).toEqual([true, false]);
    await act(async () => tree.unmount());
    await open({ word: '공감', sentence: '' });
    expect([Boolean(find('panel-section-explain')), Boolean(find('panel-section-family'))]).toEqual([false, true]);
  });

  test('a word with no entry can still be explained and saved', async () => {
    await open({ word: '뭉게뭉게' });
    await press('panel-section-explain');
    expect(explainShown()).toBe(true);
    await press('save-word');
    expect(insertData).toHaveBeenCalledTimes(1);
  });

  test('Save word saves, Saved takes it back, and a second tap on the word does the same', async () => {
    const saveToggleRef = { current: null };
    await open({ word: '공감', saveToggleRef });
    expect(find('save-word').props.accessibilityState.selected).toBe(false);
    await press('save-word');
    expect(insertData).toHaveBeenCalledTimes(1);

    await act(async () => tree.update(<Panel word="공감" savedWords={['공감']} saveToggleRef={saveToggleRef} />));
    expect(find('save-word').props.accessibilityState.selected).toBe(true);
    await act(async () => { saveToggleRef.current(); });
    expect(removeData).toHaveBeenCalledTimes(1);
  });

  test('English: Etymology opens the family, More meanings the senses, never both', async () => {
    const sensesShown = () => JSON.stringify(tree.toJSON()).includes('a loud noise');
    const moreMeanings = () => tree.root.findAll((node) => node.props.accessibilityLabel === 'lookup.moreMeanings' && node.props.onPress)[0];
    await open({ word: 'report', language: 'en' });
    await press('panel-section-family');
    expect([familyShown(), sensesShown()]).toEqual([true, false]);
    await act(async () => { moreMeanings().props.onPress(); });
    expect([familyShown(), sensesShown()]).toEqual([false, true]);
    expect(isOpen('panel-section-family')).toBe(false);
    await press('panel-section-explain');
    expect([explainShown(), familyShown(), sensesShown()]).toEqual([true, false, false]);
  });

  test('English: no Etymology for a word without a family, its senses still open', async () => {
    await open({ word: 'lantern', language: 'en' });
    expect(find('panel-section-family')).toBeUndefined();
    await act(async () => {
      tree.root.findAll((node) => node.props.accessibilityLabel === 'lookup.moreMeanings' && node.props.onPress)[0].props.onPress();
    });
    expect(JSON.stringify(tree.toJSON())).toContain('a lighthouse chamber');
    expect(familyShown()).toBe(false);
  });
});
