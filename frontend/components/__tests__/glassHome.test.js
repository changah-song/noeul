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
  ADAPTED_LANGUAGES: ['zh'],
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
    await render(<Probe {...scope} language="ko" />);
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
});
