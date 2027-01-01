import React from 'react';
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
jest.mock('../shared/WordStatsCard', () => () => null);
jest.mock('../shared/ProfileAvatar', () => () => null);
jest.mock('../Guide/ReaderGuide', () => () => null);
jest.mock('../Friends/FriendsSection', () => () => null);
jest.mock('../shared/BookTransferSheet', () => jest.fn(() => null));
jest.mock('../../hooks/useNavigationButtonsInset', () => ({ useNavigationButtonsInset: () => 0 }));
jest.mock('../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key) => key, language: 'en' }) }));
jest.mock('../../contexts/AppContext', () => ({
  useAppContext: () => ({ interfaceLanguage: 'en', targetLanguage: 'ko', themeMode: 'light' }),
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
const pressRow = () => act(async () => {
  tree.root.findAll((node) => node.props.accessibilityLabel === 'transfer.title' && node.props.onPress)[0].props.onPress();
});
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
