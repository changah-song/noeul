import React from 'react';
import { Alert, Animated, Modal, Platform, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';

// The finish of Profile, sign-in and the account questions: cards that keep
// their words while they go, answers that wait, and no system pop-ups.

jest.mock('@expo/vector-icons', () => {
  const icon = () => null;
  return { Feather: icon, MaterialIcons: icon, MaterialCommunityIcons: icon };
}, { virtual: true });
jest.mock('react-native-safe-area-context', () => {
  const ReactLocal = require('react');
  return { SafeAreaInsetsContext: ReactLocal.createContext({ top: 0, bottom: 0, left: 0, right: 0 }) };
}, { virtual: true });
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: { configure: jest.fn() },
  statusCodes: {},
}), { virtual: true });
jest.mock('expo-apple-authentication', () => ({
  AppleAuthenticationButton: () => null,
  AppleAuthenticationButtonType: {},
  AppleAuthenticationButtonStyle: {},
}), { virtual: true });
jest.mock('../../services/supabase', () => ({
  supabase: { auth: { signInWithPassword: jest.fn(async () => ({ error: null })) } },
}));
jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key) => key, language: 'en' }),
}));
jest.mock('../../contexts/AppContext', () => ({ useAppContext: () => ({}) }));
jest.mock('../../contexts/LocalOwnerContext', () => ({ useLocalOwner: () => ({}) }));
jest.mock('../../services/Database', () => ({
  getWordStats: jest.fn(),
  getLearnedWords: jest.fn(),
}));

const CardModal = require('../ui/CardModal').default;
const ConfirmDialog = require('../ui/ConfirmDialog').default;
const LevelAdjustSheet = require('../shared/LevelAdjustSheet').default;
const WordStatsCard = require('../shared/WordStatsCard').default;
const LocalDataDecisionModal = require('../Auth/LocalDataDecisionModal').default;
const { AuthModal } = require('../../screens/Auth');
const { supabase } = require('../../services/supabase');
const { getWordStats } = require('../../services/Database');
const { cancelDialog, confirmDialog, getDialog } = require('../../services/dialog');

const colors = new Proxy({}, { get: () => '#101010' });
const mounted = [];
const render = async (element) => {
  let tree;
  await act(async () => { tree = renderer.create(element); });
  mounted.push(tree);
  return tree;
};
const shown = (tree) => JSON.stringify(tree.toJSON() ?? '');
const press = (tree, label) => act(async () => {
  const buttons = tree.root.findAll((node) => typeof node.props.onPress === 'function'
    && (node.props.accessibilityLabel === label
      || node.findAllByType(Text).some((text) => text.props.children === label)));
  await buttons.at(-1).props.onPress();
});

let hold = [];
beforeEach(() => {
  jest.useFakeTimers();
  hold = null;
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  // Animations end at once, unless a test holds them.
  jest.spyOn(Animated, 'timing').mockImplementation(() => ({
    start: (callback) => (hold ? hold.push(callback) : callback?.({ finished: true })),
    stop: () => {},
  }));
  jest.spyOn(Animated, 'loop').mockImplementation(() => ({ start: () => {}, stop: () => {} }));
});
afterEach(async () => {
  await act(async () => {
    mounted.splice(0).forEach((tree) => tree.unmount());
    cancelDialog();
  });
  expect(Alert.alert).not.toHaveBeenCalled();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('CardModal', () => {
  it('keeps its words until it is out of view', async () => {
    const tree = await render(<CardModal visible colors={colors}><Text>words</Text></CardModal>);
    hold = [];
    await act(async () => tree.update(<CardModal visible={false} colors={colors}>{null}</CardModal>));
    expect(shown(tree)).toContain('words');
    await act(async () => hold.splice(0).forEach((callback) => callback?.({ finished: true })));
    expect(tree.toJSON()).toBeNull();
  });
});

describe('ConfirmDialog', () => {
  it('can not be answered or put away while it is busy', async () => {
    const tree = await render(
      <ConfirmDialog visible busy busyLabel="Deleting…" colors={colors} title="Delete?" cancelLabel="Cancel" confirmLabel="Delete" onCancel={() => {}} onConfirm={() => {}} inline />
    );
    expect(shown(tree)).toContain('Deleting…');
    ['confirm-cancel', 'confirm-accept'].forEach((id) => {
      expect(tree.root.findAll((node) => node.props.testID === id)[0].props.disabled).toBe(true);
    });
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'Cancel')[0].props.onPress).toBeUndefined();
  });
});

