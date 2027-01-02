// The "where you left off" notification: what it says, when, and for whom.

const mockNative = {
  on: true,
  isRecapEnabled: jest.fn(() => mockNative.on),
  isRecapAllowed: jest.fn(() => true),
  setRecapEnabled: jest.fn(async (on) => { mockNative.on = on; }),
  setRecap: jest.fn(async () => {}),
  clearRecap: jest.fn(async () => {}),
};
jest.mock('../../modules/saved-words-notification/src', () => ({
  __esModule: true,
  get default() { return mockNative; },
}));
jest.mock('../api/bookRecap', () => ({ fetchBookRecap: jest.fn() }));
jest.mock('../adaptedReadings', () => ({ isAdaptedReadingUri: (uri) => uri.startsWith('adapted://') }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import { fetchBookRecap } from '../api/bookRecap';
import {
  dropReadingRecap, endOfChapter, lastPagesRead, listenForReadOnTaps, noteReadingStarted, noteReadingStopped,
  parseReadOnUrl, recapTime, setReadingNow, turnOffReadingRecap,
} from '../readingRecap';

const t = (key) => key;
const settle = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); await new Promise((done) => { setTimeout(done, 0); }); };
const evening = new Date(2027, 0, 3, 21, 0);
const book = { uri: 'file:///a b.epub', title: '狂人日记' };
const text = '他翻开历史一查，这历史没有年代。'.repeat(12);
const close = (fields = {}) => noteReadingStopped({ ownerId: 'me', book, progress: 0.251, text, language: 'en', t, now: evening, ...fields });
const shown = () => mockNative.setRecap.mock.calls.at(-1);

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  mockNative.on = true;
  setReadingNow(false);
  fetchBookRecap.mockResolvedValue('He finds no dates. He reads all night.');
});

describe('the last pages', () => {
  const blocks = [
    { id: 'n', text: 'A note.', excludeFromText: true },
    { id: 'a', text: 'One. ' }, { id: 'b', text: 'Two. Three. Four.' }, { id: 'c', text: 'x'.repeat(2000) },
  ];
  it('ends about where the screen does', () => {
    const read = lastPagesRead({ blocks, anchorBlockId: 'b', anchorOffset: 5 });
    expect(read.startsWith('One. \nTwo. Three. Four.')).toBe(true);
    expect(read.length).toBeLessThan(600);
    expect(lastPagesRead({ blocks, anchorBlockId: 'gone' })).toBe('');
  });
  it('reaches back into the chapter before', () => {
    expect(lastPagesRead({ blocks, anchorBlockId: 'a', anchorOffset: 0, earlier: endOfChapter([{ id: 'z', text: 'The end of one.' }]) }))
      .toMatch(/^The end of one\.\n+One\./);
  });
});

describe('when', () => {
  const at = (...args) => new Date(recapTime(...args));
  it('is tomorrow at the usual time', () => {
    const starts = [15 * 60, 16 * 60, 3 * 60]; // 20:00, 21:00, 08:00, counted from five
    expect(at(starts, evening)).toEqual(new Date(2027, 0, 4, 20, 0));
    // One in the morning still belongs to the evening before.
    expect(at(starts, new Date(2027, 0, 4, 1, 0))).toEqual(new Date(2027, 0, 4, 20, 0));
  });
  it('is never in the night', () => {
    expect(at([20 * 60], evening).getHours()).toBe(22);
    expect(at([30], evening).getHours()).toBe(8);
  });
});

