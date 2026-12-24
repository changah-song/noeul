// The theme last chosen anywhere wins: Profile, the reader's settings sheet,
// the song reader, or another device. Runs the real AppProvider against saved
// settings and a cloud row.
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockStore = {};
const mockCloud = { preferences: null };
const mockUser = { id: 'user-1' };
let mockSignedIn = false;

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key) => mockStore[key] ?? null),
  setItem: jest.fn(async (key, value) => { mockStore[key] = value; }),
}));
jest.mock('../LocalOwnerContext', () => ({
  useLocalOwner: () => ({
    activeOwnerId: mockSignedIn ? 'user-1' : 'guest',
    syncPaused: false,
    syncGeneration: 1,
  }),
}));
jest.mock('../../services/localOwnerCoordinator', () => ({ isCurrentSyncGeneration: () => true }));
jest.mock('../../services/accountSettingsCloudSync', () => ({
  fetchUserAccountSettings: jest.fn(async () => null),
  updateUserAccountSettingsFields: jest.fn(async () => {}),
  upsertUserAccountSettings: jest.fn(async () => {}),
}));
jest.mock('../../services/preferencesCloudSync', () => ({
  getTimestampMs: (value) => (value ? new Date(value).getTime() : 0),
  fetchUserPreferences: jest.fn(async () => mockCloud.preferences),
  updateUserPreferenceFields: jest.fn(async () => {}),
  upsertUserPreferences: jest.fn(async () => {}),
}));
jest.mock('../../services/profilesCloudSync', () => ({
  upsertUserProfile: jest.fn(async () => ({ id: '11111111-1111-4111-8111-111111111111' })),
}));
jest.mock('../../services/userDataSyncQueue', () => ({ requestUserDataSync: jest.fn() }));
jest.mock('../../services/Database', () => ({
  ensureProfileAbilitySeed: jest.fn(async () => {}),
  replaceDefaultProfileId: jest.fn(async () => {}),
}));

const { AppProvider, useAppContext } = require('../AppContext');
const {
  cloudThemeChoice,
  fromCloudReaderSettings,
  isNewerThemeChoice,
  toCloudReaderSettings,
  withAppTheme,
} = require('../../services/themeChoice');
const { fetchUserPreferences } = require('../../services/preferencesCloudSync');

const APP_KEY = '@ff/language-settings';
const OLD = '2026-12-01T00:00:00.000Z';
const NEW = '2026-12-20T00:00:00.000Z';
const NEWEST = '2026-12-22T00:00:00.000Z';

let app;
let trees = [];
const Probe = () => { app = useAppContext(); return null; };

const launch = async ({ signedIn = false } = {}) => {
  mockSignedIn = signedIn;
  await act(async () => {
    trees.push(renderer.create(
      <AppProvider user={signedIn ? mockUser : null}><Probe /></AppProvider>
    ));
  });
};
const quit = async () => {
  await act(async () => { trees.forEach((tree) => tree.unmount()); });
  trees = [];
};
const save = (key, value) => { mockStore[key] = typeof value === 'string' ? value : JSON.stringify(value); };
// What Read.js does with its saved settings when a book opens.
const openBook = () => withAppTheme(JSON.parse(mockStore.readerSettings), app.themeMode);

beforeEach(() => {
  Object.keys(mockStore).forEach((key) => delete mockStore[key]);
  mockCloud.preferences = null;
});
afterEach(quit);

describe('on one device', () => {
  it('keeps a theme picked in Profile when a book is opened after a restart', async () => {
    save(APP_KEY, { themeMode: 'sepia', isDarkMode: false, updatedAt: OLD });
    save('readerSettings', { fontSize: 20, themeMode: 'sepia', isDarkMode: false });
    save('readerSettingsUpdatedAt', OLD);
    await launch();
    await act(async () => { app.setThemeMode('dark'); });
    await quit();
    await launch();

    expect(app.themeMode).toBe('dark');
    expect(openBook()).toEqual({ fontSize: 20, themeMode: 'dark', isDarkMode: true });
    expect(app.themeMode).toBe('dark');
  });

  it('keeps a theme picked in a reader on Home after a restart', async () => {
    save(APP_KEY, { themeMode: 'dark', isDarkMode: true, updatedAt: OLD });
    await launch();
    // Both readers hand the theme to the app.
    await act(async () => { app.setThemeMode('sepia'); });
    await quit();
    await launch();

    expect(app.themeMode).toBe('sepia');
    expect(app.isDarkMode).toBe(false);
  });

  it('takes over a theme saved only with the reader settings', async () => {
    save(APP_KEY, { targetLanguage: 'ko', updatedAt: NEW });
    save('readerSettings', { isDarkMode: true });
    save('readerSettingsUpdatedAt', OLD);
    await launch();

    expect(app.themeMode).toBe('dark');
    expect(app.themeUpdatedAt).toBe(OLD);
  });

  it('does not date a theme when another setting changes', async () => {
    await launch();
    await act(async () => { app.setTargetLanguage('en'); });

    expect(app.themeUpdatedAt).toBeNull();
    expect(JSON.parse(mockStore[APP_KEY]).themeUpdatedAt).toBeNull();
  });
});

