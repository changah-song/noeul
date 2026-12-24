import { getBookLicense } from '../bookLicense';

const PORRIDGE = '6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0009';
const LITTLE_RED_HEN = '6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0004';

test('names the licence of a Creative Commons book', () => {
  expect(getBookLicense({ attributionCategory: '기증저작물, CC BY 4.0' })).toBe('CC BY 4.0');
  expect(getBookLicense({ attributionCategory: 'CC BY-SA 4.0' })).toBe('CC BY-SA 4.0');
});

test('finds it by id for an English library book, which carries none', () => {
  expect(getBookLicense({ publicLibraryId: PORRIDGE, attributionCategory: null })).toBe('CC BY 4.0');
});

test('public domain books have none', () => {
  expect(getBookLicense({ attributionCategory: 'Public domain (PD-old-70)' })).toBeNull();
  expect(getBookLicense({ publicLibraryId: LITTLE_RED_HEN })).toBeNull();
  expect(getBookLicense(null)).toBeNull();
});
