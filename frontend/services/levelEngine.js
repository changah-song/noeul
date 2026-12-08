import {
    ABILITY_THETA_MAX,
    ABILITY_THETA_MIN,
    LEVEL_THETA_MAX,
    LEVEL_THETA_MIN,
    OOV_DIFFICULTY,
    UNDERLINE_KNOWN_CEILING,
    difficultyFromLevelRank,
    difficultyFromPercentile,
    sigmoid,
} from './abilityModel';
import { isLevelSample } from './levelSample';

// ─── Level engine (difficulty model v2) ───────────────────────────────────────
//
// One update rule for every signal the reader gives us, and a measure of how
// sure we are. Pure: no SQLite, no React. Database.js persists the state and
// logs every change (ability_log) so the admin dashboard can show why the
// level moved.
//
// The reader's level is a belief, not a number: a mean `theta` and a
// `variance`. P(known) for a word is sigmoid(theta − difficulty), as before.
//
// Every signal is a noisy yes/no observation about whether the word is known:
//
//     P(observation) = hit · P(known) + falseAlarm · (1 − P(known))
//
//   lookup / read past   observation = "looked it up"
//                        hit        = P(look up | known)      ≈ 0.03
//                        falseAlarm = P(look up | unknown)    = the reader's
//                                     lookup habit (see Reader state)
//   word check           observation = "said I know it"
//                        hit ≈ 0.97, falseAlarm = guess rate (from made-up words)
//   flashcard review     observation = "recalled it"
//                        hit ≈ 0.9, falseAlarm ≈ 0.35 (the card was studied)
//
// One step of Bayesian filtering moves the belief: the posterior is computed
// on a grid and matched back to a mean and variance. Early on (wide belief) a few
// signals move the level a lot; with hundreds behind it, little. Between
// sessions the variance grows a little per day, so the level can follow real
// progress.
//
// The same rule runs per word (wordPosterior): a word gets its own offset from
// the reader's level, moved by what the reader did with that word, its word
// family (Korean) or its characters (Chinese).

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const DAY_MS = 24 * 60 * 60 * 1000;

// Which version of the engine wrote a level-log row (ability_log.details
// .engine), so a level can be traced to the model that produced it. Bump it
// with every change to how signals move the level.
//   2.0  difficulty model v2 (2026-10-19)
//   2.1  word check widens every habit; lookups gated, once a day; no
//        wrong-way moves; P(look up | known) 0.10; level sample logged
//   2.2  batch refit (levelRefit.js) sets the level, both tap rates and an
//        honest uncertainty from the whole recent log
//   2.3  words shown with a translation aren't evidence; Chinese compounds
//        scored from their parts; HSK 7–9 spread by frequency
//   2.4  one meaning for the level (levelScale.js): a picked tier seeds where
//        the reader knows 85% of it, labels and words follow coverage, and a
//        reader's level runs from −4 to +5
//   2.5  words known count a band only past COUNT_FLOOR coverage (levelScale
//        countedShare): 0 at the bottom of the scale, so each Korean
//        frequency tier seeds its own, higher level (older Korean picks are
//        read as the same word count, see legacySeedTheta)
//   2.6  the level moves at most a small step a day once the reader is
//        established (dailyMoveLimit), whatever the number of signals or
//        refits; a word check or a picked level still sets it outright
export const LEVEL_ENGINE_VERSION = '2.6';

// Belief about the reader's level.
export const PRIOR_VARIANCE = 2.0;        // a reader we know nothing about (sd ≈ 1.4)
export const SEED_VARIANCE = 0.6;         // after the vocabulary picker (sd ≈ 0.8)
// A word check starts at least this unsure, so 28 answers can carry a reader
// the model had settled on (wrongly) anywhere on the scale.
export const CHECK_START_VARIANCE = PRIOR_VARIANCE;
export const MIN_VARIANCE = 0.02;
export const DRIFT_PER_DAY = 0.004;       // variance regained per day without signals
export const MAX_STEP = 0.6;              // no single signal moves the level further
// How far one word's real difficulty for a reader strays from its listed
// difficulty (variance on the logit scale). The reader's level is learned
// through that blur, which flattens P(known) by the probit factor below.
export const ITEM_VARIANCE = 0.6;
export const ITEM_SLOPE = 1 / Math.sqrt(1 + (Math.PI / 8) * ITEM_VARIANCE);

// Observation models (see the header).
// Readers also tap words they know: for the pinyin, the audio, or the
// sentence translation a tap opens. Real Chinese reading (2026-11) had 120
// taps on words like 的, 了 and 我们 in two weeks.
export const LOOKUP_GIVEN_KNOWN = 0.1;
export const CHECK_YES_GIVEN_KNOWN = 0.97;
export const GUESS_RATE_PRIOR = { yes: 1, total: 20 };     // 0.05
export const GUESS_RATE_MAX = 0.6;
export const REVIEW_RECALL_GIVEN_KNOWN = 0.9;
export const REVIEW_RECALL_GIVEN_UNKNOWN = 0.35;

// How far each kind of signal is trusted (a power on its likelihood).
// Reviews are of words the reader is deliberately studying, so they say less
// about the reader's general level than about the word.
/**
 * repeatWeight — how much a signal about a word the reader has already given
 * `previous` signals on counts toward their overall level. The level is about
 * how many words they know, so the same common word read past on every page
 * shouldn't outvote the rest; its own knowledge still updates fully.
 */
export const repeatWeight = (previous) => 1 / (1 + Math.max(0, Number(previous) || 0) / 3);

export const SIGNAL_WEIGHTS = {
    lookup: 1,
    pass: 1,
    check: 1,
    review: 0.5,
};

/**
 * observationModel — hit / false-alarm rates for a signal, given the reader's
 * learned rates.
 */
