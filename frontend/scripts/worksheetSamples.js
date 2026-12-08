/* eslint-disable no-console */
//
// Writes sample worksheets (HTML) for each language and format, using the same
// services/worksheet.js the app prints with, so the layouts can be reviewed
// on a computer. Turn them into PDFs with any Chromium:
//
//   node scripts/worksheetSamples.js <out-dir>
//   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless \
//     --no-pdf-header-footer --print-to-pdf=<out>.pdf file://<out-dir>/<name>.html

require('@babel/register')({
  presets: ['babel-preset-expo'],
  extensions: ['.js'],
  ignore: [/node_modules/],
});

const fs = require('fs');
const path = require('path');
const { buildWorksheetHtml } = require('../services/worksheet');
const { romanizeKoreanText } = require('../services/wordReading');

const korean = [
  ['학교', 'school'],
  ['친구', 'friend'],
  ['도서관', 'library'],
  ['아름답다', 'to be beautiful'],
  ['기다리다', 'to wait'],
  ['고맙습니다', 'thank you (polite)'],
].map(([word, definition]) => ({ word, reading: romanizeKoreanText(word), definition }));

const chinese = [
  ['学校', 'xué xiào', '학교'],
  ['朋友', 'péng you', '친구'],
  ['喜欢', 'xǐ huan', '좋아하다'],
  ['图书馆', 'tú shū guǎn', '도서관'],
  ['漂亮', 'piào liang', '예쁘다, 아름답다'],
  ['认真', 'rèn zhēn', '성실하다, 진지하다'],
].map(([word, reading, definition]) => ({ word, reading, definition }));

const english = [
  ['apple', 'ˈæp.əl', '사과'],
  ['library', 'ˈlaɪ.brer.i', '도서관'],
  ['beautiful', 'ˈbjuː.tɪ.fəl', '아름다운'],
  ['journey', 'ˈdʒɜː.ni', '(긴) 여행, 여정'],
  ['quickly', 'ˈkwɪk.li', '빨리, 재빨리'],
  ['give up', 'ɡɪv ˈʌp', '포기하다'],
].map(([word, reading, definition]) => ({ word, reading, definition }));

const koLabels = (subtitle) => ({ title: '쓰기 연습', subtitle, name: '이름', date: '날짜' });
const enLabels = (subtitle) => ({ title: 'Writing practice', subtitle, name: 'Name', date: 'Date' });

const samples = [
  { name: 'chinese-tianzige', language: 'zh', format: 'tian', words: chinese, labels: koLabels('중국어 · 단어 6개') },
  { name: 'chinese-mizige', language: 'zh', format: 'mi', words: chinese, labels: koLabels('중국어 · 단어 6개') },
  { name: 'korean-squares', language: 'ko', format: 'squares', words: korean, labels: enLabels('Korean · 6 words') },
  { name: 'english-four-line', language: 'en', format: 'fourLine', words: english, labels: koLabels('영어 · 단어 6개') },
  { name: 'english-ruled', language: 'en', format: 'ruled', words: english, labels: koLabels('영어 · 단어 6개') },
];

const outDir = path.resolve(process.argv[2] || 'worksheet-samples');
fs.mkdirSync(outDir, { recursive: true });
samples.forEach((sample) => {
  const file = path.join(outDir, `${sample.name}.html`);
  fs.writeFileSync(file, buildWorksheetHtml(sample));
  console.log(file);
});
