import { requireOptionalNativeModule } from 'expo-modules-core';

// Keep the screen on while something long runs in front of the reader.
// expo-keep-awake's native side ships with `expo` itself; its JS package is
// nested there and can't be imported, so this asks the module directly.
const nativeModule = requireOptionalNativeModule?.('ExpoKeepAwake') ?? null;

export const keepAwake = async (tag, on) => {
  try {
    await (on ? nativeModule?.activate(tag) : nativeModule?.deactivate(tag));
  } catch {
    // The screen may then go dark; the work itself is not affected.
  }
};
