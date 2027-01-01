// The bundled en_families.db: English words by their prefixes, roots, suffixes
// and base words. Built by backend/scripts/build_en_families.py.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import * as SQLite from './legacySqlite';

const DB_NAME = 'en_families.db';
const DB_ASSET = require('../assets/data/en_families.db');
const DB_MANIFEST = require('../assets/data/en_families_manifest.json');
const VERSION_KEY = '@ff/en-family-db-version';
const SQLITE_DIR = `${FileSystem.documentDirectory}SQLite`;
const DB_PATH = `${SQLITE_DIR}/${DB_NAME}`;

let opening = null;

const copyIfNeeded = async () => {
  const [info, storedVersion] = await Promise.all([
    FileSystem.getInfoAsync(DB_PATH),
    AsyncStorage.getItem(VERSION_KEY),
  ]);
  if (info.exists && storedVersion === DB_MANIFEST.content_version) return;
  await FileSystem.makeDirectoryAsync(SQLITE_DIR, { intermediates: true }).catch(() => {});
  const asset = Asset.fromModule(DB_ASSET);
  await asset.downloadAsync();
  await FileSystem.deleteAsync(DB_PATH, { idempotent: true });
  await FileSystem.copyAsync({ from: asset.localUri || asset.uri, to: DB_PATH });
  await AsyncStorage.setItem(VERSION_KEY, DB_MANIFEST.content_version);
};

// Copied and opened at the first English word, not at launch.
const open = () => {
  opening ??= copyIfNeeded()
    .then(() => SQLite.openDatabase(DB_NAME))
    .catch((error) => {
      opening = null;
      throw error;
    });
  return opening;
};

const executeSql = async (sql, params) => {
  const db = await open();
  return new Promise((resolve, reject) => {
    db.transaction((tx) => {
      tx.executeSql(sql, params, (_, result) => resolve(result.rows?._array || []), (_, error) => {
        reject(error);
        return false;
      });
    });
  });
};

/** The listed word for a spelling: colour for color, when only the other is listed. */
export const getEnWordRow = async (word) => {
  const rows = await executeSql(
    `SELECT id, word FROM en_words
     WHERE word = ? OR word = (SELECT target FROM en_aliases WHERE word = ?)
     ORDER BY word = ? DESC LIMIT 1`,
    [word, word, word]
  );
  return rows[0] ?? null;
};

/** A word's parts in order, each with its place in the word; a base word's meaning is its own. */
export const getEnPartRows = (wordId, language) => executeSql(
  `SELECT p.id, p.kind, p.name, p.en, p.ko, p.zh, p.zh_hant, wp.start, wp.length, wp.piece,
          b.definition, m.text AS equivalent
   FROM en_word_parts wp
   JOIN en_parts p ON p.id = wp.part_id
   LEFT JOIN en_words b ON b.id = p.word_id
   LEFT JOIN en_meanings m ON m.word_id = p.word_id AND m.language = ?
   WHERE wp.word_id = ? ORDER BY wp.position`,
  [language, wordId]
);

/** The other words with a part: -ing and -ed forms last, whole words before roots, easiest first. */
export const getEnFamilyRows = (partId, wordId, language) => executeSql(
  `SELECT w.word, w.definition, w.difficulty, wp.start, wp.length, m.text AS equivalent
   FROM en_word_parts wp
   JOIN en_words w ON w.id = wp.word_id
   LEFT JOIN en_meanings m ON m.word_id = w.id AND m.language = ?
   WHERE wp.part_id = ? AND wp.word_id <> ? AND wp.depth < 2
   ORDER BY w.is_inflected, wp.depth, w.difficulty, w.id`,
  [language, partId, wordId]
);

/** Whether a word has parts, or other words made from it: with neither there is nothing to open. */
export const hasEnFamily = async (word) => {
  const row = await getEnWordRow(word);
  if (!row) return false;
  const found = await executeSql(
    `SELECT 1 FROM en_word_parts mine JOIN en_word_parts other ON other.part_id = mine.part_id
     WHERE mine.word_id = ? AND other.word_id <> ? AND other.depth < 2 LIMIT 1`,
    [row.id, row.id]
  );
  return found.length > 0;
};
