import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  BackHandler,
  Pressable,
  ScrollView,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather, MaterialIcons } from '@expo/vector-icons';

import SwipeWordRow from '../components/Learn/SwipeWordRow';
import WordStack, {
  BODY_HEIGHT as STACK_BODY_HEIGHT,
  TimelineScrubber,
  findStackIndexAt,
  getStackOffsets,
} from '../components/Learn/WordStack';
import GrammarSection from '../components/Learn/GrammarSection';
import WordCardPager from '../components/Learn/WordCardPager';
import LearnMenu from '../components/Learn/LearnMenu';
import WorksheetScreen from '../components/Learn/WorksheetScreen';
import { FirstMetSentence, WordHookTools } from '../components/Learn/WordHooks';
import { exampleWordKey, getExampleSentences } from '../services/exampleSentences';
import AppTopBar from '../components/shared/AppTopBar';
import { GlassTarget } from '../components/ui/Glass';
import { createTabBarBaseStyle, usePillTabBarClearance } from '../components/shared/TabBar';
import CandidateCard from '../components/vocab/CandidateCard';
import { Screen } from '../components/ui';
import Appear from '../components/ui/Appear';
import PageStack from '../components/ui/PageStack';
import Placeholder from '../components/ui/Placeholder';
import { MOTION } from '../components/ui/motion';
import { useAppContext } from '../contexts/AppContext';
import { useLocalOwner } from '../contexts/LocalOwnerContext';
import usePresence from '../hooks/usePresence';
import useReduceMotion from '../hooks/useReduceMotion';
import { useTranslation } from '../hooks/useTranslation';
import { useNavigationButtonsInset } from '../hooks/useNavigationButtonsInset';
import { stripStoredPlaceholder } from '../i18n/userFacing';
import { fetchHanjaRelated } from '../services/api/hanjaRelated';
import { backfillSavedWordEntries } from '../services/dictionaryLookup';
import { savedWordHanja, savedWordMeaning } from '../services/audioReview';
import { formatDate, formatNumber, getRuntimeChineseScript, tRuntime } from '../services/interfaceLanguage';
import { playWordPronunciation } from '../services/pronunciationAudio';
import {
  addRelatedKnownWord,
  getAllBooksWordCandidates,
  getCachedPKnown,
  getVocabContexts,
  getRelatedKnownWords,
  getWordDifficulties,
  insertData,
  logInteractionEvent,
  fsrsSchedule,
  recordReviewOutcome,
  removeData,
  removeRelatedKnownWord,
  updateFavorite,
  restoreLearnedWord,
  viewData,
  vocabEntryExists,
} from '../services/Database';
import { rankByUsage } from '../services/audioLessons';
import { deriveCandidateReason } from '../services/wordCandidates';
import { showDialog } from '../services/dialog';
import { getWordReading } from '../services/wordReading';
import { LEARNED_LEVEL } from '../services/savedWordFade';
import { subscribeNotificationAnswers } from '../services/savedWordsNotification';
import {
  supabase,
  toggleCloudRelatedKnownWord,
} from '../services/supabase';
import { isCurrentSyncGeneration } from '../services/localOwnerCoordinator';
import { requestUserDataSync } from '../services/userDataSyncQueue';
import { normalizeBookLanguage } from '../constants/languages';
import { colors, fontFamilies, radii, spacing, useTheme } from '../theme';

const FILTERS = [
  { key: 'starred', labelKey: 'learn.filters.starred', icon: 'star' },
  { key: 'recent', labelKey: 'learn.filters.recent' },
  { key: 'maturity', labelKey: 'learn.filters.maturity' },
  { key: 'not-seen', labelKey: 'learn.filters.notSeen' },
];

const createProficiencyLevels = (themeColors) => [
  {
    key: 'new',
    labelKey: 'learn.proficiency.new',
    rank: 1,
    color: themeColors.textSubtle,
    soft: themeColors.surfaceMuted,
    descriptionKey: 'learn.proficiency.newDescription',
  },
  {
    key: 'growing',
    labelKey: 'learn.proficiency.growing',
    rank: 2,
    color: themeColors.textTertiary,
    soft: themeColors.surfaceMuted,
    descriptionKey: 'learn.proficiency.growingDescription',
  },
  {
    key: 'familiar',
    labelKey: 'learn.proficiency.familiar',
    rank: 3,
    color: themeColors.textMuted,
    soft: themeColors.surfaceMuted,
    descriptionKey: 'learn.proficiency.familiarDescription',
  },
  {
    key: 'mature',
    labelKey: 'learn.proficiency.mature',
    rank: 4,
    color: themeColors.accent,
    soft: themeColors.surfaceMuted,
    descriptionKey: 'learn.proficiency.matureDescription',
  },
  {
    key: 'graduated',
    labelKey: 'learn.proficiency.graduated',
    rank: 5,
    color: themeColors.accent,
    soft: themeColors.surfaceMuted,
    descriptionKey: 'learn.proficiency.graduatedDescription',
  },
];

const PROFICIENCY_LEVELS = createProficiencyLevels(colors);
const createProficiencyByKey = (levels) => levels.reduce((acc, level) => {
  acc[level.key] = level;
  return acc;
}, {});
const proficiencyByKey = createProficiencyByKey(PROFICIENCY_LEVELS);

const LearnThemeContext = createContext(null);
const useLearnTheme = () => (
  useContext(LearnThemeContext) ?? { colors, styles: defaultLearnStyles, proficiencyByKey }
);

const HANJA_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const LEARN_SIDE_PADDING = 16;
const ENCOUNTER_DOT_COUNT = 4;
const DETAIL_CONTEXT_LIMIT = 2;
const DETAIL_HANJA_RELATED_PAGE_SIZE = 2;
// Enough to reach the first sentence it was met in (the list is newest first).
const DETAIL_CONTEXT_FETCH = 50;
// The longest a word's page waits for them before it opens.
const OPEN_WAIT_MS = 150;
const DETAIL_BOTTOM_PADDING = 32;
const SEGMENT_TRACK_PADDING = 3;
const MS_PER_DAY = 1000 * 60 * 60 * 24;
const EMPTY_HANJA_LOOKUP = {
  firstTableData: [],
  similarWordsTableData: [],
};
const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');
const getHanjaCharacters = (value) => cleanText(value).split('').filter((char) => HANJA_RE.test(char));
const relatedWordKey = (entry) => `${entry?.korean ?? ''}|${entry?.hanja ?? ''}`;

const uniqueValues = (values) => [...new Set(values.map(cleanText).filter(Boolean))];

const normalizeReadingEntries = (entries = []) => {
  const seen = new Set();
  const normalized = [];

  entries.forEach((entry) => {
    const reading = cleanText(entry?.reading);
    const koreanMeaning = cleanText(entry?.hun_korean);
    const englishMeaning = cleanText(entry?.hun_display) || cleanText(entry?.meaning);
    const fallbackMeaning = cleanText(entry?.meaning);
    const key = `${reading}|${koreanMeaning}|${englishMeaning || fallbackMeaning}`;

    if ((!reading && !koreanMeaning && !englishMeaning && !fallbackMeaning) || seen.has(key)) {
      return;
    }

    seen.add(key);
    normalized.push({
      hanja: cleanText(entry?.hanja),
      reading,
      koreanMeaning,
      englishMeaning,
      fallbackMeaning,
    });
  });

  return normalized;
};

