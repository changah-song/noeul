import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Animated } from 'react-native';

jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key) => key, language: 'en' }),
}));
jest.mock('../../hooks/useNavigationButtonsInset', () => ({ useNavigationButtonsInset: () => 0 }));
jest.mock('@expo/vector-icons', () => ({ Feather: () => null }), { virtual: true });

const { PillTabBar } = require('../shared/TabBar');
const Floating = require('../ui/Floating').default;

const routes = ['Home', 'Learn', 'Read'].map((name) => ({ key: name, name }));
const bar = (index, navigation) => (
  <PillTabBar
    state={{ index, routes }}
    navigation={navigation}
    descriptors={Object.fromEntries(routes.map((route) => [route.key, { options: {} }]))}
  />
);

test('the pill goes to the other tab, and is not there while reading', async () => {
  const animations = ['spring', 'timing'].map((kind) => (
    jest.spyOn(Animated, kind).mockImplementation(() => ({ start: (done) => done?.({ finished: true }), stop: () => {} }))
  ));
  const navigation = { emit: () => ({ defaultPrevented: false }), navigate: jest.fn() };
  let tree;
  await act(async () => { tree = renderer.create(bar(0, navigation)); });
  expect(tree.root.findAllByType(Floating)).toHaveLength(1);
  const learn = tree.root.findAll((node) => node.props.accessibilityLabel === 'tabs.learn' && node.props.onPress)[0];
  await act(async () => learn.props.onPress());
  expect(navigation.navigate).toHaveBeenCalledWith('Learn');

  let reading;
  await act(async () => { reading = renderer.create(bar(2, navigation)); });
  expect(reading.toJSON()).toBeNull();
  animations.forEach((animation) => animation.mockRestore());
});
