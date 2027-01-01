import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Animated } from 'react-native';

// The glass Home: the difficulty slider's glass circle, the Article / Book /
// Classic switch, and the daily reads behind two of its three covers.

jest.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key) => key, language: 'en' }),
}));
const mockTick = jest.fn(() => Promise.resolve());
jest.mock('expo-haptics', () => ({ selectionAsync: () => mockTick() }));
jest.mock('../../services/Database', () => ({
  getReaderLevel: jest.fn(async () => null),
  viewData: jest.fn(async () => []),
}));
jest.mock('../../services/adaptedReadings', () => ({
  ADAPTED_LANGUAGES: ['zh', 'ko'],
  ADAPTED_MINUTES: [3, 5, 10],
  clearMakeError: jest.fn(),
  isMakingReading: jest.fn(() => false),
  lastMakeError: jest.fn(() => null),
  loadAdaptedState: jest.fn(),
  makeAdaptedReading: jest.fn(async () => ({ id: 'a1' })),
  nextEpisodeFor: jest.fn(() => 2),
  setAdaptedMinutes: jest.fn(async () => {}),
  subscribeAdaptedReadings: jest.fn(() => () => {}),
  syncAdaptedStatus: jest.fn(async () => null),
  todaysReading: jest.fn(() => null),
}));

const readings = require('../../services/adaptedReadings');
const { createTheme } = require('../../theme/tokens');
const GlassSlider = require('../ui/GlassSlider').default;
const HeroSwitch = require('../Home/HeroSwitch').default;
const useDailyReads = require('../../hooks/useDailyReads').default;

const render = async (element) => {
  let tree;
  await act(async () => { tree = renderer.create(element); });
  return tree;
};

