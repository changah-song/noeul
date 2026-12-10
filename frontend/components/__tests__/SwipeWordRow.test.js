import { flickVelocity, isFullSwipe } from '../Learn/SwipeWordRow';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }), { virtual: true });
jest.mock('@expo/vector-icons', () => ({ Feather: () => null }), { virtual: true });

describe('a let-go Learn row', () => {
  const threshold = 94;

  it('goes all the way past the line', () => {
    expect(isFullSwipe(-100, 0, threshold)).toBe(true);
    expect(isFullSwipe(120, 0, threshold)).toBe(true);
  });

  it('goes all the way on a quick flick short of the line', () => {
    expect(isFullSwipe(-40, -0.4, threshold)).toBe(true);
    expect(isFullSwipe(30, 0.35, threshold)).toBe(true);
  });

  it('goes all the way when its speed would carry it past the line', () => {
    expect(isFullSwipe(-70, -0.25, threshold)).toBe(true);
  });

  it('springs back from a slow short drag or one pulled back', () => {
    expect(isFullSwipe(-40, -0.05, threshold)).toBe(false);
    expect(isFullSwipe(-60, 0.4, threshold)).toBe(false);
    expect(isFullSwipe(-15, -0.6, threshold)).toBe(false);
  });

  it('takes a flick at its fastest recent speed, not the near-zero lift-off', () => {
    const now = 1000;
    const samples = [
      { at: 900, vx: -0.9 },
      { at: 960, vx: -0.7 },
      { at: 990, vx: -0.2 },
    ];
    expect(flickVelocity(samples, -0.02, -50, now)).toBeCloseTo(-0.9);
    expect(isFullSwipe(-50, flickVelocity(samples, -0.02, -50, now), threshold)).toBe(true);
  });

  it('forgets speeds from earlier in the drag', () => {
    const samples = [{ at: 500, vx: -1.2 }, { at: 990, vx: -0.05 }];
    expect(flickVelocity(samples, -0.03, -50, 1000)).toBeCloseTo(-0.05);
  });

  it('honours a drag pulled back at the end', () => {
    const samples = [{ at: 950, vx: -0.9 }];
    expect(flickVelocity(samples, 0.3, -50, 1000)).toBeCloseTo(0.3);
  });
});
