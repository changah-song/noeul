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
