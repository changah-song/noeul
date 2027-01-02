import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Animated } from 'react-native';

// Home's top: the difficulty colour slider, the Article / Book / Classic
// switch, and the daily reads behind two of its three covers.

jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key) => key, language: 'en' }),
}));
const mockTick = jest.fn(() => Promise.resolve());
jest.mock('expo-haptics', () => ({ selectionAsync: () => mockTick() }));
jest.mock('@expo/vector-icons', () => ({ Feather: () => null }), { virtual: true });
jest.mock('../../services/Database', () => ({
  getReaderLevel: jest.fn(async () => null),
  viewData: jest.fn(async () => []),
}));
jest.mock('../../services/adaptedReadings', () => ({
  ADAPTED_LANGUAGES: ['zh', 'ko'],
  ADAPTED_MINUTES: 3,
  clearMakeError: jest.fn(),
  isMakingReading: jest.fn(() => false),
  lastMakeError: jest.fn(() => null),
  loadAdaptedState: jest.fn(),
  makeAdaptedReading: jest.fn(async () => ({ id: 'a1' })),
  nextEpisodeFor: jest.fn(() => 2),
  savePick: jest.fn(async () => {}),
  subscribeAdaptedReadings: jest.fn(() => () => {}),
  syncAdaptedStatus: jest.fn(async () => null),
  todaysReading: jest.fn(() => null),
}));

const readings = require('../../services/adaptedReadings');
const { createTheme } = require('../../theme/tokens');
const ColorSlider = require('../ui/ColorSlider').default;
const HeroSwitch = require('../Home/HeroSwitch').default;
const useDailyReads = require('../../hooks/useDailyReads').default;

const render = async (element) => {
  let tree;
  await act(async () => { tree = renderer.create(element); });
  return tree;
};

describe('ColorSlider', () => {
  // 220 wide: the 20-wide thumb has 200 to travel.
  const mount = async (onSlidingComplete) => {
    const tree = await render(
      <ColorSlider
        value={0.5}
        onSlidingComplete={onSlidingComplete}
        shades={['#00aa00', '#aa0000']}
        backdrop="#ffffff"
        edge="#000000"
        accessibilityLabel="Difficulty colors"
      />
    );
    const slider = () => tree.root.findAll((node) => node.props.accessibilityRole === 'adjustable')[0];
    await act(async () => slider().props.onLayout({ nativeEvent: { layout: { width: 220 } } }));
    return { tree, slider };
  };
  let time = 1;
  const touch = (from, to) => {
    time += 20;
    return {
      nativeEvent: { locationX: from, touches: [{}] },
      touchHistory: {
        numberActiveTouches: 1,
        indexOfSingleActiveTouch: 0,
        mostRecentTimeStamp: time,
        touchBank: [{
          touchActive: true,
          startPageX: from, startPageY: 0, startTimeStamp: 1,
          previousPageX: from, previousPageY: 0, previousTimeStamp: time - 20,
          currentPageX: to, currentPageY: 0, currentTimeStamp: time,
        }],
      },
    };
  };
  const drag = async (slider, from, to) => {
    await act(async () => slider().props.onResponderGrant(touch(from, from)));
    await act(async () => slider().props.onResponderMove(touch(from, to)));
    await act(async () => slider().props.onResponderRelease(touch(from, to)));
  };

  test('picked up off-centre, it moves by the drag and lands on a step', async () => {
    const done = jest.fn();
    const { slider } = await mount(done);
    await drag(slider, 125, 166);
    expect(done).toHaveBeenCalledWith(0.7);
    expect(mockTick).toHaveBeenCalled();
  });

  test('a touch elsewhere on the bar brings the thumb there, and it stops at the ends', async () => {
    const done = jest.fn();
    const { slider } = await mount(done);
    await drag(slider, 9, 9);
    expect(done).toHaveBeenLastCalledWith(0);
    await drag(slider, 209, 900);
    expect(done).toHaveBeenLastCalledWith(1);
  });

  test('a screen reader steps it', async () => {
    const done = jest.fn();
    const { slider } = await mount(done);
    slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
    expect(done).toHaveBeenCalledWith(0.55);
  });
});

