import { Linking } from 'react-native';
import { openVoiceDownload } from '../modules/tts-voice-check/src';

// The speech engine's own voice downloads; Android's text-to-speech settings
// when the engine has no such page (or the build predates the native check),
// and the phone's settings where there is neither (iPhone).
export const openVoiceDownloads = () => {
    if (openVoiceDownload()) return;
    Promise.resolve()
        .then(() => Linking.sendIntent('com.android.settings.TTS_SETTINGS'))
        .catch(() => {
            Linking.openSettings().catch(() => {});
        });
};
