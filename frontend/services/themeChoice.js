// One theme for the whole app, and the last choice wins wherever it was made
// (Profile, the reader's settings sheet, the song reader, another device).
//
// The app's own settings (contexts/AppContext.js) are the only place this
// device reads the theme from. The book reader's settings carry a copy, because
// its cloud row (`reader_settings`) is how the theme reaches other devices, but
// they are never read back over the app's theme.
//
// A theme is dated on its own (`themeUpdatedAt`): the dates on the settings
// around it move when a font size or a language changes, which says nothing
// about the theme. No date means it is the default, never chosen.
import { resolveThemeMode } from '../theme/tokens';

const toMs = (value) => {
    const ms = value ? new Date(value).getTime() : 0;
    return Number.isFinite(ms) ? ms : 0;
};

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Both older and newer field names; null when the settings hold no theme. */
const themeModeIn = (settings) => {
    if (!isObject(settings)) return null;
    const storedDark = settings.isDarkMode ?? settings.is_dark_mode ?? settings.darkMode ?? settings.dark_mode;
    return resolveThemeMode({
        themeMode: settings.themeMode ?? settings.theme_mode,
        isDarkMode: typeof storedDark === 'boolean' ? storedDark : undefined,
    }, null);
};

/** Whether `candidate` was chosen after `current`. A tie keeps the current one. */
export const isNewerThemeChoice = (candidate, current) => (
    Boolean(candidate) && toMs(candidate.themeUpdatedAt) > toMs(current?.themeUpdatedAt)
);

/**
 * The theme this device starts with, from the app's saved settings.
 *
 * Settings saved before themes were dated use the date of the settings
 * themselves. If the app never saved a theme, one saved with the reader's
 * settings is taken over; a light one there is the default, not a choice.
 */
export const loadThemeChoice = (appSettings, readerSettings, readerUpdatedAt) => {
    const appMode = themeModeIn(appSettings);
    if (appMode) {
        return {
            themeMode: appMode,
            themeUpdatedAt: 'themeUpdatedAt' in appSettings
                ? appSettings.themeUpdatedAt
                : (appSettings.updatedAt ?? appSettings.updated_at ?? null),
        };
    }
    const readerMode = themeModeIn(readerSettings) ?? 'light';
    return {
        themeMode: readerMode,
        themeUpdatedAt: readerMode === 'light' ? null : (readerUpdatedAt ?? null),
    };
};

/** The theme in a cloud preferences row, or null when it holds none. */
export const cloudThemeChoice = (preferences) => {
    const readerSettings = preferences?.reader_settings;
    const themeMode = themeModeIn(readerSettings);
    if (!themeMode) return null;

    // An older build passes `themeChoice` along untouched when it changes the
    // theme. The two then disagree, and the row's own date is the right one.
    const { themeChoice } = readerSettings;
    return {
        themeMode,
        themeUpdatedAt: isObject(themeChoice) && themeChoice.themeMode === themeMode
            ? (themeChoice.themeUpdatedAt ?? null)
            : (readerSettings.updatedAt ?? readerSettings.updated_at ?? preferences.updated_at ?? null),
    };
};

/** Reader settings with the app's theme copied in, as builds before this read it. */
export const withAppTheme = (readerSettings, themeMode) => ({
    ...readerSettings,
    themeMode,
    isDarkMode: themeMode === 'dark',
});

/** The `reader_settings` cloud value: the reader's settings and the app's dated theme. */
export const toCloudReaderSettings = (readerSettings, choice, updatedAt) => ({
    ...withAppTheme(readerSettings, choice.themeMode),
    themeChoice: {
        themeMode: choice.themeMode,
        themeUpdatedAt: choice.themeUpdatedAt ?? null,
    },
    updatedAt,
});

/** Reader settings out of a cloud row, without what only the cloud value needs. */
export const fromCloudReaderSettings = (cloudReaderSettings) => {
    const settings = { ...cloudReaderSettings };
    delete settings.themeChoice;
    delete settings.updatedAt;
    delete settings.updated_at;
    return settings;
};
