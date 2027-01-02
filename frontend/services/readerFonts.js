import { useEffect, useState, useSyncExternalStore } from 'react';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';

// The reader's fonts: a few per book language, picked under Font size and kept
// in the reader settings as `readerFonts` ({ ko: 'gowun', en: 'garamond' }).
// 'serif', the phone's own, is what every book starts in. The files are free
// to use (assets/fonts/reader/LICENSES.md) and are drawn by the native reader
// (ReaderFont.kt, ReaderLayout.swift).

export const DEFAULT_READER_FONT = 'serif';

// Too big to ship with the app, so it comes from its maker's own release the
// first time someone picks it. The size and checksum pin the exact file.
const WENKAI = {
    name: 'LXGWWenKaiLite-Regular-1.530.ttf',
    url: 'https://github.com/lxgw/LxgwWenKai-Lite/releases/download/v1.530/LXGWWenKaiLite-Regular.ttf',
    bytes: 13_949_472,
    md5: '734a72455ddd15340f625151a79d2bdd',
};

// A font is shown by its own name, in its own script to someone reading the
// app in that language; `labelKey` names the general ones.
const SERIF = { id: 'serif', labelKey: 'read.fontSerif' };
const FONTS = {
    ko: [
        SERIF,
        {
            id: 'nanum',
            label: 'Nanum',
            native: '나눔명조',
            files: {
                regular: require('../assets/fonts/reader/NanumMyeongjo-Regular.ttf'),
                bold: require('../assets/fonts/reader/NanumMyeongjo-Bold.ttf'),
            },
        },
        {
            id: 'gowun',
            label: 'Gowun',
            native: '고운바탕',
            files: {
                regular: require('../assets/fonts/reader/GowunBatang-Regular.ttf'),
                bold: require('../assets/fonts/reader/GowunBatang-Bold.ttf'),
            },
        },
        {
            id: 'sans',
            labelKey: 'read.fontSans',
            files: {
                regular: require('../assets/fonts/reader/IBMPlexSansKR-Regular.ttf'),
                bold: require('../assets/fonts/reader/IBMPlexSansKR-Bold.ttf'),
            },
        },
    ],
    zh: [
        SERIF,
        { id: 'wenkai', label: 'WenKai', native: '文楷', download: WENKAI },
        // The phone's own sans is already a good one for Chinese.
        { id: 'sans', labelKey: 'read.fontSans' },
    ],
    en: [
        SERIF,
        {
            id: 'garamond',
            label: 'Garamond',
            // Every weight is in one file.
            files: {
                regular: require('../assets/fonts/reader/EBGaramond.ttf'),
                bold: require('../assets/fonts/reader/EBGaramond.ttf'),
                italic: require('../assets/fonts/reader/EBGaramond-Italic.ttf'),
                boldItalic: require('../assets/fonts/reader/EBGaramond-Italic.ttf'),
            },
        },
        {
            id: 'atkinson',
            label: 'Atkinson',
            files: {
                regular: require('../assets/fonts/reader/AtkinsonHyperlegible-Regular.ttf'),
                bold: require('../assets/fonts/reader/AtkinsonHyperlegible-Bold.ttf'),
                italic: require('../assets/fonts/reader/AtkinsonHyperlegible-Italic.ttf'),
                boldItalic: require('../assets/fonts/reader/AtkinsonHyperlegible-BoldItalic.ttf'),
            },
        },
    ],
};

/** The fonts a book in `language` can be read in, the default first. */
export const readerFontOptions = (language) => FONTS[language] || [];

export const readerFontName = (font, { t, interfaceLanguage, language }) => {
    if (font.labelKey) return t(font.labelKey);
    return font.native && String(interfaceLanguage || '').startsWith(language) ? font.native : font.label;
};

/** The stored choices with anything unknown left out. */
export const normalizeReaderFonts = (stored) => {
    const source = stored && typeof stored === 'object' ? stored : {};
    return Object.fromEntries(Object.entries(FONTS)
        .filter(([language, fonts]) => fonts.some((font) => font.id === source[language]))
        .map(([language]) => [language, source[language]]));
};

const fontFor = (readerFonts, language) => {
    const fonts = readerFontOptions(language);
    return fonts.find((font) => font.id === readerFonts?.[language]) || fonts[0] || SERIF;
};

export const readerFontId = (readerFonts, language) => fontFor(readerFonts, language).id;

// ─── The downloaded font ─────────────────────────────────────────────────────

const downloadPath = `${FileSystem.documentDirectory}${WENKAI.name}`;
const isWhole = (info) => Boolean(info?.exists) && info.size === WENKAI.bytes;

