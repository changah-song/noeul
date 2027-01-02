import fs from 'fs';
import path from 'path';

// The prints on the daily classics' covers: every picture the server names for
// an episode is in the app, with its source written down.
const folder = path.join(__dirname, '../../assets/data/classics-art');
const named = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../backend/data/classics/pictures.json'), 'utf8'));
const art = require('../../assets/data/classics-art').default;

it('has every print the episodes use, and nothing else', () => {
  const used = [...new Set(Object.values(named).flat())].sort();
  const files = fs.readdirSync(folder).filter((file) => file.endsWith('.jpg')).map((file) => file.replace('.jpg', '')).sort();
  expect(Object.keys(art).sort()).toEqual(used);
  expect(files).toEqual(used);
});

it('has a cover for every classic to pick', () => {
  const books = path.join(__dirname, '../../assets/data/classic-books');
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../backend/data/classics/catalog.json'), 'utf8'));
  const sources = fs.readFileSync(path.join(books, 'SOURCES.md'), 'utf8');
  const covers = require('../../assets/data/classic-books').default;
  expect(Object.keys(covers).sort()).toEqual(catalog.map((book) => book.id).sort());
  catalog.forEach((book) => {
    expect(sources).toContain(`| ${book.id} |`);
    expect(Object.keys(book.blurbs).sort()).toEqual(Object.keys(book.titles).sort());
  });
});

it('says where each one comes from', () => {
  const sources = fs.readFileSync(path.join(folder, 'SOURCES.md'), 'utf8');
  Object.keys(art).forEach((key) => expect(sources).toContain(`| ${key} |`));
});
