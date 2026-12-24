import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { normalizeBookLanguage } from '../../constants/languages';
import { useTranslation } from '../../hooks/useTranslation';
import { localizeApiError } from '../../i18n/contentStrings';
import { translateSentences } from '../../services/api/googleTranslate';
import {
  clearWordHook,
  findInTranslation,
  getStoredWordHooks,
  requestWordHook,
  splitOnMark,
} from '../../services/wordHooks';
import { fontFamilies, useTheme } from '../../theme';
import LoadingDots from '../shared/LoadingDots';
import Appear from '../ui/Appear';
import Placeholder from '../ui/Placeholder';
import { MOTION } from '../ui/motion';

// A saved word's hooks on its Learn page (services/wordHooks.js): the
// sentence it was first saved from with its translation, the word in red in
// both; then a memory trick and a breakdown of the word, made when asked for,
// kept until cleared, and (tricks) asked for again for a new one.

const TRICK_ICONS = { sound: 'volume-2', picture: 'image', story: 'book-open', link: 'link' };

const serifFor = (language) => (language === 'zh' ? undefined : fontFamilies.krSerifRegular);
const serifBoldFor = (language) => (language === 'zh' ? undefined : fontFamilies.krSerifSemiBold);

const Marked = ({ text, mark, style, markStyle, selectable = true }) => (
  <Text selectable={selectable} style={style}>
    {splitOnMark(text, mark).map((part, index) => (
      // eslint-disable-next-line react/no-array-index-key
      <Text key={index} style={part.mark ? markStyle : null}>{part.text}</Text>
    ))}
  </Text>
);

/**
 * The first sentence the word was saved from, its translation under it.
 * `fallbackMark` is where the page found the word itself, used until (or if)
 * the server marks it.
 */
