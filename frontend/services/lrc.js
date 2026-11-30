// Timed lyrics (LRC, as LRCLIB serves them): "[01:02.35] a line of the song".
// The song reader lights the line the video has reached, so each line of the
// song's own lyrics (which the reader may have edited) gets the time of the
// timed line it matches.

import { SIMPLIFIED, TRADITIONAL } from './zhFoldTable';

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

// "[00:12.30][01:40.00] text" -> [{ time: 12.3, text }, { time: 100, text }],
// sorted by time. Metadata tags ([ar:...], [offset:...]) are skipped.
export const parseLrc = (lrc) => {
  const lines = [];
  String(lrc || '').split(/\r?\n/).forEach((raw) => {
    const times = [];
    let lastIndex = 0;
    let match;
    TIME_TAG.lastIndex = 0;
    while ((match = TIME_TAG.exec(raw)) !== null) {
      if (match.index !== lastIndex) break;
      const [, minutes, seconds, fraction = '0'] = match;
      const fractionSeconds = Number(fraction) / (10 ** fraction.length);
      times.push(Number(minutes) * 60 + Number(seconds) + fractionSeconds);
      lastIndex = TIME_TAG.lastIndex;
    }
    if (times.length === 0) return;
    const text = raw.slice(lastIndex).trim();
    times.forEach((time) => lines.push({ time, text }));
  });
  return lines.sort((a, b) => a.time - b.time);
};

// Traditional Chinese folded to simplified, one character at a time (other
// text unchanged). Timed lyrics from LRCLIB are often traditional when the
// reader's lyrics are simplified (or the other way), and 當你走進 should still
// match 当你走进.
let foldMap = null;
export const foldZh = (text) => {
  const value = String(text || '');
  if (!/[\u3400-\u9fff]/.test(value)) return value;
  if (!foldMap) {
    foldMap = new Map();
    for (let index = 0; index < TRADITIONAL.length; index += 1) {
      foldMap.set(TRADITIONAL[index], SIMPLIFIED[index]);
    }
  }
  let out = '';
  for (const char of value) out += foldMap.get(char) ?? char;
  return out;
};

const normalizeLine = (text) => foldZh(text)
  .toLowerCase()
  .replace(/[\s\p{P}\p{S}]+/gu, '');

// The shortest lyric line matched inside a timed line (rather than at its
// start or right where the last match ended): shorter ones ("oh", "yeah") would
// be found in the middle of unrelated words.
const MIN_MID_LINE_MATCH = 4;

// For each lyric line (the reader's own text), the time it starts, or null.
// Lines are matched in order, a few timed lines ahead at most so an added or
// removed line doesn't throw off the rest. The match runs over the timed
// lyrics joined into one string, so a line the lyrics break in two (or two
// timed lines the lyrics join) still match: a lyric line that starts partway
// through a timed line gets a time that far between it and the next one.
export const lyricLineTimes = (lyricLines, timedLines, { lookAhead = 6 } = {}) => {
  const timed = (timedLines || [])
    .map((line) => ({ time: line.time, key: normalizeLine(line.text) }))
    .filter((line) => line.key);
  const starts = [];
  let stream = '';
  timed.forEach((line) => {
    starts.push(stream.length);
    stream += line.key;
  });

  // The timed line holding character `pos` of the joined string.
  const lineAt = (pos) => {
    let index = 0;
    while (index + 1 < starts.length && starts[index + 1] <= pos) index += 1;
    return index;
  };
  const timeAt = (pos) => {
    const index = lineAt(pos);
    const line = timed[index];
    const into = pos - starts[index];
    const next = timed[index + 1]?.time;
    if (into <= 0 || next == null || next <= line.time) return line.time;
    return line.time + ((next - line.time) * into) / line.key.length;
  };

  let cursor = 0;
  return (lyricLines || []).map((line) => {
    const key = normalizeLine(typeof line === 'string' ? line : line?.text);
    if (!key || !stream) return null;
    const firstLine = lineAt(cursor);
    const windowEnd = starts[firstLine + lookAhead] ?? stream.length;
    let fallback = -1;
    let found = -1;
    for (let pos = stream.indexOf(key, cursor); pos >= 0 && pos < windowEnd; pos = stream.indexOf(key, pos + 1)) {
      // Best: right where the last line ended, or at the start of a timed line.
      if (pos === cursor || starts[lineAt(pos)] === pos) {
        found = pos;
        break;
      }
      if (fallback < 0 && key.length >= MIN_MID_LINE_MATCH) fallback = pos;
    }
    if (found < 0) found = fallback;
    if (found < 0) return null;
    cursor = found + key.length;
    return timeAt(found);
  });
};

// The index of the line being sung at `time` (seconds), or -1 before the first.
export const activeLineIndex = (times, time) => {
  let active = -1;
  let activeTime = -Infinity;
  (times || []).forEach((lineTime, index) => {
    if (lineTime == null) return;
    if (lineTime <= time && lineTime >= activeTime) {
      active = index;
      activeTime = lineTime;
    }
  });
  return active;
};

// When the line at `index` ends: the next timed line's start, or null.
export const lineEndTime = (times, index) => {
  const start = times?.[index];
  if (start == null) return null;
  let next = null;
  (times || []).forEach((lineTime) => {
    if (lineTime != null && lineTime > start && (next == null || lineTime < next)) {
      next = lineTime;
    }
  });
  return next;
};

// When the last timed line starts (seconds), or null with no timed lines.
export const lastLineTime = (timedLines) => {
  const times = (timedLines || []).map((line) => line?.time).filter(Number.isFinite);
  return times.length ? Math.max(...times) : null;
};

// A song length that can hold these timed lyrics: LRCLIB uploads often carry
// the wrong duration (a re-upload under another file's length), and the
// player picks the video by it. One shorter than the lyrics is dropped.
export const plausibleDuration = (duration, timedLines) => {
  if (!Number.isFinite(duration) || duration <= 0) return null;
  const last = lastLineTime(timedLines);
  return last != null && duration < last + 1 ? null : duration;
};

// Of several songs' timed lyrics ({ syncedLyrics }), the one that times the
// most of these lyric lines (search order breaks ties), or null when none
// times any. A live cut, or another song with the same title, times fewer.
export const bestTimedMatch = (candidates, lyricLines) => {
  let best = null;
  let bestCount = 0;
  (candidates || []).forEach((candidate) => {
    const times = lyricLineTimes(lyricLines, parseLrc(candidate?.syncedLyrics));
    const count = times.filter((time) => time != null).length;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  });
  return best;
};
