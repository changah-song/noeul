import { Alert } from 'react-native';

import { normalizeBookLanguage } from '../../constants/languages';
import { WORKSHEET_FORMATS } from '../../services/worksheet';
import { exportWorksheet } from '../../services/worksheetExport';

const FORMAT_LABEL_KEYS = {
  tian: 'writing.formatTian',
  mi: 'writing.formatMi',
  squares: 'writing.formatSquares',
  fourLine: 'writing.formatFourLine',
  ruled: 'writing.formatRuled',
};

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

// Ask which paper (when the language has more than one), then make and share
// the PDF. onBusy(true/false) brackets the work so the caller can show it.
export const promptWorksheetExport = ({ words, language, source, t, onBusy }) => {
  const lang = normalizeBookLanguage(language ?? 'ko');
  if (!words?.length) {
    return;
  }

  const run = async (format) => {
    onBusy?.(true);
    try {
      const result = await exportWorksheet({
        words,
        language: lang,
        format,
        labels: worksheetLabels({ t, language: lang, count: words.length, source }),
        dialogTitle: t('writing.printWorksheet'),
      });
      if (result.status === 'saved') {
        Alert.alert(t('writing.printWorksheet'), t('writing.worksheetSaved'));
      }
    } catch (error) {
      console.warn('[worksheet] Export failed:', error?.message ?? error);
      Alert.alert(t('writing.printWorksheet'), t('writing.exportFailed'));
    } finally {
      onBusy?.(false);
    }
  };

  const formats = WORKSHEET_FORMATS[lang] ?? [];
  if (formats.length <= 1) {
    run(formats[0]);
    return;
  }
  Alert.alert(
    t('writing.worksheetPaper'),
    undefined,
    [
      ...formats.map((format) => ({
        text: t(FORMAT_LABEL_KEYS[format]),
        onPress: () => run(format),
      })),
      { text: t('common.cancel'), style: 'cancel' },
    ],
    { cancelable: true }
  );
};