const parseRelatedKnownWords = (value) => {
  if (Array.isArray(value)) {
    return value;
  }

  if (!value) {
    return [];
  }

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const numericValue = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const fsrsNumber = (value, fallback) => {
  if (value == null || value === '') {
    return fallback;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const sameWord = (a, b) => (
  !!a
  && !!b
  && a.word === b.word
  && (a.hanja ?? null) === (b.hanja ?? null)
  && (a.def ?? null) === (b.def ?? null)
  && (a.language ?? 'ko') === (b.language ?? 'ko')
);

const getWordKey = (word) => [
  word?.language ?? 'ko',
  word?.word ?? '',
  word?.hanja ?? '',
  word?.def ?? '',
].join('::');

const getSeenCount = (word) => {
  const directSeen = [
    word?.encounter_count,
    word?.seen_count,
    word?.exposure_count,
  ].find((value) => Number.isFinite(Number(value)) && Number(value) > 0);

  if (directSeen !== undefined) {
    return Math.max(1, Number(directSeen));
  }

  return Math.max(1, numericValue(word?.correct_count) + numericValue(word?.wrong_count) + 1);
};

const getSourceLabel = (word, t = tRuntime) => (
  stripStoredPlaceholder(word?.source_book_title)
  || cleanText(word?.source_book_uri)
  || t('learn.savedWord')
);

const getLastSawDate = (word) => (
  cleanText(word?.last_reviewed_at)
  || cleanText(word?.created_at)
  || null
);

// Month/day in the interface language (never the phone's locale).
const formatLocalizedDate = (date, language, month) => (
  formatDate(date, { month, day: 'numeric' }, language)
);

const formatLongDate = (value, fallback = '', language = undefined) => {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) {
    return fallback;
  }

  return formatLocalizedDate(new Date(timestamp), language, 'long') || fallback;
};

const capitalizeFirst = (value) => {
  const text = cleanText(value);
  return text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : '';
};

const startOfDay = (timestamp) => {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

// Whole calendar days from `now` until `timestamp` (0 = later today).
const calendarDaysUntil = (timestamp, now = Date.now()) => (
  Math.round((startOfDay(timestamp) - startOfDay(now)) / MS_PER_DAY)
);

const formatNextReview = (word, t, now = Date.now()) => {
  const nextReviewAt = getNextReviewTimestamp(word);
  if (nextReviewAt === null || nextReviewAt <= now) {
    return t('learn.when.today');
  }

  const days = calendarDaysUntil(nextReviewAt, now);
  if (days <= 0) {
    return t('learn.when.today');
  }
  if (days === 1) {
    return t('learn.when.tomorrow');
  }
  if (days < 45) {
    return t('learn.when.inDays', { count: days });
  }
  return t('learn.when.inMonths', { count: Math.round(days / 30) });
};

const WORD_BOUNDARY_RE = /[\s.,!?;:"'“”‘’()[\]{}…·「」『』<>~-]/;

// Finds the saved word inside a context sentence so it can be underlined. A
// Korean word usually appears inflected (정직 → 정직한, 아름답다 → 아름다운),
// so try shrinking prefixes of the stem and extend the match to the end of
// the written word.
const findWordInSentence = (sentence, word, isKorean) => {
  const text = cleanText(sentence);
  const target = cleanText(word);
  if (!text || !target) {
    return null;
  }

  const stem = isKorean && target.length > 1 && target.endsWith('다') ? target.slice(0, -1) : target;
  const minLength = isKorean && stem.length >= 3 ? Math.ceil(stem.length / 2) : stem.length;

  for (let length = stem.length; length >= minLength; length -= 1) {
    const index = text.indexOf(stem.slice(0, length));
    if (index === -1) {
      continue;
    }

    let end = index + length;
    if (isKorean) {
      while (end < text.length && !WORD_BOUNDARY_RE.test(text[end])) {
        end += 1;
      }
    }

    return {
      before: text.slice(0, index),
      match: text.slice(index, end),
      after: text.slice(end),
    };
  }

  return null;
};

const getExposureDotCount = (seenCount) => {
  const count = Number(seenCount) || 0;
  if (count >= 8) return 4;
  if (count >= 5) return 3;
  if (count >= 3) return 2;
  if (count >= 2) return 1;
  return 0;
};

const getPronunciation = getWordReading;

// The pinyin a Chinese word's row shows next to its meaning; none for the
// other languages (Korean and English are read as written).
export const getRowPinyin = (word) => (
  normalizeBookLanguage(word?.language ?? 'ko') === 'zh' ? getPronunciation(word) : ''
);

const cleanPartOfSpeech = (value) => {
  const text = cleanText(value);
  return text && !['n/a', 'unknown'].includes(text.toLowerCase()) ? text : '';
};

const getPartOfSpeech = (word) => (
  cleanPartOfSpeech(word?.part_of_speech)
  || cleanPartOfSpeech(word?.partOfSpeech)
  || cleanPartOfSpeech(word?.pos)
  || cleanPartOfSpeech(word?.dictionary_pos)
);

const POS_TRANSLATION_KEYS = {
  noun: 'pos.noun',
  n: 'pos.noun',
  'proper noun': 'pos.noun',
  명사: 'pos.noun',
  의존명사: 'pos.dependentNoun',
  '의존 명사': 'pos.dependentNoun',
  verb: 'pos.verb',
  v: 'pos.verb',
  동사: 'pos.verb',
  adverb: 'pos.adverb',
  d: 'pos.adverb',
  부사: 'pos.adverb',
  adjective: 'pos.adjective',
  a: 'pos.adjective',
  형용사: 'pos.adjective',
  modifier: 'pos.modifier',
  determiner: 'pos.determiner',
  관형사: 'pos.determiner',
  interjection: 'pos.interjection',
  감탄사: 'pos.interjection',
  pronoun: 'pos.pronoun',
  대명사: 'pos.pronoun',
  numeral: 'pos.numeral',
  수사: 'pos.numeral',
  particle: 'pos.particle',
  조사: 'pos.particle',
  affix: 'pos.affix',
  접사: 'pos.affix',
  ending: 'pos.ending',
  어미: 'pos.ending',
  'auxiliary verb': 'pos.auxiliaryVerb',
  'adverbial verb': 'pos.auxiliaryVerb',
  'verb noun': 'pos.auxiliaryVerb',
  보조동사: 'pos.auxiliaryVerb',
  '보조 동사': 'pos.auxiliaryVerb',
  'auxiliary adjective': 'pos.auxiliaryAdjective',
  'adverbial adjective': 'pos.auxiliaryAdjective',
  보조형용사: 'pos.auxiliaryAdjective',
  '보조 형용사': 'pos.auxiliaryAdjective',
};

const getPartOfSpeechLabel = (word, t) => {
  const rawPartOfSpeech = getPartOfSpeech(word);
  const normalized = rawPartOfSpeech.toLowerCase().replace(/\s+/g, ' ').trim();
  const translationKey = POS_TRANSLATION_KEYS[normalized] ?? POS_TRANSLATION_KEYS[rawPartOfSpeech];
  return translationKey ? t(translationKey) : rawPartOfSpeech;
};

const getContextTranslation = (context) => (
  cleanText(context?.translation)
  || cleanText(context?.translatedSentence)
  || cleanText(context?.translated_text)
  || cleanText(context?.translationText)
);

const getContextSource = (context, fallbackSource) => (
  stripStoredPlaceholder(context?.sourceBookTitle)
  || stripStoredPlaceholder(context?.source_book_title)
  || cleanText(context?.sourceTitle)
  || cleanText(context?.sourceBookUri)
  || cleanText(context?.source_book_uri)
  || fallbackSource
);

const getProficiency = (word, levelsByKey = proficiencyByKey) => {
  const seen = getSeenCount(word);
  let key = 'new';

  if (seen >= 22) {
    key = 'graduated';
  } else if (seen >= 13) {
    key = 'mature';
  } else if (seen >= 8) {
    key = 'familiar';
  } else if (seen >= 3) {
    key = 'growing';
  }

  if (word?.level === 'good' && key !== 'graduated') {
    key = seen >= 22 ? 'graduated' : 'mature';
  } else if ((word?.level === 'mid' || word?.level === 'bad') && key === 'new') {
    key = 'growing';
  }

  return levelsByKey[key] ?? levelsByKey.new;
};

const isNotSeenLately = (word) => {
  const date = getLastSawDate(word);
  if (!date) {
    return true;
  }

  const timestamp = new Date(date).getTime();
  if (!Number.isFinite(timestamp)) {
    return true;
  }

  return Date.now() - timestamp > 1000 * 60 * 60 * 24 * 7;
};

// Never graded in a review: a newly saved word. It counts as "not seen yet"
// and, since nothing schedules it for later, as due.
const isNeverReviewed = (word) => (
  !cleanText(word?.last_reviewed_at)
  && numericValue(word?.correct_count) + numericValue(word?.wrong_count) === 0
);

const isRecentlySaved = (word) => {
  const timestamp = new Date(word?.created_at).getTime();
  if (!Number.isFinite(timestamp)) {
    return false;
  }

  return Date.now() - timestamp < 1000 * 60 * 60 * 24 * 3;
};

const getNextReviewTimestamp = (word) => {
  if (!word?.next_review_at) {
    return null;
  }

  const timestamp = new Date(word?.next_review_at).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
};

const isReviewCoolingDown = (word, now = Date.now()) => {
  const nextReviewAt = getNextReviewTimestamp(word);
  return nextReviewAt !== null && nextReviewAt > now;
};

const isReviewAvailable = (word, now = Date.now()) => !isReviewCoolingDown(word, now);

const sortDueReviews = (rows) => [...rows].sort((a, b) => (
  (getNextReviewTimestamp(a) ?? Number.MAX_SAFE_INTEGER)
  - (getNextReviewTimestamp(b) ?? Number.MAX_SAFE_INTEGER)
));

// How many of the latest swipes can be taken back, and for how long. Those
// grades are held unsaved, so an undo never rewrites a stored review.
// Same green the swipe row turns for a known word.
const UNDO_DEPTH = 5;
const UNDO_WINDOW_MS = 6000;
// How long a word taken back by Undo counts as just returned.
const RETURNED_MS = 600;
// One side of the stack / cards toggle.
const VIEW_TOGGLE_WIDTH = 32;
// Rows drawn at first and added each time the list is scrolled near its end.
const LIST_PAGE_SIZE = 30;
// A word whose reviews are three weeks or more apart counts as long-term
// memory. Same line Anki draws between "young" and "mature" cards; with the
// scheduler it is reached after about three known reviews in a row.
const LONG_TERM_INTERVAL_DAYS = 21;

// Days between a word's last review and its next one.
const getScheduledIntervalDays = (word) => {
  const next = getNextReviewTimestamp(word);
  if (next === null) {
    return 0;
  }
  const last = new Date(word?.last_reviewed_at).getTime();
  return Math.round((next - (Number.isFinite(last) ? last : Date.now())) / MS_PER_DAY);
};
const isLongTerm = (word) => getScheduledIntervalDays(word) >= LONG_TERM_INTERVAL_DAYS;

// How firmly a word is held, as 0–4 filled dots: none until its first review,
// then one more as the gap between reviews passes a week, three weeks and
// two months.
const getStrengthDots = (word) => {
  if (isNeverReviewed(word)) {
    return 0;
  }
  const interval = getScheduledIntervalDays(word);
  if (interval >= 60) return 4;
  if (interval >= LONG_TERM_INTERVAL_DAYS) return 3;
  if (interval >= 7) return 2;
  return 1;
};

const SWIPE_NUDGE_SEEN_KEY = 'learn.swipeNudgeSeen';
// How far below the top of the scrolling area the scrubber's track starts:
// clear of the tabs, pinned or not.
const SCRUB_TRACK_OFFSET = 140;
// Per phone: the stage tabs as a stack or one card at a time.
const STAGE_VIEW_KEY = '@learn/stage-view';
// Per phone: the Today list newest first, or the most useful words first.
const TODAY_SORT_KEY = '@learn/today-sort';
const TODAY_SORTS = ['recent', 'useful'];
// How many cards ahead of the one in focus get their example sentence.
const EXAMPLE_LOOKAHEAD = 6;

// The word as it will read once a swipe grade is saved, so it can move to its
// queue at once. Mirrors recordReviewOutcome in services/Database.js.
const applyGradeLocally = (word, status) => {
  const now = Date.now();
  // No last review must stay "none": new Date(null) is 1970, which would read
  // as a word remembered across fifty years and schedule it a year out.
  const lastReviewed = word.last_reviewed_at ? new Date(word.last_reviewed_at).getTime() : NaN;
  const daysSince = Number.isFinite(lastReviewed) ? Math.max(0, (now - lastReviewed) / MS_PER_DAY) : null;
  const schedule = fsrsSchedule(word, status, daysSince);
  const nextReview = new Date(now);
  nextReview.setDate(nextReview.getDate() + Math.max(0, Number(schedule?.interval) || 1));
  const reviewedAt = new Date(now).toISOString();
  return {
    ...word,
    level: status,
    last_reviewed_at: reviewedAt,
    next_review_at: nextReview.toISOString(),
    stability: schedule?.stability ?? word.stability,
    difficulty: schedule?.difficulty ?? word.difficulty,
    correct_count: numericValue(word.correct_count) + (status === 'bad' ? 0 : 1),
    wrong_count: numericValue(word.wrong_count) + (status === 'bad' ? 1 : 0),
    updated_at: reviewedAt,
  };
};

// At most this many saved words get their entry fetched per Learn visit (see
// backfillMissingEntries).
const ENTRY_BACKFILL_MAX = 40;

const normalizeRows = (rows) =>
  rows.map((row) => ({
    ...row,
    is_favorite: Boolean(row.is_favorite),
    priority: row.priority ?? 'normal',
    created_at: row.created_at ?? null,
    next_review_at: row.next_review_at ?? null,
    last_reviewed_at: row.last_reviewed_at ?? null,
    correct_count: numericValue(row.correct_count),
    wrong_count: numericValue(row.wrong_count),
    stability: fsrsNumber(row.stability, 1.0),
    difficulty: fsrsNumber(row.difficulty, 5.0),
    related_known_words: parseRelatedKnownWords(row.related_known_words),
  }));

const sortRecent = (rows) =>
  [...rows].sort((a, b) => {
    const dateDiff = new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime();
    if (dateDiff !== 0) {
      return dateDiff;
    }

    return (a.word ?? '').localeCompare(b.word ?? '');
  });

const getFilteredWords = (rows, filter, levelsByKey = proficiencyByKey) => {
  if (filter === 'starred') {
    return sortRecent(rows.filter((word) => word.is_favorite));
  }

  if (filter === 'not-seen') {
    return sortRecent(rows.filter(isNotSeenLately));
  }

  if (filter === 'most-seen') {
    return [...rows].sort((a, b) => getSeenCount(b) - getSeenCount(a));
  }

  if (filter === 'maturity') {
    return [...rows].sort((a, b) => {
      const rankDiff = getProficiency(a, levelsByKey).rank - getProficiency(b, levelsByKey).rank;
      if (rankDiff !== 0) {
        return rankDiff;
      }

      return getSeenCount(b) - getSeenCount(a);
    });
  }

  return sortRecent(rows);
};

const EncounterDots = ({ seenCount, size = 6, filled = null }) => {
  const { t } = useTranslation();
  const { styles } = useLearnTheme();
  const filledCount = filled ?? getExposureDotCount(seenCount);

  return (
    <View
      accessible
      accessibilityLabel={t('learn.maturityA11y', { count: filledCount, total: ENCOUNTER_DOT_COUNT })}
      style={styles.dotRow}
    >
      {Array.from({ length: ENCOUNTER_DOT_COUNT }).map((_, index) => {
        const filled = index < filledCount;
        return (
          <View
            key={`encounter-dot-${index}`}
            style={[
              styles.encounterDot,
              filled ? styles.encounterDotFilled : styles.encounterDotEmpty,
              {
                width: size,
                height: size,
                borderRadius: size / 2,
              },
            ]}
          />
        );
      })}
    </View>
  );
};

// The bar shown while words are picked: it opens downward and fades in,
// pushing what is below it down smoothly, and closes the same way.
const RevealBar = ({ visible, children }) => {
  const progress = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const [mounted, setMounted] = useState(visible);
  const [height, setHeight] = useState(0);
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    if (visible) {
      setMounted(true);
    }
    Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: reduceMotion ? 0 : MOTION.standard,
      easing: MOTION.easing,
      // Height moves what is below it, which only layout can do.
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished && !visible) {
        setMounted(false);
      }
    });
  }, [progress, reduceMotion, visible]);

  if (!mounted) {
    return null;
  }
  return (
    <Animated.View
      style={{
        height: progress.interpolate({ inputRange: [0, 1], outputRange: [0, height] }),
        opacity: progress,
        overflow: 'hidden',
      }}
    >
      {/* Laid out at its own height so it can be measured as it opens. */}
      <Animated.View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }) }],
        }}
        onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
};

const StatusBadge = ({ label }) => {
  const { styles } = useLearnTheme();

  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText}>{label}</Text>
    </View>
  );
};

const VocabularyRow = ({
  word,
  onPress,
  onLongPress,
  selectionMode = false,
  selected = false,
  dueLabel = '',
  // The Learning and Long-term tabs: a smaller word, the meaning a shade
  // quieter, no source line.
  queue = false,
  // Swipe rows: the meaning stays hidden (this opacity) until the row is
  // touched, and the swipe row supplies the press handlers.
  definitionOpacity = null,
  pressableProps = null,
  // Sliding as a sheet of glass, which has an edge of its own.
  lifted = false,
}) => {
  const { t } = useTranslation();
  const { colors, styles } = useLearnTheme();
  const seenCount = getSeenCount(word);
  const source = getSourceLabel(word, t);
  const seenLabel = seenCount === 1
    ? t('learn.rowSeenOnce')
    : t('learn.rowSeenTimes', { count: seenCount });
  // A Chinese word's characters don't say how it sounds: its pinyin comes
  // with the meaning (and is revealed with it on a due row).
  const rowPinyin = getRowPinyin(word);
  const rowHanja = savedWordHanja(word);
  const meaning = (
    <>
      {rowPinyin ? <Text style={styles.wordPinyin}>{`${rowPinyin}  `}</Text> : null}
      {savedWordMeaning(word) || t('learn.noDefinition')}
    </>
  );

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={280}
      {...pressableProps}
      style={({ pressed }) => [
        styles.wordRow,
        queue && styles.wordRowQueue,
        pressableProps ? styles.wordRowSwipe : (pressed && styles.wordRowPressed),
        lifted && styles.wordRowLifted,
        selectionMode && styles.wordRowSelectable,
        selected && styles.wordRowSelected,
      ]}
    >
      {selectionMode ? (
        <View style={[styles.selectionCircle, selected && styles.selectionCircleSelected]}>
          {selected ? <Feather name="check" size={14} color={colors.white} /> : null}
        </View>
      ) : null}
      <View style={styles.wordCopy}>
        <View style={styles.wordTitleLine}>
          <Text numberOfLines={1} style={[styles.wordText, queue && styles.wordTextQueue]}>{word.word}</Text>
          {rowHanja ? (
            <Text numberOfLines={1} style={[styles.wordHanja, queue && styles.wordHanjaQueue]}>{rowHanja}</Text>
          ) : null}
          {word.is_favorite ? <MaterialIcons name="star" size={15} color={colors.inkSlate} /> : null}
        </View>
        {definitionOpacity ? (
          <View style={styles.wordDefinitionSlot}>
            {/* A blank bar holds the meaning's place until the row is touched. */}
            {/* The bar fades out in the first half; the meaning rises into
                its place over the whole reveal. */}
            <Animated.View
              style={[
                styles.wordDefinitionCover,
                { opacity: definitionOpacity.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0, 0] }) },
              ]}
            />
            {/* The fade is on a view around the text, so the pinyin span and
                the meaning always come and go together. */}
            <Animated.View
              style={{
                opacity: definitionOpacity.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0, 1] }),
                transform: [{
                  translateY: definitionOpacity.interpolate({ inputRange: [0, 1], outputRange: [7, 0] }),
                }],
              }}
            >
              <Text numberOfLines={1} style={styles.wordDefinition}>{meaning}</Text>
            </Animated.View>
          </View>
        ) : (
          <Text numberOfLines={1} style={[styles.wordDefinition, queue && styles.wordDefinitionQueue]}>
            {meaning}
          </Text>
        )}
        {queue ? null : (
          <Text numberOfLines={1} style={styles.wordMetaText}>
            {[source, seenLabel].filter(Boolean).join(' · ')}
          </Text>
        )}
      </View>

      <View style={styles.encounterSummary}>
        {dueLabel ? <Text numberOfLines={1} style={styles.wordDueText}>{dueLabel}</Text> : null}
        <EncounterDots seenCount={seenCount} filled={getStrengthDots(word)} />
      </View>
    </Pressable>
  );
};

