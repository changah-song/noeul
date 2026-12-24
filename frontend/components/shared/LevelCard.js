import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { fontFamilies, radii, useTheme } from '../../theme';
import { useTranslation } from '../../hooks/useTranslation';
import { formatNumber } from '../../services/interfaceLanguage';
import { fetchCloudLevelHistory } from '../../services/abilityLogCloudSync';
import {
    getLevelStartLog,
    getProfileAbility,
    onReaderLevelChanged,
} from '../../services/Database';
import {
    beginnerLevelLabel,
    describeLevel,
    levelRange,
    startingTheta,
    stickyLevelPlace,
    wordGoal,
    wordsForTheta,
} from '../../services/levelSummary';
import { loadMilestones, markGoalCelebrated, recordGoal } from '../../services/levelMilestones';
import { beginnerWords, isBeginnerTheta } from '../../services/vocabSizeLevels';
import Appear from '../ui/Appear';
import Fold from '../ui/Fold';
import Placeholder from '../ui/Placeholder';

// Below this many signals the estimate is still mostly the starting point
// (no word goals are counted yet).
const EARLY_EVENTS = 20;
const KO_BANDS = ['bookLevel.koBeginner', 'bookLevel.koIntermediate', 'bookLevel.koAdvanced'];
// The level label last shown, per profile and language: it only changes once
// the level is clearly past a boundary (levelSummary.stickyLevelPlace).
const shownPlaceStorageKey = (ownerId, profileId, language) => `level.shownPlace.v1:${ownerId ?? ''}:${profileId ?? ''}:${language ?? ''}`;

/**
 * LevelCard — Profile's "Your level": the level on the language's own scale
 * (Korean's reading levels, HSK, CEFR), about how many words the reader
 * knows and the likely range, where they started (set once, at onboarding),
 * and a quiet congratulations when the estimate passes a round number of
 * words. The level isn't set here: "Underlines feel off?" (`onAdjust`) offers
 * the underline slider or the word check instead.
 */
