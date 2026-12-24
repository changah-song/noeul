jest.mock('../bookCloudSync', () => ({
  MAX_CLOUD_BOOK_BYTES: 50,
  isCloudBookUser: (user) => Boolean(user?.id) && !user.is_anonymous,
  downloadUserBook: jest.fn(),
  endBookTransfer: jest.fn(async () => {}),
  fetchBookTransfer: jest.fn(),
  getBookSourceFile: jest.fn(),
  sendBookFile: jest.fn(),
  startBookTransfer: jest.fn(),
}));
jest.mock('../cloudBookFiles', () => ({
  isOwnLocalBook: (book) => Boolean(book?.uri && book.downloaded !== false && !book.publicLibrary),
}));
jest.mock('../bookCoverColors', () => ({ extractBookCoverColors: jest.fn(async () => ({ coverAccentColor: '#123' })) }));
jest.mock('../bookMarksTransfer', () => ({
  claimBookMarks: jest.fn(async () => {}),
  getBookMarks: jest.fn(async () => 2),
  hasBookMarks: jest.fn(async () => true),
  sendBookMarks: jest.fn(async () => 2),
}));
jest.mock('../keepAwake', () => ({ keepAwake: jest.fn() }));
jest.mock('../localOwnerCoordinator', () => ({ isCurrentSyncGeneration: jest.fn(() => true) }));

const AsyncStorage = require('@react-native-async-storage/async-storage');
const cloud = require('../bookCloudSync');
const marks = require('../bookMarksTransfer');
const { keepAwake } = require('../keepAwake');
const { isCurrentSyncGeneration } = require('../localOwnerCoordinator');
const transfer = require('../bookTransfer');

const user = { id: 'u1' };
const status = (stored = [], extra = {}) => ({
  active: true, expiresAt: '2027-01-08T00:00:00Z', maxBytes: 100, usedBytes: 0, stored: new Set(stored), ...extra,
});
const own = (id, extra = {}) => ({
  id, uri: `file:///${id}.epub`, title: id, cloudId: `c-${id}`, cloudFilePath: `u1/c-${id}/book.epub`, downloaded: true, ...extra,
});
const elsewhere = (id, extra = {}) => own(id, { uri: null, downloaded: false, cloudFileStored: false, progress: 0.4, ...extra });

const makeContext = (books) => {
  let list = books;
  const shelf = {
    getBooks: () => list,
    pushBooks: jest.fn(async () => {}),
    pullBooks: jest.fn(async () => {}),
    updateBook: jest.fn((book, patch) => {
      list = list.map((item) => (item.cloudId === book.cloudId ? { ...item, ...patch } : item));
    }),
    setBooks: (next) => { list = next; },
  };
  return { user, ownerId: 'u1', generation: 1, shelf };
};

let warn;
beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  isCurrentSyncGeneration.mockReturnValue(true);
  cloud.startBookTransfer.mockResolvedValue(status());
  cloud.getBookSourceFile.mockImplementation(async (book) => ({ uri: book.uri, size: 10 }));
  cloud.sendBookFile.mockResolvedValue(true);
});
afterEach(() => warn.mockRestore());