export const observationModel = (signal, { lookupRate, guessRate, knownTapRate } = {}) => {
    switch (signal) {
    case 'lookup':
    case 'pass':
        return {
            // The reader's own rate once a refit has learned it.
            hit: Number.isFinite(Number(knownTapRate)) && knownTapRate != null
                ? clamp(Number(knownTapRate), 0.005, 0.5)
                : LOOKUP_GIVEN_KNOWN,
            falseAlarm: clamp(Number(lookupRate) || 0.5, 0.05, 0.95),
        };
    case 'check':
        return {
            hit: CHECK_YES_GIVEN_KNOWN,
            falseAlarm: clamp(Number(guessRate) || 0.05, 0.01, GUESS_RATE_MAX),
        };
    case 'review':
        return { hit: REVIEW_RECALL_GIVEN_KNOWN, falseAlarm: REVIEW_RECALL_GIVEN_UNKNOWN };
    default:
        return null;
    }
};

/**
 * lookupCountsForLevel — whether a lookup may move the reader's level.
 *
 * Words read past are logged for the underlined words and for the known words
 * in the level sample (services/levelSample.js), not for other known words. A
 * lookup of one of those would be one-sided evidence: its tap is logged,
 * reading past it never is, so the easiest words looked "always looked up"
 * and pulled the level down. Such a lookup still teaches the word's own
 * knowledge (buildWordKnowledge), just not the level.
 */
export const lookupCountsForLevel = (theta, difficulty, stem = null) => (
    sigmoid(Number(theta) - Number(difficulty)) < UNDERLINE_KNOWN_CEILING || isLevelSample(stem)
);

/**
 * observedValue — the yes/no outcome a signal reports, in its model's terms:
 * 1 = looked up / said "know" / recalled.
 */
export const observedValue = (signal, outcome) => {
    if (signal === 'lookup') return 1;
    if (signal === 'pass') return 0;
    return outcome ? 1 : 0;
};

// Points the belief is evaluated on for each step: mean ± GRID_SDS standard
// deviations.
const GRID_POINTS = 61;
const GRID_SDS = 5;

/**
 * noisyBinaryStep — one filtering step for a belief N(mean, variance) on the
 * logit of P(known), given a noisy observation of "known".
 *
 * The posterior is computed exactly on a grid and matched back to a normal
 * (assumed-density filtering). A local (Laplace) step under-reacts to strong
 * evidence: three lookups of one word say far more than three small nudges.
 *
 * @param {object} args
 * @param {number} args.mean        current mean (theta, or a word's offset)
 * @param {number} args.variance    current variance
 * @param {number} args.offset      added to mean before the sigmoid (−difficulty)
 * @param {0|1}    args.observed
 * @param {number} args.hit         P(observed = 1 | known)
 * @param {number} args.falseAlarm  P(observed = 1 | unknown)
 * @param {number} [args.weight=1]  likelihood power (trust)
 * @returns {{mean:number, variance:number, delta:number, pKnown:number, pObserved:number}}
 */
export const noisyBinaryStep = ({
    mean,
    variance,
    offset = 0,
    observed,
    hit,
    falseAlarm,
    weight = 1,
    maxStep = MAX_STEP,
    // Below 1 flattens the curve: the listed difficulty is only an estimate
    // of how hard this particular word is (see ITEM_VARIANCE).
    slope = 1,
}) => {
    const m = Number(mean);
    const v = Math.max(MIN_VARIANCE, Number(variance));
    const sd = Math.sqrt(v);
    const w = Math.max(0, Number(weight) || 0);
    let total = 0;
    let first = 0;
    let second = 0;
    let predicted = 0;
    let priorTotal = 0;
    for (let i = 0; i < GRID_POINTS; i += 1) {
        const z = -GRID_SDS + (2 * GRID_SDS * i) / (GRID_POINTS - 1);
        const x = m + z * sd;
        const prior = Math.exp(-0.5 * z * z);
        const pk = sigmoid(slope * (x + offset));
        const p1 = clamp(hit * pk + falseAlarm * (1 - pk), 1e-9, 1 - 1e-9);
        const likelihood = (observed ? p1 : 1 - p1) ** w;
        const mass = prior * likelihood;
        total += mass;
        first += mass * x;
        second += mass * x * x;
        predicted += prior * p1;
        priorTotal += prior;
    }
    const pk = sigmoid(m + offset);
    const pObserved = predicted / priorTotal;
    if (!(total > 0)) {
        return { mean: m, variance: v, delta: 0, pKnown: pk, pObserved };
    }
    const postMean = first / total;
    const postVariance = Math.max(MIN_VARIANCE, Math.min(v, second / total - postMean * postMean));
    const delta = clamp(postMean - m, -maxStep, maxStep);
    return { mean: m + delta, variance: postVariance, delta, pKnown: pk, pObserved };
};

// ─── A stable level ───────────────────────────────────────────────────────────
//
// A reader's real level changes over weeks, not within an afternoon, but the
// estimate is noisy: one session of easy or hard text, a run of taps, or a
// refit that lands a little elsewhere could each move it, and several a day
// added up to a band. So reading and reviews may move the level only so far
// from where it stood when the day began. The fit still says where the level
// is heading; the level walks there a day at a time.
//
// A new reader is the exception: their level is a guess, so it may move
// freely at first, and the allowance halves every DAILY_MOVE_HALF_EVENTS
// signals down to DAILY_MOVE_SETTLED. A word check or a picked level is a
// deliberate measurement and is never held back.
export const DAILY_MOVE_NEW = 1;
export const DAILY_MOVE_SETTLED = 0.05;   // about a band in three weeks, at most
export const DAILY_MOVE_HALF_EVENTS = 300;

/** How far the level may move in a day for a reader with `eventCount` signals. */
export const dailyMoveLimit = (eventCount) => Math.max(
    DAILY_MOVE_SETTLED,
    DAILY_MOVE_NEW * 0.5 ** (Math.max(0, Number(eventCount) || 0) / DAILY_MOVE_HALF_EVENTS),
);

