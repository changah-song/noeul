import { initAllTables } from './Database';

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
