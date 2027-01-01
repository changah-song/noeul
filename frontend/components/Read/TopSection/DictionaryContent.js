import React, { useState, useEffect, useMemo, useCallback, useReducer, useRef } from 'react';
import { Animated, Easing, Text, View, StyleSheet, TouchableOpacity, Pressable, ScrollView, Platform } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { api } from '../../../services/api/client';
import { logTiming } from '../../../services/appTelemetry';
import { useAppContext } from '../../../contexts/AppContext';
import { useTranslation } from '../../../hooks/useTranslation';
import { getUserFacingErrorMessage } from '../../../i18n/userFacing';
import { useLocalOwner } from '../../../contexts/LocalOwnerContext';
import {
    getCachedPKnown,
    insertData,
    logInteractionEvent,
    lookupCacheByStems,
    removeData,
    recordVocabContext,
    updateCacheRomanizations,
    vocabEntryExists,
} from '../../../services/Database';
import HanjaDetails from './HanjaDetails';
import LookupLoadingSkeleton from './LookupLoadingSkeleton';
import ExplainView from '../ExplainView';
import { normalizeBookLanguage } from '../../../constants/languages';
import { fontFamilies, radii, spacing, textStyles, useTheme } from '../../../theme';
import { playEnglishPronunciation, playWordPronunciation } from '../../../services/pronunciationAudio';
import { getRuntimeChineseScript } from '../../../services/interfaceLanguage';
import { requestUserDataSync } from '../../../services/userDataSyncQueue';
import { chapterTranslations } from '../../../services/chapterTranslations';
import { LEVEL_MARK } from '../../../services/levelSample';
import { shortEnglishSense } from '../../../services/contextSense';
import { pinyinToneSegments, toneColor } from '../../../services/pinyinTones';
import {
    GUESS_REVEAL_MS,
    coveredPartsFor,
    loadGuessStore,
    peekGuessStore,
    recordGuess,
    stripTones,
} from '../../../services/guessFirst';
import { useGuessFirstEnabled } from '../../../hooks/useGuessFirstEnabled';
import { useSaveNudge } from '../../../hooks/useSaveNudge';
import {
    getEntryFallbackLanguage,
    normalizeSurfaceWordForLanguage,
    resolveDictionaryLookup,
} from '../../../services/dictionaryLookup';

const HANJA_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const LATIN_RE = /[A-Za-z]/;
const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;
const CJK_RE = /[\u4E00-\u9FFF]/;
const KANA_RE = /[\u3040-\u30FF]/;
// Maps raw POS strings (English or Korean, as the dictionaries emit them) to
// pos.* translation keys. Empty string = deliberately show no badge.
const POS_KEYS = {
    Noun: 'pos.noun',
    Verb: 'pos.verb',
    Adverb: 'pos.adverb',
    Adjective: 'pos.adjective',
    Modifier: 'pos.modifier',
    Determiner: 'pos.determiner',
    // English dictionary entries (en_learner.db) use lowercase names.
    noun: 'pos.noun',
    verb: 'pos.verb',
    adverb: 'pos.adverb',
    adjective: 'pos.adjective',
    pronoun: 'pos.pronoun',
    determiner: 'pos.determiner',
    interjection: 'pos.interjection',
    numeral: 'pos.numeral',
    particle: 'pos.particle',
    // Multi-word expressions (backend/data/en_expressions.tsv).
    phrase: 'pos.phrase',
    'phrasal verb': 'pos.phrasalVerb',
    preposition: 'pos.preposition',
    conjunction: 'pos.conjunction',
    article: 'pos.article',
    name: 'pos.properNoun',
    명사: 'pos.noun',
    동사: 'pos.verb',
    형용사: 'pos.adjective',
    부사: 'pos.adverb',
    관형사: 'pos.determiner',
    감탄사: 'pos.interjection',
    대명사: 'pos.pronoun',
    수사: 'pos.numeral',
    조사: 'pos.particle',
    접사: 'pos.affix',
    어미: 'pos.ending',
    '보조 동사': 'pos.auxiliaryVerb',
    보조동사: 'pos.auxiliaryVerb',
    '보조 형용사': 'pos.auxiliaryAdjective',
    보조형용사: 'pos.auxiliaryAdjective',
    의존명사: 'pos.dependentNoun',
    '의존 명사': 'pos.dependentNoun',
    품사없음: '',
    '품사 없음': '',
};

const cleanValue = (value) => {
    if (typeof value !== 'string') {
        return '';
    }
    const trimmed = value.trim();
    return trimmed === 'N/A' || trimmed === 'Unknown' ? '' : trimmed;
};


const hasSavableDefinition = (definition) => {
    const normalized = cleanValue(definition);
    return normalized.length > 0;
};

const hasHanja = (value) => HANJA_RE.test(cleanValue(value));
const getHanjaCharacters = (value) => cleanValue(value).split('').filter((char) => HANJA_RE.test(char));

const getEntryWord = (entry, fallback) => cleanValue(entry?.stem) || cleanValue(entry?.word) || fallback;
const getEntryHanja = (entry) => cleanValue(entry?.hanja) || cleanValue(entry?.origin);
const getEntryDefinition = (entry) => cleanValue(entry?.definition) || cleanValue(entry?.transWord);
const getEntryGloss = (entry) => cleanValue(entry?.gloss);
const getEntryPos = (entry) => cleanValue(entry?.pos);