test('HeroSwitch marks the cover in front and goes to the one tapped', async () => {
  const onPick = jest.fn();
  const tree = await render(
    <HeroSwitch
      options={[{ id: 'article', label: 'Article', waiting: true }, { id: 'book', label: 'Book' }, { id: 'classic', label: 'Classic' }]}
      activeId="book"
      scrollX={new Animated.Value(200)}
      snapInterval={200}
      onPick={onPick}
    />
  );
  const part = (id) => tree.root.findAll((node) => node.props.testID === `hero-${id}` && node.props.onPress)[0];
  expect(part('book').props.accessibilityState.selected).toBe(true);
  expect(part('classic').props.accessibilityState.selected).toBe(false);
  const dot = (id) => tree.root.findAll((node) => node.props.testID === `waiting-${id}`).length > 0;
  expect([dot('article'), dot('book'), dot('classic')]).toEqual([true, false, false]);
  part('classic').props.onPress();
  expect(onPick).toHaveBeenCalledWith(2);
});

describe('isReadDone', () => {
  const { isReadDone } = require('../Home/heroSlots');
  const done = (kind, reads, finished = []) => isReadDone({
    kind, reads, isReadingFinished: (uri) => finished.includes(uri),
  });
  const written = { reading: { uri: 'adapted:1' } };
  const unwritten = { reading: null };
  const book = { id: 'xiyouji' };

  test('once the read is finished, not before', () => {
    expect(done('article', { article: unwritten })).toBe(false);
    expect(done('article', { article: written })).toBe(false);
    expect(done('article', { article: written }, ['adapted:1'])).toBe(true);
    expect(done('classic', { classic: written, selectedBook: book }, ['adapted:1'])).toBe(true);
  });

  test('a classic read to its last episode, but never the own book', () => {
    expect(done('classic', { classic: unwritten, selectedBook: book, allRead: true })).toBe(true);
    expect(done('classic', { classic: unwritten, selectedBook: book })).toBe(false);
    expect(done('classic', { classic: unwritten })).toBe(false);
    expect(done('book', { article: unwritten })).toBe(false);
    expect(done('article', null)).toBe(false);
  });
});

test('isReadWaiting: a read that can be had today and is not finished, picked or not', () => {
  const { isReadWaiting } = require('../Home/heroSlots');
  const waiting = (kind, reads, finished = false) => isReadWaiting({ kind, reads, isReadingFinished: () => finished });
  const reads = { access: 'on', article: { reading: null }, classic: { reading: { uri: 'adapted:1' } }, selectedBook: { id: 'xiyouji' } };
  expect(waiting('article', reads)).toBe(true);
  expect(waiting('article', { ...reads, access: 'signIn' })).toBe(true);
  expect(waiting('article', { ...reads, access: 'off' })).toBe(false);
  expect(waiting('classic', reads)).toBe(true);
  expect(waiting('classic', reads, true)).toBe(false);
  expect(waiting('classic', { ...reads, classic: null })).toBe(false);
  expect(waiting('book', reads)).toBe(false);
  expect(waiting('article', null)).toBe(false);
});

describe('heroSlots', () => {
  const heroSlots = require('../Home/heroSlots').default;
  const own = { id: 'own' };
  const slots = (ownBook) => heroSlots({ ownBook, readCover: (kind) => `read ${kind}` }).map(({ kind, book }) => [kind, book]);

  test('a book is only ever the reader\'s own, in the middle', () => {
    expect(slots(own)).toEqual([['article', 'read article'], ['book', own], ['classic', 'read classic']]);
    expect(slots(null)).toEqual([['article', 'read article'], ['classic', 'read classic']]);
  });
});

