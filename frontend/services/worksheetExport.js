import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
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

// The worksheet page for a set of saved words and options.
export const worksheetHtmlFor = ({ words, language, format, size, labels }) => buildWorksheetHtml({
  words: worksheetEntriesFromWords(words),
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

// The folder the reader picked the first time they saved a worksheet on
// Android (Downloads, usually); later saves go straight there.
export const WORKSHEET_FOLDER_KEY = '@learn/worksheet-folder';

const writeToFolder = async (folderUri, { uri, name }) => {
  const SAF = FileSystem.StorageAccessFramework;
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  const target = await SAF.createFileAsync(folderUri, name.replace(/\.pdf$/, ''), 'application/pdf');
  await SAF.writeAsStringAsync(target, base64, { encoding: FileSystem.EncodingType.Base64 });
  return target;
};

// Saves the worksheet as a PDF file. Android: into a folder the reader picks
// once (remembered; asked again if access was lost). iOS: the share sheet,
// whose "Save to Files" is the download. Resolves to
//   { status: 'saved', name }      written to the picked folder
//   { status: 'shared', name }     the share sheet was shown
//   { status: 'cancelled' }        no folder was picked
//   { status: 'unavailable', uri } nowhere to put it (no share sheet)
export const saveWorksheetPdf = async ({ html, language, dialogTitle }) => {
  const file = await renderWorksheetPdf({ html, language });
  const SAF = FileSystem.StorageAccessFramework;

  if (Platform.OS === 'android' && SAF) {
    let folder = null;
    try {
      folder = await AsyncStorage.getItem(WORKSHEET_FOLDER_KEY);
    } catch {
      folder = null;
    }
    if (folder) {
      try {
        await writeToFolder(folder, file);
        return { status: 'saved', name: file.name };
      } catch (error) {
        console.warn('[worksheet] Saved folder no longer writable:', error?.message ?? error);
      }
    }
    const permission = await SAF.requestDirectoryPermissionsAsync(
      SAF.getUriForDirectoryInRoot ? SAF.getUriForDirectoryInRoot('Download') : null
    );
    if (!permission?.granted) {
      return { status: 'cancelled' };
    }
    await writeToFolder(permission.directoryUri, file);
    try {
      await AsyncStorage.setItem(WORKSHEET_FOLDER_KEY, permission.directoryUri);
    } catch {
      // Asked again next time.
    }
    return { status: 'saved', name: file.name };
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
