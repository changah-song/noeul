import React from 'react';
import renderer, { act } from 'react-test-renderer';

// The level picker must save under the signed-in account. It used to read the
// owner id from the app context, which has none, so picks went to "guest" and
// never reached the reader's underlines.

jest.mock('@expo/vector-icons', () => ({ Feather: () => null }), { virtual: true });
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(() => Promise.resolve(null)),
  setItem: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../contexts/AppContext', () => ({
  useAppContext: () => ({ activeProfileId: 'profile-1', targetLanguage: 'ko', setTargetLanguageLevel: jest.fn() }),
}));
jest.mock('../../contexts/LocalOwnerContext', () => ({
  useLocalOwner: () => ({ activeOwnerId: 'account-123' }),
}));
jest.mock('../../services/Database', () => ({
  getProfileAbility: jest.fn(() => Promise.resolve(null)),
  setProfileAbilityFromVocab: jest.fn(() => Promise.resolve()),
}));

require('react-native').Platform.OS = 'android';
const VocabLevelModal = require('../shared/VocabLevelModal').default;
const AsyncStorage = require('@react-native-async-storage/async-storage');
const Database = require('../../services/Database');

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

let mountedTree = null;

it('saves the pick and the ability under the signed-in account', async () => {
  let tree;
  await act(async () => {
    tree = mountedTree = renderer.create(<VocabLevelModal visible onClose={jest.fn()} />);
  });
  await flush();
  const rows = tree.root.findAll((node) => node.props.accessibilityRole === 'radio' && typeof node.props.onPress === 'function');
  await act(async () => { rows[3].props.onPress(); });
  const confirm = tree.root.findAll((node) => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function' && node.props.disabled !== undefined)[0];
  await act(async () => { await confirm.props.onPress(); });
  await flush();

  expect(Database.setProfileAbilityFromVocab).toHaveBeenCalledWith(expect.objectContaining({
    ownerId: 'account-123', profileId: 'profile-1', language: 'ko',
  }));
  expect(AsyncStorage.setItem).toHaveBeenCalledWith('vocabLevelPick:account-123:profile-1:ko', expect.any(String));
  expect(AsyncStorage.getItem).toHaveBeenCalledWith('vocabLevelPick:account-123:profile-1:ko');
});

it('saves "none of these yet" below the first tier, held loosely', async () => {
  Database.setProfileAbilityFromVocab.mockClear();
  AsyncStorage.setItem.mockClear();
  const { BEGINNER_THETA, BEGINNER_SEED_VARIANCE } = require('../../services/vocabSizeLevels');
  let tree;
  await act(async () => {
    tree = mountedTree = renderer.create(<VocabLevelModal visible onClose={jest.fn()} />);
  });
  await flush();
  const rows = tree.root.findAll((node) => node.props.accessibilityRole === 'radio' && typeof node.props.onPress === 'function');
  // The first row is "none of these yet".
  await act(async () => { rows[0].props.onPress(); });
  const confirm = tree.root.findAll((node) => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function' && node.props.disabled !== undefined)[0];
  await act(async () => { await confirm.props.onPress(); });
  await flush();

  expect(Database.setProfileAbilityFromVocab).toHaveBeenCalledWith(expect.objectContaining({
    theta: BEGINNER_THETA, variance: BEGINNER_SEED_VARIANCE,
  }));
  expect(AsyncStorage.setItem).toHaveBeenCalledWith('vocabLevelPick:account-123:profile-1:ko', 'none');
});

it('keeps the word check on the sheet while it closes', async () => {
  const onClose = jest.fn();
  const sheet = (visible) => <VocabLevelModal visible={visible} onClose={onClose} />;
  await act(async () => { mountedTree = renderer.create(sheet(true)); });
  await flush();
  const press = (match) => act(async () => {
    await mountedTree.root.findAll((node) => typeof node.props.onPress === 'function' && match(node.props))[0].props.onPress();
  });
  const rows = () => mountedTree.root.findAll((node) => node.props.accessibilityRole === 'radio').length;
  await press((props) => props.accessibilityRole === 'link');
  expect(rows()).toBe(0);
  await press((props) => props.accessibilityLabel === 'Close');
  expect(onClose).toHaveBeenCalled();
  // On its way out: still the word check, not the list.
  await act(async () => mountedTree.update(sheet(false)));
  expect(mountedTree.toJSON()).not.toBeNull();
  expect(rows()).toBe(0);
});

// The "saved" message would otherwise outlive the test.
afterEach(() => act(async () => {
  mountedTree?.unmount();
  require('../../services/messageBar').hideMessage();
}));

// Lets the last sheet's animation run out before the environment goes.
afterAll(() => new Promise((resolve) => setTimeout(resolve, 500)));
