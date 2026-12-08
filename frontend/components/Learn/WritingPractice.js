import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  ToastAndroid,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';

import { normalizeBookLanguage } from '../../constants/languages';
import { useTranslation } from '../../hooks/useTranslation';
import { useNavigationButtonsInset } from '../../hooks/useNavigationButtonsInset';
import { stripStoredPlaceholder } from '../../i18n/userFacing';
import { formatNumber, getRuntimeChineseScript } from '../../services/interfaceLanguage';
import { playWordPronunciation } from '../../services/pronunciationAudio';
import { formatWordReading, getWordReading } from '../../services/wordReading';
import { savedWordMeaning } from '../../services/audioReview';
import { fontFamilies, useTheme } from '../../theme';
import { promptWorksheetExport } from './worksheetPrompt';

// Saved words one at a time, big enough to copy into a notebook (필사 /
// 받아쓰기): the word, how it is read, a listen button and the meaning.
// "Hide word" turns it into dictation: listen and read the meaning, write
// the word, then tap to check.

const ALL_BOOKS = '__all__';

const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

export const sourceKeyOf = (word) => (
  cleanText(word?.source_book_uri) || cleanText(word?.source_book_title) || ''
);

// The books (and songs) the words came from, most words first.
export const groupWordsBySource = (words, fallbackLabel) => {
  const groups = new Map();
  words.forEach((word) => {
    const key = sourceKeyOf(word);
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
      return;
    }
    groups.set(key, {
      key,
      label: stripStoredPlaceholder(word?.source_book_title) || (key && !key.includes('/') ? key : '') || fallbackLabel,
      count: 1,
    });
  });
  return [...groups.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
};

const byNewest = (a, b) => (
  new Date(b?.created_at ?? 0).getTime() - new Date(a?.created_at ?? 0).getTime()
);

const shuffled = (rows) => {
  const copy = [...rows];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
};

const wordFontFor = (language) => {
  if (language === 'ko') return fontFamilies.krSerifMedium;
  if (language === 'en') return fontFamilies.displayMedium;
  // Chinese: the phone's own CJK face, which has every simplified character.
  return undefined;
};

const WritingCard = ({ word, width, hidden, onReveal, onListen, styles, colors, t }) => {
  const language = normalizeBookLanguage(word.language ?? 'ko');
  const reading = formatWordReading(getWordReading(word), language);
  const length = Array.from(cleanText(word.word)).length;
  const wordSize = language === 'en'
    ? (length > 14 ? 40 : length > 9 ? 50 : 62)
    : (length > 6 ? 52 : length > 4 ? 64 : 84);

  return (
    <View style={[styles.cardPage, { width }]}>
      <ScrollView
        contentContainerStyle={styles.cardScroll}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hidden ? t('writing.tapToReveal') : word.word}
          disabled={!hidden}
          onPress={onReveal}
          style={styles.wordArea}
        >
          {hidden ? (
            <View style={styles.hiddenWord}>
              <Feather name="eye-off" size={22} color={colors.textMuted} />
              <Text style={styles.hiddenWordText}>{t('writing.tapToReveal')}</Text>
            </View>
          ) : (
            <>
              <Text
                selectable
                adjustsFontSizeToFit
                numberOfLines={2}
                style={[
                  styles.word,
                  { fontSize: wordSize, lineHeight: Math.round(wordSize * 1.25), fontFamily: wordFontFor(language) },
                ]}
              >
                {word.word}
              </Text>
              {reading ? <Text selectable style={styles.reading}>{reading}</Text> : null}
            </>
          )}
        </Pressable>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t('writing.listen')}
          onPress={onListen}
          activeOpacity={0.7}
          style={styles.listenButton}
        >
          <Feather name="volume-2" size={20} color={colors.text} />
          <Text style={styles.listenText}>{t('writing.listen')}</Text>
        </TouchableOpacity>

        <Text selectable style={styles.definition}>
          {savedWordMeaning(word) || t('learn.noDefinition')}
        </Text>
      </ScrollView>
    </View>
  );
};

