import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';

import { normalizeBookLanguage } from '../constants/languages';
import { buildWorksheetHtml, WORKSHEET_PAGE } from './worksheet';
import { getWordReading } from './wordReading';
import { savedWordMeaning } from './audioReview';
import { saveToDownloads } from '../modules/save-to-downloads/src';
import { exampleWordKey } from './exampleWordKey';

// Saved-word rows (as Learn loads them) to the worksheet's entries; with
// `examples` (services/exampleSentences.js), each word's example sentence.
export const worksheetEntriesFromWords = (words = [], examples = null) => words
  .map((row) => ({
    word: typeof row?.word === 'string' ? row.word.trim() : '',
    reading: getWordReading(row),
    // The short meaning ("희망"), not the full saved sense: it has a line.
    definition: savedWordMeaning(row),
    example: examples?.get(exampleWordKey(row)) ?? null,
  }))
  .filter((entry) => entry.word);

const fileSafe = (value) => String(value ?? '')
  .replace(/[\\/:*?"<>|\s]+/g, '-')
  .replace(/-+/g, '-')
  .replace(/^-|-$/g, '')
  .slice(0, 40);

export const worksheetFileName = (language, now = new Date()) => {
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  return `noeul-worksheet-${fileSafe(normalizeBookLanguage(language ?? 'ko'))}-${date}.pdf`;
};

// The worksheet page for a set of saved words and options.
export const worksheetHtmlFor = ({ words, language, format, size, labels, examples = null }) => buildWorksheetHtml({
  words: worksheetEntriesFromWords(words, examples),
  language,
  format,
  size,
  labels,
});

// iOS takes the margins here; Android takes them from the page's @page rule.
const MARGIN_PT = Math.round((WORKSHEET_PAGE.marginMm / 25.4) * 72);
const PAGE_OPTIONS = {
  width: WORKSHEET_PAGE.widthPt,
  height: WORKSHEET_PAGE.heightPt,
  margins: { left: MARGIN_PT, right: MARGIN_PT, top: MARGIN_PT, bottom: MARGIN_PT },
};

// The system print dialog (a printer, or the system's own "Save as PDF").
export const printWorksheet = async (html) => {
  await Print.printAsync({ html, ...PAGE_OPTIONS });
};

// Renders the PDF into the cache under a readable name.
export const renderWorksheetPdf = async ({ html, language }) => {
  const { uri } = await Print.printToFileAsync({ html, ...PAGE_OPTIONS });
  const name = worksheetFileName(language);
  try {
    const named = `${FileSystem.cacheDirectory}${name}`;
    await FileSystem.deleteAsync(named, { idempotent: true });
    await FileSystem.moveAsync({ from: uri, to: named });
    return { uri: named, name };
  } catch (error) {
    console.warn('[worksheet] Could not rename the PDF:', error?.message ?? error);
    return { uri, name };
  }
};

// Saves the worksheet as a PDF file. Android: straight into Downloads (no
// permission needed on Android 10 and later). iOS, and older Android phones:
// the share sheet, whose "Save to Files" is the download. Resolves to
//   { status: 'saved', name }      in Downloads, under that name
//   { status: 'shared', name }     the share sheet was shown
//   { status: 'unavailable', uri } nowhere to put it (no share sheet)
export const saveWorksheetPdf = async ({ html, language, dialogTitle }) => {
  const file = await renderWorksheetPdf({ html, language });

  if (Platform.OS === 'android') {
    const savedName = await saveToDownloads(file.uri, file.name, 'application/pdf');
    if (savedName) {
      return { status: 'saved', name: savedName };
    }
  }

  if (!(await Sharing.isAvailableAsync())) {
    return { status: 'unavailable', uri: file.uri };
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle,
  });
  return { status: 'shared', name: file.name };
};
