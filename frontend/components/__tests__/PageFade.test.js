jest.mock('react-native', () => ({
  PixelRatio: { get: () => 2.625, roundToNearestPixel: (value) => Math.round(value * 2.625) / 2.625 },
  StyleSheet: { create: (styles) => styles },
  View: 'View',
}));

const { fadeBands } = require('../shared/PageFade');

describe('fadeBands', () => {
  it('tiles the fade edge to edge on whole device pixels, with no gaps or overlaps', () => {
    const ratio = 2.625;
    const bands = fadeBands(88, ratio);
    expect(bands.length).toBe(64);
    let edgePx = 0;
    bands.forEach((band) => {
      const topPx = band.top * ratio;
      const heightPx = band.height * ratio;
      expect(Math.abs(topPx - Math.round(topPx))).toBeLessThan(1e-9);
      expect(Math.abs(heightPx - Math.round(heightPx))).toBeLessThan(1e-9);
      expect(Math.round(topPx)).toBe(edgePx);
      edgePx += Math.round(heightPx);
    });
    expect(edgePx).toBe(Math.round(88 * ratio));
  });

  it('rises smoothly from clear to solid in small steps', () => {
    const bands = fadeBands(88, 3);
    expect(bands[0].opacity).toBeLessThan(0.01);
    expect(bands[bands.length - 1].opacity).toBeGreaterThan(0.99);
    const steps = bands.slice(1).map((band, index) => band.opacity - bands[index].opacity);
    steps.forEach((step) => expect(step).toBeGreaterThan(0));
    expect(Math.max(...steps)).toBeLessThan(0.025);
  });

  it('never makes more bands than there are pixels', () => {
    expect(fadeBands(10, 1).length).toBe(10);
  });
});
