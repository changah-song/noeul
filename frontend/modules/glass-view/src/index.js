import { Platform } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

// The native glass (see GlassView.swift and GlassView.kt), or null on a build
// that predates it, in tests and on the web: components/ui/Glass.js then
// draws a plain view.
const view = (name) => {
    try {
        return requireOptionalNativeModule(name) ? requireNativeViewManager(name) : null;
    } catch {
        return null;
    }
};

export const NativeGlassView = view('NoeulGlass');
// iOS glass looks through to whatever is behind it; Android's has to be told.
export const NativeGlassTarget = Platform.OS === 'android' ? view('NoeulGlassTarget') : null;
// Drains the colour of what is inside it (see FadedView.kt and
// FadedViewModule.swift), or null where there is none.
export const NativeFadedView = view('NoeulFaded');
