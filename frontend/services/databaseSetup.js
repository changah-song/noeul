import { dedupeVocabDefinitionKeyRows, initAllTables } from './Database';
import { requestUserDataSync } from './userDataSyncQueue';

let initTablesPromise = null;

/**
 * ensureTablesInitialized — creates and migrates the local tables, once per
 * launch: everyone who needs them waits on the same run. A failed run is
 * forgotten, so the next caller tries again.
 */
export const ensureTablesInitialized = () => {
    if (!initTablesPromise) {
        initTablesPromise = initAllTables().catch((error) => {
            initTablesPromise = null;
            throw error;
        });
    }

    return initTablesPromise;
};

// Long enough for the first screen to draw and its own queries to go first.
export const DUPLICATE_CLEANUP_DELAY_MS = 5000;

let cleanupPromise = null;

/**
 * mergeDuplicateSavedWords — merges saved words and sentences stored twice,
 * once per launch. It looks at every saved row, so it waits until the app is
 * on screen instead of holding it up. Never rejects: whatever it couldn't
 * merge waits for the next launch.
 */
export const mergeDuplicateSavedWords = () => {
    if (!cleanupPromise) {
        cleanupPromise = ensureTablesInitialized()
            .then(dedupeVocabDefinitionKeyRows)
            .then((merged) => {
                // The merged rows changed after this launch's first sync.
                if (merged > 0) {
                    requestUserDataSync('duplicates-merged');
                }
            })
            .catch((error) => {
                console.warn('[databaseSetup] Merging duplicate saved words failed:', error?.message ?? error);
            });
    }

    return cleanupPromise;
};
