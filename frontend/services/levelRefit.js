import { LEVEL_THETA_MAX, LEVEL_THETA_MIN, sigmoid } from './abilityModel';
import {
    CHECK_YES_GIVEN_KNOWN,
    GUESS_RATE_MAX,
    GUESS_RATE_PRIOR,
    ITEM_SLOPE,
    LEVEL_SIGNAL_WEIGHTS,
    PRIOR_VARIANCE,
    REVIEW_RECALL_GIVEN_KNOWN,
    REVIEW_RECALL_GIVEN_UNKNOWN,
    repeatWeight,
} from './levelEngine';
import { isObservedLevelMark } from './levelSample';

// ─── Batch refit: the level from the whole recent log ─────────────────────────
//
// The online engine (levelEngine.applySignal) nudges the level once per
// signal. That is cheap and immediate, but the answer depends on the order
// signals came in, a habit re-weighting can push the level the wrong way, and
// thousands of signals from the same few sessions make it far surer than it
// should be (one reader ended at ±0.20 while being two levels off).
//
// The refit instead finds the level that best explains everything at once:
//
//   P(known)            = sigmoid(ITEM_SLOPE · (θ − difficulty))
//   a word met while reading ends one of three ways:
//     read past          (1 − h − hs) · P(known) + (1 − r − s) · (1 − P(known))
//     looked up          h · P(known)  + r · (1 − P(known))
//     looked up & saved  hs · P(known) + s · (1 − P(known))
//   P(says "know")      = 0.97 · P(known) + g · (1 − P(known))
//
// with these learned per reader: the level θ, how often they look up a word
// they don't know without saving it (r) and with saving it (s), how often
// they tap one they do know (h: for the pinyin, the audio, the sentence
// translation), and how rarely they save a word they know (hs, kept tiny).
// g, the guess rate, comes from made-up words in the word check.
//
// Saves carry the level: on one real Chinese log the share of words met that
// were saved rose 0%, 1%, 3%, 13%, 14%, 22%, 33% from HSK 1 to HSK 7–9, while
// the share looked up stayed between 39% and 54% at every band (taps for
// pinyin, audio and the sentence translation). A save says "I didn't know
// this" far more reliably than a tap, and the fit learns how much each says.
//
// Flashcard reviews are not used: the cards are the words the reader saved,
// their hardest by choice, so missing one says how memory is going, not
// where the level is (the same log recalled 10% where the model said 55–67%).
//
// Each signal is weighted by:
//   age       half the weight every HALF_LIFE_DAYS (the level moves slowly)
//   repeats   a word seen again counts less (levelEngine.repeatWeight)
//   session   a session's reading counts at most SESSION_CAP signals in total:
//             500 words from one evening are not 500 independent tests
//
// Fitted by EM (which reading signals came from known words), then the level's
// uncertainty is read off its exact posterior on a grid, with a floor.
// Pure; Database.refitReaderLevel feeds it the log and saves the result.

export const HALF_LIFE_DAYS = 90;
// A save belongs to the lookup of the same word nearest in time, within this.
export const SAVE_MATCH_MS = 10 * 60 * 1000;
export const SESSION_CAP = 40;
// The level is never reported surer than this (sd ≈ 0.25): the word
// difficulties it is measured against are themselves approximate.
export const MIN_LEVEL_VARIANCE = 0.06;
// Priors on the two tap rates: Beta(2, 2) for r (any habit), Beta(2, 18)
// for h (mean 0.1).
const R_PRIOR = { a: 2, b: 2 };
const H_PRIOR = { a: 2, b: 18 };
// Saves: s, the share of unknown words met that get saved (mean 0.2), and hs,
// the share of known ones (mean ~0.005: a save of a known word is a slip).
const S_PRIOR = { a: 2, b: 8 };
const HS_PRIOR = { a: 1.5, b: 200 };
const R_RANGE = [0.05, 0.95];
const H_RANGE = [0.005, 0.5];
const S_RANGE = [0.01, 0.8];
const HS_RANGE = [0.001, 0.05];
// Without saves, a known-word tap is rarer than an unknown-word one by at
// least this, or the two would swap meanings. With saves, the save rates (a
// known word is almost never saved) fix which side is which, so taps may say
// nothing about the level, or even run the other way: a reader who taps for
// the pinyin taps known words as often as unknown ones they don't save.
const TAP_GAP = 0.01;
const H_MAX_WITH_SAVES = 0.9;