const WritingPractice = ({ words = [], language, onClose }) => {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const navigationButtonsInset = useNavigationButtonsInset();
  const listRef = useRef(null);

  const [sourceKey, setSourceKey] = useState(ALL_BOOKS);
  const [hideWords, setHideWords] = useState(false);
  const [revealed, setRevealed] = useState(() => new Set());
  const [order, setOrder] = useState('newest');
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [index, setIndex] = useState(0);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose?.();
      return true;
    });
    return () => subscription.remove();
  }, [onClose]);

  const sources = useMemo(
    () => groupWordsBySource(words, t('learn.savedWord')),
    [t, words]
  );

  const deck = useMemo(() => {
    const filtered = sourceKey === ALL_BOOKS
      ? words
      : words.filter((word) => sourceKeyOf(word) === sourceKey);
    const sorted = [...filtered].sort(byNewest);
    return order === 'shuffled' ? shuffled(sorted) : sorted;
    // shuffleSeed: a new shuffle each time the button is pressed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, shuffleSeed, sourceKey, words]);

  const deckKey = `${sourceKey}|${order}|${shuffleSeed}`;
  useEffect(() => {
    setIndex(0);
    setRevealed(new Set());
    listRef.current?.scrollToOffset?.({ offset: 0, animated: false });
  }, [deckKey]);

  useEffect(() => {
    setRevealed(new Set());
  }, [hideWords]);

  // A filter whose words were all deleted falls back to every book.
  useEffect(() => {
    if (sourceKey !== ALL_BOOKS && !sources.some((source) => source.key === sourceKey)) {
      setSourceKey(ALL_BOOKS);
    }
  }, [sourceKey, sources]);

  const goTo = useCallback((next) => {
    if (next < 0 || next >= deck.length) {
      return;
    }
    listRef.current?.scrollToIndex?.({ index: next, animated: true });
    setIndex(next);
  }, [deck.length]);

  const handleListen = useCallback(async (word) => {
    try {
      const result = await playWordPronunciation({
        word: word.word,
        language: normalizeBookLanguage(word.language ?? language ?? 'ko'),
        script: getRuntimeChineseScript() === 'zh-Hant' ? 'traditional' : null,
      });
      if (result === 'unavailable') {
        if (Platform.OS === 'android') {
          ToastAndroid.show(t('read.listenUnavailable'), ToastAndroid.LONG);
        } else {
          Alert.alert(t('read.listenUnavailable'));
        }
      }
    } catch (error) {
      console.warn('[WritingPractice] Listen failed:', error?.message ?? error);
    }
  }, [language, t]);

  const handleExport = useCallback(() => {
    if (exporting) {
      return;
    }
    const source = sourceKey === ALL_BOOKS
      ? ''
      : sources.find((entry) => entry.key === sourceKey)?.label ?? '';
    promptWorksheetExport({
      words: deck,
      language,
      source,
      t,
      onBusy: setExporting,
    });
  }, [deck, exporting, language, sourceKey, sources, t]);

  const onMomentumScrollEnd = useCallback((event) => {
    const next = Math.round(event.nativeEvent.contentOffset.x / width);
    setIndex(Math.max(0, Math.min(deck.length - 1, next)));
  }, [deck.length, width]);

  const renderCard = useCallback(({ item }) => {
    const key = `${item.id ?? item.word}|${item.def ?? ''}`;
    return (
      <WritingCard
        word={item}
        width={width}
        hidden={hideWords && !revealed.has(key)}
        onReveal={() => setRevealed((current) => new Set(current).add(key))}
        onListen={() => handleListen(item)}
        styles={styles}
        colors={colors}
        t={t}
      />
    );
  }, [colors, handleListen, hideWords, revealed, styles, t, width]);

  const chips = [{ key: ALL_BOOKS, label: t('writing.allBooks'), count: words.length }, ...sources];

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t('learn.backToLearn')}
          onPress={onClose}
          style={styles.headerIconButton}
        >
          <Feather name="chevron-left" size={22} color={colors.inkSlate} />
        </TouchableOpacity>
        <Text numberOfLines={1} style={styles.headerTitle}>{t('writing.title')}</Text>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t('writing.printWorksheet')}
          onPress={handleExport}
          disabled={exporting || deck.length === 0}
          style={styles.headerIconButton}
        >
          {exporting
            ? <ActivityIndicator size="small" color={colors.inkSlate} />
            : <Feather name="printer" size={21} color={deck.length === 0 ? colors.textSubtle : colors.inkSlate} />}
        </TouchableOpacity>
      </View>

      {words.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{t('writing.empty')}</Text>
        </View>
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
            style={styles.chipsScroll}
          >
            {chips.map((chip) => {
              const active = chip.key === sourceKey;
              return (
                <TouchableOpacity
                  key={chip.key || 'saved'}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setSourceKey(chip.key)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text numberOfLines={1} style={[styles.chipText, active && styles.chipTextActive]}>
                    {chip.label}
                  </Text>
                  <Text style={[styles.chipCount, active && styles.chipTextActive]}>
                    {formatNumber(chip.count)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <FlatList
            ref={listRef}
            data={deck}
            keyExtractor={(item, itemIndex) => `${item.id ?? item.word}|${item.def ?? ''}|${itemIndex}`}
            renderItem={renderCard}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onMomentumScrollEnd}
            getItemLayout={(_, itemIndex) => ({ length: width, offset: width * itemIndex, index: itemIndex })}
            initialNumToRender={2}
            windowSize={5}
            style={styles.deck}
          />

          <View style={[styles.footer, { paddingBottom: 12 + navigationButtonsInset }]}>
            <View style={styles.footerTools}>
              <TouchableOpacity
                accessibilityRole="switch"
                accessibilityState={{ checked: hideWords }}
                onPress={() => setHideWords((current) => !current)}
                style={[styles.toolButton, hideWords && styles.toolButtonActive]}
              >
                <Feather name={hideWords ? 'eye-off' : 'eye'} size={16} color={hideWords ? colors.bgPage : colors.text} />
                <Text style={[styles.toolText, hideWords && styles.toolTextActive]}>{t('writing.hideWord')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ selected: order === 'shuffled' }}
                onPress={() => {
                  setOrder('shuffled');
                  setShuffleSeed((seed) => seed + 1);
                }}
                onLongPress={() => setOrder('newest')}
                style={[styles.toolButton, order === 'shuffled' && styles.toolButtonActive]}
              >
                <Feather name="shuffle" size={16} color={order === 'shuffled' ? colors.bgPage : colors.text} />
                <Text style={[styles.toolText, order === 'shuffled' && styles.toolTextActive]}>{t('writing.shuffle')}</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.pager}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('writing.previous')}
                disabled={index <= 0}
                onPress={() => goTo(index - 1)}
                style={styles.pagerButton}
              >
                <Feather name="chevron-left" size={26} color={index <= 0 ? colors.textSubtle : colors.text} />
              </TouchableOpacity>
              <Text style={styles.counter}>
                {t('writing.counter', { current: formatNumber(Math.min(index + 1, deck.length)), total: formatNumber(deck.length) })}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('writing.next')}
                disabled={index >= deck.length - 1}
                onPress={() => goTo(index + 1)}
                style={styles.pagerButton}
              >
                <Feather name="chevron-right" size={26} color={index >= deck.length - 1 ? colors.textSubtle : colors.text} />
              </TouchableOpacity>
            </View>
          </View>
        </>
      )}
    </SafeAreaView>
  );
};

