import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    Animated,
    AppState,
    BackHandler,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    useWindowDimensions,
    View,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { AuthModal } from './Auth';
import VocabLevelModal from '../components/shared/VocabLevelModal';
import WordCheckModal, { OptionSheet } from '../components/shared/WordCheckModal';
import { useAppContext } from '../contexts/AppContext';
import { useTranslation } from '../hooks/useTranslation';
import {
    getActiveTargetLanguageOptionId,
    getInterfaceLanguageLabel,
    KRDICT_INTERFACE_LANGUAGE_OPTIONS,
    TARGET_LANGUAGE_OPTIONS,
} from '../constants/languages';
import { BEGINNER_SEED_VARIANCE, BEGINNER_THETA, hasVocabSizeGrid } from '../services/vocabSizeLevels';
import { nearestRankForTheta } from '../services/calibrationQuiz';
import { setProfileAbilityFromVocab } from '../services/Database';
import { useLocalOwner } from '../contexts/LocalOwnerContext';
import { DEFAULT_GOAL_MINUTES, GOAL_OPTIONS, setGoalMinutes } from '../services/readingGoal';
import { hasWordCheck } from '../services/wordCheck';
import { hasNowPlayingAccess, nowPlayingSupported, openNowPlayingAccess } from '../services/nowPlaying';
import ReaderGuide from '../components/Guide/ReaderGuide';
import StepSlide from '../components/Onboarding/StepSlide';
import Fold from '../components/ui/Fold';
import { MOTION } from '../components/ui/motion';
import usePresence from '../hooks/usePresence';
import useReduceMotion from '../hooks/useReduceMotion';
import { fontFamilies, radii, useTheme } from '../theme';
import { markReaderGuideSkipped } from '../services/saveNudge';
// One entry per bundled book (generate_catalog_levels.py), with its language:
// how many free books each language starts with, so the cards stay right as
// books are added. (The catalog itself pulls in the book texts.)
const BUNDLED_BOOK_LEVELS = require('../assets/data/public-domain/levels.generated.json');
const BUNDLED_BOOK_COUNTS = Object.values(BUNDLED_BOOK_LEVELS).reduce((counts, book) => {
    if (book?.language) counts[book.language] = (counts[book.language] ?? 0) + 1;
    return counts;
}, {});

// ─── Completion flag ──────────────────────────────────────────────────────────

export const ONBOARDING_COMPLETED_KEY = 'onboarding.completed.v1';
// Set only when someone actually went through the flow (not when an existing
// install is marked done), so the reader can skip its own first-book level prompt.
export const ONBOARDING_FLOW_SEEN_KEY = 'onboarding.flowSeen.v1';

/** Whether this install has finished onboarding. False when storage fails. */
export const hasCompletedOnboarding = async () => {
    try {
        return (await AsyncStorage.getItem(ONBOARDING_COMPLETED_KEY)) === '1';
    } catch {
        return false;
    }
};

/** Record that onboarding is done, so it never shows again. */
export const markOnboardingCompleted = async () => {
    try {
        await AsyncStorage.setItem(ONBOARDING_COMPLETED_KEY, '1');
    } catch (error) {
        console.warn('[Onboarding] Could not save completion:', error?.message ?? error);
    }
};

// The reader's settings key (screens/Read.js READER_SETTINGS_KEY).
const READER_SETTINGS_KEY = 'readerSettings';
// A new reader starts with the level underline at the middle of the scale (only
// words around their level and harder are marked) and a short translation under
// those words.
export const NEW_READER_SETTINGS = { levelMarkThreshold: 0.5, glossAnnotations: true };

/**
 * Give someone who just went through onboarding the new-reader settings, unless
 * this install already has reader settings. No timestamp is written, so
 * settings already in their cloud account still win when they sign in.
 */
export const applyNewReaderSettings = async () => {
    try {
        if (await AsyncStorage.getItem(READER_SETTINGS_KEY)) return;
        await AsyncStorage.setItem(READER_SETTINGS_KEY, JSON.stringify(NEW_READER_SETTINGS));
    } catch (error) {
        console.warn('[Onboarding] Could not save reader settings:', error?.message ?? error);
    }
};