const LevelCard = ({ ownerId, profileId, language, userId, onAdjust }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const [ability, setAbility] = useState(null);
    const [startTheta, setStartTheta] = useState(null);
    const [milestones, setMilestones] = useState(null);
    const [version, setVersion] = useState(0);
    const [loaded, setLoaded] = useState(false);
    // undefined: not read yet; null: nothing shown before.
    const [shownKey, setShownKey] = useState(undefined);

    useEffect(() => {
        let cancelled = false;
        AsyncStorage.getItem(shownPlaceStorageKey(ownerId, profileId, language))
            .catch(() => null)
            .then((value) => {
                if (!cancelled) setShownKey(value || null);
            });
        return () => {
            cancelled = true;
        };
    }, [language, ownerId, profileId]);

    useEffect(() => onReaderLevelChanged(() => setVersion((value) => value + 1)), []);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const [row, localStart, cloud] = await Promise.all([
                getProfileAbility({ ownerId, profileId, language }).catch(() => null),
                getLevelStartLog({ ownerId, profileId, language }).catch(() => []),
                // Where they started may only be in the account (a new phone).
                userId ? fetchCloudLevelHistory(userId, language) : { startRows: [] },
            ]);
            const startLog = [...localStart, ...cloud.startRows]
                .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
            const rowTheta = Number(row?.theta);
            let record = await loadMilestones(ownerId, profileId, language);
            // Word goals count once reading (not just the starting point) has
            // moved the estimate, and not below the first tier: the expected
            // vocabulary there is mostly the model's floor, not words learned.
            if (Number.isFinite(rowTheta) && (Number(row?.event_count) || 0) >= EARLY_EVENTS
                && !isBeginnerTheta(language, rowTheta)) {
                const { reached } = wordGoal(wordsForTheta(language, rowTheta));
                ({ record } = await recordGoal(ownerId, profileId, language, reached));
            }
            if (cancelled) return;
            setAbility(row);
            setStartTheta(startingTheta(startLog, language));
            setMilestones(record);
            setLoaded(true);
        })();
        return () => {
            cancelled = true;
        };
    }, [language, ownerId, profileId, userId, version]);

    const theta = Number(ability?.theta);
    const variance = Number(ability?.theta_var ?? 2);
    const events = Number(ability?.event_count) || 0;
    const hasEstimate = Number.isFinite(theta);
    const range = hasEstimate ? levelRange(theta, variance) : null;
    const described = range ? describeLevel(language, range) : null;
    const startDescribed = startTheta != null
        ? describeLevel(language, { estimate: startTheta, low: startTheta, high: startTheta })
        : null;

    const placeName = useCallback((place) => {
        if (place.beginner) return beginnerLevelLabel(language, t);
        if (place.scale === 'ko') {
            return `${t(KO_BANDS[Math.ceil(place.rank / 2) - 1])} ${((place.rank - 1) % 2) + 1}`;
        }
        return place.label;
    }, [language, t]);
    const wordsText = useCallback((item) => {
        if (item?.beginner?.estimate) return beginnerLevelLabel(language, t);
        return item?.kind === 'words'
            ? t('level.words', { words: formatNumber(item.estimate) })
            : item?.estimate ?? '';
    }, [language, t]);
    // The likely range: below the first tier reads as its name, and a range
    // reaching up from there as "up to ..." (Korean's word counts).
    const rangeText = (item) => {
        if (!item) return null;
        const { beginner } = item;
        if (beginner?.low && beginner?.high) return null;
        if (item.kind === 'words') {
            if (beginner?.low) return t('level.wordsUpTo', { high: formatNumber(item.high) });
            if (item.low === item.high) return null;
            return t('level.wordsRange', { low: formatNumber(item.low), high: formatNumber(item.high) });
        }
        const low = beginner?.low ? beginnerLevelLabel(language, t) : item.low;
        if (low === item.high) return null;
        return t('level.tierRange', { low, high: item.high });
    };

    const sticky = hasEstimate && shownKey !== undefined ? stickyLevelPlace(language, theta, shownKey) : null;
    useEffect(() => {
        if (!sticky?.key || sticky.key === shownKey) return;
        setShownKey(sticky.key);
        AsyncStorage.setItem(shownPlaceStorageKey(ownerId, profileId, language), sticky.key).catch(() => {});
    }, [language, ownerId, profileId, shownKey, sticky?.key]);

    const celebratedRef = useRef(null);
    if (!described || !sticky) {
        if (loaded && shownKey !== undefined) return null;
        // The card's own shape while the level is read.
        return (
            <View style={styles.card}>
                <Placeholder colors={colors} width="56%" height={19} style={styles.waitingEstimate} />
                <Placeholder colors={colors} width="42%" height={11} style={styles.waitingMeta} />
                <Placeholder colors={colors} width="50%" height={11} style={styles.waitingMeta} />
                <View style={styles.hairline} />
                <View style={styles.adjust}>
                    <Placeholder colors={colors} width="36%" height={12} />
                </View>
            </View>
        );
    }

    const { place } = sticky;
    const words = wordsForTheta(language, theta) ?? 0;
    const rangeLine = rangeText(described);
    const bestReached = (milestones?.reached ?? [])
        .reduce((best, item) => Math.max(best, Number(item.words) || 0), 0);
    const celebrate = bestReached > (milestones?.celebrated ?? 0) ? bestReached : null;
    // The words stay while it folds away.
    if (celebrate) celebratedRef.current = celebrate;
    const closeCelebration = () => {
        markGoalCelebrated(ownerId, profileId, language, celebrate);
        setMilestones((current) => (current ? { ...current, celebrated: celebrate } : current));
    };

    return (
        <Appear style={styles.card}>
            <Fold open={Boolean(celebrate)}>
                <View style={styles.celebration} accessibilityLiveRegion="polite">
                    <Feather name="award" size={20} color={colors.surface} />
                    <Text style={styles.celebrationTitle}>
                        {t('level.goalReachedTitle', { words: formatNumber(celebratedRef.current ?? 0) })}
                    </Text>
                    <TouchableOpacity
                        onPress={closeCelebration}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        accessibilityRole="button"
                        accessibilityLabel={t('common.close')}
                    >
                        <Feather name="x" size={18} color={colors.surface} />
                    </TouchableOpacity>
                </View>
            </Fold>

            {/* About how many words, with the level as a quiet label on the right. */}
            <View style={styles.headRow}>
                <Text style={styles.estimate}>
                    {described.beginner?.estimate
                        ? t('level.beginnerWords', { words: formatNumber(beginnerWords(language)) })
                        : t('level.words', {
                            words: formatNumber(described.kind === 'words' ? described.estimate : Math.round(words)),
                        })}
                </Text>
                <Text style={styles.levelName} numberOfLines={1}>{placeName(place)}</Text>
            </View>
            {rangeLine ? <Text style={styles.meta}>{rangeLine}</Text> : null}
            <Text style={styles.meta}>
                {events < EARLY_EVENTS ? t('level.early') : t('level.basedOn', { count: formatNumber(events) })}
            </Text>

            {startDescribed ? (
                <Text style={styles.meta}>{t('level.started', { level: wordsText(startDescribed) })}</Text>
            ) : null}
            {onAdjust ? (
                <>
                    <View style={styles.hairline} />
                    <TouchableOpacity
                        onPress={onAdjust}
                        style={styles.adjust}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                    >
                        <Text style={styles.adjustText} numberOfLines={1}>{t('level.adjust')}</Text>
                        <Feather name="chevron-right" size={17} color={colors.textTertiary} />
                    </TouchableOpacity>
                </>
            ) : null}
        </Appear>
    );
};

const createStyles = (colors) => ({
    card: {
        marginHorizontal: 24,
        borderRadius: radii.control,
        borderWidth: 1,
        borderColor: colors.divider,
        backgroundColor: colors.surface,
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 4,
    },
    waitingEstimate: {
        marginTop: 4,
        marginBottom: 3,
    },
    waitingMeta: {
        marginTop: 11,
    },
    celebration: {
        marginBottom: 14,
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderRadius: radii.control,
        backgroundColor: colors.text,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    celebrationTitle: {
        flex: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
        color: colors.surface,
    },
    headRow: {
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 12,
    },
    estimate: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 20,
        lineHeight: 26,
        color: colors.text,
    },
    levelName: {
        flexShrink: 0,
        maxWidth: '50%',
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    meta: {
        marginTop: 4,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    hairline: {
        height: 1,
        marginTop: 14,
        backgroundColor: colors.divider,
    },
    adjust: {
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
    },
    adjustText: {
        flex: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 20,
        color: colors.text,
    },
});

export default LevelCard;