const dayOf = (at) => new Date(at).toISOString().slice(0, 10);

/**
 * The day's anchor: where the level stood when the day (UTC) began and how
 * far it may move from there. The allowance is fixed for the day, so signals
 * arriving during it never pull the level back.
 */
const anchorFor = (state, at) => {
    const day = dayOf(at);
    const anchor = state?.anchor;
    if (anchor && anchor.day === day && Number.isFinite(Number(anchor.theta)) && Number(anchor.limit) > 0) {
        return { theta: Number(anchor.theta), day, limit: Number(anchor.limit) };
    }
    return { theta: Number(state?.theta) || 0, day, limit: dailyMoveLimit(state?.eventCount) };
};

/** A fresh anchor at a level that was just measured (word check, picked level). */
const anchorAt = (theta, at, eventCount) => ({ theta, day: dayOf(at), limit: dailyMoveLimit(eventCount) });

/** Variance regained since the last signal, capped at the prior. */
export const driftVariance = (variance, lastAt, now, perDay = DRIFT_PER_DAY, cap = PRIOR_VARIANCE) => {
    const v = Number(variance);
    const last = new Date(lastAt ?? NaN).getTime();
    const t = new Date(now ?? NaN).getTime();
    if (!Number.isFinite(v)) return cap;
    if (!Number.isFinite(last) || !Number.isFinite(t) || t <= last) return v;
    return Math.min(cap, v + perDay * ((t - last) / DAY_MS));
};

// ─── Reader state ─────────────────────────────────────────────────────────────
//
// From reading alone, "rarely looks words up" can mean "knows more" or "taps
// less". A single running estimate of the lookup rate locks in its early,
// wrong guesses and drags the level with it. So the engine keeps one level
// belief per lookup habit (taps 10%, 20%, … 90% of unknown words), updates
// every one with each signal, and weighs them by how well each predicted what
// the reader actually did (habits from 7.5% to 92.5% in steps of 5%). Word checks and reviews don't depend on the habit,
// so they sort the hypotheses out quickly. The reader's level is the weighted
// mix.

export const LOOKUP_RATES = Array.from({ length: 18 }, (_, i) => Math.round((0.075 + i * 0.05) * 1000) / 1000);
// Mild prior preference for middling habits (Beta(1.5, 1.5) at each rate).
const LOOKUP_RATE_LOG_PRIOR = LOOKUP_RATES.map((r) => 0.5 * Math.log(r * (1 - r)));

const freshHypotheses = (theta, variance) => LOOKUP_RATES.map((rate, i) => ({
    rate,
    mean: theta,
    variance,
    logWeight: LOOKUP_RATE_LOG_PRIOR[i],
}));

const normalizedWeights = (hypotheses) => {
    const max = Math.max(...hypotheses.map((h) => h.logWeight));
    const raw = hypotheses.map((h) => Math.exp(h.logWeight - max));
    const total = raw.reduce((a, b) => a + b, 0);
    return raw.map((w) => w / total);
};

/** Mixture mean and variance of the hypotheses' level beliefs. */
const mixture = (hypotheses) => {
    const w = normalizedWeights(hypotheses);
    const mean = hypotheses.reduce((sum, h, i) => sum + w[i] * h.mean, 0);
    const second = hypotheses.reduce((sum, h, i) => sum + w[i] * (h.variance + h.mean * h.mean), 0);
    const rate = hypotheses.reduce((sum, h, i) => sum + w[i] * h.rate, 0);
    return { mean, variance: Math.max(MIN_VARIANCE, second - mean * mean), rate };
};

// lookup_model is the hypotheses array, or { hypotheses, knownTapRate (after
// a refit), anchor (the day's starting level, see dailyMoveLimit) }.
const parseLookupModel = (raw) => {
    try {
        const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (value && !Array.isArray(value) && typeof value === 'object') {
            const rate = Number(value.knownTapRate);
            const anchor = value.anchor;
            const anchorOk = anchor && typeof anchor.day === 'string'
                && Number.isFinite(Number(anchor.theta)) && Number(anchor.limit) > 0;
            return {
                hypotheses: parseHypotheses(value.hypotheses),
                knownTapRate: value.knownTapRate != null && Number.isFinite(rate) ? rate : null,
                anchor: anchorOk ? { theta: Number(anchor.theta), day: anchor.day, limit: Number(anchor.limit) } : null,
            };
        }
        return { hypotheses: parseHypotheses(value), knownTapRate: null, anchor: null };
    } catch {
        return { hypotheses: null, knownTapRate: null, anchor: null };
    }
};

const parseHypotheses = (raw) => {
    try {
        const list = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!Array.isArray(list) || list.length !== LOOKUP_RATES.length) return null;
        const ok = list.every((h) => [h.rate, h.mean, h.variance, h.logWeight].every((v) => Number.isFinite(Number(v))));
        return ok ? list.map((h) => ({
            rate: Number(h.rate), mean: Number(h.mean), variance: Number(h.variance), logWeight: Number(h.logWeight),
        })) : null;
    } catch {
        return null;
    }
};

const roundHypotheses = (hypotheses) => (hypotheses || []).map((h) => ({
    rate: h.rate,
    mean: Math.round(h.mean * 1e4) / 1e4,
    variance: Math.round(h.variance * 1e5) / 1e5,
    logWeight: Math.round(h.logWeight * 1e3) / 1e3,
}));

/**
 * The habits as stored in profile_ability.lookup_model (rounded JSON), with
 * the learned P(look up | known) once a refit has set one.
 */
