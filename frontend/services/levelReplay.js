import { logLoss, rocAuc } from './engineEvaluation';

// ─── Replay: score a level engine on a reader's real log ─────────────────────
//
// Feeds a reader's level log (the uploaded ability_log rows, or rows rebuilt
// from a phone database) through an engine, oldest first, and records what
// the engine predicted BEFORE each signal moved it:
//
//   reading   lookups and words read past: P(looks it up)
//   check     word-check answers: P(says "I know it")
//   review    flashcard reviews: P(recalls it)
//   fromReading  each word-check answer predicted from the level just before
//             the check began, so from reading alone: the cleanest test of
//             whether reading put the reader in the right place
//
// The engine is passed in (services/levelEngine.js, or an older copy of it),
// so two versions are compared on exactly the same events. Pure; the CLI is
// scripts/levelReplay.js.

const READING = new Set(['lookup', 'pass']);
const LABELLED = new Set(['check', 'review']);
const BINS = 10;

const dayOf = (at) => String(at || '').slice(0, 10);

/** Rows from the dashboard export (user_ability_log) as replay events. */
export const eventsFromAbilityLog = (rows = []) => (rows || [])
    .filter((row) => row && row.signal && row.created_at)
    .map((row) => ({
        signal: row.signal,
        stem: row.stem || row.word || null,
        outcome: row.outcome,
        difficulty: row.difficulty == null ? null : Number(row.difficulty),
        details: row.details || null,
        thetaBefore: row.theta_before == null ? null : Number(row.theta_before),
        thetaAfter: row.theta_after == null ? null : Number(row.theta_after),
        varianceBefore: row.var_before == null ? null : Number(row.var_before),
        at: row.created_at,
        source: row.source_book_uri || null,
    }))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));

/** Predicted vs observed in tenths: { bin, n, predicted, observed }. */
export const calibration = (pairs) => {
    const bins = Array.from({ length: BINS }, () => ({ n: 0, predicted: 0, observed: 0 }));
    pairs.forEach(({ score, y }) => {
        const b = bins[Math.min(BINS - 1, Math.max(0, Math.floor(score * BINS)))];
        b.n += 1;
        b.predicted += score;
        b.observed += y;
    });
    return bins
        .map((b, i) => ({ bin: i, n: b.n, predicted: b.n ? b.predicted / b.n : null, observed: b.n ? b.observed / b.n : null }))
        .filter((b) => b.n > 0);
};

/** Mean |predicted − observed| over bins, weighted by count. */
export const calibrationError = (pairs) => {
    const bins = calibration(pairs);
    const total = bins.reduce((sum, b) => sum + b.n, 0);
    return total ? bins.reduce((sum, b) => sum + b.n * Math.abs(b.predicted - b.observed), 0) / total : null;
};

const summarize = (pairs) => ({
    n: pairs.length,
    positives: pairs.filter((p) => p.y === 1).length,
    meanPredicted: pairs.length ? pairs.reduce((s, p) => s + p.score, 0) / pairs.length : null,
    auc: rocAuc(pairs),
    logLoss: logLoss(pairs),
    calibrationError: calibrationError(pairs),
});

/**
 * replayLevelLog — run one reader's events through an engine.
 *
 * @param {object[]} events  from eventsFromAbilityLog
 * @param {object}   engine  the level engine's exports (readerState,
 *        applySignal, seedState, and widenState when it has one)
 * @param {object}   [policy]  what the app does around the engine:
 *        lookupOncePerDay — a word's second lookup of the day is not a signal
 *        lookupOnlyIfMarked — a lookup of a word that wasn't underlined is
 *          not a signal (engine.lookupCountsForLevel)
 *        sampleLogged — the log was recorded with the level sample's words
 *          read past logged too (feat/level-measurement on), so their
 *          lookups count as well
 *        difficultyOf(event) — recompute a word's difficulty (default: logged)
 *        checkStartVariance — how unsure a word check starts (default: engine's)
 * @returns {{ reading, check, review, fromReading, final, daily, skipped }}
 */