const DAY_MS = 24 * 60 * 60 * 1000;
const GRID_POINTS = 121;
const R_GRID = Array.from({ length: 13 }, (_, i) => 0.05 + i * 0.075);
const S_GRID = [0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.55];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const log = (x) => Math.log(clamp(x, 1e-12, 1));

const toTime = (value) => {
    const t = new Date(value).getTime();
    return Number.isFinite(t) ? t : null;
};

/**
 * prepareRefitEvents — turn logged events into weighted signals.
 *
 * @param {object[]} events  { type: 'lookup'|'pass'|'check'|'review'|'pseudo',
 *        stem, difficulty, outcome, at, source, levelMark } — levelMark, on
 *        lookups from the book reader, says whether reading past the word
 *        was being logged then (1 underlined, 2 sampled, 0 neither)
 * @param {object} [options]
 * @param {object[]} [options.saves]  the reader's saved words { stem, at }:
 *        a lookup of the word within SAVE_MATCH_MS of its save is a save
 * @returns {{ reading, labelled, pseudo, hasSaves }} reading/labelled items
 *          carry { type, difficulty, y, w, stem }; a reading item's y is 0
 *          read past, 1 looked up, 2 looked up and saved
 */
export const prepareRefitEvents = (events = [], { now = Date.now(), saves = null } = {}) => {
    const ordered = (events || [])
        .map((e) => ({ ...e, t: toTime(e.at) }))
        .filter((e) => e.t != null)
        .sort((a, b) => a.t - b.t);
    const decay = (t) => 0.5 ** (Math.max(0, now - t) / DAY_MS / HALF_LIFE_DAYS);

    // Save times per word, each matched to one lookup at most.
    const saveTimes = new Map();
    (saves || []).forEach((save) => {
        const t = toTime(save?.at);
        if (!save?.stem || t == null) return;
        if (!saveTimes.has(save.stem)) saveTimes.set(save.stem, []);
        saveTimes.get(save.stem).push(t);
    });
    const takeSave = (stem, t) => {
        const times = saveTimes.get(stem);
        if (!times?.length) return false;
        let best = -1;
        times.forEach((s, i) => {
            if (Math.abs(s - t) <= SAVE_MATCH_MS && (best < 0 || Math.abs(s - t) < Math.abs(times[best] - t))) best = i;
        });
        if (best < 0) return false;
        times.splice(best, 1);
        return true;
    };

    const seen = new Map();
    const lookedUpOn = new Set();
    const exposed = new Set();
    const reading = [];
    const labelled = [];
    let pseudo = { yes: 0, total: 0 };

    for (const e of ordered) {
        if (e.type === 'pseudo') {
            pseudo = { yes: pseudo.yes + (e.outcome ? 1 : 0), total: pseudo.total + 1 };
            continue;
        }
        const difficulty = Number(e.difficulty);
        if (!Number.isFinite(difficulty) || !e.stem) continue;
        const day = new Date(e.t).toISOString().slice(0, 10);
        if (e.type === 'lookup' || e.type === 'pass') {
            const previous = seen.get(e.stem) || 0;
            seen.set(e.stem, previous + 1);
            if (e.type === 'lookup') {
                // A word's second lookup in a day is not new evidence.
                const key = `${e.stem}|${day}`;
                if (lookedUpOn.has(key)) continue;
                lookedUpOn.add(key);
            } else {
                exposed.add(e.stem);
            }
            reading.push({
                type: e.type,
                stem: e.stem,
                difficulty,
                y: e.type === 'lookup' ? (takeSave(e.stem, e.t) ? 2 : 1) : 0,
                w: decay(e.t) * repeatWeight(previous),
                session: `${day}|${e.source || ''}`,
                levelMark: e.levelMark == null ? null : Number(e.levelMark),
            });
        } else if (e.type === 'check' || e.type === 'review') {
            const weight = LEVEL_SIGNAL_WEIGHTS[e.type] ?? 1;
            if (weight <= 0) continue;
            labelled.push({
                type: e.type,
                stem: e.stem,
                difficulty,
                y: e.outcome ? 1 : 0,
                w: decay(e.t) * weight,
            });
        }
    }

    // A session's reading counts at most SESSION_CAP signals.
    const totals = new Map();
    reading.forEach((r) => totals.set(r.session, (totals.get(r.session) || 0) + r.w));
    reading.forEach((r) => {
        const total = totals.get(r.session);
        if (total > SESSION_CAP) r.w *= SESSION_CAP / total;
        // A lookup counts only when reading past the same word was being
        // logged then (underlined, or in the level sample); otherwise it is
        // evidence one way only. The reader records that on the lookup
        // (levelMark). Older lookups lack it: they count when the word has
        // been seen read past at all. That rule is biased upward (a hard word
        // tapped every time never is), but judging from the level, then or now,
        // was worse: on one real log, words below difficulty −2 were looked
        // up 98 times and never logged read past. Older lookups fade with age.
        if (r.type === 'pass') r.counts = true;
        else if (r.levelMark != null) r.counts = isObservedLevelMark(r.levelMark);
        else r.counts = exposed.has(r.stem);
    });
    return { reading, labelled, pseudo, hasSaves: reading.some((r) => r.y === 2 && r.counts) };
};