export const serializeHypotheses = (hypotheses, knownTapRate = null, anchor = null) => {
    const hasRate = Number.isFinite(Number(knownTapRate)) && knownTapRate != null;
    if (!hasRate && !anchor) return JSON.stringify(roundHypotheses(hypotheses));
    return JSON.stringify({
        hypotheses: roundHypotheses(hypotheses),
        ...(hasRate ? { knownTapRate: Math.round(knownTapRate * 1e4) / 1e4 } : {}),
        ...(anchor ? { anchor: { theta: Math.round(anchor.theta * 1e4) / 1e4, day: anchor.day, limit: anchor.limit } } : {}),
    });
};

/**
 * readerState — the engine's view of a profile_ability row, with defaults for
 * a row from before v2 (no variance yet: its old event count says how settled
 * it is).
 */
export const readerState = (row) => {
    const theta = Number(row?.theta);
    const events = Number(row?.event_count) || 0;
    const storedVariance = Number(row?.theta_var);
    const variance = Number.isFinite(storedVariance) && storedVariance > 0
        ? storedVariance
        : (row ? Math.max(0.15, PRIOR_VARIANCE / (1 + events / 15)) : PRIOR_VARIANCE);
    const level = Number.isFinite(theta) ? clamp(theta, LEVEL_THETA_MIN, LEVEL_THETA_MAX) : 0;
    const model = parseLookupModel(row?.lookup_model);
    return {
        theta: level,
        variance,
        hypotheses: model.hypotheses || freshHypotheses(level, variance),
        knownTapRate: model.knownTapRate,
        anchor: model.anchor,
        guessYes: Number(row?.guess_yes) || 0,
        guessTotal: Number(row?.guess_total) || 0,
        lastEventAt: row?.last_event_at ?? row?.updated_at ?? null,
        eventCount: events,
    };
};

/**
 * The reader's lookup rate, P(look up | word unknown): the hypotheses'
 * rates weighted by how well each has predicted the reader so far.
 */
export const lookupRateOf = (state) => (
    state?.hypotheses?.length ? mixture(state.hypotheses).rate : 0.5
);

/** The reader's guess rate: how often they claim to know a made-up word. */
export const guessRateOf = (state) => clamp(
    (GUESS_RATE_PRIOR.yes + (state?.guessYes || 0))
        / (GUESS_RATE_PRIOR.total + (state?.guessTotal || 0)),
    0.01,
    GUESS_RATE_MAX,
);

/**
 * applySignal — fold one signal into the reader's state.
 *
 * @param {object} state      from readerState()
 * @param {object} signal
 * @param {'lookup'|'pass'|'check'|'review'|'pseudo'} signal.type
 * @param {number} [signal.difficulty]  word difficulty (not for 'pseudo')
 * @param {0|1}    [signal.outcome]     check: 1 = "know"; review: 1 = recalled;
 *                                      pseudo: 1 = claimed a made-up word
 * @param {string|Date} [signal.at]
 * @param {number} [signal.weight]  extra trust factor (repeatWeight)
 * @returns {{state:object, log:object|null}}  the new state and the log entry
 *          (null when the signal changes nothing).
 */
export const applySignal = (state, signal = {}) => {
    const at = signal.at ? new Date(signal.at).toISOString() : new Date().toISOString();
    const base = { ...state, hypotheses: state?.hypotheses || freshHypotheses(state?.theta ?? 0, state?.variance ?? PRIOR_VARIANCE) };

    if (signal.type === 'pseudo') {
        const next = {
            ...base,
            guessYes: base.guessYes + (signal.outcome ? 1 : 0),
            guessTotal: base.guessTotal + 1,
        };
        return {
            state: next,
            log: {
                signal: 'pseudo',
                outcome: signal.outcome ? 1 : 0,
                thetaBefore: base.theta,
                thetaAfter: base.theta,
                varianceBefore: base.variance,
                varianceAfter: base.variance,
                guessRate: guessRateOf(next),
                at,
            },
        };
    }

    const difficulty = Number(signal.difficulty);
    if (!observationModel(signal.type, {}) || !Number.isFinite(difficulty)) {
        return { state: base, log: null };
    }
    const guessRate = guessRateOf(base);
    const observed = observedValue(signal.type, signal.outcome);
    const extra = Number(signal.weight);
    const weight = (SIGNAL_WEIGHTS[signal.type] ?? 1) * (Number.isFinite(extra) && extra >= 0 ? extra : 1);
    const weightsBefore = normalizedWeights(base.hypotheses);
    let pObserved = 0;

    const hypotheses = base.hypotheses.map((h, i) => {
        const model = observationModel(signal.type, { lookupRate: h.rate, guessRate, knownTapRate: base.knownTapRate });
        const step = noisyBinaryStep({
            mean: h.mean,
            variance: driftVariance(h.variance, base.lastEventAt, at),
            offset: -difficulty,
            observed,
            hit: model.hit,
            falseAlarm: model.falseAlarm,
            weight,
            slope: ITEM_SLOPE,
        });
        pObserved += weightsBefore[i] * step.pObserved;
        const predicted = observed ? step.pObserved : 1 - step.pObserved;
        return {
            rate: h.rate,
            mean: clamp(step.mean, LEVEL_THETA_MIN, LEVEL_THETA_MAX),
            variance: step.variance,
            logWeight: h.logWeight + weight * Math.log(Math.max(1e-9, predicted)),
        };
    });
    // Keep the log weights near zero so they never overflow.
    const top = Math.max(...hypotheses.map((h) => h.logWeight));
    hypotheses.forEach((h) => { h.logWeight -= top; });

    const before = mixture(base.hypotheses);
    let after = mixture(hypotheses);
    // Reweighting the habits can shift the mixed level against the signal (a
    // word read past lowering it, a lookup raising it): what moved is the
    // habit, not the level. Undo that part of the shift.
    // A lookup says "unknown" (down); a pass, "know", "recalled" say up.
    const isReading = signal.type === 'lookup' || signal.type === 'pass';
    const direction = (isReading ? observed === 0 : observed === 1) ? 1 : -1;
    const shift = after.mean - before.mean;
    if (shift * direction < 0) {
        hypotheses.forEach((h) => {
            h.mean = clamp(h.mean - shift, LEVEL_THETA_MIN, LEVEL_THETA_MAX);
        });
        after = mixture(hypotheses);
    }
    // Reading and reviews move the level only so far in a day (see "A stable
    // level"). A word check is a measurement: the level follows it, and the
    // day starts over from there.
    let anchor;
    if (signal.type === 'check') {
        anchor = anchorAt(after.mean, at, base.eventCount + 1);
    } else {
        anchor = anchorFor(base, at);
        const held = clamp(after.mean, anchor.theta - anchor.limit, anchor.theta + anchor.limit);
        if (held !== after.mean) {
            const excess = after.mean - held;
            hypotheses.forEach((h) => {
                h.mean = clamp(h.mean - excess, LEVEL_THETA_MIN, LEVEL_THETA_MAX);
            });
            after = mixture(hypotheses);
        }
    }
    const next = {
        ...base,
        hypotheses,
        theta: after.mean,
        variance: after.variance,
        anchor,
        lastEventAt: at,
        eventCount: base.eventCount + 1,
    };

    return {
        state: next,
        log: {
            signal: signal.type,
            outcome: observed,
            difficulty,
            pKnown: sigmoid(base.theta - difficulty),
            pObserved,
            thetaBefore: base.theta,
            thetaAfter: next.theta,
            varianceBefore: driftVariance(base.variance, base.lastEventAt, at),
            varianceAfter: next.variance,
            lookupRate: signal.type === 'lookup' || signal.type === 'pass' ? before.rate : null,
            at,
        },
    };
};