export const replayLevelLog = (events, engine, policy = {}) => {
    const { readerState, applySignal, seedState, widenState } = engine;
    const startVariance = policy.checkStartVariance ?? engine.CHECK_START_VARIANCE ?? 1;
    const difficultyOf = policy.difficultyOf || ((event) => event.difficulty);
    const pairs = { reading: [], check: [], review: [], fromReading: [] };
    const lookedUpToday = new Set();
    // Lookups and passes of each word so far: as in the app, a word seen
    // again counts less toward the level (engine.repeatWeight).
    const seen = new Map();
    const daily = new Map();
    // Start where the reader was when the log begins (the level is older than
    // its log), not at a blank prior.
    const first = events.find((e) => Number.isFinite(e.thetaBefore));
    let state = first
        ? seedState(readerState(null), { theta: first.thetaBefore, variance: first.varianceBefore ?? 2, at: first.at })
        : readerState(null);
    let today = null;
    let skipped = 0;
    let beforeCheck = null;

    for (const event of events) {
        const day = dayOf(event.at);
        if (day !== today) {
            today = day;
            lookedUpToday.clear();
        }
        if (event.signal === 'seed') {
            if (Number.isFinite(event.thetaAfter)) {
                state = seedState(state, { theta: event.thetaAfter, at: event.at });
            }
            beforeCheck = null;
            continue;
        }
        if (event.signal === 'check_start') {
            beforeCheck = state;
            state = widenState
                ? widenState(state, startVariance)
                : { ...state, variance: Math.max(state.variance, startVariance) };
            continue;
        }
        if (event.signal === 'pseudo') {
            state = applySignal(state, { type: 'pseudo', outcome: event.outcome, at: event.at }).state;
            continue;
        }
        if (!READING.has(event.signal) && !LABELLED.has(event.signal)) continue;
        if (READING.has(event.signal)) beforeCheck = null;

        const difficulty = difficultyOf(event);
        if (!Number.isFinite(difficulty)) {
            skipped += 1;
            continue;
        }
        let weight = 1;
        if (READING.has(event.signal) && event.stem) {
            const previous = seen.get(event.stem) || 0;
            seen.set(event.stem, previous + 1);
            if (engine.repeatWeight) weight = engine.repeatWeight(previous);
        }
        if (event.signal === 'lookup' && policy.lookupOnlyIfMarked && engine.lookupCountsForLevel
            && !engine.lookupCountsForLevel(state.theta, difficulty, policy.sampleLogged ? event.stem : null)) {
            skipped += 1;
            continue;
        }
        if (event.signal === 'lookup' && policy.lookupOncePerDay && event.stem) {
            if (lookedUpToday.has(event.stem)) {
                skipped += 1;
                continue;
            }
            lookedUpToday.add(event.stem);
        }

        if (event.signal === 'check' && beforeCheck) {
            const prior = applySignal(beforeCheck, { type: 'check', difficulty, outcome: event.outcome, at: event.at }).log;
            if (prior) pairs.fromReading.push({ score: prior.pObserved, y: event.outcome ? 1 : 0, stem: event.stem });
        }

        const { state: next, log } = applySignal(state, {
            type: event.signal,
            difficulty,
            outcome: event.outcome,
            at: event.at,
            weight,
        });
        if (!log) {
            skipped += 1;
            continue;
        }
        const y = log.outcome ? 1 : 0;
        const bucket = READING.has(event.signal) ? 'reading' : event.signal;
        pairs[bucket].push({ score: log.pObserved, y, stem: event.stem, difficulty });
        state = next;
        daily.set(day, state.theta);
    }

    return {
        reading: summarize(pairs.reading),
        check: summarize(pairs.check),
        review: summarize(pairs.review),
        fromReading: summarize(pairs.fromReading),
        calibration: { reading: calibration(pairs.reading), check: calibration(pairs.check) },
        final: { theta: state.theta, variance: state.variance },
        daily: [...daily.entries()].map(([day, theta]) => ({ day, theta })),
        skipped,
    };
};

/**
 * replayRefit — score the batch refit (services/levelRefit.js) on a log, the
 * same way as replayLevelLog: before each day (and before each word check)
 * the level is refit from everything earlier, then that day's signals are
 * predicted from it. `refit` is the module ({ prepareRefitEvents,
 * fitReaderLevel }), passed in like the engine. `scoreIf(event)` picks the
 * reading signals to score (default: the ones the app would count), so
 * variants can be compared on the same events. `saves` ({ stem, at }, the
 * reader's saved words) lets the refit use saves, and scores how well the
 * level predicts which words met get saved.
 */
