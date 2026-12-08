jest.mock('expo-print', () => ({
  printToFileAsync: jest.fn(async () => ({ uri: 'file:///cache/Print/abc.pdf' })),
}));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => {}),
}));
jest.mock('../pronunciationAudio', () => ({ speakWithDeviceVoice: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  deleteAsync: jest.fn(async () => {}),
  moveAsync: jest.fn(async () => {}),
}));

const Print = require('expo-print');
const Sharing = require('expo-sharing');
const FileSystem = require('expo-file-system/legacy');
const {
  exportWorksheet,
  worksheetEntriesFromWords,
  worksheetFileName,
} = require('../worksheetExport');
const { getWordReading, formatWordReading, romanizeKoreanText } = require('../wordReading');
const { speechLocaleFor } = require('../wordSpeech');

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

  it('speaks each language with its own voice', () => {
    expect(speechLocaleFor('ko')).toBe('ko-KR');
    expect(speechLocaleFor('zh', 'zh-Hans')).toBe('zh-CN');
    expect(speechLocaleFor('zh', 'zh-Hant')).toBe('zh-TW');
    expect(speechLocaleFor('en')).toBe('en-US');
  });
});

describe('worksheetFileName', () => {
  it('names the file by language and date', () => {
    expect(worksheetFileName('zh', new Date(2026, 11, 8))).toBe('noeul-worksheet-zh-2026-12-08.pdf');
  });
});

describe('exportWorksheet', () => {
  beforeEach(() => jest.clearAllMocks());

  it('prints an A4 PDF, gives it a readable name and opens the share sheet', async () => {
    const result = await exportWorksheet({
      words: [{ word: '学校', def: '학교', ipa: 'xué xiào', language: 'zh' }],
      language: 'zh',
      format: 'mi',
      labels: { title: '쓰기 연습' },
      dialogTitle: '학습지 인쇄',
    });

    const options = Print.printToFileAsync.mock.calls[0][0];
    expect(options.width).toBe(595);
    expect(options.height).toBe(842);
    expect(options.margins.left).toBe(40);
    expect(options.html).toContain('学校');
    expect(FileSystem.moveAsync).toHaveBeenCalledWith({
      from: 'file:///cache/Print/abc.pdf',
      to: expect.stringMatching(/^file:\/\/\/cache\/noeul-worksheet-zh-\d{4}-\d{2}-\d{2}\.pdf$/),
    });
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      expect.stringMatching(/noeul-worksheet-zh/),
      { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: '학습지 인쇄' }
    );
    expect(result.status).toBe('shared');
  });

  it('still shares the PDF when it cannot be renamed', async () => {
    FileSystem.moveAsync.mockRejectedValueOnce(new Error('busy'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await exportWorksheet({ words: [{ word: 'apple', def: '사과', language: 'en' }], language: 'en' });
    expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///cache/Print/abc.pdf', expect.any(Object));
    warn.mockRestore();
  });

  it('reports the file when the phone has no share sheet', async () => {
    Sharing.isAvailableAsync.mockResolvedValueOnce(false);
    const result = await exportWorksheet({ words: [{ word: '말', def: 'horse', language: 'ko' }], language: 'ko' });
    expect(result.status).toBe('saved');
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });
});
