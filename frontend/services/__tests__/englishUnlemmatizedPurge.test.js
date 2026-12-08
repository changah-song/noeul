/**
 * purgeEnglishUnlemmatizedRows runs real SQL against the in-memory SQLite
 * mock. An older analysis left some inflected English words as written: a
 * sentence-initial "Cumbered" was a name with only a machine gloss, so the
 * panel had no senses, no Save and no root. Those rows are dropped once;
 * analysing the book again (PREPROCESS_VERSION 17) indexes them as cumber.
 */

jest.mock('../hanjaDatabase', () => ({
    initializeHanjaDatabase: jest.fn().mockResolvedValue(undefined),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import {
    PREPROCESS_VERSION,
    createBookIndexTable,
    createDictionaryCacheTable,
    insertBookIndexEntries,
    insertCacheEntries,
    lookupBookIndexBySurface,
    lookupCacheByStems,
    purgeEnglishUnlemmatizedRows,
} from '../Database';

const { __resetMockDatabases } = SQLite;
const EN = { language: 'en', interfaceLanguage: 'ko' };
const KO = { language: 'ko', interfaceLanguage: 'en' };
const OWNER = { ownerId: 'owner-1', language: 'en' };

const stemsOf = async (surface, bookUri = 'book-1', scope = EN) => (
    (await lookupBookIndexBySurface('owner-1', bookUri, surface, scope)).map((row) => row.stem).sort()
);

beforeEach(async () => {
    __resetMockDatabases();
    await AsyncStorage.clear();
    await createDictionaryCacheTable();
    await createBookIndexTable();
    await insertCacheEntries([
        // Left as written: a gloss and no senses.
        { stem: 'Cumbered', definition: null, gloss: '방해받은', pos: 'name' },
        { stem: 'speaketh', definition: '', gloss: null },
        // Right, and kept: a real entry, and a rare word with no inflection.
        { stem: 'cumber', definition: '방해하다', gloss: '방해하다' },
        { stem: 'walked', definition: '걸었다', gloss: '걸었다' },
        { stem: 'epigram', definition: null, gloss: null },
    ], EN);
    const rows = await lookupCacheByStems(['Cumbered', 'speaketh', 'cumber', 'walked', 'epigram'], EN);
    const id = Object.fromEntries(rows.map((row) => [row.stem, row.id]));
    await insertBookIndexEntries('book-1', [
        { surface: 'Cumbered', stem_id: id.Cumbered },
        { surface: 'speaketh', stem_id: id.speaketh },
        { surface: 'cumbered', stem_id: id.cumber },
        { surface: 'walked', stem_id: id.walked },
        { surface: 'epigram', stem_id: id.epigram },
    ], OWNER);
});

test('the version makes English books analysed again', () => {
    expect(PREPROCESS_VERSION).toBeGreaterThanOrEqual(17);
});

test('drops the inflected words left as written and keeps the rest', async () => {
    expect(await stemsOf('Cumbered')).toEqual(['Cumbered']);

    await purgeEnglishUnlemmatizedRows();

    expect(await stemsOf('Cumbered')).toEqual([]);
    expect(await stemsOf('speaketh')).toEqual([]);
    expect(await stemsOf('cumbered')).toEqual(['cumber']);
    expect(await stemsOf('walked')).toEqual(['walked']);
    expect(await stemsOf('epigram')).toEqual(['epigram']);
    expect((await lookupCacheByStems(['Cumbered', 'speaketh'], EN))).toEqual([]);
});

test('leaves other languages alone and runs once', async () => {
    await insertCacheEntries([{ stem: '먹었', definition: null }], KO);
    await purgeEnglishUnlemmatizedRows();
    expect(await lookupCacheByStems(['먹었'], KO)).toHaveLength(1);

    await insertCacheEntries([{ stem: 'Wearied', definition: null, gloss: '지친' }], EN);
    await purgeEnglishUnlemmatizedRows();
    expect(await lookupCacheByStems(['Wearied'], EN)).toHaveLength(1);
});
