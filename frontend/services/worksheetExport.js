import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';

import { normalizeBookLanguage } from '../constants/languages';
import { buildWorksheetHtml, WORKSHEET_PAGE } from './worksheet';
import { getWordReading } from './wordReading';
import { savedWordMeaning } from './audioReview';

// Saved-word rows (as Learn loads them) to the worksheet's entries.
export const worksheetEntriesFromWords = (words = []) => words
  .map((row) => ({
    word: typeof row?.word === 'string' ? row.word.trim() : '',
    reading: getWordReading(row),
    // The short meaning ("희망"), not the full saved sense: it has a line.
    definition: savedWordMeaning(row),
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

// Render the worksheet to a PDF on the phone and open the share sheet (print,
// save to Files/Drive, send). Returns 'shared', or 'saved' with the file's uri
// when the phone has no share sheet.
export const exportWorksheet = async ({
  words,
  language,
  format,
  labels,
  dialogTitle,
}) => {
  const html = buildWorksheetHtml({
    words: worksheetEntriesFromWords(words),
    language,
    format,
    labels,
  });
  // iOS takes the margins here; Android takes them from the page's @page rule.
  const marginPt = Math.round((WORKSHEET_PAGE.marginMm / 25.4) * 72);
  const { uri } = await Print.printToFileAsync({
    html,
    width: WORKSHEET_PAGE.widthPt,
    height: WORKSHEET_PAGE.heightPt,
    margins: { left: marginPt, right: marginPt, top: marginPt, bottom: marginPt },
  });

  // A readable file name for whoever receives it.
  let fileUri = uri;
  try {
    const named = `${FileSystem.cacheDirectory}${worksheetFileName(language)}`;
    await FileSystem.deleteAsync(named, { idempotent: true });
    await FileSystem.moveAsync({ from: uri, to: named });
    fileUri = named;
  } catch (error) {
    console.warn('[worksheet] Could not rename the PDF:', error?.message ?? error);
  }

  if (!(await Sharing.isAvailableAsync())) {
    return { status: 'saved', uri: fileUri };
  }
  await Sharing.shareAsync(fileUri, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle,
  });
  return { status: 'shared', uri: fileUri };
};