// { status, progress }: 'checking' until the phone has been looked at, then
// 'missing', 'downloading', 'failed' (it can be tried again) or 'ready'.
let downloadState = { status: 'checking', progress: 0 };
let checking = null;
let downloading = null;
const listeners = new Set();
const setDownloadState = (next) => {
    downloadState = next;
    listeners.forEach((listener) => listener());
};
const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

const checkDownload = () => {
    if (!checking) {
        checking = FileSystem.getInfoAsync(downloadPath)
            .catch(() => null)
            .then((info) => {
                if (downloadState.status === 'checking') {
                    setDownloadState({ status: isWhole(info) ? 'ready' : 'missing', progress: 0 });
                }
            });
    }
    return checking;
};

/** Gets the font a choice needs, if it has to be downloaded and isn't here. */
export const downloadReaderFont = async (language, id) => {
    const font = readerFontOptions(language).find((item) => item.id === id);
    if (!font?.download) return true;
    await checkDownload();
    if (downloadState.status === 'ready') return true;
    if (downloading) return downloading;
    downloading = (async () => {
        const partial = `${FileSystem.cacheDirectory}${WENKAI.name}.part`;
        setDownloadState({ status: 'downloading', progress: 0 });
        try {
            const result = await FileSystem.createDownloadResumable(WENKAI.url, partial, {}, ({ totalBytesWritten }) => {
                const progress = Math.min(1, totalBytesWritten / WENKAI.bytes);
                if (downloadState.status === 'downloading' && progress - downloadState.progress >= 0.01) {
                    setDownloadState({ status: 'downloading', progress });
                }
            }).downloadAsync();
            if (!result?.uri || result.status !== 200) throw new Error(`HTTP ${result?.status}`);
            const info = await FileSystem.getInfoAsync(partial, { md5: true });
            if (!isWhole(info) || info.md5 !== WENKAI.md5) throw new Error('not the expected file');
            await FileSystem.deleteAsync(downloadPath, { idempotent: true });
            await FileSystem.moveAsync({ from: partial, to: downloadPath });
            setDownloadState({ status: 'ready', progress: 1 });
            return true;
        } catch (error) {
            console.warn('[fonts] the font was not downloaded:', error?.message);
            await FileSystem.deleteAsync(partial, { idempotent: true }).catch(() => {});
            setDownloadState({ status: 'failed', progress: 0 });
            return false;
        } finally {
            downloading = null;
        }
    })();
    return downloading;
};

/**
 * The state of the font in this language that has to be downloaded
 * ({ id, status, progress, megabytes }), or null when there is none.
 */
export const useReaderFontDownload = (language) => {
    const state = useSyncExternalStore(subscribe, () => downloadState);
    const font = readerFontOptions(language).find((item) => item.download);
    const needed = Boolean(font);
    useEffect(() => {
        if (needed) checkDownload();
    }, [needed]);
    return font ? { ...state, id: font.id, megabytes: Math.round(font.download.bytes / 1e6) } : null;
};

// ─── For the native reader ───────────────────────────────────────────────────

// What the native reader is given for each font, once its files are in place.
const resolved = {};

const resolveFiles = async (key, font) => {
    if (font.download) {
        await checkDownload();
        if (downloadState.status !== 'ready') return null;
        resolved[key] = { id: font.id, regular: downloadPath };
    } else if (font.files) {
        const names = Object.keys(font.files);
        const assets = await Promise.all(
            names.map((name) => Asset.fromModule(font.files[name]).downloadAsync())
        );
        resolved[key] = Object.assign(
            { id: font.id },
            ...names.map((name, index) => ({ [name]: assets[index].localUri }))
        );
    } else {
        resolved[key] = font.id === DEFAULT_READER_FONT ? null : { id: font.id };
    }
    return resolved[key];
};

/**
 * The picked font for the native reader's `readerFont`. Null is the phone's
 * serif: the default, and what the page is read in until the font's files are
 * in place.
 */
export const useReaderFont = (readerFonts, language) => {
    const font = fontFor(readerFonts, language);
    const key = `${language}:${font.id}`;
    const status = useSyncExternalStore(subscribe, () => (font.download ? downloadState.status : 'ready'));
    const [ready, setReady] = useState(() => ({ key, spec: resolved[key] ?? null }));
    useEffect(() => {
        let current = true;
        resolveFiles(key, font)
            .catch((error) => {
                console.warn(`[fonts] ${font.id} could not be read:`, error?.message);
                return null;
            })
            .then((spec) => {
                if (current) setReady((last) => (last.key === key && last.spec === spec ? last : { key, spec }));
            });
        return () => { current = false; };
    }, [font, key, status]);
    return resolved[key] ?? (ready.key === key ? ready.spec : null);
};
