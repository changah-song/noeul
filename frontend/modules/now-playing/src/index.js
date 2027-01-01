import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

// The song another app is playing (Android only, see NowPlayingModule.kt).
// Null on iPhone, in tests and on a build that predates it.
export default Platform.OS === 'android'
    ? requireOptionalNativeModule('NoeulNowPlaying')
    : null;
