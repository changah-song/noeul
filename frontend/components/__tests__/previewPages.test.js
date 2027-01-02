import renderer, { act } from 'react-test-renderer';

// A book's page on Home, and the classics' list and pages.

jest.mock('@expo/vector-icons', () => ({ Feather: () => null, MaterialIcons: () => null }), { virtual: true });
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../hooks/useTranslation', () => {
  const t = (key, params) => (params ? `${key} ${Object.values(params).join('/')}` : key);
  return { useTranslation: () => ({ t, language: 'en' }) };
});
jest.mock('../../hooks/useBookIntro', () => jest.fn(() => ({ text: '', unknown: false, asking: false })));
jest.mock('../Home/BookCover', () => ({
  __esModule: true, default: () => null, getBookTitle: (book) => book.title, getBookAuthor: (book) => book.author,
}));
jest.mock('../../services/adaptedReadings', () => ({ ADAPTED_MINUTES: 3, episodeArtOf: () => 'monkey-king' }));
jest.mock('../../hooks/useDailyReads', () => ({ TOPIC_MAX_LENGTH: 40 }));
jest.mock('../../services/readingGoal', () => ({ DEFAULT_GOAL_MINUTES: 15, getGoalMinutes: async () => 15 }));
jest.mock('../ui/PageStack', () => ({ children, page }) => page || children);

const useBookIntro = require('../../hooks/useBookIntro');
const { default: BookPage, daysToRead } = require('../Home/BookPage');
const ArticlesPage = require('../Home/ArticlesPage').default;
const ClassicsPages = require('../Home/ClassicsPages').default;
const createBox = require('../Home/box').default;
const CATALOG = require('../../assets/data/classic-books/catalog.json');

let trees = [];
const render = async (element) => {
  let tree;
  await act(async () => { tree = renderer.create(element); });
  trees.push(tree);
  return tree;
};
afterEach(() => { act(() => trees.forEach((tree) => tree.unmount())); trees = []; });
const text = (tree) => JSON.stringify(tree.toJSON());
const at = (tree, id) => tree.root.findAll((node) => node.props.testID === id && (node.props.onPress || node.props.accessibilityState))[0];
const shows = (tree, id) => tree.root.findAllByProps({ testID: id }).length > 0;

describe('a book\'s page', () => {
  const book = { uri: 'b', title: '活着', author: '余华', language: 'zh' };
  const facts = { words: 33000, progress: 0, onDevice: true };
  const page = (props) => render(
    <BookPage book={book} facts={facts} readingEase={null} onBack={() => {}} onRead={() => {}} onToggleFavorite={() => {}} {...props} />
  );

  it('says how many days it takes, and how many are left', async () => {
    expect(daysToRead({ words: 33000, language: 'zh', minutes: 15 })).toBe(20);
    expect(daysToRead({ words: 33000, language: 'zh', minutes: 15, progress: 0.5 })).toBe(10);
    expect(daysToRead({ words: 0, language: 'zh', minutes: 15 })).toBeNull();
    expect(text(await page())).toMatch(/home\.daysToReadOther \d+/);
    expect(text(await page({ facts: { ...facts, progress: 0.5 } }))).toMatch(/home\.daysLeftOther \d+/);
  });

  it('asks for an introduction only where the book has none of its own', async () => {
    useBookIntro.mockReturnValueOnce({ text: 'A life.', unknown: false, asking: false });
    const tree = await page();
    expect(useBookIntro).toHaveBeenLastCalledWith({ title: '活着', author: '余华', language: 'zh' }, 'en');
    expect(text(tree)).toContain('home.introByAi');
    await page({ facts: { ...facts, description: 'From the publisher.' } });
    expect(useBookIntro).toHaveBeenLastCalledWith(null, 'en');
    await page({ book: { ...book, publicDomain: true } });
    expect(useBookIntro).toHaveBeenLastCalledWith(null, 'en');
  });
});

