const mockModule = {
  supportedEngines: jest.fn(() => ['neutts', 'phonon']),
  isInstalled: jest.fn(() => false),
  install: jest.fn(async () => {}),
  remove: jest.fn(async () => {}),
  speak: jest.fn(),
  stop: jest.fn(),
  addListener: jest.fn(),
};
let mockDownload;
jest.mock('../../modules/natural-voices/src', () => ({ __esModule: true, default: mockModule }));
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  createDownloadResumable: jest.fn((...args) => mockDownload(...args)),
  deleteAsync: jest.fn(async () => {}),
}));

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

// A fresh module each time: it remembers packs and downloads.
const load = () => {
  let service;
  jest.isolateModules(() => {
    jest.doMock('react', () => React);
    service = require('../naturalVoices');
  });
  return service;
};
const show = (service, locale) => {
  const seen = {};
  const Probe = () => { seen.pack = service.useNaturalVoices(locale); return null; };
  act(() => { TestRenderer.create(<Probe />); });
  return seen;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockModule.supportedEngines.mockReturnValue(['neutts', 'phonon']);
  mockModule.isInstalled.mockReturnValue(false);
  mockModule.install.mockResolvedValue();
  mockDownload = (url, target) => ({ downloadAsync: async () => ({ uri: target, status: 200 }), cancelAsync: async () => {} });
});

describe('naturalVoiceFor', () => {
  it('is null until the voices are downloaded', () => {
    expect(load().naturalVoiceFor(null, 'ko-KR')).toBeNull();
  });

  it('reads with the first voice unless another was chosen', () => {
    mockModule.isInstalled.mockReturnValue(true);
    const { naturalVoiceFor, PHONE_VOICE } = load();
    expect(naturalVoiceFor(null, 'ko-KR')).toMatchObject({ engine: 'neutts', name: 'junho', language: 'ko' });
    expect(naturalVoiceFor('natural:neutts:lin', 'zh-CN').name).toBe('lin');
    expect(naturalVoiceFor('natural:phonon:Gone', 'en-US').name).toBe('Hugh');
    expect(naturalVoiceFor(PHONE_VOICE, 'ko-KR')).toBeNull();
    expect(naturalVoiceFor('ko-KR-SMTf00', 'ko-KR')).toBeNull();
    expect(naturalVoiceFor(null, 'fr-FR')).toBeNull();
  });

  it('leaves out an engine the phone cannot run', () => {
    mockModule.isInstalled.mockReturnValue(true);
    mockModule.supportedEngines.mockReturnValue(['neutts']);
    const service = load();
    expect(service.naturalVoiceFor(null, 'en-US')).toBeNull();
    expect(show(service, 'en-US').pack).toBeNull();
  });
});

describe('downloading', () => {
  it('installs the pack, and one pack serves Korean and Chinese', async () => {
    const service = load();
    const seen = show(service, 'ko-KR');
    expect(seen.pack.status).toBe('missing');
    expect(service.naturalVoicesMissing('zh-CN')).toBe(true);
    await act(async () => { expect(await seen.pack.download()).toBe(true); });
    expect(mockModule.install).toHaveBeenCalledWith('neutts', 'neutts-1', 'file:///cache/neutts-1.zip', expect.stringMatching(/^[0-9a-f]{64}$/));
    expect(seen.pack.status).toBe('ready');
    expect(service.naturalVoiceFor(null, 'zh-CN').name).toBe('jun');
    expect(service.naturalVoicesMissing('en-US')).toBe(true);
  });

  it.each([
    ['a page that is not there', () => { mockDownload = () => ({ downloadAsync: async () => ({ uri: 'x', status: 404 }) }); }],
    ['a lost connection', () => { mockDownload = () => ({ downloadAsync: async () => { throw new Error('offline'); } }); }],
    ['a damaged file', () => { mockModule.install.mockRejectedValue(new Error('damaged')); }],
  ])('can be tried again after %s', async (_, arrange) => {
    arrange();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const seen = show(load(), 'en-US');
    await act(async () => { expect(await seen.pack.download()).toBe(false); });
    expect(seen.pack.status).toBe('failed');
    warn.mockRestore();
  });

  it('goes back to the offer when cancelled', async () => {
    let stop;
    mockDownload = () => ({
      downloadAsync: () => new Promise((resolve) => { stop = () => resolve(undefined); }),
      cancelAsync: async () => stop(),
    });
    const seen = show(load(), 'en-US');
    await act(async () => {
      const done = seen.pack.download();
      await seen.pack.cancel();
      expect(await done).toBe(false);
    });
    expect(seen.pack.status).toBe('missing');
    expect(mockModule.install).not.toHaveBeenCalled();
  });
});

describe('speakNatural', () => {
  it('passes on words of the current sentence only', async () => {
    mockModule.isInstalled.mockReturnValue(true);
    let finish;
    mockModule.speak.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const { speakNatural, naturalVoiceFor } = load();
    const onProgress = jest.fn();
    const done = speakNatural('Oh dear.', { voice: naturalVoiceFor(null, 'en-US'), rate: 1.2, onProgress });
    const speech = mockModule.speak.mock.calls[0][0];
    expect(speech).toMatchObject({ engine: 'phonon', pack: 'phonon-1', voice: 'Hugh', rate: 1.2 });
    expect(speech.pieces[0].words).toHaveLength(2);
    const [, hear] = mockModule.addListener.mock.calls[0];
    hear({ id: speech.id, start: 3, end: 8 });
    hear({ id: speech.id - 1, start: 0, end: 2 });
    expect(onProgress.mock.calls).toEqual([[{ start: 3, end: 8 }]]);
    finish({ outcome: 'finish', at: 0 });
    expect(await done).toEqual({ outcome: 'finish', at: 0 });
  });

  it('cancels at once when stopped', async () => {
    mockModule.isInstalled.mockReturnValue(true);
    mockModule.speak.mockImplementation(() => new Promise(() => {}));
    const { speakNatural, stopNatural, naturalVoiceFor } = load();
    const done = speakNatural('Oh dear.', { voice: naturalVoiceFor(null, 'en-US') });
    stopNatural();
    expect(await done).toMatchObject({ outcome: 'cancel' });
    expect(mockModule.stop).toHaveBeenCalled();
  });
});