describe('sending', () => {
  it('sends own books, newest first, and not library or already stored ones', async () => {
    cloud.startBookTransfer.mockResolvedValue(status(['c-there']));
    const context = makeContext([
      own('old', { lastOpenedAt: '2026-01-01' }),
      own('new', { lastOpenedAt: '2026-12-01' }),
      own('there'), own('library', { publicLibrary: true }), elsewhere('gone'),
    ]);
    const result = await transfer.sendBooks(context);
    expect(cloud.sendBookFile.mock.calls.map(([args]) => args.book.id)).toEqual(['new', 'old']);
    expect(result).toEqual({ kind: 'sending', moved: 2, failed: 0, marksFailed: false, leftOut: [] });
    expect(transfer.getBookTransfer().status.stored).toEqual(new Set(['c-there', 'c-new', 'c-old']));
    expect(transfer.getBookTransfer().running).toBeNull();
    expect(keepAwake.mock.calls.map(([, on]) => on)).toEqual([true, false]);
  });

  it('waits for the rows made just before it, so no book gets two', async () => {
    const context = makeContext([own('a', { cloudId: null, cloudFilePath: null })]);
    context.shelf.pushBooks.mockImplementation(async () => context.shelf.setBooks([own('a')]));
    await transfer.sendBooks(context);
    expect(cloud.sendBookFile.mock.calls[0][0].book.cloudId).toBe('c-a');
  });

  it('names the books that are missing, too large or past the room left', async () => {
    cloud.startBookTransfer.mockResolvedValue(status([], { usedBytes: 60 }));
    const files = { a: 30, big: 51, gone: null, b: 20, c: 10 };
    cloud.getBookSourceFile.mockImplementation(async (book) => (files[book.id] ? { uri: book.uri, size: files[book.id] } : null));
    const context = makeContext(Object.keys(files).map((id) => own(id)));
    const result = await transfer.sendBooks(context);
    expect(result.moved).toBe(2);
    expect(result.leftOut).toEqual(['big', 'gone', 'b']);
  });

  it('goes on past a book that fails, and sends only that one next time', async () => {
    cloud.sendBookFile.mockRejectedValueOnce(new Error('network'));
    const context = makeContext([own('a'), own('b')]);
    expect(await transfer.sendBooks(context)).toEqual(expect.objectContaining({ moved: 1, failed: 1 }));
    cloud.startBookTransfer.mockResolvedValue(status(['c-b']));
    cloud.sendBookFile.mockClear();
    await transfer.sendBooks(context);
    expect(cloud.sendBookFile.mock.calls.map(([args]) => args.book.id)).toEqual(['a']);
  });

  it('stops the upload under way', async () => {
    const cancel = jest.fn();
    cloud.sendBookFile.mockImplementation(async ({ onTask }) => {
      onTask({ cancel });
      transfer.stopBookTransfer();
      return false;
    });
    const result = await transfer.sendBooks(makeContext([own('a'), own('b')]));
    expect(cancel).toHaveBeenCalled();
    expect(cloud.sendBookFile).toHaveBeenCalledTimes(1);
    expect(result).toEqual(expect.objectContaining({ moved: 0, failed: 0 }));
  });

  it('says when storage is full', async () => {
    cloud.startBookTransfer.mockRejectedValue(new Error('book_transfer_full'));
    expect(await transfer.sendBooks(makeContext([own('a')]))).toBeNull();
    expect(transfer.getBookTransfer()).toEqual(expect.objectContaining({ running: null, error: 'full' }));
  });

  it('does nothing for a guest', async () => {
    const context = { ...makeContext([own('a')]), user: { id: 'u1', is_anonymous: true } };
    expect(await transfer.sendBooks(context)).toBeNull();
    expect(cloud.startBookTransfer).not.toHaveBeenCalled();
  });
});

describe('getting', () => {
  beforeEach(() => {
    cloud.downloadUserBook.mockImplementation(async ({ cloudBook }) => ({
      uri: `file:///new/${cloudBook.cloudId}.epub`, format: 'epub', cover: 'file:///cover.jpg', progress: 0, downloaded: true,
    }));
  });

  it('puts the files on the shelf, keeping the reading position and order', async () => {
    cloud.fetchBookTransfer.mockResolvedValue(status(['c-a', 'c-here']));
    const context = makeContext([elsewhere('a', { cloudLastOpenedAt: '2026-11-01' }), elsewhere('notsent'), own('here')]);
    const result = await transfer.getBooks(context);
    expect(result).toEqual(expect.objectContaining({ kind: 'getting', moved: 1, failed: 0 }));
    expect(context.shelf.pullBooks).toHaveBeenCalled();
    expect(cloud.downloadUserBook).toHaveBeenCalledTimes(1);
    expect(context.shelf.getBooks()[0]).toEqual(expect.objectContaining({
      uri: 'file:///new/c-a.epub', downloaded: true, progress: 0.4, lastOpenedAt: '2026-11-01', coverAccentColor: '#123',
    }));
    expect(context.shelf.getBooks()[1].downloaded).toBe(false);
  });

  it('counts a failed download and goes on', async () => {
    cloud.fetchBookTransfer.mockResolvedValue(status(['c-a', 'c-b']));
    cloud.downloadUserBook.mockRejectedValueOnce(new Error('network'));
    const result = await transfer.getBooks(makeContext([elsewhere('a'), elsewhere('b')]));
    expect(result).toEqual(expect.objectContaining({ moved: 1, failed: 1 }));
  });

  it('leaves the shelf alone when the account changes meanwhile', async () => {
    cloud.fetchBookTransfer.mockResolvedValue(status(['c-a']));
    const context = makeContext([elsewhere('a')]);
    cloud.downloadUserBook.mockImplementation(async () => {
      isCurrentSyncGeneration.mockReturnValue(false);
      return { uri: 'file:///x.epub' };
    });
    expect(await transfer.getBooks(context)).toBeNull();
    expect(context.shelf.updateBook).not.toHaveBeenCalled();
    expect(transfer.getBookTransfer().status).toBeNull();
  });

  it('has nothing to get once the transfer is over', () => {
    expect(transfer.booksToGet([elsewhere('a')], status(['c-a'], { active: false }))).toEqual([]);
  });
});

