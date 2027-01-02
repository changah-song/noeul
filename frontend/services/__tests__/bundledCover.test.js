jest.mock('../supabase', () => ({ supabase: {} }));
jest.mock('expo-asset', () => ({ Asset: { fromModule: jest.fn() } }));

import { readFileSync } from 'fs';
import { join } from 'path';

import { Asset } from 'expo-asset';

import { PUBLIC_DOMAIN_COVERS } from '../../assets/data/public-domain/bookCovers';
import { LIBRARY_META } from '../../assets/data/public-domain/libraryMeta';
import { bundledCoverToShow, coverFileUri } from '../publicLibraryService';

const PETER_RABBIT = '2ea64ae3-c4c3-4ed3-bed6-42b7e0961895';
const CHRISTMAS_CAROL = 'c823f7be-3337-48c6-b6e8-ef27cf401f29';
const FILE_COVER = 'file:///docs/book-covers/abc.jpg';

test('a book not downloaded yet shows the bundled cover', () => {
  [PETER_RABBIT, CHRISTMAS_CAROL].forEach((publicLibraryId) => {
    expect(bundledCoverToShow({ publicLibraryId })).toBe(LIBRARY_META[publicLibraryId].cover);
  });
});

test('an easy book keeps our cover after the download', () => {
  expect(bundledCoverToShow({
    publicLibraryId: PETER_RABBIT, cover: FILE_COVER, originalCover: FILE_COVER,
  })).toBe(LIBRARY_META[PETER_RABBIT].cover);
});

test('a classic shows the cover in its file', () => {
  expect(bundledCoverToShow({
    publicLibraryId: CHRISTMAS_CAROL, cover: FILE_COVER, originalCover: FILE_COVER,
  })).toBeNull();
});

test('a cover the reader picked wins', () => {
  expect(bundledCoverToShow({
    publicLibraryId: PETER_RABBIT, cover: 'file:///docs/mine.jpg', originalCover: FILE_COVER,
  })).toBeNull();
});

test('a free book shows our cover until the reader picks one', () => {
  const { picture } = PUBLIC_DOMAIN_COVERS.wings;
  expect(bundledCoverToShow({ publicDomainId: 'wings', cover: null })).toBe(picture);
  expect(bundledCoverToShow({ id: 'public-domain-wings' })).toBe(picture);
  expect(bundledCoverToShow({ publicDomainId: 'wings', cover: 'file:///docs/mine.jpg' })).toBeNull();
});

test('every free book in the app has a cover of ours', () => {
  const catalog = readFileSync(join(__dirname, '../../assets/data/public-domain/catalog.js'), 'utf8');
  const ids = [...catalog.matchAll(/^ {4}id: '([^']+)'/gm)].map((match) => match[1]);
  expect(ids.length).toBeGreaterThan(30);
  expect(ids.filter((id) => !PUBLIC_DOMAIN_COVERS[id])).toEqual([]);
});

test('a book from outside the library has none', () => {
  expect(bundledCoverToShow({ cover: FILE_COVER, originalCover: FILE_COVER })).toBeNull();
  expect(bundledCoverToShow(null)).toBeNull();
});

test('all 23 easy children’s books have a cover of ours', () => {
  expect(Object.values(LIBRARY_META).filter((meta) => meta.replacesFileCover)).toHaveLength(23);
});

test('the lock screen gets our cover as a file', async () => {
  const asset = { localUri: null, downloadAsync: jest.fn(async () => { asset.localUri = 'file:///cache/ours.jpg'; }) };
  Asset.fromModule.mockReturnValue(asset);
  await expect(coverFileUri({
    publicLibraryId: PETER_RABBIT, cover: FILE_COVER, originalCover: FILE_COVER,
  })).resolves.toBe('file:///cache/ours.jpg');
  expect(Asset.fromModule).toHaveBeenCalledWith(LIBRARY_META[PETER_RABBIT].cover);
});

test('the lock screen gets any other book’s own cover', async () => {
  await expect(coverFileUri({ cover: FILE_COVER })).resolves.toBe(FILE_COVER);
  await expect(coverFileUri(null)).resolves.toBe('');
});
