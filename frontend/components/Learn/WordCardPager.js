import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  ToastAndroid,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';

import { normalizeBookLanguage } from '../../constants/languages';
import { savedWordMeaning } from '../../services/audioReview';
import { getRuntimeChineseScript } from '../../services/interfaceLanguage';
import { playWordPronunciation } from '../../services/pronunciationAudio';
import { formatWordReading, getWordReading } from '../../services/wordReading';
import { tapSelect } from '../../services/haptics';
import { exampleWordKey } from '../../services/exampleWordKey';
import { fontFamilies, useTheme } from '../../theme';

// The Learning and Long-term tabs, one word at a time: the same cards as the
// stack, on a vertical wheel. Swiping up or down moves one card; the card in
// the middle is in focus, its word grows to full size and its reading, a
// listen button and its meaning show. The cards above and below peek in,
// small and faded. Big enough to copy into a notebook (필사), and with
// `hideWords` it is dictation (받아쓰기): listen, read the meaning, write the
// word, then tap to check.
//
// The ref takes scrollToIndex(index, animated) for the timeline scrubber.

// The focused card's share of the pager's height; the rest is the two peeks.
const FOCUS_SHARE = 0.44;
// Cards further than this from the one in focus are drawn as empty space:
// the list can run to hundreds of words.
const RENDER_WINDOW = 6;
const PEEK_SCALE = 0.58;
const PEEK_OPACITY = 0.32;

const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

const wordFontFor = (language) => {
  if (language === 'ko') return fontFamilies.krSerifMedium;
  if (language === 'en') return fontFamilies.displayMedium;
  // Chinese: the phone's own CJK face, which has every simplified character.
  return undefined;
};

// The focused word's size: as large as fits, smaller for long words.
export const focusedWordSize = (word, language) => {
  const length = Array.from(cleanText(word)).length;
  if (language === 'en') return length > 14 ? 36 : length > 9 ? 46 : 56;
  return length > 6 ? 46 : length > 4 ? 56 : 72;
};

export const pagerMetrics = (height) => {
  const itemHeight = Math.max(160, Math.round(height * FOCUS_SHARE));
  return { itemHeight, inset: Math.max(0, Math.round((height - itemHeight) / 2)) };
};

