import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Alert, Animated, Text } from 'react-native';

// Learn's shared finish: the swipe row's soft colours and its way back after
// Undo, a stack card that keeps its words while it closes, the ⋮ menu, and
// the worksheet's own messages in place of system pop-ups.

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }), { virtual: true });
jest.mock('@expo/vector-icons', () => {
  const icon = () => null;
  return { Feather: icon, MaterialIcons: icon, MaterialCommunityIcons: icon };
}, { virtual: true });
jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key, params) => (params?.name ? `${key}:${params.name}` : key), language: 'en' }),
}));
jest.mock('react-native-safe-area-context', () => {
  const insets = { top: 24, bottom: 16, left: 0, right: 0 };
  return { useSafeAreaInsets: () => insets };
});
jest.mock('react-native-webview', () => {
  const ReactLocal = require('react');
  return { WebView: (props) => ReactLocal.createElement('WebView', props) };
});
jest.mock('../../services/exampleSentences', () => ({ getExampleSentences: jest.fn(async () => new Map()) }));
jest.mock('../../services/worksheetExport', () => ({
  worksheetHtmlFor: jest.fn(({ words }) => `<html><head></head><body>${words.length}</body></html>`),
  printWorksheet: jest.fn(async () => {}),
  saveWorksheetPdf: jest.fn(async () => ({ status: 'saved', name: 'words.pdf' })),
}));
jest.mock('../../services/pronunciationAudio', () => ({ playWordPronunciation: jest.fn(async () => 'unavailable') }));

const { createTheme } = require('../../theme/tokens');
const { cancelDialog, getDialog } = require('../../services/dialog');
const { getMessage, hideMessage } = require('../../services/messageBar');
const { printWorksheet, saveWorksheetPdf } = require('../../services/worksheetExport');
const SwipeWordRow = require('../Learn/SwipeWordRow').default;
const WordStack = require('../Learn/WordStack').default;
const WordCardPager = require('../Learn/WordCardPager').default;
const LearnMenu = require('../Learn/LearnMenu').default;
const WorksheetScreen = require('../Learn/WorksheetScreen').default;

jest.setTimeout(30000);
const colors = createTheme(false);
const word = { word: '정원', hanja: '庭園', def: 'garden', language: 'ko' };

const mounted = [];
const render = async (element) => {
  let tree;
  await act(async () => { tree = renderer.create(element); });
  mounted.push(tree);
  return tree;
};
const update = (tree, element) => act(async () => { tree.update(element); });
const settle = (ms = 1000) => act(async () => { jest.advanceTimersByTime(ms); });
const shows = (tree, text) => tree.root.findAllByType(Text)
  .some((node) => [].concat(node.props.children).flat(Infinity).includes(text));
const pressable = (tree, prop, value) => tree.root.findAll(
  (node) => node.props[prop] === value && typeof node.props.onPress === 'function'
)[0];
const press = (node) => act(async () => { node.props.onPress(); });

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => {
  act(() => {
    mounted.splice(0).forEach((tree) => tree.unmount());
    while (cancelDialog());
    hideMessage();
  });
  expect(Alert.alert).not.toHaveBeenCalled();
  jest.useRealTimers();
});

describe('a due word', () => {
  const row = (props) => (
    <SwipeWordRow
      word={word}
      screenWidth={390}
      colors={colors}
      knownLabel="know"
      unknownLabel="dont"
      knownHint="In 8 days"
      unknownHint="Tomorrow"
      renderContent={(item, slot) => <Text {...slot.pressableProps}>{item.word}</Text>}
      onSwipeActive={() => {}}
      onGrade={() => {}}
      {...props}
    />
  );
  const rowProps = (tree) => tree.root.findAll((node) => typeof node.props.onAccessibilityAction === 'function')[0].props;

  test('says when it comes back in the colour of the answer, not white on a full fill', async () => {
    const tree = await render(row({ returnFrom: { key: 'k', status: 'good', height: 84 } }));
    const colorOf = (text) => [].concat(tree.root.findAllByType(Text)
      .find((node) => node.props.children === text).props.style).flat().reduce((all, style) => ({ ...all, ...style }), {}).color;
    expect(colorOf('In 8 days')).toBe(colors.known);
    expect(colorOf('Tomorrow')).toBe(colors.danger);
  });

  test('turns to glass over its answer only while it moves', async () => {
    const tree = await render(row());
    const shownHint = () => tree.root.findAllByType(Text).some((node) => node.props.children === 'In 8 days');
    expect(shownHint()).toBe(false);
    await act(async () => { rowProps(tree).onAccessibilityAction({ nativeEvent: { actionName: 'known' } }); });
    expect(shownHint()).toBe(true);
    await settle();
    // Brought back by Undo, it settles as plain paper again.
    const back = await render(row({ returnFrom: { key: 'k', status: 'good', height: 84 } }));
    expect(back.root.findAllByType(Text).some((node) => node.props.children === 'In 8 days')).toBe(true);
    await settle();
    expect(back.root.findAllByType(Text).some((node) => node.props.children === 'In 8 days')).toBe(false);
  });

  test('is graded once, however often it is answered', async () => {
    const onGrade = jest.fn();
    const tree = await render(row({ onGrade }));
    await act(async () => {
      rowProps(tree).onAccessibilityAction({ nativeEvent: { actionName: 'known' } });
      rowProps(tree).onAccessibilityAction({ nativeEvent: { actionName: 'unknown' } });
    });
    await settle();
    expect(onGrade).toHaveBeenCalledTimes(1);
    expect(onGrade.mock.calls[0].slice(0, 2)).toEqual([word, 'good']);
  });

  test('can be graded again after Undo brought it back', async () => {
    const onGrade = jest.fn();
    const tree = await render(row({ onGrade, returnFrom: { key: 'k', status: 'good', height: 84 } }));
    await settle();
    // The glass it came back on has gone by now; its animations let go a tick
    // later, and the clock here is a pretend one.
    await settle(0);
    await update(tree, row({ onGrade, returnFrom: null }));
    await act(async () => { rowProps(tree).onAccessibilityAction({ nativeEvent: { actionName: 'unknown' } }); });
    await settle();
    expect(onGrade.mock.calls[0].slice(0, 2)).toEqual([word, 'bad']);
    // Not measured again yet: it leaves from the height it came back at.
    expect(onGrade.mock.calls[0][2]).toBe(84);
  });
});

