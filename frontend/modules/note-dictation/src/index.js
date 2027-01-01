import { PermissionsAndroid, Platform } from 'react-native';
import { EventEmitter, requireOptionalNativeModule } from 'expo-modules-core';

// The phone's speech recogniser, or null on a build that predates it, in
// tests and on the web: the note editor then shows no microphone.
let native = null;
try {
    native = requireOptionalNativeModule('NoteDictation');
} catch {
    native = null;
}
const emitter = native ? new EventEmitter(native) : null;

export const canDictate = () => {
    try {
        return Boolean(native?.isAvailable());
    } catch {
        return false;
    }
};

// Asks the first time; resolves whether the app may listen.
export const requestDictationPermission = async () => {
    if (!native) return false;
    try {
        if (Platform.OS !== 'android') return await native.requestPermission();
        const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
        if (await PermissionsAndroid.check(permission)) return true;
        return (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
        return false;
    }
};

export const startDictation = (locale) => native.start(locale);
export const stopDictation = () => native?.stop();
export const cancelDictation = () => native?.cancel();

// See NoteDictationModule.kt for the events.
export const onDictation = (listener) => emitter?.addListener('onDictation', listener) ?? { remove() {} };
