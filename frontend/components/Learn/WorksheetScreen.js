import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  ToastAndroid,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { normalizeBookLanguage } from '../../constants/languages';
import { useTranslation } from '../../hooks/useTranslation';
import {
  DEFAULT_WORKSHEET_SIZE,
  WORKSHEET_FORMATS,
  WORKSHEET_PAGE,
  WORKSHEET_SIZES,
  resolveWorksheetFormat,
  resolveWorksheetSize,
} from '../../services/worksheet';
import { printWorksheet, saveWorksheetPdf, worksheetHtmlFor } from '../../services/worksheetExport';
import { getExampleSentences } from '../../services/exampleSentences';
import { fontFamilies, useTheme } from '../../theme';

// A worksheet of saved words, seen before it is printed: the page as it will
// print, with the paper (when the language has more than one), the size of
// the cells or lines, then Print (the system dialog) or Save PDF (a file in
// Downloads on Android, the share sheet's Save to Files on iOS). The last
// paper and size are kept per language.

const OPTIONS_KEY = '@learn/worksheet-options';

const FORMAT_LABEL_KEYS = {
  tian: 'writing.formatTian',
  mi: 'writing.formatMi',
  squares: 'writing.formatSquares',
  fourLine: 'writing.formatFourLine',
  ruled: 'writing.formatRuled',
};
const SIZE_LABEL_KEYS = {
  small: 'worksheet.sizeSmall',
  medium: 'worksheet.sizeMedium',
  large: 'worksheet.sizeLarge',
};

// One A4 page wide is this many CSS pixels (96 per inch).
const PAGE_WIDTH_PX = (WORKSHEET_PAGE.widthMm / 25.4) * 96;

// The printed page shown on a grey desk, scaled to the phone's width.
export const previewHtml = (html, zoom) => html.replace(
  '</head>',
  `<style>
  html { background: #e6e6ea; }
  body { zoom: ${zoom}; background: #fff; margin: 16px auto; padding: ${WORKSHEET_PAGE.marginMm}mm;
         width: ${WORKSHEET_PAGE.widthMm}mm; box-shadow: 0 1px 6px rgba(0,0,0,0.18); }
</style>
</head>`
);

export const worksheetLabels = ({ t, language, count, source }) => ({
  title: t('writing.title'),
  subtitle: [
    t(`language.${normalizeBookLanguage(language ?? 'ko')}`),
    source,
    t('writing.worksheetCount', { count }),
  ].filter(Boolean).join(' · '),
  name: t('writing.worksheetName'),
  date: t('writing.worksheetDate'),
});

const Choice = ({ label, selected, onPress, styles }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityState={{ selected }}
    onPress={onPress}
    style={[styles.choice, selected && styles.choiceSelected]}
  >
    <Text numberOfLines={1} style={[styles.choiceText, selected && styles.choiceTextSelected]}>{label}</Text>
  </Pressable>
);

