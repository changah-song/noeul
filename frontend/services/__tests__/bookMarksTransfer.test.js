jest.mock('../hanjaDatabase', () => ({ initializeHanjaDatabase: jest.fn().mockResolvedValue(undefined) }));
// The account: marks merged by row id, as save_transfer_marks does.
jest.mock('../bookCloudSync', () => {
  const account = { marks: {} };
  return {
    __account: account,
    saveTransferMarks: jest.fn(async (_context, marks) => {
      account.marks = { ...account.marks, ...JSON.parse(JSON.stringify(marks)) };
    }),
    fetchTransferMarks: jest.fn(async () => JSON.parse(JSON.stringify(account.marks))),
  };
});
jest.mock('../publicDomainBooks', () => ({ isPublicDomainBookUri: (uri) => String(uri).startsWith('public-domain:') }));
jest.mock('../publicLibraryService', () => ({ getLocalPath: (path) => `file:///library/${path}` }));

const SQLite = require('expo-sqlite');
const { __account: account } = require('../bookCloudSync');
const db = require('../Database');
const { claimBookMarks, getBookMarks, hasBookMarks, sendBookMarks } = require('../bookMarksTransfer');

const OWNER = 'u1';
const scope = { ownerId: OWNER, profileId: 'p-ko', language: 'ko' };
const contextOf = (books) => ({ user: { id: OWNER }, ownerId: OWNER, generation: 1, shelf: { getBooks: () => books } });
const mine = { uri: 'file:///old/a.epub', cloudId: 'c-a', downloaded: true };
const library = { uri: 'file:///library/x.epub', publicLibrary: true, publicLibraryStoragePath: 'x.epub', downloaded: true };
const arrived = 'file:///new/a.epub';

const newDevice = async () => {
  SQLite.__resetMockDatabases();
  await db.initAllTables();
};
const marksAt = async (uri) => ({
  notes: await db.getBookNotes(uri, scope),
  bookmarks: await db.getBookBookmarks(uri, scope),
  highlights: await db.getBookHighlights(uri, scope),
});

let made;
beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  account.marks = {};
  await newDevice();
  made = {
    note: await db.insertBookNote({ ...scope, bookUri: mine.uri, note: 'Remember him', progress: 0.4 }),
    bookmark: await db.insertBookBookmark({
      ...scope, bookUri: mine.uri, spineIndex: 3, pageIndex: 2, firstBlockId: 'b7', progress: 0.5,
    }),
    highlight: await db.insertBookHighlight({
      ...scope, bookUri: mine.uri, spineIndex: 1, blockId: 'b1', startOffset: 0, endOffset: 4, text: '하늘', color: 'blue', note: 'sky',
    }),
    library: await db.insertBookBookmark({ ...scope, bookUri: library.uri, spineIndex: 1 }),
  };
});
afterEach(() => jest.restoreAllMocks());

it('moves everything to the right books, whose file comes later', async () => {
  const before = await marksAt(mine.uri);
  expect(await sendBookMarks(contextOf([mine, library]))).toBe(4);
  await newDevice();
  await getBookMarks(contextOf([{ ...mine, uri: null, downloaded: false }]));
  expect((await marksAt(library.uri)).bookmarks.map(({ id }) => id)).toEqual([made.library.id]);
  expect((await marksAt(arrived)).notes).toEqual([]);

  await claimBookMarks(OWNER, 'c-a', arrived);
  expect(await marksAt(arrived)).toEqual(before);
});

it('files them at once when the book is here, and only once', async () => {
  await sendBookMarks(contextOf([mine]));
  await newDevice();
  const here = contextOf([{ ...mine, uri: arrived }]);
  await getBookMarks(here);
  await getBookMarks(here);
  expect((await marksAt(arrived)).bookmarks).toHaveLength(1);
});

it('files marks that came before the file, if it arrived without claiming them', async () => {
  await sendBookMarks(contextOf([mine]));
  await newDevice();
  await getBookMarks(contextOf([]));
  await getBookMarks(contextOf([{ ...mine, uri: arrived }]));
  expect((await marksAt(arrived)).notes).toHaveLength(1);
});

it('a later removal or edit on the old device arrives; what the new device did since stays', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'setTimeout'], now: Date.now() + 60000 });
  try {
    await sendBookMarks(contextOf([mine]));
    const first = account.marks;
    await db.deleteBookBookmark(made.bookmark.id, { ownerId: OWNER });
    await sendBookMarks(contextOf([mine]));
    const second = account.marks;

    await newDevice();
    const here = contextOf([{ ...mine, uri: arrived }]);
    account.marks = first;
    await getBookMarks(here);
    jest.setSystemTime(Date.now() + 60000);
    await db.updateBookHighlightNote(made.highlight.id, 'the sky', { ownerId: OWNER });
    account.marks = second;
    await getBookMarks(here);
    const now = await marksAt(arrived);
    expect(now.bookmarks).toEqual([]);
    expect(now.highlights[0].note).toBe('the sky');
  } finally {
    jest.useRealTimers();
  }
});

it('leaves marks of a book that is on no shelf, and says when there are none to move', async () => {
  expect(await hasBookMarks(contextOf([mine]))).toBe(true);
  expect(await hasBookMarks(contextOf([]))).toBe(false);
  expect(await sendBookMarks(contextOf([]))).toBe(0);
});

it('highlights follow a guest into their new account', async () => {
  await db.reassignSqliteUserData(OWNER, 'u2');
  expect(await db.getBookHighlights(mine.uri, { ...scope, ownerId: 'u2' })).toHaveLength(1);
});