describe('the classics', () => {
  const classics = CATALOG.zh.en;
  const [first, second] = classics;
  const reads = (classic = {}, rest = {}) => ({
    access: 'on', classics, selectedBook: null, startBook: jest.fn(), allRead: false, episodeOf: () => 1,
    classic: { reading: null, making: false, picked: false, canSwitch: false, changedToday: false, ...classic },
    ...rest,
  });
  const pages = async (now, props) => {
    const box = createBox();
    box.set(now);
    const calls = { onMove: jest.fn(), onStarted: jest.fn(), onOpenReading: jest.fn() };
    const tree = await render(<ClassicsPages at={{ bookId: first.id }} readsBox={box} isReadingFinished={() => false} {...calls} {...props} />);
    return { tree, ...calls };
  };
  const states = (tree) => [...new Set(tree.root
    .findAll((node) => /^episode-/.test(node.props.testID || '')).map((node) => node.props.testID))];

  it('lists each one, and the rule about changing', async () => {
    const { tree, onMove } = await pages(reads(), { at: { fromList: true } });
    classics.forEach((book) => expect(shows(tree, `classic-${book.id}`)).toBe(true));
    expect(text(tree)).toContain('home.dailyReads.changeOnce');
    at(tree, `classic-${second.id}`).props.onPress();
    expect(onMove).toHaveBeenCalledWith({ fromList: true, bookId: second.id });
  });

  it('shows what is ahead but opens only the episode the reader is on', async () => {
    const { tree } = await pages(reads({ picked: true }, { selectedBook: first, episodeOf: () => 3 }));
    expect(states(tree)).toEqual([3, 4, 5, 6, 7].map((number) => `episode-${number}-${number === 3 ? 'open' : 'locked'}`));
    await act(async () => at(tree, 'all-episodes').props.onPress());
    expect(states(tree)).toHaveLength(first.covers.length);
    expect(text(tree)).toContain('home.dailyReads.episodesAfter');
    expect(states(tree).slice(0, 3)).toEqual(['episode-1-done', 'episode-2-done', 'episode-3-open']);
    // None of them can be pressed.
    expect(tree.root.findAll((node) => /^episode-/.test(node.props.testID || '') && node.props.onPress)).toEqual([]);
  });

  it('goes on past the prepared covers, a long way into a novel', async () => {
    const { tree } = await pages(reads({ picked: true }, { selectedBook: first, episodeOf: () => 200 }));
    expect(states(tree).at(-1)).toBe('episode-200-open');
    await act(async () => at(tree, 'all-episodes').props.onPress());
    expect(states(tree)[0]).toBe('episode-151-done');
    expect(states(tree)).toHaveLength(50);
  });

  it('"Read" follows the classic and goes back to its cover', async () => {
    const now = reads();
    const { tree, onStarted } = await pages(now);
    at(tree, 'preview-read').props.onPress();
    expect(now.startBook).toHaveBeenCalledWith(first.id);
    expect(onStarted).toHaveBeenCalled();
  });

  it('a second change in a day has to wait', async () => {
    const { tree } = await pages(
      reads({ picked: true, changedToday: true }, { selectedBook: first }), { at: { bookId: second.id } }
    );
    expect(at(tree, 'preview-read').props.accessibilityState.disabled).toBe(true);
    expect(text(tree)).toContain('home.dailyReads.changedToday');
  });

  it('opens a written episode, and rests once it is read', async () => {
    const reading = { uri: 'adapted:1', episode: 1 };
    const now = reads({ picked: true, reading }, { selectedBook: first });
    const open = await pages(now);
    at(open.tree, 'preview-read').props.onPress();
    expect(open.onOpenReading).toHaveBeenCalledWith(reading);
    const read = await pages(now, { isReadingFinished: () => true });
    expect(at(read.tree, 'preview-read').props.accessibilityState.disabled).toBe(true);
    expect(states(read.tree)[0]).toBe('episode-1-done');
  });
});

describe('the articles', () => {
  const { TextInput } = require('react-native');
  const reads = (article = {}, rest = {}) => ({
    access: 'on', topicPick: null, topicOf: (category) => (category ? `${category}!` : null), startTopic: jest.fn(),
    article: { reading: null, making: false, picked: false, canSwitch: false, changedToday: false, ...article },
    ...rest,
  });
  const page = async (now, props) => {
    const box = createBox();
    box.set(now);
    const calls = { onStarted: jest.fn(), onOpenReading: jest.fn(), onBack: jest.fn() };
    const tree = await render(<ArticlesPage readsBox={box} isReadingFinished={() => false} {...calls} {...props} />);
    return { tree, ...calls };
  };
  const pick = { topicPick: { day: 'd', category: 'food', topic: 'food!' } };

  it('a category is chosen first, then read', async () => {
    const now = reads();
    const { tree, onStarted } = await page(now);
    expect(text(tree)).toContain('home.dailyReads.changeTopicOnce');
    expect(at(tree, 'preview-read').props.accessibilityState.disabled).toBe(true);
    await act(async () => at(tree, 'topic-history').props.onPress());
    expect(now.startTopic).not.toHaveBeenCalled();
    at(tree, 'preview-read').props.onPress();
    expect(now.startTopic).toHaveBeenCalledWith({ category: 'history' });
    expect(onStarted).toHaveBeenCalled();
  });

  it('or a topic of the reader\'s own', async () => {
    const now = reads();
    const { tree } = await page(now);
    await act(async () => tree.root.findByType(TextInput).props.onChangeText(' 茶 '));
    at(tree, 'preview-read').props.onPress();
    expect(now.startTopic).toHaveBeenCalledWith({ topic: '茶' });
  });

  it('a second change in a day has to wait', async () => {
    const { tree } = await page(reads({ picked: true, changedToday: true }, pick));
    expect(text(tree)).toContain('home.dailyReads.topicChangedToday');
    const state = (id) => tree.root
      .findAll((node) => node.props.testID === id && node.props.accessibilityState)[0].props.accessibilityState;
    expect(state('topic-food')).toEqual({ checked: true, disabled: false });
    expect(state('topic-history')).toEqual({ checked: false, disabled: true });
    expect(tree.root.findByType(TextInput).props.editable).toBe(false);
  });

  it('opens what is written, and rests once it is read', async () => {
    const reading = { uri: 'adapted:a' };
    const now = reads({ picked: true, reading }, pick);
    const open = await page(now);
    at(open.tree, 'preview-read').props.onPress();
    expect(open.onOpenReading).toHaveBeenCalledWith(reading);
    const read = await page(now, { isReadingFinished: () => true });
    expect(at(read.tree, 'preview-read').props.accessibilityState.disabled).toBe(true);
  });
});