// What each daily goal feels like.
const GOAL_DETAIL_KEYS = {
    5: 'goal.option5',
    10: 'goal.option10',
    15: 'goal.option15',
    20: 'goal.option20',
    30: 'goal.option30',
};

// ─── Content ──────────────────────────────────────────────────────────────────

// After the last step the reading guide plays (components/Guide/ReaderGuide.js),
// on a sample page in the language just picked.
const STEPS = ['welcome', 'languages', 'level', 'goal'];
// Android only, until it is allowed: following the song a music app plays.
const stepsHere = () => (nowPlayingSupported && !hasNowPlayingAccess() ? [...STEPS, 'music'] : STEPS);

const LANGUAGE_CARDS = [
    { id: 'ko', glyph: '한', nameKey: 'onboarding.korean', detailKey: 'onboarding.koreanDetail' },
    { id: 'zh', glyph: '中', nameKey: 'onboarding.chinese', detailKey: 'onboarding.chineseDetail' },
    { id: 'en', glyph: 'A', nameKey: 'onboarding.english', detailKey: 'onboarding.englishDetail' },
];

const LEVEL_OPTIONS = [
    { id: 'check', titleKey: 'onboarding.levelCheck', detailKey: 'onboarding.levelCheckDetail' },
    { id: 'pick', titleKey: 'onboarding.levelPick', detailKey: 'onboarding.levelPickDetail' },
    { id: 'new', titleKey: 'onboarding.levelNew', detailKey: 'onboarding.levelNewDetail' },
];

// ─── Pieces ───────────────────────────────────────────────────────────────────