// English: whether the expanded panel has anything the short meaning doesn't
// already say. Several senses do; a single sense only when it isn't just the
// short meaning again (punctuation and spacing aside). Names have none.
const englishEntryHasMore = (entry) => {
    if (getEntryPos(entry) === 'name') return false;
    const definition = getEntryDefinition(entry);
    const senses = String(definition).split('\n').map(cleanValue).filter(Boolean);
    if (senses.length === 0) return false;
    if (senses.length > 1) return true;
    const shortMeaning = getEntryGloss(entry) || shortEnglishSense(definition);
    const bare = (value) => String(value).replace(/[\s.,;:!?…()'"“”‘’·-]+/g, '').toLowerCase();
    return bare(senses[0]) !== bare(shortMeaning);
};
const getEntryRomanization = (entry) => cleanValue(entry?.romanization);
const getEntryIpa = (entry) => cleanValue(entry?.ipa);
const getEntryPinyin = (entry) => cleanValue(entry?.pinyin) || getEntryIpa(entry);
const getEntrySimplified = (entry) => cleanValue(entry?.simplified);

// The word's pinyin and a short gloss, from its own entry (not a character's).
const readingForPage = (word, entries) => {
    const own = (entries || []).filter((entry) => (
        (cleanValue(entry?.word) || cleanValue(entry?.stem)) === word && getEntryPinyin(entry)
    ));
    if (own.length === 0) return null;
    const entry = own[0];
    const gloss = getEntryGloss(entry) || splitZhSenses(getEntryDefinition(entry))[0] || '';
    return { word, pinyin: getEntryPinyin(entry), gloss };
};
const getEntryTraditional = (entry) => cleanValue(entry?.traditional);

// CC-CEDICT packs a reading's senses into one string joined by "; ". Split them so
// the panel can number multiple meanings.
const splitZhSenses = (definition) => cleanValue(definition)
    .split(/\s*;\s*/)
    .map((sense) => sense.trim())
    .filter(Boolean);

// A sense that only points at another headword — "variant of 為|为[wei2]",
// "old variant of 五[wu3]", "see also 某人[…]" — carries no meaning of its own. Returns
// the referenced word (Simplified side when written Traditional|Simplified), else null.
const ZH_VARIANT_SENSE_RE = /^(?:[a-z]+ )*variant of ([^[\s;,()]+)|^see(?: also)? ([^[\s;,()]+)/i;
const getZhVariantReference = (sense) => {
    const match = ZH_VARIANT_SENSE_RE.exec(cleanValue(sense));
    if (!match) {
        return null;
    }
    let token = (match[1] || match[2] || '').trim();
    if (token.includes('|')) {
        token = token.split('|').pop().trim();
    }
    return token || null;
};

// Heteronyms come back as separate entries that share the same word but differ by
// pinyin. Dedupe by pinyin+definition (not word, which would collapse them all) and
// keep only readings that actually carry a definition.
const dedupeZhReadings = (entries) => {
    const seen = new Set();
    const readings = [];
    (entries || []).forEach((entry) => {
        const pinyin = getEntryPinyin(entry);
        const definition = getEntryDefinition(entry);
        if (!definition) {
            return;
        }
        const key = `${pinyin.toLowerCase()}|${definition.toLowerCase()}`;
        if (seen.has(key)) {
            return;
        }
        seen.add(key);
        readings.push({
            word: cleanValue(entry?.word) || cleanValue(entry?.stem),
            pinyin,
            definition,
            senses: splitZhSenses(definition),
        });
    });
    return readings;
};
const getEntryAudioUs = (entry) => cleanValue(entry?.audio_us ?? entry?.audioUs);
const getEntryAudioUk = (entry) => cleanValue(entry?.audio_uk ?? entry?.audioUk);
const isLikelyUntranslatedEnglishDefinition = (definition, interfaceLanguage) => {
    const text = cleanValue(definition);

    if (!text || !LATIN_RE.test(text)) {
        return false;
    }

    if (interfaceLanguage === 'ko') {
        return !HANGUL_RE.test(text);
    }

    if (String(interfaceLanguage || '').startsWith('zh')) {
        return !CJK_RE.test(text);
    }

    if (interfaceLanguage === 'ja') {
        return !KANA_RE.test(text) && !CJK_RE.test(text);
    }

    return false;
};
const getRelatedKnownWordKey = (entry) => `${entry?.korean ?? ''}|${entry?.hanja ?? ''}`;

const formatPos = (pos, t) => {
    const normalized = cleanValue(pos).replace(/\s+/g, ' ');
    if (!normalized) {
        return '';
    }

    const toLabel = (key) => (key === '' ? '' : t(key));

    const compact = normalized.replace(/\s+/g, '');
    if (POS_KEYS[normalized] !== undefined) {
        return toLabel(POS_KEYS[normalized]);
    }
    if (POS_KEYS[compact] !== undefined) {
        return toLabel(POS_KEYS[compact]);
    }

    const koreanLabel = Object.keys(POS_KEYS)
        .filter((label) => /[\uAC00-\uD7A3]/.test(label))
        .sort((a, b) => b.length - a.length)
        .find((label) => normalized.includes(label));
    if (koreanLabel) {
        return toLabel(POS_KEYS[koreanLabel]);
    }

    return /[\uAC00-\uD7A3]/.test(normalized) ? '' : normalized.replace(/_/g, ' ').toLowerCase();
};

// Sentence case for labels that come from lowercase keys ("noun" -> "Noun").
// Scripts without letter case (Hangul, CJK, Arabic, Thai) are unaffected.
const toSentenceCase = (value) => {
    const text = typeof value === 'string' ? value : '';
    return text ? text.charAt(0).toLocaleUpperCase() + text.slice(1) : text;
};

const uniqueEntriesByWord = (entries, excludedWord = '') => {
    const seen = new Set(cleanValue(excludedWord) ? [cleanValue(excludedWord)] : []);

    return (entries || []).filter((entry) => {
        const word = cleanValue(entry?.word) || cleanValue(entry?.stem);
        if (!word || seen.has(word)) {
            return false;
        }

        seen.add(word);
        return true;
    });
};

const DictionaryContent = ({
    highlightedWord,
    sourceSentence = '',
    // A tap inside a phrase ("gave up"): the single word tapped ("gave"). The
    // phrase's card comes first, with a chip to switch to the word's.
    phraseWord = '',
    isDarkMode,
    onContentLoaded,
    onWordSave,
    onWordUnsave,
    onSavedWordsChanged,
    onExpandedStateChange,
    onContentHeightChange,
    onCanExpandChange,
    onRequestExpand,
    // The explanation under the definition was opened (true), or went with
    // its word (false): the panel makes room.
    onExplainChange,
    onSaveNudgeChange,
    isPanelExpanded = false,
    currentBook,
    sourceBook,
    savedWords = [],
    levelMarkFor = null,
    // The reader's handle on the save/unsave of the entry on show: a second
    // tap on the word in the page calls it straight from the tap.
    saveToggleRef = null,
}) => {
    const { interfaceLanguage } = useAppContext();
    // The save/unsave of the entry on show, set as it renders (see
    // renderSaveIcon).
    const primarySaveToggleRef = useRef(null);
    primarySaveToggleRef.current = null;
    useEffect(() => {
        if (!saveToggleRef) return undefined;
        saveToggleRef.current = primarySaveToggleRef.current;
        return () => {
            saveToggleRef.current = null;
        };
    });
    // Read at lookup time, so a new function each render doesn't re-run it.
    const levelMarkForRef = useRef(levelMarkFor);
    levelMarkForRef.current = levelMarkFor;
    const { t, language } = useTranslation();
    const { colors, isDarkMode: themeIsDark } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const { activeOwnerId } = useLocalOwner();
    const palette = useMemo(() => ({
        text: colors.readerBodyInk,
        mutedText: colors.readerMutedInk,
        secondaryText: colors.textSecondary,
        emptyText: colors.readerSubtleInk,
        surface: colors.readerSurface,
        border: colors.readerBorder,
        action: colors.readerTappedWordBg,
        actionText: colors.readerTappedWordText,
        secondaryButtonBg: colors.surfaceMuted,
        secondaryButtonText: colors.textMuted,
        icon: colors.readerTappedWordText,
    }), [colors]);

    const targetLanguage = normalizeBookLanguage(sourceBook?.language ?? 'ko');
    const isEnglishBook = targetLanguage === 'en';
    const isChineseBook = targetLanguage === 'zh';
    const isKoreanBook = targetLanguage === 'ko';
    const cacheScope = useMemo(() => ({
        language: targetLanguage,
        interfaceLanguage,
    }), [interfaceLanguage, targetLanguage]);
    const isUsableCachedEntry = useCallback((entry) => {
        if ((!isEnglishBook && !isChineseBook) || interfaceLanguage === 'en') {
            return true;
        }
        // English: the senses come in the learner's language. A name may have
        // no definition (just its transliterated gloss). A row cached before
        // definitions were translated still holds English senses: refetch it.
        if (isEnglishBook) {
            if (getEntryPos(entry) === 'name') {
                return Boolean(getEntryGloss(entry) || getEntryDefinition(entry));
            }
            const englishDefinition = getEntryDefinition(entry);
            return Boolean(englishDefinition)
                && !isLikelyUntranslatedEnglishDefinition(englishDefinition, interfaceLanguage);
        }

        const definition = getEntryDefinition(entry);
        return Boolean(definition)
            && !isLikelyUntranslatedEnglishDefinition(definition, interfaceLanguage);
    }, [interfaceLanguage, isChineseBook, isEnglishBook]);
    const contextSentence = cleanValue(sourceSentence);
    const [drilldownStack, setDrilldownStack] = useState([]);
    const tappedPhraseWord = cleanValue(phraseWord);
    const [showPhraseWord, setShowPhraseWord] = useState(false);
    const rootWord = showPhraseWord && tappedPhraseWord ? tappedPhraseWord : highlightedWord;
    const lookupWord = drilldownStack.length > 0 ? drilldownStack[drilldownStack.length - 1] : rootWord;
    // The word chip's lookup is not evidence about the level: the reader
    // tapped the phrase, and reading past the word alone was never logged.
    const lookupFromPhraseChipRef = useRef(false);
    lookupFromPhraseChipRef.current = Boolean(showPhraseWord && tappedPhraseWord && drilldownStack.length === 0);
    const rootLookupWord = cleanValue(normalizeSurfaceWordForLanguage(rootWord, targetLanguage)) || cleanValue(rootWord);
    const parentLookupWord = drilldownStack.length > 1
        ? drilldownStack[drilldownStack.length - 2]
        : rootLookupWord;
    // "Explain it in this sentence", under the definition: open for this word.
    // A root looked up from the panel isn't in the sentence.
    const [explainedWord, setExplainedWord] = useState(null);
    const canExplain = Boolean(contextSentence) && drilldownStack.length === 0;
    const explaining = canExplain && explainedWord === rootWord;
    useEffect(() => {
        onExplainChange?.(explaining);
    }, [explaining, onExplainChange]);
    useEffect(() => {
        setExplainedWord(null);
    }, [contextSentence, highlightedWord]);
    const tappedSurface = cleanValue(normalizeSurfaceWordForLanguage(lookupWord, targetLanguage)) || cleanValue(lookupWord);
    // A play button found no voice on this phone for the language.
    const [speechUnavailable, setSpeechUnavailable] = useState(false);
    useEffect(() => {
        setSpeechUnavailable(false);
    }, [lookupWord]);
    const [expandedWords, setExpandedWords] = useState([]);
    const [stemWordList, setStemWordList] = useState([]);
    const [cachedResults, setCachedResults] = useState(null);
    const [needsLiveFetch, setNeedsLiveFetch] = useState(false);
    const [dictionaryData, setDictionaryData] = useState([]);
    const [isLiveLoading, setIsLiveLoading] = useState(false);
    const [liveError, setLiveError] = useState(null);
    const [extraDefs, setExtraDefs] = useState({});
    // All Chinese readings (heteronyms) for a tapped word, keyed by word:
    // 'loading' | Array<{ word, pinyin, definition }>. Fetched eagerly (not only on
    // expand) so the panel can lay out every pronunciation + sense at a glance.
    const [zhReadings, setZhReadings] = useState({});
    // Words we've already kicked off a /zh_dict_search/ for, so the eager + variant
    // effects never double-fetch. Cleared when the tapped word changes.
    const zhReadingsFetchRef = useRef(new Set());
    const [liveEntryMeta, setLiveEntryMeta] = useState({});
    const [romanizations, setRomanizations] = useState({});
    const romanizationsRef = useRef({});
    const [expandedCached, setExpandedCached] = useState({});
    const [relatedKnownByWord, setRelatedKnownByWord] = useState({});
    const [currentHanja, setCurrentHanja] = useState(null);
    const [activeWordIndex, setActiveWordIndex] = useState(0);
    const [dictionaryViewportHeight, setDictionaryViewportHeight] = useState(0);
    const [dictionaryContentHeight, setDictionaryContentHeight] = useState(0);
    const dictionaryScrollRef = useRef(null);
    useEffect(() => {
        romanizationsRef.current = romanizations;
    }, [romanizations]);

    const handleHanjaPress = (hanja, sourceWord = null, options = {}) => {
        if (!hanja) {
            setCurrentHanja(null);
            return;
        }

        const optionCharacters = Array.isArray(options.characters)
            ? options.characters.map(cleanValue).filter(hasHanja)
            : [];
        const characters = optionCharacters.length > 0 ? optionCharacters : getHanjaCharacters(hanja);
        const fallbackCharacters = characters.length > 0 ? characters : [cleanValue(hanja)];
        const requestedIndex = Number.isInteger(options.index)
            ? options.index
            : fallbackCharacters.indexOf(cleanValue(hanja));
        const activeIndex = requestedIndex >= 0
            ? Math.min(requestedIndex, fallbackCharacters.length - 1)
            : 0;

        setCurrentHanja({
            character: fallbackCharacters[activeIndex],
            characters: fallbackCharacters,
            activeIndex,
            sourceWord: cleanValue(sourceWord) || null,
            sourceWordDetails: options.sourceWordDetails ?? {},
        });
    };

    useEffect(() => {
        setDrilldownStack([]);
        setShowPhraseWord(false);
    }, [highlightedWord, phraseWord, targetLanguage]);

    const hasLookedUpRef = useRef(false);
    useEffect(() => {
        // The first word finds everything already blank; clearing it again
        // would only render the panel a second time before its lookup.
        if (hasLookedUpRef.current) {
            setCachedResults(null);
            setNeedsLiveFetch(false);
            setStemWordList([]);
            setDictionaryData([]);
            setLiveError(null);
            setIsLiveLoading(false);
            setExtraDefs({});
            setZhReadings({});
            zhReadingsFetchRef.current = new Set();
            setLiveEntryMeta({});
            romanizationsRef.current = {};
            setRomanizations({});
            setExpandedCached({});
            setExpandedWords([]);
            setRelatedKnownByWord({});
            setActiveWordIndex(0);
        }
        hasLookedUpRef.current = true;

        if (!lookupWord) return;

        let isCancelled = false;
        // The tapped word's reading, for the page: in a Chinese book the
        // reader draws its pinyin over the whole word (withTappedWordReadings).
        let pageReading = null;

        const resolveLookup = async () => {
            setIsLiveLoading(true);
            const lookupStartedAt = Date.now();

            try {
                const result = await resolveDictionaryLookup({
                    surface: lookupWord,
                    currentBook,
                    ownerId: activeOwnerId,
                    interfaceLanguage,
                    targetLanguage,
                    usableCachedEntry: isUsableCachedEntry,
                    levelMark: lookupFromPhraseChipRef.current
                        ? LEVEL_MARK.none
                        : (levelMarkForRef.current ? levelMarkForRef.current(lookupWord) : null),
                });
                if (isCancelled) {
                    return;
                }

                logTiming('lookup_ready', Date.now() - lookupStartedAt, {
                    entries: (result.cachedResults?.length ?? 0) + (result.dictionaryData?.length ?? 0),
                    live: result.needsLiveFetch ? 'yes' : 'no',
                });
                if (targetLanguage === 'zh' && lookupWord === cleanValue(highlightedWord)) {
                    pageReading = readingForPage(lookupWord, [
                        ...(result.cachedResults ?? []),
                        ...(result.dictionaryData ?? []),
                    ]);
                }
                setCachedResults(result.cachedResults);
                setStemWordList(result.stems);
                setNeedsLiveFetch(result.needsLiveFetch);
                setDictionaryData(result.dictionaryData);
                setLiveError(result.liveError);
            } catch (error) {
                if (isCancelled) {
                    return;
                }

                setCachedResults([]);
                setStemWordList([]);
                setNeedsLiveFetch(false);
                setDictionaryData([]);
                setLiveError(getUserFacingErrorMessage(error, t, 'lookup.dictionaryFailed', language));
            } finally {
                if (!isCancelled) {
                    setIsLiveLoading(false);
                    onContentLoaded?.(pageReading);
                }
            }
        };

        resolveLookup();

        return () => {
            isCancelled = true;
        };
    }, [activeOwnerId, currentBook, interfaceLanguage, isUsableCachedEntry, lookupWord, onContentLoaded, targetLanguage]);

    useEffect(() => {
        if (!isPanelExpanded) {
            onExpandedStateChange?.(0);
            return;
        }

        const expandedCachedCount = Object.entries(expandedCached).reduce((maxCount, [stem, isExpanded]) => {
            if (!isExpanded || !Array.isArray(extraDefs[stem])) {
                return maxCount;
            }

            return Math.max(maxCount, extraDefs[stem].length);
        }, 0);

        const expandedLiveCount = expandedWords.reduce((maxCount, word) => {
            const index = stemWordList.indexOf(word);
            const entries = index >= 0 ? (dictionaryData[index] || []) : [];
            const first = entries[0];
            if (!first) {
                return maxCount;
            }

            return Math.max(maxCount, uniqueEntriesByWord(entries.slice(1), first?.word || word).length);
        }, 0);

        onExpandedStateChange?.(Math.max(expandedCachedCount, expandedLiveCount));
    }, [dictionaryData, expandedCached, expandedWords, extraDefs, isPanelExpanded, onExpandedStateChange, stemWordList]);

    const storeRomanizationPairs = useCallback((pairs) => {
        const normalizedPairs = (pairs || [])
            .map(([term, romanization]) => [cleanValue(term), cleanValue(romanization)])
            .filter(([term]) => Boolean(term));

        if (normalizedPairs.length === 0) {
            return;
        }

        setRomanizations(prev => {
            const next = { ...prev };
            normalizedPairs.forEach(([term, romanization]) => {
                next[term] = romanization;
            });
            romanizationsRef.current = next;
            return next;
        });
    }, []);

    const fetchRomanizations = useCallback(async (terms, seedEntries = []) => {
        if (!isKoreanBook) {
            return;
        }

        const seedPairs = (seedEntries || [])
            .map((entry) => [getEntryWord(entry, ''), getEntryRomanization(entry)])
            .filter(([term, romanization]) => cleanValue(term) && cleanValue(romanization));

        if (seedPairs.length > 0) {
            storeRomanizationPairs(seedPairs);
        }

        const missingTerms = [...new Set((terms || []).map(cleanValue).filter(Boolean))]
            .filter((term) => romanizationsRef.current[term] === undefined);

        if (missingTerms.length === 0) {
            return;
        }

        let cachedRows = [];
        try {
            cachedRows = await lookupCacheByStems(missingTerms, cacheScope);
        } catch (error) {
            console.warn('[DictionaryContent] Failed to read cached romanizations:', error?.message ?? error);
        }
        const cachedPairs = cachedRows
            .map((entry) => [getEntryWord(entry, ''), getEntryRomanization(entry)])
            .filter(([term, romanization]) => cleanValue(term) && cleanValue(romanization));

        if (cachedPairs.length > 0) {
            storeRomanizationPairs(cachedPairs);
        }

        const cachedTermSet = new Set(cachedPairs.map(([term]) => cleanValue(term)));
        const apiTerms = missingTerms.filter((term) => (
            !cachedTermSet.has(term) && romanizationsRef.current[term] === undefined
        ));

        if (apiTerms.length === 0) {
            return;
        }

        const pairs = await Promise.all(apiTerms.map(async (term) => {
            try {
                const response = await api.get('/romanize/', {
                    params: { text: term },
                    timeout: 6000,
                });
                return [term, cleanValue(response.data?.romanization)];
            } catch (error) {
                return [term, ''];
            }
        }));

        storeRomanizationPairs(pairs);
        updateCacheRomanizations(
            pairs
                .map(([stem, romanization]) => ({ stem, romanization: cleanValue(romanization) }))
                .filter(({ stem, romanization }) => cleanValue(stem) && romanization),
            cacheScope
        ).catch((error) => {
            console.warn('[DictionaryContent] Failed to cache romanizations:', error?.message ?? error);
        });
    }, [cacheScope, isKoreanBook, storeRomanizationPairs]);

    useEffect(() => {
        if (!cachedResults || cachedResults.length === 0) {
            return;
        }

        fetchRomanizations(cachedResults.map((entry) => getEntryWord(entry, lookupWord)), cachedResults);
    }, [cachedResults, fetchRomanizations, lookupWord]);

    useEffect(() => {
        if (stemWordList.length === 0) {
            return;
        }

        fetchRomanizations(stemWordList);
    }, [fetchRomanizations, stemWordList]);

    const prefetchExtra = async (stem) => {
        if (isEnglishBook) {
            setExtraDefs(prev => ({ ...prev, [stem]: 'prefetching' }));
            try {
                const response = await api.get('/en_dict_search/', {
                    params: { stem, interface_language: interfaceLanguage },
                    timeout: 10000,
                });
                const entries = response.data?.results ?? [];
                if (entries[0]) {
                    setLiveEntryMeta(prev => ({ ...prev, [stem]: entries[0] }));
                }
                setExtraDefs(prev => ({ ...prev, [stem]: entries.slice(1) }));
            } catch {
                setExtraDefs(prev => ({ ...prev, [stem]: [] }));
            }
            return;
        }

        if (isChineseBook) {
            setExtraDefs(prev => ({ ...prev, [stem]: 'prefetching' }));
            try {
                const response = await api.get('/zh_dict_search/', {
                    params: { stem, interface_language: interfaceLanguage },
                    timeout: 10000,
                });
                const entries = response.data?.results ?? [];
                if (entries[0]) {
                    setLiveEntryMeta(prev => ({ ...prev, [stem]: entries[0] }));
                }
                setExtraDefs(prev => ({ ...prev, [stem]: uniqueEntriesByWord(entries.slice(1), entries[0]?.word) }));
            } catch {
                setExtraDefs(prev => ({ ...prev, [stem]: [] }));
            }
            return;
        }

        setExtraDefs(prev => ({ ...prev, [stem]: 'prefetching' }));
        try {
            const response = await api.post('/krdict_search/', {
                queries: [stem],
                language: interfaceLanguage,
            }, {
                timeout: 10000,
            });
            // The cached definition is in the interface language; while KRDICT
            // is unavailable the server answers with English fallback senses,
            // which would read as mismatched extra definitions under it.
            const entries = (response.data?.results?.[0] ?? [])
                .filter((entry) => !getEntryFallbackLanguage(entry, interfaceLanguage));
            if (entries[0]) {
                setLiveEntryMeta(prev => ({ ...prev, [stem]: entries[0] }));
            }
            setExtraDefs(prev => ({ ...prev, [stem]: uniqueEntriesByWord(entries.slice(1), entries[0]?.word) }));
        } catch {
            setExtraDefs(prev => ({ ...prev, [stem]: [] }));
        }
    };

    const lookupItems = useMemo(() => {
        const itemsByStem = new Map();

        stemWordList.forEach((stem, index) => {
            if (!cleanValue(stem)) {
                return;
            }

            itemsByStem.set(stem, {
                key: `live-${stem}-${index}`,
                stem,
                liveEntries: dictionaryData[index] || [],
            });
        });

        (cachedResults || []).forEach((entry, index) => {
            const stem = cleanValue(entry?.stem) || getEntryWord(entry, lookupWord) || `cached-${index}`;
            const existing = itemsByStem.get(stem) || {
                key: `cached-${stem}-${index}`,
                stem,
                liveEntries: [],
            };

            itemsByStem.set(stem, {
                ...existing,
                cachedEntry: entry,
            });
        });

        const isAwaitingLive = needsLiveFetch && !liveError;

        return [...itemsByStem.values()].filter((item) => (
            item.cachedEntry
            || item.liveEntries?.[0]
            || (isAwaitingLive && cleanValue(item.stem))
        ));
    }, [cachedResults, dictionaryData, liveError, lookupWord, needsLiveFetch, stemWordList]);

    const lookupItemCount = lookupItems.length;
    const currentLookupIndex = lookupItemCount > 0
        ? Math.min(activeWordIndex, lookupItemCount - 1)
        : 0;
    const activeLookupItem = lookupItems[currentLookupIndex] || null;
    const hasWordNavigation = drilldownStack.length === 0 && lookupItemCount > 1;
    const isDictionaryScrollable = dictionaryViewportHeight > 0
        && dictionaryContentHeight > dictionaryViewportHeight + 2;
    const activeLookupDetails = useMemo(() => {
        const cachedEntry = activeLookupItem?.cachedEntry || null;
        const firstLiveEntry = activeLookupItem?.liveEntries?.[0] || null;
        const entry = cachedEntry || firstLiveEntry;
        const stem = cleanValue(activeLookupItem?.stem) || getEntryWord(entry, lookupWord);
        const liveMeta = cachedEntry
            ? (liveEntryMeta[cachedEntry.stem] || firstLiveEntry || {})
            : {};
        const word = getEntryWord(entry, stem || lookupWord);

        return {
            entry,
            hanja: getEntryHanja(entry),
            word,
            englishHasMore: isEnglishBook && Boolean(entry) && englishEntryHasMore(entry),
        };
    }, [activeLookupItem, isEnglishBook, liveEntryMeta, lookupWord]);
    const activeLookupHanja = activeLookupDetails.hanja;

    // ─── Guess first ────────────────────────────────────────────────────────
    // A SAVED word opens with its answer under tiles (services/guessFirst.js):
    // a tap on a tile shows that part and marks it as the gap, the timer shows
    // the rest after GUESS_REVEAL_MS, and what is still covered when the panel
    // closes was known. One session per word per panel, recorded when the
    // tapped word changes or the panel closes.
    const guessEnabled = useGuessFirstEnabled();
    const [guessStoreState, setGuessStoreState] = useState(() => peekGuessStore(activeOwnerId, targetLanguage));
    useEffect(() => {
        let alive = true;
        setGuessStoreState(peekGuessStore(activeOwnerId, targetLanguage));
        loadGuessStore(activeOwnerId, targetLanguage).then((store) => {
            if (alive) setGuessStoreState(store);
        });
        return () => {
            alive = false;
        };
    }, [activeOwnerId, targetLanguage]);
    // The module's copy is the freshest (a guess recorded a moment ago).
    const guessStore = peekGuessStore(activeOwnerId, targetLanguage) || guessStoreState;
    // { [word]: { id, covered, revealed, startedAt } }, replaced (never
    // mutated) on every change so the timer effect sees it.
    const guessSessionsRef = useRef({});
    // Words this panel showed unsaved: saving one here (the bookmark, or a
    // second tap on the word) must not cover what the reader is reading.
    const seenUnsavedRef = useRef(new Set());
    // A gentle push to save words, for readers who look up but never keep any.
    const saveNudge = useSaveNudge({
        ownerId: activeOwnerId,
        word: cleanValue(highlightedWord),
        isSaved: (word) => savedWords.includes(word),
    });
    const [, bumpGuess] = useReducer((count) => count + 1, 0);
    const savedWordsRef = useRef(savedWords);
    savedWordsRef.current = savedWords;
    const guessContextRef = useRef({ ownerId: activeOwnerId, language: targetLanguage });
    guessContextRef.current = { ownerId: activeOwnerId, language: targetLanguage };
    const guessBar = useRef(new Animated.Value(1)).current;
    const guessTimerRef = useRef(null);
    const guessTimerSessionRef = useRef(null);

    const commitGuessSessions = useCallback(() => {
        const sessions = guessSessionsRef.current;
        guessSessionsRef.current = {};
        const { ownerId, language } = guessContextRef.current;
        Object.entries(sessions).forEach(([word, session]) => {
            // Unsaved while the panel was open: not a guess any more.
            if (!session.covered.length || !savedWordsRef.current.includes(word)) return;
            recordGuess(ownerId, language, word, {
                covered: session.covered,
                revealed: session.revealed,
            }).catch(() => {});
        });
    }, []);
    useEffect(() => () => {
        commitGuessSessions();
        seenUnsavedRef.current = new Set();
    }, [commitGuessSessions, highlightedWord]);

    const revealGuess = useCallback((word, part) => {
        const session = guessSessionsRef.current[word];
        if (!session) return;
        const parts = part === 'all' ? session.covered : [part];
        const revealed = [...new Set([
            ...session.revealed,
            ...parts.filter((name) => session.covered.includes(name)),
        ])];
        if (revealed.length === session.revealed.length) return;
        guessSessionsRef.current = { ...guessSessionsRef.current, [word]: { ...session, revealed } };
        bumpGuess();
    }, []);

    // The word's guess, or null when it opens like any other. `create` starts
    // the session (only once the entry is on screen, so the timer doesn't run
    // through the loading skeleton); without it, the guess it would start.
    const guessViewFor = (rawWord, { create = false, hasPinyin = true } = {}) => {
        const word = cleanValue(rawWord);
        if (!word) return null;
        if (!savedWords.includes(word)) {
            seenUnsavedRef.current.add(word);
            return null;
        }
        if (!guessEnabled || drilldownStack.length > 0 || !guessStore || seenUnsavedRef.current.has(word)) {
            return null;
        }
        const existing = guessSessionsRef.current[word];
        if (existing) return existing;
        const covered = coveredPartsFor(guessStore[word], targetLanguage)
            // No pinyin to hide (a reading still loading): cover the meaning only.
            .filter((part) => hasPinyin || (part !== 'pinyin' && part !== 'tones'));
        if (covered.length === 0) return null;
        const now = Date.now();
        const session = { id: `${word}:${now}`, word, covered, revealed: [], startedAt: now };
        if (create) {
            guessSessionsRef.current = { ...guessSessionsRef.current, [word]: session };
        }
        return session;
    };
    const isGuessHidden = (guess, part) => Boolean(guess)
        && guess.covered.includes(part)
        && !guess.revealed.includes(part);
    const isGuessOpen = (guess) => Boolean(guess) && guess.covered.some((part) => !guess.revealed.includes(part));

    // The word the primary entry shows (see the render paths at the bottom).
    const guessWord = (() => {
        if (!activeLookupItem) return '';
        const fallback = activeLookupItem.stem || lookupWord;
        if (activeLookupItem.cachedEntry) return getEntryWord(activeLookupItem.cachedEntry, fallback);
        const first = activeLookupItem.liveEntries?.[0];
        return first ? (cleanValue(first.word) || fallback) : fallback;
    })();
    const guessCoversMeaning = isGuessHidden(guessViewFor(guessWord), 'meaning');

    // The timer runs while the shown word's guess still has a covered part.
    useEffect(() => {
        const session = guessWord ? guessSessionsRef.current[cleanValue(guessWord)] : null;
        const live = isGuessOpen(session) ? session : null;
        if (guessTimerSessionRef.current === live) return;
        clearTimeout(guessTimerRef.current);
        guessTimerSessionRef.current = live;
        guessBar.stopAnimation();
        if (!live) return;
        const remaining = Math.max(0, live.startedAt + GUESS_REVEAL_MS - Date.now());
        guessBar.setValue(remaining / GUESS_REVEAL_MS);
        Animated.timing(guessBar, {
            toValue: 0,
            duration: remaining,
            easing: Easing.linear,
            useNativeDriver: false,
        }).start();
        guessTimerRef.current = setTimeout(() => revealGuess(live.word, 'all'), remaining);
    });
    useEffect(() => () => {
        clearTimeout(guessTimerRef.current);
        guessBar.stopAnimation();
    }, [guessBar]);

    const canExpandCurrentLookup = !guessCoversMeaning && (
        (isKoreanBook && hasHanja(activeLookupHanja))
        // English: expanding shows the full senses, only when they add to the
        // short meaning.
        || (isEnglishBook && activeLookupDetails.englishHasMore)
        // Chinese: expanding loads the word's other pronunciations (heteronyms); the
        // collapsed panel already shows the primary reading from cache.
        || (isChineseBook && Boolean(activeLookupDetails.word))
    );

    useEffect(() => {
        onCanExpandChange?.(canExpandCurrentLookup);
        if (!canExpandCurrentLookup && isPanelExpanded) {
            onExpandedStateChange?.(0);
        }
    }, [canExpandCurrentLookup, isPanelExpanded, onCanExpandChange, onExpandedStateChange]);

    useEffect(() => {
        setActiveWordIndex((currentIndex) => {
            if (lookupItemCount <= 0) {
                return 0;
            }

            return Math.min(currentIndex, lookupItemCount - 1);
        });
    }, [lookupItemCount]);

    useEffect(() => {
        const entry = activeLookupItem?.cachedEntry;
        // Chinese has its own expand fetch (zhReadings) and renders from it, not from
        // extraDefs — so skip this one for zh to avoid a duplicate /zh_dict_search/.
        // English shows only the entry's own senses when expanded, no other
        // entries, so it has nothing to fetch either.
        if (isChineseBook || isEnglishBook || !isPanelExpanded || !entry?.definition || extraDefs[entry.stem] !== undefined) {
            return;
        }

        prefetchExtra(entry.stem);
        setExpandedCached(prev => ({ ...prev, [entry.stem]: true }));
    }, [activeLookupItem, extraDefs, isChineseBook, isEnglishBook, isPanelExpanded]);

    // Fetch every reading of a Chinese word from /zh_dict_search/ (the cache only
    // holds the top one) into zhReadings, once per word.
    const fetchZhReadings = (rawWord) => {
        const word = cleanValue(rawWord);
        if (!word || zhReadingsFetchRef.current.has(word)) {
            return;
        }
        zhReadingsFetchRef.current.add(word);
        setZhReadings((prev) => ({ ...prev, [word]: 'loading' }));
        api.get('/zh_dict_search/', {
            params: {
                stem: word,
                interface_language: interfaceLanguage,
                script: getRuntimeChineseScript(),
            },
            timeout: 10000,
        })
            .then((response) => setZhReadings((prev) => ({ ...prev, [word]: response.data?.results ?? [] })))
            .catch(() => setZhReadings((prev) => ({ ...prev, [word]: [] })));
    };

    // Chinese: the cached entry already gives the primary reading + numbered senses
    // instantly (no network). Only when the user expands the panel do we hit
    // /zh_dict_search/ for the *other* pronunciations — so a normal tap stays as fast
    // as Korean instead of paying a round-trip every time.
    useEffect(() => {
        if (!isChineseBook || !isPanelExpanded) {
            return;
        }
        const entry = activeLookupItem?.cachedEntry;
        const word = entry
            ? getEntryWord(entry, activeLookupItem.stem || lookupWord)
            : (activeLookupItem?.stem || lookupWord);
        fetchZhReadings(word);
    }, [isChineseBook, isPanelExpanded, activeLookupItem, lookupWord]);

    // Expanding a multi-character Chinese word also fetches each individual
    // character so the breakdown ("view characters") can list per-glyph pinyin +
    // definition. Single-character words have nothing to break down, so we skip them.
    useEffect(() => {
        if (!isChineseBook || !isPanelExpanded) {
            return;
        }
        const entry = activeLookupItem?.cachedEntry;
        const word = cleanValue(entry
            ? getEntryWord(entry, activeLookupItem.stem || lookupWord)
            : (activeLookupItem?.stem || lookupWord));
        const chars = Array.from(word).filter((ch) => HANJA_RE.test(ch));
        if (chars.length < 2) {
            return;
        }
        chars.forEach((ch) => fetchZhReadings(ch));
    }, [isChineseBook, isPanelExpanded, activeLookupItem, lookupWord]);

    // Follow "variant of X" / "see X" references: fetch X so its real definition can
    // stand in for the bare pointer. Runs as readings arrive (backend may already have
    // resolved them, in which case no reference remains and this is a no-op).
    useEffect(() => {
        if (!isChineseBook) {
            return;
        }
        Object.values(zhReadings).forEach((value) => {
            if (!Array.isArray(value)) {
                return;
            }
            value.forEach((entry) => {
                splitZhSenses(getEntryDefinition(entry)).forEach((sense) => {
                    const reference = getZhVariantReference(sense);
                    if (reference) {
                        fetchZhReadings(reference);
                    }
                });
            });
        });
    }, [isChineseBook, zhReadings]);

    const handleRelatedKnownWordMarked = (sourceWord, relatedWord) => {
        const normalizedSource = cleanValue(sourceWord);
        if (!normalizedSource) {
            return;
        }

        setRelatedKnownByWord((previous) => {
            const current = previous[normalizedSource] ?? [];
            const key = getRelatedKnownWordKey(relatedWord);
            if (current.some((entry) => getRelatedKnownWordKey(entry) === key)) {
                return previous;
            }

            return {
                ...previous,
                [normalizedSource]: [...current, relatedWord],
            };
        });
    };

    const handleRelatedKnownWordRemoved = (sourceWord, relatedWord) => {
        const normalizedSource = cleanValue(sourceWord);
        if (!normalizedSource) {
            return;
        }

        setRelatedKnownByWord((previous) => {
            const current = previous[normalizedSource] ?? [];
            const next = current.filter(
                (entry) => getRelatedKnownWordKey(entry) !== getRelatedKnownWordKey(relatedWord)
            );

            return {
                ...previous,
                [normalizedSource]: next,
            };
        });
    };

    const buildSourceWordDetails = ({ hanja, definition }) => ({
        hanja: cleanValue(hanja) || null,
        definition: cleanValue(definition) || null,
        level: 'unorganized',
        sourceBookUri: sourceBook?.uri ?? currentBook ?? null,
        sourceBookTitle: sourceBook?.title ?? null,
        contextSentence: contextSentence || null,
        language: targetLanguage,
    });

    const handleSourceWordAutoSaved = async (word, details = {}) => {
        const normalizedWord = cleanValue(word);
        if (!normalizedWord) {
            return;
        }

        onWordSave?.(normalizedWord, { includeSurface: false });
        requestUserDataSync('reader-source-word-auto-save');
    };

    const toggleSave = async (word, origin, definition, options = {}) => {
        onWordSave?.(word, options);
        saveNudge.noteSaved();
        const createdAt = new Date().toISOString();
        const relatedKnownWords = relatedKnownByWord[word] ?? [];
        const alreadySaved = await vocabEntryExists(word, origin, definition, targetLanguage, {
            ownerId: activeOwnerId,
        });
        if (!alreadySaved) {
            // Phase 4.4: seed the new card's FSRS interval from its cached P(known).
            const pKnown = await getCachedPKnown({
                ownerId: activeOwnerId,
                language: targetLanguage,
                word,
            });
            await insertData(word, origin, definition, {
                ownerId: activeOwnerId,
                level: 'unorganized',
                sourceBookUri: sourceBook?.uri ?? currentBook ?? null,
                sourceBookTitle: sourceBook?.title ?? null,
                contextSentence: contextSentence || null,
                createdAt,
                updatedAt: createdAt,
                language: targetLanguage,
                relatedKnownWords,
                pKnown,
            });
        }
        const recordedContext = await recordVocabContext({
            ownerId: activeOwnerId,
            word,
            hanja: origin,
            definition,
            sentence: contextSentence,
            sourceBookUri: sourceBook?.uri ?? currentBook ?? null,
            sourceBookTitle: sourceBook?.title ?? null,
            language: targetLanguage,
        });

        if (!alreadySaved || recordedContext) {
            requestUserDataSync('reader-vocab-save');
        }

        // The DB write has committed — let the parent re-read its book-scoped
        // saved list so the top-bar badge count reflects this save immediately
        // rather than only on the next time the saved panel is opened.
        onSavedWordsChanged?.();

        logInteractionEvent({
            ownerId: activeOwnerId,
            language: targetLanguage,
            word,
            hanja: origin,
            def: definition,
            eventType: 'save',
            sourceBookUri: sourceBook?.uri ?? currentBook ?? null,
            sentence: contextSentence || null,
        }).catch((error) => {
            console.warn('[DictionaryContent] Failed to log save interaction event:', error);
        });
    };

    const toggleUnSave = async (word, origin, definition, options = {}) => {
        onWordUnsave?.(word, options);
        const ownerId = activeOwnerId;
        await removeData(word, origin, definition, targetLanguage, {
            ownerId,
        });
        requestUserDataSync('reader-vocab-unsave');

        // Commit landed — refresh the parent's badge count for this book.
        onSavedWordsChanged?.();

        logInteractionEvent({
            ownerId,
            language: targetLanguage,
            word,
            hanja: origin,
            def: definition,
            eventType: 'unsave',
            sourceBookUri: sourceBook?.uri ?? currentBook ?? null,
        }).catch((error) => {
            console.warn('[DictionaryContent] Failed to log unsave interaction event:', error);
        });
    };

    const isWordSaved = (word) => savedWords.includes(word);

    const goBackFromDrilldown = () => {
        setCurrentHanja(null);
        setDrilldownStack(prev => prev.slice(0, -1));
    };

    // Chinese: look up one character of a longer word (先 of 先生), with a
    // back row to the word.
    const handleChineseCharacterPress = (character) => {
        const next = cleanValue(character);
        if (!next || next === cleanValue(lookupWord)) {
            return;
        }
        setCurrentHanja(null);
        setDrilldownStack(prev => [...prev, next]);
    };

    const chineseCharactersOf = (rawWord) => (
        isChineseBook ? Array.from(cleanValue(rawWord)).filter((ch) => HANJA_RE.test(ch)) : []
    );

    // A Chinese headword of 2+ characters: each character is its own button
    // (dotted underline) opening that character's entry, with a back row to
    // the word. Anything else renders as plain text.
    const renderHeadwordText = (text, textStyle, { plain = false } = {}) => {
        const value = cleanValue(text);
        if (plain || chineseCharactersOf(value).length < 2) {
            return <Text selectable style={textStyle}>{text}</Text>;
        }
        return (
            <View style={styles.zhHeadwordChars}>
                {Array.from(value).map((ch, index) => (HANJA_RE.test(ch) ? (
                    <Pressable
                        key={`${ch}-${index}`}
                        accessibilityRole="button"
                        accessibilityLabel={`${t('lookup.characters')}: ${ch}`}
                        hitSlop={{ top: 6, bottom: 8, left: 1, right: 1 }}
                        onPress={() => handleChineseCharacterPress(ch)}
                        style={({ pressed }) => [styles.zhHeadwordChar, pressed && styles.zhHeadwordCharPressed]}
                    >
                        <Text style={textStyle}>{ch}</Text>
                        <View style={styles.headwordDots}>
                            {[0, 1, 2, 3, 4].map((dot) => (
                                <View key={dot} style={[styles.headwordDot, { backgroundColor: colors.textSubtle }]} />
                            ))}
                        </View>
                    </Pressable>
                ) : (
                    <Text key={`${ch}-${index}`} style={[textStyle, styles.zhHeadwordGap]}>{ch}</Text>
                )))}
            </View>
        );
    };

    const goToPreviousWord = () => {
        if (lookupItemCount <= 1 || currentLookupIndex <= 0) {
            return;
        }

        setExpandedCached({});
        setExpandedWords([]);
        onExpandedStateChange?.(0);
        setActiveWordIndex((currentIndex) => (
            Math.max(0, currentIndex - 1)
        ));
        handleHanjaPress(null);
    };

    const goToNextWord = () => {
        if (lookupItemCount <= 1 || currentLookupIndex >= lookupItemCount - 1) {
            return;
        }

        setExpandedCached({});
        setExpandedWords([]);
        onExpandedStateChange?.(0);
        setActiveWordIndex((currentIndex) => (
            Math.min(lookupItemCount - 1, currentIndex + 1)
        ));
        handleHanjaPress(null);
    };

    const scrollDictionaryToTop = useCallback(() => {
        dictionaryScrollRef.current?.scrollTo?.({ y: 0, animated: true });
    }, []);

    const renderDrilldownBackRow = () => {
        if (drilldownStack.length === 0) {
            return null;
        }

        return (
            <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('lookup.backToWord', { word: parentLookupWord })}
                activeOpacity={0.78}
                onPress={goBackFromDrilldown}
                style={[styles.drilldownBackRow, { borderBottomColor: palette.border }]}
            >
                <MaterialIcons name="chevron-left" size={18} color={palette.mutedText} />
                <Text style={[styles.drilldownBackText, { color: palette.mutedText }]}>
                    {parentLookupWord}
                </Text>
            </TouchableOpacity>
        );
    };

    // A phrase's card ("gave up") and the tapped word's ("gave"): two chips to
    // switch between them, the shown one filled.
    const renderPhraseChips = () => {
        if (!tappedPhraseWord || drilldownStack.length > 0) {
            return null;
        }
        const chips = [
            { key: 'phrase', label: cleanValue(highlightedWord), active: !showPhraseWord },
            { key: 'word', label: tappedPhraseWord, active: showPhraseWord },
        ];
        return (
            <View style={styles.phraseChipRow} testID="phrase-chips">
                {chips.map((chip) => (
                    <TouchableOpacity
                        key={chip.key}
                        testID={`phrase-chip-${chip.key}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: chip.active }}
                        activeOpacity={0.78}
                        onPress={() => {
                            if (chip.active) return;
                            setCurrentHanja(null);
                            setShowPhraseWord(chip.key === 'word');
                        }}
                        style={[
                            styles.phraseChip,
                            { borderColor: palette.border },
                            chip.active && { backgroundColor: palette.action, borderColor: palette.action },
                        ]}
                    >
                        <Text
                            numberOfLines={1}
                            style={[styles.phraseChipText, { color: chip.active ? palette.actionText : palette.mutedText }]}
                        >
                            {chip.label}
                        </Text>
                    </TouchableOpacity>
                ))}
            </View>
        );
    };

    const renderDictionaryPanel = (children) => (
        <View style={[styles.panelContent, styles.dictionaryPanelContent, { backgroundColor: palette.surface }]}>
            <ScrollView
                ref={dictionaryScrollRef}
                style={styles.dictionaryScroll}
                contentContainerStyle={[
                    styles.dictionaryScrollContent,
                    hasWordNavigation && styles.dictionaryScrollContentWithNav,
                ]}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled={isDictionaryScrollable}
                scrollEnabled={isDictionaryScrollable}
                showsVerticalScrollIndicator={isDictionaryScrollable}
                bounces={isDictionaryScrollable}
                onLayout={(event) => {
                    setDictionaryViewportHeight(event.nativeEvent.layout.height);
                }}
                onContentSizeChange={(_, height) => {
                    setDictionaryContentHeight(height);
                    onContentHeightChange?.(height);
                }}
            >
                {renderDrilldownBackRow()}
                {renderPhraseChips()}
                {children}
            </ScrollView>
        </View>
    );

    const renderHanja = (hanja, variant = 'entry', sourceWord = null, sourceWordDetails = {}) => {
        if (!hasHanja(hanja)) {
            return null;
        }

        const isEntry = variant === 'entry';
        const hanjaStyle = [
            isEntry ? styles.entryHanja : styles.extraHanja,
            { color: isEntry ? colors.textSecondary : palette.mutedText },
        ];
        const hanjaCharacters = getHanjaCharacters(hanja);
        let hanjaTokenIndex = -1;

        return (
            <View style={[styles.hanjaGroup, isEntry ? styles.entryHanjaGroup : styles.extraHanjaGroup]}>
                {!isEntry ? <Text style={hanjaStyle}>(</Text> : null}
                {cleanValue(hanja).split('').map((char, index) => {
                    if (!HANJA_RE.test(char)) {
                        return <Text key={`${char}-${index}`} style={hanjaStyle}>{char}</Text>;
                    }

                    hanjaTokenIndex += 1;
                    const selectedHanjaIndex = hanjaTokenIndex;

                    return (
                        <TouchableOpacity
                            key={`${char}-${index}`}
                            accessibilityRole="button"
                            accessibilityLabel={`${t('hanja.rootCharacters')}: ${char}`}
                            activeOpacity={0.7}
                            hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                            onPress={() => {
                                handleHanjaPress(char, sourceWord, {
                                    characters: hanjaCharacters,
                                    index: selectedHanjaIndex,
                                    sourceWordDetails,
                                });
                                onRequestExpand?.();
                            }}
                            style={styles.hanjaToken}
                        >
                            <Text style={hanjaStyle}>{char}</Text>
                            {isEntry ? (
                                <View style={styles.headwordDots}>
                                    {[0, 1, 2, 3].map((dot) => (
                                        <View key={dot} style={[styles.headwordDot, { backgroundColor: colors.textSubtle }]} />
                                    ))}
                                </View>
                            ) : null}
                        </TouchableOpacity>
                    );
                })}
                {!isEntry ? <Text style={hanjaStyle}>)</Text> : null}
            </View>
        );
    };

    const saveNudgeShown = Boolean(saveNudge.show);
    useEffect(() => {
        onSaveNudgeChange?.(saveNudgeShown);
    }, [onSaveNudgeChange, saveNudgeShown]);
    // The save nudge under the first heading: a pointer up to the bookmark
    // ('coach'), or a quiet card after a run of lookups with nothing saved.
    const renderSaveNudge = () => {
        if (saveNudge.show === 'coach') {
            return (
                <Pressable
                    testID="save-nudge-coach"
                    onPress={saveNudge.dismiss}
                    accessibilityRole="button"
                    accessibilityHint={t('saveNudge.dismiss')}
                    style={styles.saveCoach}
                >
                    <View style={[styles.saveCoachCaret, { borderBottomColor: palette.text }]} />
                    <View style={[styles.saveCoachBubble, { backgroundColor: palette.text }]}>
                        <Text style={[styles.saveCoachText, { color: palette.surface }]}>
                            {t('saveNudge.coach')}
                        </Text>
                    </View>
                </Pressable>
            );
        }
        if (saveNudge.show === 'card') {
            return (
                <View testID="save-nudge-card" style={[styles.saveCard, { borderColor: palette.border }]}>
                    <Text style={[styles.saveCardText, { color: palette.text }]}>
                        {t('saveNudge.card', { count: saveNudge.count })}
                    </Text>
                    <View style={styles.saveCardActions}>
                        <TouchableOpacity testID="save-nudge-later" onPress={saveNudge.dismiss} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                            <Text style={[styles.saveCardAction, { color: palette.mutedText }]}>{t('saveNudge.notNow')}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity testID="save-nudge-show" onPress={saveNudge.showCoach} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                            <Text style={[styles.saveCardAction, { color: palette.text }]}>{t('saveNudge.showMe')}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            );
        }
        return null;
    };

    // A bookmark at the end of the heading row saves the word (outline) or
    // takes the save back (filled). A second tap on the word in the page does
    // the same. Without a definition to save the slot stays empty.
    const renderSaveIcon = ({ word, hanja = '', definition = '', requireDefinition = true }) => {
        const canSave = !requireDefinition || hasSavableDefinition(definition);
        const saved = canSave && isWordSaved(word);
        const toggle = () => (saved ? toggleUnSave(word, hanja, definition) : toggleSave(word, hanja, definition));
        if (canSave && !primarySaveToggleRef.current) {
            primarySaveToggleRef.current = toggle;
        }
        if (!canSave) {
            return <View style={styles.saveIconButton} />;
        }
        return (
            <TouchableOpacity
                style={styles.saveIconButton}
                onPress={toggle}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={saved ? t('lookup.saved') : t('lookup.save')}
                accessibilityState={{ selected: saved }}
            >
                <MaterialIcons
                    name={saved ? 'bookmark' : 'bookmark-border'}
                    size={20}
                    color={saved ? palette.text : palette.mutedText}
                />
            </TouchableOpacity>
        );
    };

    const handlePronunciationPress = async ({ word, audioUs, audioUk, preferredAccent }) => {
        try {
            const result = await playEnglishPronunciation({
                word,
                audioUs,
                audioUk,
                preferredAccent,
            });
            setSpeechUnavailable(result === 'unavailable');
        } catch (error) {
            console.warn('[DictionaryContent] pronunciation playback failed:', error?.message || error);
        }
    };

    // Korean and Chinese words (and any word with no recording) are read by
    // the phone's own voice: no network, so the sound comes at once.
    const handleSpeakWord = async (word) => {
        try {
            const result = await playWordPronunciation({
                word,
                language: targetLanguage,
                script: getRuntimeChineseScript(),
            });
            setSpeechUnavailable(result === 'unavailable');
        } catch (error) {
            console.warn('[DictionaryContent] word speech failed:', error?.message || error);
        }
    };

    const renderSpeakButton = (word) => {
        if (!cleanValue(word)) {
            return null;
        }
        return (
            <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('lookup.playPronunciation', { word })}
                activeOpacity={0.78}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                onPress={() => handleSpeakWord(word)}
                style={styles.speakButton}
                testID="dictionary-speak-button"
            >
                <MaterialIcons name="volume-up" size={18} color={palette.mutedText} />
            </TouchableOpacity>
        );
    };

    // Said once under the heading when a play button found no voice for the
    // language (a toast would be Android only).
    const renderSpeechUnavailable = () => (speechUnavailable ? (
        <Text style={[styles.speechUnavailable, { color: palette.mutedText }]} accessibilityLiveRegion="polite">
            {t('read.listenUnavailable')}
        </Text>
    ) : null);

    // English: the form tapped when the headword is its base form, so the
    // reader sees where "cumber" came from ("cumbered → cumber").
    const renderInflectedFrom = (word) => {
        const headword = cleanValue(word);
        const surface = cleanValue(tappedSurface);
        if (!isEnglishBook || !headword || !surface || headword.includes(' ') || surface.includes(' ')) {
            return null;
        }
        if (surface.toLowerCase() === headword.toLowerCase()) {
            return null;
        }
        return (
            <Text style={[styles.inflectedFrom, { color: palette.mutedText }]} testID="dictionary-inflected-from">
                {`${surface} → ${headword}`}
            </Text>
        );
    };

    const renderPronunciationControls = ({ word, audioUs, audioUk }) => {
        if (!isEnglishBook || !cleanValue(word)) {
            return null;
        }

        return (
            <View style={styles.pronunciationControls}>
                {[
                    ['us', t('lookup.accentUs'), t('lookup.playUsPronunciation', { word })],
                    ['uk', t('lookup.accentUk'), t('lookup.playUkPronunciation', { word })],
                ].map(([accent, label, accessibilityLabel]) => (
                    <TouchableOpacity
                        key={accent}
                        accessibilityRole="button"
                        accessibilityLabel={accessibilityLabel}
                        activeOpacity={0.78}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        onPress={() => handlePronunciationPress({
                            word,
                            audioUs,
                            audioUk,
                            preferredAccent: accent,
                        })}
                        style={[
                            styles.pronunciationAccentButton,
                            {
                                borderColor: palette.border,
                                backgroundColor: palette.secondaryButtonBg,
                            },
                        ]}
                    >
                        <MaterialIcons name="volume-up" size={13} color={palette.mutedText} />
                        <Text style={[styles.pronunciationAccentText, { color: palette.mutedText }]}>
                            {label}
                        </Text>
                    </TouchableOpacity>
                ))}
            </View>
        );
    };

    const renderHeadwordChevron = (direction) => {
        const isPrevious = direction === 'previous';
        const disabled = !hasWordNavigation
            || (isPrevious ? currentLookupIndex <= 0 : currentLookupIndex >= lookupItemCount - 1);

        return (
            <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={isPrevious ? t('lookup.previousDetectedWord') : t('lookup.nextDetectedWord')}
                activeOpacity={disabled ? 1 : 0.78}
                disabled={disabled}
                onPress={isPrevious ? goToPreviousWord : goToNextWord}
                hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                style={styles.headwordChevronButton}
            >
                {hasWordNavigation ? (
                    <MaterialIcons
                        name={isPrevious ? 'chevron-left' : 'chevron-right'}
                        size={24}
                        color={disabled ? colors.frame : colors.textSecondary}
                    />
                ) : null}
            </TouchableOpacity>
        );
    };

    // Pinyin with each syllable in its tone's quiet colour, so the tone reads
    // even where its mark is small. Plain pinyin (no marks, e.g. a guess with
    // the tones covered) stays in the text colour.
    const renderTonedPinyin = (text) => {
        const segments = pinyinToneSegments(text);
        if (!segments) return text;
        // The same theme the panel's ink comes from.
        const dark = Boolean(themeIsDark ?? isDarkMode);
        return segments.map((segment, index) => (
            segment.tone === undefined
                ? segment.text
                : (
                    <Text key={`tone-${index}`} style={{ color: toneColor(segment.tone, dark) }}>
                        {segment.text}
                    </Text>
                )
        ));
    };

    // Chinese sound under a guess: nothing (tiles for the syllables and the
    // tones), the syllables without their tones ("ma", a tile for the tones),
    // or the whole pinyin. A tap on Tones first shows it all but counts only
    // the tones as missed: the reader knew the syllables.
    const guessPinyinView = (guess, rawPinyin) => {
        const text = cleanValue(rawPinyin);
        if (!guess) return { text, tiles: [] };
        const syllablesHidden = isGuessHidden(guess, 'pinyin') && !guess.revealed.includes('tones');
        const tonesHidden = isGuessHidden(guess, 'tones');
        if (syllablesHidden) {
            return { text: '', tiles: tonesHidden ? ['pinyin', 'tones'] : ['pinyin'] };
        }
        return { text: tonesHidden ? stripTones(text) : text, tiles: tonesHidden ? ['tones'] : [] };
    };

    const guessPartLabel = (part) => t(
        part === 'pinyin' ? 'lookup.guessPinyin' : (part === 'tones' ? 'lookup.guessTones' : 'lookup.guessMeaning')
    );

    // A covered part: a tap shows it (and marks it as not known).
    const renderGuessTile = (guess, part, { block = false } = {}) => {
        const label = guessPartLabel(part);
        return (
            <TouchableOpacity
                key={`guess-${part}`}
                testID={`guess-tile-${part}`}
                accessibilityRole="button"
                accessibilityLabel={t('lookup.guessRevealPart', { part: label })}
                activeOpacity={0.7}
                hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                onPress={() => revealGuess(guess.word, part)}
                style={[
                    styles.guessTile,
                    block && styles.guessTileBlock,
                    { borderColor: palette.border, backgroundColor: palette.secondaryButtonBg },
                ]}
            >
                <MaterialIcons name="visibility" size={block ? 16 : 14} color={palette.mutedText} />
                <Text style={[styles.guessTileText, { color: palette.mutedText }]}>{label}</Text>
            </TouchableOpacity>
        );
    };

    // The time left to recall (it empties, then everything shows) and a way
    // to show it all at once.
    const renderGuessBar = (guess) => {
        if (!isGuessOpen(guess)) return null;
        return (
            <View style={styles.guessBarRow} testID="guess-bar">
                <View style={[styles.guessTrack, { backgroundColor: palette.border }]}>
                    <Animated.View
                        style={[
                            styles.guessFill,
                            {
                                backgroundColor: palette.mutedText,
                                width: guessBar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
                            },
                        ]}
                    />
                </View>
                <TouchableOpacity
                    testID="guess-show-all"
                    accessibilityRole="button"
                    activeOpacity={0.7}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    onPress={() => revealGuess(guess.word, 'all')}
                >
                    <Text style={[styles.guessShowAllText, { color: palette.mutedText }]}>
                        {t('lookup.guessShowAll')}
                    </Text>
                </TouchableOpacity>
            </View>
        );
    };

    const renderEntryHeading = ({ word, hanja, definition, gloss = '', pos, romanization, ipa, pinyin, simplified, traditional, audioUs, audioUk, guess = null }) => {
        const sourceWordDetails = buildSourceWordDetails({ hanja, definition });
        const meaningCovered = isGuessHidden(guess, 'meaning');
        // Korean hanja carry the meaning: they come with it.
        const hanjaElement = isKoreanBook && !meaningCovered ? renderHanja(hanja, 'entry', word, sourceWordDetails) : null;
        const zhGuess = isChineseBook ? guessPinyinView(guess, pinyin) : null;
        const romanizationText = cleanValue(romanization);
        const ipaText = cleanValue(ipa);
        const pronunciationText = isEnglishBook ? ipaText : (isChineseBook ? zhGuess.text : romanizationText);
        const pronunciationControls = renderPronunciationControls({ word, audioUs, audioUk });

        // Chinese shows BOTH headword forms so the reader sees the word in whichever
        // script they didn't tap. Only rendered when the two forms actually differ
        // (many words are identical across Simplified/Traditional).
        const simplifiedText = cleanValue(simplified);
        const traditionalText = cleanValue(traditional);
        const showBothScripts = isChineseBook
            && simplifiedText
            && traditionalText
            && simplifiedText !== traditionalText;
        // When a Chinese word differs across scripts, fold both forms into the
        // headword itself as "simplified / traditional" rather than a separate row.
        const headwordText = showBothScripts ? `${simplifiedText} / ${traditionalText}` : word;

        // Word and hanja on the left on one baseline, the pronunciation an
        // italic meta line under them (Chinese keeps its pinyin face), the
        // save button at the top right; the word arrows sit beside it when
        // there are several words to step through.
        return (
            <View style={styles.entryHeading}>
                <View style={styles.headwordRow}>
                    <View style={styles.headwordMain}>
                        <View style={styles.wordLine}>
                            {renderHeadwordText(
                                headwordText,
                                [styles.entryWord, isChineseBook && styles.zhEntryWord, { color: palette.text }],
                                { plain: meaningCovered }
                            )}
                            {hanjaElement}
                        </View>
                        {renderInflectedFrom(word)}
                        {!isEnglishBook ? (
                            <View style={styles.entryMetaRow}>
                                {pronunciationText ? (
                                    <Text
                                        // Android lays a selectable text out narrower than
                                        // it measures it: "qū chǐ" wrapped to a hidden line.
                                        selectable={Platform.OS !== 'android'}
                                        textBreakStrategy="simple"
                                        style={[
                                            styles.entryMeta,
                                            isChineseBook && styles.zhHeadingPinyin,
                                            { color: isChineseBook ? palette.text : colors.textTertiary },
                                        ]}
                                    >
                                        {isChineseBook ? renderTonedPinyin(pronunciationText) : pronunciationText}
                                    </Text>
                                ) : null}
                                {zhGuess?.tiles.map((part) => renderGuessTile(guess, part))}
                                {/* The voice would say the covered sound. */}
                                {!zhGuess?.tiles.length ? renderSpeakButton(word) : null}
                            </View>
                        ) : null}
                        {pronunciationControls || (isEnglishBook && pronunciationText) ? (
                            <View style={styles.entryMetaRow}>
                                {isEnglishBook && pronunciationText ? (
                                    <Text
                                        // Android lays a selectable text out narrower than it
                                        // measures it: "/ˈhəʊp/" wrapped to a hidden line.
                                        selectable={Platform.OS !== 'android'}
                                        textBreakStrategy="simple"
                                        style={[styles.ipaText, { color: colors.textTertiary }]}
                                    >
                                        {pronunciationText}
                                    </Text>
                                ) : null}
                                {pronunciationControls}
                            </View>
                        ) : null}
                        {renderSpeechUnavailable()}
                    </View>
                    {hasWordNavigation ? renderHeadwordChevron('previous') : null}
                    {hasWordNavigation ? renderHeadwordChevron('next') : null}
                    {/* A word with only a short meaning (a machine gloss, no
                        dictionary senses) is still saved, with that meaning. */}
                    {renderSaveIcon({ word, hanja, definition: cleanValue(definition) || cleanValue(gloss) })}
                </View>
            </View>
        );
    };

    const renderExtraDefinitions = (entries) => {
        if (!Array.isArray(entries) || entries.length === 0) {
            return null;
        }

        return (
            <ScrollView
                style={[styles.extraList, { borderTopColor: palette.border }]}
                contentContainerStyle={styles.extraListContent}
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
            >
                {entries.map((entry, index) => {
                    const word = cleanValue(entry.word) || lookupWord;
                    const hanja = getEntryHanja(entry);
                    const definition = getEntryDefinition(entry);
                    const savableDefinition = definition || getEntryGloss(entry);
                    const pinyin = getEntryPinyin(entry);
                    const sourceWordDetails = buildSourceWordDetails({ hanja, definition });
                    const saved = isWordSaved(word);

                    return (
                        <View
                            key={`${word}-${hanja}-${definition}-${index}`}
                            style={[
                                styles.extraDefinitionRow,
                                index > 0 && { borderTopColor: palette.border, borderTopWidth: StyleSheet.hairlineWidth },
                            ]}
                        >
                            <View style={styles.extraDefinitionBody}>
                                <View style={styles.extraWordLine}>
                                    <Text selectable style={[styles.extraWord, { color: palette.text }]}>{word}</Text>
                                    {isKoreanBook ? renderHanja(hanja, 'extra', word, sourceWordDetails) : null}
                                </View>
                                {isChineseBook && pinyin ? (
                                    <Text selectable style={[styles.extraMeta, { color: palette.mutedText }]}>
                                        {pinyin}
                                    </Text>
                                ) : null}
                                {isEnglishBook && (getEntryPos(entry) || getEntryGloss(entry)) ? (
                                    <Text selectable style={[styles.extraMeta, { color: palette.mutedText }]}>
                                        {[toSentenceCase(formatPos(getEntryPos(entry), t)), getEntryGloss(entry)]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </Text>
                                ) : null}
                                {isEnglishBook && definition ? (
                                    renderEnglishSenses(definition, styles.extraDefinition, palette.secondaryText)
                                ) : (
                                    <Text selectable style={[styles.extraDefinition, { color: palette.secondaryText }]}>
                                        {definition || t('lookup.noEnglishDefinition')}
                                    </Text>
                                )}
                            </View>
                            {hasSavableDefinition(savableDefinition) ? (
                                <TouchableOpacity
                                    accessibilityRole="button"
                                    accessibilityLabel={saved
                                        ? t('lookup.removeWord', { word })
                                        : t('lookup.saveWord', { word })}
                                    activeOpacity={0.85}
                                    style={[
                                        styles.extraSaveButton,
                                        {
                                            backgroundColor: saved ? palette.action : palette.secondaryButtonBg,
                                            borderColor: saved ? palette.action : palette.border,
                                        },
                                    ]}
                                    onPress={() =>
                                        saved
                                            ? toggleUnSave(word, hanja, savableDefinition, { includeSurface: false })
                                            : toggleSave(word, hanja, savableDefinition, { includeSurface: false })
                                    }
                                >
                                    <MaterialIcons
                                        name={saved ? 'check' : 'add'}
                                        size={18}
                                        color={saved ? palette.icon : palette.secondaryButtonText}
                                    />
                                </TouchableOpacity>
                            ) : null}
                        </View>
                    );
                })}
            </ScrollView>
        );
    };

    // A reading's senses, either as one line or a numbered list when there are many.
    const renderZhSenses = (senses, color) => {
        if (!Array.isArray(senses) || senses.length === 0) {
            return null;
        }
        if (senses.length === 1) {
            return (
                <Text selectable style={[styles.definitionText, { color }]}>
                    {senses[0]}
                </Text>
            );
        }
        return (
            <View style={styles.zhSenseList}>
                {senses.map((sense, index) => (
                    <View key={`${sense}-${index}`} style={styles.zhSenseItem}>
                        <Text style={[styles.zhSenseNumber, { color }]}>{`${index + 1}.`}</Text>
                        <Text selectable style={[styles.zhSenseText, { color }]}>{sense}</Text>
                    </View>
                ))}
            </View>
        );
    };

    // Replace a bare "variant of X" sense with X's actual senses (fetched into
    // zhReadings by the effect below), so a reference never shows up as the meaning.
    // Falls back to the raw sense if the target isn't resolved yet.
    const resolveZhVariantSenses = (senses) => (senses || []).flatMap((sense) => {
        const reference = getZhVariantReference(sense);
        if (!reference) {
            return [sense];
        }
        const target = Array.isArray(zhReadings[reference]) ? dedupeZhReadings(zhReadings[reference]) : null;
        if (target && target.length > 0 && target[0].senses.length > 0) {
            return target[0].senses.map((targetSense, index) => (
                index === 0 ? t('lookup.variantOf', { reference, sense: targetSense }) : targetSense
            ));
        }
        return [sense];
    });

    // Assemble the readings for a tapped Chinese word: all pronunciations (deduped by
    // pinyin), each with variant references resolved, plus flags describing how many
    // distinct readings/meanings there are so the caller can pick a layout.
    const getChineseReadingsData = (word, fallbackPinyin, fallbackDefinition) => {
        const loaded = Array.isArray(zhReadings[word]) ? dedupeZhReadings(zhReadings[word]) : [];
        const base = loaded.length > 0
            ? loaded
            : (cleanValue(fallbackDefinition)
                ? [{
                    word,
                    pinyin: cleanValue(fallbackPinyin),
                    definition: cleanValue(fallbackDefinition),
                    senses: splitZhSenses(fallbackDefinition),
                }]
                : []);
        const readings = base.map((reading) => ({
            ...reading,
            senses: resolveZhVariantSenses(reading.senses),
        }));
        const distinctPinyins = [...new Set(readings.map((reading) => reading.pinyin).filter(Boolean))];
        const distinctDefinitions = [...new Set(readings.map((reading) => reading.definition))];
        const rowLayout = readings.length > 1 && distinctPinyins.length > 1 && distinctDefinitions.length > 1;
        return { readings, distinctPinyins, distinctDefinitions, rowLayout };
    };

    // Chinese meaning body (pinyin lives in the heading now, alongside the character):
    //  · multiple readings + differing meanings → one row per reading (char · pinyin · senses)
    //  · otherwise → the numbered senses; the heading carries the pinyin(s).
    const renderChineseBody = ({ readings, distinctDefinitions, rowLayout }, guess = null) => {
        if (readings.length === 0) {
            return (
                <Text selectable style={[styles.emptyDefinition, { color: palette.emptyText }]}>
                    {t('lookup.noDictionaryEntry')}
                </Text>
            );
        }

        if (rowLayout) {
            return (
                <View style={styles.zhReadingList}>
                    {readings.map((reading, index) => (
                        <View
                            key={`${reading.pinyin}-${index}`}
                            style={[
                                styles.zhReadingRow,
                                index > 0 && { borderTopColor: palette.border, borderTopWidth: StyleSheet.hairlineWidth },
                            ]}
                        >
                            <View style={styles.zhReadingLead}>
                                <Text selectable style={[styles.zhReadingChar, { color: palette.text }]}>
                                    {reading.word || ''}
                                </Text>
                                <Text selectable style={[styles.zhReadingPinyin, { color: palette.text }]}>
                                    {guess
                                        ? (renderTonedPinyin(guessPinyinView(guess, reading.pinyin).text) || '· · ·')
                                        : renderTonedPinyin(reading.pinyin)}
                                </Text>
                            </View>
                            <View style={styles.zhReadingSenses}>
                                {renderZhSenses(reading.senses, palette.secondaryText)}
                            </View>
                        </View>
                    ))}
                </View>
            );
        }

        // One pronunciation (or several sharing one meaning): number the senses. When
        // several readings share a pronunciation, gather their senses together.
        const senses = distinctDefinitions.length === 1
            ? readings[0].senses
            : [...new Set(readings.flatMap((reading) => reading.senses))];
        return (
            <View style={styles.zhSingleReading}>
                {renderZhSenses(senses, palette.secondaryText)}
            </View>
        );
    };

    // Per-character breakdown shown when a multi-character Chinese word is expanded:
    // one row per glyph with its (primary) pinyin and definition, fetched into
    // zhReadings by the effect above.
    const renderChineseCharacterBreakdown = (rawWord) => {
        const chars = Array.from(cleanValue(rawWord)).filter((ch) => HANJA_RE.test(ch));
        if (chars.length < 2) {
            return null;
        }
        return (
            <View style={[styles.zhCharSection, { borderTopColor: palette.border }]}>
                <Text style={[styles.zhCharSectionTitle, { color: palette.mutedText }]}>
                    {t('lookup.characters')}
                </Text>
                {chars.map((ch, index) => {
                    const raw = zhReadings[ch];
                    const readings = Array.isArray(raw) ? dedupeZhReadings(raw) : [];
                    const primary = readings[0] || null;
                    const senses = primary ? resolveZhVariantSenses(primary.senses) : [];
                    const isLoading = raw === 'loading' || raw === undefined;
                    return (
                        <TouchableOpacity
                            key={`${ch}-${index}`}
                            accessibilityRole="button"
                            accessibilityLabel={`${t('lookup.characters')}: ${ch}`}
                            activeOpacity={0.7}
                            onPress={() => handleChineseCharacterPress(ch)}
                            style={[
                                styles.zhCharRow,
                                index > 0 && { borderTopColor: palette.border, borderTopWidth: StyleSheet.hairlineWidth },
                            ]}
                        >
                            <View style={styles.zhCharLead}>
                                <Text selectable style={[styles.zhCharGlyph, { color: palette.text }]}>{ch}</Text>
                                {primary?.pinyin ? (
                                    <Text selectable style={[styles.zhCharPinyin, { color: palette.text }]}>
                                        {renderTonedPinyin(primary.pinyin)}
                                    </Text>
                                ) : null}
                            </View>
                            <View style={styles.zhCharSenses}>
                                {senses.length > 0 ? (
                                    renderZhSenses(senses, palette.secondaryText)
                                ) : (
                                    <Text style={[styles.zhSenseText, { color: palette.emptyText }]}>
                                        {isLoading ? '…' : t('lookup.noDictionaryEntry')}
                                    </Text>
                                )}
                            </View>
                        </TouchableOpacity>
                    );
                })}
            </View>
        );
    };

    // For when the definition isn't enough: what the word means in the
    // sentence it was tapped in, and its grammar.
    const renderExplain = (style) => {
        if (!canExplain) return null;
        if (!explaining) {
            return (
                <TouchableOpacity
                    onPress={() => setExplainedWord(rootWord)}
                    style={[styles.explainButton, { backgroundColor: colors.surfaceMuted }, style]}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    testID="explain-in-sentence"
                >
                    <MaterialIcons name="auto-awesome" size={16} color={colors.textTertiary} />
                    <Text style={[styles.explainButtonText, { color: colors.textSecondary }]}>
                        {t('lookup.explainInSentence')}
                    </Text>
                </TouchableOpacity>
            );
        }
        return (
            <View style={[styles.explain, { borderTopColor: palette.border }, style]}>
                <ExplainView
                    inline
                    text={rootWord}
                    sentence={contextSentence}
                    language={targetLanguage}
                    interfaceLanguage={interfaceLanguage}
                    ownerId={activeOwnerId}
                    bookUri={currentBook}
                    bookTitle={sourceBook?.title ?? null}
                />
            </View>
        );
    };

    const renderPrimaryEntry = ({
        key,
        word,
        hanja,
        definition,
        gloss,
        pos,
        romanization,
        ipa,
        pinyin,
        simplified,
        traditional,
        audioUs,
        audioUk,
        showMore,
        showLess,
        onMore,
        onLess,
        extraEntries,
        separated,
        fallbackLanguage = null,
    }) => {
        const posLabel = toSentenceCase(formatPos(pos, t));

        // Chinese keeps pinyin in the heading (to the right of the character); when a
        // word has several readings with different meanings, each reading carries its
        // own pinyin in the body rows instead, so the heading shows none.
        const zhData = isChineseBook
            ? getChineseReadingsData(cleanValue(word), pinyin, definition)
            : null;
        const zhHeadingPinyin = zhData && !zhData.rowLayout
            ? (zhData.distinctPinyins.join(' / ') || null)
            : null;
        const headingPinyin = isChineseBook ? zhHeadingPinyin : pinyin;
        const guess = guessViewFor(word, {
            create: Boolean(cleanValue(definition) || cleanValue(gloss)),
            hasPinyin: !isChineseBook || Boolean(cleanValue(pinyin) || zhData?.distinctPinyins.length),
        });
        const meaningCovered = isGuessHidden(guess, 'meaning');

        return (
            <View key={key} style={[styles.primaryEntry, separated && { borderTopColor: palette.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
                {renderEntryHeading({
                    word,
                    hanja,
                    definition,
                    gloss,
                    pos,
                    romanization,
                    ipa,
                    pinyin: headingPinyin,
                    simplified,
                    traditional,
                    audioUs,
                    audioUk,
                    guess,
                })}
                {!separated ? renderSaveNudge() : null}
                {fallbackLanguage ? (
                    // KRDICT was unavailable for the interface language, so these
                    // are the bundled English senses (not cached; a later lookup
                    // fetches the real translation).
                    <Text
                        style={[styles.fallbackNotice, { color: palette.mutedText }]}
                        accessibilityRole="text"
                    >
                        {t('lookup.englishFallbackNotice')}
                    </Text>
                ) : null}
                {meaningCovered ? (
                    <View style={styles.guessMeaningRow}>
                        {renderGuessTile(guess, 'meaning', { block: true })}
                    </View>
                ) : isChineseBook ? (
                        <View style={styles.zhBody}>
                            {renderChineseBody(zhData, guess)}
                            {isPanelExpanded ? renderChineseCharacterBreakdown(cleanValue(word)) : null}
                        </View>
                    ) : (
                    isEnglishBook ? (
                        renderEnglishBody({ definition, gloss, pos, posLabel })
                    ) : (
                    <>
                        <View style={[styles.definitionRow, !posLabel && styles.definitionRowSolo]}>
                            {posLabel ? (
                                <View style={[styles.posBadge, { backgroundColor: colors.surfaceMuted }]}>
                                    <Text style={[styles.posBadgeText, { color: colors.textSecondary }]}>
                                        {posLabel}
                                    </Text>
                                </View>
                            ) : null}
                            {definition ? (
                                <Text selectable style={[styles.definitionText, styles.entryDefinitionText, { color: palette.text }]}>
                                    {definition}
                                </Text>
                            ) : (
                                <Text selectable style={[styles.emptyDefinition, { color: palette.emptyText }]}>
                                    {t('lookup.noDictionaryEntry')}
                                </Text>
                            )}
                        </View>
                        {isPanelExpanded && showLess ? renderExtraDefinitions(extraEntries) : null}
                    </>
                    ))}
                {!separated && !meaningCovered ? renderExplain() : null}
                {renderGuessBar(guess)}
            </View>
        );
    };

    // English: the short meaning first (the learner-language equivalents, or
    // the first sense cut to its first clause). The full senses wait behind
    // "More meanings" (the expanded panel), which is only offered when they
    // say more than the short meaning (englishEntryHasMore).
    const renderEnglishBody = ({ definition, gloss, pos, posLabel }) => {
        const shortMeaning = cleanValue(gloss) || shortEnglishSense(definition);
        const hasMore = englishEntryHasMore({ definition, gloss, pos });
        return (
            <>
                <View style={[styles.definitionRow, !posLabel && styles.definitionRowSolo]}>
                    {posLabel ? (
                        <View style={[styles.posBadge, { backgroundColor: colors.surfaceMuted }]}>
                            <Text style={[styles.posBadgeText, { color: colors.textSecondary }]}>
                                {posLabel}
                            </Text>
                        </View>
                    ) : null}
                    {shortMeaning ? (
                        <Text selectable style={[styles.definitionText, styles.entryDefinitionText, { color: palette.text }]}>
                            {shortMeaning}
                        </Text>
                    ) : (
                        <Text selectable style={[styles.emptyDefinition, { color: palette.emptyText }]}>
                            {t('lookup.noDictionaryEntry')}
                        </Text>
                    )}
                    {/* More meanings: a small chevron at the end of the meaning
                        rather than a row of its own, so the panel stays short. */}
                    {!isPanelExpanded && hasMore ? (
                        <TouchableOpacity
                            onPress={() => onRequestExpand?.()}
                            style={[styles.moreMeaningsButton, { borderColor: palette.border }]}
                            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                            accessibilityRole="button"
                            accessibilityLabel={t('lookup.moreMeanings')}
                        >
                            <MaterialIcons name="expand-more" size={18} color={palette.mutedText} />
                        </TouchableOpacity>
                    ) : null}
                </View>
                {isPanelExpanded && hasMore ? renderEnglishSenses(definition) : null}
            </>
        );
    };

    // An English entry's senses arrive one per line; numbered when there are
    // several, like a learner's dictionary.
    const renderEnglishSenses = (definition, style = styles.englishSenseText, color = palette.secondaryText) => {
        const senses = String(definition).split('\n').map(cleanValue).filter(Boolean);
        if (senses.length <= 1) {
            return (
                <Text selectable style={[style, { color }]}>
                    {senses[0] || definition}
                </Text>
            );
        }
        return (
            <View style={styles.englishSenses}>
                {senses.map((sense, index) => (
                    <Text key={`${index}-${sense}`} selectable style={[style, { color }]}>
                        {`${index + 1}. ${sense}`}
                    </Text>
                ))}
            </View>
        );
    };

    const renderDefinitionLoadingPanel = () => {
        const loadingWord = cleanValue(lookupWord) || tappedSurface;

        return (
            <View style={[styles.panelContent, styles.dictionaryPanelContent, { backgroundColor: palette.surface }]}>
                <View style={styles.definitionLoadingContent}>
                    {loadingWord ? (
                        <View style={styles.definitionLoadingHeadword}>
                            <Text
                                selectable
                                style={[styles.entryWord, styles.definitionLoadingWord, { color: palette.text }]}
                            >
                                {loadingWord}
                            </Text>
                        </View>
                    ) : null}
                    <View style={styles.definitionLoadingArea}>
                        <LookupLoadingSkeleton
                            firstLineOffset={0}
                            secondLineOffset={10}
                            shortLineWidth="66%"
                        />
                    </View>
                </View>
            </View>
        );
    };

    // An English word the dictionary has no entry for (often an archaic or
    // literary one, underlined for being rare) gets a quick machine
    // translation, marked as such.
    const isNotFound = cachedResults !== null
        && cachedResults.length === 0
        && !needsLiveFetch
        && lookupItemCount === 0
        && !liveError;
    const [notFoundTranslation, setNotFoundTranslation] = useState('');
    useEffect(() => {
        setNotFoundTranslation('');
        if (!isNotFound || !isEnglishBook || !lookupWord || String(interfaceLanguage || 'en').startsWith('en')) {
            return undefined;
        }
        let cancelled = false;
        chapterTranslations.translate(lookupWord, 'en', interfaceLanguage)
            .then((text) => {
                const cleaned = typeof text === 'string' ? text.trim() : '';
                if (!cancelled && cleaned && cleaned.toLowerCase() !== lookupWord.toLowerCase()) {
                    setNotFoundTranslation(cleaned);
                }
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [interfaceLanguage, isEnglishBook, isNotFound, lookupWord]);

    // Not-found panel. Mirrors renderDictionaryPanel's structure so the header
    // lives inside a ScrollView while the action row stays pinned below. Without this the content overflowed the fixed
    // sheet height, clipping the word header at the top with no way to scroll.
    const renderNotFoundPanel = () => (
        <View style={[styles.panelContent, styles.dictionaryPanelContent, { backgroundColor: palette.surface }]}>
            <ScrollView
                ref={dictionaryScrollRef}
                style={styles.dictionaryScroll}
                contentContainerStyle={[
                    styles.notFoundScrollContent,
                    styles.notFoundScrollContentCentered,
                ]}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled={isDictionaryScrollable}
                scrollEnabled={isDictionaryScrollable}
                showsVerticalScrollIndicator={isDictionaryScrollable}
                bounces={isDictionaryScrollable}
                onLayout={(event) => {
                    setDictionaryViewportHeight(event.nativeEvent.layout.height);
                }}
                onContentSizeChange={(_, height) => {
                    setDictionaryContentHeight(height);
                    onContentHeightChange?.(height);
                }}
            >
                {renderDrilldownBackRow()}
                {renderPhraseChips()}
                <View style={styles.headwordRow}>
                    <View style={styles.saveIconSpacer} />
                    <View style={styles.notFoundWordLine}>
                        {renderHeadwordText(lookupWord, [styles.entryWord, styles.notFoundWord, { color: palette.text }])}
                        {renderSpeakButton(lookupWord)}
                    </View>
                    {renderSaveIcon({ word: lookupWord, requireDefinition: false })}
                </View>
                {renderSpeechUnavailable()}
                {/* A failed request is not the same as "no entry": say so. */}
                {notFoundTranslation ? (
                    <Text style={[styles.notFoundTranslation, { color: palette.text }]}>
                        {notFoundTranslation}
                    </Text>
                ) : null}
                <Text style={[styles.notFoundSubtext, { color: colors.textSubtle }]}>
                    {liveError
                        ? t('lookup.dictionaryFailed')
                        : (notFoundTranslation ? t('lookup.machineTranslationNote') : t('lookup.noDefinition'))}
                </Text>
                {renderExplain(styles.explainNotFound)}
            </ScrollView>
        </View>
    );

    if (cachedResults === null) {
        return renderDefinitionLoadingPanel();
    }

    if (cachedResults.length === 0 && !needsLiveFetch && lookupItemCount === 0) {
        return renderNotFoundPanel();
    }

    if (needsLiveFetch && !liveError && (isLiveLoading || (dictionaryData.length === 0 && lookupItemCount === 0))) {
        return renderDefinitionLoadingPanel();
    }

    if (!activeLookupItem) {
        return renderNotFoundPanel();
    }

    const cachedEntry = activeLookupItem.cachedEntry;
    const liveEntries = activeLookupItem.liveEntries || [];
    const firstLiveEntry = liveEntries[0];

    if (cachedEntry) {
        const stem = getEntryWord(cachedEntry, activeLookupItem.stem || lookupWord);
        const liveMeta = liveEntryMeta[cachedEntry.stem] || firstLiveEntry || {};
        const extra = extraDefs[cachedEntry.stem];
        const isExpanded = !!expandedCached[cachedEntry.stem];
        const showMore = Array.isArray(extra) && extra.length > 0 && !isExpanded;
        const showLess = isExpanded && Array.isArray(extra) && extra.length > 0;
        const cachedHanja = getEntryHanja(cachedEntry);
        const cachedDefinition = getEntryDefinition(cachedEntry);

        return (
            renderDictionaryPanel(
                <>
                {renderPrimaryEntry({
                    key: `${stem}-${cachedEntry.hanja ?? ''}`,
                    word: stem,
                    hanja: cachedHanja,
                    definition: cachedDefinition,
                    gloss: getEntryGloss(cachedEntry) || getEntryGloss(liveMeta),
                    pos: getEntryPos(cachedEntry) || getEntryPos(liveMeta),
                    romanization: romanizations[stem] || getEntryRomanization(liveMeta),
                    ipa: getEntryIpa(cachedEntry) || getEntryIpa(liveMeta),
                    pinyin: getEntryPinyin(cachedEntry) || getEntryPinyin(liveMeta),
                    simplified: getEntrySimplified(cachedEntry) || getEntrySimplified(liveMeta),
                    traditional: getEntryTraditional(cachedEntry) || getEntryTraditional(liveMeta),
                    audioUs: getEntryAudioUs(cachedEntry) || getEntryAudioUs(liveMeta),
                    audioUk: getEntryAudioUk(cachedEntry) || getEntryAudioUk(liveMeta),
                    showMore,
                    showLess,
                    onMore: () => setExpandedCached(prev => ({ ...prev, [cachedEntry.stem]: true })),
                    onLess: () => setExpandedCached(prev => ({ ...prev, [cachedEntry.stem]: false })),
                    extraEntries: extra,
                    separated: false,
                })}

                {isKoreanBook && isPanelExpanded ? (
                <HanjaDetails
                    hanja={currentHanja?.character ?? getHanjaCharacters(cachedHanja)[0] ?? null}
                    hanjaCharacters={currentHanja?.characters?.length ? currentHanja.characters : getHanjaCharacters(cachedHanja)}
                    sourceWord={currentHanja?.sourceWord ?? stem}
                    sourceWordDetails={currentHanja?.sourceWordDetails ?? {}}
                    onKnownWordMarked={handleRelatedKnownWordMarked}
                    onKnownWordRemoved={handleRelatedKnownWordRemoved}
                    onSourceWordAutoSaved={handleSourceWordAutoSaved}
                    onCarouselIndexChange={scrollDictionaryToTop}
                    isDarkMode={isDarkMode}
                />
                ) : null}
                </>
                ,
                { word: stem, hanja: cachedHanja, definition: cachedDefinition }
            )
        );
    }

    const word = activeLookupItem.stem || lookupWord;
    const first = firstLiveEntry;
    const isExpanded = expandedWords.includes(word);
    const extraEntries = first ? uniqueEntriesByWord(liveEntries.slice(1), first?.word || word) : [];
    const liveHanja = getEntryHanja(first);
    const liveDefinition = getEntryDefinition(first);
    const liveWord = first ? (cleanValue(first.word) || word) : word;

    return renderDictionaryPanel(
        <>
            {first ? renderPrimaryEntry({
                key: `${word}-${first.origin ?? ''}`,
                word: cleanValue(first.word) || word,
                hanja: getEntryHanja(first),
                definition: getEntryDefinition(first),
                gloss: getEntryGloss(first),
                pos: getEntryPos(first),
                romanization: romanizations[word] || getEntryRomanization(first),
                ipa: getEntryIpa(first),
                pinyin: getEntryPinyin(first),
                simplified: getEntrySimplified(first),
                traditional: getEntryTraditional(first),
                audioUs: getEntryAudioUs(first),
                audioUk: getEntryAudioUk(first),
                showMore: extraEntries.length > 0 && !isExpanded,
                showLess: extraEntries.length > 0 && isExpanded,
                onMore: () => setExpandedWords(prev => [...prev, word]),
                onLess: () => setExpandedWords(prev => prev.filter(item => item !== word)),
                extraEntries,
                separated: false,
                fallbackLanguage: getEntryFallbackLanguage(first, interfaceLanguage),
            }) : renderPrimaryEntry({
                key: `${word}-empty`,
                word,
                hanja: '',
                definition: '',
                gloss: '',
                pos: '',
                romanization: romanizations[word],
                ipa: '',
                pinyin: '',
                audioUs: '',
                audioUk: '',
                showMore: false,
                showLess: false,
                separated: false,
            })}

            {isKoreanBook && isPanelExpanded ? (
            <HanjaDetails
                hanja={currentHanja?.character ?? getHanjaCharacters(liveHanja)[0] ?? null}
                hanjaCharacters={currentHanja?.characters?.length ? currentHanja.characters : getHanjaCharacters(liveHanja)}
                sourceWord={currentHanja?.sourceWord ?? word}
                sourceWordDetails={currentHanja?.sourceWordDetails ?? {}}
                onKnownWordMarked={handleRelatedKnownWordMarked}
                onKnownWordRemoved={handleRelatedKnownWordRemoved}
                onSourceWordAutoSaved={handleSourceWordAutoSaved}
                onCarouselIndexChange={scrollDictionaryToTop}
                isDarkMode={isDarkMode}
            />
            ) : null}
        </>
        ,
        { word: liveWord, hanja: liveHanja, definition: liveDefinition }
    );
};

const createStyles = (colors) => StyleSheet.create({
    panelContent: {
        // No flex: 1. The sheet has no fixed height, so the panel hugs its
        // content and only shrinks (the body then scrolls) at the sheet's ceiling.
        flexGrow: 0,
        flexShrink: 1,
        minHeight: 0,
        paddingHorizontal: 0,
        paddingTop: 0,
        paddingBottom: 0,
    },
    dictionaryPanelContent: {
        paddingHorizontal: 0,
        paddingTop: 0,
        paddingBottom: 0,
        position: 'relative',
    },
    dictionaryScroll: {
        flexGrow: 0,
        flexShrink: 1,
        minHeight: 0,
    },
    dictionaryScrollContent: {
        paddingHorizontal: 0,
        paddingTop: 0,
        paddingBottom: 0,
    },
    dictionaryScrollContentWithNav: {
        paddingHorizontal: 0,
    },
    // Compact by default (headword, pronunciation, the short meaning); the
    // full senses wait behind the expanded panel.
    primaryEntry: {
        gap: 4,
        paddingHorizontal: 24,
        paddingTop: 0,
        paddingBottom: 0,
    },
    entryHeading: {
        gap: 0,
    },
    explainButton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        minHeight: 48,
        marginTop: 10,
        marginHorizontal: -8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 14,
    },
    explainButtonText: {
        flex: 1,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 15,
        lineHeight: 20,
    },
    explain: {
        marginTop: 14,
        paddingTop: 14,
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    explainNotFound: {
        alignSelf: 'stretch',
        marginHorizontal: 0,
    },
    headwordRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 0,
    },
    headwordMain: {
        flex: 1,
        minWidth: 0,
        paddingTop: 4,
    },
    headwordChevronButton: {
        width: 32,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    entryHeadingTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
    },
    entryTitleColumn: {
        flex: 1,
        minWidth: 0,
        alignItems: 'center',
    },
    wordLine: {
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'flex-start',
        flexWrap: 'wrap',
        columnGap: 10,
        rowGap: 0,
        paddingTop: 0,
    },
    entryWord: {
        fontFamily: fontFamilies.krSerifSemiBold,
        fontSize: 24,
        lineHeight: 32,
        letterSpacing: 0,
        paddingTop: 0,
        includeFontPadding: true,
    },
    // The meaning beside the part-of-speech chip, left-aligned under the heading.
    entryDefinitionText: {
        fontSize: 17,
        lineHeight: 24,
        textAlign: 'left',
    },
    entryHanja: {
        fontFamily: fontFamilies.krSerifMedium,
        fontSize: 18,
        lineHeight: 24,
    },
    entryMeta: {
        fontFamily: fontFamilies.sansRegular,
        fontStyle: 'italic',
        fontSize: 13,
        lineHeight: 18,
        marginTop: 0,
        textAlign: 'left',
    },
    // Upright: IPA symbols (ˈ ɛ ɹ) fall back to another font, and Android
    // measures an italic fallback run too narrow and clips it.
    ipaText: {
        fontFamily: fontFamilies.sansRegular,
        fontStyle: 'italic',
        fontSize: 13,
        lineHeight: 18,
        marginRight: 4,
    },
    entryMetaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-start',
        gap: 4,
        marginTop: 0,
        flexWrap: 'wrap',
    },
    // A plain icon, clear of the romanization / pinyin beside it.
    speakButton: {
        width: 24,
        height: 24,
        marginLeft: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    speechUnavailable: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 16,
        marginTop: 4,
    },
    inflectedFrom: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 16,
        marginTop: 1,
    },
    pronunciationControls: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
    },
    pronunciationAccentButton: {
        minWidth: 42,
        height: 22,
        borderRadius: 6,
        borderWidth: StyleSheet.hairlineWidth,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 3,
        paddingHorizontal: 6,
    },
    pronunciationAccentText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 11,
        lineHeight: 13,
        letterSpacing: 0,
    },
    headerActions: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        flexShrink: 0,
        gap: 2,
        paddingTop: 0,
        marginRight: -4,
    },
    moreMeaningsButton: {
        width: 26,
        height: 26,
        borderRadius: 13,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    // The saved mark's slot, kept when the mark isn't showing. A 44 box at the heading's top right, its icon lined up with the
    // panel's right padding.
    saveIconButton: {
        width: 44,
        height: 44,
        marginRight: -11,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    // Balances the save icon (44 less its -11 margin) so a centred headword
    // stays centred.
    saveIconSpacer: {
        width: 33,
        flexShrink: 0,
    },
    notFoundWordLine: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        columnGap: 8,
    },
    definitionLoadingContent: {
        paddingHorizontal: 22,
        paddingTop: 6,
        gap: 12,
    },
    definitionLoadingHeadword: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    definitionLoadingWord: {
        textAlign: 'center',
    },
    definitionLoadingArea: {
        minHeight: 36,
    },
    posBadge: {
        borderRadius: radii.chip,
        paddingHorizontal: 8,
        paddingVertical: 3,
        backgroundColor: colors.surfaceMuted,
    },
    posBadgeText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 12,
        lineHeight: 15,
        letterSpacing: 0,
    },
    definitionText: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 16,
        lineHeight: 22,
        letterSpacing: 0,
        // Left, under the word, like the rest of the heading.
        textAlign: 'left',
        // No flexShrink: when the definition can't share the badge's line it wraps
        // as a whole to the next row, then wraps internally within the full width.
        maxWidth: '100%',
    },
    definitionRow: {
        // A wrapping, centered row: the POS badge and definition sit side by side
        // when they fit; a definition too long to share the line wraps as a whole
        // to the next row under the badge (see definitionText.maxWidth).
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'flex-start',
        gap: 10,
        paddingHorizontal: 0,
        paddingTop: 8,
        paddingBottom: 2,
    },
    definitionRowSolo: {
        justifyContent: 'flex-start',
    },
    // --- Chinese readings body ---
    // Keep the characters intact (never break between them) so the pinyin, not the
    // word, is what wraps to a new line when space is tight.
    zhEntryWord: {
        flexShrink: 0,
    },
    // Pinyin sits inline to the right of the character in the heading: a clean sans
    // face, non-italic, sized to sit on the character's baseline. No letter
    // spacing: with it Android measured "qū chǐ" too narrow and wrapped the
    // last syllable out of sight.
    zhHeadingPinyin: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 18,
        lineHeight: 26,
        fontStyle: 'normal',
        textAlign: 'left',
    },
    zhBody: {
        width: '100%',
        paddingTop: 4,
        paddingBottom: 2,
    },
    zhSingleReading: {
        width: '100%',
    },
    // Pinyin: a clean sans face (tone diacritics stay legible) at a comfortable size,
    // rather than the small display-italic used for Korean romanization.
    zhInlinePinyin: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 17,
        lineHeight: 24,
        letterSpacing: 0.2,
        textAlign: 'left',
        marginBottom: 8,
    },
    zhSenseList: {
        width: '100%',
        gap: 5,
    },
    zhSenseItem: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 6,
        paddingHorizontal: 4,
    },
    zhSenseNumber: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 22,
        minWidth: 16,
    },
    zhSenseText: {
        flex: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
        letterSpacing: 0,
    },
    // Row-per-reading layout for heteronyms with distinct meanings.
    zhReadingList: {
        width: '100%',
    },
    zhReadingRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
        paddingVertical: 9,
    },
    zhReadingLead: {
        flexDirection: 'row',
        alignItems: 'baseline',
        gap: 6,
        minWidth: 78,
        flexShrink: 0,
    },
    zhReadingChar: {
        fontFamily: fontFamilies.krSerifSemiBold,
        fontSize: 20,
        lineHeight: 26,
    },
    zhReadingPinyin: {
        fontFamily: fontFamilies.sansBold,
        fontSize: 16,
        lineHeight: 24,
    },
    zhReadingSenses: {
        flex: 1,
    },
    // Per-character breakdown revealed on expand: a titled section with one row per
    // glyph (character + pinyin on the left, senses on the right).
    zhCharSection: {
        width: '100%',
        gap: 4,
        paddingTop: spacing.sm,
        marginTop: spacing.xs,
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    zhCharSectionTitle: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 17,
        letterSpacing: 0,
        color: colors.textTertiary,
        marginBottom: 2,
    },
    zhHeadwordChars: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
        gap: 3,
    },
    zhHeadwordChar: {
        alignItems: 'center',
    },
    zhHeadwordCharPressed: {
        opacity: 0.5,
    },
    zhHeadwordGap: {
        marginHorizontal: 2,
    },
    // A dotted underline under each tappable character (Android draws
    // textDecorationStyle 'dotted' solid, so the dots are views).
    headwordDots: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignSelf: 'stretch',
        marginHorizontal: 3,
        marginTop: -2,
    },
    headwordDot: {
        width: 2.5,
        height: 2.5,
        borderRadius: 1.25,
    },
    zhCharRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
        paddingVertical: 9,
    },
    zhCharLead: {
        flexDirection: 'row',
        alignItems: 'baseline',
        gap: 6,
        minWidth: 78,
        flexShrink: 0,
    },
    zhCharGlyph: {
        fontFamily: fontFamilies.krSerifSemiBold,
        fontSize: 22,
        lineHeight: 28,
    },
    zhCharPinyin: {
        fontFamily: fontFamilies.sansBold,
        fontSize: 16,
        lineHeight: 24,
    },
    zhCharSenses: {
        flex: 1,
    },
    drilldownBackRow: {
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        paddingHorizontal: 8,
        paddingVertical: 5,
        marginBottom: spacing.xs,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    phraseChipRow: {
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        flexWrap: 'wrap',
        gap: spacing.xs,
        marginBottom: spacing.xs,
    },
    // Guess first: covered parts and the time left to recall.
    guessTile: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 3,
        borderRadius: radii.pill,
        borderWidth: StyleSheet.hairlineWidth,
        borderStyle: 'dashed',
    },
    guessTileBlock: {
        alignSelf: 'stretch',
        justifyContent: 'center',
        paddingVertical: 10,
        borderRadius: 12,
    },
    guessTileText: {
        ...textStyles.caption,
        fontFamily: fontFamilies.sansBold,
        fontSize: 12,
        lineHeight: 16,
        letterSpacing: 0,
    },
    // Save nudge: a dark bubble under the bookmark (top right), its caret
    // pointing up at it; the card is a hairline box in the body's type.
    saveCoach: {
        alignSelf: 'flex-end',
        alignItems: 'flex-end',
        marginTop: -2,
        marginBottom: 10,
        maxWidth: 280,
    },
    saveCoachCaret: {
        width: 0,
        height: 0,
        marginRight: 14,
        borderLeftWidth: 6,
        borderRightWidth: 6,
        borderBottomWidth: 7,
        borderLeftColor: 'transparent',
        borderRightColor: 'transparent',
    },
    saveCoachBubble: {
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    saveCoachText: {
        fontFamily: fontFamilies.sans,
        fontSize: 14,
        lineHeight: 19,
    },
    saveCard: {
        borderWidth: StyleSheet.hairlineWidth,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        marginBottom: 12,
    },
    saveCardText: {
        fontFamily: fontFamilies.sans,
        fontSize: 15,
        lineHeight: 21,
    },
    saveCardActions: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        gap: 20,
        marginTop: 10,
    },
    saveCardAction: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
    },
    guessMeaningRow: {
        marginTop: 8,
    },
    guessBarRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginTop: 10,
    },
    guessTrack: {
        flex: 1,
        height: 3,
        borderRadius: 2,
        overflow: 'hidden',
    },
    guessFill: {
        height: 3,
        borderRadius: 2,
    },
    guessShowAllText: {
        ...textStyles.caption,
        fontFamily: fontFamilies.sansBold,
        fontSize: 12,
        lineHeight: 16,
        letterSpacing: 0,
    },
    phraseChip: {
        paddingHorizontal: 10,
        paddingVertical: 3,
        borderRadius: radii.pill,
        borderWidth: StyleSheet.hairlineWidth,
        maxWidth: 200,
    },
    phraseChipText: {
        ...textStyles.caption,
        fontFamily: fontFamilies.sansBold,
        fontSize: 12,
        lineHeight: 16,
        letterSpacing: 0,
    },
    drilldownBackText: {
        ...textStyles.caption,
        fontFamily: fontFamilies.sansBold,
        fontSize: 11,
        lineHeight: 14,
        letterSpacing: 0,
    },
    englishSenses: {
        alignSelf: 'stretch',
        gap: 4,
        marginTop: spacing.xs,
    },
    englishSenseText: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 21,
        letterSpacing: 0,
        textAlign: 'left',
    },
    emptyDefinition: {
        ...textStyles.body,
        fontStyle: 'italic',
    },
    extraList: {
        flexGrow: 0,
        maxHeight: 160,
        marginTop: 4,
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    extraListContent: {
        paddingTop: 2,
        paddingBottom: 0,
    },
    extraDefinitionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        paddingVertical: spacing.xs,
    },
    extraDefinitionBody: {
        flex: 1,
        minWidth: 0,
        gap: 2,
    },
    extraWordLine: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.xs,
        flexWrap: 'wrap',
    },
    extraWord: {
        ...textStyles.body,
        fontFamily: fontFamilies.sansBold,
        fontSize: 14,
        lineHeight: 19,
    },
    extraHanja: {
        fontFamily: fontFamilies.krSerifMedium,
        fontSize: 12,
        lineHeight: 18,
    },
    extraMeta: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 11,
        lineHeight: 15,
    },
    extraDefinition: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 11,
        lineHeight: 16,
    },
    extraSaveButton: {
        width: 32,
        height: 32,
        borderRadius: 16,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    hanjaGroup: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
    },
    entryHanjaGroup: {
        marginTop: 2,
    },
    extraHanjaGroup: {
        marginTop: 1,
    },
    hanjaToken: {
        alignItems: 'center',
        paddingHorizontal: 1,
        marginHorizontal: 1,
    },
    stateRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
    },
    stateText: {
        ...textStyles.body,
    },
    emptyState: {
        justifyContent: 'center',
        alignItems: 'center',
    },
    emptyStateText: {
        ...textStyles.body,
        fontStyle: 'italic',
        textAlign: 'center',
    },
    notFoundScrollContent: {
        paddingHorizontal: 22,
        paddingTop: 6,
        gap: 6,
    },
    notFoundScrollContentCentered: {
        justifyContent: 'center',
        alignItems: 'center',
    },
    notFoundWord: {
        textAlign: 'center',
        alignSelf: 'stretch',
    },
    notFoundSubtext: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        textAlign: 'center',
    },
    notFoundTranslation: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 17,
        lineHeight: 24,
        textAlign: 'center',
        marginBottom: 4,
    },
    fallbackNotice: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 12,
        lineHeight: 16,
        fontStyle: 'italic',
    },
});

export default React.memo(DictionaryContent);
