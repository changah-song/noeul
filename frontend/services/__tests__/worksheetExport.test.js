jest.mock('expo-print', () => ({
  printToFileAsync: jest.fn(async () => ({ uri: 'file:///cache/Print/abc.pdf' })),
  printAsync: jest.fn(async () => {}),
}));
const mockStorage = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key) => mockStorage[key] ?? null),
  setItem: jest.fn(async (key, value) => { mockStorage[key] = value; }),
}));
const mockPlatform = { OS: 'ios' };
jest.mock('react-native', () => ({ Platform: mockPlatform }));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => {}),
}));
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  deleteAsync: jest.fn(async () => {}),
  moveAsync: jest.fn(async () => {}),
  readAsStringAsync: jest.fn(async () => 'JVBERi0='),
  EncodingType: { Base64: 'base64' },
  StorageAccessFramework: {
    getUriForDirectoryInRoot: jest.fn((name) => `content://root/${name}`),
    requestDirectoryPermissionsAsync: jest.fn(async () => ({ granted: true, directoryUri: 'content://tree/Download' })),
    createFileAsync: jest.fn(async (dir, name) => `${dir}/${name}.pdf`),
    writeAsStringAsync: jest.fn(async () => {}),
  },
}));

const Print = require('expo-print');
const Sharing = require('expo-sharing');
const FileSystem = require('expo-file-system/legacy');
const AsyncStorage = require('@react-native-async-storage/async-storage');
const {
  WORKSHEET_FOLDER_KEY,
  printWorksheet,
  saveWorksheetPdf,
  worksheetEntriesFromWords,
  worksheetFileName,
  worksheetHtmlFor,
} = require('../worksheetExport');
const { getWordReading, formatWordReading, romanizeKoreanText } = require('../wordReading');

describe('worksheetEntriesFromWords', () => {
  it('takes the word, its reading and its definition from saved rows', () => {
    expect(worksheetEntriesFromWords([
      { word: '학교', def: 'school', language: 'ko' },
      { word: '学校', def: '학교', ipa: 'xué xiào', language: 'zh' },
      { word: ' ', def: 'nothing' },
    ])).toEqual([
      { word: '학교', reading: 'hak-gyo', definition: 'school' },
      { word: '学校', reading: 'xué xiào', definition: '학교' },
    ]);
  });
});

describe('word readings', () => {
  it('romanizes Korean syllable by syllable when nothing is stored', () => {
    expect(romanizeKoreanText('도서관')).toBe('do-seo-gwan');
    expect(getWordReading({ word: '친구', language: 'ko' })).toBe('chin-gu');
    expect(getWordReading({ word: 'apple', language: 'en' })).toBe('');
  });

  it('wraps English IPA in slashes once', () => {
    expect(formatWordReading('ˈæp.əl', 'en')).toBe('/ˈæp.əl/');
    expect(formatWordReading('/ˈæp.əl/', 'en')).toBe('/ˈæp.əl/');
    expect(formatWordReading('xué xiào', 'zh')).toBe('xué xiào');
  });
});

describe('worksheetFileName', () => {
  it('names the file by language and date', () => {
    expect(worksheetFileName('zh', new Date(2026, 11, 8))).toBe('noeul-worksheet-zh-2026-12-08.pdf');
  });
});

describe('worksheet output', () => {
  const html = worksheetHtmlFor({
    words: [{ word: '学校', def: '학교', ipa: 'xué xiào', language: 'zh' }],
    language: 'zh',
    format: 'mi',
    size: 'large',
    labels: { title: '쓰기 연습' },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockStorage).forEach((key) => delete mockStorage[key]);
    mockPlatform.OS = 'ios';
  });

  it('builds the page from saved rows with the chosen paper and size', () => {
    expect(html).toContain('学校');
    expect(html).toContain('width="20"');
  });

  it('prints on A4 through the system dialog', async () => {
    await printWorksheet(html);
    const options = Print.printAsync.mock.calls[0][0];
    expect(options).toEqual(expect.objectContaining({ html, width: 595, height: 842 }));
    expect(options.margins.left).toBe(40);
  });

  it('iOS: renders a named PDF and opens the share sheet (Save to Files)', async () => {
    const result = await saveWorksheetPdf({ html, language: 'zh', dialogTitle: 'PDF 저장' });
    expect(Print.printToFileAsync.mock.calls[0][0]).toEqual(expect.objectContaining({ width: 595, height: 842 }));
    expect(FileSystem.moveAsync).toHaveBeenCalledWith({
      from: 'file:///cache/Print/abc.pdf',
      to: expect.stringMatching(/^file:\/\/\/cache\/noeul-worksheet-zh-\d{4}-\d{2}-\d{2}\.pdf$/),
    });
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      expect.stringMatching(/noeul-worksheet-zh/),
      { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'PDF 저장' }
    );
    expect(result.status).toBe('shared');
  });

  it('iOS: still shares the PDF when it cannot be renamed, and reports when there is no share sheet', async () => {
    FileSystem.moveAsync.mockRejectedValueOnce(new Error('busy'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await saveWorksheetPdf({ html, language: 'en' });
    expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///cache/Print/abc.pdf', expect.any(Object));
    warn.mockRestore();

    Sharing.isAvailableAsync.mockResolvedValueOnce(false);
    const result = await saveWorksheetPdf({ html, language: 'ko' });
    expect(result.status).toBe('unavailable');
  });

  it('Android: asks for a folder once (Downloads first), writes the PDF there and remembers it', async () => {
    mockPlatform.OS = 'android';
    const SAF = FileSystem.StorageAccessFramework;
    const first = await saveWorksheetPdf({ html, language: 'zh' });
    expect(SAF.requestDirectoryPermissionsAsync).toHaveBeenCalledWith('content://root/Download');
    expect(SAF.createFileAsync).toHaveBeenCalledWith('content://tree/Download', expect.stringMatching(/^noeul-worksheet-zh-/), 'application/pdf');
    expect(SAF.writeAsStringAsync).toHaveBeenCalledWith(expect.any(String), 'JVBERi0=', { encoding: 'base64' });
    expect(first.status).toBe('saved');
    expect(mockStorage[WORKSHEET_FOLDER_KEY]).toBe('content://tree/Download');
    expect(Sharing.shareAsync).not.toHaveBeenCalled();

    SAF.requestDirectoryPermissionsAsync.mockClear();
    const second = await saveWorksheetPdf({ html, language: 'zh' });
    expect(SAF.requestDirectoryPermissionsAsync).not.toHaveBeenCalled();
    expect(second.status).toBe('saved');
  });

  it('Android: a lost folder is asked for again; no folder picked is a cancel', async () => {
    mockPlatform.OS = 'android';
    mockStorage[WORKSHEET_FOLDER_KEY] = 'content://tree/Gone';
    const SAF = FileSystem.StorageAccessFramework;
    SAF.createFileAsync.mockRejectedValueOnce(new Error('no permission'));
    SAF.requestDirectoryPermissionsAsync.mockResolvedValueOnce({ granted: false });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await saveWorksheetPdf({ html, language: 'zh' });
    warn.mockRestore();
    expect(SAF.requestDirectoryPermissionsAsync).toHaveBeenCalled();
    expect(result.status).toBe('cancelled');
  });
});