describe('closing a book', () => {
  it('sets it at once, then with the two sentences', async () => {
    await noteReadingStarted({ ownerId: 'me', now: evening });
    await close();
    expect(mockNative.setRecap.mock.calls[0][0]).toMatchObject({ title: '狂人日记 · 25%', body: 'recapNotification.body' });
    await settle();
    expect(shown()[0]).toMatchObject({ body: 'He finds no dates. He reads all night.' });
    expect(shown()[1]).toBe(new Date(2027, 0, 4, 21, 0).getTime());
    expect(parseReadOnUrl(shown()[0].link)).toMatchObject({ bookUri: book.uri });
  });

  it('asks the server once for the same place', async () => {
    await noteReadingStarted({ ownerId: 'me', now: evening });
    await close();
    await settle();
    await noteReadingStarted({ ownerId: 'me', now: evening });
    await close();
    await settle();
    expect(fetchBookRecap).toHaveBeenCalledTimes(1);
    expect(shown()[0].body).toBe('He finds no dates. He reads all night.');
  });

  it('a guest, or someone offline, is told to pick it up again', async () => {
    await noteReadingStarted({ ownerId: 'guest', now: evening });
    await close({ ownerId: 'guest' });
    await settle();
    expect(fetchBookRecap).not.toHaveBeenCalled();
    expect(shown()[0].body).toBe('recapNotification.body');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    fetchBookRecap.mockRejectedValue(new Error('offline'));
    await noteReadingStarted({ ownerId: 'me', now: evening });
    await close();
    await settle();
    expect(shown()[0].body).toBe('recapNotification.body');
    warn.mockRestore();
  });

  it('opened again before the answer came, it stays away', async () => {
    let answer;
    fetchBookRecap.mockReturnValue(new Promise((done) => { answer = done; }));
    await noteReadingStarted({ ownerId: 'me', now: evening });
    await close();
    setReadingNow(true);
    await noteReadingStarted({ ownerId: 'me', now: evening });
    answer('Late.');
    await settle();
    expect(mockNative.setRecap).toHaveBeenCalledTimes(1);
    expect(mockNative.clearRecap).toHaveBeenCalledTimes(2);
  });

  it('a finished book has nothing to go back to', async () => {
    await noteReadingStarted({ ownerId: 'me', now: evening });
    await close();
    await settle();
    mockNative.setRecap.mockClear();
    await close({ progress: 1 });
    expect(mockNative.setRecap).not.toHaveBeenCalled();
  });

  it('a daily read leaves the book before it', async () => {
    await noteReadingStarted({ ownerId: 'me', now: evening });
    await close();
    await settle();
    await close({ book: { uri: 'adapted://1', title: 'x' } });
    expect(shown()[0].title).toBe('狂人日记 · 25%');
  });
});

it('keeps and sends nothing while it is off', async () => {
  mockNative.on = false;
  await noteReadingStarted({ ownerId: 'me' });
  await close();
  await settle();
  expect(mockNative.setRecap).not.toHaveBeenCalled();
  expect(fetchBookRecap).not.toHaveBeenCalled();
  expect(await AsyncStorage.getAllKeys()).toEqual([]);
});

it('turning it off, another account or a deleted book forgets it', async () => {
  await noteReadingStarted({ ownerId: 'me', now: evening });
  await close();
  await settle();
  mockNative.clearRecap.mockClear();
  await dropReadingRecap(({ ownerId }) => ownerId !== 'me');
  expect(mockNative.clearRecap).not.toHaveBeenCalled();
  await dropReadingRecap(({ last }) => last.bookUri === book.uri);
  expect(mockNative.clearRecap).toHaveBeenCalled();
  await turnOffReadingRecap();
  expect(await AsyncStorage.getAllKeys()).toEqual([]);
});

it('takes each tap once', async () => {
  const link = `noeul://read-on?n=7&book=${encodeURIComponent(book.uri)}`;
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(link);
  jest.spyOn(Linking, 'addEventListener').mockReturnValue({ remove: () => {} });
  const onTap = jest.fn();
  listenForReadOnTaps(onTap)();
  listenForReadOnTaps(onTap);
  await settle();
  listenForReadOnTaps(onTap);
  await settle();
  expect(onTap.mock.calls).toEqual([[book.uri]]);
  expect(parseReadOnUrl('noeul://saved-word/3?n=1')).toBeNull();
});
