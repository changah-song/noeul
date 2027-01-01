import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

// Android only (an iPhone has no notification that stays), and missing in
// builds made before it: null then, and the setting isn't offered.
export default Platform.OS === 'android'
    ? requireOptionalNativeModule('SavedWordsNotification')
    : null;
