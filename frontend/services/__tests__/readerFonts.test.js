import React from 'react';
import renderer, { act } from 'react-test-renderer';

// The font that is downloaded: kept only when it is the exact file, and drawn
// by the page once it is here. And what a stored choice may be.

const mockFiles = {};
const mockNet = { bytes: 13949472, md5: '734a72455ddd15340f625151a79d2bdd', status: 200 };
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  cacheDirectory: 'file:///cache/',
  getInfoAsync: jest.fn(async (path) => (mockFiles[path] ? { exists: true, ...mockFiles[path] } : { exists: false })),
  deleteAsync: jest.fn(async (path) => { delete mockFiles[path]; }),
  moveAsync: jest.fn(async ({ from, to }) => { mockFiles[to] = mockFiles[from]; delete mockFiles[from]; }),
  createDownloadResumable: jest.fn((url, path) => ({
    downloadAsync: async () => {
      mockFiles[path] = { size: mockNet.bytes, md5: mockNet.md5 };
      return { uri: path, status: mockNet.status };
    },
  })),
}));
jest.mock('expo-asset', () => ({
  Asset: { fromModule: () => ({ downloadAsync: async () => ({ localUri: 'file:///cache/font.ttf' }) }) },
}));

const show = async (fonts, readerFonts, language) => {
  const seen = { spec: undefined };
  const Probe = () => {
    seen.spec = fonts.useReaderFont(readerFonts, language);
    return null;
  };
  await act(async () => { renderer.create(<Probe />); });
  return seen;
};

describe('reader fonts', () => {
  const fonts = require('../readerFonts');

  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('drops stored choices that are not a font of that language', () => {
    expect(fonts.normalizeReaderFonts({ ko: 'gowun', zh: 'gowun', fr: 'serif', en: 4 })).toEqual({ ko: 'gowun' });
    expect(fonts.normalizeReaderFonts('junk')).toEqual({});
    expect(fonts.readerFontId({ ko: 'wenkai' }, 'ko')).toBe('serif');
  });

  it('gives the page nothing for the default and the files of a picked font', async () => {
    expect((await show(fonts, {}, 'ko')).spec).toBeNull();
    expect((await show(fonts, { zh: 'sans' }, 'zh')).spec).toEqual({ id: 'sans' });
    expect((await show(fonts, { ko: 'nanum' }, 'ko')).spec)
      .toEqual({ id: 'nanum', regular: 'file:///cache/font.ttf', bold: 'file:///cache/font.ttf' });
  });

  it('keeps a download only when it is the exact file, then draws with it', async () => {
    const seen = await show(fonts, { zh: 'wenkai' }, 'zh');
    expect(seen.spec).toBeNull();

    mockNet.md5 = 'something else';
    await act(async () => { expect(await fonts.downloadReaderFont('zh', 'wenkai')).toBe(false); });
    expect(mockFiles).toEqual({});
    expect(seen.spec).toBeNull();

    mockNet.md5 = '734a72455ddd15340f625151a79d2bdd';
    await act(async () => { expect(await fonts.downloadReaderFont('zh', 'wenkai')).toBe(true); });
    expect(seen.spec).toEqual({ id: 'wenkai', regular: 'file:///docs/LXGWWenKaiLite-Regular-1.530.ttf' });
  });
});
