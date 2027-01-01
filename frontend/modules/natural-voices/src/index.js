import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

// Android only for now, and missing in builds made before it: listening then
// uses the phone's own voices.
export default Platform.OS === 'android' ? requireOptionalNativeModule('NaturalVoices') : null;
