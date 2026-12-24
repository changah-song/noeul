import React from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import renderer, { act } from 'react-test-renderer';

// The first run's finish: steps that slide past each other, the flow fading
// away over the app, and a fold that starts closed.

let mockReduceMotion = false;
jest.mock('../../hooks/useReduceMotion', () => ({ __esModule: true, default: () => mockReduceMotion }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: ({ children }) => children }), { virtual: true });
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('../../screens/Onboarding', () => {
  const ReactLocal = require('react');
  const { Text: LocalText } = require('react-native');
  return { __esModule: true, default: () => ReactLocal.createElement(LocalText, null, 'onboarding') };
});

const StepSlide = require('../Onboarding/StepSlide').default;
const OnboardingLayer = require('../Onboarding/OnboardingLayer').default;
const Fold = require('../ui/Fold').default;

const render = async (element) => {
  let tree;
  await act(async () => { tree = renderer.create(element); });
  return tree;
};
const update = (tree, element) => act(async () => { tree.update(element); });
const settle = () => act(async () => { jest.advanceTimersByTime(1000); });
const shows = (tree, text) => tree.root.findAllByType(Text).some((node) => node.props.children === text);
const leaving = (tree) => tree.root.findAll((node) => node.props.testID === 'step-leaving' && node.type === 'View');

beforeEach(() => {
  mockReduceMotion = false;
  jest.useFakeTimers();
});
afterEach(() => { jest.useRealTimers(); });

describe('StepSlide', () => {
  const step = (index) => <StepSlide index={index}><Text>{`step ${index}`}</Text></StepSlide>;
  // Where the step on its way out is, once the move is over.
  const heading = async (from, to) => {
    const starts = [];
    const timing = jest.spyOn(Animated, 'timing').mockImplementation((value, config) => ({
      start: (done) => starts.push(() => { value.setValue(config.toValue); done?.({ finished: true }); }),
      stop: () => {},
    }));
    try {
      const tree = await render(step(from));
      await update(tree, step(to));
      expect(shows(tree, `step ${from}`)).toBe(true);
      expect(shows(tree, `step ${to}`)).toBe(true);
      expect(starts).toHaveLength(1);
      const old = tree.root.findAll((node) => node.props.testID === 'step-leaving')[0];
      expect(old.props.pointerEvents).toBe('none');
      const { opacity, transform } = StyleSheet.flatten(old.props.style);
      expect(opacity.__getValue()).toBe(1);
      expect(transform[0].translateX.__getValue()).toBeCloseTo(0);
      await act(async () => { starts[0](); });
      expect(opacity.__getValue()).toBe(0);
      expect(shows(tree, `step ${from}`)).toBe(false);
      act(() => tree.unmount());
      return transform[0].translateX.__getValue();
    } finally {
      timing.mockRestore();
    }
  };

  it('moves the old step off to the left going on, to the right going back, then drops it', async () => {
    expect(await heading(0, 1)).toBeLessThan(0);
    expect(await heading(1, 0)).toBeGreaterThan(0);
  });

  it('changes at once with reduced motion', async () => {
    mockReduceMotion = true;
    const tree = await render(step(0));
    await update(tree, step(1));
    expect(leaving(tree)).toHaveLength(0);
    expect(shows(tree, 'step 1')).toBe(true);
    act(() => tree.unmount());
  });
});

describe('OnboardingLayer', () => {
  const layer = (visible) => (
    <OnboardingLayer visible={visible} onDone={() => {}} backgroundColor="#fff" isDarkMode={false} />
  );

  it('is never there for someone past onboarding, and fades away untouchable when done', async () => {
    const past = await render(layer(false));
    expect(past.toJSON()).toBeNull();
    act(() => past.unmount());

    const tree = await render(layer(true));
    await settle();
    await update(tree, layer(false));
    expect(shows(tree, 'onboarding')).toBe(true);
    const box = tree.root.findAll((node) => node.props.testID === 'onboarding-layer' && node.type === 'View')[0];
    expect(box.props.pointerEvents).toBe('none');
    await settle();
    expect(tree.toJSON()).toBeNull();
    act(() => tree.unmount());
  });
});

it('Fold is closed in the very first frame of opening', async () => {
  let tree;
  let first = null;
  // Runs once the frame is in place, before Fold's own effect can set it moving.
  const Probe = () => {
    React.useLayoutEffect(() => { first = StyleSheet.flatten(tree.toJSON().props.style); }, []);
    return <View />;
  };
  tree = await render(<Fold open={false}><Probe /></Fold>);
  expect(tree.toJSON()).toBeNull();
  await update(tree, <Fold open><Probe /></Fold>);
  expect(first).toEqual(expect.objectContaining({ height: 0, overflow: 'hidden' }));
  act(() => tree.unmount());
});

it('usePresence takes something away at once with reduced motion, without an animation', async () => {
  const usePresence = require('../../hooks/usePresence').default;
  const Panel = ({ visible }) => (usePresence(visible, { reduceMotion: true }).mounted ? <Text>panel</Text> : null);
  const timing = jest.spyOn(Animated, 'timing');
  try {
    const tree = await render(<Panel visible />);
    expect(shows(tree, 'panel')).toBe(true);
    await update(tree, <Panel visible={false} />);
    expect(tree.toJSON()).toBeNull();
    expect(timing).not.toHaveBeenCalled();
    act(() => tree.unmount());
  } finally {
    timing.mockRestore();
  }
});
