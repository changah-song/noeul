import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';

// Profile's way into moving books: the sheet for an account, a question for a
// guest, and the sheet by itself when the download was accepted at launch.

jest.mock('@expo/vector-icons', () => ({ Feather: () => null }), { virtual: true });
jest.mock('react-native-safe-area-context', () => {
  const ReactLocal = require('react');
  return {
    SafeAreaInsetsContext: ReactLocal.createContext({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaProvider: ({ children }) => children,
  };
}, { virtual: true });
jest.mock('expo-clipboard', () => ({}), { virtual: true });
jest.mock('../../screens/Auth', () => ({ AuthModal: jest.fn(() => null) }));
jest.mock('../../services/accountDeletion', () => ({}));
jest.mock('../ui', () => ({ Screen: ({ children }) => children }));
jest.mock('../shared/WordCheckModal', () => ({ __esModule: true, default: () => null, OptionSheet: () => null }));
jest.mock('../shared/LevelAdjustSheet', () => () => null);
jest.mock('../shared/LevelCard', () => () => null);
jest.mock('../shared/SyncStatusRow', () => () => null);
jest.mock('../shared/FinishedReads', () => () => null);
jest.mock('../Profile/FinishedShelf', () => () => null);
jest.mock('../shared/WordStatsCard', () => () => null);
jest.mock('../shared/ProfileAvatar', () => () => null);
jest.mock('../Guide/ReaderGuide', () => () => null);
jest.mock('../Friends/FriendsSection', () => () => null);
jest.mock('../shared/BookTransferSheet', () => jest.fn(() => null));
jest.mock('../../hooks/useNavigationButtonsInset', () => ({ useNavigationButtonsInset: () => 0 }));
jest.mock('../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key) => key, language: 'en' }) }));
jest.mock('../../hooks/useReadingRecap', () => ({ useReadingRecapSetting: () => ({ available: false }) }));
const mockSetThemeMode = jest.fn();
jest.mock('../../contexts/AppContext', () => ({
  useAppContext: () => ({ interfaceLanguage: 'en', targetLanguage: 'ko', themeMode: 'light', setThemeMode: mockSetThemeMode }),
}));
jest.mock('../../contexts/LocalOwnerContext', () => ({ useLocalOwner: () => ({ activeOwnerId: 'u1' }) }));

const Profile = require('../../screens/Profile').default;
const BookTransferSheet = require('../shared/BookTransferSheet');
const { AuthModal } = require('../../screens/Auth');
const { cancelDialog, confirmDialog, getDialog } = require('../../services/dialog');

let tree;
const render = async (props) => {
  await act(async () => { tree = renderer.create(<Profile books={[]} bookTransferShelf={{}} {...props} />); });
};
const button = (label) => tree.root.findAll((node) => node.props.accessibilityLabel === label && node.props.onPress)[0];
const press = (label) => act(async () => { button(label).props.onPress(); });
// Moving books is a row in the settings, behind the gear.
const pressRow = async () => {
  await press('profile.settings');
  await press('transfer.title');
};
const sheetVisible = () => BookTransferSheet.mock.calls.at(-1)[0].visible;

afterEach(async () => {
  await act(async () => { tree.unmount(); cancelDialog(); });
});

it('opens the sheet for an account', async () => {
  await render({ user: { id: 'u1' } });
  expect(sheetVisible()).toBe(false);
  await pressRow();
  expect(sheetVisible()).toBe(true);
});

it('asks a guest to make an account first', async () => {
  await render({ user: { id: 'g', is_anonymous: true } });
  await pressRow();
  expect(sheetVisible()).toBe(false);
  expect(getDialog().body).toBe('transfer.guestBody');
  await act(async () => confirmDialog());
  expect(AuthModal.mock.calls.at(-1)[0]).toEqual(expect.objectContaining({ visible: true, mode: 'signup' }));
});

it('shows the download accepted as the app opened', async () => {
  await render({ user: { id: 'u1' }, route: { params: { showBookTransfer: 1 } } });
  expect(sheetVisible()).toBe(true);
});

const hasText = (text) => tree.root.findAllByType(Text).some((node) => node.props.children === text);

it('keeps the settings behind the gear, and back closes them', async () => {
  await render({ user: { id: 'u1', email: 'me@example.com' } });
  expect(hasText('profile.appearance')).toBe(false);
  await press('profile.settings');
  ['profile.learningLanguage', 'profile.interfaceLanguage', 'profile.appearance', 'guide.replay', 'me@example.com',
    'transfer.title', 'profile.logout', 'profile.deleteAccount', 'profile.privacyPolicy', 'profile.termsOfService', 'profile.contact',
  ].forEach((text) => expect([text, hasText(text)]).toEqual([text, true]));
  await press('profile.sepia');
  expect(mockSetThemeMode).toHaveBeenCalledWith('sepia');
});

it('tells a guest where their words are, and offers the same sign-in from the settings', async () => {
  await render({ user: { id: 'g', is_anonymous: true } });
  expect(hasText('profile.savedHere')).toBe(true);
  await press('profile.settings');
  expect(hasText('profile.logout')).toBe(false);
  expect(hasText('profile.deleteAccount')).toBe(false);
  await press('profile.signInOrCreate');
  expect(AuthModal.mock.calls.at(-1)[0]).toEqual(expect.objectContaining({ visible: true, mode: 'signin' }));
});
