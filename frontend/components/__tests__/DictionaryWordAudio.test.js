import React from 'react';
import renderer, { act } from 'react-test-renderer';

// The definition panel: every word has a play button read by the phone's own
// voice (Korean and Chinese here; English keeps its US / UK buttons), an
// inflected English word shows the form tapped next to its headword
// ("cumbered → cumber"), and a word with only a short meaning can be saved.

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
jest.mock('../../services/pronunciationAudio', () => ({
  playEnglishPronunciation: jest.fn(async () => 'tts'),
  playWordPronunciation: jest.fn(async () => 'tts'),
}));
jest.mock('../../services/interfaceLanguage', () => ({ getRuntimeChineseScript: () => 'simplified' }));
jest.mock('../../services/userDataSyncQueue', () => ({ requestUserDataSync: jest.fn() }));
jest.mock('../../services/chapterTranslations', () => ({ chapterTranslations: { translate: jest.fn(async () => '') } }));
jest.mock('../Read/TopSection/HanjaDetails', () => ({ __esModule: true, default: () => null }));
jest.mock('../Read/TopSection/ChineseCharacterDetails', () => ({ __esModule: true, default: () => null }));
jest.mock('../Read/TopSection/LookupLoadingSkeleton', () => ({ __esModule: true, default: () => null }));
jest.mock('../../services/dictionaryLookup', () => ({
  getEntryFallbackLanguage: () => null,
  normalizeSurfaceWordForLanguage: (word) => String(word || '').trim().toLowerCase(),
  resolveDictionaryLookup: jest.fn(),
}));

const { resolveDictionaryLookup } = require('../../services/dictionaryLookup');
const { playWordPronunciation } = require('../../services/pronunciationAudio');
const Database = require('../../services/Database');
const DictionaryContent = require('../Read/TopSection/DictionaryContent').default;

const lookupReturns = (entry) => {
  resolveDictionaryLookup.mockImplementation(async () => ({
    cachedResults: entry ? [entry] : [],
    stems: entry ? [entry.stem] : [],
    dictionaryData: [],
    needsLiveFetch: false,
    liveError: null,
  }));
};

const render = async (props) => {
  let tree;
  await act(async () => {
    tree = renderer.create(<DictionaryContent currentBook="book-1" {...props} />);
  });
  await act(async () => {});
  return tree;
};

const texts = (tree) => tree.root.findAll((node) => node.type === 'Text')
  .map((node) => [].concat(node.props.children).filter((c) => typeof c === 'string').join(''));
// One per button: a touchable and the view it renders share the props.
const uniqueByPress = (nodes) => nodes.filter(
  (node, index) => nodes.findIndex((other) => other.props.onPress === node.props.onPress) === index
);
const byLabel = (tree, label) => uniqueByPress(tree.root.findAll(
  (node) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function'
));
const speakButtons = (tree) => uniqueByPress(tree.root.findAll(
  (node) => node.props.testID === 'dictionary-speak-button' && typeof node.props.onPress === 'function'
));

beforeEach(() => {
  resolveDictionaryLookup.mockReset();
  playWordPronunciation.mockClear();
  playWordPronunciation.mockImplementation(async () => 'tts');
  Database.insertData.mockClear();
});

describe('English', () => {
  const englishBook = { language: 'en', uri: 'book-1' };

  it('shows the form tapped next to its headword: cumbered → cumber', async () => {
    lookupReturns({ stem: 'cumber', word: 'cumber', language: 'en', definition: '방해하다', gloss: '방해하다', pos: 'verb' });
    const tree = await render({ highlightedWord: 'Cumbered', sourceBook: englishBook });
    expect(texts(tree)).toContain('cumbered → cumber');
  });

  it('shows no arrow when the headword is the word tapped', async () => {
    lookupReturns({ stem: 'cumber', word: 'cumber', language: 'en', definition: '방해하다', gloss: '방해하다', pos: 'verb' });
    const tree = await render({ highlightedWord: 'cumber', sourceBook: englishBook });
    expect(texts(tree).some((text) => text.includes('→'))).toBe(false);
  });

  it('can save a word that has only a short meaning, with that meaning', async () => {
    // A machine gloss and no dictionary senses (the old "Cumbered" row).
    lookupReturns({ stem: 'Cumbered', word: 'Cumbered', language: 'en', definition: null, gloss: '방해받은', pos: 'name' });
    const tree = await render({ highlightedWord: 'Cumbered', sourceBook: englishBook });
    const save = byLabel(tree, 'lookup.save');
    expect(save).toHaveLength(1);
    await act(async () => { await save[0].props.onPress(); });
    expect(Database.insertData).toHaveBeenCalled();
    expect(Database.insertData.mock.calls[0][2]).toBe('방해받은');
  });
});

describe('play button', () => {
  it('reads a Korean word with the phone voice', async () => {
    lookupReturns({ stem: '정직', word: '정직', language: 'ko', definition: 'honesty', hanja: '正直', pos: '명사' });
    const tree = await render({ highlightedWord: '정직', sourceBook: { language: 'ko', uri: 'book-1' } });
    const buttons = speakButtons(tree);
    expect(buttons.length).toBeGreaterThan(0);
    await act(async () => { await buttons[0].props.onPress(); });
    expect(playWordPronunciation).toHaveBeenCalledWith({ word: '정직', language: 'ko', script: 'simplified' });
  });

  it('reads a Chinese word, and says so when the phone has no voice for it', async () => {
    playWordPronunciation.mockImplementation(async () => 'unavailable');
    lookupReturns({ stem: '学习', word: '学习', language: 'zh', definition: 'to study', pinyin: 'xué xí' });
    const tree = await render({ highlightedWord: '学习', sourceBook: { language: 'zh', uri: 'book-1' } });
    expect(texts(tree)).not.toContain('read.listenUnavailable');
    const [button] = speakButtons(tree);
    await act(async () => { await button.props.onPress(); });
    expect(playWordPronunciation).toHaveBeenCalledWith(expect.objectContaining({ word: '学习', language: 'zh' }));
    expect(texts(tree)).toContain('read.listenUnavailable');
  });

  it('is offered for a word the dictionary has no entry for', async () => {
    lookupReturns(null);
    const tree = await render({ highlightedWord: '뭉게뭉게', sourceBook: { language: 'ko', uri: 'book-1' } });
    const buttons = speakButtons(tree);
    expect(buttons).toHaveLength(1);
  });
});
