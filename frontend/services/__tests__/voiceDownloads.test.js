jest.mock('../../modules/tts-voice-check/src', () => ({ openVoiceDownload: jest.fn(() => true) }));

const { Alert, Platform } = require('react-native');
const { openVoiceDownload } = require('../../modules/tts-voice-check/src');
const { openVoiceDownloads } = require('../voiceDownloads');

describe('openVoiceDownloads', () => {
  const originalOS = Platform.OS;
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => {
    Platform.OS = originalOS;
    jest.restoreAllMocks();
  });
  const t = (key) => key;

  it('spells out the way to the voices on iPhone', () => {
    Platform.OS = 'ios';
    openVoiceDownloads(t);
    expect(Alert.alert).toHaveBeenCalledWith('read.listenVoiceDownload', 'read.listenVoiceStepsIos');
    expect(openVoiceDownload).not.toHaveBeenCalled();
  });

  it("opens the engine's downloads on Android", () => {
    Platform.OS = 'android';
    openVoiceDownloads(t);
    expect(openVoiceDownload).toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
  });
});
