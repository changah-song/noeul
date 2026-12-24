import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  StyleSheet,
  Text,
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
import { showDialog } from '../../services/dialog';
import { showMessage } from '../../services/messageBar';
import { fontFamilies, useTheme } from '../../theme';
import { SegmentedControl, createReaderSettingsControlStyles } from '../Read/ReaderSettingsControls';
import LoadingDots from '../shared/LoadingDots';
import DialogHost from '../ui/DialogHost';
import FullScreenModal from '../ui/FullScreenModal';
import MessageBarHost from '../ui/MessageBar';
import { MOTION } from '../ui/motion';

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

// The page is held back until it is drawn, so the desk never flashes; shown
// anyway if the phone doesn't say so.
const PREVIEW_WAIT_MS = 1500;

const NO_WORDS = [];

const WorksheetScreen = ({ visible, words: givenWords = NO_WORDS, language, source: givenSource, ownerId, onClose }) => {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const controlStyles = useMemo(() => {
    const control = createReaderSettingsControlStyles(colors);
    return { ...control, segment: [control.segment, styles.choice] };
  }, [colors, styles]);
  // The sheet keeps its words while it slides away.
  const lastRef = useRef({ words: givenWords, source: givenSource });
  if (visible) lastRef.current = { words: givenWords, source: givenSource };
  const { words, source } = lastRef.current;
  const [panelHeight, setPanelHeight] = useState(0);
  const previewOpacity = useRef(new Animated.Value(0)).current;
  const showPreview = useCallback(() => {
    Animated.timing(previewOpacity, {
      toValue: 1,
      duration: MOTION.standard,
      easing: MOTION.easing,
      useNativeDriver: true,
    }).start();
  }, [previewOpacity]);
  useEffect(() => {
    if (!visible) return undefined;
    previewOpacity.setValue(0);
    const timer = setTimeout(showPreview, PREVIEW_WAIT_MS);
    return () => clearTimeout(timer);
  }, [previewOpacity, showPreview, visible]);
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

  const notice = useCallback((title, body) => showDialog({
    title,
    body,
    confirmLabel: t('common.close'),
  }), [t]);

  const handlePrint = useCallback(async () => {
    if (busy) return;
    setBusy('print');
    try {
      await printWorksheet(html);
    } catch (error) {
      console.warn('[worksheet] Print failed:', error?.message ?? error);
      notice(t('writing.printWorksheet'), t('writing.exportFailed'));
    } finally {
      setBusy(null);
    }
  }, [busy, html, notice, t]);

  const handleSave = useCallback(async () => {
    if (busy) return;
    setBusy('save');
    try {
      const result = await saveWorksheetPdf({ html, language: lang, dialogTitle: t('worksheet.savePdf') });
      if (result.status === 'saved') {
        showMessage({ text: t('worksheet.saved', { name: result.name }) });
      } else if (result.status === 'unavailable') {
        notice(t('worksheet.savePdf'), t('writing.worksheetSaved'));
      }
    } catch (error) {
      console.warn('[worksheet] Save failed:', error?.message ?? error);
      notice(t('worksheet.savePdf'), t('writing.exportFailed'));
    } finally {
      setBusy(null);
    }
  }, [busy, html, lang, notice, t]);

  return (
    <FullScreenModal visible={visible} onClose={onClose} style={[styles.screen, { paddingTop: insets.top }]}>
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

      <View style={styles.desk}>
        <Animated.View style={[styles.preview, { opacity: previewOpacity }]}>
          <WebView
            source={preview}
            style={styles.preview}
            originWhitelist={['*']}
            javaScriptEnabled={false}
            scalesPageToFit={false}
            setBuiltInZoomControls={false}
            onLoadEnd={showPreview}
          />
        </Animated.View>
      </View>

      <View
        style={[styles.panel, { paddingBottom: insets.bottom + 12 }]}
        onLayout={(event) => setPanelHeight(event.nativeEvent.layout.height)}
      >
        {formats.length > 1 ? (
          <View style={styles.optionRow}>
            <Text style={styles.optionLabel}>{t('worksheet.paper')}</Text>
            <View style={styles.choices}>
              <SegmentedControl
                styles={controlStyles}
                colors={colors}
                stretch
                accessibilityLabel={t('worksheet.paper')}
                options={formats.map((option) => ({ value: option, label: t(FORMAT_LABEL_KEYS[option]) }))}
                value={format}
                onChange={(option) => {
                  setFormat(option);
                  remember({ format: option });
                }}
              />
            </View>
          </View>
        ) : null}
        <View style={styles.optionRow}>
          <Text style={styles.optionLabel}>{t('worksheet.size')}</Text>
          <View style={styles.choices}>
            <SegmentedControl
              styles={controlStyles}
              colors={colors}
              stretch
              accessibilityLabel={t('worksheet.size')}
              options={WORKSHEET_SIZES.map((option) => ({ value: option, label: t(SIZE_LABEL_KEYS[option]) }))}
              value={size}
              onChange={(option) => {
                setSize(option);
                remember({ size: option });
              }}
            />
          </View>
        </View>
        <View style={styles.optionRow}>
          <View style={styles.optionLabelWrap}>
            <Text style={styles.optionLabelText}>{t('worksheet.example')}</Text>
            {/* Under the label, so the choices keep their place. */}
            {examplesLoading ? (
              <LoadingDots
                size={4}
                gap={3}
                color={colors.textMuted}
                style={styles.examplesLoading}
                accessibilityLabel={t('common.loading')}
              />
            ) : null}
          </View>
          <View style={styles.choices}>
            <SegmentedControl
              styles={controlStyles}
              colors={colors}
              stretch
              accessibilityLabel={t('worksheet.example')}
              options={[false, true].map((option) => ({
                value: option,
                label: option ? t('worksheet.exampleOn') : t('worksheet.exampleOff'),
              }))}
              value={withExamples}
              onChange={(option) => {
                setWithExamples(option);
                remember({ examples: option });
              }}
            />
          </View>
        </View>
        <View style={styles.actions}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t('worksheet.print')}
            disabled={Boolean(busy) || words.length === 0 || examplesLoading}
            onPress={handlePrint}
            style={[styles.action, styles.actionSecondary, examplesLoading && styles.actionWaiting]}
            activeOpacity={0.85}
          >
            {busy === 'print' ? <LoadingDots size={4} gap={3} color={colors.text} /> : <Feather name="printer" size={17} color={colors.text} />}
            <Text style={styles.actionSecondaryText}>{t('worksheet.print')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t('worksheet.savePdf')}
            disabled={Boolean(busy) || words.length === 0 || examplesLoading}
            onPress={handleSave}
            style={[styles.action, styles.actionPrimary, examplesLoading && styles.actionWaiting]}
            activeOpacity={0.85}
          >
            {busy === 'save' ? <LoadingDots size={4} gap={3} color={colors.bgPage} /> : <Feather name="download" size={17} color={colors.bgPage} />}
            <Text style={styles.actionPrimaryText}>{t('worksheet.savePdf')}</Text>
          </TouchableOpacity>
        </View>
      </View>
      <MessageBarHost colors={colors} bottom={panelHeight} active={visible} />
      <DialogHost colors={colors} active={visible} inline />
    </FullScreenModal>
  );
};

const createStyles = (colors) => StyleSheet.create({
  screen: {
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
  desk: {
    flex: 1,
    backgroundColor: '#e6e6ea',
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
  optionLabelWrap: {
    width: 64,
  },
  optionLabelText: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 13.5,
    color: colors.textSecondary,
  },
  examplesLoading: {
    position: 'absolute',
    left: 0,
    bottom: -8,
    marginTop: 0,
  },
  choices: {
    flex: 1,
  },
  // Room for the longer names ("Sentence to copy").
  choice: {
    paddingHorizontal: 6,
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
  // Until the sentences are on the page.
  actionWaiting: {
    opacity: 0.5,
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