describe('LevelAdjustSheet', () => {
  it('opens the next sheet only once it has gone', async () => {
    const onCheck = jest.fn();
    const onClose = jest.fn();
    const sheet = (visible) => (
      <LevelAdjustSheet visible={visible} onClose={onClose} onUnderlines={() => {}} onCheck={onCheck} />
    );
    const tree = await render(sheet(true));
    await press(tree, 'level.adjustCheck');
    expect(onClose).toHaveBeenCalled();
    expect(onCheck).not.toHaveBeenCalled();
    await act(async () => tree.update(sheet(false)));
    await act(async () => { jest.advanceTimersByTime(300); });
    expect(onCheck).toHaveBeenCalledTimes(1);
  });
});

describe('WordStatsCard', () => {
  it('has its shape before the counts are read', async () => {
    let arrive;
    getWordStats.mockImplementation(() => new Promise((resolve) => { arrive = resolve; }));
    const tree = await render(<WordStatsCard ownerId="o" profileId="p" language="ko" />);
    expect(tree.toJSON()).not.toBeNull();
    await act(async () => arrive({ met: 12, learning: 3, learned: 1, learnedThisMonth: 0 }));
    expect(shown(tree)).toContain('wordStats.met');
  });
});

describe('LocalDataDecisionModal', () => {
  it('asks again, in its own dialog, before anything is discarded', async () => {
    const onResolve = jest.fn();
    const tree = await render(
      <LocalDataDecisionModal decision={{ type: 'guest-login-existing-remote' }} user={{ email: 'a@b.c' }} onResolve={onResolve} />
    );
    await press(tree, 'localData.discard');
    expect(getDialog()).toEqual(expect.objectContaining({ title: 'localData.confirmDiscardTitle', destructive: true }));
    expect(onResolve).not.toHaveBeenCalled();
    await act(async () => cancelDialog());
    expect(onResolve).not.toHaveBeenCalled();

    await press(tree, 'localData.discard');
    await act(async () => confirmDialog());
    expect(onResolve).toHaveBeenCalledWith('discard');

    await press(tree, 'localData.merge');
    expect(onResolve).toHaveBeenLastCalledWith('merge');
  });

  // iOS drops a Modal opened while another (the sign-in window) is closing.
  it.each([['ios', 0], ['android', 1]])('on %s opens %i windows of its own', async (os, windows) => {
    const platform = jest.replaceProperty(Platform, 'OS', os);
    const tree = await render(
      <LocalDataDecisionModal decision={{ type: 'guest-login-existing-remote' }} user={null} onResolve={() => {}} />,
    );
    expect(shown(tree)).toContain('localData.offlineFoundTitle');
    expect(tree.root.findAllByType(Modal)).toHaveLength(windows);
    platform.restore();
  });
});

describe('AuthModal', () => {
  it('says what is missing in its own dialog, and sends nothing', async () => {
    const tree = await render(<AuthModal visible onClose={() => {}} />);
    await press(tree, 'auth.signIn');
    expect(getDialog()).toEqual(expect.objectContaining({ title: 'auth.missingInfoTitle', cancelLabel: null }));
    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('keeps what was typed when it changes to creating an account', async () => {
    const tree = await render(<AuthModal visible onClose={() => {}} />);
    const email = () => tree.root.findAll((node) => node.props.accessibilityLabel === 'auth.email' && node.props.onChangeText)[0];
    await act(async () => email().props.onChangeText('a@b.c'));
    await press(tree, 'auth.newHere');
    expect(shown(tree)).toContain('auth.createTitle');
    expect(email().props.value).toBe('a@b.c');
    expect(shown(tree)).not.toContain('auth.forgotPassword');
  });
});