export const replayRefit = (events, refit, {
    sigmoid, slope, ceiling, isSample, scoreIf = null, saves = null,
} = {}) => {
    const pairs = { reading: [], check: [], review: [], fromReading: [], save: [] };
    const saveTimes = new Map();
    (saves || []).forEach((save) => {
        const t = new Date(save.at).getTime();
        if (!save.stem || !Number.isFinite(t)) return;
        if (!saveTimes.has(save.stem)) saveTimes.set(save.stem, []);
        saveTimes.get(save.stem).push(t);
    });
    const savedNear = (stem, at) => (saveTimes.get(stem) || [])
        .some((t) => Math.abs(t - new Date(at).getTime()) <= (refit.SAVE_MATCH_MS ?? 600000));
    const past = [];
    const daily = new Map();
    let prior = { theta: 0, variance: 2 };
    let fit = null;
    let fitDay = null;
    let fitBeforeCheck = null;
    const first = events.find((e) => Number.isFinite(e.thetaBefore));
    if (first) prior = { theta: first.thetaBefore, variance: 2 };

    const refitNow = (at) => {
        const now = new Date(at).getTime();
        const known = saves ? saves.filter((save) => new Date(save.at).getTime() < now) : null;
        return refit.fitReaderLevel(refit.prepareRefitEvents(past, { now, saves: known }), prior);
    };
    const pKnown = (difficulty) => sigmoid(slope * (fit.theta - difficulty));
    const exposed = new Set();

    for (const event of events) {
        const day = dayOf(event.at);
        if (event.signal === 'seed') {
            if (Number.isFinite(event.thetaAfter)) prior = { theta: event.thetaAfter, variance: 2 };
            continue;
        }
        if (event.signal === 'check_start') {
            fitBeforeCheck = refitNow(event.at);
            continue;
        }
        if (day !== fitDay) {
            fit = refitNow(event.at);
            fitDay = day;
        }
        const type = event.signal;
        if (type === 'pseudo') {
            past.push({ type, outcome: event.outcome, at: event.at });
            continue;
        }
        const difficulty = Number(event.difficulty);
        if (!Number.isFinite(difficulty) || !event.stem) continue;
        if (type === 'pass') exposed.add(event.stem);

        if (type === 'lookup' || type === 'pass') {
            const pk = pKnown(difficulty);
            const counted = type === 'pass'
                || !Number.isFinite(event.thetaBefore) || sigmoid(event.thetaBefore - difficulty) < ceiling
                || (exposed.has(event.stem) && isSample(event.stem));
            if (scoreIf ? scoreIf(event) : counted) {
                const tap = fit.knownTapRate + (fit.knownSaveRate || 0);
                const unknownTap = fit.lookupRate + (fit.saveRate || 0);
                pairs.reading.push({ score: tap * pk + unknownTap * (1 - pk), y: type === 'lookup' ? 1 : 0 });
                if (saves) {
                    // P(saved) from the level alone (the save rates where the
                    // fit has them, else the share saved so far): AUC is then
                    // how well the level ranks which words get saved.
                    const known = fit.knownSaveRate ?? 0.005;
                    const unknown = fit.saveRate ?? 0.2;
                    pairs.save.push({
                        score: known * pk + unknown * (1 - pk),
                        y: type === 'lookup' && savedNear(event.stem, event.at) ? 1 : 0,
                    });
                }
            }
        } else if (type === 'check') {
            const yes = (f) => {
                const pk = sigmoid(slope * (f.theta - difficulty));
                return 0.97 * pk + f.guessRate * (1 - pk);
            };
            pairs.check.push({ score: yes(fit), y: event.outcome ? 1 : 0 });
            if (fitBeforeCheck) pairs.fromReading.push({ score: yes(fitBeforeCheck), y: event.outcome ? 1 : 0 });
        } else if (type === 'review') {
            const pk = pKnown(difficulty);
            pairs.review.push({ score: 0.9 * pk + 0.35 * (1 - pk), y: event.outcome ? 1 : 0 });
        }
        past.push({
            type, stem: event.stem, difficulty, outcome: event.outcome, at: event.at, source: event.source, thetaBefore: event.thetaBefore,
        });
        daily.set(day, fit.theta);
    }
    const final = events.length ? refitNow(events[events.length - 1].at) : null;
    return {
        reading: summarize(pairs.reading),
        check: summarize(pairs.check),
        review: summarize(pairs.review),
        fromReading: summarize(pairs.fromReading),
        save: summarize(pairs.save),
        final: final && {
            theta: final.theta,
            variance: final.variance,
            lookupRate: final.lookupRate,
            knownTapRate: final.knownTapRate,
            saveRate: final.saveRate ?? null,
            knownSaveRate: final.knownSaveRate ?? null,
        },
        daily: [...daily.entries()].map(([d, theta]) => ({ day: d, theta })),
        skipped: 0,
    };
};