// `tab.weight` sets a tab's share of the width (default 1). `pulse`
// ({ key, nonce }) makes that tab's label swell once: a swiped word landed there.
const SegmentedTabs = ({ tabs, value, onChange, pulse = null }) => {
  const { styles } = useLearnTheme();
  const [trackWidth, setTrackWidth] = useState(0);
  const reduceMotion = useReduceMotion();
  const activeIndex = Math.max(0, tabs.findIndex((tab) => tab.key === value));
  const position = useRef(new Animated.Value(activeIndex)).current;
  const pulseScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.timing(position, {
      toValue: activeIndex,
      duration: reduceMotion ? 0 : MOTION.standard,
      easing: MOTION.easing,
      // Width changes between tabs, which the native driver cannot animate.
      useNativeDriver: false,
    }).start();
  }, [activeIndex, position, reduceMotion]);

  useEffect(() => {
    if (!pulse?.nonce || reduceMotion) {
      return;
    }
    pulseScale.setValue(1.1);
    Animated.timing(pulseScale, {
      toValue: 1,
      duration: MOTION.slow,
      easing: MOTION.easing,
      useNativeDriver: true,
    }).start();
    // Only a new word landing sets it off.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulse?.nonce, pulseScale]);

  const totalWeight = tabs.reduce((sum, tab) => sum + (tab.weight ?? 1), 0);
  const innerWidth = Math.max(0, trackWidth - SEGMENT_TRACK_PADDING * 2);
  const widths = tabs.map((tab) => (innerWidth * (tab.weight ?? 1)) / totalWeight);
  const offsets = widths.map((_, index) => widths.slice(0, index).reduce((sum, width) => sum + width, 0));
  const indexes = tabs.map((_, index) => index);

  return (
    <View
      accessibilityRole="tablist"
      style={styles.mainTabs}
      onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
    >
      {innerWidth > 0 && tabs.length > 1 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.mainTabIndicator,
            {
              width: position.interpolate({ inputRange: indexes, outputRange: widths }),
              left: position.interpolate({
                inputRange: indexes,
                outputRange: offsets.map((offset) => offset + SEGMENT_TRACK_PADDING),
              }),
            },
          ]}
        />
      ) : null}
      {tabs.map((tab) => {
        const active = tab.key === value;
        return (
          <TouchableOpacity
            key={tab.key}
            onPress={() => onChange(tab.key)}
            activeOpacity={0.7}
            style={[styles.mainTab, { flex: tab.weight ?? 1 }]}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
          >
            <Animated.Text
              numberOfLines={1}
              style={[
                styles.mainTabText,
                active && styles.mainTabTextActive,
                pulse?.key === tab.key && { transform: [{ scale: pulseScale }] },
              ]}
            >
              {tab.label}
              {tab.count ? <Text style={styles.mainTabCount}>{` ${tab.count}`}</Text> : null}
            </Animated.Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

// The stack, or one card at a time: a raised chip slides to the one picked.
const StageToggle = ({ value, onChange, idle = false }) => {
  const { t } = useTranslation();
  const { colors, styles } = useLearnTheme();
  const reduceMotion = useReduceMotion();
  const index = value === 'cards' ? 1 : 0;
  const position = useRef(new Animated.Value(index)).current;

  useEffect(() => {
    Animated.timing(position, {
      toValue: index,
      duration: reduceMotion ? 0 : MOTION.standard,
      easing: MOTION.easing,
      useNativeDriver: true,
    }).start();
  }, [index, position, reduceMotion]);

  return (
    <View
      // Faded as one piece, or the chip's shadow shows through it.
      needsOffscreenAlphaCompositing
      style={[styles.viewToggle, idle && styles.viewToggleIdle]}
      pointerEvents={idle ? 'none' : 'auto'}
      accessibilityElementsHidden={idle}
      accessibilityRole="radiogroup"
    >
      {/* In a layer of its own, or its shadow lifts it over the icons on Android. */}
      <View pointerEvents="none" collapsable={false} style={StyleSheet.absoluteFill}>
        <Animated.View
          style={[
            styles.viewToggleChip,
            { transform: [{ translateX: Animated.multiply(position, VIEW_TOGGLE_WIDTH) }] },
          ]}
        />
      </View>
      {[
        ['stack', 'layers', t('learn.viewStack')],
        ['cards', 'square', t('learn.viewCards')],
      ].map(([key, icon, label]) => (
        <Pressable
          key={key}
          accessibilityRole="radio"
          accessibilityLabel={label}
          accessibilityState={{ selected: value === key }}
          onPress={() => onChange(key)}
          hitSlop={6}
          style={styles.viewToggleButton}
        >
          <Feather name={icon} size={15} color={value === key ? colors.text : colors.textTertiary} />
        </Pressable>
      ))}
    </View>
  );
};

// Where the last swiped word went, and Undo. It rises in and sinks away, and
// keeps its words while it goes.
const UndoBar = ({ visible, note, onUndo, style }) => {
  const { t } = useTranslation();
  const { colors, styles } = useLearnTheme();
  const reduceMotion = useReduceMotion();
  const { mounted, progress } = usePresence(visible, {
    duration: MOTION.standard,
    easing: MOTION.easing,
    reduceMotion,
  });
  const lastNoteRef = useRef(note);
  if (visible) lastNoteRef.current = note;
  if (!mounted) return null;

  return (
    <Animated.View
      pointerEvents={visible ? 'auto' : 'none'}
      style={[
        styles.undoBar,
        style,
        {
          opacity: progress,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
        },
      ]}
    >
      {lastNoteRef.current ? (
        <Text numberOfLines={1} style={styles.undoNote}>{lastNoteRef.current}</Text>
      ) : null}
      <TouchableOpacity
        onPress={onUndo}
        accessibilityRole="button"
        accessibilityLabel={t('common.undo')}
        activeOpacity={0.7}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        style={styles.undoButton}
      >
        <Feather name="rotate-ccw" size={15} color={colors.bgPage} />
        <Text style={styles.undoText}>{t('common.undo')}</Text>
      </TouchableOpacity>
    </Animated.View>
  );
};

// Quiet rows where the words will be, for a list slow to come.
const WordRowsPlaceholder = ({ rows = 5 }) => {
  const { t } = useTranslation();
  const { colors, styles } = useLearnTheme();
  return (
    <Appear
      delay={MOTION.quick}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('common.loading')}
      style={styles.list}
    >
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={[styles.wordRow, styles.wordRowPlaceholder]}>
          <Placeholder colors={colors} width={index % 2 ? 58 : 76} height={18} />
          <Placeholder colors={colors} width={index % 2 ? '52%' : '38%'} height={11} />
        </View>
      ))}
    </Appear>
  );
};

const DottedUnderline = ({ color }) => {
  const { styles } = useLearnTheme();

  return (
    <View style={styles.dottedUnderline}>
      {Array.from({ length: 5 }).map((_, index) => (
        <View key={`dot-${index}`} style={[styles.dottedUnderlineDot, { backgroundColor: color }]} />
      ))}
    </View>
  );
};

const DetailHanjaPanel = ({
  word,
  onKnownWordsChange,
  activeIndex: controlledIndex,
  onActiveIndexChange,
}) => {
  const { interfaceLanguage } = useAppContext();
  const { activeOwnerId, syncGeneration, syncPaused } = useLocalOwner();
  const { t } = useTranslation();
  const { colors, styles } = useLearnTheme();
  const characters = useMemo(() => getHanjaCharacters(word?.hanja), [word?.hanja]);
  const charactersKey = characters.join('|');
  const [localIndex, setLocalIndex] = useState(0);
  const activeIndex = controlledIndex ?? localIndex;
  const setActiveIndex = onActiveIndexChange ?? setLocalIndex;
  const [lookupByCharacter, setLookupByCharacter] = useState({});
  const [isLoadingLookup, setIsLoadingLookup] = useState(false);
  const [knownKeys, setKnownKeys] = useState(new Set());
  const [visibleRelatedCount, setVisibleRelatedCount] = useState(DETAIL_HANJA_RELATED_PAGE_SIZE);
  const sourceWord = cleanText(word?.word);
  const language = word?.language ?? 'ko';

  useEffect(() => {
    setLocalIndex(0);
  }, [charactersKey]);

  useEffect(() => {
    setVisibleRelatedCount(DETAIL_HANJA_RELATED_PAGE_SIZE);
  }, [activeIndex, charactersKey]);

  useEffect(() => {
    let isCancelled = false;
    const uniqueCharacters = [...new Set(characters)];

    setLookupByCharacter({});

    if (uniqueCharacters.length === 0) {
      setIsLoadingLookup(false);
      return () => {
        isCancelled = true;
      };
    }

    setIsLoadingLookup(true);
    Promise.all(
      uniqueCharacters.map(async (character) => {
        try {
          const lookup = await fetchHanjaRelated(character, { interfaceLanguage });
          return [character, lookup ?? EMPTY_HANJA_LOOKUP];
        } catch (error) {
          console.warn(`[Learn] Hanja lookup failed for "${character}":`, error?.message ?? error);
          return [character, EMPTY_HANJA_LOOKUP];
        }
      })
    ).then((pairs) => {
      if (isCancelled) {
        return;
      }

      setLookupByCharacter(Object.fromEntries(pairs));
      setIsLoadingLookup(false);
    });

    return () => {
      isCancelled = true;
    };
  }, [characters, charactersKey, interfaceLanguage]);

  useEffect(() => {
    let isCancelled = false;
    setKnownKeys(new Set());

    if (!sourceWord) {
      return () => {
        isCancelled = true;
      };
    }

    getRelatedKnownWords(sourceWord, language, { ownerId: activeOwnerId })
      .then((knownWords) => {
        if (!isCancelled) {
          setKnownKeys(new Set(knownWords.map(relatedWordKey)));
        }
      })
      .catch((error) => {
        console.warn(`[Learn] related known words load failed for "${sourceWord}":`, error?.message ?? error);
      });

    return () => {
      isCancelled = true;
    };
  }, [activeOwnerId, language, sourceWord]);

  if (!word || characters.length === 0) {
    return null;
  }

  const safeActiveIndex = Math.max(0, Math.min(activeIndex, characters.length - 1));
  const activeHanja = characters[safeActiveIndex] ?? characters[0];
  const activeLookup = lookupByCharacter[activeHanja] ?? null;
  const isLoading = isLoadingLookup && !activeLookup;
  const titleRows = isLoading ? [] : activeLookup?.firstTableData ?? [];
  const relatedWords = isLoading ? [] : activeLookup?.similarWordsTableData ?? [];
  const visibleRelatedWords = relatedWords.slice(0, visibleRelatedCount);
  const canShowMoreRelatedWords = visibleRelatedWords.length < relatedWords.length;
  const readingEntries = normalizeReadingEntries(titleRows);
  const readingLabel = readingEntries
    .map((entry) => [entry.koreanMeaning, entry.reading].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(' / ');
  const meaningLabel = uniqueValues(readingEntries.map((entry) => (
    entry.englishMeaning || entry.fallbackMeaning
  ))).join(', ');
  const canGoPrevious = safeActiveIndex > 0;
  const canGoNext = safeActiveIndex < characters.length - 1;
  const hasSeveralCharacters = characters.length > 1;

  const sourceWordDetails = {
    hanja: word.hanja ?? null,
    definition: word.def ?? null,
    level: word.level ?? 'unorganized',
    sourceBookUri: word.source_book_uri ?? null,
    sourceBookTitle: word.source_book_title ?? null,
    contextSentence: word.context_sentence ?? null,
    isFavorite: word.is_favorite,
    priority: word.priority ?? 'normal',
    createdAt: word.created_at ?? new Date().toISOString(),
    updatedAt: word.updated_at ?? new Date().toISOString(),
    lastReviewedAt: word.last_reviewed_at ?? null,
    nextReviewAt: word.next_review_at ?? null,
    correctCount: word.correct_count ?? 0,
    wrongCount: word.wrong_count ?? 0,
    stability: word.stability ?? 1,
    difficulty: word.difficulty ?? 5,
    language,
  };

  const goToPrevious = () => {
    if (canGoPrevious) {
      setActiveIndex(safeActiveIndex - 1);
    }
  };

  const goToNext = () => {
    if (canGoNext) {
      setActiveIndex(safeActiveIndex + 1);
    }
  };

  const handleKnownPress = async (entry) => {
    const key = relatedWordKey(entry);
    const known = knownKeys.has(key);
    const markedAt = new Date().toISOString();
    const knownEntry = {
      korean: entry.korean,
      hanja: entry.hanja,
      meaning: entry.meaning,
      sourceHanja: activeHanja,
      markedAt,
      updatedAt: markedAt,
    };
    const relation = {
      language,
      mainWord: sourceWord,
      mainHanja: sourceWordDetails.hanja,
      mainDefinition: sourceWordDetails.definition,
      relatedWord: knownEntry.korean,
      relatedHanja: knownEntry.hanja,
      relatedDefinition: knownEntry.meaning,
      sourceHanja: knownEntry.sourceHanja,
      markedAt,
      updatedAt: markedAt,
    };

    setKnownKeys((previous) => {
      const next = new Set(previous);
      if (known) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });

    try {
      const nextKnownWords = known
        ? await removeRelatedKnownWord(sourceWord, knownEntry, language, {
          ownerId: activeOwnerId,
          mainHanja: sourceWordDetails.hanja,
          mainDefinition: sourceWordDetails.definition,
        })
        : await addRelatedKnownWord(sourceWord, knownEntry, {
          ownerId: activeOwnerId,
          createIfMissing: true,
          mainWord: sourceWordDetails,
          language,
        });

      setKnownKeys(new Set(nextKnownWords.map(relatedWordKey)));
      onKnownWordsChange?.();

      const ownerId = activeOwnerId;
      const generation = syncGeneration;
      supabase.auth.getUser()
        .then(({ data: { user } }) => {
          if (!user || syncPaused || ownerId !== user.id || !isCurrentSyncGeneration(generation)) {
            return null;
          }

          return toggleCloudRelatedKnownWord({
            user,
            ownerId,
            generation,
            known,
            relation,
            entry: {
              word: sourceWord,
              hanja: sourceWordDetails.hanja,
              definition: sourceWordDetails.definition,
              level: sourceWordDetails.level,
              status: sourceWordDetails.level,
              sourceBookUri: sourceWordDetails.sourceBookUri,
              sourceBookTitle: sourceWordDetails.sourceBookTitle,
              contextSentence: sourceWordDetails.contextSentence,
              isFavorite: sourceWordDetails.isFavorite,
              priority: sourceWordDetails.priority,
              createdAt: sourceWordDetails.createdAt,
              updatedAt: markedAt,
              lastReviewedAt: sourceWordDetails.lastReviewedAt,
              nextReviewAt: sourceWordDetails.nextReviewAt,
              correctCount: sourceWordDetails.correctCount,
              wrongCount: sourceWordDetails.wrongCount,
              stability: sourceWordDetails.stability,
              difficulty: sourceWordDetails.difficulty,
              language,
            },
          });
        })
        .catch((syncError) => {
          console.warn(`[Learn] related known word cloud sync failed for "${sourceWord}":`, syncError?.message ?? syncError);
        });
    } catch (error) {
      console.warn(`[Learn] related known word toggle failed for "${sourceWord}":`, error?.message ?? error);
    }
  };

  return (
    <View style={styles.detailHanjaPanel}>
      <View style={styles.detailHanjaPanelHeader}>
        <View style={styles.detailHanjaCharBox}>
          <Text selectable style={styles.detailHanjaPanelCharacter}>{activeHanja}</Text>
        </View>
        <View style={styles.detailHanjaPanelCopy}>
          {isLoading && !readingLabel ? (
            <Placeholder colors={colors} width={92} height={13} />
          ) : (
            <Text selectable numberOfLines={1} style={styles.detailHanjaReading}>
              {readingLabel || t('hanja.meaningUnavailable')}
            </Text>
          )}
          {meaningLabel ? (
            <Text selectable numberOfLines={2} style={styles.detailHanjaMeaning}>{meaningLabel}</Text>
          ) : null}
        </View>
        <View style={styles.detailHanjaPanelNav}>
          {hasSeveralCharacters ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('hanja.previous')}
              disabled={!canGoPrevious}
              onPress={goToPrevious}
              hitSlop={{ top: 10, bottom: 10, left: 8, right: 4 }}
              style={[styles.hanjaPanelArrow, !canGoPrevious && styles.hanjaPanelArrowDisabled]}
            >
              <Feather name="chevron-left" size={16} color={colors.textTertiary} />
            </TouchableOpacity>
          ) : null}
          <Text style={styles.detailHanjaPanelCount}>
            {t('learn.hanjaCount', { current: safeActiveIndex + 1, total: characters.length })}
          </Text>
          {hasSeveralCharacters ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('hanja.next')}
              disabled={!canGoNext}
              onPress={goToNext}
              hitSlop={{ top: 10, bottom: 10, left: 4, right: 8 }}
              style={[styles.hanjaPanelArrow, !canGoNext && styles.hanjaPanelArrowDisabled]}
            >
              <Feather name="chevron-right" size={16} color={colors.textTertiary} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <View style={styles.detailHanjaDivider} />

      {isLoading ? (
        // As many rows as will come, so the page keeps its height.
        <View accessible accessibilityRole="progressbar" accessibilityLabel={t('hanja.loading')}>
          {Array.from({ length: DETAIL_HANJA_RELATED_PAGE_SIZE }, (_, index) => (
            <View key={index} style={[styles.detailHanjaRelatedRow, styles.detailHanjaRelatedPlaceholder]}>
              <Placeholder colors={colors} width={index % 2 ? 64 : 82} height={13} />
              <Placeholder colors={colors} width={index % 2 ? '58%' : '44%'} height={10} />
            </View>
          ))}
        </View>
      ) : visibleRelatedWords.length > 0 ? (
        <Appear key={activeHanja}>
          {visibleRelatedWords.map((relatedWord, index) => {
            const known = knownKeys.has(relatedWordKey(relatedWord));
            return (
              <View
                key={`${relatedWord.korean}-${relatedWord.hanja}-${index}`}
                style={styles.detailHanjaRelatedRow}
              >
                <View style={styles.detailHanjaRelatedCopy}>
                  <Text selectable numberOfLines={1} style={styles.detailHanjaRelatedWord}>
                    {relatedWord.korean}
                    {relatedWord.hanja ? (
                      <Text style={styles.detailHanjaRelatedHanja}>{`  ${relatedWord.hanja}`}</Text>
                    ) : null}
                  </Text>
                  <Text selectable style={styles.detailHanjaRelatedMeaning}>
                    {relatedWord.meaning || t('hanja.meaningUnavailable')}
                  </Text>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={known
                    ? t('hanja.markedKnown', { word: relatedWord.korean })
                    : t('hanja.markKnown', { word: relatedWord.korean })}
                  accessibilityState={{ selected: known }}
                  onPress={() => handleKnownPress(relatedWord)}
                  hitSlop={{ top: 7, bottom: 7, left: 6, right: 6 }}
                  style={[styles.knownPill, known && styles.knownPillActive]}
                >
                  {known ? <Feather name="check" size={13} color={colors.textSecondary} /> : null}
                  <Text style={styles.knownPillText}>
                    {known ? t('learn.known') : t('learn.iKnowIt')}
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })}
          {canShowMoreRelatedWords ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('common.seeMore')}
              onPress={() => setVisibleRelatedCount((count) => count + DETAIL_HANJA_RELATED_PAGE_SIZE)}
              style={styles.detailHanjaSeeMoreButton}
            >
              <Text style={styles.detailHanjaSeeMoreText}>{t('common.seeMore')}</Text>
              <Feather name="chevron-down" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </Appear>
      ) : (
        <View style={styles.hanjaPanelEmpty}>
          <Text style={styles.hanjaPanelEmptyText}>{t('hanja.none')}</Text>
        </View>
      )}
    </View>
  );
};

