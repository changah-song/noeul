import { Alert, Linking, Platform } from 'react-native';
import { openVoiceDownload } from '../modules/tts-voice-check/src';

// The speech engine's own voice downloads; Android's text-to-speech settings
// when the engine has no such page (or the build predates the native check).
// iOS lets no app open its voices page (Linking.openSettings goes to this
// app's own settings), so there the way to it is spelled out. `t` translates.
export const openVoiceDownloads = (t) => {
    if (Platform.OS === 'ios') {
        Alert.alert(t('read.listenVoiceDownload'), t('read.listenVoiceStepsIos'));
        return;
    }
    if (openVoiceDownload()) return;
    Promise.resolve()
        .then(() => Linking.sendIntent('com.android.settings.TTS_SETTINGS'))
        .catch(() => {
            Linking.openSettings().catch(() => {});
        });
};
