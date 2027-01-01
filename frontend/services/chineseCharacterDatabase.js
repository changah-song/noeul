import * as SQLite from './legacySqlite';
import * as FileSystem from 'expo-file-system/legacy';
import { Asset } from 'expo-asset';
import AsyncStorage from '@react-native-async-storage/async-storage';

const ZH_CHARACTER_DB_NAME = 'zh_characters.db';
const ZH_CHARACTER_DB_ASSET = require('../assets/data/zh_characters.db');
const ZH_CHARACTER_DB_MANIFEST = require('../assets/data/zh_characters_manifest.json');
const ZH_CHARACTER_DB_VERSION_KEY = '@ff/zh-character-db-version';

const SQLITE_DIR = `${FileSystem.documentDirectory}SQLite`;
const ZH_CHARACTER_DB_PATH = `${SQLITE_DIR}/${ZH_CHARACTER_DB_NAME}`;

let zhCharacterDb = null;
let initializationPromise = null;

const normalizeString = (value) => (value == null ? '' : String(value).trim());

const getManifestVersion = () => (
  normalizeString(ZH_CHARACTER_DB_MANIFEST?.content_version) ||
  [
    normalizeString(ZH_CHARACTER_DB_MANIFEST?.generated_at),
    normalizeString(ZH_CHARACTER_DB_MANIFEST?.database_size_bytes),
  ].filter(Boolean).join(':') ||
  'unknown'
);

const ensureSqliteDirectory = async () => {
  if (!FileSystem.documentDirectory) {
    throw new Error('FileSystem.documentDirectory is unavailable');
  }

  const directoryInfo = await FileSystem.getInfoAsync(SQLITE_DIR);
  if (!directoryInfo.exists) {
    await FileSystem.makeDirectoryAsync(SQLITE_DIR, { intermediates: true });
  }
};

const copyBundledDatabaseIfNeeded = async () => {
  await ensureSqliteDirectory();

  const currentVersion = getManifestVersion();
  const [dbInfo, storedVersion] = await Promise.all([
    FileSystem.getInfoAsync(ZH_CHARACTER_DB_PATH),
    AsyncStorage.getItem(ZH_CHARACTER_DB_VERSION_KEY),
  ]);

  if (dbInfo.exists && storedVersion === currentVersion) {
    return;
  }

  const asset = Asset.fromModule(ZH_CHARACTER_DB_ASSET);
  await asset.downloadAsync();

  const sourceUri = asset.localUri || asset.uri;
  if (!sourceUri) {
    throw new Error('Bundled Chinese character database asset has no readable URI');
  }

  if (dbInfo.exists) {
    await FileSystem.deleteAsync(ZH_CHARACTER_DB_PATH, { idempotent: true });
  }

  await FileSystem.copyAsync({
    from: sourceUri,
    to: ZH_CHARACTER_DB_PATH,
  });
  await AsyncStorage.setItem(ZH_CHARACTER_DB_VERSION_KEY, currentVersion);
};

const openChineseCharacterDatabase = () => {
  if (!zhCharacterDb) {
    zhCharacterDb = SQLite.openDatabase(ZH_CHARACTER_DB_NAME);
  }
  return zhCharacterDb;
};

export const initializeChineseCharacterDatabase = async () => {
  if (initializationPromise) {
    return initializationPromise;
  }

  initializationPromise = (async () => {
    await copyBundledDatabaseIfNeeded();
    openChineseCharacterDatabase();
    return getChineseCharacterDatabaseStats();
  })().catch((error) => {
    zhCharacterDb = null;
    initializationPromise = null;
    console.error('[ChineseCharacterDatabase] initialization failed:', error);
    throw error;
  });

  return initializationPromise;
};

const ensureInitialized = async () => {
  if (zhCharacterDb) {
    return zhCharacterDb;
  }
  await initializeChineseCharacterDatabase();
  return zhCharacterDb;
};

const executeSql = async (sql, params = []) => {
  const db = await ensureInitialized();

  return new Promise((resolve, reject) => {
    db.transaction(tx => {
      tx.executeSql(
        sql,
        params,
        (_, result) => resolve(result.rows?._array || []),
        (_, error) => {
          reject(error);
          return false;
        }
      );
    });
  });
};

const placeholdersFor = (values) => values.map(() => '?').join(',');

/** Each character's parts and ease (see backend/scripts/build_zh_families.py). */
export const getZhCharacterRows = (characters) => executeSql(
  `SELECT character, definition, meaning_part, meaning_part_name, sound_part, story, scripts
   FROM zh_characters WHERE character IN (${placeholdersFor(characters)})`,
  characters
);

/** Every reading of each character, the most common first: 行 xíng, háng. */
export const getZhReadingRows = (characters) => executeSql(
  `SELECT character, pinyin, meaning FROM zh_readings
   WHERE character IN (${placeholdersFor(characters)}) ORDER BY character, position`,
  characters
);

/** The graded and common words written with a character, easiest first. */
export const getZhFamilyRows = (character) => executeSql(
  `SELECT w.word, w.traditional, w.pinyin, w.definition, w.difficulty
   FROM zh_word_characters wc JOIN zh_words w ON w.id = wc.word_id
   WHERE wc.character = ? ORDER BY w.difficulty, w.id`,
  [normalizeString(character)]
);

/** The pinyin of a listed word, or ''. */
export const getZhWordPinyin = async (word) => {
  const rows = await executeSql(
    'SELECT pinyin FROM zh_words WHERE word = ? OR traditional = ? LIMIT 1',
    [word, word]
  );
  return normalizeString(rows[0]?.pinyin);
};

/** Characters in use with the same meaning part ('meaning') or sound part ('sound'), easiest first. */
export const getZhPartRows = (part, role) => executeSql(
  `SELECT c.character, c.difficulty, c.scripts, r.pinyin, r.meaning
   FROM zh_characters c JOIN zh_readings r ON r.character = c.character AND r.position = 0
   WHERE c.${role === 'sound' ? 'sound_part' : 'meaning_part'} = ? AND c.difficulty IS NOT NULL
   ORDER BY c.difficulty, c.character`,
  [normalizeString(part)]
);

export const getChineseCharacterDatabaseStats = async () => {
  const [characters, radicals, forms] = await Promise.all([
    executeSql('SELECT COUNT(*) AS count FROM zh_characters'),
    executeSql('SELECT COUNT(*) AS count FROM kangxi_radicals'),
    executeSql('SELECT COUNT(*) AS count FROM kangxi_radical_forms'),
  ]);

  return {
    characters: characters[0]?.count || 0,
    kangxiRadicals: radicals[0]?.count || 0,
    kangxiRadicalForms: forms[0]?.count || 0,
  };
};
