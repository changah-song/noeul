import React from 'react';
import renderer, { act } from 'react-test-renderer';

// The menu over held text: every colour there is, right across the page, and
// only copy and explain where a passage can't be kept.

jest.mock('@expo/vector-icons', () => {
  const icon = () => null;
  return { Feather: icon, MaterialIcons: icon };
}, { virtual: true });
jest.mock('../../contexts/AppContext', () => ({
  useAppContext: () => ({ interfaceLanguage: 'en', isDarkMode: false }),
}));
let mockFrame = { x: 0, y: 0, width: 384, height: 800 };
jest.mock('../../hooks/useWindowOrigin', () => () => ({ ref: null, onLayout: () => {}, frame: mockFrame }));
jest.setTimeout(30000);

const { StyleSheet } = require('react-native');
const HoldMenu = require('../Read/HoldMenu').default;
const { HIGHLIGHT_COLORS } = require('../Read/highlightColors');
const { NOTE_FILTERS } = require('../../services/bookNotesList');

const byId = (tree, id) => tree.root.findAll((node) => node.props.testID === id)[0];
const mount = (props) => {
  let tree;
  act(() => {
    tree = renderer.create(<HoldMenu visible box={{ x: 200, y: 400, width: 60, height: 24 }} {...props} />);
  });
  return tree;
};
const placeOf = (tree) => tree.root.findAll((node) => node.props.pointerEvents === 'auto')
  .map((node) => StyleSheet.flatten(node.props.style)).find((style) => style?.width);

describe('HoldMenu', () => {
  beforeEach(() => { mockFrame = { x: 0, y: 0, width: 384, height: 800 }; });

  it('offers five colours, each with its own name and its own filter in the notes', () => {
    const onPickColor = jest.fn();
    const tree = mount({ onPickColor });
    const labels = HIGHLIGHT_COLORS.map(({ key }) => byId(tree, `highlight-${key}`).props.accessibilityLabel);
    expect(new Set(labels).size).toBe(5);
    expect(labels.every(Boolean)).toBe(true);
    act(() => byId(tree, 'highlight-purple').props.onPress());
    expect(onPickColor).toHaveBeenCalledWith('purple');
    HIGHLIGHT_COLORS.forEach(({ key }) => {
      expect(NOTE_FILTERS[key]({ kind: 'highlight', color: key })).toBe(true);
    });
  });

  it('goes right across a phone, and stays by the passage on a wide screen', () => {
    expect(placeOf(mount({}))).toMatchObject({ left: 8, width: 368 });
    mockFrame = { x: 0, y: 0, width: 1000, height: 700 };
    const wide = placeOf(mount({ box: { x: 700, y: 400, width: 60, height: 24 } }));
    expect(wide).toMatchObject({ left: 490, width: 480 });
  });

  it('is short when the passage can not be kept', () => {
    const tree = mount({ canMark: false });
    expect(byId(tree, 'highlight-yellow')).toBeUndefined();
    expect(byId(tree, 'hold-note')).toBeUndefined();
    expect(byId(tree, 'hold-copy')).toBeTruthy();
    expect(placeOf(tree).width).toBe(120);
  });
});
