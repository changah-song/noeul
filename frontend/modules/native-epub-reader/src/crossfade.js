import { requireOptionalNativeModule } from 'expo-modules-core';

const NativeModule = requireOptionalNativeModule('NativeEpubReader');

// See services/crossfade.js. Both do nothing on a build that predates them.
export const beginNativeCrossfade = () => {
    try {
        return Boolean(NativeModule?.beginCrossfade?.());
    } catch {
        return false;
    }
};

// Resolves when the fade begins.
export const finishNativeCrossfade = async (durationMs) => {
    try {
        await NativeModule?.finishCrossfade?.(durationMs);
    } catch {
        // The native side also ends it by itself after a moment.
    }
};