const guessRateFor = (pseudo) => clamp(
    (GUESS_RATE_PRIOR.yes + pseudo.yes) / (GUESS_RATE_PRIOR.total + pseudo.total),
    0.01,
    GUESS_RATE_MAX,
);

const isReading = (item) => item.type === 'lookup' || item.type === 'pass';

// [P(what happened | known), P(what happened | unknown)] for one signal.
const outcomeChances = (item, { r, h, g, s = 0, hs = 0 }) => {
    if (isReading(item)) {
        if (item.y === 2) return [hs, s];
        if (item.y === 1) return [h, r];
        return [1 - h - hs, 1 - r - s];
    }
    const [hit, falseAlarm] = item.type === 'check'
        ? [CHECK_YES_GIVEN_KNOWN, g]
        : [REVIEW_RECALL_GIVEN_KNOWN, REVIEW_RECALL_GIVEN_UNKNOWN];
    return item.y ? [hit, falseAlarm] : [1 - hit, 1 - falseAlarm];
};

// A lookup is only evidence about the level when reading past the same word
// would have been logged: the word was underlined then, or is a sampled word
// whose reading past is logged (levelEngine.lookupCountsForLevel).
const counts = (item) => item.counts !== false;

// Signals of one kind with the same outcome and (to 0.05) the same difficulty
// say the same thing: summing their weights first makes a fit over thousands
// of signals take a few hundred terms.
const DIFFICULTY_STEP = 0.05;
const aggregate = (items) => {
    const groups = new Map();
    items.forEach((item) => {
        const difficulty = Math.round(item.difficulty / DIFFICULTY_STEP) * DIFFICULTY_STEP;
        const key = `${item.type}|${item.y}|${difficulty}`;
        const group = groups.get(key);
        if (group) group.w += item.w;
        else groups.set(key, { type: item.type, y: item.y, difficulty, w: item.w });
    });
    return [...groups.values()];
};