// A refit's estimate is itself unsure by more than a band (sd ~0.5-0.8), so
// applying it outright swung the label between neighbouring bands from day to
// day (HSK 5 one day, HSK 6 the next) and re-graded the book under the
// reader. An established level moves toward the fit within the day's
// allowance (dailyMoveLimit), however many refits run that day. Real progress
// still arrives, a step a day; jitter mostly doesn't.

/**
 * applyRefit — set the level from a batch refit (services/levelRefit.js):
 * every habit's belief moves to the fitted level and uncertainty, the habits
 * are re-weighed around the fitted lookup rate, and the learned P(look up |
 * known) is kept for the online updates that follow. An established level
 * moves toward the fit within the day's allowance (dailyMoveLimit).
 */
export const applyRefit = (state, fit, { at } = {}) => {
    const fitted = clamp(Number(fit.theta), LEVEL_THETA_MIN, LEVEL_THETA_MAX);
    const previous = Number(state?.theta);
    const when = at ? new Date(at).toISOString() : new Date().toISOString();
    // A level we know next to nothing about yet (still near the
    // PRIOR_VARIANCE a fresh reader starts with) takes the fit as it is.
    const settled = Number.isFinite(previous) && Number(state?.variance) < 1;
    const anchor = settled ? anchorFor(state, when) : anchorAt(fitted, when, state?.eventCount);
    const theta = clamp(
        clamp(fitted, anchor.theta - anchor.limit, anchor.theta + anchor.limit),
        LEVEL_THETA_MIN,
        LEVEL_THETA_MAX,
    );
    const variance = Math.max(MIN_VARIANCE, Number(fit.variance));
    const spread = 0.06;
    const hypotheses = LOOKUP_RATES.map((rate, i) => ({
        rate,
        mean: theta,
        variance,
        logWeight: LOOKUP_RATE_LOG_PRIOR[i] - ((rate - Number(fit.lookupRate)) ** 2) / (2 * spread * spread),
    }));
    const top = Math.max(...hypotheses.map((h) => h.logWeight));
    hypotheses.forEach((h) => { h.logWeight -= top; });
    return {
        ...state,
        hypotheses,
        theta,
        variance,
        knownTapRate: Number(fit.knownTapRate),
        anchor,
        lastEventAt: at ? new Date(at).toISOString() : (state?.lastEventAt ?? new Date().toISOString()),
    };
};

/**
 * widenState — make the level at least `variance` unsure, keeping where it
 * is. Every habit's belief widens: they are what the signals update, so
 * widening only the mixed summary would change nothing.
 */
export const widenState = (state, variance) => {
    const v = Number(variance) || 0;
    const base = state?.hypotheses || freshHypotheses(state?.theta ?? 0, Math.max(v, state?.variance ?? PRIOR_VARIANCE));
    const hypotheses = base.map((h) => ({ ...h, variance: Math.max(h.variance, v) }));
    return { ...state, hypotheses, variance: mixture(hypotheses).variance };
};

/**
 * seedState — set the level from the picker or a word check: the old
 * learned rates stay, the belief restarts at the given mean and variance.
 */
export const seedState = (state, { theta, variance = SEED_VARIANCE, at } = {}) => {
    const level = clamp(Number(theta) || 0, LEVEL_THETA_MIN, LEVEL_THETA_MAX);
    const hypotheses = (state?.hypotheses || freshHypotheses(level, variance)).map((h) => ({
        ...h, mean: level, variance,
    }));
    const when = at ? new Date(at).toISOString() : new Date().toISOString();
    return {
        ...state,
        hypotheses,
        theta: level,
        variance,
        // A picked level is where the day starts over from.
        anchor: anchorAt(level, when, state?.eventCount),
        lastEventAt: when,
    };
};

// ─── Word difficulty ──────────────────────────────────────────────────────────

// Zipf frequency (log10 uses per billion words) mapped onto the difficulty
// axis: ~6.5 (사람, 我们) is as easy as the scale goes, ~2.5 as hard.
export const ZIPF_EASY = 6.5;
export const ZIPF_HARD = 2.5;
// How much easier a Korean loanword is than its frequency and level say: it is
// spelled out in Hangul and often recognisable from English.
export const LOANWORD_EASE = 0.8;
// Weight of the level band against frequency when both are known.
export const BAND_WEIGHT = 0.5;