describe('the stacks', () => {
  test('a card keeps its words until it has closed', async () => {
    const stack = (expandedKey) => (
      <WordStack
        items={[{ key: 'k', word, showWhen: true, whenLabel: 'Tomorrow', strength: 1, openLabel: 'Open' }]}
        expandedKey={expandedKey}
        labelOpacity={new Animated.Value(0)}
        onToggle={() => {}}
        onOpen={() => {}}
        noDefinitionLabel="none"
      />
    );
    const tree = await render(stack('k'));
    expect(shows(tree, 'garden')).toBe(true);
    await update(tree, stack(null));
    expect(shows(tree, 'garden')).toBe(true);
    await settle();
    expect(shows(tree, 'garden')).toBe(false);
  });

  test('a phone with no voice says so in the message bar', async () => {
    const tree = await render(
      <WordCardPager
        items={[{ key: 'k', word, whenLabel: 'Tomorrow', openLabel: 'Open' }]}
        height={600}
        onOpen={() => {}}
        labels={{ listen: 'listen', listenUnavailable: 'no voice', noDefinition: 'none', fromBook: 'book' }}
      />
    );
    await press(pressable(tree, 'accessibilityLabel', 'listen'));
    expect(getMessage()?.text).toBe('no voice');
  });
});

describe('the ⋮ menu', () => {
  test('opens, runs its row, and is gone once it has closed', async () => {
    const onWorksheet = jest.fn();
    const onClose = jest.fn();
    const menu = (visible) => <LearnMenu visible={visible} top={100} onWorksheet={onWorksheet} onClose={onClose} />;
    const tree = await render(menu(false));
    expect(tree.toJSON()).toBe(null);
    await update(tree, menu(true));
    await press(pressable(tree, 'accessibilityRole', 'menuitem'));
    expect(onWorksheet).toHaveBeenCalledTimes(1);
    await press(pressable(tree, 'accessibilityLabel', 'common.close'));
    expect(onClose).toHaveBeenCalledTimes(1);
    await update(tree, menu(false));
    await settle();
    expect(tree.toJSON()).toBe(null);
  });
});

describe('the worksheet', () => {
  const screen = (props) => (
    <WorksheetScreen visible words={[word]} language="zh" ownerId="guest" onClose={() => {}} {...props} />
  );

  test('keeps every choice and both buttons', async () => {
    const tree = await render(screen());
    ['writing.formatTian', 'writing.formatMi',
      'worksheet.sizeSmall', 'worksheet.sizeMedium', 'worksheet.sizeLarge',
      'worksheet.exampleOff', 'worksheet.exampleOn',
      'worksheet.print', 'worksheet.savePdf', 'common.close',
    ].forEach((label) => expect([label, Boolean(pressable(tree, 'accessibilityLabel', label))]).toEqual([label, true]));
    await press(pressable(tree, 'accessibilityLabel', 'worksheet.sizeLarge'));
    expect(pressable(tree, 'accessibilityLabel', 'worksheet.sizeLarge').props.accessibilityState).toEqual({ selected: true });
  });

  test('says where the PDF went, and asks nothing', async () => {
    const tree = await render(screen());
    await press(pressable(tree, 'accessibilityLabel', 'worksheet.savePdf'));
    await settle(0);
    expect(getMessage()?.text).toBe('worksheet.saved:words.pdf');
    expect(getDialog()).toBe(null);
  });

  test.each([
    ['printing fails', 'worksheet.print', () => printWorksheet.mockRejectedValueOnce(new Error('no')), 'writing.exportFailed'],
    ['saving fails', 'worksheet.savePdf', () => saveWorksheetPdf.mockRejectedValueOnce(new Error('no')), 'writing.exportFailed'],
    ['the phone cannot share', 'worksheet.savePdf', () => saveWorksheetPdf.mockResolvedValueOnce({ status: 'unavailable' }), 'writing.worksheetSaved'],
  ])('%s: a notice of its own, over the sheet', async (_, button, arrange, body) => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    arrange();
    const tree = await render(screen());
    await press(pressable(tree, 'accessibilityLabel', button));
    await settle(300);
    expect(shows(tree, body)).toBe(true);
    await press(pressable(tree, 'testID', 'confirm-accept'));
    expect(getDialog()).toBe(null);
  });

  test('keeps its words while it slides away', async () => {
    const { worksheetHtmlFor } = require('../../services/worksheetExport');
    const tree = await render(screen());
    await update(tree, screen({ visible: false, words: [] }));
    expect(worksheetHtmlFor.mock.calls.at(-1)[0].words).toEqual([word]);
  });
});
