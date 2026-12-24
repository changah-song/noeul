/**
 * On a new install, startup asks whether an owner has local data before
 * anything else has touched the database. Real in-memory SQLite, with no
 * tables yet (see test/mocks/expoSqliteMock.js).
 */

jest.mock('../hanjaDatabase', () => ({
  initializeHanjaDatabase: jest.fn().mockResolvedValue(undefined),
}));

const load = () => {
  jest.resetModules();
  return {
    Database: require('../Database'),
    ...require('../localUserData'),
  };
};

describe('hasLocalUserData on a database with no tables', () => {
  let errorLog;
  let warnLog;

  beforeEach(() => {
    errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
    warnLog = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    errorLog.mockRestore();
    warnLog.mockRestore();
  });

  it('creates the tables first and finds nothing, without an error', async () => {
    const { hasLocalUserData } = load();

    await expect(hasLocalUserData('anonymous-user')).resolves.toBe(false);
    await expect(hasLocalUserData('guest')).resolves.toBe(false);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('still answers from the tables when preparing them fails', async () => {
    const { Database } = load();
    await Database.initAllTables();
    jest.resetModules();
    jest.doMock('../Database', () => ({
      ...Database,
      initAllTables: () => Promise.reject(new Error('disk full')),
    }));
    const again = require('../localUserData');

    await expect(again.hasLocalUserData('guest')).resolves.toBe(false);
    expect(warnLog).toHaveBeenCalledWith(expect.stringContaining('Could not prepare'), 'disk full');
    jest.dontMock('../Database');
  });
});
