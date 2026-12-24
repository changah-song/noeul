import React from 'react';
import { Animated, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('@expo/vector-icons', () => ({ Feather: () => null }), { virtual: true });
jest.mock('react-native-safe-area-context', () => {
  const ReactLocal = require('react');
  return { SafeAreaInsetsContext: ReactLocal.createContext({ top: 0, bottom: 0, left: 0, right: 0 }) };
}, { virtual: true });
jest.mock('../../hooks/useTranslation', () => {
  const t = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key);
  return { useTranslation: () => ({ t, language: 'en' }) };
});
jest.mock('../../contexts/AppContext', () => ({ useAppContext: () => ({}) }));
jest.mock('../../contexts/LocalOwnerContext', () => ({
  useLocalOwner: () => ({ activeOwnerId: 'u1', syncGeneration: 1, syncPaused: false }),
}));
jest.mock('../../services/Database', () => ({}));
jest.mock('../../services/localOwnerCoordinator', () => ({
  isCurrentSyncGeneration: () => true, assertCanUploadForOwner: () => {},
}));
jest.mock('../../services/bookMarksTransfer', () => ({
  claimBookMarks: jest.fn(async () => {}),
  getBookMarks: jest.fn(async () => 0),
  hasBookMarks: jest.fn(async () => false),
  sendBookMarks: jest.fn(async () => 0),
}));
jest.mock('../../services/keepAwake', () => ({ keepAwake: jest.fn() }));
jest.mock('../../services/bookCloudSync', () => ({
  MAX_CLOUD_BOOK_BYTES: 50,
  isCloudBookUser: (user) => Boolean(user?.id),
  fetchBookTransfer: jest.fn(),
  startBookTransfer: jest.fn(),
  getBookSourceFile: jest.fn(async () => ({ uri: 'x', size: 1 })),
  sendBookFile: jest.fn(async () => true),
  downloadUserBook: jest.fn(async () => ({ uri: 'file:///n.epub', format: 'epub' })),
  endBookTransfer: jest.fn(async () => {}),
}));

const cloud = require('../../services/bookCloudSync');
const marks = require('../../services/bookMarksTransfer');
const BookTransferSheet = require('../shared/BookTransferSheet').default;
const { useBookTransferOffer } = require('../../hooks/useBookTransfer');
const { getDialog, cancelDialog } = require('../../services/dialog');

const user = { id: 'u1', email: 'reader@example.com' };
const status = (stored) => ({
  active: stored.length > 0, expiresAt: '2027-01-08T00:00:00Z', maxBytes: 100, usedBytes: 0, stored: new Set(stored),
});
const here = { id: 'a', title: 'A', uri: 'file:///a.epub', cloudId: 'c-a', cloudFilePath: 'u1/c-a/book.epub', downloaded: true };
const there = { id: 'b', title: 'B', uri: null, cloudId: 'c-b', cloudFilePath: 'u1/c-b/book.epub', downloaded: false, cloudFileStored: true };
const shelfOf = (books) => ({
  getBooks: () => books, pushBooks: async () => {}, pullBooks: async () => {}, updateBook: jest.fn(),
});

let tree;
const render = async (element) => {
  await act(async () => { tree = renderer.create(element); });
  await act(async () => {});
};
const shown = () => JSON.stringify(tree.toJSON() ?? '');
const press = (label) => act(async () => {
  const buttons = tree.root.findAll((node) => typeof node.props.onPress === 'function'
    && node.findAllByType(Text).some((text) => text.props.children === label));
  await buttons.at(-1).props.onPress();
});

beforeEach(() => {
  jest.spyOn(Animated, 'timing').mockImplementation(() => ({ start: (done) => done?.({ finished: true }), stop: () => {} }));
  jest.spyOn(Animated, 'loop').mockImplementation(() => ({ start: () => {}, stop: () => {} }));
});
afterEach(async () => {
  await act(async () => { tree.unmount(); cancelDialog(); });
  jest.restoreAllMocks();
});

it('on the old device: sends, then says what to do on the new one', async () => {
  cloud.fetchBookTransfer.mockResolvedValue(status([]));
  cloud.startBookTransfer.mockResolvedValue(status(['c-other']));
  await render(<BookTransferSheet visible onClose={() => {}} user={user} books={[here]} shelf={shelfOf([here])} />);
  expect(shown()).toContain('transfer.sendNote');
  expect(shown()).not.toContain('transfer.readyBody');
  await press('transfer.send');
  expect(cloud.sendBookFile).toHaveBeenCalledTimes(1);
  expect(shown()).toContain('transfer.readyBody');
  expect(shown()).toContain('reader@example.com');
  expect(shown()).not.toContain('transfer.sendNote');
});

it('with only library books: sends the bookmarks and notes', async () => {
  await AsyncStorage.clear();
  marks.hasBookMarks.mockResolvedValue(true);
  marks.sendBookMarks.mockResolvedValue(3);
  cloud.fetchBookTransfer.mockResolvedValue(status([]));
  cloud.startBookTransfer.mockResolvedValue({ ...status([]), active: true });
  await render(<BookTransferSheet visible onClose={() => {}} user={user} books={[]} shelf={shelfOf([])} />);
  expect(shown()).not.toContain('transfer.nothing');
  await press('transfer.sendMarks');
  expect(shown()).toContain('transfer.marksReadyBody');
  expect(shown()).toContain('transfer.delete');
  marks.hasBookMarks.mockResolvedValue(false);
  marks.sendBookMarks.mockResolvedValue(0);
  await AsyncStorage.clear();
});

it('on the new device: downloads what is waiting', async () => {
  cloud.fetchBookTransfer.mockResolvedValue(status(['c-b']));
  await render(<BookTransferSheet visible onClose={() => {}} user={user} books={[there]} shelf={shelfOf([there])} />);
  expect(shown()).toContain('transfer.getNote');
  await press('transfer.get');
  expect(cloud.downloadUserBook).toHaveBeenCalledTimes(1);
});

it('only the device that sent them says they are ready for a new one', async () => {
  cloud.fetchBookTransfer.mockResolvedValue(status(['c-a']));
  const sheet = () => <BookTransferSheet visible onClose={() => {}} user={user} books={[here]} shelf={shelfOf([here])} />;
  await AsyncStorage.removeItem('bookTransferSentHere.v1');
  await render(sheet());
  expect(shown()).not.toContain('transfer.readyBody');
  await act(async () => tree.unmount());
  await AsyncStorage.setItem('bookTransferSentHere.v1', 'u1');
  await render(sheet());
  expect(shown()).toContain('transfer.readyBody');
});

it('offers the waiting books once for each transfer', async () => {
  cloud.fetchBookTransfer.mockResolvedValue(status(['c-b']));
  const shelf = shelfOf([there]);
  const books = [there];
  const Offer = () => {
    useBookTransferOffer({ user, shelf, books });
    return null;
  };
  await render(<Offer />);
  expect(getDialog()?.title).toBe('transfer.offerTitle');
  await act(async () => { cancelDialog(); tree.unmount(); });
  await render(<Offer />);
  expect(getDialog()).toBeNull();
});