export const difficultyFromZipf = (zipf) => {
    const z = Number(zipf);
    if (zipf == null || zipf === '' || !Number.isFinite(z)) return null;
    const scaled = (ZIPF_EASY - z) / (ZIPF_EASY - ZIPF_HARD);
    return ABILITY_THETA_MIN + clamp(scaled, 0, 1) * (ABILITY_THETA_MAX - ABILITY_THETA_MIN);
};

// HSK 3.0 puts levels 7–9 in one band of 9,085 words, half of all graded
// Chinese vocabulary, which the scale would put at the very top (+3). Within
// that band a word's place follows how common it is, from the HSK 6 position
// (+2, the most common: 走廊, 一眼) to the top (the rarest), as the finer Korean
// percentile does for Korean.
const ZH_TOP_BAND = 7;
const ZH_TOP_BAND_ZIPF = { common: 5.0, rare: 3.0 };
const zhTopBandDifficulty = (zipf) => {
    const rareness = (ZH_TOP_BAND_ZIPF.common - zipf) / (ZH_TOP_BAND_ZIPF.common - ZH_TOP_BAND_ZIPF.rare);
    return ABILITY_THETA_MAX - 1 + clamp(rareness, 0, 1);
};

const finiteOrNull = (value) => {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
};

/**
 * wordDifficulty — one word's difficulty on the ability scale, from its level
 * band (or the finer Korean percentile), how common it is, and whether it is a
 * Korean loanword.
 *
 * @returns {{difficulty:number, graded:boolean, parts:object}}
 *          graded = false when nothing is known about the word (the hardest
 *          value is used then).
 */
export const wordDifficulty = ({
    language,
    levelRank = null,
    percentile = null,
    zipf = null,
    loanword = false,
} = {}) => {
    const pct = finiteOrNull(percentile);
    const rank = finiteOrNull(levelRank);
    const frequency = difficultyFromZipf(zipf);
    let band = pct != null
        ? difficultyFromPercentile(pct)
        : (rank != null ? difficultyFromLevelRank(language, rank) : null);
    if (pct == null && rank === ZH_TOP_BAND && String(language || '').startsWith('zh') && frequency != null) {
        band = zhTopBandDifficulty(Number(zipf));
    }
    let difficulty;
    if (band != null && frequency != null) {
        difficulty = BAND_WEIGHT * band + (1 - BAND_WEIGHT) * frequency;
    } else {
        difficulty = band ?? frequency;
    }
    const graded = difficulty != null;
    if (!graded) difficulty = OOV_DIFFICULTY;
    const isLoan = String(language || '').startsWith('ko') && (loanword === true || Number(loanword) === 1);
    if (isLoan) difficulty -= LOANWORD_EASE;
    return {
        difficulty: clamp(difficulty, ABILITY_THETA_MIN, ABILITY_THETA_MAX),
        graded,
        parts: { band, frequency, loanword: isLoan },
    };
};

// ─── Chinese compounds ────────────────────────────────────────────────────────
//
// A word's listed difficulty comes from its own level and frequency. For a
// Chinese compound made of easy parts that is far too hard: 吃掉 (eat + away),
// 脱下 (take + off) and 野孩子 (wild + child) are rare as wholes, so they scored
// at or near the top of the scale, yet anyone who knows the parts reads them.
// The word splitter (jieba) produces many such words. Two kinds are scored
// from their parts:
//   verb + complement  (吃掉, 塞进, 铐起来): the head's difficulty, a little more
//   three-character compounds (面包店, 垃圾桶, 野孩子): the harder part's, a
//                     little more
// Four-character words are left alone: most are idioms (灵机一动), whose
// meaning doesn't follow from their parts. A compound is never made harder,
// and a word with its own difficulty is made at most MAX_COMPOUND_EASE
// easier: some are idioms too (想开 "get over it", 得了 "that's enough") and
// would otherwise drop to beginner level. Unvalidated so far: the only long
// log was read with translations shown, which hides what difficulty predicts.

const ZH_COMPLEMENTS = [
    '起来', '下来', '上来', '出来', '进来', '回来', '过来', '过去', '下去', '上去', '出去', '进去',
    '掉', '下', '上', '出', '进', '起', '回', '过', '着', '了', '完', '好', '到', '住', '开', '走', '成',
];
export const COMPLEMENT_EXTRA = 0.2;
export const COMPOUND_EXTRA = 0.4;
export const MAX_COMPOUND_EASE = 1.5;

/** The ways a Chinese word could split into parts worth scoring it by. */
export const compoundSplits = (language, stem) => {
    const word = String(stem || '').trim();
    if (!String(language || '').startsWith('zh') || word.length < 2 || word.length > 4) return [];
    const splits = [];
    ZH_COMPLEMENTS.forEach((complement) => {
        if (word.length > complement.length && word.endsWith(complement)) {
            splits.push({ kind: 'complement', parts: [word.slice(0, -complement.length), complement] });
        }
    });
    if (word.length === 3) {
        splits.push({ kind: 'compound', parts: [word.slice(0, 1), word.slice(1)] });
        splits.push({ kind: 'compound', parts: [word.slice(0, 2), word.slice(2)] });
    }
    return splits;
};

/**
 * compoundDifficulty — a Chinese word's difficulty from its parts, when that
 * is easier than its own (or it has none).
 *
 * @param {string} language
 * @param {string} stem
 * @param {(part: string) => number|null} difficultyOf  a part's graded
 *        difficulty, or null when nothing is known about it
 * @param {number|null} [own]  the word's own graded difficulty, if any
 * @returns {{ difficulty: number, parts: string[] }|null}
 */