describe('with a cloud account', () => {
  const cloudRow = (themeMode, themeUpdatedAt, updatedAt = themeUpdatedAt) => ({
    target_language: 'ko',
    active_profile_id: '11111111-1111-4111-8111-111111111111',
    reader_settings: toCloudReaderSettings({ fontSize: 20 }, { themeMode, themeUpdatedAt }, updatedAt),
    updated_at: updatedAt,
  });
  const local = (themeMode, themeUpdatedAt) => ({
    targetLanguage: 'ko',
    activeProfileId: '11111111-1111-4111-8111-111111111111',
    themeMode,
    isDarkMode: themeMode === 'dark',
    themeUpdatedAt,
    updatedAt: themeUpdatedAt,
  });

  it('ignores an older cloud theme, even in a row written since', async () => {
    save(APP_KEY, local('dark', NEW));
    mockCloud.preferences = cloudRow('sepia', OLD, NEWEST);
    await launch({ signedIn: true });

    expect(fetchUserPreferences).toHaveBeenCalled();
    expect(app.themeMode).toBe('dark');
    // The reader's own merge asks the same question.
    await act(async () => { app.adoptThemeChoice(cloudThemeChoice(mockCloud.preferences)); });
    expect(app.themeMode).toBe('dark');
  });

  it('takes a newer cloud theme, even when this device has newer settings', async () => {
    save(APP_KEY, { ...local('dark', OLD), updatedAt: NEWEST });
    mockCloud.preferences = cloudRow('sepia', NEW);
    await launch({ signedIn: true });

    expect(app.themeMode).toBe('sepia');
    expect(app.themeUpdatedAt).toBe(NEW);
    expect(JSON.parse(mockStore[APP_KEY])).toMatchObject({ themeMode: 'sepia', updatedAt: NEWEST });
  });

  it('takes the cloud theme on a device where none was chosen', async () => {
    mockCloud.preferences = cloudRow('dark', OLD);
    await launch({ signedIn: true });

    expect(app.themeMode).toBe('dark');
  });

  it('keeps the theme when the cloud row holds none', async () => {
    save(APP_KEY, local('dark', OLD));
    mockCloud.preferences = { ...cloudRow('light', NEW), reader_settings: null };
    await launch({ signedIn: true });

    expect(app.themeMode).toBe('dark');
  });

  it('keeps a theme picked while the cloud was being read', async () => {
    save(APP_KEY, local('light', OLD));
    let answer;
    fetchUserPreferences.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    await launch({ signedIn: true });
    await act(async () => { app.setThemeMode('dark'); });
    await act(async () => { answer(cloudRow('sepia', NEW)); });

    expect(app.themeMode).toBe('dark');
  });
});

describe('the cloud reader settings', () => {
  it('keep the fields older builds read, next to the dated theme', () => {
    const value = toCloudReaderSettings(
      { fontSize: 20, themeMode: 'sepia', isDarkMode: false },
      { themeMode: 'dark', themeUpdatedAt: NEW },
      OLD
    );
    expect(value).toEqual({
      fontSize: 20,
      themeMode: 'dark',
      isDarkMode: true,
      themeChoice: { themeMode: 'dark', themeUpdatedAt: NEW },
      updatedAt: OLD,
    });
    expect(fromCloudReaderSettings(value)).toEqual({ fontSize: 20, themeMode: 'dark', isDarkMode: true });
  });

  it('date a theme from a build before this one by the row', () => {
    expect(cloudThemeChoice({ reader_settings: { isDarkMode: true }, updated_at: OLD }))
      .toEqual({ themeMode: 'dark', themeUpdatedAt: OLD });
    // An older build changed the theme and passed the date along untouched.
    expect(cloudThemeChoice({
      reader_settings: {
        themeMode: 'light',
        isDarkMode: false,
        themeChoice: { themeMode: 'dark', themeUpdatedAt: OLD },
        updatedAt: NEW,
      },
    })).toEqual({ themeMode: 'light', themeUpdatedAt: NEW });
  });

  it('never let an unchosen theme beat a chosen one', () => {
    const unchosen = cloudThemeChoice({
      reader_settings: toCloudReaderSettings({}, { themeMode: 'light', themeUpdatedAt: null }, NEWEST),
    });
    expect(isNewerThemeChoice(unchosen, { themeMode: 'dark', themeUpdatedAt: OLD })).toBe(false);
  });
});
