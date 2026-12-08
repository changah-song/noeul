import { normalizeBookLanguage } from '../constants/languages';
import { getRuntimeChineseScript } from './interfaceLanguage';
import { speakWithDeviceVoice } from './pronunciationAudio';

// The phone's own voice for a saved word, in the word's language. Works
// offline as long as the voice is installed.

export const speechLocaleFor = (language, chineseScript = getRuntimeChineseScript()) => {
  const lang = normalizeBookLanguage(language ?? 'ko');
  if (lang === 'zh') {
    return chineseScript === 'zh-Hant' ? 'zh-TW' : 'zh-CN';
  }
  if (lang === 'en') {
    return 'en-US';
  }
  return 'ko-KR';
};

// 'tts' once the phone starts speaking, 'unavailable' when it has no voice.
export const speakSavedWord = async (text, language) => {
  const result = await speakWithDeviceVoice(text, speechLocaleFor(language));
  return result === false ? 'unavailable' : 'tts';
};
