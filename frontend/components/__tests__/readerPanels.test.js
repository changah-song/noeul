import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';

// The panels over the page: an answer that failed can be asked for again,
// and the word panel's grab bar follows the finger both ways.

jest.mock('@expo/vector-icons', () => {
  const icon = () => null;
  return { Feather: icon, MaterialIcons: icon, MaterialCommunityIcons: icon };
}, { virtual: true });
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }), { virtual: true });
jest.mock('../../hooks/useTranslation', () => {
  const t = (key) => key;
  return { useTranslation: () => ({ t, language: 'en' }) };
});
jest.mock('../../contexts/AppContext', () => ({
  useAppContext: () => ({ interfaceLanguage: 'en', targetLanguage: 'ko' }),
}));
jest.mock('../../i18n/userFacing', () => ({
  getUserFacingErrorMessage: () => 'it failed',
  getLocalizedLanguageName: (code) => code,
}));
jest.mock('../../services/api/explainInContext', () => ({ streamExplainInContext: jest.fn() }));
jest.mock('../Read/GrammarView', () => () => null);
jest.mock('../Read/TopSection/DictionaryContent', () => {
  const DictionaryContent = ({ translation = null }) => translation;
  return { __esModule: true, default: DictionaryContent };
});
jest.mock('../Read/SentenceTranslation', () => ({
  __esModule: true, default: () => null, sentenceTranslationMaxHeight: () => 90,
}));
jest.mock('../Read/TopSection/TranslationContent', () => ({ __esModule: true, default: () => null }));
const mockResponders = [];
jest.mock('react-native/Libraries/Interaction/PanResponder', () => ({
  __esModule: true,
  default: {
    create: (config) => {
      mockResponders.push(config);
      return { panHandlers: {} };
    },
  },
}));

const { streamExplainInContext } = require('../../services/api/explainInContext');
const SelectionExplainPanel = require('../Read/SelectionExplainPanel').default;
const TopSection = require('../Read/TopSection/TopSection').default;
const DictionaryContent = require('../Read/TopSection/DictionaryContent').default;
const SentenceTranslation = require('../Read/SentenceTranslation').default;

const shows = (tree, text) => tree.root.findAllByType(Text).some((node) => node.props.children === text);

beforeEach(() => {
  jest.useFakeTimers();
  mockResponders.length = 0;
});
afterEach(() => jest.useRealTimers());

describe('AI explanation', () => {
  it('asks again when the reader taps Try again', async () => {
    streamExplainInContext.mockReset();
    streamExplainInContext.mockRejectedValue(new Error('offline'));
    let tree;
    await act(async () => {
      tree = renderer.create(
        <SelectionExplainPanel text="너를 사랑해" sentence="나는 너를 사랑해." language="ko" interfaceLanguage="en" onClose={() => {}} />
      );
    });
    expect(shows(tree, 'it failed')).toBe(true);
    expect(streamExplainInContext).toHaveBeenCalledTimes(1);
    await act(async () => {
      tree.root.findAll((node) => node.props.testID === 'retry' && node.props.onPress)[0].props.onPress();
    });
    expect(streamExplainInContext).toHaveBeenCalledTimes(2);
    await act(async () => tree.unmount());
  });
});

describe('word panel grab bar', () => {
  const mount = async () => {
    const onClose = jest.fn();
    let tree;
    await act(async () => {
      tree = renderer.create(<TopSection highlightedWord="학교" isNativeSelection={false} onClose={onClose} />);
    });
    await act(async () => { tree.root.findByType(DictionaryContent).props.onCanExpandChange(true); });
    // The panel, laid out.
    await act(async () => {
      tree.root.findAll((node) => typeof node.type === 'string' && node.props.onLayout)
        .forEach((node) => node.props.onLayout({ nativeEvent: { layout: { height: 200 } } }));
    });
    const expanded = () => tree.root.findByType(DictionaryContent).props.isPanelExpanded;
    return { tree, onClose, expanded, drag: mockResponders[0] };
  };
  const settle = () => act(async () => { jest.advanceTimersByTime(2000); });

  it('pulls the section out under the finger, and lets it back if not far enough', async () => {
    const { tree, onClose, expanded, drag } = await mount();
    await act(async () => {
      drag.onPanResponderGrant({}, {});
      drag.onPanResponderMove({}, { dy: -10 });
    });
    expect(expanded()).toBe(true);
    await act(async () => { drag.onPanResponderRelease({}, { dx: 0, dy: -10, vy: 0 }); });
    await settle();
    expect(expanded()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => tree.unmount());
  });

  it('opens on a drag up, then a drag down folds it before a second one closes the panel', async () => {
    const { tree, onClose, expanded, drag } = await mount();
    const pull = async (dy) => {
      await act(async () => {
        drag.onPanResponderGrant({}, {});
        drag.onPanResponderMove({}, { dy });
      });
      await act(async () => { drag.onPanResponderRelease({}, { dx: 0, dy, vy: 0 }); });
      await settle();
    };
    await pull(-120);
    expect(expanded()).toBe(true);
    await pull(120);
    expect(expanded()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    await pull(120);
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => tree.unmount());
  });

  it('opens for the explanation even where the word has nothing else, and closes again', async () => {
    let tree;
    await act(async () => {
      tree = renderer.create(<TopSection highlightedWord="학교" isNativeSelection={false} onClose={() => {}} />);
    });
    const panel = () => tree.root.findByType(DictionaryContent).props;
    await act(async () => { panel().onExplainChange(true); });
    expect([panel().isPanelExpanded, panel().isPanelOpen]).toEqual([true, true]);
    await act(async () => { panel().onRequestCollapse(); });
    await settle();
    expect([panel().isPanelExpanded, panel().isPanelOpen]).toEqual([false, false]);
    // Another word starts closed.
    await act(async () => { panel().onExplainChange(true); });
    await act(async () => {
      tree.update(<TopSection highlightedWord="나무" isNativeSelection={false} onClose={() => {}} />);
    });
    expect(panel().isPanelOpen).toBe(false);
    await act(async () => tree.unmount());
  });
});

describe('sentence translation in the word panel', () => {
  const sentenceTranslation = { sentence: '학교에 갔다.', sourceLanguage: 'ko', targetLanguage: 'en', readerFontSize: 18 };
  const mount = async (props) => {
    let tree;
    await act(async () => { tree = renderer.create(<TopSection highlightedWord="학교" {...props} />); });
    return tree;
  };

  it('shows under the definition and stays while the panel fades away', async () => {
    const tree = await mount({ sentenceTranslation });
    expect(tree.root.findByType(SentenceTranslation).props).toMatchObject({ ...sentenceTranslation, word: '학교' });
    await act(async () => { tree.update(<TopSection highlightedWord="" sentenceTranslation={null} />); });
    expect(tree.root.findByType(SentenceTranslation).props.sentence).toBe('학교에 갔다.');
    await act(async () => tree.unmount());
  });

  it('is left out where none is given, and for a selection', async () => {
    const plain = await mount({});
    expect(plain.root.findAllByType(SentenceTranslation)).toHaveLength(0);
    const selection = await mount({ sentenceTranslation, isNativeSelection: true });
    expect(selection.root.findAllByType(SentenceTranslation)).toHaveLength(0);
    await act(async () => { plain.unmount(); selection.unmount(); });
  });
});
