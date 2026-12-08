// Printable writing-practice worksheets for saved words.
//
// buildWorksheetHtml turns a list of words into one HTML page that
// expo-print renders to a PDF on the phone. Every practice row is an SVG in
// millimetres, so the grid prints at the same size on any device. Each
// language gets the paper its learners already know:
//   zh  田字格 (or 米字格) cells: the character, three faded copies to trace,
//       then empty cells; one row per character, then a row for the whole word.
//   ko  깍두기 공책 squares with a dotted cross: the word, faded copies, then a
//       row of empty squares, one syllable per square, a blank square between.
//   en  four-line handwriting rows (영어 4선): the word, faded copies, then an
//       empty row; plain ruled lines for adults who prefer them.

import { normalizeBookLanguage } from '../constants/languages';
import { formatWordReading } from './wordReading';

export const WORKSHEET_FORMATS = {
  zh: ['tian', 'mi'],
  ko: ['squares'],
  en: ['fourLine', 'ruled'],
};

export const DEFAULT_WORKSHEET_FORMAT = {
  zh: 'tian',
  ko: 'squares',
  en: 'fourLine',
};

// A4 in millimetres and in PDF points (what expo-print takes).
export const WORKSHEET_PAGE = {
  widthMm: 210,
  heightMm: 297,
  marginMm: 14,
  widthPt: 595,
  heightPt: 842,
};

const ROW_WIDTH = 180;
const DEFINITION_LIMIT = 160;

const COLORS = {
  ink: '#1d1d1f',
  trace: '#c4c4c4',
  muted: '#6b6b70',
  zhGrid: '#d98b8b',
  zhGuide: '#ebbcbc',
  koGrid: '#8fb3d9',
  koGuide: '#c3d6ea',
  enLine: '#9bb7d4',
  enBaseline: '#d98b8b',
};

const FONTS = {
  // 楷体 is what Chinese copybooks print; fall back to the phone's serif.
  zh: '"Kaiti SC", "STKaiti", "KaiTi", "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif',
  ko: '"Noto Serif CJK KR", "Noto Serif KR", "AppleMyungjo", "Nanum Myeongjo", serif',
  en: '"Helvetica Neue", Helvetica, Roboto, Arial, sans-serif',
  ui: '-apple-system, "Helvetica Neue", Roboto, "Noto Sans CJK KR", "Apple SD Gothic Neo", "PingFang SC", sans-serif',
};

const HAN_RE = /[㐀-䶿一-鿿豈-﫿]/;

const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

export const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const round = (value) => Math.round(value * 100) / 100;

const clampDefinition = (value) => {
  const text = cleanText(value).replace(/\s+/g, ' ');
  return text.length > DEFINITION_LIMIT ? `${text.slice(0, DEFINITION_LIMIT - 1).trimEnd()}…` : text;
};

// ---------------------------------------------------------------------------
// Cell rows (Chinese and Korean)

// One row of cells: the word written once in ink, then faded copies to trace
// until the row is full (at most `traces` of them), with a blank cell between
// copies when `gap` is set. The cells left over stay empty. A word longer than
// the row is written across as many rows as it needs, once in ink and once
// faded. Spaces inside a phrase are empty cells, as on 원고지.
export const buildCellRows = (units, columns, { traces = Infinity, gap = false } = {}) => {
  const word = units.map((unit) => (unit === ' ' ? null : unit));
  const blankRow = () => Array.from({ length: columns }, () => ({ text: null, kind: 'blank' }));
  const copy = (kind) => word.map((text) => (text ? { text, kind } : { text: null, kind: 'blank' }));

  if (word.length === 0) {
    return [];
  }

  if (word.length > columns) {
    const chunk = (cells) => {
      const rows = [];
      for (let start = 0; start < cells.length; start += columns) {
        const row = cells.slice(start, start + columns);
        while (row.length < columns) {
          row.push({ text: null, kind: 'blank' });
        }
        rows.push(row);
      }
      return rows;
    };
    return [...chunk(copy('model')), ...(traces > 0 ? chunk(copy('trace')) : [])];
  }

  const row = [...copy('model')];
  let traced = 0;
  const step = word.length + (gap ? 1 : 0);
  while (traced < traces && row.length + step <= columns) {
    if (gap) {
      row.push({ text: null, kind: 'blank' });
    }
    row.push(...copy('trace'));
    traced += 1;
  }
  const filled = row.slice(0, columns);
  while (filled.length < columns) {
    filled.push({ text: null, kind: 'blank' });
  }
  return [filled.length ? filled : blankRow()];
};

