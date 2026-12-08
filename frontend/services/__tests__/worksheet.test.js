import {
  buildCellRows,
  buildWorksheetHtml,
  escapeHtml,
  estimateTextWidthEm,
  resolveWorksheetFormat,
  splitPinyin,
} from '../worksheet';

const textsOf = (row) => row.map((cell) => (cell.text ? `${cell.kind[0]}:${cell.text}` : '_'));

describe('buildCellRows', () => {
  it('writes a single character once in ink, then the traced copies, then empty cells', () => {
    const [row] = buildCellRows(['学'], 11, { traces: 3 });
    expect(textsOf(row)).toEqual(['m:学', 't:学', 't:学', 't:学', '_', '_', '_', '_', '_', '_', '_']);
  });

  it('separates whole-word copies with a blank cell and fills the row', () => {
    const [row] = buildCellRows(['학', '교'], 12, { gap: true });
    expect(textsOf(row)).toEqual([
      'm:학', 'm:교', '_', 't:학', 't:교', '_', 't:학', 't:교', '_', 't:학', 't:교', '_',
    ]);
  });

  it('stops after the asked number of traced copies', () => {
    const [row] = buildCellRows(['图', '书', '馆'], 11, { gap: true, traces: 1 });
    expect(textsOf(row)).toEqual(['m:图', 'm:书', 'm:馆', '_', 't:图', 't:书', 't:馆', '_', '_', '_', '_']);
  });

  it('never runs a copy past the end of the row', () => {
    const [row] = buildCellRows(Array.from('고맙습니다'), 12, { gap: true });
    expect(row).toHaveLength(12);
    expect(textsOf(row)).toEqual([
      'm:고', 'm:맙', 'm:습', 'm:니', 'm:다', '_', 't:고', 't:맙', 't:습', 't:니', 't:다', '_',
    ]);
  });

  it('leaves a space in a phrase as an empty cell', () => {
    const [row] = buildCellRows(Array.from('안녕 하세요'), 12, { gap: true, traces: 0 });
    expect(textsOf(row).slice(0, 6)).toEqual(['m:안', 'm:녕', '_', 'm:하', 'm:세', 'm:요']);
  });

  it('wraps a word longer than the row, once in ink and once traced', () => {
    const rows = buildCellRows(Array.from('가나다라마바사아자차카타파하'), 12, { gap: true });
    expect(rows).toHaveLength(4);
    rows.forEach((row) => expect(row).toHaveLength(12));
    expect(rows[0][0]).toEqual({ text: '가', kind: 'model' });
    expect(rows[2][0]).toEqual({ text: '가', kind: 'trace' });
    expect(textsOf(rows[1]).slice(0, 3)).toEqual(['m:파', 'm:하', '_']);
  });

  it('returns nothing for an empty word', () => {
    expect(buildCellRows([], 12)).toEqual([]);
  });
});

describe('splitPinyin', () => {
  it('gives each character its syllable when they line up', () => {
    expect(splitPinyin(['学', '校'], 'xué xiào')).toEqual(['xué', 'xiào']);
    expect(splitPinyin(['图', '书', '馆'], 'tú shū guǎn')).toEqual(['tú', 'shū', 'guǎn']);
  });

  it('gives up when the syllables and characters do not match', () => {
    expect(splitPinyin(['学', '校'], 'xuéxiào')).toBeNull();
    expect(splitPinyin(['学'], '')).toBeNull();
  });
});

describe('resolveWorksheetFormat', () => {
  it('defaults to the standard paper for each language', () => {
    expect(resolveWorksheetFormat('zh')).toBe('tian');
    expect(resolveWorksheetFormat('ko')).toBe('squares');
    expect(resolveWorksheetFormat('en')).toBe('fourLine');
  });

  it('keeps a format the language offers and drops one it does not', () => {
    expect(resolveWorksheetFormat('zh', 'mi')).toBe('mi');
    expect(resolveWorksheetFormat('en', 'ruled')).toBe('ruled');
    expect(resolveWorksheetFormat('en', 'mi')).toBe('fourLine');
  });
});

describe('estimateTextWidthEm', () => {
  it('counts wide letters wider than narrow ones', () => {
    expect(estimateTextWidthEm('mmm')).toBeGreaterThan(estimateTextWidthEm('lll'));
    expect(estimateTextWidthEm('')).toBe(0);
  });
});

