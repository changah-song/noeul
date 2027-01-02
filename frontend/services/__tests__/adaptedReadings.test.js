/**
 * Daily adapted readings on the device: kept as files the reader opens from
 * the URI, the classic's next episode, and the shelf leaving them out.
 */
const mockFiles = new Map();
jest.mock('expo-asset', () => ({ Asset: { fromModule: jest.fn() } }));
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  getInfoAsync: jest.fn(async () => ({ exists: true })),
  makeDirectoryAsync: jest.fn(async () => {}),
  writeAsStringAsync: jest.fn(async (path, text) => { mockFiles.set(path, text); }),
  readAsStringAsync: jest.fn(async (path) => {
    if (!mockFiles.has(path)) throw new Error(`no file ${path}`);
    return mockFiles.get(path);
  }),
  deleteAsync: jest.fn(async (path) => { mockFiles.delete(path); }),
  downloadAsync: jest.fn(async (url, path) => { mockFiles.set(path, url); return { status: 200 }; }),
}));
jest.mock('../../assets/data/public-domain/catalog', () => ({ PUBLIC_DOMAIN_TEXTS: [] }));
jest.mock('../bookCloudSync', () => ({ isCloudBookUser: () => true }));
jest.mock('../localOwnerCoordinator', () => ({ isCurrentSyncGeneration: () => true }));
jest.mock('../api/adaptedReading', () => ({
  fetchAdaptedStatus: jest.fn(),
  generateClassicEpisode: jest.fn(),
  generateAdaptedArticle: jest.fn(),
}));

const AsyncStorage = require('@react-native-async-storage/async-storage');
const api = require('../api/adaptedReading');
const store = require('../adaptedReadings');

const SCOPE = { ownerId: 'u1', profileId: 'zh_default', language: 'zh' };

const classic = (overrides = {}) => ({
  id: 'classic-2026-12-15-abc',
  kind: 'classic',
  language: 'zh',
  day: '2026-12-15',
  title: '美猴王出世',
  heading: '西游记 · 1',
  text: '石头裂开了。\n一只石猴跳了出来。',
  minutes: 3,
  new_words: ['石猴'],
  returning_used: [],
  book_id: 'xiyouji',
  episode: 1,
  source: { name: 'Wikisource', title: '西游记 第1回', author: '吴承恩', license: 'Public domain' },
  ...overrides,
});