const WordDetailModal = ({
  word,
  contexts = [],
  onClose,
  onToggleFavorite,
  onDelete,
  onKnownWordsChange,
}) => {
  const { t, language } = useTranslation();
  const { colors, styles } = useLearnTheme();
  const navigationButtonsInset = useNavigationButtonsInset();
  const [hanjaIndex, setHanjaIndex] = useState(0);
  const hanjaKey = word?.hanja ?? '';

  useEffect(() => {
    setHanjaIndex(0);
  }, [hanjaKey]);

  // The phone's own voice reads the word (no network); a phone with no voice
  // for the language says so under the button.
  const [speechUnavailable, setSpeechUnavailable] = useState(false);
  useEffect(() => {
    setSpeechUnavailable(false);
  }, [word?.word]);
  const handleSpeak = useCallback(async () => {
    if (!word?.word) return;
    try {
      const result = await playWordPronunciation({
        word: word.word,
        language: normalizeBookLanguage(word.language ?? 'ko'),
        script: getRuntimeChineseScript(),
      });
      setSpeechUnavailable(result === 'unavailable');
    } catch (error) {
      console.warn('[Learn] word speech failed:', error?.message ?? error);
    }
  }, [word?.word, word?.language]);

  if (!word) {
    return null;
  }

  const seenCount = getSeenCount(word);
  const source = getSourceLabel(word, t);
  const isKoreanWord = normalizeBookLanguage(word.language ?? 'ko') === 'ko';
  const hanjaCharacters = getHanjaCharacters(word.hanja);
  const pronunciation = getPronunciation(word);
  const contextRows = contexts.length > 0
    ? contexts
    : (cleanText(word.context_sentence)
      ? [{
        sentence: word.context_sentence,
        sourceBookTitle: word.source_book_title,
        sourceBookUri: word.source_book_uri,
        seenAt: getLastSawDate(word),
      }]
      : []);
  // Newest first: the last one is where the word was first met, shown under
  // its meaning with a translation; the list further down is the others.
  const firstContext = contextRows.length > 0 ? contextRows[contextRows.length - 1] : null;
  const firstSentence = cleanText(firstContext?.sentence);
  const firstMatch = firstSentence ? findWordInSentence(firstSentence, word.word, isKoreanWord)?.match ?? '' : '';
  const firstAttribution = firstContext
    ? [
      getContextSource(firstContext, source),
      formatLongDate(firstContext.seenAt ?? firstContext.seen_at ?? getLastSawDate(word), '', language),
    ].filter(Boolean).join(' · ')
    : '';
  const visibleContexts = contextRows.slice(0, -1).slice(0, DETAIL_CONTEXT_LIMIT);
  const partOfSpeech = capitalizeFirst(getPartOfSpeechLabel(word, t));
  // The short meaning first ("희망"); the full saved sense under it in small
  // type, unless it says no more than the short one.
  const detailMeaning = savedWordMeaning(word);
  const fullDefinition = cleanText(word.def);
  const bareText = (value) => String(value ?? '').replace(/[\s.,;:!?…()'"“”‘’·-]+/g, '').toLowerCase();
  const detailFullDefinition = fullDefinition && bareText(fullDefinition) !== bareText(detailMeaning)
    ? fullDefinition
    : '';
  const seenValue = seenCount === 1
    ? t('learn.seenTimesOnce')
    : t('learn.seenTimesOther', { count: seenCount });
  const nextReviewValue = formatNextReview(word, t);

  return (
    <SafeAreaView edges={['top']} style={styles.detailScreen}>
      <View style={styles.detailHeader}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t('learn.backToLearn')}
          onPress={onClose}
          style={styles.headerIconButton}
        >
          <Feather name="chevron-left" size={22} color={colors.inkSlate} />
        </TouchableOpacity>
        <View style={styles.detailHeaderActions}>
          {onDelete ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('common.delete')}
              onPress={onDelete}
              style={styles.headerIconButton}
            >
              <Feather name="trash-2" size={22} color={colors.inkSlate} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={word.is_favorite ? t('learn.removeFavorite') : t('learn.addFavorite')}
            accessibilityState={{ selected: Boolean(word.is_favorite) }}
            onPress={onToggleFavorite}
            style={styles.headerIconButton}
          >
            <MaterialIcons
              name={word.is_favorite ? 'star' : 'star-outline'}
              size={22}
              color={colors.inkSlate}
            />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        // The page runs under the navigation bar; with buttons there, the
        // end of the page scrolls up above them.
        contentContainerStyle={[styles.detailContent, { paddingBottom: DETAIL_BOTTOM_PADDING + navigationButtonsInset }]}
      >
        <View style={styles.detailHero}>
          <View style={styles.detailWordLine}>
            <Text selectable style={styles.detailWord}>{word.word}</Text>
            {isKoreanWord && hanjaCharacters.length > 0 ? (
              <View style={styles.detailHanjaChars}>
                {hanjaCharacters.map((character, index) => {
                  const active = index === hanjaIndex;
                  return (
                    <Pressable
                      key={`${character}-${index}`}
                      accessibilityRole="button"
                      accessibilityLabel={t('learn.hanjaA11y', { char: character })}
                      accessibilityState={{ selected: active }}
                      onPress={() => setHanjaIndex(index)}
                      hitSlop={{ top: 12, bottom: 12, left: 4, right: 4 }}
                      style={styles.detailHanjaCharButton}
                    >
                      <Text style={[styles.detailHanja, active && styles.detailHanjaActive]}>{character}</Text>
                      <DottedUnderline color={active ? colors.textMuted : colors.textSubtle} />
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>
          <View style={styles.detailPronunciationRow}>
            {pronunciation ? (
              <Text
                // Android lays a selectable text out narrower than it measures
                // it: beside the button, "xué xí" wrapped to a hidden line.
                selectable={Platform.OS !== 'android'}
                textBreakStrategy="simple"
                style={styles.detailPronunciation}
              >
                {pronunciation}
              </Text>
            ) : null}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('lookup.playPronunciation', { word: word.word })}
              onPress={handleSpeak}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={styles.detailSpeakButton}
              testID="learn-detail-speak"
            >
              <MaterialIcons name="volume-up" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          {speechUnavailable ? (
            <Appear><Text style={styles.detailSpeechUnavailable}>{t('read.listenUnavailable')}</Text></Appear>
          ) : null}
          <View style={styles.definitionBlock}>
            {partOfSpeech ? (
              <View style={styles.posBadge}>
                <Text style={styles.posBadgeText}>{partOfSpeech}</Text>
              </View>
            ) : null}
            <View style={styles.detailDefinitionText}>
              <Text selectable style={styles.detailDefinition}>{detailMeaning || t('learn.noDefinition')}</Text>
              {/* The full saved sense, when the short meaning above doesn't
                  already say it. */}
              {detailFullDefinition ? (
                <Text selectable style={styles.detailDefinitionFull}>{detailFullDefinition}</Text>
              ) : null}
            </View>
          </View>
        </View>

        <FirstMetSentence
          word={word}
          sentence={firstSentence}
          fallbackMark={firstMatch}
          attribution={firstAttribution}
        />

        <WordHookTools word={word} sentence={firstSentence} />

        <View style={styles.detailStatsCard}>
          <View style={styles.detailStat}>
            <Text style={styles.detailStatLabel}>{t('learn.seenLabel')}</Text>
            <Text numberOfLines={1} style={styles.detailStatValue}>{seenValue}</Text>
          </View>
          <View style={styles.detailStatDivider} />
          <View style={styles.detailStat}>
            <Text style={styles.detailStatLabel}>{t('learn.nextReview')}</Text>
            <Text numberOfLines={1} style={styles.detailStatValue}>{nextReviewValue}</Text>
          </View>
        </View>

        {contextRows.length === 1 ? null : (
        <View style={styles.contextSection}>
          <Text style={styles.detailSectionTitle}>{t('learn.whereYouSawIt')}</Text>
          {visibleContexts.length > 0 ? (
            visibleContexts.map((context, index) => {
              const sentence = cleanText(context.sentence);
              const parts = findWordInSentence(sentence, word.word, isKoreanWord);
              const sourceLabel = getContextSource(context, source);
              const dateLabel = formatLongDate(context.seenAt ?? context.seen_at ?? getLastSawDate(word), '', language);
              const translation = getContextTranslation(context);
              return (
                <View
                  key={`${context.sentence}-${context.seenAt ?? context.seen_at ?? ''}-${index}`}
                  style={styles.contextItem}
                >
                  <Text selectable style={styles.contextSentence}>
                    {parts ? (
                      <>
                        {parts.before}
                        <Text style={styles.contextSentenceMatch}>{parts.match}</Text>
                        {parts.after}
                      </>
                    ) : sentence}
                  </Text>
                  {translation ? (
                    <Text selectable style={styles.contextTranslation}>{translation}</Text>
                  ) : null}
                  <Text style={styles.contextAttribution}>
                    {sourceLabel}{dateLabel ? ` · ${dateLabel}` : ''}
                  </Text>
                </View>
              );
            })
          ) : (
            <Text style={styles.emptyContext}>{t('learn.noContext')}</Text>
          )}
        </View>
        )}

        {isKoreanWord ? (
          <DetailHanjaPanel
            word={word}
            activeIndex={hanjaIndex}
            onActiveIndexChange={setHanjaIndex}
            onKnownWordsChange={onKnownWordsChange}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
};

const Learn = ({ navigation, user, hasCurrentBook = true }) => {
  const { t } = useTranslation();
  const { targetLanguage, interfaceLanguage } = useAppContext();
  const { activeOwnerId, syncGeneration, syncPaused } = useLocalOwner();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const pillTabBarClearance = usePillTabBarClearance();
  const safeAreaInsets = useSafeAreaInsets();
  const proficiencyLevels = useMemo(() => createProficiencyLevels(colors), [colors]);
  const proficiencyByKey = useMemo(() => createProficiencyByKey(proficiencyLevels), [proficiencyLevels]);
  const learnThemeValue = useMemo(() => ({
    colors,
    styles,
    proficiencyByKey,
  }), [colors, proficiencyByKey, styles]);
  const [words, setWords] = useState([]);
  // Until the first read of them, the list isn't called empty.
  const [wordsLoaded, setWordsLoaded] = useState(false);
  const [mainTab, setMainTab] = useState('saved');
  const [learnedWords, setLearnedWords] = useState([]);
  const [candidateGroups, setCandidateGroups] = useState([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidatesLoaded, setCandidatesLoaded] = useState(false);
  const [savedCandidateStems, setSavedCandidateStems] = useState(() => new Set());
  const { width: screenWidth } = useWindowDimensions();
  const [listScrollEnabled, setListScrollEnabled] = useState(true);
  const [visibleCount, setVisibleCount] = useState(LIST_PAGE_SIZE);
  // How many swipes Undo can still take back (drives the Undo button).
  const [undoCount, setUndoCount] = useState(0);
  // Where the last swiped word went: { key, nonce }. The tab jumps and the
  // Undo button names it.
  const [lastMove, setLastMove] = useState(null);
  // The word Undo just took back, which slides back into the list:
  // { key, status, height }. Only for as long as that takes, so the row does
  // not do it again when the list is next drawn.
  const [returned, setReturned] = useState(null);
  useEffect(() => {
    if (!returned) return undefined;
    const timer = setTimeout(() => setReturned(null), RETURNED_MS);
    return () => clearTimeout(timer);
  }, [returned]);
  // First visit: the top row rocks once to show it can be swiped.
  const [showNudge, setShowNudge] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(SWIPE_NUDGE_SEEN_KEY)
      .then((seen) => {
        if (!seen) {
          setShowNudge(true);
        }
      })
      .catch(() => {});
  }, []);
  const undoTimerRef = useRef(null);
  // Every swipe grade not yet stored: { original, optimistic, status }. A
  // reload of the list re-applies them so a graded word never jumps back.
  const gradeOverlayRef = useRef([]);
  // Swipe grades are written one after another; closing the review waits for
  // the last one before it reloads the list.
  const practiceWritesRef = useRef(Promise.resolve());
  const pendingPracticeGradesRef = useRef([]);
  const [selectedWord, setSelectedWord] = useState(null);
  const [selectedWordContexts, setSelectedWordContexts] = useState([]);
  const [selectedWordKeys, setSelectedWordKeys] = useState(() => new Set());
  const isSelectionMode = selectedWordKeys.size > 0;
  // The count the bar shows: as the bar closes it keeps the last one rather
  // than dropping to 0.
  const lastSelectionCountRef = useRef(0);
  if (selectedWordKeys.size > 0) {
    lastSelectionCountRef.current = selectedWordKeys.size;
  }
  const selectionCountShown = selectedWordKeys.size || lastSelectionCountRef.current;
  // The worksheet screen and the words on it ({ words, source } or null).
  const [worksheet, setWorksheet] = useState(null);
  // The ⋮ menu beside the tabs.
  const [menuOpen, setMenuOpen] = useState(false);
  // The Learning and Long-term tabs as a stack, or one card at a time; and
  // whether the cards hide their word (dictation). Kept on this phone.
  const [stageView, setStageView] = useState('stack');

  // Request ids: a fetch started for the previous language/owner can resolve
  // after the switch; only the latest request may write state.
  const wordsRequestIdRef = useRef(0);
  const candidatesRequestIdRef = useRef(0);

  // Short meanings (and Chinese pinyin) fetched for saved words that had no
  // cached entry on this device (see backfillSavedWordEntries), and the words
  // already tried. Each fetch is a dictionary request counted against the
  // daily quota, so one pass fills at most ENTRY_BACKFILL_MAX words, newest
  // first; the cache keeps them, and the next visit fills more.
  const entryByWordRef = useRef(new Map());
  const entryTriedRef = useRef(new Set());

  const withBackfilledEntry = useCallback((row) => {
    if (!row) {
      return row;
    }
    const entry = entryByWordRef.current.get(`${row.language ?? 'ko'}|${row.word}`);
    if (!entry) {
      return row;
    }
    const isChinese = normalizeBookLanguage(row.language ?? 'ko') === 'zh';
    const next = { ...row };
    if (!cleanText(row.gloss) && entry.gloss) next.gloss = entry.gloss;
    if (isChinese && !getPronunciation(row) && entry.pronunciation) next.ipa = entry.pronunciation;
    return next;
  }, []);

  const backfillMissingEntries = useCallback((rows) => {
    const missingByLanguage = new Map();
    sortRecent(rows).forEach((row) => {
      const language = normalizeBookLanguage(row.language ?? 'ko');
      if (language !== 'zh' && language !== 'en') return;
      if (!cleanText(row.word)) return;
      const needsGloss = !cleanText(row.gloss);
      const needsPinyin = language === 'zh' && !getPronunciation(row);
      if (!needsGloss && !needsPinyin) return;
      const key = `${row.language ?? 'ko'}|${row.word}`;
      if (entryTriedRef.current.has(key)) return;
      const list = missingByLanguage.get(row.language ?? 'ko') ?? [];
      if (!list.includes(row.word)) list.push(row.word);
      missingByLanguage.set(row.language ?? 'ko', list);
    });
    let budget = ENTRY_BACKFILL_MAX;
    missingByLanguage.forEach((words, language) => {
      const batch = words.slice(0, Math.max(0, budget));
      budget -= batch.length;
      if (batch.length === 0) return;
      batch.forEach((word) => entryTriedRef.current.add(`${language}|${word}`));
      backfillSavedWordEntries(batch, { language, interfaceLanguage })
        .then((found) => {
          if (found.size === 0) {
            return;
          }
          found.forEach((entry, word) => entryByWordRef.current.set(`${language}|${word}`, entry));
          const patch = (list) => (list.some((row) => (row.language ?? 'ko') === language && found.has(row.word))
            ? list.map(withBackfilledEntry)
            : list);
          setWords(patch);
          setLearnedWords(patch);
          setSelectedWord((current) => withBackfilledEntry(current));
        })
        .catch((error) => {
          console.warn('[Learn] Saved-word entry backfill failed:', error?.message ?? error);
        });
    });
  }, [interfaceLanguage, withBackfilledEntry]);

  const fetchWords = useCallback(async () => {
    const requestId = ++wordsRequestIdRef.current;
    try {
      const data = await viewData({ ownerId: activeOwnerId, language: targetLanguage });
      // Learned words (saved words whose highlight faded out while reading)
      // have their own tab and leave the saved list and the reviews.
      const overlay = gradeOverlayRef.current;
      const all = normalizeRows(data).map((row) => withBackfilledEntry(
        overlay.find((entry) => sameWord(entry.original, row))?.optimistic ?? row
      ));
      const normalized = all.filter((row) => row.level !== LEARNED_LEVEL);
      if (requestId !== wordsRequestIdRef.current) {
        return normalized;
      }
      setWords(normalized);
      setWordsLoaded(true);
      setLearnedWords(sortRecent(all.filter((row) => row.level === LEARNED_LEVEL)).sort(
        (a, b) => new Date(b.updated_at ?? 0).getTime() - new Date(a.updated_at ?? 0).getTime()
      ));
      setSelectedWord((current) => {
        if (!current) {
          return null;
        }

        return normalized.find((candidate) => sameWord(candidate, current)) ?? current;
      });
      backfillMissingEntries(all);
      return normalized;
    } catch (error) {
      console.error('[Learn] Error fetching vocab data:', error);
      if (requestId === wordsRequestIdRef.current) setWordsLoaded(true);
      return [];
    }
  }, [activeOwnerId, backfillMissingEntries, targetLanguage, withBackfilledEntry]);

  const handleRestoreLearned = useCallback(async (row) => {
    try {
      await restoreLearnedWord({ ownerId: activeOwnerId, language: targetLanguage, id: row.id });
      requestUserDataSync('learn-vocab-restore');
      await fetchWords();
    } catch (error) {
      console.warn('[Learn] Failed to restore learned word:', error?.message ?? error);
    }
  }, [activeOwnerId, fetchWords, targetLanguage]);

  useEffect(() => {
    setWords([]);
    setWordsLoaded(false);
    // Unsaved swipe grades belong to the previous owner/language: drop them
    // rather than write them under the new one.
    pendingPracticeGradesRef.current = [];
    gradeOverlayRef.current = [];
    clearTimeout(undoTimerRef.current);
    setUndoCount(0);
    setSelectedWord(null);
    setSelectedWordContexts([]);
    setSelectedWordKeys(new Set());
    // Invalidate any in-flight suggestions load for the old language and
    // unblock the loader so the Suggested tab refetches for the new one.
    candidatesRequestIdRef.current += 1;
    setCandidateGroups([]);
    setCandidatesLoaded(false);
    setCandidatesLoading(false);
    setSavedCandidateStems(new Set());
    fetchWords();
  }, [activeOwnerId, fetchWords, targetLanguage]);

  // Suggested tab: unsaved candidate words grouped by book, loaded on demand the
  // first time the reader opens the tab (and refreshable via pull/retry).
  const loadCandidates = useCallback(async () => {
    const requestId = ++candidatesRequestIdRef.current;
    const isStale = () => requestId !== candidatesRequestIdRef.current;
    setCandidatesLoading(true);
    try {
      const groups = await getAllBooksWordCandidates({
        ownerId: activeOwnerId,
        language: targetLanguage,
        interfaceLanguage,
      });
      if (isStale()) return;
      const withReasons = groups.map((group) => ({
        ...group,
        candidates: group.candidates.map((candidate) => ({
          ...candidate,
          reason: deriveCandidateReason(candidate),
          bookUri: group.bookUri,
          bookTitle: group.bookTitle,
        })),
      }));
      setCandidateGroups(withReasons);
      setCandidatesLoaded(true);
    } catch (error) {
      if (isStale()) return;
      console.warn('[Learn] Failed to load word candidates:', error?.message ?? error);
      setCandidateGroups([]);
      setCandidatesLoaded(true);
    } finally {
      if (!isStale()) {
        setCandidatesLoading(false);
      }
    }
  }, [activeOwnerId, targetLanguage, interfaceLanguage]);

  useEffect(() => {
    if (mainTab === 'suggested' && !candidatesLoaded && !candidatesLoading) {
      loadCandidates();
    }
  }, [mainTab, candidatesLoaded, candidatesLoading, loadCandidates]);

  const handleSaveCandidate = useCallback(async (candidate) => {
    const word = candidate?.stem;
    if (!word) return;
    const hanja = candidate.hanja || '';
    const definition = candidate.gloss || '';
    // Reflect the save immediately, then persist.
    setSavedCandidateStems((prev) => new Set(prev).add(word));
    try {
      const alreadySaved = await vocabEntryExists(word, hanja, definition, targetLanguage, {
        ownerId: activeOwnerId,
      });
      if (!alreadySaved) {
        const createdAt = new Date().toISOString();
        const pKnown = await getCachedPKnown({
          ownerId: activeOwnerId,
          language: targetLanguage,
          word,
        });
        await insertData(word, hanja, definition, {
          ownerId: activeOwnerId,
          level: 'unorganized',
          sourceBookUri: candidate.bookUri ?? null,
          sourceBookTitle: candidate.bookTitle ?? null,
          createdAt,
          updatedAt: createdAt,
          language: targetLanguage,
          pKnown,
        });
      }
      requestUserDataSync('learn-candidate-save');
      logInteractionEvent({
        ownerId: activeOwnerId,
        language: targetLanguage,
        word,
        hanja,
        def: definition,
        eventType: 'save',
        sourceBookUri: candidate.bookUri ?? null,
      }).catch(() => {});
      fetchWords();
    } catch (error) {
      console.warn('[Learn] Failed to save candidate word:', error?.message ?? error);
      // Roll back the optimistic mark so the reader can retry.
      setSavedCandidateStems((prev) => {
        const next = new Set(prev);
        next.delete(word);
        return next;
      });
    }
  }, [activeOwnerId, targetLanguage, fetchWords]);

  useFocusEffect(
    useCallback(() => {
      fetchWords();
    }, [fetchWords])
  );

  // The word whose sentences are on hand.
  const contextsReadForRef = useRef(null);
  useEffect(() => {
    let isActive = true;

    if (!selectedWord) {
      contextsReadForRef.current = null;
      setSelectedWordContexts([]);
      return () => {
        isActive = false;
      };
    }
    // openWord brought them along.
    if (contextsReadForRef.current === getWordKey(selectedWord)) return undefined;

    getVocabContexts(
      selectedWord.word,
      selectedWord.hanja,
      selectedWord.def,
      DETAIL_CONTEXT_FETCH,
      selectedWord.language ?? 'ko',
      { ownerId: activeOwnerId }
    )
      .then((contexts) => {
        if (isActive) {
          setSelectedWordContexts(contexts);
        }
      })
      .catch((error) => {
        console.warn('[Learn] Failed to load vocab contexts:', error?.message ?? error);
        if (isActive) {
          setSelectedWordContexts([]);
        }
      });

    return () => {
      isActive = false;
    };
  }, [activeOwnerId, selectedWord?.word, selectedWord?.hanja, selectedWord?.def, selectedWord?.language]);

  // Its sentences are read before the page slides in, so it arrives whole
  // instead of filling in under the reader. A slow read doesn't hold it up:
  // the effect above brings them.
  const openRequestRef = useRef(0);
  const openWord = useCallback((word) => {
    const request = ++openRequestRef.current;
    const show = (contexts, read = false) => {
      if (request !== openRequestRef.current) return;
      openRequestRef.current += 1;
      clearTimeout(timer);
      contextsReadForRef.current = read ? getWordKey(word) : null;
      setSelectedWordContexts(contexts);
      setSelectedWord(word);
    };
    const timer = setTimeout(() => show([]), OPEN_WAIT_MS);
    getVocabContexts(word.word, word.hanja, word.def, DETAIL_CONTEXT_FETCH, word.language ?? 'ko', { ownerId: activeOwnerId })
      .then((contexts) => show(contexts, true), () => show([]));
  }, [activeOwnerId]);
  // A word still being read when the tab is left or the language changes
  // doesn't open later.
  useFocusEffect(useCallback(() => () => { openRequestRef.current += 1; }, [activeOwnerId, targetLanguage]));

  // Hardware back closes the word detail view back to the vocabulary list,
  // mirroring the header back button. Without this, back would fall through to
  // the tab navigator and leave the tab or exit the app.
  // Only while Learn is in view: hidden, it would swallow every back press.
  const wordOpen = Boolean(selectedWord);
  useFocusEffect(useCallback(() => {
    if (!wordOpen) {
      return undefined;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelectedWord(null);
      return true;
    });
    return () => subscription.remove();
  }, [wordOpen]));

  // Back closes the ⋮ menu, and so does leaving the tab.
  useFocusEffect(useCallback(() => {
    if (!menuOpen) {
      return undefined;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setMenuOpen(false);
      return true;
    });
    return () => {
      subscription.remove();
      setMenuOpen(false);
    };
  }, [menuOpen]));

  const selectedWords = useMemo(
    () => words.filter((word) => selectedWordKeys.has(getWordKey(word))),
    [selectedWordKeys, words]
  );

  useEffect(() => {
    if (selectedWordKeys.size === 0) {
      return;
    }

    const liveKeys = new Set(words.map(getWordKey));
    setSelectedWordKeys((current) => {
      const next = new Set([...current].filter((key) => liveKeys.has(key)));
      return next.size === current.size ? current : next;
    });
  }, [selectedWordKeys.size, words]);
  const maturedCount = useMemo(
    () => words.filter((word) => getProficiency(word, proficiencyByKey).rank >= proficiencyByKey.mature.rank).length,
    [proficiencyByKey, words]
  );
  // How the Today list is ordered (kept per phone): newest first, or the
  // most useful words to learn first.
  const [todaySort, setTodaySort] = useState('recent');
  useEffect(() => {
    AsyncStorage.getItem(TODAY_SORT_KEY)
      .then((stored) => {
        if (TODAY_SORTS.includes(stored)) setTodaySort(stored);
      })
      .catch(() => {});
  }, []);
  const chooseTodaySort = useCallback((value) => {
    setTodaySort(value);
    AsyncStorage.setItem(TODAY_SORT_KEY, value).catch(() => {});
  }, []);
  // How common each saved word is, read only while the useful order is on:
  // { [word]: { difficulty, isFallback, zipf } } (services/audioLessons rankByUsage).
  const [usageInfo, setUsageInfo] = useState(null);
  useEffect(() => {
    if (todaySort !== 'useful') return undefined;
    const stems = [...new Set(words.map((word) => cleanText(word.word)).filter(Boolean))];
    let active = true;
    getWordDifficulties(targetLanguage, stems)
      .then((difficulties) => {
        if (!active) return;
        const info = {};
        Object.entries(difficulties || {}).forEach(([stem, value]) => {
          info[stem] = { difficulty: value?.difficulty, isFallback: value?.isFallback, zipf: value?.details?.zipf };
        });
        setUsageInfo(info);
      })
      .catch((error) => console.warn('[Learn] word usage failed:', error?.message ?? error));
    return () => {
      active = false;
    };
  }, [targetLanguage, todaySort, words]);
  // The "Due today" counter, the review button and the review deck all read
  // this one list, so they can never disagree: every saved word that is not
  // scheduled for later, i.e. overdue words plus never-reviewed new words.
  const reviewDeck = useMemo(
    () => {
      const now = Date.now();
      // Overdue words first (longest overdue on top), then new ones, newest first.
      const due = sortDueReviews(sortRecent(words.filter((word) => isReviewAvailable(word, now))));
      // Or the most useful first: the commonest words (frequency and level
      // band), words the dictionary knows nothing about last.
      return todaySort === 'useful' && usageInfo ? rankByUsage(due, usageInfo) : due;
    },
    [todaySort, usageInfo, words]
  );
  // Graded words waiting for their next turn, soonest first, by how far apart
  // their reviews now are: still being learned, or in long-term memory.
  const [learningQueue, longTermQueue] = useMemo(() => {
    const now = Date.now();
    const waiting = sortDueReviews(words.filter((word) => isReviewCoolingDown(word, now)));
    return [
      waiting.filter((word) => !isLongTerm(word)),
      waiting.filter(isLongTerm),
    ];
  }, [words]);
  const notSeenYetCount = useMemo(() => words.filter(isNeverReviewed).length, [words]);
  // "The next one comes back …" once nothing is due: the soonest review
  // scheduled after now.
  const nextComebackNote = useMemo(() => {
    if (reviewDeck.length > 0) {
      return '';
    }
    const now = Date.now();
    const upcoming = words
      .map(getNextReviewTimestamp)
      .filter((timestamp) => timestamp !== null && timestamp > now);
    if (upcoming.length === 0) {
      return '';
    }
    const days = calendarDaysUntil(Math.min(...upcoming), now);
    if (days <= 0) {
      return '';
    }
    return days === 1 ? t('learn.nextBackTomorrow') : t('learn.nextBackInDays', { count: days });
  }, [reviewDeck.length, t, words]);

  const syncFieldsToCloud = useCallback(async () => {
    requestUserDataSync('learn-vocab-fields');
  }, []);

  const deleteSavedWord = useCallback(async (word) => {
    await removeData(word.word, word.hanja, word.def, word.language ?? 'ko', { ownerId: activeOwnerId });
    requestUserDataSync('learn-vocab-delete');

    logInteractionEvent({
      ownerId: activeOwnerId,
      language: word.language ?? 'ko',
      word: word.word,
      hanja: word.hanja,
      def: word.def,
      eventType: 'unsave',
      vocabId: word.id ?? null,
    }).catch((error) => {
      console.warn('[Learn] Failed to log unsave interaction event:', error);
    });
  }, [activeOwnerId]);

  const handleToggleFavorite = useCallback(async (word) => {
    if (!word) {
      return;
    }

    const nextFavorite = !word.is_favorite;
    await updateFavorite(word.word, word.hanja, word.def, nextFavorite, word.language ?? 'ko', {
      ownerId: activeOwnerId,
    });
    setSelectedWord((current) => sameWord(current, word) ? { ...current, is_favorite: nextFavorite } : current);
    syncFieldsToCloud(word, {
      is_favorite: nextFavorite,
      updated_at: new Date().toISOString(),
    });
    await fetchWords();
  }, [activeOwnerId, fetchWords, syncFieldsToCloud]);

  const toggleWordSelection = useCallback((word) => {
    const key = getWordKey(word);
    setSelectedWordKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  const startWordSelection = useCallback((word) => {
    setSelectedWord(null);
    setSelectedWordKeys((current) => {
      const next = new Set(current);
      next.add(getWordKey(word));
      return next;
    });
  }, []);

  const clearWordSelection = useCallback(() => {
    setSelectedWordKeys(new Set());
  }, []);


  // A worksheet of just the picked words.
  const handlePrintSelection = useCallback(() => {
    if (selectedWords.length === 0) {
      return;
    }
    setWorksheet({ words: selectedWords, source: null });
  }, [selectedWords]);

  const handleBulkDelete = useCallback(() => {
    if (selectedWords.length === 0) {
      return;
    }

    const count = selectedWords.length;
    const title = count === 1 ? t('learn.deleteSavedWordTitle') : t('learn.deleteSavedWordsTitle');
    const body = count === 1
      ? t('learn.deleteWordBody', { word: selectedWords[0].word })
      : t('learn.deleteWordsBody', { count });

    const removeSelected = async () => {
      for (const word of selectedWords) {
        try {
          await deleteSavedWord(word);
        } catch (error) {
          console.warn('[Learn] bulk remove failed:', error.message);
        }
      }

      clearWordSelection();
      setSelectedWord(null);
      await fetchWords();
    };

    showDialog({
      title,
      body,
      cancelLabel: t('common.cancel'),
      confirmLabel: t('common.delete'),
      destructive: true,
      onConfirm: removeSelected,
    });
  }, [clearWordSelection, deleteSavedWord, fetchWords, selectedWords, t]);

  // Delete from the word's own page (the way out for a word in Today, whose
  // row has no long-press: a held touch there is someone reading the meaning).
  const handleDeleteWord = useCallback((word) => {
    showDialog({
      title: t('learn.deleteSavedWordTitle'),
      body: t('learn.deleteWordBody', { word: word.word }),
      cancelLabel: t('common.cancel'),
      confirmLabel: t('common.delete'),
      destructive: true,
      onConfirm: async () => {
        try {
          await deleteSavedWord(word);
        } catch (error) {
          console.warn('[Learn] remove failed:', error?.message ?? error);
        }
        setSelectedWord(null);
        await fetchWords();
      },
    });
  }, [deleteSavedWord, fetchWords, t]);

  const writePracticeGrade = useCallback((entry) => {
    const word = entry.original;
    practiceWritesRef.current = practiceWritesRef.current
      .then(() => recordReviewOutcome(
        word.word,
        word.hanja,
        word.def,
        word.level,
        entry.status,
        word.language ?? 'ko',
        { ownerId: activeOwnerId, wordData: word }
      ))
      .catch((error) => {
        console.warn('[Learn] Failed to record swipe review:', error?.message ?? error);
      })
      .then(() => {
        // Stored: from here a reload shows the saved row itself.
        gradeOverlayRef.current = gradeOverlayRef.current.filter((candidate) => candidate !== entry);
      });
  }, [activeOwnerId]);

  // Store every swipe still held back for Undo, then reload and sync once.
  const flushPracticeWrites = useCallback(() => {
    clearTimeout(undoTimerRef.current);
    const pending = pendingPracticeGradesRef.current.splice(0);
    setUndoCount(0);
    if (pending.length === 0) {
      return;
    }
    pending.forEach(writePracticeGrade);
    practiceWritesRef.current.then(() => {
      requestUserDataSync('learn-vocab-fields');
      return fetchWords();
    });
  }, [fetchWords, writePracticeGrade]);
  const flushPracticeWritesRef = useRef(flushPracticeWrites);
  flushPracticeWritesRef.current = flushPracticeWrites;

  // One swipe = one graded review. The word moves to its queue at once; the
  // latest few grades stay unsaved for a few seconds so Undo only has to drop
  // them. Nothing per swipe waits on a reload or the network.
  const handleSwipeGrade = useCallback((word, status, height = 0) => {
    const entry = { original: word, optimistic: applyGradeLocally(word, status), status, height };
    const pending = pendingPracticeGradesRef.current;
    pending.push(entry);
    gradeOverlayRef.current = [...gradeOverlayRef.current, entry];
    setWords((current) => current.map((candidate) => (
      sameWord(candidate, word) ? entry.optimistic : candidate
    )));
    while (pending.length > UNDO_DEPTH) {
      writePracticeGrade(pending.shift());
    }
    setUndoCount(pending.length);
    setLastMove((current) => ({
      key: isLongTerm(entry.optimistic) ? 'longterm' : 'learning',
      when: capitalizeFirst(formatNextReview(entry.optimistic, t)),
      nonce: (current?.nonce ?? 0) + 1,
    }));
    if (showNudge) {
      setShowNudge(false);
    }
    AsyncStorage.setItem(SWIPE_NUDGE_SEEN_KEY, '1').catch(() => {});
    clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => flushPracticeWritesRef.current(), UNDO_WINDOW_MS);
  }, [showNudge, t, writePracticeGrade]);

  const handleSwipeUndo = useCallback(() => {
    const pending = pendingPracticeGradesRef.current;
    const entry = pending.pop();
    if (!entry) {
      return;
    }
    gradeOverlayRef.current = gradeOverlayRef.current.filter((candidate) => candidate !== entry);
    setWords((current) => current.map((candidate) => (
      sameWord(candidate, entry.original) ? entry.original : candidate
    )));
    setReturned({ key: getWordKey(entry.original), status: entry.status, height: entry.height });
    setUndoCount(pending.length);
    clearTimeout(undoTimerRef.current);
    if (pending.length > 0) {
      undoTimerRef.current = setTimeout(() => flushPracticeWritesRef.current(), UNDO_WINDOW_MS);
    }
  }, []);

  // Leaving the tab or the app stores whatever is still waiting on Undo.
  useFocusEffect(useCallback(() => () => flushPracticeWritesRef.current(), []));

  // Words answered on the saved-words notification leave Today.
  useEffect(() => subscribeNotificationAnswers(() => { fetchWords(); }), [fetchWords]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        flushPracticeWritesRef.current();
      }
    });
    return () => {
      subscription.remove();
      clearTimeout(undoTimerRef.current);
    };
  }, []);

  // A due word looks like every other saved-word row; only its meaning waits
  // for the touch.
  const renderDueRow = useCallback((word, slot) => (
    <VocabularyRow
      word={word}
      definitionOpacity={slot.reveal}
      pressableProps={slot.pressableProps}
      lifted={slot.moving}
    />
  ), []);

  const handleSwipeActive = useCallback((active) => setListScrollEnabled(!active), []);

  useEffect(() => {
    setVisibleCount(LIST_PAGE_SIZE);
  }, [mainTab]);

  // The lists can run to hundreds of rows; draw a page and add another each
  // time the reader nears the end.
  // The stage tabs' card stack: every waiting word, soonest first, with the
  // day it comes back. `showWhen` marks the first card of each new day, where
  // the timeline gets its mark and label.
  const stageItems = useMemo(() => {
    if (mainTab === 'saved') {
      return [];
    }
    const queue = mainTab === 'learning' ? learningQueue : longTermQueue;
    let previousWhen = null;
    return queue.map((word) => {
      const whenLabel = capitalizeFirst(formatNextReview(word, t));
      const seenCount = getSeenCount(word);
      const item = {
        key: getWordKey(word),
        word,
        whenLabel,
        showWhen: whenLabel !== previousWhen,
        strength: getStrengthDots(word),
        metaLabel: [
          getSourceLabel(word, t),
          seenCount === 1 ? t('learn.rowSeenOnce') : t('learn.rowSeenTimes', { count: seenCount }),
        ].filter(Boolean).join(' · '),
        openLabel: t('learn.wordDetails'),
      };
      previousWhen = whenLabel;
      return item;
    });
  }, [learningQueue, longTermQueue, mainTab, t]);

  // The stack's open card. A tap opens or closes one; the scrubber opens
  // whichever card is beside its handle, so a drag browses them all.
  const [expandedStageKey, setExpandedStageKey] = useState(null);
  const [scrubbing, setScrubbing] = useState(false);
  const handleStageToggle = useCallback((key) => {
    setExpandedStageKey((current) => (current === key ? null : key));
  }, []);
  const stageOffsets = useMemo(() => getStackOffsets(stageItems), [stageItems]);
  const stageBrowseRef = useRef({ items: stageItems, offsets: stageOffsets, expandedKey: null });
  stageBrowseRef.current = { items: stageItems, offsets: stageOffsets, expandedKey: expandedStageKey };
  // Where the stack starts inside the scrolled content.
  const stageTopRef = useRef({ wrapper: 0, stack: 0 });
  // How tall the open card's body is (it fits what it holds).
  const openBodyHeightRef = useRef(STACK_BODY_HEIGHT);
  const handleOpenBodyHeight = useCallback((height) => { openBodyHeightRef.current = height; }, []);

  // Scrubber: where the list is scrolled to, as 0..1.
  const listScrollRef = useRef(null);
  const scrollMetricsRef = useRef({ content: 0, viewport: 0 });
  const scrubProgress = useRef(new Animated.Value(0)).current;
  // The day names by the timeline's dots: shown only while the handle is held.
  const scrubLabelOpacity = useRef(new Animated.Value(0)).current;
  const handleScrubDragChange = useCallback((held) => {
    setScrubbing(held);
    Animated.timing(scrubLabelOpacity, {
      toValue: held ? 1 : 0,
      duration: held ? 120 : 260,
      useNativeDriver: true,
    }).start();
  }, [scrubLabelOpacity]);

  // The Today list can run to hundreds of rows; draw a page and add another
  // each time the reader nears the end.
  const handleListScroll = useCallback((event) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    scrollMetricsRef.current = { content: contentSize.height, viewport: layoutMeasurement.height };
    const maxScroll = contentSize.height - layoutMeasurement.height;
    scrubProgress.setValue(maxScroll > 0 ? Math.min(1, Math.max(0, contentOffset.y / maxScroll)) : 0);
    if (contentOffset.y + layoutMeasurement.height > contentSize.height - 800) {
      setVisibleCount((count) => (count < words.length ? count + LIST_PAGE_SIZE : count));
    }
  }, [scrubProgress, words.length]);

  const handleScrub = useCallback((progress, handleY) => {
    const { content, viewport } = scrollMetricsRef.current;
    const maxScroll = Math.max(0, content - viewport);
    const scrollY = progress * maxScroll;
    scrubProgress.setValue(progress);
    const { items, offsets, expandedKey } = stageBrowseRef.current;
    if (maxScroll <= 0) {
      // A few words, all on screen: the handle's whole run steps through them.
      const key = items[Math.round(progress * Math.max(0, items.length - 1))]?.key ?? null;
      if (key !== expandedKey) {
        setExpandedStageKey(key);
      }
      return;
    }
    listScrollRef.current?.scrollTo({ y: scrollY, animated: false });

    // Open the card beside the handle. The handle's track starts
    // SCRUB_TRACK_OFFSET below the top of the scrolling area.
    const stackY = scrollY + SCRUB_TRACK_OFFSET + handleY - stageTopRef.current.wrapper - stageTopRef.current.stack;
    const openIndex = expandedKey == null ? -1 : items.findIndex((item) => item.key === expandedKey);
    const index = findStackIndexAt(offsets, stackY, openIndex, openBodyHeightRef.current);
    const key = items[index]?.key ?? null;
    if (key !== expandedKey) {
      setExpandedStageKey(key);
    }
  }, [scrubProgress]);

  useEffect(() => {
    setExpandedStageKey(null);
    scrubProgress.setValue(0);
    listScrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [mainTab, scrubProgress]);

  // One card at a time: the cards fill the screen below the caption, down to
  // the Read/Learn pill, and the page itself stays put.
  const cardPagerRef = useRef(null);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [stageWrapperY, setStageWrapperY] = useState(0);
  const [stageCaptionHeight, setStageCaptionHeight] = useState(0);
  const cardsActive = mainTab !== 'saved' && stageView === 'cards' && !isSelectionMode && stageItems.length > 0;
  const cardPagerHeight = Math.max(320, viewportHeight - stageWrapperY - stageCaptionHeight - pillTabBarClearance);
  const cardLabels = useMemo(() => ({
    tapToReveal: t('writing.tapToReveal'),
    listen: t('writing.listen'),
    listenUnavailable: t('read.listenUnavailable'),
    noDefinition: t('learn.noDefinition'),
    fromBook: t('learn.exampleFromBook'),
  }), [t]);

  useEffect(() => {
    AsyncStorage.getItem(STAGE_VIEW_KEY)
      .then((stored) => {
        if (stored === 'cards') setStageView('cards');
      })
      .catch(() => {});
  }, []);

  const chooseStageView = useCallback((view) => {
    setStageView(view);
    setExpandedStageKey(null);
    scrubProgress.setValue(0);
    listScrollRef.current?.scrollTo({ y: 0, animated: false });
    AsyncStorage.setItem(STAGE_VIEW_KEY, view).catch(() => {});
  }, [scrubProgress]);

  // The scrubber runs through the cards too: the handle picks the card, and
  // the cards move the handle.
  const handleCardScrub = useCallback((progress) => {
    scrubProgress.setValue(progress);
    cardPagerRef.current?.scrollToIndex(Math.round(progress * Math.max(0, stageItems.length - 1)), false);
  }, [scrubProgress, stageItems.length]);
  // Example sentences for the cards around the one in focus, a few at a
  // time as the reader moves (services/exampleSentences.js keeps them).
  const [cardFocusIndex, setCardFocusIndex] = useState(0);
  const [cardExamples, setCardExamples] = useState(() => new Map());
  useEffect(() => {
    if (!cardsActive) return undefined;
    const around = stageItems
      .slice(Math.max(0, cardFocusIndex - 2), cardFocusIndex + EXAMPLE_LOOKAHEAD)
      .map((item) => item.word)
      .filter((word) => !cardExamples.has(exampleWordKey(word)));
    if (around.length === 0) return undefined;
    let active = true;
    getExampleSentences(around, { language: targetLanguage, ownerId: activeOwnerId })
      .then((found) => {
        if (!active || found.size === 0) return;
        setCardExamples((current) => new Map([...current, ...found]));
      })
      .catch((error) => console.warn('[Learn] examples failed:', error?.message ?? error));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOwnerId, cardFocusIndex, cardsActive, stageItems, targetLanguage]);

  const handleCardIndexChange = useCallback((index) => {
    setCardFocusIndex(index);
    if (!scrubbing) {
      scrubProgress.setValue(stageItems.length > 1 ? index / (stageItems.length - 1) : 0);
    }
  }, [scrubProgress, scrubbing, stageItems.length]);

  // The worksheet from the ⋮ menu: the words of the tab being looked at (or
  // every saved word when it has none).
  const openTabWorksheet = useCallback(() => {
    setMenuOpen(false);
    const tabWords = mainTab === 'saved'
      ? reviewDeck
      : (mainTab === 'learning' ? learningQueue : longTermQueue);
    setWorksheet({ words: tabWords.length > 0 ? tabWords : words, source: null });
  }, [learningQueue, longTermQueue, mainTab, reviewDeck, words]);

  // A word's page, over the list (see PageStack).
  const wordPage = selectedWord ? (
    <WordDetailModal
      key={getWordKey(selectedWord)}
      word={selectedWord}
      contexts={selectedWordContexts}
      onClose={() => setSelectedWord(null)}
      onToggleFavorite={() => handleToggleFavorite(selectedWord)}
      onDelete={() => handleDeleteWord(selectedWord)}
      onKnownWordsChange={fetchWords}
    />
  ) : null;

  const reviewCount = reviewDeck.length;
  // The order on show (the useful one waits for its word counts).
  const appliedSort = todaySort === 'useful' && usageInfo ? 'useful' : 'recent';
  // The count follows the label in the same weight, in the muted colour.
  const tabLabel = (label, count) => ({ label, count: count > 0 ? formatNumber(count) : null });
  const todayLabel = capitalizeFirst(t('learn.when.today'));
  const tomorrowLabel = capitalizeFirst(t('learn.when.tomorrow'));
  const mainTabs = [
    // A word's path, left to right.
    { key: 'saved', ...tabLabel(todayLabel, reviewCount) },
    { key: 'learning', ...tabLabel(t('learn.stageLearningTab'), learningQueue.length) },
    { key: 'longterm', ...tabLabel(t('learn.stageLongTermTab'), longTermQueue.length) },
  ];
  const stageLabelKeys = { learning: 'learn.stageLearningTab', longterm: 'learn.stageLongTermTab' };
  // Today: words back for another look first, then ones never reviewed.
  const dueRows = reviewDeck.slice(0, visibleCount);
  const returningCount = reviewDeck.filter((word) => !isNeverReviewed(word)).length;
  const dueSections = [
    { key: 'returning', title: t('learn.sectionReturning'), count: returningCount, rows: dueRows.filter((word) => !isNeverReviewed(word)) },
    { key: 'new', title: t('learn.sectionNew'), count: reviewCount - returningCount, rows: dueRows.filter(isNeverReviewed) },
  ].filter((section) => section.rows.length > 0);

  const renderSectionHeader = (section) => (section.title ? (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{section.title}</Text>
      <Text style={styles.sectionCount}>{formatNumber(section.count)}</Text>
    </View>
  ) : null);

  return (
    <LearnThemeContext.Provider value={learnThemeValue}>
    <PageStack page={wordPage} backgroundColor={colors.bgPage}>
    <View style={styles.screenWrap}>
    {/* What the glass Read/Learn pill shows through to. */}
    <GlassTarget>
    <Screen
      scroll
      backgroundColor={colors.bgPage}
      scrollViewProps={{
        ref: listScrollRef,
        scrollEnabled: listScrollEnabled && !cardsActive,
        onScroll: handleListScroll,
        // The stage tabs' scrubber follows the scroll, so it needs every frame.
        scrollEventThrottle: mainTab === 'saved' ? 120 : 16,
        onLayout: (event) => {
          scrollMetricsRef.current.viewport = event.nativeEvent.layout.height;
          setViewportHeight(event.nativeEvent.layout.height);
        },
        onContentSizeChange: (_, height) => {
          scrollMetricsRef.current.content = height;
        },
        // AppTopBar, then the tabs.
        stickyHeaderIndices: [1],
      }}
      // The floating Read/Learn pill sits over the bottom of the list.
      contentContainerStyle={[styles.content, { paddingBottom: pillTabBarClearance }]}
    >
      {/* The same bar as Home (today's goal, profile), so the top of the
          screen stays put when switching between Read and Learn. */}
      <AppTopBar
        ownerId={activeOwnerId}
        user={user}
        onProfilePress={() => navigation?.navigate?.('Profile')}
      />

      {/* Stays at the top while the list scrolls, so the tab a swiped word
          moves to is always in view. */}
      <View style={styles.mainTabsSticky}>
        {/* A row inside the sticky header: the header swaps its child's own
            style for one of its own. */}
        <View style={styles.mainTabsRow}>
          <View style={styles.mainTabsGrow}>
            <SegmentedTabs tabs={mainTabs} value={mainTab} onChange={setMainTab} pulse={lastMove} />
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t('learn.moreOptions')}
            onPress={() => setMenuOpen(true)}
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
            style={styles.moreButton}
          >
            <Feather name="more-vertical" size={20} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      <RevealBar visible={isSelectionMode}>
        <View style={styles.selectionBar}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t('common.cancel')}
            onPress={clearWordSelection}
            style={styles.selectionBarButton}
          >
            <Feather name="x" size={20} color={colors.textSecondary} />
          </TouchableOpacity>

          <Text numberOfLines={1} style={styles.selectionCount}>
            {t('common.selected', { count: selectionCountShown })}
          </Text>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t('writing.printWorksheet')}
            onPress={handlePrintSelection}
            style={styles.selectionBarButton}
          >
            <Feather name="printer" size={18} color={colors.textSecondary} />
          </TouchableOpacity>

          <TouchableOpacity onPress={handleBulkDelete} style={[styles.selectionBarButton, styles.selectionDeleteButton]}>
            <Feather name="trash-2" size={17} color={colors.text} />
            <Text style={styles.selectionDeleteText}>{t('common.delete')}</Text>
          </TouchableOpacity>
        </View>
      </RevealBar>

      {mainTab === 'saved' ? (
        reviewCount === 0 && !wordsLoaded ? (
          <WordRowsPlaceholder />
        ) : reviewCount === 0 ? (
          <Appear key="empty" style={styles.emptyState}>
            <Text style={styles.emptyTitle}>
              {words.length === 0 ? t('learn.emptyTitle') : t('learn.allCaughtUp')}
            </Text>
            <Text style={styles.emptyBody}>
              {words.length === 0 ? t('learn.emptyBody') : nextComebackNote}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              // No book in this language yet: the shelf, to pick one.
              onPress={() => (hasCurrentBook
                ? navigation?.navigate?.('Read', { returnTo: 'Learn' })
                : navigation?.navigate?.('Home'))}
              style={styles.emptyAction}
            >
              <Text style={styles.emptyActionText}>{t('learn.keepReading')}</Text>
            </TouchableOpacity>
          </Appear>
        ) : isSelectionMode ? (
          // Picking words to delete: plain rows, no swiping.
          <View style={styles.list}>
            {dueRows.map((word) => (
              <VocabularyRow
                key={getWordKey(word)}
                word={word}
                selectionMode
                selected={selectedWordKeys.has(getWordKey(word))}
                onPress={() => toggleWordSelection(word)}
                onLongPress={() => startWordSelection(word)}
              />
            ))}
          </View>
        ) : (
          <Appear key="due">
            {/* The order: newest first, or the most useful words first. */}
            <View style={styles.sortRow} accessibilityRole="radiogroup">
              {TODAY_SORTS.map((key) => {
                const on = todaySort === key;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    onPress={() => chooseTodaySort(key)}
                    hitSlop={6}
                    style={[styles.sortChip, on && styles.sortChipOn]}
                    testID={`learn-sort-${key}`}
                  >
                    <Text style={[styles.sortChipText, on && styles.sortChipTextOn]}>
                      {t(key === 'useful' ? 'learn.sortUseful' : 'learn.sortRecent')}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {/* What each direction means, in the colours the row turns. */}
            <View style={styles.swipeLegend}>
              <View style={styles.swipeLegendSide}>
                <Feather name="arrow-left" size={15} color={colors.danger} />
                <Text style={styles.swipeLegendText}>{t('learn.legendDontKnow')}</Text>
              </View>
              <View style={styles.swipeLegendSide}>
                <Text style={styles.swipeLegendText}>{t('learn.legendKnow')}</Text>
                <Feather name="arrow-right" size={15} color={colors.known} />
              </View>
            </View>
            {/* A new order fades in rather than swapping under the eye. */}
            <Appear key={appliedSort}>
            {dueSections.map((section, sectionIndex) => (
              <View key={section.key}>
                {renderSectionHeader(section)}
                {section.rows.map((word, index) => (
                  <SwipeWordRow
                    key={getWordKey(word)}
                    word={word}
                    screenWidth={screenWidth}
                    colors={colors}
                    knownLabel={t('learn.swipeKnow')}
                    unknownLabel={t('learn.swipeDontKnow')}
                    knownHint={capitalizeFirst(formatNextReview(applyGradeLocally(word, 'good'), t))}
                    unknownHint={tomorrowLabel}
                    returnFrom={returned?.key === getWordKey(word) ? returned : null}
                    nudge={showNudge && sectionIndex === 0 && index === 0}
                    renderContent={renderDueRow}
                    onGrade={handleSwipeGrade}
                    onOpen={openWord}
                    onSwipeActive={handleSwipeActive}
                  />
                ))}
              </View>
            ))}
            </Appear>
          </Appear>
        )
      ) : (
        <Appear
          key={mainTab}
          onLayout={(event) => {
            stageTopRef.current.wrapper = event.nativeEvent.layout.y;
            setStageWrapperY(event.nativeEvent.layout.y);
          }}
        >
          {/* What this stage is, whether or not anything is in it yet, and
              the stack or one card at a time. */}
          <View style={styles.stageCaptionRow} onLayout={(event) => setStageCaptionHeight(event.nativeEvent.layout.height)}>
            <Text style={styles.stageCaption}>
              {mainTab === 'learning' ? t('learn.stageLearningEmpty') : t('learn.stageLongTermEmpty')}
            </Text>
            {stageItems.length > 0 ? (
              // Kept in place (faded) while picking, so the caption doesn't
              // reflow.
              <StageToggle value={stageView} onChange={chooseStageView} idle={isSelectionMode} />
            ) : null}
          </View>
          {stageView === 'cards' && !isSelectionMode && stageItems.length > 0 ? (
            <Appear key="cards">
              <WordCardPager
                ref={cardPagerRef}
                items={stageItems}
                height={cardPagerHeight}
                examples={cardExamples}
                onOpen={openWord}
                onIndexChange={handleCardIndexChange}
                labels={cardLabels}
              />
            </Appear>
          ) : (
            // Picking words (a long press) happens in the stack itself: the
            // cards close and make room for a check circle.
            <Appear key="stack" onLayout={(event) => { stageTopRef.current.stack = event.nativeEvent.layout.y; }}>
              <WordStack
                items={stageItems}
                expandedKey={expandedStageKey}
                quick={scrubbing}
                labelOpacity={scrubLabelOpacity}
                onToggle={handleStageToggle}
                onOpen={openWord}
                onLongPress={startWordSelection}
                noDefinitionLabel={t('learn.noDefinition')}
                selecting={isSelectionMode}
                selectedKeys={selectedWordKeys}
                getKey={getWordKey}
                onSelect={toggleWordSelection}
                onOpenHeight={handleOpenBodyHeight}
              />
            </Appear>
          )}
        </Appear>
      )}
    </Screen>
    </GlassTarget>
    {mainTab !== 'saved' && !isSelectionMode && stageItems.length > 0 ? (
      <TimelineScrubber
        progress={scrubProgress}
        // Clear of the tabs (pinned or not) down to just above the Read/Learn pill.
        top={safeAreaInsets.top + SCRUB_TRACK_OFFSET}
        bottom={pillTabBarClearance + 4}
        onScrub={cardsActive ? handleCardScrub : handleScrub}
        onDragChange={handleScrubDragChange}
      />
    ) : null}
    <LearnMenu
      visible={menuOpen}
      // Just under the ⋮ button.
      top={safeAreaInsets.top + 104}
      onWorksheet={openTabWorksheet}
      onClose={() => setMenuOpen(false)}
    />
    <WorksheetScreen
      visible={Boolean(worksheet)}
      words={worksheet?.words ?? []}
      language={targetLanguage}
      source={worksheet?.source}
      ownerId={activeOwnerId}
      onClose={() => setWorksheet(null)}
    />
    <UndoBar
      visible={undoCount > 0}
      note={lastMove ? `${t(stageLabelKeys[lastMove.key])} · ${lastMove.when}` : ''}
      onUndo={handleSwipeUndo}
      style={{ bottom: pillTabBarClearance, maxWidth: screenWidth - 40 }}
    />
    </View>
    </PageStack>
    </LearnThemeContext.Provider>
  );
};

const createStyles = (colors) => StyleSheet.create({
  screenWrap: {
    flex: 1,
  },
  mainTabsSticky: {
    backgroundColor: colors.bgPage,
    paddingBottom: 8,
  },
  // The tabs, then the ⋮ menu at the end of their row.
  mainTabsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  mainTabsGrow: {
    flex: 1,
    marginRight: -8,
  },
  moreButton: {
    width: 36,
    height: 40,
    marginRight: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sortRow: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: 20,
    marginTop: 4,
    marginBottom: 2,
  },
  sortChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.divider,
  },
  sortChipOn: {
    backgroundColor: colors.text,
    borderColor: colors.text,
  },
  sortChipText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 13,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  sortChipTextOn: {
    color: colors.bgPage,
  },
  swipeLegend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    height: 44,
    marginHorizontal: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.divider,
  },
  swipeLegendSide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  swipeLegendText: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 2,
  },
  sectionTitle: {
    flexShrink: 1,
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  sectionCount: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
    fontVariant: ['tabular-nums'],
  },
  stageCaptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.divider,
  },
  // Stack or one card at a time.
  viewToggle: {
    flexDirection: 'row',
    padding: 2,
    borderRadius: 9,
    backgroundColor: colors.surfaceMuted,
  },
  viewToggleIdle: {
    opacity: 0.35,
  },
  viewToggleButton: {
    width: VIEW_TOGGLE_WIDTH,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewToggleChip: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    left: 2,
    width: VIEW_TOGGLE_WIDTH,
    borderRadius: 7,
    backgroundColor: colors.segmentChip,
    shadowColor: '#1b1c1c',
    shadowOpacity: 0.08,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  stageCaption: {
    flex: 1,
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  emptyAction: {
    marginTop: 14,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  emptyActionText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 15,
    color: colors.text,
  },
  undoBar: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 22,
    paddingLeft: 18,
    paddingRight: 16,
    paddingVertical: 11,
    backgroundColor: colors.text,
    shadowColor: '#1b1c1c',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  undoNote: {
    flexShrink: 1,
    fontFamily: fontFamilies.sansRegular,
    fontSize: 14,
    color: colors.bgPage,
    opacity: 0.78,
  },
  undoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  undoText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 15,
    color: colors.bgPage,
  },
  content: {
    // At least the screen's height, so the goal calendar's backdrop (placed
    // against this container) reaches the bottom when the list is short.
    flexGrow: 1,
    paddingHorizontal: 0,
    paddingTop: 0,
    gap: 0,
  },
  summaryCard: {
    marginHorizontal: LEARN_SIDE_PADDING,
    marginTop: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 14,
  },
  summaryStats: {
    flexDirection: 'row',
  },
  summaryStat: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  summaryStatMiddle: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.divider,
  },
  summaryValue: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 24,
    lineHeight: 30,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  summaryLabel: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 12,
    lineHeight: 16,
    color: colors.textTertiary,
    textAlign: 'center',
  },
  summaryActions: {
    flexDirection: 'row',
    gap: 8,
  },
  reviewButton: {
    flex: 1.3,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    backgroundColor: colors.inkSlate,
  },
  // Disabled reads as a quiet muted block with muted text, never a faded
  // ink fill (that turned into a muddy grey block in dark mode).
  reviewButtonDisabled: {
    backgroundColor: colors.surfaceMuted,
  },
  reviewButtonText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 15,
    color: colors.white,
  },
  reviewButtonTextDisabled: {
    color: colors.textTertiary,
  },
  keepReadingButton: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  listenButton: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keepReadingText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 15,
    color: colors.text,
  },
  mainTabs: {
    flexDirection: 'row',
    marginHorizontal: LEARN_SIDE_PADDING,
    marginTop: 18,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    padding: SEGMENT_TRACK_PADDING,
  },
  mainTabIndicator: {
    position: 'absolute',
    top: SEGMENT_TRACK_PADDING,
    bottom: SEGMENT_TRACK_PADDING,
    left: SEGMENT_TRACK_PADDING,
    borderRadius: 9,
    backgroundColor: colors.segmentChip,
    shadowColor: '#1b1c1c',
    shadowOpacity: 0.08,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  mainTab: {
    flex: 1,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    paddingHorizontal: 6,
  },
  mainTabText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 14,
    color: colors.textMuted,
  },
  mainTabTextActive: {
    fontFamily: fontFamilies.sansSemiBold,
    color: colors.text,
  },
  mainTabCount: {
    color: colors.textTertiary,
  },
  filters: {
    marginHorizontal: LEARN_SIDE_PADDING,
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  filterChip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterIconChip: {
    width: 34,
    paddingHorizontal: 0,
  },
  filterChipActive: {
    borderColor: colors.inkSlate,
    backgroundColor: colors.inkSlate,
  },
  filterText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 13,
    color: colors.textSecondary,
  },
  filterTextActive: {
    fontFamily: fontFamilies.sansSemiBold,
    color: colors.white,
  },
  selectionBar: {
    marginHorizontal: LEARN_SIDE_PADDING,
    marginTop: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surface,
    paddingVertical: 6,
    paddingLeft: 6,
    paddingRight: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  selectionBarButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  selectionCount: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 14,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  // A compact secondary button.
  selectionDeleteButton: {
    height: 46,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  selectionDeleteText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 15,
    color: colors.text,
  },
  list: {
    marginTop: 6,
    marginHorizontal: 20,
  },
  wordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 84,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.divider,
    gap: 12,
  },
  wordRowQueue: {
    minHeight: 76,
  },
  wordRowPlaceholder: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  // Swipe rows run edge to edge so the colour behind them does too.
  wordRowSwipe: {
    marginHorizontal: 20,
  },
  wordRowLifted: {
    borderBottomColor: 'transparent',
  },
  wordRowPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  // Picking words: each row is a rounded box reaching a little past the
  // list's edges, so a highlighted one has room around its text and the
  // words stay where they were.
  wordRowSelectable: {
    marginHorizontal: -12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderBottomWidth: 0,
  },
  wordRowSelected: {
    backgroundColor: colors.surfaceMuted,
  },
  selectionCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  selectionCircleSelected: {
    borderColor: colors.inkSlate,
    backgroundColor: colors.inkSlate,
  },
  wordCopy: {
    flex: 1,
    minWidth: 0,
  },
  wordTitleLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    minWidth: 0,
    flexWrap: 'wrap',
  },
  wordText: {
    fontFamily: fontFamilies.krSerifMedium,
    fontSize: 21,
    lineHeight: 28,
    color: colors.text,
  },
  wordTextQueue: {
    fontSize: 19,
    lineHeight: 26,
  },
  wordHanja: {
    fontFamily: fontFamilies.krSerifRegular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textTertiary,
  },
  wordHanjaQueue: {
    fontSize: 13,
  },
  badge: {
    borderRadius: 5,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 11,
    lineHeight: 14,
    color: colors.textSecondary,
  },
  wordDefinition: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.text,
  },
  wordDefinitionQueue: {
    color: colors.textSecondary,
  },
  wordPinyin: {
    fontFamily: fontFamilies.sansSemiBold,
    color: colors.textSecondary,
  },
  wordDueText: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  wordDefinitionSlot: {
    justifyContent: 'center',
  },
  wordDefinitionCover: {
    position: 'absolute',
    left: 0,
    width: 64,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.divider,
  },
  wordMetaText: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  encounterSummary: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 6,
  },
  dotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  encounterDot: {
    borderWidth: 1,
  },
  encounterDotFilled: {
    backgroundColor: colors.text,
    borderColor: colors.text,
  },
  encounterDotEmpty: {
    backgroundColor: colors.transparent,
    borderColor: colors.textSubtle,
  },
  emptyState: {
    marginTop: 40,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontFamily: fontFamilies.displaySemiBold,
    fontSize: 21,
    lineHeight: 28,
    color: colors.text,
    textAlign: 'center',
  },
  emptyBody: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.textMuted,
    textAlign: 'center',
  },
  suggestedWrap: {
    paddingHorizontal: LEARN_SIDE_PADDING,
    paddingTop: 14,
    gap: 18,
  },
  suggestedLoading: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
  },
  candidateGroup: {
    gap: 8,
  },
  candidateGroupTitle: {
    paddingHorizontal: 4,
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  candidateGroupList: {
    gap: 8,
  },
  learnedHint: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textMuted,
    paddingHorizontal: 4,
    marginBottom: 4,
  },
  learnedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  learnedText: {
    flex: 1,
    gap: 3,
  },
  learnedWord: {
    fontFamily: fontFamilies.krSerifSemiBold,
    fontSize: 19,
    lineHeight: 26,
    color: colors.text,
  },
  learnedDef: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  learnedRestore: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  learnedRestoreText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 13,
    color: colors.textSecondary,
  },
  detailScreen: {
    flex: 1,
    backgroundColor: colors.bgPage,
  },
  detailHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    paddingHorizontal: 12,
    backgroundColor: colors.bgPage,
  },
  headerIconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailContent: {
    paddingTop: 6,
  },
  detailHero: {
    paddingHorizontal: 24,
    gap: 6,
  },
  // The word and its hanja share one baseline.
  detailWordLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    columnGap: 12,
    flexWrap: 'wrap',
  },
  detailWord: {
    fontFamily: fontFamilies.krSerifMedium,
    fontSize: 38,
    lineHeight: 48,
    color: colors.text,
  },
  detailHanjaChars: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
  },
  detailHanjaCharButton: {
    alignItems: 'center',
    paddingHorizontal: 1,
  },
  detailHanja: {
    fontFamily: fontFamilies.krSerifRegular,
    fontSize: 20,
    lineHeight: 26,
    color: colors.textSecondary,
  },
  detailHanjaActive: {
    color: colors.text,
  },
  dottedUnderline: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 1,
  },
  dottedUnderlineDot: {
    width: 2,
    height: 2,
    borderRadius: 1,
  },
  detailPronunciationRow: {
    marginTop: -6,
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 10,
  },
  detailSpeakButton: {
    width: 32,
    height: 26,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailSpeechUnavailable: {
    marginTop: 4,
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  detailPronunciation: {
    fontFamily: fontFamilies.sansRegular,
    fontStyle: 'italic',
    fontSize: 15,
    lineHeight: 22,
    color: colors.textTertiary,
  },
  definitionBlock: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  posBadge: {
    marginTop: 2,
    height: 22,
    justifyContent: 'center',
    borderRadius: 8,
    paddingHorizontal: 8,
    backgroundColor: colors.surfaceMuted,
  },
  posBadgeText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 12,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  detailDefinitionText: {
    flex: 1,
    minWidth: 0,
  },
  detailDefinition: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 19,
    lineHeight: 26,
    color: colors.text,
  },
  detailDefinitionFull: {
    marginTop: 6,
    fontFamily: fontFamilies.sans,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textMuted,
  },
  // Seen and Next review in one card, split by a hairline.
  detailStatsCard: {
    marginTop: 22,
    marginHorizontal: 24,
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surface,
  },
  detailStat: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  detailStatDivider: {
    width: 1,
    height: 40,
    backgroundColor: colors.divider,
  },
  detailStatLabel: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  detailStatValue: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 18,
    lineHeight: 24,
    color: colors.text,
  },
  detailSectionTitle: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  contextSection: {
    marginTop: 24,
    paddingHorizontal: 24,
    gap: 8,
  },
  contextItem: {
    gap: 6,
  },
  contextSentence: {
    fontFamily: fontFamilies.krSerifRegular,
    fontSize: 16,
    lineHeight: 27,
    color: colors.text,
  },
  contextSentenceMatch: {
    fontFamily: fontFamilies.krSerifSemiBold,
    textDecorationLine: 'underline',
    textDecorationColor: colors.text,
  },
  contextTranslation: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.textSecondary,
  },
  contextAttribution: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  emptyContext: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textMuted,
  },
  detailHanjaPanel: {
    marginHorizontal: 24,
    marginTop: 24,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surface,
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 6,
  },
  detailHanjaPanelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  detailHanjaCharBox: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailHanjaPanelCharacter: {
    fontFamily: fontFamilies.krSerifRegular,
    fontSize: 24,
    lineHeight: 32,
    color: colors.text,
  },
  detailHanjaPanelCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  detailHanjaReading: {
    fontFamily: fontFamilies.krSerifMedium,
    fontSize: 16,
    lineHeight: 22,
    color: colors.text,
  },
  detailHanjaMeaning: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  detailHanjaPanelNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  detailHanjaPanelCount: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
    textAlign: 'center',
  },
  hanjaPanelArrow: {
    width: 24,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hanjaPanelArrowDisabled: {
    opacity: 0.3,
  },
  detailHanjaDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.divider,
    marginTop: 14,
    marginBottom: 4,
  },
  hanjaPanelEmpty: {
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  hanjaPanelEmptyText: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
    textAlign: 'center',
  },
  detailHanjaRelatedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  // A row of a word and its meaning, before they come.
  detailHanjaRelatedPlaceholder: {
    height: 60,
    flexDirection: 'column',
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  detailHanjaRelatedCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  detailHanjaRelatedWord: {
    fontFamily: fontFamilies.krSerifRegular,
    fontSize: 15,
    lineHeight: 21,
    color: colors.text,
  },
  detailHanjaRelatedHanja: {
    fontFamily: fontFamilies.krSerifRegular,
    fontSize: 14,
    color: colors.textSecondary,
  },
  detailHanjaRelatedMeaning: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  knownPill: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  knownPillActive: {
    backgroundColor: colors.surfaceMuted,
    borderColor: colors.surfaceMuted,
  },
  knownPillText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 13,
    color: colors.text,
  },
  detailHanjaSeeMoreButton: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  detailHanjaSeeMoreText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 13,
    color: colors.textMuted,
  },
});

const defaultLearnStyles = createStyles(colors);

export default Learn;
