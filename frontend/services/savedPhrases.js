import {
    getCachedPKnown,
    insertData,
    logInteractionEvent,
    recordVocabContext,
    removeData,
    vocabEntryExists,
} from './Database';
import { requestUserDataSync } from './userDataSyncQueue';

// An idiom or other set phrase the AI explanation found, kept as a card like a
// saved word: its dictionary form, its short meaning, and the sentence it was
// read in. `where` is { ownerId, language, sentence, bookUri, bookTitle }.

export const isPhraseSaved = ({ phrase, meaning }, { ownerId, language }) => (
    vocabEntryExists(phrase, '', meaning, language, { ownerId })
);

const log = (eventType, { phrase, meaning }, { ownerId, language, bookUri, sentence }) => (
    logInteractionEvent({
        ownerId,
        language,
        word: phrase,
        hanja: '',
        def: meaning,
        eventType,
        sourceBookUri: bookUri ?? null,
        sentence: sentence || null,
    }).catch((error) => console.warn('[savedPhrases] Event not logged:', error?.message ?? error))
);

export const savePhrase = async ({ phrase, meaning }, where) => {
    const { ownerId, language, sentence, bookUri = null, bookTitle = null } = where;
    if (!await isPhraseSaved({ phrase, meaning }, where)) {
        const createdAt = new Date().toISOString();
        await insertData(phrase, '', meaning, {
            ownerId,
            level: 'unorganized',
            sourceBookUri: bookUri,
            sourceBookTitle: bookTitle,
            contextSentence: sentence || null,
            createdAt,
            updatedAt: createdAt,
            language,
            pKnown: await getCachedPKnown({ ownerId, language, word: phrase }),
        });
    }
    await recordVocabContext({
        ownerId,
        word: phrase,
        hanja: '',
        definition: meaning,
        sentence,
        sourceBookUri: bookUri,
        sourceBookTitle: bookTitle,
        language,
    });
    requestUserDataSync('reader-vocab-save');
    log('save', { phrase, meaning }, where);
};

export const removePhrase = async ({ phrase, meaning }, where) => {
    await removeData(phrase, '', meaning, where.language, { ownerId: where.ownerId });
    requestUserDataSync('reader-vocab-unsave');
    log('unsave', { phrase, meaning }, where);
};