describe('bookmarks and notes', () => {
  const MARKS_AT = '2026-12-25T00:00:00Z';

  it('go with the books, and again from the same device later', async () => {
    const context = makeContext([own('a')]);
    await transfer.sendBooks(context);
    expect(marks.sendBookMarks).toHaveBeenCalledTimes(1);
    cloud.fetchBookTransfer.mockResolvedValue(status(['c-a'], { marksAt: MARKS_AT }));
    await transfer.refreshBookTransfer(context);
    expect(marks.sendBookMarks).toHaveBeenCalledTimes(2);
    expect(marks.getBookMarks).not.toHaveBeenCalled();
  });

  it('go when there are no books to send, and this is then the old device', async () => {
    await transfer.sendBooks(makeContext([]));
    expect(transfer.getBookTransfer()).toEqual(expect.objectContaining({ sentHere: true }));
    expect(transfer.getBookTransfer().status.marksAt).toBeTruthy();
  });

  it('come down on the new device, with the files or without any', async () => {
    cloud.fetchBookTransfer.mockResolvedValue(status([], { marksAt: MARKS_AT }));
    await transfer.refreshBookTransfer(makeContext([]));
    expect(marks.getBookMarks).toHaveBeenCalledTimes(1);
    expect(marks.sendBookMarks).not.toHaveBeenCalled();

    cloud.fetchBookTransfer.mockResolvedValue(status(['c-a'], { marksAt: MARKS_AT }));
    cloud.downloadUserBook.mockResolvedValue({ uri: 'file:///new/a.epub' });
    await transfer.getBooks(makeContext([elsewhere('a')]));
    expect(marks.getBookMarks).toHaveBeenCalledTimes(2);
    expect(marks.claimBookMarks).toHaveBeenCalledWith('u1', 'c-a', 'file:///new/a.epub');
  });

  it('that fail are reported, do not hold up the books, and are tried again', async () => {
    marks.sendBookMarks.mockRejectedValueOnce(new Error('network'));
    const context = makeContext([own('a')]);
    expect(await transfer.sendBooks(context)).toEqual(expect.objectContaining({ moved: 1, marksFailed: true }));
    cloud.fetchBookTransfer.mockResolvedValue(status(['c-a']));
    await transfer.refreshBookTransfer(context);
    expect(transfer.getBookTransfer().result.marksFailed).toBe(false);
  });

  it('stop moving once the transfer is over', async () => {
    const context = makeContext([own('a')]);
    await transfer.sendBooks(context);
    marks.sendBookMarks.mockClear();
    cloud.fetchBookTransfer.mockResolvedValue(status([], { active: false }));
    await transfer.refreshBookTransfer(context);
    expect(marks.sendBookMarks).not.toHaveBeenCalled();
    expect(transfer.getBookTransfer().sentHere).toBe(false);
  });
});

it('ending the transfer marks the books as not in the cloud', async () => {
  cloud.fetchBookTransfer.mockResolvedValue(status(['c-a']));
  const context = makeContext([own('a', { cloudFileStored: true })]);
  await transfer.refreshBookTransfer(context);
  cloud.fetchBookTransfer.mockResolvedValue(status([], { active: false }));
  expect(await transfer.deleteTransferredCopies(context)).toBe(true);
  expect(cloud.endBookTransfer).toHaveBeenCalled();
  expect(context.shelf.getBooks()[0].cloudFileStored).toBe(false);
  expect(transfer.getBookTransfer().status.active).toBe(false);
});
