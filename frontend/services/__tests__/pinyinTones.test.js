import { pinyinToneSegments, syllableTone, toneColor } from '../pinyinTones';

describe('pinyin tones', () => {
  it('reads the tone from a mark or a number', () => {
    expect(['mā', 'má', 'mǎ', 'mà', 'ma'].map(syllableTone)).toEqual([1, 2, 3, 4, 0]);
    expect(['ma1', 'ma2', 'ma3', 'ma4', 'ma5'].map(syllableTone)).toEqual([1, 2, 3, 4, 0]);
    expect(syllableTone('nǚ')).toBe(3);
    expect(syllableTone('lǜ')).toBe(4);
    expect(syllableTone(' ')).toBeNull();
  });

  it('splits pinyin into syllables, keeping separators untoned', () => {
    expect(pinyinToneSegments("nǚ'ér de")).toEqual([
      { text: 'nǚ', tone: 3 },
      { text: "'" },
      { text: 'ér', tone: 2 },
      { text: ' ' },
      { text: 'de', tone: 0 },
    ]);
    expect(pinyinToneSegments('Mao2 Ze2 dong1')?.map((segment) => segment.tone))
      .toEqual([2, undefined, 2, undefined, 1]);
  });

  it('leaves pinyin with no tones at all alone', () => {
    expect(pinyinToneSegments('ma shang')).toBeNull();
    expect(pinyinToneSegments('')).toBeNull();
    expect(pinyinToneSegments(null)).toBeNull();
  });

  it('has a quiet colour per tone for light and dark', () => {
    expect(toneColor(1)).toBe('#b0524c');
    expect(toneColor(4, true)).toBe('#8ea6cf');
    expect(toneColor(0)).toBe('#8a8580');
    expect(toneColor(undefined)).toBeNull();
  });
});
