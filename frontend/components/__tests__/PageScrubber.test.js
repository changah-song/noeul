import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';

// The row along the bottom of a book: the line, then focus mode, then play.

jest.mock('@expo/vector-icons', () => {
  const icon = () => null;
  return { Feather: icon, MaterialIcons: icon, MaterialCommunityIcons: icon };
}, { virtual: true });
jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key) => key, language: 'en' }),
}));
jest.mock('../../services/haptics', () => ({ tapSelect: jest.fn() }));

const { PAGE_SCRUBBER_LINE, default: PageScrubber } = require('../Read/PageScrubber');

const render = async (props) => {
  let tree;
  await act(async () => { tree = renderer.create(<PageScrubber progress={0.4} {...props} />); });
  return tree;
};
const buttons = (tree) => tree.root
  .findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button')
  .map((node) => node.props.accessibilityLabel);
const button = (tree, label) => tree.root.findAll(
  (node) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function'
)[0];

describe('page scrubber buttons', () => {
  it('puts focus mode before play', async () => {
    const onFocusMode = jest.fn();
    const onListen = jest.fn();
    const tree = await render({ onFocusMode, focusLabel: 'Focus', onListen, listenLabel: 'Listen' });
    expect(buttons(tree)).toEqual(['Focus', 'Listen']);

    await act(async () => { button(tree, 'Focus').props.onPress(); });
    expect(onFocusMode).toHaveBeenCalledTimes(1);
    expect(onListen).not.toHaveBeenCalled();
  });

  it('shows whether focus mode is on', async () => {
    const props = { onFocusMode: jest.fn(), focusLabel: 'Focus' };
    const off = await render(props);
    const on = await render({ ...props, focusOn: true });
    expect(button(off, 'Focus').props.accessibilityState).toEqual({ selected: false });
    expect(button(on, 'Focus').props.accessibilityState).toEqual({ selected: true });
    expect(StyleSheet.flatten(button(off, 'Focus').props.style).backgroundColor).toBeUndefined();
    expect(StyleSheet.flatten(button(on, 'Focus').props.style).backgroundColor).toBeTruthy();
  });

  it('keeps the focus progress line in the same place as the line', () => {
    // percent 54, then two 48 buttons 8 apart, then the 12 at the edge.
    expect(PAGE_SCRUBBER_LINE.right).toBe(54 + 8 + 48 + 8 + 48 + 12);
  });
});