const WordCard = React.memo(({
  item,
  index,
  itemHeight,
  scrollY,
  focused,
  hidden,
  revealed,
  example,
  onReveal,
  onListen,
  onOpen,
  styles,
  colors,
  labels,
}) => {
  const { word } = item;
  const language = normalizeBookLanguage(word.language ?? 'ko');
  const reading = formatWordReading(getWordReading(word), language);
  const meaning = savedWordMeaning(word);
  const wordSize = focusedWordSize(word.word, language);
  const inputRange = [(index - 1) * itemHeight, index * itemHeight, (index + 1) * itemHeight];
  const scale = scrollY.interpolate({ inputRange, outputRange: [PEEK_SCALE, 1, PEEK_SCALE], extrapolate: 'clamp' });
  const opacity = scrollY.interpolate({ inputRange, outputRange: [PEEK_OPACITY, 1, PEEK_OPACITY], extrapolate: 'clamp' });
  const showWord = !hidden || revealed;

  return (
    <Animated.View style={[styles.card, { height: itemHeight, opacity }]}>
      <Animated.View style={[styles.wordWrap, { transform: [{ scale }] }]}>
        {showWord ? (
          <Text
            numberOfLines={2}
            adjustsFontSizeToFit
            style={[styles.word, { fontSize: wordSize, lineHeight: Math.round(wordSize * 1.25), fontFamily: wordFontFor(language) }]}
          >
            {word.word}
          </Text>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={labels.tapToReveal}
            disabled={!focused}
            onPress={onReveal}
            style={styles.hiddenWord}
          >
            <Feather name="eye-off" size={22} color={colors.textMuted} />
            {focused ? <Text style={styles.hiddenWordText}>{labels.tapToReveal}</Text> : null}
          </Pressable>
        )}
      </Animated.View>

      {focused ? (
        <View style={styles.details}>
          <View style={styles.readingRow}>
            {reading && showWord ? <Text style={styles.reading}>{reading}</Text> : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={labels.listen}
              onPress={() => onListen(word)}
              hitSlop={10}
              style={styles.listenButton}
            >
              <Feather name="volume-2" size={18} color={colors.text} />
            </Pressable>
          </View>
          <Text numberOfLines={3} style={styles.meaning}>{meaning || labels.noDefinition}</Text>
          {example?.sentence ? (
            // A short sentence with the word in it (written for the reader's
            // level), or the clause of the book it was saved from.
            <View style={styles.example}>
              <Text style={[styles.exampleSentence, { fontFamily: wordFontFor(language) }]}>
                {showWord ? example.sentence : example.sentence.split(word.word).join('＿＿')}
              </Text>
              <Text style={styles.exampleTranslation}>{example.translation || labels.fromBook}</Text>
            </View>
          ) : null}
          <View style={styles.footer}>
            <Text numberOfLines={1} style={styles.meta}>
              {[item.whenLabel, item.metaLabel].filter(Boolean).join(' · ')}
            </Text>
            <Pressable
              onPress={() => onOpen(word)}
              accessibilityRole="button"
              accessibilityLabel={item.openLabel}
              hitSlop={12}
              style={styles.openButton}
            >
              <Feather name="arrow-up-right" size={17} color={colors.text} />
            </Pressable>
          </View>
        </View>
      ) : null}
    </Animated.View>
  );
});

const WordCardPager = forwardRef(({
  items,
  height,
  hideWords = false,
  examples = null,
  onOpen,
  onIndexChange,
  labels,
}, ref) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { itemHeight, inset } = pagerMetrics(height);
  const scrollY = useRef(new Animated.Value(0)).current;
  const listRef = useRef(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const focusIndexRef = useRef(0);
  // Words shown in dictation: revealed one by one, hidden again on the next.
  const [revealedKey, setRevealedKey] = useState(null);

  useImperativeHandle(ref, () => ({
    scrollToIndex: (index, animated = false) => {
      const clamped = Math.max(0, Math.min(items.length - 1, index));
      listRef.current?.scrollTo({ y: clamped * itemHeight, animated });
    },
  }), [itemHeight, items.length]);

  // The focus follows the wheel as it turns, with a light tick per card.
  useEffect(() => {
    const id = scrollY.addListener(({ value }) => {
      const next = Math.max(0, Math.min(items.length - 1, Math.round(value / itemHeight)));
      if (next !== focusIndexRef.current) {
        focusIndexRef.current = next;
        setFocusIndex(next);
        setRevealedKey(null);
        tapSelect();
        onIndexChange?.(next);
      }
    });
    return () => scrollY.removeListener(id);
  }, [itemHeight, items.length, onIndexChange, scrollY]);

  // A shorter list (a word moved on) keeps the focus on a card that exists.
  useEffect(() => {
    if (focusIndexRef.current > items.length - 1) {
      const last = Math.max(0, items.length - 1);
      focusIndexRef.current = last;
      setFocusIndex(last);
      listRef.current?.scrollTo({ y: last * itemHeight, animated: false });
    }
  }, [itemHeight, items.length]);

  const handleListen = useCallback(async (word) => {
    try {
      const result = await playWordPronunciation({
        word: word.word,
        language: normalizeBookLanguage(word.language ?? 'ko'),
        script: getRuntimeChineseScript() === 'zh-Hant' ? 'traditional' : null,
      });
      if (result === 'unavailable') {
        if (Platform.OS === 'android') {
          ToastAndroid.show(labels.listenUnavailable, ToastAndroid.LONG);
        } else {
          Alert.alert(labels.listenUnavailable);
        }
      }
    } catch (error) {
      console.warn('[WordCardPager] Listen failed:', error?.message ?? error);
    }
  }, [labels.listenUnavailable]);

  const renderItem = useCallback(({ item, index }) => (Math.abs(index - focusIndex) > RENDER_WINDOW ? (
    <View key={item.key} style={{ height: itemHeight }} />
  ) : (
    <WordCard
      key={item.key}
      item={item}
      index={index}
      itemHeight={itemHeight}
      scrollY={scrollY}
      focused={index === focusIndex}
      hidden={hideWords}
      revealed={revealedKey === item.key}
      example={examples?.get(exampleWordKey(item.word)) ?? null}
      onReveal={() => setRevealedKey(item.key)}
      onListen={handleListen}
      onOpen={onOpen}
      styles={styles}
      colors={colors}
      labels={labels}
    />
  )), [colors, examples, focusIndex, handleListen, hideWords, itemHeight, labels, onOpen, revealedKey, scrollY, styles]);

  return (
    <View style={[styles.frame, { height }]}>
      {/* A ScrollView, not a list: it sits inside Learn's own scrolling page
          (whose scrolling is off while the cards show). */}
      <Animated.ScrollView
        ref={listRef}
        contentContainerStyle={{ paddingTop: inset, paddingBottom: inset }}
        snapToInterval={itemHeight}
        decelerationRate="fast"
        disableIntervalMomentum
        showsVerticalScrollIndicator={false}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
        nestedScrollEnabled
      >
        {items.map((item, index) => renderItem({ item, index }))}
      </Animated.ScrollView>
    </View>
  );
});
WordCardPager.displayName = 'WordCardPager';

const createStyles = (colors) => StyleSheet.create({
  frame: {
    overflow: 'hidden',
  },
  card: {
    marginHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  wordWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 72,
  },
  word: {
    color: colors.text,
    textAlign: 'center',
  },
  hiddenWord: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 24,
  },
  hiddenWordText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 14,
    color: colors.textMuted,
  },
  details: {
    alignSelf: 'stretch',
    alignItems: 'center',
    marginTop: 10,
    gap: 8,
  },
  readingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  reading: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 17,
    color: colors.textSecondary,
  },
  listenButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  meaning: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 19,
    lineHeight: 26,
    color: colors.text,
    textAlign: 'center',
  },
  example: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
  },
  exampleSentence: {
    fontSize: 16,
    lineHeight: 23,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  exampleTranslation: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.textMuted,
    textAlign: 'center',
  },
  footer: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 2,
  },
  meta: {
    flexShrink: 1,
    fontFamily: fontFamilies.sansRegular,
    fontSize: 12.5,
    color: colors.textMuted,
  },
  openButton: {
    padding: 2,
  },
});

export default WordCardPager;
