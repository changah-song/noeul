import {
  activeLineIndex,
  bestTimedMatch,
  foldZh,
  lineEndTime,
  lyricLineTimes,
  parseLrc,
  plausibleDuration,
} from '../lrc';

describe('parseLrc', () => {
  it('reads times, repeated tags and skips metadata', () => {
    const lines = parseLrc('[ar:IU]\n[00:12.30] 이 밤 그날의\n[01:02.5][02:10.00] 반딧불을\n[00:20.000]\nplain');
    expect(lines).toEqual([
      { time: 12.3, text: '이 밤 그날의' },
      { time: 20, text: '' },
      { time: 62.5, text: '반딧불을' },
      { time: 130, text: '반딧불을' },
    ]);
  });
});

describe('lyricLineTimes', () => {
  const timed = parseLrc('[00:10.00] Hello, world\n[00:15.00] second line\n[00:20.00] third\n[00:25.00] second line');

  it('matches lines in order, ignoring case and punctuation', () => {
    expect(lyricLineTimes(['hello world!', '', 'Second line', 'third', 'second line'], timed))
      .toEqual([10, null, 15, 20, 25]);
  });

  it('keeps going after a line the timed lyrics do not have', () => {
    expect(lyricLineTimes(['hello world', 'my own line', 'third'], timed)).toEqual([10, null, 20]);
  });

  it('times a timed line the lyrics break over two rows', () => {
    // "Hello, world" is 10 letters, sung from 10s to 15s: "world" starts halfway.
    expect(lyricLineTimes(['Hello,', 'world', 'second line'], timed)).toEqual([10, 12.5, 15]);
  });

  it('times one row that joins two timed lines', () => {
    expect(lyricLineTimes(['Hello world, second line', 'third'], timed)).toEqual([10, 20]);
  });

  it('does not match a short line in the middle of another', () => {
    expect(lyricLineTimes(['hello world', 'con'], timed)).toEqual([10, null]);
  });
});

describe('activeLineIndex / lineEndTime', () => {
  const times = [10, null, 15, 20];
  it('finds the line being sung', () => {
    expect(activeLineIndex(times, 5)).toBe(-1);
    expect(activeLineIndex(times, 10)).toBe(0);
    expect(activeLineIndex(times, 16)).toBe(2);
    expect(activeLineIndex(times, 99)).toBe(3);
  });
  it('ends a line where the next one starts', () => {
    expect(lineEndTime(times, 0)).toBe(15);
    expect(lineEndTime(times, 3)).toBe(null);
    expect(lineEndTime(times, 1)).toBe(null);
  });
});

describe('Chinese scripts', () => {
  it('folds traditional to simplified and leaves other text alone', () => {
    expect(foldZh('周杰倫 告白氣球')).toBe('周杰伦 告白气球');
    expect(foldZh('사랑해 love')).toBe('사랑해 love');
  });

  it('times simplified lyrics from traditional timed lines', () => {
    const timed = parseLrc('[00:32.29] 當你走進這歡樂場\n[00:38.10] 背上所有的夢與想\n[00:44.00] 各色的臉上');
    const times = lyricLineTimes(['当你走进这欢乐场', '背上所有的梦与想', '各色的脸上'], timed);
    expect(times).toEqual([32.29, 38.1, 44]);
  });
});

describe('plausibleDuration', () => {
  const timed = parseLrc('[00:29.39] 故事的小黄花\n[04:22.79] 我淋着雨');
  it('drops a length shorter than the timed lyrics', () => {
    expect(plausibleDuration(182, timed)).toBeNull();
    expect(plausibleDuration(269.7, timed)).toBe(269.7);
    expect(plausibleDuration(null, timed)).toBeNull();
    expect(plausibleDuration(200, [])).toBe(200);
  });
});

describe('bestTimedMatch', () => {
  it('picks the timed lyrics that fit the most lines, not just the first', () => {
    const live = { id: 'live', syncedLyrics: '[00:17.89] 当你走进这欢乐场' };
    const studio = { id: 'studio', syncedLyrics: '[00:32.29] 當你走進這歡樂場\n[00:38.10] 背上所有的夢與想' };
    const lines = ['当你走进这欢乐场', '背上所有的梦与想'];
    expect(bestTimedMatch([live, studio], lines)).toBe(studio);
    expect(bestTimedMatch([{ syncedLyrics: '[00:01.00] something else' }], lines)).toBeNull();
  });
});