const logLikelihood = (items, theta, params) => items.reduce((sum, item) => {
    if (!counts(item)) return sum;
    const pk = sigmoid(ITEM_SLOPE * (theta - item.difficulty));
    const [ifKnown, ifUnknown] = outcomeChances(item, params);
    return sum + item.w * log(ifKnown * pk + ifUnknown * (1 - pk));
}, 0);

/**
 * fitReaderLevel — the level, both tap rates and the level's uncertainty that
 * best explain a reader's weighted signals.
 *
 * @param {object} prepared  from prepareRefitEvents
 * @param {object} [prior]   { theta, variance } (the level picker's pick, or 0)
 * @returns {{ theta, variance, lookupRate, knownTapRate, saveRate,
 *             knownSaveRate, guessRate, readingWeight, labelledWeight }}
 *          (saveRate and knownSaveRate are null when nothing was saved)
 */
export const fitReaderLevel = ({ reading = [], labelled = [], pseudo = { yes: 0, total: 0 }, hasSaves }, prior = {}) => {
    const mu0 = clamp(Number.isFinite(Number(prior.theta)) ? Number(prior.theta) : 0, LEVEL_THETA_MIN, LEVEL_THETA_MAX);
    const v0 = Number(prior.variance) > 0 ? Number(prior.variance) : PRIOR_VARIANCE;
    const g = guessRateFor(pseudo);
    const items = aggregate([...reading.filter(counts), ...labelled]);
    // Without a save there is nothing to learn s from: the model is the
    // two-outcome one (read past or looked up).
    const useSaves = hasSaves ?? items.some((item) => isReading(item) && item.y === 2);
    let theta = mu0;
    let r = 0.5;
    let h = 0.1;
    let s = useSaves ? 0.2 : 0;
    let hs = useSaves ? 0.005 : 0;

    for (let iter = 0; iter < 60; iter += 1) {
        // E-step: the chance each signal came from a known word.
        let rNum = R_PRIOR.a - 1;
        let rDen = R_PRIOR.a + R_PRIOR.b - 2;
        let hNum = H_PRIOR.a - 1;
        let hDen = H_PRIOR.a + H_PRIOR.b - 2;
        let sNum = S_PRIOR.a - 1;
        let sDen = S_PRIOR.a + S_PRIOR.b - 2;
        let hsNum = HS_PRIOR.a - 1;
        let hsDen = HS_PRIOR.a + HS_PRIOR.b - 2;
        const q = items.map((item) => {
            if (!counts(item)) return null;
            const pk = sigmoid(ITEM_SLOPE * (theta - item.difficulty));
            const [ifKnown, ifUnknown] = outcomeChances(item, { r, h, g, s, hs });
            const known = pk * ifKnown;
            const unknown = (1 - pk) * ifUnknown;
            const value = known / Math.max(1e-12, known + unknown);
            if (isReading(item)) {
                rNum += item.w * (1 - value) * (item.y === 1 ? 1 : 0);
                sNum += item.w * (1 - value) * (item.y === 2 ? 1 : 0);
                rDen += item.w * (1 - value);
                sDen += item.w * (1 - value);
                hNum += item.w * value * (item.y === 1 ? 1 : 0);
                hsNum += item.w * value * (item.y === 2 ? 1 : 0);
                hDen += item.w * value;
                hsDen += item.w * value;
            }
            return value;
        });

        // M-step: the rates in closed form (a known-word tap or save is rarer
        // than an unknown-word one, or the two would swap meanings).
        const nextS = useSaves ? clamp(sNum / Math.max(1e-9, sDen), S_RANGE[0], S_RANGE[1]) : 0;
        const nextR = clamp(Math.min(rNum / Math.max(1e-9, rDen), 0.97 - nextS), R_RANGE[0], R_RANGE[1]);
        const nextHs = useSaves
            ? clamp(Math.min(hsNum / Math.max(1e-9, hsDen), nextS / 2), HS_RANGE[0], HS_RANGE[1])
            : 0;
        const nextH = useSaves
            ? clamp(hNum / Math.max(1e-9, hDen), H_RANGE[0], H_MAX_WITH_SAVES - nextHs)
            : clamp(Math.min(hNum / Math.max(1e-9, hDen), nextR - TAP_GAP), H_RANGE[0], H_RANGE[1]);

        // The level by Newton steps on the expected log-likelihood.
        let nextTheta = theta;
        for (let step = 0; step < 8; step += 1) {
            let grad = -(nextTheta - mu0) / v0;
            let hess = -1 / v0;
            items.forEach((item, i) => {
                if (q[i] == null) return;
                const pk = sigmoid(ITEM_SLOPE * (nextTheta - item.difficulty));
                grad += item.w * ITEM_SLOPE * (q[i] - pk);
                hess -= item.w * ITEM_SLOPE * ITEM_SLOPE * pk * (1 - pk);
            });
            const move = clamp(-grad / hess, -1, 1);
            nextTheta = clamp(nextTheta + move, LEVEL_THETA_MIN, LEVEL_THETA_MAX);
            if (Math.abs(move) < 1e-5) break;
        }

        const converged = Math.abs(nextTheta - theta) < 1e-4 && Math.abs(nextR - r) < 1e-4
            && Math.abs(nextH - h) < 1e-4 && Math.abs(nextS - s) < 1e-4 && Math.abs(nextHs - hs) < 1e-4;
        theta = nextTheta;
        r = nextR;
        h = nextH;
        s = nextS;
        hs = nextHs;
        if (converged) break;
    }

    // The level's posterior on a grid, averaged over the unknown-word tap
    // rate r (and save rate s). From reading alone a strong reader who rarely
    // taps and a weaker one who taps more can explain the same log almost
    // equally well; fixing r at its best fit would hide that and report the
    // level far too sure. h and hs are pinned down well by the many known
    // words, so they stay at their fit.
    const grid = [];
    for (let i = 0; i < GRID_POINTS; i += 1) {
        grid.push(LEVEL_THETA_MIN + ((LEVEL_THETA_MAX - LEVEL_THETA_MIN) * i) / (GRID_POINTS - 1));
    }
    const logPost = grid.map(() => []);
    const betaLog = (x, { a, b }) => (a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x);
    const saveRates = useSaves ? S_GRID.filter((rate) => rate > hs) : [0];
    R_GRID.forEach((rate) => {
        if (!useSaves && rate <= h) return;
        saveRates.forEach((saveRate) => {
            if (rate + saveRate >= 0.98) return;
            const logPrior = betaLog(rate, R_PRIOR) + (useSaves ? betaLog(saveRate, S_PRIOR) : 0);
            const params = { r: rate, h, g, s: saveRate, hs };
            grid.forEach((x, i) => {
                logPost[i].push(logPrior - 0.5 * ((x - mu0) ** 2) / v0 + logLikelihood(items, x, params));
            });
        });
    });
    const top = Math.max(...logPost.flat());
    const mass = logPost.map((row) => row.reduce((sum, lp) => sum + Math.exp(lp - top), 0));
    const total = mass.reduce((a, b) => a + b, 0);
    const mean = grid.reduce((sum, x, i) => sum + x * mass[i], 0) / total;
    const variance = grid.reduce((sum, x, i) => sum + ((x - mean) ** 2) * mass[i], 0) / total;

    return {
        theta: mean,
        variance: Math.max(MIN_LEVEL_VARIANCE, variance),
        lookupRate: r,
        knownTapRate: h,
        saveRate: useSaves ? s : null,
        knownSaveRate: useSaves ? hs : null,
        guessRate: g,
        readingWeight: reading.reduce((s, x) => s + x.w, 0),
        labelledWeight: labelled.reduce((s, x) => s + x.w, 0),
    };
};