const WorksheetScreen = ({ visible, words = [], language, source, ownerId, onClose }) => {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const lang = normalizeBookLanguage(language ?? 'ko');
  const formats = WORKSHEET_FORMATS[lang] ?? [];
  const [format, setFormat] = useState(() => resolveWorksheetFormat(lang));
  const [size, setSize] = useState(DEFAULT_WORKSHEET_SIZE);
  const [busy, setBusy] = useState(null); // 'print' | 'save'
  // An example sentence per word, with room to copy it out.
  const [withExamples, setWithExamples] = useState(false);
  const [examples, setExamples] = useState(null);
  const [examplesLoading, setExamplesLoading] = useState(false);

  // The last paper and size for this language.
  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    AsyncStorage.getItem(OPTIONS_KEY)
      .then((raw) => {
        if (!active) return;
        const saved = JSON.parse(raw || '{}')?.[lang] ?? {};
        setFormat(resolveWorksheetFormat(lang, saved.format));
        setSize(resolveWorksheetSize(saved.size));
        setWithExamples(saved.examples === true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [lang, visible]);

  const remember = useCallback((patch) => {
    AsyncStorage.getItem(OPTIONS_KEY)
      .then((raw) => {
        const all = JSON.parse(raw || '{}') || {};
        all[lang] = { ...(all[lang] ?? {}), ...patch };
        return AsyncStorage.setItem(OPTIONS_KEY, JSON.stringify(all));
      })
      .catch(() => {});
  }, [lang]);

  // The sentences, once per opening (the phone keeps them, so a second time
  // is quick).
  useEffect(() => {
    if (!visible || !withExamples || words.length === 0) return undefined;
    let active = true;
    setExamplesLoading(true);
    getExampleSentences(words, { language: lang, ownerId })
      .then((found) => {
        if (active) setExamples(found);
      })
      .catch((error) => console.warn('[worksheet] examples failed:', error?.message ?? error))
      .finally(() => {
        if (active) setExamplesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lang, ownerId, visible, withExamples, words]);

  const html = useMemo(() => worksheetHtmlFor({
    words,
    language: lang,
    format,
    size,
    examples: withExamples ? examples : null,
    labels: worksheetLabels({ t, language: lang, count: words.length, source }),
  }), [examples, format, lang, size, source, t, withExamples, words]);
  const zoom = Math.round(((width - 24) / PAGE_WIDTH_PX) * 1000) / 1000;
  const preview = useMemo(() => ({ html: previewHtml(html, zoom) }), [html, zoom]);

  const handlePrint = useCallback(async () => {
    if (busy) return;
    setBusy('print');
    try {
      await printWorksheet(html);
    } catch (error) {
      console.warn('[worksheet] Print failed:', error?.message ?? error);
      Alert.alert(t('writing.printWorksheet'), t('writing.exportFailed'));
    } finally {
      setBusy(null);
    }
  }, [busy, html, t]);

  const handleSave = useCallback(async () => {
    if (busy) return;
    setBusy('save');
    try {
      const result = await saveWorksheetPdf({ html, language: lang, dialogTitle: t('worksheet.savePdf') });
      if (result.status === 'saved') {
        const message = t('worksheet.saved', { name: result.name });
        if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.LONG);
        else Alert.alert(t('worksheet.savePdf'), message);
      } else if (result.status === 'unavailable') {
        Alert.alert(t('worksheet.savePdf'), t('writing.worksheetSaved'));
      }
    } catch (error) {
      console.warn('[worksheet] Save failed:', error?.message ?? error);
      Alert.alert(t('worksheet.savePdf'), t('writing.exportFailed'));
    } finally {
      setBusy(null);
    }
  }, [busy, html, lang, t]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
            onPress={onClose}
            style={styles.iconButton}
          >
            <Feather name="x" size={22} color={colors.text} />
          </TouchableOpacity>
          <View style={styles.headerText}>
            <Text style={styles.title} numberOfLines={1}>{t('writing.printWorksheet')}</Text>
            <Text style={styles.subtitle} numberOfLines={1}>{t('writing.worksheetCount', { count: words.length })}</Text>
          </View>
        </View>

        <WebView
          source={preview}
          style={styles.preview}
          originWhitelist={['*']}
          javaScriptEnabled={false}
          scalesPageToFit={false}
          setBuiltInZoomControls={false}
        />

        <View style={[styles.panel, { paddingBottom: insets.bottom + 12 }]}>
          {formats.length > 1 ? (
            <View style={styles.optionRow}>
              <Text style={styles.optionLabel}>{t('worksheet.paper')}</Text>
              <View style={styles.choices}>
                {formats.map((option) => (
                  <Choice
                    key={option}
                    label={t(FORMAT_LABEL_KEYS[option])}
                    selected={format === option}
                    onPress={() => {
                      setFormat(option);
                      remember({ format: option });
                    }}
                    styles={styles}
                  />
                ))}
              </View>
            </View>
          ) : null}
          <View style={styles.optionRow}>
            <Text style={styles.optionLabel}>{t('worksheet.size')}</Text>
            <View style={styles.choices}>
              {WORKSHEET_SIZES.map((option) => (
                <Choice
                  key={option}
                  label={t(SIZE_LABEL_KEYS[option])}
                  selected={size === option}
                  onPress={() => {
                    setSize(option);
                    remember({ size: option });
                  }}
                  styles={styles}
                />
              ))}
            </View>
          </View>
          <View style={styles.optionRow}>
            <Text style={styles.optionLabel}>{t('worksheet.example')}</Text>
            <View style={styles.choices}>
              {[false, true].map((option) => (
                <Choice
                  key={String(option)}
                  label={option ? t('worksheet.exampleOn') : t('worksheet.exampleOff')}
                  selected={withExamples === option}
                  onPress={() => {
                    setWithExamples(option);
                    remember({ examples: option });
                  }}
                  styles={styles}
                />
              ))}
            </View>
            {examplesLoading ? <ActivityIndicator size="small" color={colors.textMuted} /> : null}
          </View>
          <View style={styles.actions}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('worksheet.print')}
              disabled={Boolean(busy) || words.length === 0 || examplesLoading}
              onPress={handlePrint}
              style={[styles.action, styles.actionSecondary]}
              activeOpacity={0.85}
            >
              {busy === 'print' ? <ActivityIndicator size="small" color={colors.text} /> : <Feather name="printer" size={17} color={colors.text} />}
              <Text style={styles.actionSecondaryText}>{t('worksheet.print')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('worksheet.savePdf')}
              disabled={Boolean(busy) || words.length === 0 || examplesLoading}
              onPress={handleSave}
              style={[styles.action, styles.actionPrimary]}
              activeOpacity={0.85}
            >
              {busy === 'save' ? <ActivityIndicator size="small" color={colors.bgPage} /> : <Feather name="download" size={17} color={colors.bgPage} />}
              <Text style={styles.actionPrimaryText}>{t('worksheet.savePdf')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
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
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 17,
    color: colors.text,
  },
  subtitle: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 12.5,
    color: colors.textMuted,
  },
  preview: {
    flex: 1,
    backgroundColor: '#e6e6ea',
  },
  panel: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
    backgroundColor: colors.bgPage,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  optionLabel: {
    width: 64,
    fontFamily: fontFamilies.sansMedium,
    fontSize: 13.5,
    color: colors.textSecondary,
  },
  choices: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
  },
  choice: {
    flex: 1,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  choiceSelected: {
    borderColor: colors.text,
    backgroundColor: colors.text,
  },
  choiceText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 13,
    color: colors.textSecondary,
  },
  choiceTextSelected: {
    color: colors.bgPage,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  action: {
    flex: 1,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
  },
  actionSecondary: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  actionSecondaryText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 15,
    color: colors.text,
  },
  actionPrimary: {
    backgroundColor: colors.text,
  },
  actionPrimaryText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 15,
    color: colors.bgPage,
  },
});

export default WorksheetScreen;