const cellGridSvg = (x, size, style) => {
  const { grid, guide, diagonals, dotted } = style;
  const mid = round(size / 2);
  const dash = dotted ? '0.4 0.9' : '1.2 0.9';
  const lines = [
    `<line x1="${round(x + mid)}" y1="0" x2="${round(x + mid)}" y2="${size}" stroke="${guide}" stroke-width="0.22" stroke-dasharray="${dash}"/>`,
    `<line x1="${round(x)}" y1="${mid}" x2="${round(x + size)}" y2="${mid}" stroke="${guide}" stroke-width="0.22" stroke-dasharray="${dash}"/>`,
  ];
  if (diagonals) {
    lines.push(
      `<line x1="${round(x)}" y1="0" x2="${round(x + size)}" y2="${size}" stroke="${guide}" stroke-width="0.2" stroke-dasharray="${dash}"/>`,
      `<line x1="${round(x + size)}" y1="0" x2="${round(x)}" y2="${size}" stroke="${guide}" stroke-width="0.2" stroke-dasharray="${dash}"/>`
    );
  }
  lines.push(`<rect x="${round(x)}" y="0" width="${size}" height="${size}" fill="none" stroke="${grid}" stroke-width="0.35"/>`);
  return lines.join('');
};

const cellRowSvg = (cells, size, style) => {
  const width = round(cells.length * size);
  const parts = cells.map((cell, index) => {
    const x = index * size;
    const glyph = cell.text
      ? `<text x="${round(x + size / 2)}" y="${round(size / 2)}" text-anchor="middle" dominant-baseline="central" font-size="${round(size * style.glyphScale)}" font-family='${style.font}' fill="${cell.kind === 'model' ? COLORS.ink : COLORS.trace}">${escapeHtml(cell.text)}</text>`
      : '';
    return cellGridSvg(x, size, style) + glyph;
  });
  return `<svg class="row" width="${width}mm" height="${size}mm" viewBox="-0.2 -0.2 ${round(width + 0.4)} ${round(size + 0.4)}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
};

// The pinyin of each character of a Chinese word, when the reading splits
// into one syllable per character ("xué xiào" for 学校).
export const splitPinyin = (characters, pinyin) => {
  const syllables = cleanText(pinyin).split(/[\s'·-]+/).filter(Boolean);
  return syllables.length === characters.length ? syllables : null;
};

const ZH_CELL = 16;
const ZH_COLUMNS = 11;

const chineseRows = (word, reading, format) => {
  const style = {
    grid: COLORS.zhGrid,
    guide: COLORS.zhGuide,
    diagonals: format === 'mi',
    dotted: false,
    glyphScale: 0.8,
    font: FONTS.zh,
  };
  const characters = Array.from(word).filter((character) => HAN_RE.test(character));
  const units = characters.length > 0 ? characters : Array.from(word).filter((character) => character.trim());
  const syllables = splitPinyin(units, reading);
  const rows = units.map((character, index) => {
    const [row] = buildCellRows([character], ZH_COLUMNS, { traces: 3 });
    const label = syllables ? `<div class="cell-pinyin" style="width:${ZH_CELL}mm">${escapeHtml(syllables[index])}</div>` : '';
    return `<div class="practice">${label}${cellRowSvg(row, ZH_CELL, style)}</div>`;
  });
  if (units.length > 1) {
    // The whole word: once in ink, once to trace, then room to write it.
    buildCellRows(units, ZH_COLUMNS, { gap: true, traces: 1 }).forEach((row) => {
      rows.push(`<div class="practice">${cellRowSvg(row, ZH_CELL, style)}</div>`);
    });
  }
  return rows;
};

const KO_CELL = 15;
const KO_COLUMNS = 12;

const koreanRows = (word) => {
  const style = {
    grid: COLORS.koGrid,
    guide: COLORS.koGuide,
    diagonals: false,
    dotted: true,
    glyphScale: 0.74,
    font: FONTS.ko,
  };
  const units = Array.from(word.replace(/\s+/g, ' '));
  const rows = buildCellRows(units, KO_COLUMNS, { gap: true });
  const blank = Array.from({ length: KO_COLUMNS }, () => ({ text: null, kind: 'blank' }));
  return [...rows, blank].map((row) => `<div class="practice">${cellRowSvg(row, KO_CELL, style)}</div>`);
};

// ---------------------------------------------------------------------------
// Line rows (English)

// Rough advance widths, in em, of a sans-serif face: enough to space the
// copies along the line without measuring text.
const NARROW = new Set(['i', 'j', 'l', 'I', '.', ',', "'", '!', ':', ';', '|']);
const SEMI = new Set(['f', 'r', 't', ' ', '-', '(', ')']);
const WIDE = new Set(['m', 'w', 'M', 'W']);
export const estimateTextWidthEm = (text) => Array.from(text).reduce((sum, character) => {
  if (NARROW.has(character)) return sum + 0.26;
  if (SEMI.has(character)) return sum + 0.36;
  if (WIDE.has(character)) return sum + 0.86;
  if (/[A-Z]/.test(character)) return sum + 0.68;
  return sum + 0.56;
}, 0);

// Four-line rows: the lowercase body fills the band between the dashed
// midline and the baseline; capitals and ascenders reach towards the top line.
const EN_BAND = 4.2;
const SANS_X_HEIGHT = 0.53;
const SANS_CAP_HEIGHT = 0.72;

const lineRowSvg = (text, { format, trace }) => {
  const fourLine = format !== 'ruled';
  const height = fourLine ? EN_BAND * 3 + 2 : 11;
  const top = 1;
  const baseline = fourLine ? top + EN_BAND * 2 : 8.5;
  const fontSize = fourLine ? EN_BAND / SANS_X_HEIGHT : 6 / SANS_CAP_HEIGHT;
  const lines = fourLine
    ? [
      `<line x1="0" y1="${top}" x2="${ROW_WIDTH}" y2="${top}" stroke="${COLORS.enLine}" stroke-width="0.25"/>`,
      `<line x1="0" y1="${round(top + EN_BAND)}" x2="${ROW_WIDTH}" y2="${round(top + EN_BAND)}" stroke="${COLORS.enLine}" stroke-width="0.22" stroke-dasharray="1.4 1"/>`,
      `<line x1="0" y1="${round(baseline)}" x2="${ROW_WIDTH}" y2="${round(baseline)}" stroke="${COLORS.enBaseline}" stroke-width="0.32"/>`,
      `<line x1="0" y1="${round(top + EN_BAND * 3)}" x2="${ROW_WIDTH}" y2="${round(top + EN_BAND * 3)}" stroke="${COLORS.enLine}" stroke-width="0.25"/>`,
    ]
    : [
      `<line x1="0" y1="${round(baseline)}" x2="${ROW_WIDTH}" y2="${round(baseline)}" stroke="${COLORS.enLine}" stroke-width="0.3"/>`,
    ];

  const glyphs = [];
  if (text) {
    const wordWidth = estimateTextWidthEm(text) * fontSize;
    const gap = fontSize * 1.4;
    const start = 1.5;
    const available = ROW_WIDTH - start;
    if (wordWidth >= available) {
      glyphs.push(`<text x="${start}" y="${round(baseline)}" font-size="${round(fontSize)}" font-family='${FONTS.en}' fill="${COLORS.ink}" textLength="${round(available - 1)}" lengthAdjust="spacingAndGlyphs">${escapeHtml(text)}</text>`);
    } else {
      const copies = Math.max(1, Math.floor((available + gap) / (wordWidth + gap)));
      const shown = trace ? copies : 1;
      for (let index = 0; index < shown; index += 1) {
        const x = start + index * (wordWidth + gap);
        glyphs.push(`<text x="${round(x)}" y="${round(baseline)}" font-size="${round(fontSize)}" font-family='${FONTS.en}' fill="${index === 0 ? COLORS.ink : COLORS.trace}">${escapeHtml(text)}</text>`);
      }
    }
  }
  return `<svg class="row" width="${ROW_WIDTH}mm" height="${round(height)}mm" viewBox="0 0 ${ROW_WIDTH} ${round(height)}" xmlns="http://www.w3.org/2000/svg">${lines.join('')}${glyphs.join('')}</svg>`;
};

const englishRows = (word, format) => [
  `<div class="practice">${lineRowSvg(word, { format, trace: true })}</div>`,
  `<div class="practice lines-next">${lineRowSvg('', { format })}</div>`,
];

// ---------------------------------------------------------------------------
// Page

export const resolveWorksheetFormat = (language, format) => {
  const lang = normalizeBookLanguage(language ?? 'ko');
  const formats = WORKSHEET_FORMATS[lang] ?? WORKSHEET_FORMATS.ko;
  return formats.includes(format) ? format : (DEFAULT_WORKSHEET_FORMAT[lang] ?? formats[0]);
};

const practiceRowsFor = (entry, language, format) => {
  if (language === 'zh') return chineseRows(entry.word, entry.reading, format);
  if (language === 'en') return englishRows(entry.word, format);
  return koreanRows(entry.word);
};

const wordBlock = (entry, index, language, format) => {
  const reading = formatWordReading(entry.reading, language);
  const definition = clampDefinition(entry.definition);
  return `<section class="word">
    <div class="word-head">
      <span class="word-index">${index + 1}</span>
      <span class="word-text lang-${language}">${escapeHtml(entry.word)}</span>
      ${reading ? `<span class="word-reading">${escapeHtml(reading)}</span>` : ''}
    </div>
    ${definition ? `<div class="word-definition">${escapeHtml(definition)}</div>` : ''}
    ${practiceRowsFor(entry, language, format).join('\n    ')}
  </section>`;
};

// words: [{ word, reading, definition }]
// labels: { title, subtitle, name, date } in the interface language.
export const buildWorksheetHtml = ({
  words = [],
  language = 'ko',
  format,
  labels = {},
} = {}) => {
  const lang = normalizeBookLanguage(language ?? 'ko');
  const resolvedFormat = resolveWorksheetFormat(lang, format);
  const entries = words
    .map((entry) => ({
      word: cleanText(entry?.word),
      reading: cleanText(entry?.reading),
      definition: cleanText(entry?.definition),
    }))
    .filter((entry) => entry.word);
  const { marginMm } = WORKSHEET_PAGE;

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(labels.title ?? '')}</title>
<style>
  @page { size: A4; margin: ${marginMm}mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; background: #fff; }
  body { font-family: ${FONTS.ui}; color: ${COLORS.ink}; width: ${ROW_WIDTH + 2}mm; }
  .sheet-head { display: flex; align-items: flex-end; justify-content: space-between; border-bottom: 0.4mm solid ${COLORS.ink}; padding-bottom: 2.5mm; margin-bottom: 5mm; }
  .sheet-title { font-size: 15pt; font-weight: 700; letter-spacing: 0.2pt; }
  .sheet-subtitle { font-size: 9pt; color: ${COLORS.muted}; margin-top: 1mm; }
  .sheet-fields { display: flex; gap: 5mm; font-size: 9pt; color: ${COLORS.muted}; }
  .sheet-field { display: flex; align-items: flex-end; gap: 1.5mm; }
  .sheet-field span.line { display: inline-block; width: 28mm; border-bottom: 0.25mm solid ${COLORS.muted}; height: 4mm; }
  .word { break-inside: avoid; page-break-inside: avoid; margin-bottom: 6mm; }
  .word-head { display: flex; align-items: baseline; gap: 2.5mm; }
  .word-index { font-size: 8.5pt; color: ${COLORS.muted}; min-width: 4mm; }
  .word-text { font-size: 15pt; font-weight: 600; }
  .word-text.lang-zh { font-family: ${FONTS.zh}; font-weight: 500; font-size: 17pt; }
  .word-text.lang-ko { font-family: ${FONTS.ko}; }
  .word-reading { font-size: 10.5pt; color: ${COLORS.muted}; }
  .word-definition { font-size: 9.5pt; line-height: 1.35; color: #3a3a3c; margin: 0.8mm 0 2mm 6.5mm; }
  .practice { margin-top: 1.2mm; }
  .practice svg.row { display: block; }
  .practice.lines-next { margin-top: 3mm; }
  .cell-pinyin { font-size: 8pt; color: ${COLORS.muted}; text-align: center; height: 3.8mm; line-height: 3.8mm; }
</style>
</head>
<body>
  <header class="sheet-head">
    <div>
      <div class="sheet-title">${escapeHtml(labels.title ?? '')}</div>
      ${labels.subtitle ? `<div class="sheet-subtitle">${escapeHtml(labels.subtitle)}</div>` : ''}
    </div>
    <div class="sheet-fields">
      ${labels.name ? `<div class="sheet-field">${escapeHtml(labels.name)}<span class="line"></span></div>` : ''}
      ${labels.date ? `<div class="sheet-field">${escapeHtml(labels.date)}<span class="line"></span></div>` : ''}
    </div>
  </header>
  ${entries.map((entry, index) => wordBlock(entry, index, lang, resolvedFormat)).join('\n  ')}
</body>
</html>`;
};