export const compoundDifficulty = (language, stem, difficultyOf, own = null) => {
    let best = null;
    compoundSplits(language, stem).forEach(({ kind, parts }) => {
        const [head, tail] = parts.map((part) => difficultyOf(part));
        let value = null;
        if (kind === 'complement' && Number.isFinite(head)) {
            value = head + COMPLEMENT_EXTRA;
        } else if (kind === 'compound' && Number.isFinite(head) && Number.isFinite(tail)) {
            value = Math.max(head, tail) + COMPOUND_EXTRA;
        }
        if (value != null && Number.isFinite(own)) value = Math.max(value, own - MAX_COMPOUND_EASE);
        if (value != null && (!best || value < best.difficulty)) {
            best = { difficulty: clamp(value, ABILITY_THETA_MIN, ABILITY_THETA_MAX), parts };
        }
    });
    return best && (!Number.isFinite(own) || best.difficulty < own) ? best : null;
};

// ─── Per-word knowledge ───────────────────────────────────────────────────────

// A word's own offset from the reader's level starts at 0 with this variance:
// wide, because whether one word is known varies a lot around the level.
export const WORD_PRIOR_VARIANCE = 2.0;
export const WORD_DRIFT_PER_DAY = 0.02;
// Saving a word means the reader is working on it.
export const SAVED_WORD_OFFSET = -0.4;
// A word the reader marked "I know this word" (services/knownWords.js) is
// taken off the page outright; for its family (Korean) or the words sharing
// its characters (Chinese) it counts as this much of a "know it" check answer.
export const KNOWN_MARK_WEIGHT = 0.5;
// How much of a word family's (Korean) or the characters' (Chinese) offset a
// word starts from.
export const FAMILY_SHARE = 0.5;
export const CHARACTER_SHARE = 0.6;
// Share of the word's and the reader's variance that pulls a shade toward 0.5.
export const UNCERTAINTY_SHADE = 0.25;

const KOREAN_DERIVING_SUFFIXES = ['하다', '되다', '시키다', '스럽다', '롭다', '적', '히'];
const HAN_CHAR = /[一-鿿]/;

/**
 * groupKeys — the groups a word shares knowledge with: its Korean family
 * (공부하다 → 공부) or its Chinese characters (厮杀 → 厮, 杀).
 */
export const groupKeys = (language, stem) => {
    const word = String(stem || '').trim();
    if (!word) return [];
    const lang = String(language || '');
    if (lang.startsWith('zh')) {
        return Array.from(new Set(Array.from(word).filter((ch) => HAN_CHAR.test(ch)))).map((ch) => `c:${ch}`);
    }
    if (lang.startsWith('ko')) {
        for (const suffix of KOREAN_DERIVING_SUFFIXES) {
            if (word.endsWith(suffix) && word.length > suffix.length + 1) {
                return [`f:${word.slice(0, -suffix.length)}`];
            }
        }
        return [`f:${word}`];
    }
    return [];
};

// An event's own weight (a word marked known counts as part of a check).
const eventWeight = (event) => {
    const w = Number(event?.weight);
    return Number.isFinite(w) && w >= 0 ? w : 1;
};

const toTime = (value) => {
    const t = new Date(value).getTime();
    return Number.isFinite(t) ? t : null;
};

/**
 * replayOffset — run a word's (or a group's) signals through the filter, in
 * time order, as an offset from the reader's level.
 *
 * @param {object[]} events  { type, outcome, n, at, base } — `base` is
 *        theta − difficulty for the word the event was about
 * @returns {{mean:number, variance:number, count:number}}
 */
export const replayOffset = (events, {
    priorMean = 0,
    priorVariance = WORD_PRIOR_VARIANCE,
    lookupRate = 0.5,
    guessRate = 0.05,
    weight = 1,
    now = Date.now(),
} = {}) => {
    let mean = priorMean;
    let variance = priorVariance;
    let lastAt = null;
    let count = 0;
    const ordered = [...(events || [])]
        .filter((e) => toTime(e.at) != null)
        .sort((a, b) => toTime(a.at) - toTime(b.at));
    for (const event of ordered) {
        const model = observationModel(event.type, { lookupRate, guessRate });
        if (!model) continue;
        const t = toTime(event.at);
        if (lastAt != null) {
            variance = Math.min(priorVariance, variance + WORD_DRIFT_PER_DAY * ((t - lastAt) / DAY_MS));
        }
        lastAt = t;
        const times = Math.max(1, Math.min(20, Math.round(Number(event.n) || 1)));
        for (let i = 0; i < times; i += 1) {
            const step = noisyBinaryStep({
                mean,
                variance,
                offset: Number(event.base) || 0,
                observed: observedValue(event.type, event.outcome),
                hit: model.hit,
                falseAlarm: model.falseAlarm,
                weight: weight * (SIGNAL_WEIGHTS[event.type] ?? 1) * eventWeight(event),
                maxStep: 1.5,
            });
            mean = step.mean;
            variance = step.variance;
            count += 1;
        }
    }
    if (lastAt != null) {
        variance = Math.min(priorVariance, variance + WORD_DRIFT_PER_DAY * Math.max(0, (now - lastAt) / DAY_MS));
    }
    return { mean, variance, count };
};

/**
 * pKnownWithUncertainty — P(known) averaged over what we are unsure of (the
 * probit approximation): an uncertain word is pulled toward 0.5.
 */
export const pKnownWithUncertainty = (logit, variance) => (
    sigmoid(logit / Math.sqrt(1 + (Math.PI / 8) * Math.max(0, variance)))
);