test('every theme has the colours of what floats', () => {
  ['light', 'sepia', 'dark'].forEach((mode) => {
    const { colors } = createTheme(mode);
    ['floating', 'floatingPanel', 'floatingActive']
      .forEach((name) => expect(colors[name]).toMatch(/^#[0-9a-f]{6}$/));
  });
});

describe('useDailyReads', () => {
  const XIYOUJI = { id: 'xiyouji', title: '西游记', language: 'zh', episodes: 12, local_title: 'Journey to the West' };
  const SANGUO = { id: 'sanguo', title: '三国演义', language: 'zh', episodes: 9, local_title: 'Three Kingdoms' };
  const on = {
    lastStatus: { enabled: true, classics: [XIYOUJI, SANGUO] },
    readings: [], progress: {}, classicId: null, topicPick: null,
  };
  const today = new Date().toISOString().slice(0, 10);
  let reads;
  const Probe = (props) => { reads = useDailyReads(props); return null; };
  const scope = { ownerId: 'o', profileId: 'p', language: 'zh' };
  const has = (made) => readings.todaysReading.mockImplementation((_state, kind) => made[kind] ?? null);
  beforeEach(() => has({}));

  test('without the server\'s word a reader can pick, not make', async () => {
    readings.loadAdaptedState.mockResolvedValue({ ...on, lastStatus: null });
    await render(<Probe {...scope} />);
    expect(reads.access).toBeNull();
    expect(reads.classics.map((book) => book.id)).toEqual(['xiyouji', 'sanguo']);
    await act(async () => { await reads.pickBook('sanguo'); });
    expect(reads.classic).toMatchObject({ picked: true, canMake: false, canSwitch: true });

    readings.makeAdaptedReading.mockClear();
    await render(<Probe {...scope} ownerId="guest" />);
    expect(reads.access).toBe('signIn');
    await act(async () => { await reads.pickCategory('food'); });
    await act(async () => { await reads.article.make(); });
    expect(readings.makeAdaptedReading).not.toHaveBeenCalled();

    readings.loadAdaptedState.mockResolvedValue({ ...on, lastStatus: { enabled: false } });
    await render(<Probe {...scope} />);
    expect(reads.access).toBe('off');
  });

  test('is not there for other languages', async () => {
    readings.loadAdaptedState.mockResolvedValue(on);
    await render(<Probe {...scope} language="en" />);
    expect(reads).toBeNull();
  });

  test('nothing is picked for the reader, and each read is three minutes', async () => {
    readings.loadAdaptedState.mockResolvedValue(on);
    await render(<Probe {...scope} />);
    expect([reads.article.picked, reads.article.canMake, reads.classic.picked, reads.classic.canMake]).toEqual([false, false, false, false]);

    await act(async () => { await reads.pickTopic('  绿  茶 '); });
    expect(readings.savePick).toHaveBeenLastCalledWith(scope, { topicPick: { day: today, category: null, topic: '绿 茶' } });
    await act(async () => { await reads.article.make(); });
    expect(readings.makeAdaptedReading).toHaveBeenLastCalledWith(
      scope, 'article', expect.objectContaining({ topic: '绿 茶', minutes: 3 })
    );
    await act(async () => { await reads.pickBook('sanguo'); });
    expect(readings.savePick).toHaveBeenLastCalledWith(scope, { classicId: 'sanguo' });
    await act(async () => { await reads.classic.make(); });
    expect(readings.makeAdaptedReading).toHaveBeenLastCalledWith(
      scope, 'classic', expect.objectContaining({ bookId: 'sanguo', episode: 2, minutes: 3 })
    );
  });

  test('a category gives the day\'s topic, and yesterday\'s is not kept', async () => {
    readings.loadAdaptedState.mockResolvedValue({ ...on, topicPick: { day: '2020-01-01', category: 'food', topic: '茶' } });
    await render(<Probe {...scope} />);
    expect(reads.topicPick).toBeNull();
    await act(async () => { await reads.pickCategory('food'); });
    const first = reads.topicPick.topic;
    await act(async () => { await reads.pickCategory('history'); });
    expect(reads.topicPick.topic).not.toBe(first);
    await act(async () => { await reads.pickCategory('food'); });
    expect(reads.topicPick).toEqual({ day: today, category: 'food', topic: first });
  });

  test('once today\'s is made, another can take its place once', async () => {
    has({ classic: { bookId: 'xiyouji' }, article: { topic: '茶' } });
    readings.loadAdaptedState.mockResolvedValue({ ...on, classicId: 'xiyouji' });
    await render(<Probe {...scope} />);
    expect(reads.classic).toMatchObject({ reading: { bookId: 'xiyouji' }, canSwitch: true, usesChange: true });
    expect(reads.article).toMatchObject({ reading: { topic: '茶' }, picked: true, canSwitch: true });
    await act(async () => { await reads.pickBook('sanguo'); });
    // The other one's cover waits to be made; the first is still there to go back to.
    expect(reads.classic).toMatchObject({ reading: null, canMake: true, canSwitch: true });
    await act(async () => { await reads.pickBook('xiyouji'); });
    expect(reads.classic.reading).toEqual({ bookId: 'xiyouji' });

    has({ classic: { bookId: 'sanguo', changed: true }, article: { topic: '茶', changed: true } });
    await act(async () => { await reads.pickBook('sanguo'); });
    expect([reads.classic.canSwitch, reads.article.canSwitch]).toEqual([false, false]);
  });

  const korean = { ...on, lastStatus: { enabled: true, classics: [] } };
  const koScope = { ...scope, language: 'ko' };

  test('Korean has articles and no retold classic, written for the level as a number', async () => {
    readings.loadAdaptedState.mockResolvedValue(korean);
    require('../../services/Database').getReaderLevel.mockResolvedValueOnce({ theta: -0.3, hasRow: true });
    await render(<Probe {...koScope} />);
    expect(reads.selectedBook).toBeNull();
    expect(reads.classic).toBeNull();
    await act(async () => { await reads.pickTopic('김치'); });
    await act(async () => { await reads.article.make(); });
    const [, kind, sent] = readings.makeAdaptedReading.mock.lastCall;
    expect(kind).toBe('article');
    expect(sent).toMatchObject({ language: 'ko', topic: '김치', level: -0.3, levelLabel: '' });
    expect(sent.knownWords).toBeGreaterThan(300);
  });

  test('a topic picked in one language does not follow into the next', async () => {
    readings.loadAdaptedState.mockResolvedValue(on);
    const tree = await render(<Probe {...scope} />);
    await act(async () => { await reads.pickTopic('茶'); });
    readings.loadAdaptedState.mockResolvedValue(korean);
    await act(async () => { tree.update(<Probe {...koScope} />); });
    expect(reads.topicPick).toBeNull();
    expect(reads.language).toBe('ko');
  });

  describe('the chooser', () => {
    const DailyReadChooser = require('../Home/DailyReadChooser').default;
    const { TextInput } = require('react-native');
    const button = (tree, id) => tree.root.findAll((node) => node.props.testID === id && node.props.onPress)[0];
    const fake = (used = false) => ({
      classics: [XIYOUJI, SANGUO], classic: { usesChange: used }, article: { usesChange: used },
      pickBook: jest.fn(), pickCategory: jest.fn(), pickTopic: jest.fn(),
    });

    test('a classic by its cover', async () => {
      const picks = fake();
      const onPicked = jest.fn();
      const tree = await render(<DailyReadChooser kind="classic" reads={picks} width={400} onPicked={onPicked} />);
      expect(JSON.stringify(tree.toJSON())).toContain('Three Kingdoms');
      button(tree, 'pick-sanguo').props.onPress();
      expect(picks.pickBook).toHaveBeenCalledWith('sanguo');
      expect(onPicked).toHaveBeenCalled();
    });

    test('a category or a topic of their own, and no list of topics', async () => {
      const picks = fake(true);
      const tree = await render(<DailyReadChooser kind="article" reads={picks} width={400} onPicked={() => {}} onCancel={() => {}} />);
      const text = JSON.stringify(tree.toJSON());
      expect(text).toContain('home.dailyReads.switchOnce');
      expect(text).not.toMatch(/[\u4e00-\u9fff]/);
      button(tree, 'pick-food').props.onPress();
      expect(picks.pickCategory).toHaveBeenCalledWith('food');
      await act(async () => tree.root.findByType(TextInput).props.onSubmitEditing());
      expect(picks.pickTopic).not.toHaveBeenCalled();
      await act(async () => tree.root.findByType(TextInput).props.onChangeText('茶'));
      await act(async () => button(tree, 'pick-typed').props.onPress());
      expect(picks.pickTopic).toHaveBeenCalledWith('茶');
    });
  });
});
