import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

// Android only, and missing in builds made before it: callers then fall back
// to the share sheet.
const NativeSaveToDownloads = Platform.OS === 'android'
    ? requireOptionalNativeModule('SaveToDownloads')
    : null;

export const canSaveToDownloads = () => Boolean(NativeSaveToDownloads);

// Copies the file at `fileUri` (file://, in the app's cache) into Downloads.
// Resolves to the name it was saved under, or null when this phone can't.
export const saveToDownloads = async (fileUri, displayName, mimeType = 'application/pdf') => {
    if (!NativeSaveToDownloads) return null;
    return NativeSaveToDownloads.saveAsync(fileUri, displayName, mimeType);
};

export default {
    canSaveToDownloads,
    saveToDownloads,
};
