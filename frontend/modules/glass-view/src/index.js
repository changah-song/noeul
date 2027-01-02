import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

// Drains the colour of what is inside it (see FadedView.kt and
// FadedViewModule.swift), or null on a build that predates it, in tests and on
// the web. The module's glass is gone; its name is not, so installed projects
// keep linking it.
const view = (name) => {
    try {
        return requireOptionalNativeModule(name) ? requireNativeViewManager(name) : null;
    } catch {
        return null;
    }
};

export const NativeFadedView = view('NoeulFaded');
