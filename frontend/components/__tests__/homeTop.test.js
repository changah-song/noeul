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
  savePick: jest.fn(async () => {}),
  standingIn: jest.fn(),
  subscribeAdaptedReadings: jest.fn(() => () => {}),
  syncAdaptedStatus: jest.fn(async () => null),
  todaysReading: jest.fn(() => null),
}));

const readings = require('../../services/adaptedReadings');
const { createTheme } = require('../../theme/tokens');
const ColorSlider = require('../ui/ColorSlider').default;
const { default: HeroDots, loopPosition, nearFront } = require('../Home/HeroDots');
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

test('HeroDots marks the cover in front and goes to the one tapped', async () => {
  const onPick = jest.fn();
  const tree = await render(
    <HeroDots
      options={[{ id: 'article', label: 'Article', waiting: true }, { id: 'book', label: 'Book' }, { id: 'classic', label: 'Classic' }]}
      activeId="book"
      position={loopPosition(new Animated.Value(200), 200, 3)}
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

test('in an endless carousel the first cover follows the last', () => {
  const scrollX = new Animated.Value(0);
  const position = loopPosition(scrollX, 200, 3);
  const shares = (place) => {
    scrollX.setValue(place * 200);
    return [0, 1, 2].map((index) => Number(nearFront(position, index, 3).__getValue().toFixed(2)));
  };
  expect(shares(3)).toEqual([1, 0, 0]);
  expect(shares(4)).toEqual([0, 1, 0]);
  expect(shares(5)).toEqual([0, 0, 1]);
  expect(shares(5.5)).toEqual([0.5, 0, 0.5]);
  expect(shares(6)).toEqual([1, 0, 0]);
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
  const NOT_WRITTEN = { episode: 2, reading: null, finished: false };
  const has = (made, standing = {}) => {
    readings.todaysReading.mockImplementation((_state, kind) => made[kind] ?? null);
    readings.standingIn.mockImplementation((_state, bookId) => standing[bookId] ?? NOT_WRITTEN);
  };
  beforeEach(() => has({}));

  test('without the server\'s word a reader can pick, not make', async () => {
    readings.loadAdaptedState.mockResolvedValue({ ...on, lastStatus: null });
    await render(<Probe {...scope} />);
    expect(reads.access).toBeNull();
    expect(reads.classics.map((book) => book.id)).toEqual(['xiyouji', 'sanguo', 'shuihu']);
    await act(async () => { await reads.startBook('sanguo'); });
    expect(reads.classic).toMatchObject({ picked: true, canMake: false, canSwitch: true });
    expect(readings.makeAdaptedReading).not.toHaveBeenCalled();

    readings.makeAdaptedReading.mockClear();
    await render(<Probe {...scope} ownerId="guest" />);
    expect(reads.access).toBe('signIn');
    await act(async () => { reads.startTopic({ category: 'food' }); });
    expect(reads.article.picked).toBe(true);
    expect(readings.makeAdaptedReading).not.toHaveBeenCalled();

    readings.loadAdaptedState.mockResolvedValue({ ...on, lastStatus: { enabled: false } });
    await render(<Probe {...scope} />);
    expect(reads.access).toBe('off');
  });

  test('is not there for other languages', async () => {
    readings.loadAdaptedState.mockResolvedValue(on);
    await render(<Probe {...scope} language="fr" />);
    expect(reads).toBeNull();
  });

  test('nothing is picked for the reader, and each read is three minutes', async () => {
    readings.loadAdaptedState.mockResolvedValue(on);
    await render(<Probe {...scope} />);
    expect([reads.article.picked, reads.article.canMake, reads.classic.picked, reads.classic.canMake]).toEqual([false, false, false, false]);

    await act(async () => { reads.startTopic({ topic: '  绿  茶 ' }); });
    expect(readings.savePick).toHaveBeenLastCalledWith(scope, { topicPick: { day: today, category: null, topic: '绿 茶' } });
    expect(readings.makeAdaptedReading).toHaveBeenLastCalledWith(
      scope, 'article', expect.objectContaining({ topic: '绿 茶', minutes: 3 })
    );
    await act(async () => { await reads.startBook('sanguo'); });
    expect(readings.savePick).toHaveBeenLastCalledWith(scope, { classicId: 'sanguo' });
    expect(readings.makeAdaptedReading).toHaveBeenLastCalledWith(
      scope, 'classic', expect.objectContaining({ bookId: 'sanguo', episode: 2, minutes: 3 })
    );
  });

  test('a category stays from day to day with a new topic, a typed topic does not', async () => {
    readings.loadAdaptedState.mockResolvedValue({ ...on, topicPick: { day: '2020-01-01', category: 'food', topic: '茶' } });
    await render(<Probe {...scope} />);
    expect(reads.topicPick).toEqual({ day: today, category: 'food', topic: reads.topicOf('food') });
    expect(reads.article).toMatchObject({ picked: true, canMake: true, canSwitch: true });
    readings.loadAdaptedState.mockResolvedValue({ ...on, topicPick: { day: '2020-01-01', category: null, topic: '茶' } });
    await render(<Probe {...scope} />);
    expect(reads.topicPick).toBeNull();
  });

  test('a topic can be changed once a day, made or not, until it is read', async () => {
    readings.loadAdaptedState.mockResolvedValue({ ...on, topicPick: { day: today, category: 'food', topic: '茶' } });
    await render(<Probe {...scope} />);
    await act(async () => { reads.startTopic({ category: 'history' }); });
    const topic = reads.topicOf('history');
    expect(readings.savePick).toHaveBeenLastCalledWith(
      scope, { topicPick: { day: today, category: 'history', topic }, topicChangedOn: today }
    );
    expect(reads.article).toMatchObject({ canSwitch: false, changedToday: true });
    readings.savePick.mockClear();
    readings.makeAdaptedReading.mockClear();
    await act(async () => { reads.startTopic({ category: 'nature' }); });
    expect(readings.savePick).not.toHaveBeenCalled();
    expect(readings.makeAdaptedReading).not.toHaveBeenCalled();

    readings.loadAdaptedState.mockResolvedValue(on);
    has({ article: { topic: '茶', uri: 'adapted:a' } });
    await render(<Probe {...scope} />);
    expect(reads.article).toMatchObject({ picked: true, canSwitch: true, changedToday: false });
    await render(<Probe {...scope} isReadingFinished={() => true} />);
    expect(reads.article.canSwitch).toBe(false);
    has({ article: { topic: '茶', changed: true } });
    await render(<Probe {...scope} />);
    expect(reads.article).toMatchObject({ canSwitch: false, changedToday: true });
  });

  test('a classic can be changed once a day', async () => {
    readings.loadAdaptedState.mockResolvedValue({ ...on, classicId: 'xiyouji' });
    await render(<Probe {...scope} />);
    expect(reads.classic).toMatchObject({ canSwitch: true, changedToday: false });
    await act(async () => { await reads.startBook('sanguo'); });
    expect(readings.savePick).toHaveBeenLastCalledWith(scope, { classicId: 'sanguo', classicChangedOn: today });
    expect(reads.selectedBook.id).toBe('sanguo');
    expect(reads.classic).toMatchObject({ canSwitch: false, changedToday: true });

    readings.savePick.mockClear();
    await act(async () => { await reads.startBook('xiyouji'); });
    expect(readings.savePick).not.toHaveBeenCalled();
    expect(reads.selectedBook.id).toBe('sanguo');

    readings.loadAdaptedState.mockResolvedValue({ ...on, classicId: 'sanguo', classicChangedOn: '2020-01-01' });
    await render(<Probe {...scope} />);
    expect(reads.classic.canSwitch).toBe(true);
  });

  test('the next episode waits until this one is read', async () => {
    const reading = { bookId: 'xiyouji', episode: 3, uri: 'adapted:3' };
    has({}, { xiyouji: { episode: 3, reading, finished: false } });
    readings.loadAdaptedState.mockResolvedValue({ ...on, classicId: 'xiyouji' });
    await render(<Probe {...scope} />);
    expect(reads.classic).toMatchObject({ reading, canMake: false });
    readings.makeAdaptedReading.mockClear();
    await act(async () => { await reads.startBook('xiyouji'); });
    expect(readings.makeAdaptedReading).not.toHaveBeenCalled();

    // The last one read: nothing more to write.
    has({}, { xiyouji: { episode: 13, reading: null, finished: false } });
    await render(<Probe {...scope} />);
    expect(reads.allRead).toBe(true);
    expect(reads.classic.canMake).toBe(false);
  });

  const korean = { ...on, lastStatus: { enabled: true, classics: [] } };
  const koScope = { ...scope, language: 'ko' };

  test('Korean has articles and no retold classic, written for the level as a number', async () => {
    readings.loadAdaptedState.mockResolvedValue(korean);
    require('../../services/Database').getReaderLevel.mockResolvedValueOnce({ theta: -0.3, hasRow: true });
    await render(<Probe {...koScope} />);
    expect(reads.selectedBook).toBeNull();
    expect(reads.classic).toBeNull();
    await act(async () => { reads.startTopic({ topic: '김치' }); });
    const [, kind, sent] = readings.makeAdaptedReading.mock.lastCall;
    expect(kind).toBe('article');
    expect(sent).toMatchObject({ language: 'ko', topic: '김치', level: -0.3, levelLabel: '' });
    expect(sent.knownWords).toBeGreaterThan(300);
  });

  test('a topic picked in one language does not follow into the next', async () => {
    readings.loadAdaptedState.mockResolvedValue(on);
    const tree = await render(<Probe {...scope} />);
    await act(async () => { reads.startTopic({ topic: '茶' }); });
    readings.loadAdaptedState.mockResolvedValue(korean);
    await act(async () => { tree.update(<Probe {...koScope} />); });
    expect(reads.topicPick).toBeNull();
    expect(reads.language).toBe('ko');
  });
});