/**
 * buildWordKnowledge — per-word P(known) for a set of words, using each
 * word's own history and what it shares with its family or characters.
 *
 * @param {object} args
 * @param {string} args.language
 * @param {{theta:number, variance:number, lookupRate:number, guessRate:number}} args.reader
 * @param {Map<string, number>} args.difficulties  stem → difficulty, for every
 *        stem that appears in `events` or `words`
 * @param {object[]} args.events  { stem, type, outcome, n, at } (daily groups)
 * @param {Set<string>} [args.saved]  saved stems
 * @param {Map<string, string>} [args.known]  stems marked known → when. They
 *        teach their family / characters (a part-weight check answer), not
 *        the word itself: the readers hide a known word's mark outright, and
 *        unmarking it should bring back the shade the model gives it.
 * @param {number} [args.now]
 * @returns {(stem:string) => {p:number, offset:number, variance:number, ownSignals:number}}
 */
export const buildWordKnowledge = ({
    language,
    reader,
    difficulties,
    events = [],
    saved = new Set(),
    known = new Map(),
    now = Date.now(),
}) => {
    const theta = Number(reader?.theta) || 0;
    const readerVariance = Number(reader?.variance) || 0;
    const rates = { lookupRate: reader?.lookupRate ?? 0.5, guessRate: reader?.guessRate ?? 0.05, now };
    const baseOf = (stem) => theta - (difficulties.get(stem) ?? OOV_DIFFICULTY);

    const byStem = new Map();
    const byGroup = new Map();
    for (const event of events) {
        const stem = typeof event?.stem === 'string' ? event.stem.trim() : '';
        if (!stem || !observationModel(event.type, rates)) continue;
        const entry = { ...event, base: baseOf(stem) };
        if (!byStem.has(stem)) byStem.set(stem, []);
        byStem.get(stem).push(entry);
        for (const key of groupKeys(language, stem)) {
            if (!byGroup.has(key)) byGroup.set(key, []);
            byGroup.get(key).push(entry);
        }
    }

    if (known instanceof Map) {
        known.forEach((at, rawStem) => {
            const stem = String(rawStem || '').trim();
            if (!stem) return;
            const entry = {
                stem, type: 'check', outcome: 1, n: 1, at, weight: KNOWN_MARK_WEIGHT, base: baseOf(stem),
            };
            for (const key of groupKeys(language, stem)) {
                if (!byGroup.has(key)) byGroup.set(key, []);
                byGroup.get(key).push(entry);
            }
        });
    }

    const groupCache = new Map();
    const groupOffset = (key) => {
        if (!groupCache.has(key)) {
            const list = byGroup.get(key);
            groupCache.set(key, list ? replayOffset(list, rates).mean : 0);
        }
        return groupCache.get(key);
    };

    const isZh = String(language || '').startsWith('zh');
    const share = isZh ? CHARACTER_SHARE : FAMILY_SHARE;
    const cache = new Map();

    return (rawStem) => {
        const stem = String(rawStem || '').trim();
        if (cache.has(stem)) return cache.get(stem);
        const keys = groupKeys(language, stem);
        // A Chinese word is as unknown as its least-known character; a Korean
        // word starts from its family.
        let groupMean = 0;
        if (keys.length > 0) {
            const offsets = keys.map(groupOffset);
            groupMean = isZh ? Math.min(...offsets) : offsets[0];
        }
        const own = byStem.get(stem) || [];
        // The group's offset already includes the word's own signals, so a
        // word with its own history starts from half the usual share of it.
        const groupShare = own.length > 0 ? share * 0.5 : share;
        const priorMean = groupShare * groupMean + (saved.has(stem) ? SAVED_WORD_OFFSET : 0);
        const posterior = own.length > 0
            ? replayOffset(own, { ...rates, priorMean })
            : { mean: priorMean, variance: WORD_PRIOR_VARIANCE, count: 0 };
        const logit = baseOf(stem) + posterior.mean;
        // Only part of the uncertainty flattens the shade: the difficulty
        // scale already reflects how much words of a level vary.
        const result = {
            p: pKnownWithUncertainty(logit, UNCERTAINTY_SHADE * (posterior.variance + readerVariance)),
            offset: posterior.mean,
            variance: posterior.variance,
            ownSignals: posterior.count,
        };
        cache.set(stem, result);
        return result;
    };
};

const EVENT_SIGNALS = { lookup: 'lookup', exposure: 'pass', review: 'review', check: 'check' };

/**
 * signalsFromEvidenceRows — turn grouped interaction_events rows
 * ({ stem, event_type, outcome, day, n, last_at }) into engine events, the
 * set of currently saved stems and the stems currently marked known
 * (stem → when; the newer of 'known' / 'unknown' decides).
 */
export const signalsFromEvidenceRows = (rows = []) => {
    const events = [];
    const saveTimes = new Map();
    const knownTimes = new Map();
    for (const row of rows || []) {
        const stem = typeof row?.stem === 'string' ? row.stem.trim() : '';
        if (!stem) continue;
        const type = row.event_type ?? row.eventType;
        const at = row.last_at ?? row.lastAt ?? (row.day ? `${row.day}T12:00:00Z` : null);
        if (type === 'save' || type === 'unsave') {
            const t = toTime(at) ?? 0;
            const current = saveTimes.get(stem) || { save: -1, unsave: -1 };
            current[type] = Math.max(current[type], t);
            saveTimes.set(stem, current);
            continue;
        }
        if (type === 'known' || type === 'unknown') {
            const t = toTime(at) ?? 0;
            const current = knownTimes.get(stem) || { known: -1, unknown: -1, at: null };
            if (t > current[type]) {
                current[type] = t;
                if (type === 'known') current.at = at;
            }
            knownTimes.set(stem, current);
            continue;
        }
        const signal = EVENT_SIGNALS[type];
        if (!signal) continue;
        events.push({ stem, type: signal, outcome: row.outcome, n: Number(row.n) || 1, at });
    }
    const saved = new Set();
    saveTimes.forEach((times, stem) => {
        if (times.save > times.unsave) saved.add(stem);
    });
    const known = new Map();
    knownTimes.forEach((times, stem) => {
        if (times.known > times.unknown) known.set(stem, times.at);
    });
    return { events, saved, known };
};