describe('buildWorksheetHtml', () => {
  const labels = { title: '쓰기 연습', subtitle: '중국어 · 단어 2개', name: '이름', date: '날짜' };

  it('lists every word with its reading and definition', () => {
    const html = buildWorksheetHtml({
      language: 'zh',
      labels,
      words: [
        { word: '学校', reading: 'xué xiào', definition: '학교' },
        { word: '朋友', reading: 'péng you', definition: '친구' },
      ],
    });
    expect(html).toContain('<title>쓰기 연습</title>');
    expect(html).toContain('중국어 · 단어 2개');
    expect(html).toContain('xué xiào');
    expect(html).toContain('친구');
    expect(html.match(/<section class="word">/g)).toHaveLength(2);
    // The whole word only (no row per character): a row to trace, an empty row.
    expect(html.match(/<svg class="row"/g)).toHaveLength(4);
    // Pinyin over the word written in ink.
    expect(html).toContain('<div class="cell-pinyin" style="width:16mm">xiào</div>');
  });

  it('runs the Chinese copies straight after the word, with no blank cell between', () => {
    const html = buildWorksheetHtml({
      language: 'zh',
      words: [{ word: '学校', reading: 'xué xiào', definition: '학교' }],
    });
    const firstRow = html.slice(html.indexOf('<svg class="row"'), html.indexOf('</svg>') + 6);
    // 11 cells at the medium size: 学校 in ink, then four traced copies.
    expect(firstRow.match(/>学</g)).toHaveLength(5);
    expect(firstRow.match(/>校</g)).toHaveLength(5);
  });

  it('sizes the cells and lines small, medium or large', () => {
    const words = [{ word: '学', reading: 'xué', definition: '배우다' }];
    const cellOf = (size) => buildWorksheetHtml({ language: 'zh', size, words }).match(/<rect x="0" y="0" width="([\d.]+)"/)[1];
    expect(cellOf('small')).toBe('12');
    expect(cellOf('medium')).toBe('16');
    expect(cellOf('large')).toBe('20');
    expect(cellOf('huge')).toBe('16');
    const rowHeight = (size) => buildWorksheetHtml({ language: 'en', size, words: [{ word: 'apple' }] }).match(/<svg class="row" width="180mm" height="([\d.]+)mm"/)[1];
    expect(Number(rowHeight('small'))).toBeLessThan(Number(rowHeight('medium')));
    expect(Number(rowHeight('large'))).toBeGreaterThan(Number(rowHeight('medium')));
  });

  it('draws diagonals only on 米字格', () => {
    const words = [{ word: '人', reading: 'rén', definition: '사람' }];
    const tian = buildWorksheetHtml({ language: 'zh', format: 'tian', words });
    const mi = buildWorksheetHtml({ language: 'zh', format: 'mi', words });
    expect(mi.match(/<line /g).length).toBeGreaterThan(tian.match(/<line /g).length);
  });

  it('writes Korean one syllable per square with a blank row to practise in', () => {
    const html = buildWorksheetHtml({
      language: 'ko',
      words: [{ word: '학교', reading: 'hak-gyo', definition: 'school' }],
    });
    expect(html.match(/<svg class="row"/g)).toHaveLength(2);
    // Once in ink and three faded copies.
    expect(html.match(/>학</g)).toHaveLength(4);
  });

  it('prints English IPA between slashes on four-line rows', () => {
    const html = buildWorksheetHtml({
      language: 'en',
      words: [{ word: 'apple', reading: 'ˈæp.əl', definition: '사과' }],
    });
    expect(html).toContain('/ˈæp.əl/');
    expect(html).toContain('stroke-dasharray="1.4 1"');
    const ruled = buildWorksheetHtml({
      language: 'en',
      format: 'ruled',
      words: [{ word: 'apple', reading: 'ˈæp.əl', definition: '사과' }],
    });
    expect(ruled).not.toContain('stroke-dasharray="1.4 1"');
  });

  it('escapes what the reader saved', () => {
    const html = buildWorksheetHtml({
      language: 'en',
      labels: { title: '<b>x</b>' },
      words: [{ word: 'R&D', reading: '', definition: '<script>alert(1)</script>' }],
    });
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('R&amp;D');
    expect(html).toContain('<title>&lt;b&gt;x&lt;/b&gt;</title>');
  });

  it('skips empty words and shortens very long definitions', () => {
    const html = buildWorksheetHtml({
      language: 'ko',
      words: [{ word: '  ' }, { word: '말', definition: '가'.repeat(400) }],
    });
    expect(html.match(/<section class="word">/g)).toHaveLength(1);
    expect(html).toContain('…');
    expect(html).not.toContain('가'.repeat(200));
  });
});

describe('escapeHtml', () => {
  it('escapes quotes too', () => {
    expect(escapeHtml(`"a" 'b'`)).toBe('&quot;a&quot; &#39;b&#39;');
  });
});

describe('example sentences on the worksheet', () => {
  it('prints the sentence, its translation and cells to copy every character into', () => {
    const html = buildWorksheetHtml({
      language: 'zh',
      words: [{ word: '学校', reading: 'xué xiào', definition: '학교', example: { sentence: '我们去学校。', translation: '우리는 학교에 간다.' } }],
    });
    expect(html).toContain('<div class="example-sentence lang-zh">我们去学校。</div>');
    expect(html).toContain('<div class="example-translation">우리는 학교에 간다.</div>');
    // Word row, empty word row, then one row of cells for the six characters.
    expect(html.match(/<svg class="row"/g)).toHaveLength(3);
  });

  it('gives English two ruled lines and leaves words without one alone', () => {
    const html = buildWorksheetHtml({
      language: 'en',
      words: [
        { word: 'hope', example: { sentence: 'I hope it is sunny.', translation: '' } },
        { word: 'bank' },
      ],
    });
    expect(html.match(/<div class="example-sentence/g)).toHaveLength(1);
    expect(html).not.toContain('<div class="example-translation">');
    // Two four-line rows per word, plus two ruled lines for the one example.
    expect(html.match(/<svg class="row"/g)).toHaveLength(6);
  });
});
