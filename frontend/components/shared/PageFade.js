import React, { useMemo } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';

// A smooth fade to a solid colour, bottom up, without a gradient library
// (the app has none, and the old architecture has no gradient style). It is
// a stack of bands of rising opacity, built so the steps don't show:
//
// - each band starts and ends on a whole device pixel (bands of a fractional
//   height left hairline seams between them, which showed as horizontal
//   lines over a dark cover);
// - there are many of them (a band per few pixels), so each step changes the
//   opacity by a percent or two;
// - the opacity follows a smoothstep curve, so the fade starts and ends
//   without an edge.

const smoothstep = (t) => t * t * (3 - 2 * t);

// Bands of `fadeHeight` dp, from transparent at the top to opaque at the
// bottom: [{ top, height, opacity }] in dp, each edge on a device pixel.
export const fadeBands = (fadeHeight, pixelRatio = PixelRatio.get(), maxBands = 64) => {
  const totalPx = Math.max(1, Math.round(fadeHeight * pixelRatio));
  const count = Math.max(1, Math.min(maxBands, totalPx));
  const bands = [];
  for (let index = 0; index < count; index += 1) {
    const startPx = Math.round((index * totalPx) / count);
    const endPx = Math.round(((index + 1) * totalPx) / count);
    if (endPx <= startPx) continue;
    bands.push({
      top: startPx / pixelRatio,
      height: (endPx - startPx) / pixelRatio,
      opacity: smoothstep((index + 0.5) / count),
    });
  }
  return bands;
};

// `fadeHeight` of fade, then `solidHeight` of the colour itself.
const PageFade = ({ color, fadeHeight, solidHeight = 0, style }) => {
  const bands = useMemo(() => fadeBands(fadeHeight), [fadeHeight]);
  const fadePx = PixelRatio.roundToNearestPixel(fadeHeight);
  return (
    <View pointerEvents="none" style={style}>
      <View style={{ height: fadePx }}>
        {bands.map((band) => (
          <View
            key={band.top}
            style={[styles.band, { top: band.top, height: band.height, opacity: band.opacity, backgroundColor: color }]}
          />
        ))}
      </View>
      <View style={{ flex: 1, minHeight: solidHeight, backgroundColor: color }} />
    </View>
  );
};

const styles = StyleSheet.create({
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
});

// The page fades out under the floating Read/Learn pill, then is solid behind
// it. `bottomInset` is what the pill rises by over navigation buttons.
const PILL_FADE = 88;
const PILL_SOLID = 44;
export const PillFade = ({ color, bottomInset = 0 }) => (
  <PageFade
    color={color}
    fadeHeight={PILL_FADE}
    solidHeight={PILL_SOLID + bottomInset}
    style={[styles.bottom, { height: PILL_FADE + PILL_SOLID + bottomInset }]}
  />
);

export default PageFade;