beforeEach(async () => {
  mockFiles.clear();
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

it('keeps a reading and opens it in the reader with its source line', async () => {
  const meta = await store.saveAdaptedReading(SCOPE, classic());
  expect(meta.uri).toBe('adapted:classic-2026-12-15-abc');
  expect(store.isAdaptedReadingUri(meta.uri)).toBe(true);

  const pkg = await store.readAdaptedTextPackage(meta.uri);
  const paragraphs = pkg.loadedChapterBlocks.filter((block) => block.tag === 'p').map((block) => block.text);
  // One paragraph per line of the model's text, then the attribution.
  expect(paragraphs).toEqual(['石头裂开了。', '一只石猴跳了出来。', '改编自吴承恩《西游记 第1回》（公有领域）。']);
  expect(pkg.bookManifest.format).toBe('txt');
  expect(pkg.bookManifest.sourceUri).toBe(meta.uri);
});

it('moves the classic on to the next episode, once', async () => {
  await store.saveAdaptedReading(SCOPE, classic());
  await store.saveAdaptedReading(SCOPE, classic());
  const state = await store.loadAdaptedState(SCOPE);
  expect(store.nextEpisodeFor(state, 'xiyouji')).toBe(2);
  expect(store.nextEpisodeFor(state, 'sanguo')).toBe(1);
  expect(state.readings).toHaveLength(1);
  expect(store.todaysReading(state, 'classic', '2026-12-15')?.title).toBe('美猴王出世');
  expect(store.todaysReading(state, 'classic', '2026-12-16')).toBeNull();
});

it('leaves a classic at the same episode when another took its place unread', async () => {
  await store.saveAdaptedReading(SCOPE, classic());
  const other = { book_id: 'sanguo', changed: true };
  await store.saveAdaptedReading(SCOPE, classic({ ...other, id: 'classic-b' }));
  let state = await store.loadAdaptedState(SCOPE);
  expect([store.nextEpisodeFor(state, 'xiyouji'), store.nextEpisodeFor(state, 'sanguo')]).toEqual([1, 2]);
  // Read to the end before the change: it goes on to the next.
  const read = await store.saveAdaptedReading(SCOPE, classic({ id: 'classic-c', day: '2026-12-16' }));
  await store.keepFinishedReading(read.uri);
  await store.saveAdaptedReading(SCOPE, classic({ ...other, id: 'classic-d', day: '2026-12-16', episode: 2 }));
  state = await store.loadAdaptedState(SCOPE);
  expect(store.nextEpisodeFor(state, 'xiyouji')).toBe(2);
});

it('remembers the classic and the topic picked, beside the readings', async () => {
  await store.saveAdaptedReading(SCOPE, classic());
  await store.savePick(SCOPE, { classicId: 'sanguo' });
  await store.savePick(SCOPE, { topicPick: { day: '2026-12-15', category: 'food', topic: '茶' } });
  const state = await store.loadAdaptedState(SCOPE);
  expect(state).toMatchObject({ classicId: 'sanguo', topicPick: { topic: '茶' } });
  expect(state.readings).toHaveLength(1);
});

it('credits Wikipedia under its licence', () => {
  const line = store.attributionFor({ kind: 'article', source: { title: '大熊猫', license: 'CC BY-SA 4.0' } });
  expect(line).toBe('改编自维基百科条目《大熊猫》，依 CC BY-SA 4.0 授权。');
});

it('credits a Korean article in Korean', async () => {
  const article = {
    id: 'article-2027-01-02-abc', kind: 'article', language: 'ko', day: '2027-01-02', title: '겨울에 담그는 김치',
    heading: '김치', text: '겨울이 오면 김치를 담가요.', minutes: 3, topic: '김치',
    source: { name: 'Wikipedia', title: '김치', license: 'CC BY-SA 4.0' },
  };
  const meta = await store.saveAdaptedReading({ ...SCOPE, language: 'ko' }, article);
  expect(meta.attribution).toBe('위키백과의 ‘김치’ 문서를 바탕으로 새로 쓴 글입니다. CC BY-SA 4.0 라이선스를 따릅니다.');
  const pkg = await store.readAdaptedTextPackage(meta.uri);
  expect(pkg.bookManifest.language).toBe('ko');
  expect(store.adaptedBookEntry(meta).language).toBe('ko');
  // Kept with the Korean readings, not the Chinese ones.
  expect((await store.loadAdaptedState(SCOPE)).readings).toEqual([]);
});

it('keeps the readings of each profile apart', async () => {
  await store.saveAdaptedReading(SCOPE, classic());
  const other = await store.loadAdaptedState({ ...SCOPE, ownerId: 'u2' });
  expect(other.readings).toEqual([]);
  expect(store.nextEpisodeFor(other, 'xiyouji')).toBe(1);
});

it('makes one reading of a kind at a time and remembers a failure', async () => {
  let resolve;
  api.generateClassicEpisode.mockReturnValue(new Promise((done) => { resolve = done; }));
  const first = store.makeAdaptedReading(SCOPE, 'classic', { bookId: 'xiyouji', episode: 1 });
  const second = store.makeAdaptedReading(SCOPE, 'classic', { bookId: 'xiyouji', episode: 1 });
  expect(second).toBe(first);
  expect(store.isMakingReading('zh', 'classic')).toBe(true);
  resolve(classic());
  await first;
  expect(store.isMakingReading('zh', 'classic')).toBe(false);
  expect(api.generateClassicEpisode).toHaveBeenCalledTimes(1);

  api.generateAdaptedArticle.mockRejectedValue(Object.assign(new Error('limit'), { response: { status: 429 } }));
  await expect(store.makeAdaptedReading(SCOPE, 'article', { topic: '茶' })).rejects.toThrow('limit');
  expect(store.lastMakeError('zh', 'article')?.message).toBe('limit');
  // Another language has its own reading, and its own failures.
  expect(store.lastMakeError('ko', 'article')).toBeNull();
});

it('picks up a reading made while the app was closed, and remembers the feature is on', async () => {
  api.fetchAdaptedStatus.mockResolvedValue({
    enabled: true,
    classics: [{ id: 'xiyouji', title: '西游记', episodes: 51 }],
    today: { classic: classic(), article: null },
  });
  const status = await store.syncAdaptedStatus(SCOPE);
  expect(status.saved.map((item) => item.id)).toEqual(['classic-2026-12-15-abc']);
  const state = await store.loadAdaptedState(SCOPE);
  expect(state.lastStatus.enabled).toBe(true);
  expect(state.readings).toHaveLength(1);

  api.fetchAdaptedStatus.mockResolvedValue({ enabled: false });
  expect(await store.syncAdaptedStatus(SCOPE)).toEqual({ enabled: false });
  expect((await store.loadAdaptedState(SCOPE)).lastStatus).toEqual({ enabled: false });
});

it('gives the reader a book entry kept off the shelf and out of cloud files', () => {
  const { isLibraryBook } = require('../shelfSections');
  const { isOwnLocalBook } = require('../cloudBookFiles');
  const entry = store.adaptedBookEntry({ id: 'x', uri: 'adapted:x', title: 'T', heading: 'H', language: 'zh', kind: 'article' });
  expect(entry).toMatchObject({ uri: 'adapted:x', format: 'txt', adaptedReading: true, publicDomain: true });
  expect(isOwnLocalBook(entry)).toBe(false);
  expect(isLibraryBook(entry)).toBe(true);
});

describe('covers', () => {
  const picture = {
    url: 'https://upload.wikimedia.org/a/960px-Panda.JPG', width: 960, height: 640, artist: 'J. Fischer', license: 'CC BY-SA 3.0',
  };
  const article = (overrides = {}) => ({
    ...classic(),
    id: 'article-2027-01-02-abc',
    kind: 'article',
    day: '2027-01-02',
    title: '竹子的一天',
    heading: '大熊猫',
    book_id: null,
    episode: null,
    source: { name: 'Wikipedia', title: '大熊猫', license: 'CC BY-SA 4.0' },
    cover: { local_title: '대나무의 하루', subtitle: '하루의 절반을 먹는 곰.', picture },
    ...overrides,
  });

  it('keeps an article\'s picture on the device and credits it after the text', async () => {
    const meta = await store.saveAdaptedReading(SCOPE, article());
    const cover = store.readCoverOf(meta);
    expect(cover).toMatchObject({ kind: 'article', title: '竹子的一天', localTitle: '대나무의 하루', day: new Date().toLocaleDateString('en-CA') });
    // Wikimedia answers 403 without one.
    expect(require('expo-file-system/legacy').downloadAsync.mock.calls[0][2].headers['User-Agent']).toContain('Noeul');
    expect(store.pictureUrisOf(cover)).toEqual([
      'file:///docs/adapted-readings/article-2027-01-02-abc.jpg', picture.url,
    ]);
    expect(meta.attribution).toBe('改编自维基百科条目《大熊猫》，依 CC BY-SA 4.0 授权。图片：J. Fischer，CC BY-SA 3.0，维基共享资源。');
  });

  it('asks Wikimedia for the picture when it could not be kept', async () => {
    require('expo-file-system/legacy').downloadAsync.mockResolvedValueOnce({ status: 429 });
    const meta = await store.saveAdaptedReading(SCOPE, article());
    expect(store.pictureUrisOf(store.readCoverOf(meta))).toEqual([picture.url]);
  });

  it('opens a reading made before covers, and an episode not written yet', async () => {
    const meta = await store.saveAdaptedReading(SCOPE, classic());
    expect(store.adaptedBookEntry(meta).dailyRead).toMatchObject({ kind: 'classic', bookTitle: '西游记', episode: 1, localTitle: '' });
    const book = { title: '西游记', local_title: '서유기', covers: [{}, { title: '龙宫借宝', local_title: '용궁', subtitle: '바다로.', art: 'sea' }] };
    expect(store.episodeCoverOf(book, 2, 'zh')).toMatchObject({ title: '龙宫借宝', localTitle: '용궁', bookLocalTitle: '서유기', art: 'sea' });
    expect(store.episodeCoverOf(book, 9, 'zh').title).toBe('西游记');
    // Past the prepared covers, the prints begin again.
    expect(store.episodeArtOf({ covers: [], art: ['sea', 'cave'] }, 4)).toBe('cave');
    expect(store.episodeArtOf({ covers: [] }, 4)).toBeNull();
  });

  it('clears old readings away but never a finished one', async () => {
    const first = await store.saveAdaptedReading(SCOPE, article({ id: 'article-a' }));
    await store.saveAdaptedReading(SCOPE, article({ id: 'article-b' }));
    await store.keepFinishedReading(first.uri);
    await store.keepFinishedReading('file:///a-book.epub');
    for (let index = 0; index < 30; index += 1) {
      // eslint-disable-next-line no-await-in-loop
      await store.saveAdaptedReading(SCOPE, article({ id: `article-n${index}` }));
    }
    const kept = [...mockFiles.keys()].filter((path) => /article-(a|b)\./.test(path)).map((path) => path.split('/').pop());
    expect(kept.sort()).toEqual(['article-a.jpg', 'article-a.json', 'article-a.txt']);
  });
});

it('opens the next episode only after this one is read, and on a later day', () => {
  const reading = { kind: 'classic', bookId: 'xiyouji', episode: 2, day: '2026-12-15', uri: 'adapted:2' };
  const state = { progress: { xiyouji: 3 }, readings: [reading, { ...reading, episode: 1, uri: 'adapted:1' }] };
  const at = (day, read, bookId = 'xiyouji') => store.standingIn(state, bookId, { day, isFinished: () => read });
  // Left unread, it stays the one to read, whatever the day.
  expect(at('2026-12-20', false)).toEqual({ episode: 2, reading, finished: false });
  expect(at('2026-12-15', true)).toEqual({ episode: 2, reading, finished: true });
  expect(at('2026-12-16', true)).toEqual({ episode: 3, reading: null, finished: false });
  expect(at('2026-12-16', true, 'sanguo')).toEqual({ episode: 1, reading: null, finished: false });
});

it('remembers the day the classic was changed', async () => {
  await store.savePick(SCOPE, { classicId: 'sanguo', classicChangedOn: '2026-12-15' });
  expect(await store.loadAdaptedState(SCOPE)).toMatchObject({ classicId: 'sanguo', classicChangedOn: '2026-12-15' });
});