describe('GlassSlider', () => {
  // 238 wide: the 38-wide circle has 200 to travel.
  const mount = async (onSlidingComplete) => {
    const tree = await render(
      <GlassSlider
        value={0.5}
        onSlidingComplete={onSlidingComplete}
        shades={['#00aa00', '#aa0000']}
        backdrop="#ffffff"
        rim="#ffffff"
        edge="#000000"
        accessibilityLabel="Difficulty colors"
      />
    );
    const slider = () => tree.root.findAll((node) => node.props.accessibilityRole === 'adjustable')[0];
    await act(async () => slider().props.onLayout({ nativeEvent: { layout: { width: 238 } } }));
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

  test('a touch elsewhere on the bar brings the circle there, and it stops at the ends', async () => {
    const done = jest.fn();
    const { slider } = await mount(done);
    await drag(slider, 19, 19);
    expect(done).toHaveBeenLastCalledWith(0);
    await drag(slider, 219, 900);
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
      options={[{ id: 'article', label: 'Article' }, { id: 'book', label: 'Book' }, { id: 'classic', label: 'Classic' }]}
      activeId="book"
      scrollX={new Animated.Value(200)}
      snapInterval={200}
      onPick={onPick}
    />
  );
  const part = (id) => tree.root.findAll((node) => node.props.testID === `hero-${id}` && node.props.onPress)[0];
  expect(part('book').props.accessibilityState.selected).toBe(true);
  expect(part('classic').props.accessibilityState.selected).toBe(false);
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

  test('a classic read to its last episode, but never the own book or a free classic', () => {
    expect(done('classic', { classic: unwritten, selectedBook: book, allRead: true })).toBe(true);
    expect(done('classic', { classic: unwritten, selectedBook: book })).toBe(false);
    expect(done('classic', { classic: unwritten })).toBe(false);
    expect(done('book', { article: unwritten })).toBe(false);
    expect(done('article', null)).toBe(false);
  });
});

describe('heroSlots', () => {
  const heroSlots = require('../Home/heroSlots').default;
  const own = { id: 'own' };
  const free = { id: 'free' };
  const slots = (args) => heroSlots({ readCover: (kind) => `read ${kind}`, ...args }).map(({ kind, book }) => [kind, book]);

  test('Korean, with articles but no retold classics, keeps the free classic', () => {
    expect(slots({ reads: { classics: [], selectedBook: undefined }, ownBook: own, classicBook: free }))
      .toEqual([['article', 'read article'], ['book', own], ['classic', free]]);
  });

  test('Chinese shows its retold classic, and no daily reads shows the free one', () => {
    expect(slots({ reads: { selectedBook: { id: 'xiyouji' } }, ownBook: own, classicBook: free })[2])
      .toEqual(['classic', 'read classic']);
    expect(slots({ reads: null, ownBook: own, classicBook: free })[2]).toEqual(['classic', free]);
    expect(slots({ reads: null, ownBook: own, classicBook: null })).toHaveLength(2);
  });
});

test('every theme has the glass colours', () => {
  ['light', 'sepia', 'dark'].forEach((mode) => {
    const { colors } = createTheme(mode);
    ['glassButton', 'glassPill', 'glassPanel', 'glassTrack', 'glassThumb', 'glassRim', 'glassEdge']
      .forEach((name) => expect(colors[name]).toMatch(/^rgba\(/));
    ['glassButtonSolid', 'glassPillSolid', 'glassPanelSolid']
      .forEach((name) => expect(colors[name]).toMatch(/^#[0-9a-f]{6}$/));
  });
});

describe('useDailyReads', () => {
  const on = {
    lastStatus: { enabled: true, classics: [{ id: 'zh-xiyouji', title: '西游记', episodes: 12 }] },
    readings: [], progress: {}, minutes: 3,
  };
  let reads;
  const Probe = (props) => { reads = useDailyReads(props); return null; };
  const scope = { ownerId: 'o', profileId: 'p', language: 'zh' };

  test('is off until the server has it on, and for other languages', async () => {
    readings.loadAdaptedState.mockResolvedValue({ ...on, lastStatus: null });
    await render(<Probe {...scope} />);
    expect(reads).toBeNull();
    readings.loadAdaptedState.mockResolvedValue(on);
    await render(<Probe {...scope} language="en" />);
    expect(reads).toBeNull();
  });

  test('an article needs a topic, and a classic is ready to write', async () => {
    readings.loadAdaptedState.mockResolvedValue(on);
    await render(<Probe {...scope} />);
    expect(reads.article.canMake).toBe(false);
    expect(reads.classic.canMake).toBe(true);
    await act(async () => reads.setTopic(' 茶 '));
    await act(async () => { await reads.article.make(); });
    expect(readings.makeAdaptedReading).toHaveBeenLastCalledWith(
      scope, 'article', expect.objectContaining({ topic: '茶', minutes: 3 })
    );
    await act(async () => { await reads.classic.make(); });
    expect(readings.makeAdaptedReading).toHaveBeenLastCalledWith(
      scope, 'classic', expect.objectContaining({ bookId: 'zh-xiyouji', episode: 2 })
    );
  });

  const korean = { ...on, lastStatus: { enabled: true, classics: [] } };
  const koScope = { ...scope, language: 'ko' };

  test('Korean has articles and no retold classic, written for the level as a number', async () => {
    readings.loadAdaptedState.mockResolvedValue(korean);
    require('../../services/Database').getReaderLevel.mockResolvedValueOnce({ theta: -0.3, hasRow: true });
    await render(<Probe {...koScope} />);
    expect(reads.selectedBook).toBeUndefined();
    expect(reads.classic.canMake).toBe(false);
    await act(async () => reads.setTopic('김치'));
    await act(async () => { await reads.article.make(); });
    const [, kind, sent] = readings.makeAdaptedReading.mock.lastCall;
    expect(kind).toBe('article');
    expect(sent).toMatchObject({ language: 'ko', topic: '김치', level: -0.3, levelLabel: '' });
    expect(sent.knownWords).toBeGreaterThan(300);
  });

  test('a topic typed in one language does not follow into the next', async () => {
    readings.loadAdaptedState.mockResolvedValue(on);
    const tree = await render(<Probe {...scope} />);
    await act(async () => reads.setTopic('茶'));
    readings.loadAdaptedState.mockResolvedValue(korean);
    await act(async () => { tree.update(<Probe {...koScope} />); });
    expect(reads.topic).toBe('');
    expect(reads.language).toBe('ko');
  });

  test('suggests topics in the language of the article', async () => {
    const DailyReadSetup = require('../Home/DailyReadSetup').default;
    readings.loadAdaptedState.mockResolvedValue(korean);
    await render(<Probe {...koScope} />);
    const text = JSON.stringify((await render(<DailyReadSetup kind="article" reads={reads} />)).toJSON());
    expect(text).toContain('김치');
    expect(text).not.toContain('大熊猫');
  });
});