const createStyles = (colors) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bgPage,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    paddingHorizontal: 12,
  },
  headerIconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 16,
    color: colors.text,
  },
  chipsScroll: {
    flexGrow: 0,
  },
  chips: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 220,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: {
    backgroundColor: colors.text,
    borderColor: colors.text,
  },
  chipText: {
    flexShrink: 1,
    fontFamily: fontFamilies.sansMedium,
    fontSize: 14,
    color: colors.text,
  },
  chipCount: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  chipTextActive: {
    color: colors.bgPage,
  },
  deck: {
    flex: 1,
  },
  cardPage: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  cardScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 24,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surface,
  },
  wordArea: {
    alignSelf: 'stretch',
    alignItems: 'center',
    minHeight: 150,
    justifyContent: 'center',
  },
  word: {
    textAlign: 'center',
    color: colors.text,
  },
  reading: {
    marginTop: 6,
    textAlign: 'center',
    fontFamily: fontFamilies.sansRegular,
    fontSize: 20,
    lineHeight: 26,
    color: colors.textTertiary,
  },
  hiddenWord: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 120,
    alignSelf: 'stretch',
    marginHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
  },
  hiddenWordText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 15,
    color: colors.textMuted,
  },
  listenButton: {
    marginTop: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgPage,
  },
  listenText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 15,
    color: colors.text,
  },
  definition: {
    marginTop: 22,
    textAlign: 'center',
    fontFamily: fontFamilies.sansMedium,
    fontSize: 19,
    lineHeight: 27,
    color: colors.text,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 6,
    gap: 6,
  },
  footerTools: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
  },
  toolButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  toolButtonActive: {
    backgroundColor: colors.text,
    borderColor: colors.text,
  },
  toolText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 14,
    color: colors.text,
  },
  toolTextActive: {
    color: colors.bgPage,
  },
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pagerButton: {
    width: 56,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counter: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 15,
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  emptyText: {
    textAlign: 'center',
    fontFamily: fontFamilies.sansRegular,
    fontSize: 16,
    lineHeight: 23,
    color: colors.textSecondary,
  },
});

export default WritingPractice;