const StepDots = ({ step, count, styles, colors, label }) => {
    const reduceMotion = useReduceMotion();
    const anims = useRef(Array.from({ length: count }, (_, i) => new Animated.Value(i === step ? 1 : 0))).current;
    useEffect(() => {
        Animated.parallel(anims.map((value, i) => Animated.timing(value, {
            toValue: i === step ? 1 : 0,
            duration: reduceMotion ? 0 : MOTION.standard,
            easing: MOTION.easing,
            useNativeDriver: false,
        }))).start();
        // The setting itself moves nothing.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [anims, step]);

    return (
        <View style={styles.dots} accessible accessibilityLabel={label}>
            {anims.map((value, i) => (
                <Animated.View
                    // eslint-disable-next-line react/no-array-index-key
                    key={i}
                    style={[
                        styles.dot,
                        {
                            width: value.interpolate({ inputRange: [0, 1], outputRange: [6, 18] }),
                            backgroundColor: value.interpolate({
                                inputRange: [0, 1],
                                outputRange: [colors.dotInactive, colors.inkSlate],
                            }),
                        },
                    ]}
                />
            ))}
        </View>
    );
};

// 0 → 1 as something is picked, and back.
const usePicked = (selected) => {
    const reduceMotion = useReduceMotion();
    const picked = useRef(new Animated.Value(selected ? 1 : 0)).current;
    useEffect(() => {
        const animation = Animated.timing(picked, {
            toValue: selected ? 1 : 0,
            duration: reduceMotion ? 0 : MOTION.standard,
            easing: MOTION.easing,
            useNativeDriver: true,
        });
        animation.start();
        return () => animation.stop();
        // The setting itself moves nothing.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [picked, selected]);
    return picked;
};

// The empty ring, and the filled one that grows over it.
const Radio = ({ picked, styles }) => (
    <View style={styles.radio}>
        <Animated.View
            style={[
                styles.radioFill,
                {
                    opacity: picked,
                    transform: [{ scale: picked.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }],
                },
            ]}
        />
    </View>
);

// A selectable card with a radio dot on the right.
const ChoiceCard = ({ selected, onPress, children, styles, minHeight }) => {
    const picked = usePicked(selected);
    return (
        <Pressable
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={onPress}
            style={({ pressed }) => [
                styles.card,
                { minHeight },
                pressed && !selected && styles.cardPressed,
            ]}
        >
            {children}
            <Radio picked={picked} styles={styles} />
            {/* Drawn over the card's own edge, so what is in it stays put. */}
            <Animated.View pointerEvents="none" style={[styles.cardOutline, { opacity: picked }]} />
        </Pressable>
    );
};

// A row of the daily goal card: minutes, what it feels like, radio.
const GoalRow = ({ selected, onPress, minutes, detail, styles }) => {
    const picked = usePicked(selected);
    return (
        <Pressable
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={onPress}
            style={({ pressed }) => [styles.goalRow, pressed && !selected && styles.goalRowPressed]}
        >
            <Text style={styles.goalMinutes}>{minutes}</Text>
            <Text style={styles.goalDetail}>{detail}</Text>
            <Radio picked={picked} styles={styles} />
        </Pressable>
    );
};

// ─── Screen ───────────────────────────────────────────────────────────────────

/**
 * Onboarding — first-run flow in one screen, a few steps with a step indicator
 * and a back chevron:
 *   1. Welcome (app tile, headline, "Get started" / "I already have an account")
 *   2. Languages (learning language cards + the interface-language row)
 *   3. Level (word check / pick it myself / just starting)
 *   4. Daily goal
 *   5. Android: following the music playing on the phone, or "Not now"
 * and then the reading guide.
 *
 * Choices go through the same AppContext setters Profile uses. Leaving the
 * guide (or signing in from step 1) marks onboarding completed and calls onDone().
 */
const Onboarding = ({ onDone }) => {
    const {
        interfaceLanguage,
        setInterfaceLanguage,
        targetLanguage,
        setTargetLanguage,
        setChineseScript,
        activeProfileId,
        setTargetLanguageLevel,
    } = useAppContext();
    const { activeOwnerId } = useLocalOwner();
    const theme = useTheme();
    const colors = theme.colors;
    const styles = useMemo(() => createStyles(colors), [colors]);
    const { t } = useTranslation();
    const safeInsets = useContext(SafeAreaInsetsContext);
    const { height: windowHeight } = useWindowDimensions();
    const reduceMotion = useReduceMotion();

    // Once: the count must not change under the reader when they allow it.
    const [stepNames] = useState(stepsHere);
    const [step, setStep] = useState(0);
    const [levelChoice, setLevelChoice] = useState('check');
    const [goalChoice, setGoalChoice] = useState(DEFAULT_GOAL_MINUTES);
    const [showInterfacePicker, setShowInterfacePicker] = useState(false);
    const [showWordCheck, setShowWordCheck] = useState(false);
    const [showLevelPicker, setShowLevelPicker] = useState(false);
    const [showAuth, setShowAuth] = useState(false);
    const [showGuide, setShowGuide] = useState(false);
    const finishingRef = useRef(false);

    const activeTargetId = getActiveTargetLanguageOptionId(targetLanguage);
    const stepName = stepNames[step];
    const isLast = step === stepNames.length - 1;
    const canCheck = hasWordCheck(targetLanguage);
    // English has no word check or vocabulary grid yet: only "new" is offered.
    const canPick = hasVocabSizeGrid(targetLanguage);
    const levelOptions = LEVEL_OPTIONS.filter((option) => (
        (option.id !== 'check' || canCheck) && (option.id !== 'pick' || canPick)
    ));
    const activeLevelChoice = levelOptions.some((option) => option.id === levelChoice)
        ? levelChoice
        : levelOptions[0]?.id;

    const back = usePresence(step > 0, { duration: MOTION.standard, easing: MOTION.easing, reduceMotion });
    // The guide slides up over the last step, as it does from Profile.
    const guide = usePresence(showGuide, { duration: MOTION.slow, easing: MOTION.easing, reduceMotion });

    // `reason`: the reading guide's close ('done' or 'skipped'). A skipped
    // guide never showed saving, so the reader gets a pointer at the save
    // button on their first lookup (services/saveNudge.js).
    const finish = useCallback(async (reason) => {
        if (finishingRef.current) return;
        finishingRef.current = true;
        await markReaderGuideSkipped(reason === 'skipped');
        await applyNewReaderSettings();
        await markOnboardingCompleted();
        onDone?.();
    }, [onDone]);

    const goBack = useCallback(() => {
        setStep((current) => Math.max(0, current - 1));
    }, []);

    const advance = useCallback(() => {
        setStep((current) => Math.min(stepNames.length - 1, current + 1));
    }, [stepNames]);

    // Android back steps back through the flow instead of leaving it.
    useEffect(() => {
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            if (step > 0) {
                goBack();
                return true;
            }
            return false;
        });
        return () => subscription?.remove?.();
    }, [goBack, step]);

    const selectTarget = (option) => {
        if (option.id === activeTargetId) return;
        if (option.chineseScript) {
            setChineseScript(option.chineseScript);
        }
        setTargetLanguage(option.targetLanguage);
    };

    const selectInterfaceLanguage = (language) => {
        if (language === targetLanguage) return;
        setInterfaceLanguage(language);
        setShowInterfacePicker(false);
    };

    // "I'm just starting": below the first tier (the bottom of the scale, where
    // a word check with no word known lands), held loosely (wide uncertainty)
    // so the first pages of reading move it quickly. Seeding the first tier
    // instead said a beginner knew all of HSK 1 / A1. Without a seed the
    // reader started in the middle of the scale.
    const seedBeginnerLevel = () => {
        const theta = BEGINNER_THETA;
        const nearestRank = nearestRankForTheta(targetLanguage, theta);
        setProfileAbilityFromVocab({
            ownerId: activeOwnerId,
            profileId: activeProfileId,
            language: targetLanguage,
            theta,
            nearestRank,
            variance: BEGINNER_SEED_VARIANCE,
            details: { source: 'onboarding-just-starting' },
        })
            .then(() => setTargetLanguageLevel?.(nearestRank))
            .catch((error) => console.warn('[Onboarding] Could not seed beginner level:', error?.message ?? error));
    };

    // Android has the switch on a screen of its own; back from there, whatever
    // was picked, the guide is next.
    const waitingForMusicRef = useRef(false);
    useEffect(() => {
        const subscription = AppState.addEventListener('change', (state) => {
            if (state !== 'active' || !waitingForMusicRef.current) return;
            waitingForMusicRef.current = false;
            setShowGuide(true);
        });
        return () => subscription?.remove?.();
    }, []);

    const handlePrimary = () => {
        if (stepName === 'music') {
            waitingForMusicRef.current = openNowPlayingAccess();
            if (!waitingForMusicRef.current) setShowGuide(true);
            return;
        }
        if (stepName === 'goal') {
            setGoalMinutes(goalChoice);
        }
        if (isLast) {
            setShowGuide(true);
            return;
        }
        if (stepName === 'level' && hasVocabSizeGrid(targetLanguage)) {
            if (activeLevelChoice === 'check' && canCheck) {
                setShowWordCheck(true);
                return;
            }
            if (activeLevelChoice === 'pick') {
                setShowLevelPicker(true);
                return;
            }
            if (activeLevelChoice === 'new') {
                seedBeginnerLevel();
            }
        }
        advance();
    };

    const primaryLabel = step === 0
        ? t('onboarding.getStarted')
        : stepName === 'music'
            ? t('song.playing.turnOn')
            : (isLast ? t('onboarding.startReading') : t('onboarding.continue'));

    const targetCard = LANGUAGE_CARDS.find((card) => card.id === activeTargetId) || LANGUAGE_CARDS[0];

    const renderWelcome = () => (
        <View style={styles.welcome}>
            {/* The app mark beside the name ("Noeul" is the brand, not copy). */}
            <View
                style={styles.brandRow}
                accessible
                accessibilityLabel={t('onboarding.welcome')}
            >
                <View style={styles.appTile}>
                    <Text style={styles.appTileLetter} allowFontScaling={false}>N</Text>
                </View>
                <Text style={styles.brandName}>Noeul</Text>
            </View>
            <Text style={styles.headline} accessibilityRole="header">
                {t('onboarding.welcomeHeadline')}
            </Text>
            <Text style={[styles.lead, styles.leadWelcome]}>{t('onboarding.welcomeBody')}</Text>
        </View>
    );

    const renderLanguages = () => (
        <View>
            <Text style={styles.title} accessibilityRole="header">{t('onboarding.languagesTitle')}</Text>
            <Text style={styles.lead}>{t('onboarding.languagesBody')}</Text>
            <View style={styles.cards} accessibilityRole="radiogroup">
                {TARGET_LANGUAGE_OPTIONS.map((option) => {
                    const card = LANGUAGE_CARDS.find((item) => item.id === option.id);
                    if (!card) return null;
                    return (
                        <ChoiceCard
                            key={option.id}
                            selected={option.id === activeTargetId}
                            onPress={() => selectTarget(option)}
                            styles={styles}
                            minHeight={72}
                        >
                            <View style={styles.glyphTile}>
                                <Text style={styles.cardGlyph} allowFontScaling={false}>{card.glyph}</Text>
                            </View>
                            <View style={styles.cardCopy}>
                                <Text style={styles.cardTitle}>{t(card.nameKey)}</Text>
                                <Text style={styles.cardDetail}>{t(card.detailKey, { count: BUNDLED_BOOK_COUNTS[card.id] ?? 0 })}</Text>
                            </View>
                        </ChoiceCard>
                    );
                })}
            </View>
            <TouchableOpacity
                style={styles.languageRow}
                onPress={() => setShowInterfacePicker(true)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={`${t('profile.interfaceLanguage')}, ${getInterfaceLanguageLabel(interfaceLanguage)}`}
            >
                <Text style={styles.languageRowLabel} numberOfLines={1}>{t('profile.interfaceLanguage')}</Text>
                <Text style={styles.languageRowValue} numberOfLines={1}>{getInterfaceLanguageLabel(interfaceLanguage)}</Text>
                <Feather name="chevron-right" size={17} color={colors.textTertiary} />
            </TouchableOpacity>
            <Text style={styles.note}>{t('profile.interfaceLanguageDesc')}</Text>
        </View>
    );

    const renderLevel = () => (
        <View>
            <Text style={styles.title} accessibilityRole="header">
                {t('onboarding.levelTitle', { language: t(targetCard.nameKey) })}
            </Text>
            <Text style={styles.lead}>{t('onboarding.levelBody')}</Text>
            <View style={styles.cards} accessibilityRole="radiogroup">
                {levelOptions.map((option) => (
                    <ChoiceCard
                        key={option.id}
                        selected={activeLevelChoice === option.id}
                        onPress={() => setLevelChoice(option.id)}
                        styles={styles}
                        minHeight={76}
                    >
                        <View style={styles.cardCopy}>
                            <Text style={styles.cardTitle}>{t(option.titleKey)}</Text>
                            <Text style={styles.cardDetail}>{t(option.detailKey)}</Text>
                        </View>
                    </ChoiceCard>
                ))}
            </View>
        </View>
    );

    // How long to read each day (services/readingGoal.js); 10 minutes unless
    // they pick another.
    const renderGoal = () => (
        <View>
            <Text style={styles.title} accessibilityRole="header">{t('goal.onboardingTitle')}</Text>
            <Text style={styles.lead}>{t('goal.onboardingBody')}</Text>
            {/* One card, a row per goal. */}
            <View style={styles.goalCard} accessibilityRole="radiogroup">
                {GOAL_OPTIONS.map((minutes, index) => (
                    <React.Fragment key={minutes}>
                        {index > 0 ? <View style={styles.goalDivider} /> : null}
                        <GoalRow
                            selected={goalChoice === minutes}
                            onPress={() => setGoalChoice(minutes)}
                            minutes={minutes === 30 ? t('goal.minutesPlus', { count: 30 }) : t('goal.minutesCount', { count: minutes })}
                            detail={t(GOAL_DETAIL_KEYS[minutes])}
                            styles={styles}
                        />
                    </React.Fragment>
                ))}
            </View>
        </View>
    );

    const renderMusic = () => (
        <View>
            <Text style={styles.title} accessibilityRole="header">{t('song.playing.inviteTitle')}</Text>
            <Text style={styles.lead}>{t('song.playing.accessBody')}</Text>
            <View style={styles.musicTile}>
                <Feather name="headphones" size={44} color={colors.text} />
            </View>
        </View>
    );

    const steps = (
        <View
            style={[
                styles.screen,
                { paddingTop: 16 + (safeInsets?.top ?? 0), paddingBottom: 20 + (safeInsets?.bottom ?? 0) },
            ]}
            testID="onboarding"
            pointerEvents={showGuide ? 'none' : 'auto'}
            accessibilityElementsHidden={showGuide}
            importantForAccessibility={showGuide ? 'no-hide-descendants' : 'auto'}
        >
            <View style={styles.header}>
                <View style={styles.headerSide}>
                    {back.mounted ? (
                        <Animated.View style={{ opacity: back.progress }} pointerEvents={step > 0 ? 'auto' : 'none'}>
                            <TouchableOpacity
                                onPress={goBack}
                                style={styles.backButton}
                                accessibilityRole="button"
                                accessibilityLabel={t('common.back')}
                            >
                                <Feather name="chevron-left" size={22} color={colors.text} />
                            </TouchableOpacity>
                        </Animated.View>
                    ) : null}
                </View>
                <StepDots
                    step={step}
                    count={stepNames.length}
                    styles={styles}
                    colors={colors}
                    label={t('onboarding.stepOf', { step: step + 1, total: stepNames.length })}
                />
                <View style={styles.headerSide} />
            </View>

            <StepSlide index={step}>
                <ScrollView
                    style={styles.body}
                    contentContainerStyle={[styles.bodyContent, stepName === 'welcome' && styles.bodyCentered]}
                    showsVerticalScrollIndicator={false}
                >
                    {stepName === 'welcome' ? renderWelcome() : null}
                    {stepName === 'languages' ? renderLanguages() : null}
                    {stepName === 'level' ? renderLevel() : null}
                    {stepName === 'goal' ? renderGoal() : null}
                    {stepName === 'music' ? renderMusic() : null}
                </ScrollView>
            </StepSlide>

            <View style={styles.footer}>
                <TouchableOpacity
                    style={styles.primaryButton}
                    onPress={handlePrimary}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    testID="onboarding-primary"
                >
                    <Text style={styles.primaryButtonText}>{primaryLabel}</Text>
                </TouchableOpacity>
                {/* Folds away, so the button above settles down rather than jumps. */}
                <Fold open={step === 0}>
                    <TouchableOpacity
                        style={styles.textButton}
                        onPress={() => setShowAuth(true)}
                        accessibilityRole="button"
                    >
                        <Text style={styles.textButtonText}>{t('auth.haveAccount')}</Text>
                    </TouchableOpacity>
                </Fold>
                <Fold open={stepName === 'music'}>
                    <TouchableOpacity
                        style={styles.textButton}
                        onPress={() => setShowGuide(true)}
                        accessibilityRole="button"
                        testID="onboarding-not-now"
                    >
                        <Text style={styles.textButtonText}>{t('read.notNow')}</Text>
                    </TouchableOpacity>
                </Fold>
            </View>

            <OptionSheet
                visible={showInterfacePicker}
                onClose={() => setShowInterfacePicker(false)}
                title={t('profile.interfaceLanguage')}
                note={t('profile.interfaceLanguageDesc')}
                rowHeight={44}
                options={KRDICT_INTERFACE_LANGUAGE_OPTIONS.map((option) => ({
                    key: option.code,
                    label: option.label,
                    disabled: option.code === targetLanguage,
                }))}
                selectedKey={interfaceLanguage}
                onSelect={selectInterfaceLanguage}
            />

            <WordCheckModal
                visible={showWordCheck}
                onClose={() => {
                    setShowWordCheck(false);
                    advance();
                }}
            />

            <VocabLevelModal
                visible={showLevelPicker}
                onClose={() => {
                    setShowLevelPicker(false);
                    advance();
                }}
            />

            <AuthModal
                visible={showAuth}
                mode="signin"
                onClose={() => setShowAuth(false)}
                onAuthenticated={() => {
                    // Someone signing in to an account they already have skips the guide.
                    setShowAuth(false);
                    finish();
                }}
            />
        </View>
    );

    return (
        <View style={styles.fill}>
            {steps}
            {guide.mounted ? (
                <Animated.View
                    style={[
                        StyleSheet.absoluteFill,
                        {
                            transform: [{
                                translateY: guide.progress.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: [windowHeight + (safeInsets?.top ?? 0) + (safeInsets?.bottom ?? 0), 0],
                                }),
                            }],
                        },
                    ]}
                >
                    <ReaderGuide onClose={finish} finishLabel={t('onboarding.startReading')} />
                </Animated.View>
            ) : null}
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    fill: {
        flex: 1,
    },
    screen: {
        flex: 1,
        paddingHorizontal: 24,
        backgroundColor: colors.bgPage,
    },
    header: {
        height: 52,
        flexDirection: 'row',
        alignItems: 'center',
    },
    headerSide: {
        width: 44,
    },
    backButton: {
        width: 44,
        height: 44,
        marginLeft: -19,
        alignItems: 'center',
        justifyContent: 'center',
    },
    dots: {
        flex: 1,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 6,
    },
    dot: {
        height: 4,
        borderRadius: 2,
    },
    body: {
        flex: 1,
    },
    bodyContent: {
        flexGrow: 1,
        paddingBottom: 16,
    },
    bodyCentered: {
        justifyContent: 'center',
    },
    welcome: {
        alignItems: 'flex-start',
    },
    brandRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    appTile: {
        width: 48,
        height: 48,
        borderRadius: radii.control,
        backgroundColor: colors.inkSlate,
        alignItems: 'center',
        justifyContent: 'center',
    },
    appTileLetter: {
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 26,
        lineHeight: 32,
        color: colors.white,
    },
    brandName: {
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 23,
        lineHeight: 28,
        letterSpacing: -0.2,
        color: colors.text,
    },
    headline: {
        marginTop: 28,
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 32,
        lineHeight: 39,
        letterSpacing: -0.4,
        color: colors.text,
    },
    title: {
        marginTop: 26,
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 30,
        lineHeight: 36,
        letterSpacing: -0.4,
        color: colors.text,
    },
    lead: {
        marginTop: 10,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
        color: colors.textSecondary,
    },
    leadWelcome: {
        marginTop: 14,
        maxWidth: 310,
        fontSize: 16,
        lineHeight: 24,
    },
    cards: {
        marginTop: 26,
        gap: 10,
    },
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: radii.control,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
    },
    cardOutline: {
        position: 'absolute',
        top: -1,
        right: -1,
        bottom: -1,
        left: -1,
        borderRadius: radii.control,
        borderWidth: 1.5,
        borderColor: colors.inkSlate,
    },
    cardPressed: {
        backgroundColor: colors.surfaceAssist,
    },
    glyphTile: {
        width: 40,
        height: 40,
        borderRadius: radii.chip,
        backgroundColor: colors.surfaceMuted,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cardGlyph: {
        fontFamily: fontFamilies.krSerifRegular,
        fontSize: 22,
        lineHeight: 30,
        textAlign: 'center',
        color: colors.text,
    },
    cardCopy: {
        flex: 1,
        gap: 2,
    },
    cardTitle: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        lineHeight: 22,
        color: colors.text,
    },
    cardDetail: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    radio: {
        width: 22,
        height: 22,
        borderRadius: 11,
        borderWidth: 1.5,
        borderColor: colors.borderStrong,
        backgroundColor: colors.surface,
    },
    radioFill: {
        position: 'absolute',
        top: -1.5,
        left: -1.5,
        width: 22,
        height: 22,
        borderRadius: 11,
        borderWidth: 7,
        borderColor: colors.inkSlate,
        backgroundColor: colors.surface,
    },
    goalCard: {
        marginTop: 26,
        borderRadius: radii.control,
        borderWidth: 1,
        borderColor: colors.divider,
        backgroundColor: colors.surface,
        overflow: 'hidden',
    },
    goalRow: {
        minHeight: 60,
        paddingHorizontal: 16,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    goalRowPressed: {
        backgroundColor: colors.surfaceAssist,
    },
    goalDivider: {
        height: 1,
        marginHorizontal: 16,
        backgroundColor: colors.divider,
    },
    goalMinutes: {
        minWidth: 76,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        lineHeight: 22,
        color: colors.text,
    },
    goalDetail: {
        flex: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    languageRow: {
        marginTop: 26,
        minHeight: 52,
        borderRadius: radii.control,
        borderWidth: 1,
        borderColor: colors.divider,
        backgroundColor: colors.surface,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        gap: 8,
    },
    languageRowLabel: {
        flex: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 20,
        color: colors.text,
    },
    languageRowValue: {
        maxWidth: '50%',
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
        color: colors.textSecondary,
    },
    note: {
        marginTop: 8,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    demoCard: {
        marginTop: 18,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: colors.divider,
        backgroundColor: colors.surface,
        overflow: 'hidden',
    },
    demoTextWrap: {
        paddingTop: 14,
        paddingBottom: 10,
        paddingHorizontal: 18,
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'flex-end',
        rowGap: 10,
    },
    demoText: {
        fontFamily: fontFamilies.krSerifRegular,
        fontSize: 18,
        lineHeight: 28,
        color: colors.readerBodyInk,
    },
    demoWord: {
        borderRadius: 3,
        paddingHorizontal: 1,
        borderBottomWidth: 2,
        borderBottomColor: 'transparent',
    },
    demoUnderlineEasy: {
        borderBottomColor: colors.readerLevelUnderlineEasy,
    },
    demoTapped: {
        backgroundColor: colors.readerTappedWordSurfaceBg,
        borderBottomColor: colors.readerLevelUnderlineMid,
    },
    // As in the reader: a faint ink shade with an ink underline.
    demoSaved: {
        backgroundColor: `${colors.readerBodyInk}29`,
        borderBottomColor: `${colors.readerBodyInk}D9`,
    },
    demoPanel: {
        borderTopWidth: 1,
        borderTopColor: colors.divider,
        paddingTop: 10,
        paddingBottom: 12,
        paddingHorizontal: 18,
        flexDirection: 'row',
        alignItems: 'baseline',
        gap: 10,
    },
    demoHeadword: {
        fontFamily: fontFamilies.krSerifSemiBold,
        fontSize: 20,
        lineHeight: 26,
        color: colors.text,
    },
    demoGloss: {
        flex: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        color: colors.textSecondary,
    },
    tourTitle: {
        marginTop: 22,
        marginBottom: 14,
        fontSize: 27,
        lineHeight: 32,
    },
    gestures: {
        paddingHorizontal: 4,
        gap: 14,
    },
    gestureRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
    },
    gestureIcon: {
        width: 40,
        height: 40,
        borderRadius: 12,
        backgroundColor: colors.surfaceMuted,
        alignItems: 'center',
        justifyContent: 'center',
    },
    gestureCopy: {
        flex: 1,
        gap: 1,
    },
    gestureTitle: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        lineHeight: 21,
        color: colors.text,
    },
    gestureDetail: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 19,
        color: colors.textMuted,
    },
    tourNote: {
        marginTop: 2,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 19,
        color: colors.textTertiary,
    },
    extras: {
        marginTop: 18,
        marginHorizontal: 4,
        paddingTop: 14,
        borderTopWidth: 1,
        borderTopColor: colors.divider,
        opacity: 0.7,
    },
    extrasLabel: {
        marginBottom: 10,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 12,
        color: colors.textTertiary,
    },
    // Two rows of four.
    extrasRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        rowGap: 12,
    },
    extra: {
        width: '25%',
        alignItems: 'center',
        gap: 6,
    },
    extraIcon: {
        width: 38,
        height: 38,
        borderRadius: 19,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: 'center',
        justifyContent: 'center',
    },
    extraLabel: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 11,
        lineHeight: 14,
        textAlign: 'center',
        color: colors.textMuted,
    },
    footer: {
        paddingTop: 8,
        paddingBottom: 6,
    },
    primaryButton: {
        minHeight: 52,
        borderRadius: radii.control,
        backgroundColor: colors.inkSlate,
        alignItems: 'center',
        justifyContent: 'center',
    },
    primaryButtonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        color: colors.white,
    },
    musicTile: {
        marginTop: 40,
        alignSelf: 'center',
        width: 112,
        height: 112,
        borderRadius: 56,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.surfaceMuted,
    },
    textButton: {
        marginTop: 4,
        minHeight: 48,
        alignItems: 'center',
        justifyContent: 'center',
    },
    textButtonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        color: colors.text,
    },
});

export default Onboarding;