export const FirstMetSentence = ({ word, sentence, fallbackMark = '', attribution = '' }) => {
  const { t, language: interfaceLanguage } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const language = normalizeBookLanguage(word?.language ?? 'ko');
  const [hook, setHook] = useState(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setHook(null);
    setFailed(false);
    if (!sentence || !word?.word) return undefined;
    (async () => {
      const stored = await getStoredWordHooks(word, { sentence });
      if (!active) return;
      if (stored.sentence) {
        setHook(stored.sentence);
        return;
      }
      setLoading(true);
      try {
        const made = await requestWordHook(word, 'sentence', { sentence });
        if (active) setHook(made);
      } catch (error) {
        console.warn('[WordHooks] sentence failed:', error?.message ?? error);
        // The plain sentence translator still gives the meaning; the word is
        // found in it from its own translation and its senses (not kept: the
        // server's marked one is asked for next time). The word as written in
        // the sentence goes along in the same request.
        try {
          const texts = fallbackMark && fallbackMark !== sentence ? [sentence, fallbackMark] : [sentence];
          const [translation, wordTranslation] = await translateSentences({ texts, source: language, target: interfaceLanguage });
          if (!active) return;
          if (translation) setHook({ translation, word_in_sentence: '', word_in_translation: '', word_gloss: wordTranslation || '' });
          else setFailed(true);
        } catch {
          if (active) setFailed(true);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentence, word?.word, word?.def, word?.language, interfaceLanguage]);

  const translationMark = useMemo(() => (
    hook?.word_in_translation
    || findInTranslation(hook?.translation, [hook?.word_gloss, word?.def], interfaceLanguage)
  ), [hook, word?.def, interfaceLanguage]);

  if (!sentence) return null;
  return (
    <View style={styles.firstMet} testID="learn-first-met">
      <Text style={styles.sectionTitle}>{t('learn.hooks.firstMet')}</Text>
      <Marked
        text={sentence}
        mark={hook?.word_in_sentence || fallbackMark}
        style={[styles.firstSentence, { fontFamily: serifFor(language) }]}
        markStyle={[styles.mark, { fontFamily: serifBoldFor(language) }]}
      />
      {hook?.translation ? (
        <Appear key={hook.translation}>
          <Marked
            text={hook.translation}
            mark={translationMark}
            style={styles.firstTranslation}
            markStyle={styles.markSans}
          />
        </Appear>
      ) : loading ? (
        <Appear
          delay={MOTION.quick}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t('common.loading')}
          style={styles.translationPlaceholder}
        >
          <Placeholder colors={colors} width="68%" height={13} />
        </Appear>
      ) : failed ? (
        <Text style={styles.quiet}>{t('learn.hooks.translationUnavailable')}</Text>
      ) : null}
      {attribution ? <Text style={styles.attribution}>{attribution}</Text> : null}
    </View>
  );
};

const HookCard = ({ title, icon, onAnother, onClear, children, styles, colors, t, busy }) => (
  <Appear style={styles.card}>
    <View style={styles.cardHeader}>
      <Feather name={icon} size={15} color={colors.textSecondary} />
      <Text style={styles.cardTitle}>{title}</Text>
      {onAnother ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('learn.hooks.another')}
          onPress={onAnother}
          disabled={busy}
          hitSlop={8}
          style={styles.cardIcon}
          testID="learn-hook-another"
        >
          {busy
            ? <LoadingDots size={4} gap={3} color={colors.textTertiary} accessibilityLabel={t('common.loading')} />
            : <Feather name="refresh-cw" size={16} color={colors.textSecondary} />}
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('learn.hooks.clear')}
        onPress={onClear}
        hitSlop={8}
        style={styles.cardIcon}
        testID="learn-hook-clear"
      >
        <Feather name="x" size={17} color={colors.textSecondary} />
      </Pressable>
    </View>
    {children}
  </Appear>
);

/** The memory-trick and breakdown buttons, and their cards once made. */
export const WordHookTools = ({ word, sentence = '' }) => {
  const { t, language: interfaceLanguage } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const language = normalizeBookLanguage(word?.language ?? 'ko');
  const [hooks, setHooks] = useState({ trick: null, breakdown: null });
  const [busy, setBusy] = useState({ trick: false, breakdown: false });
  const [errors, setErrors] = useState({ trick: '', breakdown: '' });
  const wordRef = useRef(word);
  wordRef.current = word;

  useEffect(() => {
    let active = true;
    setHooks({ trick: null, breakdown: null });
    setErrors({ trick: '', breakdown: '' });
    if (!word?.word) return undefined;
    getStoredWordHooks(word).then((stored) => {
      if (active) setHooks({ trick: stored.trick, breakdown: stored.breakdown });
    }).catch(() => {});
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word?.word, word?.def, word?.language, interfaceLanguage]);

  const ask = useCallback(async (kind, another = false) => {
    const asked = wordRef.current;
    setBusy((current) => ({ ...current, [kind]: true }));
    setErrors((current) => ({ ...current, [kind]: '' }));
    try {
      const hook = await requestWordHook(asked, kind, { sentence, another });
      if (wordRef.current === asked) setHooks((current) => ({ ...current, [kind]: hook }));
    } catch (error) {
      if (wordRef.current === asked) {
        setErrors((current) => ({ ...current, [kind]: localizeApiError(error, interfaceLanguage) }));
      }
    } finally {
      setBusy((current) => ({ ...current, [kind]: false }));
    }
  }, [interfaceLanguage, sentence]);

  const clear = useCallback((kind) => {
    setHooks((current) => ({ ...current, [kind]: null }));
    clearWordHook(wordRef.current, kind).catch(() => {});
  }, []);

  const buttons = [
    { kind: 'trick', icon: 'zap', label: t('learn.hooks.makeTrick') },
    { kind: 'breakdown', icon: 'layers', label: t('learn.hooks.makeBreakdown') },
  ].filter(({ kind }) => !hooks[kind]);

  return (
    <View style={styles.tools}>
      <Text style={styles.sectionTitle}>{t('learn.hooks.title')}</Text>

      {hooks.trick ? (
        <HookCard
          title={t('learn.hooks.trickTitle')}
          icon="zap"
          onAnother={() => ask('trick', true)}
          onClear={() => clear('trick')}
          busy={busy.trick}
          styles={styles}
          colors={colors}
          t={t}
        >
          {(hooks.trick.tricks || []).map((trick, index) => (
            // eslint-disable-next-line react/no-array-index-key
            <Appear key={`${index}-${trick.text}`} style={styles.trickRow}>
              <Feather name={TRICK_ICONS[trick.type] || 'star'} size={14} color={colors.textTertiary} style={styles.trickIcon} />
              <View style={styles.trickCopy}>
                <Text style={styles.trickType}>{t(`learn.hooks.type.${trick.type}`)}</Text>
                <Text selectable style={styles.trickText}>{trick.text}</Text>
              </View>
            </Appear>
          ))}
        </HookCard>
      ) : null}

      {hooks.breakdown ? (
        <HookCard
          title={t('learn.hooks.breakdownTitle')}
          icon="layers"
          onClear={() => clear('breakdown')}
          styles={styles}
          colors={colors}
          t={t}
        >
          {hooks.breakdown.summary ? (
            <Text selectable style={styles.breakdownSummary}>{hooks.breakdown.summary}</Text>
          ) : null}
          {(hooks.breakdown.parts || []).map((part, index) => (
            // eslint-disable-next-line react/no-array-index-key
            <View key={index} style={styles.partRow}>
              <Text style={[styles.partPiece, { fontFamily: serifBoldFor(language) }]}>{part.piece}</Text>
              <View style={styles.partCopy}>
                {part.label ? <Text style={styles.partLabel}>{part.label}</Text> : null}
                <Text selectable style={styles.partMeaning}>{part.meaning}</Text>
              </View>
            </View>
          ))}
          {(hooks.breakdown.related || []).length > 0 ? (
            <View style={styles.related}>
              <Text style={styles.relatedTitle}>{t('learn.hooks.related')}</Text>
              {hooks.breakdown.related.map((item) => (
                <Text key={item.word} selectable style={styles.relatedItem}>
                  <Text style={[styles.relatedWord, { fontFamily: serifBoldFor(language) }]}>{item.word}</Text>
                  {item.reading && item.reading !== item.word ? <Text style={styles.relatedReading}>{`  ${item.reading}`}</Text> : null}
                  {`  ${item.meaning}`}
                </Text>
              ))}
            </View>
          ) : null}
        </HookCard>
      ) : null}

      {buttons.length > 0 ? (
        <View style={styles.buttonRow}>
          {buttons.map(({ kind, icon, label }) => (
            <Pressable
              key={kind}
              accessibilityRole="button"
              onPress={() => ask(kind)}
              disabled={busy[kind]}
              style={({ pressed }) => [styles.toolButton, pressed && styles.toolButtonPressed]}
              testID={`learn-hook-${kind}`}
            >
              {busy[kind]
                ? <LoadingDots size={3} gap={3} color={colors.text} accessibilityLabel={t('common.loading')} />
                : <Feather name={icon} size={15} color={colors.text} />}
              <Text style={styles.toolButtonText}>{label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {['trick', 'breakdown'].map((kind) => (errors[kind] ? (
        <Appear key={kind}><Text style={styles.error}>{errors[kind]}</Text></Appear>
      ) : null))}
    </View>
  );
};

const createStyles = (colors) => StyleSheet.create({
  sectionTitle: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  firstMet: {
    marginTop: 24,
    paddingHorizontal: 24,
    gap: 8,
  },
  firstSentence: {
    fontSize: 17,
    lineHeight: 28,
    color: colors.text,
  },
  mark: {
    color: colors.danger,
  },
  markSans: {
    color: colors.danger,
    fontFamily: fontFamilies.sansSemiBold,
  },
  firstTranslation: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.textSecondary,
  },
  // One line of the translation it stands for.
  translationPlaceholder: {
    height: 22,
    justifyContent: 'center',
  },
  quiet: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  attribution: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textTertiary,
  },
  tools: {
    marginTop: 24,
    paddingHorizontal: 24,
    gap: 10,
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  toolButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    height: 38,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.textTertiary,
  },
  toolButtonPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  toolButtonText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 14,
    lineHeight: 18,
    color: colors.text,
  },
  card: {
    borderRadius: 14,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 14,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  cardIcon: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trickRow: {
    flexDirection: 'row',
    gap: 10,
  },
  trickIcon: {
    marginTop: 3,
  },
  trickCopy: {
    flex: 1,
    gap: 2,
  },
  trickType: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.textTertiary,
  },
  trickText: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.text,
  },
  breakdownSummary: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.text,
  },
  partRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  partPiece: {
    minWidth: 34,
    fontSize: 22,
    lineHeight: 28,
    color: colors.text,
  },
  partCopy: {
    flex: 1,
    gap: 1,
    paddingTop: 2,
  },
  partLabel: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.textTertiary,
  },
  partMeaning: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.text,
  },
  related: {
    gap: 4,
    paddingTop: 2,
  },
  relatedTitle: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.textTertiary,
  },
  relatedItem: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.textSecondary,
  },
  relatedWord: {
    fontSize: 15,
    color: colors.text,
  },
  relatedReading: {
    color: colors.textTertiary,
  },
  error: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.danger,
  },
});
