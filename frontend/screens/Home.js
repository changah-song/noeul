import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { persistPickedCoverFile } from '../services/bookFiles';
import {
    Animated,
    BackHandler,
    Image,
    LayoutAnimation,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    useWindowDimensions,
    View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import { Feather, Ionicons, MaterialIcons } from '@expo/vector-icons';
import { createTabBarBaseStyle } from '../components/shared/TabBar';
import Book3D from '../components/Home/Book3D';
import SongReader from '../components/Songs/SongReader';
import AddSongScreen from '../components/Songs/AddSongScreen';
import { Screen } from '../components/ui';
import Appear from '../components/ui/Appear';
import Fold from '../components/ui/Fold';
import PageStack from '../components/ui/PageStack';
import Placeholder from '../components/ui/Placeholder';
import { MOTION } from '../components/ui/motion';
import LoadingDots from '../components/shared/LoadingDots';
import RetryNotice from '../components/Read/RetryNotice';
import { useAppContext } from '../contexts/AppContext';
import { useLocalOwner } from '../contexts/LocalOwnerContext';
import { useTranslation } from '../hooks/useTranslation';
import useReduceMotion from '../hooks/useReduceMotion';
import { useNavigationButtonsInset } from '../hooks/useNavigationButtonsInset';
import AppTopBar, { TOP_BAR_HEIGHT } from '../components/shared/AppTopBar';
import { GlassTarget } from '../components/ui/Glass';
import NowPlayingBar from '../components/Home/NowPlayingBar';
import LyricWebSearch from '../components/Songs/LyricWebSearch';
import NowPlayingInvite from '../components/Songs/NowPlayingInvite';
import SongList from '../components/Songs/SongList';
import useNowPlaying from '../hooks/useNowPlaying';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useOpenedBookFiles } from '../services/openedBookFiles';
import BookFinishedModal from '../components/Home/BookFinishedModal';
import FinishedRibbon from '../components/Home/FinishedRibbon';
import EditBookSheet from '../components/Home/EditBookSheet';
import FolderSheet from '../components/Home/FolderSheet';
import FolderStack from '../components/Home/FolderStack';
import PdfCoverSheet from '../components/Home/PdfCoverSheet';
import ShelfTabs from '../components/Home/ShelfTabs';
import ViewToggle from '../components/Home/ViewToggle';
import { isBookFinished, subscribeBookFinished, takeFinishedBook } from '../services/bookFinished';
import { parseLrc, plausibleDuration } from '../services/lrc';
import {
    colors,
    elevation,
    fontFamilies,
    insets,
    layout,
    radii,
    spacing,
    textStyles,
    IconDefaults,
    Layout,
    Motion,
    Radii,
    Shadows,
    Spacing,
    TextStyles,
    useTheme,
} from '../theme';
import useBooks from '../hooks/useBooks';
import { deleteBookIndexEntries, estimateBookReadingEase, getBookFinishCounts, getLatestBookNote, getProfileAbility } from '../services/Database';
import {
    bookEaseFromDistribution,
    formatEasePercent,
    getEaseBandKey,
    normalizeLegacyKoreanStats,
} from '../services/bookEase';
import {
    colorLuminance as getCoverColorLuminance,
    contrastRatio as getCoverContrastRatio,
    darkenHex,
    extractBookCoverColors,
    COVER_PATTERN_COLUMNS,
    getCoverPatternTiles,
    getGeneratedBookCoverPalette,
    getPublicDomainBookCoverColors,
    getStoredBookCoverColors,
    lightenHex,
    normalizeHexColor,
} from '../services/bookCoverColors';
import {
    BOOK_FILE_NOT_IN_CLOUD,
    downloadUserBook,
    softDeleteUserBook,
    updateUserBookMetadata,
} from '../services/bookCloudSync';
import { readEpubMetadata } from '../services/epubMetadata';
import { bookFileDetails } from '../services/bookFileDetails';
import { readPdfMetadata } from '../services/pdfMetadata';
import { getPublicDomainBooks } from '../services/publicDomainBooks';
import { beginBookOpening, endBookOpening, getBookOpening } from '../services/bookOpening';
import { showDialog } from '../services/dialog';
import { isGettingBooks } from '../services/bookTransfer';
import { claimBookMarks } from '../services/bookMarksTransfer';
import ListenMiniPlayer from '../components/Home/ListenMiniPlayer';
import DailyReadSetup from '../components/Home/DailyReadSetup';
import HeroSwitch from '../components/Home/HeroSwitch';
import useDailyReads from '../hooks/useDailyReads';
import { adaptedBookEntry } from '../services/adaptedReadings';
import { getBookLicense } from '../services/bookLicense';
import { pickStarterBook, starterThetaFromAbility } from '../services/starterBook';
import { groupShelfBooks } from '../services/shelfSections';
import {
    arrangeShelf,
    createFolder,
    deleteFolder,
    findFolderOfBook,
    getFolderBookKey,
    getFoldersStorageKey,
    loadFolders,
    moveBookToFolder,
    removeBookFromFolders,
    renameFolder,
    saveFolders,
} from '../services/bookFolders';
import {
    bundledCoverToShow,
    downloadFeaturedBooks,
    downloadPublicBook,
    fetchPublicLibrary,
    getLocalPath as getPublicLibraryLocalPath,
    isBookDownloaded as isPublicLibraryBookDownloaded,
    libraryCoverFor,
} from '../services/publicLibraryService';
import {
    cloudSongToLocalSong,
    fetchUserSongs,
    softDeleteUserSong,
    upsertUserSong,
} from '../services/songCloudSync';
import {
    getSongStorageLimitMessage,
    isSongStorageLimitError,
    serializeSongsForStorage,
} from '../services/songStorageLimits';
import { GUEST_OWNER_ID, makeScopedStorageKey } from '../services/localDataScope';
import { getDefaultProfileIdForLanguage } from '../services/profileScope';
import {
    assertCanUploadForOwner,
    isCurrentSyncGeneration,
} from '../services/localOwnerCoordinator';
import { normalizeBookLanguage } from '../constants/languages';
import { formatDate, formatNumber, getRuntimeInterfaceLanguage, tRuntime } from '../services/interfaceLanguage';
import {
    getUserFacingErrorMessage,
    localizeBookLevelLabel,
    localizeStoredPlaceholder,
    stripStoredPlaceholder,
} from '../i18n/userFacing';
import { getPublicDomainBookCopy, localizePublicDomainBook } from '../assets/data/public-domain/catalogI18n';
import { localizedLevelLabel } from '../i18n/contentStrings';
import { getProficiencyLevelOptions } from '../constants/proficiencyLevels';
import { createReaderSettingsControlStyles } from '../components/Read/ReaderSettingsControls';

const BOOK_GRID_COLUMNS = 4;
const BOOK_GRID_GAP = Spacing.lg;
const HOME_CONTENT_HORIZONTAL_PADDING = Spacing.screenHorizontalDense;
const HERO_COVER_WIDTH_RATIO = 0.54;
const HERO_COVER_ASPECT_RATIO = 1.5;
const HERO_SIDE_BOOK_SCALE = 0.78;
const HERO_ITEM_GAP = Spacing.xl8;
const FAB_EDGE_OFFSET = Spacing.xl5;
const FAB_MENU_GAP = Spacing.xl;
const FAB_WINDOW_BOTTOM_OFFSET = Layout.tabBarHeight + FAB_EDGE_OFFSET;
// The grid/list chips are 36x32; this brings each touch target to 44.
// List-row thumbnails: cover art only.
const ROW_COVER_WIDTH = 44;
const ROW_COVER_HEIGHT = 60;
// Room under the shelf for the floating Read/Learn pill.
const HOME_PILL_CLEARANCE = Layout.tabBarHeight + Spacing.xl5;
const WORDS_PER_PAGE = 250;
const APP_LOGO_SOURCE = require('../assets/noeul.png');
const DEFAULT_PREVIEW_SPINE_WIDTH = 24;
const PREVIEW_SPINE_TITLE_MIN_WIDTH = 30;
const PREVIEW_SPINE_TITLE_VERTICAL_INSET_EXTRA = 8;
const PREVIEW_SPINE_PAGE_BUCKETS = [
    { maxPages: 24, width: 12 },
    { maxPages: 48, width: 17 },
    { maxPages: 80, width: 23 },
    { maxPages: 160, width: 29 },
    { maxPages: 280, width: 35 },
    { maxPages: 420, width: 41 },
    { maxPages: 640, width: 47 },
];
const LEGACY_SONGS_STORAGE_KEY = 'manualSongs';
const getSongsStorageKey = (ownerId, language = 'ko') => {
    const normalizedLanguage = normalizeBookLanguage(language);
    return makeScopedStorageKey(
        ownerId,
        normalizedLanguage === 'ko' ? 'manual-songs' : `manual-songs-${normalizedLanguage}`
    );
};
// The same song already in the library: the same title and artist, ignoring
// case, spacing and punctuation.
const songMatchKey = (title, artist) => [title, artist]
    .map((part) => String(part || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, ''))
    .join('|');
const DEFAULT_SONG_FONT_SIZE = 28;
const PLAYING_INVITE_DISMISSED_KEY = 'nowPlayingInviteDismissed';
const BOOK_FILTERS = [
    { id: 'favorites', labelKey: 'home.favoriteBooks', iconOnly: true },
    { id: 'all', labelKey: 'home.myBooks' },
    { id: 'public-domain', labelKey: 'home.publicDomain' },
];

const PUBLIC_DOMAIN_SORTS = [
    // Default: grouped by each book's level on the language's standard scale
    // (CEFR, HSK, Korean reading levels), easiest first.
    { id: 'ease', labelKey: 'home.level' },
    { id: 'title', labelKey: 'home.alphabetical' },
    { id: 'author', labelKey: 'common.author' },
    { id: 'length', labelKey: 'home.length' },
    { id: 'genre', labelKey: 'home.genre' },
];

const makePublicLibraryDiagnostics = (patch = {}) => ({
    stage: 'idle',
    detail: '',
    targetLanguage: null,
    rowCount: null,
    checkedCount: null,
    downloadedCount: null,
    errorMessage: null,
    ...patch,
});

// Developer diagnostics (internal stage names, raw service errors): dev builds
// only, never shown to readers.
const getPublicLibraryDiagnosticLines = (diagnostics = {}, t = tRuntime) => (__DEV__ ? [
    diagnostics.detail,
    diagnostics.stage ? t('home.diagnosticStage', { value: diagnostics.stage }) : null,
    diagnostics.targetLanguage ? t('home.diagnosticTargetLanguage', { value: diagnostics.targetLanguage }) : null,
    diagnostics.rowCount != null ? t('home.diagnosticRows', { count: diagnostics.rowCount }) : null,
    diagnostics.checkedCount != null ? t('home.diagnosticLocalChecks', { count: diagnostics.checkedCount }) : null,
    diagnostics.downloadedCount != null ? t('home.diagnosticDownloadedLocally', { count: diagnostics.downloadedCount }) : null,
    diagnostics.errorMessage ? t('home.diagnosticError', { message: diagnostics.errorMessage }) : null,
].filter(Boolean) : []);

const createHomeColors = (themeColors) => ({
    bg: themeColors.bgPage,
    surface: themeColors.surface,
    surface2: themeColors.surfaceMuted,
    paper: themeColors.surface,
    card: themeColors.surfaceCard,
    assist: themeColors.surfaceAssist,
    text: themeColors.text,
    sub: themeColors.textMuted,
    secondary: themeColors.textSecondary,
    tertiary: themeColors.textTertiary,
    faint: themeColors.textSubtle,
    border: themeColors.border,
    divider: themeColors.divider,
    strongBorder: themeColors.borderStrong,
    frame: themeColors.frame,
    accent: themeColors.accent,
    accentBg: themeColors.surfaceMuted,
    accentDeep: themeColors.accentDeep,
    onAccent: themeColors.readerTappedWordText,
    success: themeColors.accent,
    track: themeColors.readerProgressTrack,
    continueBorder: themeColors.border,
    coverSlate: themeColors.coverSlate,
    coverMid: themeColors.coverMid,
});

const HOME_COLORS = createHomeColors(colors);

const HOME_SHADOWS = {
    card: elevation.card,
    cta: Shadows.fab,
};

const HomeThemeContext = createContext(null);
const useHomeTheme = () => (
    useContext(HomeThemeContext) ?? { homeColors: HOME_COLORS, styles: defaultHomeStyles }
);

const DEFAULT_COVER_REF_WIDTH = Layout.bookPreviewCoverWidth;
const DEFAULT_COVER_REF_HEIGHT = Layout.bookPreviewCoverHeight;
// A generated cover's label is paper with ink on it in every theme: it is
// part of the book, not of the app's chrome.
const DEFAULT_COVER_LABEL_PAPER = '#faf8f5';
const DEFAULT_COVER_LABEL_INK = '#1b1c1c';
const DEFAULT_COVER_LABEL_MUTED = '#5c5e63';

const KOREAN_TEXT_PATTERN = /[\u3131-\u318e\uac00-\ud7a3]/;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
// One thing to know, with one button to put it away.
const showNotice = (title, body, t = tRuntime) => showDialog({
    title,
    body,
    confirmLabel: t('common.close'),
});
const showSongStorageLimitAlert = (error, t = tRuntime) => {
    showNotice(
        t('home.songStorageLimitTitle'),
        t('home.songStorageLimitBody', { message: getSongStorageLimitMessage(error, t) }),
        t
    );
};
const countSongLines = (lyrics) => String(lyrics || '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .length;
const normalizeStoredSong = (song, fallbackLanguage = 'ko') => {
    if (!song || typeof song !== 'object') {
        return null;
    }

    const title = String(song.title || '').trim();
    const lyrics = String(song.lyrics || '').trim();

    if (!title || !lyrics) {
        return null;
    }

    return {
        id: song.id || `song-${Date.now()}`,
        cloudId: song.cloudId ?? song.cloud_id ?? null,
        cloudOwnerId: song.cloudOwnerId ?? song.user_id ?? null,
        provider: String(song.provider || '').trim() || null,
        providerId: String(song.providerId || '').trim() || null,
        source: String(song.source || song.provider || '').trim() || null,
        externalId: String(song.externalId || song.external_id || song.providerId || '').trim() || null,
        title,
        artist: String(song.artist || '').trim(),
        album: String(song.album || '').trim(),
        duration: typeof song.duration === 'number' ? song.duration : null,
        instrumental: !!song.instrumental,
        lyrics,
        syncedLyrics: String(song.syncedLyrics || '').trim(),
        // The song reader's player: the YouTube video found for the song
        // ({ id, title, channel, duration }, or null when none fits), whether
        // timed lyrics were looked for, and the reader's timing nudge (s).
        video: song.video && typeof song.video.id === 'string' ? song.video : (song.video === null ? null : undefined),
        syncedChecked: !!song.syncedChecked,
        lyricOffset: typeof song.lyricOffset === 'number' ? clamp(song.lyricOffset, -30, 30) : 0,
        // The same nudge against the phone's music app.
        phoneLyricOffset: typeof song.phoneLyricOffset === 'number' ? clamp(song.phoneLyricOffset, -30, 30) : 0,
        lines: countSongLines(lyrics),
        fontSize: typeof song.fontSize === 'number'
            ? clamp(song.fontSize, 20, 40)
            : DEFAULT_SONG_FONT_SIZE,
        savedTerms: Array.isArray(song.savedTerms)
            ? [...new Set(song.savedTerms.map((term) => String(term || '').trim()).filter(Boolean))]
            : [],
        createdAt: song.createdAt || new Date().toISOString(),
        updatedAt: song.updatedAt || song.createdAt || new Date().toISOString(),
        deletedAt: song.deletedAt ?? null,
        language: normalizeBookLanguage(song.language ?? song.targetLanguage ?? song.target_language ?? fallbackLanguage),
    };
};
// Service errors are English developer messages (HTTP codes, storage paths);
// show the user a translated message and keep the raw one in the log.
const getDownloadErrorMessageKey = (error) => {
    if (error?.code === BOOK_FILE_NOT_IN_CLOUD) {
        return 'home.bookFileElsewhereBody';
    }
    const message = String(error?.message ?? '').toLowerCase();
    if (error?.code === 'TIMEOUT' || message.includes('timed out') || message.includes('timeout')) {
        return 'home.downloadTimedOutBody';
    }
    if (message.includes('network') || message.includes('internet') || message.includes('offline')) {
        return 'home.downloadNetworkBody';
    }
    return 'home.downloadFailedBody';
};
// Free (public-domain and library) books show their title and author in the
// app's language, as the book is published there (catalogI18n); the original
// is kept in book.title / book.author (getOriginalBookTitle).
const translatedBookCopy = (book) => (
    book && (book.publicDomain || book.publicDomainId || book.publicLibraryId)
        ? getPublicDomainBookCopy(book, getRuntimeInterfaceLanguage())
        : null
);
const getBookTitle = (book, t = tRuntime) => (
    localizeStoredPlaceholder(translatedBookCopy(book)?.title || book?.title, t) || t('common.untitled')
);
const getBookAuthor = (book, t = tRuntime) => (
    localizeStoredPlaceholder(translatedBookCopy(book)?.author || book?.author, t) || t('common.unknownAuthor')
);
// The original title and author, when they differ from what's shown.
const getOriginalBookCredit = (book, t = tRuntime) => {
    const copy = translatedBookCopy(book);
    if (!copy) return '';
    const title = localizeStoredPlaceholder(book?.title, t);
    const author = localizeStoredPlaceholder(book?.author, t);
    const titleDiffers = Boolean(title) && Boolean(copy.title) && copy.title !== title;
    const authorDiffers = Boolean(author) && Boolean(copy.author) && copy.author !== author;
    if (!titleDiffers && !authorDiffers) return '';
    return [title, author].filter(Boolean).join(' · ');
};
const hasKoreanText = (value) => KOREAN_TEXT_PATTERN.test(String(value || ''));
const isPdfBook = (book) => (
    String(book?.format || '').toLowerCase() === 'pdf'
    || String(book?.uri || '').toLowerCase().split('?')[0].endsWith('.pdf')
);

const getSongTimestamp = (song, keys = ['updatedAt', 'updated_at', 'createdAt', 'created_at']) => {
    for (const key of keys) {
        const value = song?.[key];
        if (!value) {
            continue;
        }

        const timestamp = new Date(value).getTime();
        if (Number.isFinite(timestamp)) {
            return timestamp;
        }
    }

    return 0;
};

const mergeLocalAndCloudSongs = (localSongs, cloudRows, targetLanguage = 'ko') => {
    const localById = new Map((localSongs || []).map((song) => [song.id, song]));
    const cloudById = new Map((cloudRows || []).map((row) => [row.client_id, row]));
    const ids = new Set([...localById.keys(), ...cloudById.keys()].filter(Boolean));
    const merged = [];
    const localOnly = [];
    const keptLocalIds = new Set();

    ids.forEach((id) => {
        const localSong = localById.get(id);
        const cloudRow = cloudById.get(id);

        if (!cloudRow && localSong) {
            if (!localSong.deletedAt) {
                merged.push(localSong);
                localOnly.push(localSong);
                keptLocalIds.add(id);
            }
            return;
        }

        if (cloudRow && !localSong) {
            if (!cloudRow.deleted_at) {
                merged.push(normalizeStoredSong(cloudSongToLocalSong(cloudRow), targetLanguage));
            }
            return;
        }

        if (!cloudRow || !localSong) {
            return;
        }

        const cloudDeletedAt = getSongTimestamp(cloudRow, ['deleted_at']);
        const localUpdatedAt = getSongTimestamp(localSong);

        if (cloudDeletedAt && cloudDeletedAt >= localUpdatedAt) {
            return;
        }

        const cloudUpdatedAt = getSongTimestamp(cloudRow, ['updated_at', 'created_at']);
        if (cloudUpdatedAt > localUpdatedAt) {
            // The player's details live on this device only; keep them.
            merged.push(normalizeStoredSong({
                ...cloudSongToLocalSong(cloudRow),
                savedTerms: localSong.savedTerms ?? [],
                syncedLyrics: localSong.syncedLyrics,
                duration: localSong.duration,
                video: localSong.video,
                syncedChecked: localSong.syncedChecked,
                lyricOffset: localSong.lyricOffset,
            }, targetLanguage));
            return;
        }

        merged.push(localSong);
        localOnly.push(localSong);
        keptLocalIds.add(id);
    });

    return {
        songs: merged
            .filter(Boolean)
            .filter((song) => normalizeBookLanguage(song.language ?? targetLanguage) === targetLanguage)
            .sort((a, b) => getSongTimestamp(b) - getSongTimestamp(a)),
        localOnly: localOnly.filter((song) => keptLocalIds.has(song.id)),
    };
};

const getSerifFontForText = (value, weight = 'bold') => {
    if (hasKoreanText(value)) {
        return {
            fontFamily: weight === 'medium'
                ? fontFamilies.krSerifMedium
                : fontFamilies.krSerifBold,
        };
    }

    return {
        fontFamily: weight === 'medium'
            ? fontFamilies.serifMedium
            : fontFamilies.serifBold,
    };
};

const getBookProgress = (book) => clamp(
    typeof book?.progress === 'number' ? book.progress : 0,
    0,
    1
);
const isBookDownloaded = (book) => book?.downloaded !== false && !!book?.uri;
const getBookKey = (book, fallback = '') => (
    book?.cloudId
    || book?.uri
    || book?.id
    || book?.publicLibraryId
    || book?.publicDomainId
    || book?.storagePath
    || book?.publicLibraryStoragePath
    || fallback
);
const isPublicLibraryBook = (book) => !!(book?.publicLibraryId || book?.publicLibraryStoragePath || book?.storagePath);
const isSamePublicDomainBook = (candidate, book) => {
    if (!candidate || !book) {
        return false;
    }

    const candidateLibraryId = candidate.publicLibraryId ?? candidate.public_library_id;
    const bookLibraryId = book.publicLibraryId ?? book.public_library_id;
    if (candidateLibraryId && bookLibraryId && String(candidateLibraryId) === String(bookLibraryId)) {
        return true;
    }

    const candidateStoragePath = candidate.publicLibraryStoragePath ?? candidate.storagePath ?? candidate.storage_path;
    const bookStoragePath = book.publicLibraryStoragePath ?? book.storagePath ?? book.storage_path;
    if (candidateStoragePath && bookStoragePath && candidateStoragePath === bookStoragePath) {
        return true;
    }

    return Boolean(candidate.uri && book.uri && candidate.uri === book.uri);
};
const isBookFavorite = (book) => book?.isFavorite === true || book?.favorite === true;
const isBookCompleted = (book) => (
    book?.completed === false
        ? false
        : book?.completed === true || getBookProgress(book) >= 1
);
const getBookRecentTimestamp = (book) => {
    const timestampFields = [
        book?.lastOpenedAt,
        book?.updatedAt,
        book?.cloudSyncedAt,
        book?.createdAt,
    ];

    for (const value of timestampFields) {
        const timestamp = new Date(value).getTime();
        if (Number.isFinite(timestamp)) {
            return timestamp;
        }
    }

    return 0;
};

const FILE_SIZE_UNIT_KEYS = ['common.sizeBytes', 'common.sizeKilobytes', 'common.sizeMegabytes', 'common.sizeGigabytes'];

const formatFileSize = (bytes, t = tRuntime) => {
    const value = Number(bytes);
    if (!Number.isFinite(value) || value <= 0) {
        return t('common.unknown');
    }

    let size = value;
    let unitIndex = 0;

    while (size >= 1024 && unitIndex < FILE_SIZE_UNIT_KEYS.length - 1) {
        size /= 1024;
        unitIndex += 1;
    }

    const precision = unitIndex === 0 || size >= 10 ? 0 : 1;
    const formatted = formatNumber(size, { minimumFractionDigits: precision, maximumFractionDigits: precision });
    return t(FILE_SIZE_UNIT_KEYS[unitIndex], { value: formatted });
};

const getBookWordCount = (book) => {
    const rawCount = book?.wordCount ?? book?.word_count;

    if (typeof rawCount === 'number') {
        return Number.isFinite(rawCount) && rawCount > 0 ? Math.round(rawCount) : null;
    }

    if (typeof rawCount === 'string') {
        const parsed = Number(rawCount.replace(/[^\d.]/g, ''));
        return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
    }

    return null;
};

const formatWordCount = (wordCount, t = tRuntime, language = undefined) => (
    wordCount
        ? t('home.words', { count: formatNumber(wordCount, {}, language) })
        : t('common.unknown')
);

const estimateBookPages = (book) => {
    const wordCount = getBookWordCount(book);
    return wordCount ? Math.max(1, Math.ceil(wordCount / WORDS_PER_PAGE)) : null;
};

const getPreviewSpineWidth = (book) => {
    const pages = estimateBookPages(book);
    if (!pages) {
        return DEFAULT_PREVIEW_SPINE_WIDTH;
    }

    const bucket = PREVIEW_SPINE_PAGE_BUCKETS.find(({ maxPages }) => pages <= maxPages)
        || PREVIEW_SPINE_PAGE_BUCKETS[PREVIEW_SPINE_PAGE_BUCKETS.length - 1];
    return bucket.width;
};

const getPreviewSpineColors = (book) => {
    const generatedPalette = getGeneratedBookCoverPalette(book);
    const useGeneratedDefaultCover = !!book?.publicDomain && !book?.cover;
    const storedColors = useGeneratedDefaultCover ? {} : getStoredBookCoverColors(book);
    const accent = storedColors.coverAccentColor || generatedPalette.accent;
    const fieldSource = storedColors.coverBackgroundColor || generatedPalette.bg;
    const panel = darkenHex(accent, 0.46) || darkenHex(generatedPalette.accent, 0.46);

    return {
        field: panel,
        panel,
        rule: useGeneratedDefaultCover
            ? generatedPalette.soft
            : lightenHex(fieldSource, 0.78) || generatedPalette.soft,
        title: useGeneratedDefaultCover
            ? generatedPalette.soft
            : lightenHex(fieldSource, 0.82) || generatedPalette.soft,
    };
};

const getPreviewSpineTitleGlyphs = ({ title, height, lineHeight, titleInsetY }) => {
    const glyphs = String(title || '').replace(/\s/g, '').split('');
    const bandHeight = Math.max(0, height - (titleInsetY * 2));
    const maxGlyphs = Math.max(1, Math.floor(Math.max(0, bandHeight - 4) / Math.max(1, lineHeight)));
    return glyphs.slice(0, maxGlyphs);
};

const normalizeSortText = (value) => String(value || '').trim();

const compareSortText = (a, b) => (
    normalizeSortText(a).localeCompare(normalizeSortText(b), undefined, {
        sensitivity: 'base',
        numeric: true,
    })
);

const formatPreviewDateTime = (value, t = tRuntime, language = undefined) => {
    if (!value) {
        return t('home.notOpened');
    }

    return formatDate(value, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    }, language) || t('home.notOpened');
};


const getSongWordCount = (song) => String(song?.lyrics || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .length;

const formatSongWordCount = (song, t = tRuntime) => {
    const count = getSongWordCount(song);
    return t('home.songWords', { count: formatNumber(count) });
};

// Full-sentence count labels: `${base}One` / `${base}Other` keys, never a
// noun glued onto a number.
const formatBookCount = (t, base, count) => (
    t(count === 1 ? `${base}One` : `${base}Other`, { count: formatNumber(count) })
);

const getReadableCoverColor = ({
    background,
    preferred,
    light = HOME_COLORS.surface,
    dark = HOME_COLORS.text,
    minContrast = 4.5,
}) => {
    const preferredColor = normalizeHexColor(preferred);
    if (preferredColor && getCoverContrastRatio(background, preferredColor) >= minContrast) {
        return preferredColor;
    }

    const lightColor = normalizeHexColor(light) || HOME_COLORS.surface;
    const darkColor = normalizeHexColor(dark) || HOME_COLORS.text;
    return getCoverContrastRatio(background, darkColor) >= getCoverContrastRatio(background, lightColor)
        ? darkColor
        : lightColor;
};

const getDefaultCoverTitleSize = (title, baseSize) => {
    const glyphCount = String(title || '').replace(/\s/g, '').length;
    if (glyphCount <= 3) {
        return baseSize;
    }
    if (glyphCount <= 5) {
        return Math.round(baseSize * 0.8);
    }
    if (glyphCount <= 7) {
        return Math.round(baseSize * 0.66);
    }
    return Math.round(baseSize * 0.54);
};

const getDefaultCoverPalette = (book, homeColors = HOME_COLORS) => {
    const generatedPalette = getGeneratedBookCoverPalette(book);
    const baseBackground = generatedPalette.bg;
    const background = (
        getCoverColorLuminance(baseBackground) < 0.5
        && getCoverContrastRatio(baseBackground, homeColors.surface) < 5
    )
        ? darkenHex(baseBackground, 0.12) || baseBackground
        : baseBackground;
    const accent = generatedPalette.accent;
    const isLightBackground = getCoverColorLuminance(background) >= 0.38;
    const title = getReadableCoverColor({
        background,
        preferred: generatedPalette.ink,
        light: homeColors.surface,
        dark: homeColors.text,
        minContrast: 5.8,
    });
    const author = getReadableCoverColor({
        background,
        preferred: generatedPalette.soft,
        light: homeColors.surface,
        dark: homeColors.text,
        minContrast: 4.5,
    });
    const rule = getReadableCoverColor({
        background,
        preferred: generatedPalette.soft,
        light: homeColors.surface,
        dark: homeColors.text,
        minContrast: 3.4,
    });

    return {
        background,
        spine: isLightBackground
            ? accent
            : darkenHex(accent, 0.32) || homeColors.accentDeep,
        title,
        author,
        rule,
        pattern: generatedPalette.pattern || generatedPalette.soft,
    };
};

// One tile of a generated cover's pattern: a square with some corners rounded
// all the way (see COVER_PATTERN_SHAPES in services/bookCoverColors.js).
const coverPatternTileRadii = (shape, size) => {
    switch (shape) {
        case 'topLeft': return { borderTopLeftRadius: size };
        case 'topRight': return { borderTopRightRadius: size };
        case 'bottomRight': return { borderBottomRightRadius: size };
        case 'bottomLeft': return { borderBottomLeftRadius: size };
        case 'leafRising': return { borderTopRightRadius: size, borderBottomLeftRadius: size };
        case 'leafFalling': return { borderTopLeftRadius: size, borderBottomRightRadius: size };
        default: return { borderRadius: size / 2 };
    }
};

// `artOnly` (list thumbnails): a book with no cover image shows its pattern
// over the whole cover, without the title label, which is too small to read
// at that size; the row beside it carries the title.
const BookCover = ({ book, width, height, style, titleStyle, artOnly = false }) => {
    const { t } = useTranslation();
    const { homeColors, styles } = useHomeTheme();
    const coverUri = typeof book?.cover === 'string' ? book.cover.trim() : '';
    const [failedCoverUri, setFailedCoverUri] = useState(null);
    // A library book not downloaded yet shows the small cover bundled with
    // the app (assets/data/public-domain/libraryMeta.js); the easy children's
    // books show it always, in place of the one in their file.
    const bundledCover = coverUri && coverUri === failedCoverUri
        ? libraryCoverFor(book?.publicLibraryId)
        : bundledCoverToShow(book);

    if (bundledCover) {
        return (
            <Image
                source={bundledCover}
                accessibilityLabel={getBookTitle(book, t)}
                fadeDuration={0}
                style={[styles.coverImage, style, { width, height }]}
            />
        );
    }

    if (coverUri && coverUri !== failedCoverUri) {
        return (
            <Image
                source={{ uri: coverUri }}
                accessibilityLabel={getBookTitle(book, t)}
                // No Android fade-in: a cover that mounts mid-swipe shows at once.
                fadeDuration={0}
                onError={() => setFailedCoverUri(coverUri)}
                style={[styles.coverImage, style, { width, height }]}
            />
        );
    }

    // No cover image: a tile pattern in the book's own two colours over a
    // cream label with the title and author.
    const palette = getDefaultCoverPalette(book, homeColors);
    const scaleX = width / DEFAULT_COVER_REF_WIDTH;
    const scaleY = height / DEFAULT_COVER_REF_HEIGHT;
    const scale = Math.min(scaleX, scaleY);
    const title = getBookTitle(book, t);
    const author = getBookAuthor(book, t);
    const tileSize = width / COVER_PATTERN_COLUMNS;
    const patternHeight = artOnly
        ? height
        : Math.min(tileSize * COVER_PATTERN_COLUMNS, Math.round(height * 0.68));
    const labelHeight = height - patternHeight;
    const tiles = getCoverPatternTiles(book);
    const rows = [];
    for (let index = 0; index < tiles.length; index += COVER_PATTERN_COLUMNS) {
        rows.push(tiles.slice(index, index + COVER_PATTERN_COLUMNS));
    }
    // A thumbnail is taller than the square pattern: repeat its rows down to
    // the bottom edge, so no plain band shows under it.
    if (artOnly && rows.length > 0) {
        const needed = Math.ceil(height / tileSize);
        for (let index = 0; rows.length < needed; index += 1) {
            rows.push(rows[index % rows.length]);
        }
    }
    const titleFontSize = Math.max(8, getDefaultCoverTitleSize(title, 22 * scale));
    const authorFontSize = Math.max(6, Math.round(11 * scale));
    // On the smallest thumbnails there is only room for the title.
    const showAuthor = !!author && labelHeight >= 44;

    return (
        <View
            accessibilityLabel={title}
            style={[styles.defaultCover, style, { width, height, backgroundColor: palette.background }]}
        >
            <View style={{ width, height: patternHeight, overflow: 'hidden' }}>
                {rows.map((row, rowIndex) => (
                    // eslint-disable-next-line react/no-array-index-key
                    <View key={rowIndex} style={styles.defaultCoverPatternRow}>
                        {row.map((shape, columnIndex) => (
                            <View
                                // eslint-disable-next-line react/no-array-index-key
                                key={columnIndex}
                                style={[
                                    { flex: 1, height: tileSize, backgroundColor: palette.pattern },
                                    coverPatternTileRadii(shape, tileSize),
                                ]}
                            />
                        ))}
                    </View>
                ))}
            </View>
            {artOnly ? null : (
            <View
                style={[
                    styles.defaultCoverLabel,
                    {
                        paddingHorizontal: Math.max(4, Math.round(16 * scaleX)),
                        gap: Math.max(1, Math.round(5 * scaleY)),
                    },
                ]}
            >
                <Text
                    numberOfLines={2}
                    adjustsFontSizeToFit
                    minimumFontScale={0.72}
                    style={[
                        styles.defaultCoverTitle,
                        hasKoreanText(title) ? styles.defaultCoverTitleKorean : styles.defaultCoverTitleDisplay,
                        titleStyle,
                        {
                            color: DEFAULT_COVER_LABEL_INK,
                            fontSize: titleFontSize,
                            lineHeight: Math.round(titleFontSize * 1.28),
                        },
                    ]}
                >
                    {title}
                </Text>
                {showAuthor ? (
                    <Text
                        numberOfLines={1}
                        style={[
                            styles.defaultCoverAuthor,
                            hasKoreanText(author) && styles.koreanInlineText,
                            {
                                color: DEFAULT_COVER_LABEL_MUTED,
                                fontSize: authorFontSize,
                                lineHeight: Math.max(9, Math.round(authorFontSize * 1.4)),
                                letterSpacing: Math.max(0.6, 2 * scale),
                            },
                        ]}
                    >
                        {author}
                    </Text>
                ) : null}
            </View>
            )}
        </View>
    );
};

const PreviewBookSpine = ({ book, height }) => {
    const { t } = useTranslation();
    const { styles } = useHomeTheme();
    const width = getPreviewSpineWidth(book);
    const spineColors = getPreviewSpineColors(book);
    const panelInsetX = Math.max(2, Math.round(width * (7 / 48)));
    const panelInsetY = Math.max(5, Math.round(height * 0.07));
    const ruleInsetX = Math.max(2, Math.round(width * 0.1));
    const ruleInsetY = Math.max(4, Math.round(height * 0.055));
    const fontSize = Math.min(14, Math.max(10, width * 0.34));
    const lineHeight = Math.max(12, Math.round(fontSize * 1.18));
    const titleInsetY = panelInsetY + PREVIEW_SPINE_TITLE_VERTICAL_INSET_EXTRA;
    const showTitle = width >= PREVIEW_SPINE_TITLE_MIN_WIDTH;
    const titleGlyphs = showTitle
        ? getPreviewSpineTitleGlyphs({
            title: getBookTitle(book, t),
            height,
            lineHeight,
            titleInsetY,
        })
        : [];

    return (
        <View
            pointerEvents="none"
            style={[
                styles.previewBookSpine,
                {
                    width,
                    height,
                    backgroundColor: spineColors.field,
                },
            ]}
        >
            <View
                style={[
                    styles.previewSpinePanel,
                    {
                        top: panelInsetY,
                        bottom: panelInsetY,
                        left: panelInsetX,
                        right: panelInsetX,
                        backgroundColor: spineColors.panel,
                    },
                ]}
            />
            <View
                style={[
                    styles.previewSpinePanelRule,
                    {
                        top: ruleInsetY,
                        bottom: ruleInsetY,
                        left: ruleInsetX,
                        right: ruleInsetX,
                        borderColor: spineColors.rule,
                    },
                ]}
            />
            <View style={styles.previewSpineSeam} />
            {titleGlyphs.length > 0 ? (
                <View
                    style={[
                        styles.previewSpineTitleBand,
                        {
                            top: titleInsetY,
                            bottom: titleInsetY,
                        },
                    ]}
                >
                    {titleGlyphs.map((glyph, glyphIndex) => (
                        <Text
                            key={`${getBookKey(book, 'preview')}-spine-glyph-${glyphIndex}`}
                            numberOfLines={1}
                            style={[
                                styles.previewSpineTitleGlyph,
                                {
                                    color: spineColors.title,
                                    fontSize,
                                    lineHeight,
                                },
                            ]}
                        >
                            {glyph}
                        </Text>
                    ))}
                </View>
            ) : null}
        </View>
    );
};

const EditCoverPreview = ({ book, cover }) => {
    const { styles } = useHomeTheme();

    return (
        <BookCover
            book={{ ...book, cover }}
            width={72}
            height={108}
            style={styles.coverPreview}
        />
    );
};

const buildPublicDomainLocalBook = (book, patch = {}) => {
    const publicLibrary = isPublicLibraryBook(book);
    const uri = patch.uri ?? book?.uri ?? null;
    const format = patch.format ?? book?.format ?? (publicLibrary ? 'epub' : 'txt');

    return {
        ...book,
        ...getPublicDomainBookCoverColors(book),
        ...patch,
        id: book?.id || `public-domain-${book?.publicDomainId}`,
        publicDomain: true,
        publicLibrary,
        publicLibraryId: book?.publicLibraryId ?? book?.public_library_id ?? null,
        publicLibraryStoragePath: book?.publicLibraryStoragePath ?? book?.storagePath ?? book?.storage_path ?? null,
        storagePath: book?.storagePath ?? book?.publicLibraryStoragePath ?? book?.storage_path ?? null,
        uri,
        format,
        downloaded: patch.downloaded ?? book?.downloaded ?? Boolean(uri),
        originalTitle: book?.originalTitle || book?.title,
        originalAuthor: book?.originalAuthor || book?.author,
        originalCover: book?.originalCover ?? book?.cover ?? null,
        originalFilename: book?.originalFilename || book?.original_filename || book?.storagePath?.split('/').pop() || book?.title,
        progress: patch.progress ?? book?.progress ?? 0,
        location: patch.location ?? book?.location ?? null,
        nativePosition: patch.nativePosition ?? book?.nativePosition ?? null,
        preprocessed: patch.preprocessed ?? book?.preprocessed ?? false,
        preprocessing: false,
    };
};

const readPublicLibraryBookMetadataPatch = async (book, uri) => {
    if (!uri) {
        return {};
    }

    const format = String(book?.format || 'epub').toLowerCase();
    const fallbackName = book?.originalFilename
        || book?.original_filename
        || book?.storagePath?.split('/').pop()
        || book?.publicLibraryStoragePath?.split('/').pop()
        || book?.title
        || '';
    // Read from the file once; later launches reuse the saved answer for as
    // long as the file is the same (services/bookFileDetails.js).
    const { metadata, coverColors } = await bookFileDetails({
        key: book?.storagePath || book?.publicLibraryStoragePath || book?.publicLibraryId || null,
        uri,
        read: async () => {
            const fromFile = format === 'pdf'
                ? await readPdfMetadata(uri, fallbackName)
                : await readEpubMetadata(uri, fallbackName);
            const fileCover = fromFile?.cover ?? book?.cover ?? null;
            const colors = fileCover
                ? await extractBookCoverColors({
                    coverUri: fileCover,
                    fallbackColor: book?.coverAccentColor || book?.coverColor,
                    cacheKey: `public-library:${book?.publicLibraryId || book?.storagePath || uri}`,
                })
                : {};
            return {
                // What decides whether this read is worth saving.
                cover: fromFile?.cover ?? null,
                wordCount: fromFile?.wordCount ?? null,
                metadata: {
                    title: fromFile?.title ?? null,
                    author: fromFile?.author ?? null,
                    cover: fromFile?.cover ?? null,
                    wordCount: fromFile?.wordCount ?? null,
                    language: fromFile?.language ?? null,
                },
                coverColors: colors,
            };
        },
    });
    const cover = metadata?.cover ?? book?.cover ?? null;

    return {
        cover,
        ...coverColors,
        originalCover: cover ?? book?.originalCover ?? null,
        // Missing values are stored empty; getBookTitle/getBookAuthor show the translated label.
        title: book?.title || metadata?.title || '',
        author: book?.author || metadata?.author || '',
        wordCount: book?.wordCount ?? metadata?.wordCount ?? null,
        language: normalizeBookLanguage(metadata?.language ?? book?.language ?? book?.targetLanguage ?? 'en'),
    };
};

const getBookStatusLabel = (book, t = tRuntime) => {
    if (book?.publicDomain) {
        return isBookDownloaded(book)
            ? t('home.readyToRead')
            : t('home.availableToDownload');
    }

    return t('home.progress');
};

const getBookFormatLabel = (book, t = tRuntime) => {
    if (book?.publicDomain && !isPublicLibraryBook(book)) {
        return t('home.publicDomainText');
    }

    return String(book?.format || 'epub').toUpperCase();
};

const PREVIEW_COVER_WIDTH = 112;
const PREVIEW_COVER_HEIGHT = 164;

const PreviewBookCover = ({ book }) => {
    const { styles } = useHomeTheme();

    return (
        <Book3D
            width={PREVIEW_COVER_WIDTH}
            height={PREVIEW_COVER_HEIGHT}
            radius={5}
        >
            <BookCover
                book={book}
                width={PREVIEW_COVER_WIDTH}
                height={PREVIEW_COVER_HEIGHT}
                style={styles.previewCover}
            />
        </Book3D>
    );
};

// One row of the facts card: the label on the left, the value on the right,
// a hairline above every row but the first.
const PreviewMetadataItem = ({ label, value, first = false }) => {
    const { styles } = useHomeTheme();

    return (
        <View style={[styles.previewMetaItem, !first && styles.previewMetaItemRule]}>
            <Text style={styles.previewMetaLabel} numberOfLines={1}>{label}</Text>
            <Text numberOfLines={2} style={styles.previewMetaValue}>{value}</Text>
        </View>
    );
};

const PreviewNoSnippet = () => {
    const { homeColors: HOME_COLORS, styles } = useHomeTheme();
    const { t } = useTranslation();

    return (
        <View style={styles.previewNoSnippet}>
            <MaterialIcons name="format-quote" size={24} color={HOME_COLORS.frame} />
            <Text style={styles.previewNoSnippetText}>
                {t('home.previewNoSnippet')}
            </Text>
        </View>
    );
};

const PreviewNoteCard = ({ note }) => {
    const { styles } = useHomeTheme();
    const { t } = useTranslation();
    const text = typeof note?.note === 'string' ? note.note.trim() : '';
    if (!text) return null;

    return (
        <View style={styles.previewNoteBlock}>
            <Text style={styles.previewSectionLabel}>{t('home.noteToSelfLabel')}</Text>
            <View style={styles.previewNoteCard}>
                <Text style={[
                    styles.previewNoteText,
                    hasKoreanText(text) && styles.previewNoteTextKorean,
                ]}>
                    {`“${text}”`}
                </Text>
            </View>
        </View>
    );
};

// Below this many behavioral events (reviews/lookups) theta is still mostly the
// self-report seed, so the ease number is a guess — mark it as an early estimate.
const EASE_CONFIDENT_EVENT_COUNT = 10;

const EASE_BAND_TONES = {
    comfortable: 'easy',
    approachable: 'easy',
    challenging: 'mid',
    difficult: 'mid',
};

const PreviewReadingEase = ({ readingEase }) => {
    const { homeColors: HOME_COLORS, styles } = useHomeTheme();
    const { colors: themeColors } = useTheme();
    const { t } = useTranslation();
    const percent = formatEasePercent(readingEase?.ease);
    const hasEstimate = percent != null;
    const bandKey = hasEstimate ? getEaseBandKey(readingEase.ease) : null;
    const bandTone = bandKey ? EASE_BAND_TONES[bandKey] : null;
    // Low confidence when the reader is still cold OR the estimate fell back to
    // the coarse single-band formula (no distribution — 3 possible values in ko).
    const isEarlyEstimate = hasEstimate && (
        (readingEase?.eventCount ?? 0) < EASE_CONFIDENT_EVENT_COUNT
        || readingEase?.easeSource === 'level'
    );

    return (
        <View style={styles.previewEaseBlock}>
            <Text style={styles.previewSectionLabel}>{t('home.readingEase')}</Text>
            <View style={styles.previewEaseCard}>
            {readingEase === undefined ? (
                // The size of the answer, so the page under it stays put.
                <Appear delay={MOTION.quick} style={styles.previewEaseLoading}>
                    <Placeholder colors={themeColors} width={72} height={20} style={styles.previewEaseLoadingNumber} />
                    <Placeholder colors={themeColors} height={6} radius={3} />
                    <View style={styles.previewEaseLoadingNote}>
                        <Placeholder colors={themeColors} height={11} />
                        <Placeholder colors={themeColors} height={11} />
                        <Placeholder colors={themeColors} height={11} />
                        <Placeholder colors={themeColors} width="64%" height={11} />
                    </View>
                </Appear>
            ) : hasEstimate ? (
                <>
                    <View style={styles.previewEaseHeader}>
                        <Text style={styles.previewEasePercent}>{`${isEarlyEstimate ? '~' : ''}${percent}%`}</Text>
                        {bandKey ? (
                            <Text
                                style={[
                                    styles.previewEaseBand,
                                    bandTone === 'easy' && styles.previewEaseBandEasy,
                                    bandTone === 'mid' && styles.previewEaseBandMid,
                                ]}
                            >
                                {t(`home.readingEaseBand.${bandKey}`)}
                            </Text>
                        ) : null}
                    </View>
                    <View style={styles.previewEaseRail}>
                        <View style={[styles.previewEaseFill, { width: `${percent}%` }]} />
                    </View>
                    <Text style={styles.previewEaseNote}>
                        {`${t('home.readingEaseNote', { percent })} ${isEarlyEstimate ? t('home.readingEaseEarlyHint') : t('home.readingEaseDisclaimer')}`}
                    </Text>
                </>
            ) : (
                <View style={styles.previewEaseEmpty}>
                    <MaterialIcons name="insights" size={22} color={HOME_COLORS.frame} />
                    <Text style={styles.previewEaseEmptyText}>{t('home.readingEaseUnavailable')}</Text>
                </View>
            )}
            </View>
        </View>
    );
};

const BookPreview = ({
    book,
    actionBusy = false,
    downloadProgress = null,
    isInLibrary = false,
    // undefined while it is being worked out, null when there is none.
    readingEase,
    latestNote = null,
    onBack,
    onRead,
    onAddToLibrary,
    onToggleFavorite,
    onDelete,
    onEdit,
}) => {
    const { t, language } = useTranslation();
    const { homeColors: HOME_COLORS, styles } = useHomeTheme();
    const safeAreaInsets = useSafeAreaInsets();
    const isPublicDomain = !!book?.publicDomain;
    const wordCount = getBookWordCount(book);
    const attributionNote = [
        book?.previewSource,
        book?.attributionCategory,
    ].filter(Boolean).join(' · ');
    const canReadBook = isBookDownloaded(book);
    const isDownloadingBook = !canReadBook && actionBusy;
    const bookState = isDownloadingBook
        ? 'downloading'
        : isPublicDomain
            ? 'public'
            : !canReadBook
                ? 'notdl'
                : 'default';
    const favorite = isBookFavorite(book);
    const showTag = bookState !== 'default';
    const tagText = bookState === 'public'
        ? getBookLicense(book) ?? t('home.publicDomainTag')
        : bookState === 'downloading'
            ? t('home.downloadingTag')
            : t('home.notOnDeviceTag');
    const showDownloadCta = bookState === 'notdl' && !isPublicDomain;
    const showDownloadingCta = bookState === 'downloading';
    // Bundled books: title/genre/blurb in the interface language (catalogI18n).
    const localizedCopy = localizePublicDomainBook(book, language);
    const genreValue = localizedCopy?.genre || (isPublicDomain ? t('common.unknown') : t('home.autoDetectionSoon'));
    // Six-level names via contentStrings; the 3-grade Korean names the reader
    // stores (초급/중급/고급) via localizeBookLevelLabel.
    const levelValue = localizeBookLevelLabel(localizedLevelLabel(
        book?.language,
        book?.difficulty || book?.bookLevel?.level || book?.bookLevel?.proficiency_level,
        language
    ), t) || t('common.unknown');
    const hasKnownDownloadSize = Number(book?.size) > 0;
    const downloadNote = hasKnownDownloadSize
        ? t('home.availableOfflineWithSize', { size: formatFileSize(book?.size, t) })
        : t('home.availableOffline');
    const normalizedDownloadProgress = clamp(
        typeof downloadProgress === 'number' ? downloadProgress : 0.4,
        0.08,
        1
    );
    const descriptionText = String(book?.description || book?.summary || '').trim();
    const snippetText = canReadBook || isPublicDomain ? String(localizedCopy?.snippet || '').trim() : '';
    const aboutText = descriptionText || snippetText;
    const showAbout = !!aboutText;
    const canStartReading = (canReadBook || isPublicDomain) && !actionBusy;
    const primaryLabel = showDownloadingCta
        ? t('home.downloadingTag')
        : showDownloadCta
            ? t('home.downloadToDevice')
            : t('home.startReading');
    const handlePrimaryPress = () => {
        if (showDownloadingCta || actionBusy) {
            return;
        }
        onRead?.();
    };
    const primaryDisabled = showDownloadingCta || (!showDownloadCta && !canStartReading);

    return (
        // The insets as numbers, there from the first frame: a SafeAreaView
        // measures itself first, and the header would drop as the page comes in.
        <View style={[styles.previewScreen, { paddingTop: safeAreaInsets.top }]}>
            <View style={styles.previewTopBar}>
                <TouchableOpacity
                    activeOpacity={Motion.pressedOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={t('home.backToLibrary')}
                    onPress={onBack}
                    style={styles.previewIconButton}
                >
                    <Feather name="chevron-left" size={24} color={HOME_COLORS.accent} />
                </TouchableOpacity>
                <View style={styles.previewTopSpacer} />
                {!isPublicDomain && canReadBook ? (
                    <TouchableOpacity
                        activeOpacity={Motion.pressedOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={t('common.edit')}
                        onPress={onEdit}
                        style={styles.previewIconButton}
                    >
                        <Feather name="edit-2" size={19} color={HOME_COLORS.accent} />
                    </TouchableOpacity>
                ) : null}
                {!isPublicDomain ? (
                    <TouchableOpacity
                        activeOpacity={Motion.pressedOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={t('common.delete')}
                        onPress={onDelete}
                        style={styles.previewIconButton}
                    >
                        <Feather name="trash-2" size={19} color={HOME_COLORS.accent} />
                    </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                    activeOpacity={Motion.pressedOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={favorite ? t('home.favorited') : t('home.favoriteBook')}
                    accessibilityState={{ selected: favorite }}
                    onPress={onToggleFavorite}
                    style={styles.previewIconButton}
                >
                    <MaterialIcons
                        name={favorite ? 'star' : 'star-border'}
                        size={24}
                        color={HOME_COLORS.accent}
                    />
                </TouchableOpacity>
            </View>

            <ScrollView
                style={styles.previewScroll}
                contentContainerStyle={[
                    styles.previewScrollContent,
                    { paddingBottom: 104 + safeAreaInsets.bottom },
                ]}
                showsVerticalScrollIndicator={false}
            >
                <View style={styles.previewHero}>
                    <PreviewBookCover book={book} />
                    <View style={styles.previewHeroCopy}>
                        <Text
                            numberOfLines={3}
                            style={[
                                styles.previewTitle,
                                hasKoreanText(getBookTitle(book, t)) && styles.previewTitleKorean,
                            ]}
                        >
                            {getBookTitle(book, t)}
                        </Text>
                        <Text
                            numberOfLines={2}
                            style={[
                                styles.previewAuthor,
                                hasKoreanText(getBookAuthor(book, t)) && styles.koreanInlineText,
                            ]}
                        >
                            {getBookAuthor(book, t)}
                        </Text>
                        {getOriginalBookCredit(book, t) ? (
                            <Text style={styles.previewOriginalCredit} numberOfLines={2}>
                                {getOriginalBookCredit(book, t)}
                            </Text>
                        ) : null}
                        {showTag ? (
                            <View style={styles.previewTagWrap}>
                                <Text style={styles.previewTagText}>{tagText}</Text>
                            </View>
                        ) : null}
                    </View>
                </View>

                {canReadBook ? <PreviewNoteCard note={latestNote} /> : null}

                {showDownloadCta ? (
                    <Text style={styles.previewDownloadNote}>{downloadNote}</Text>
                ) : null}

                {showDownloadingCta ? (
                    <View style={styles.previewDownloadBlock}>
                        <View style={styles.previewDownloadProgressRail}>
                            <MovingFill
                                percent={Math.round(normalizedDownloadProgress * 100)}
                                style={styles.previewDownloadProgressFill}
                            />
                        </View>
                    </View>
                ) : null}

                {/* The blurb first, so what the book is about is the first
                    thing seen; the stats follow. */}
                <View style={styles.previewAboutSection}>
                    <Text style={styles.previewSectionLabel}>{t('home.aboutTheStory')}</Text>
                    {showAbout ? (
                        <>
                            <Text style={styles.previewSnippetText}>{aboutText}</Text>
                            {attributionNote ? (
                                <Text style={styles.previewAttributionText}>
                                    {attributionNote}
                                </Text>
                            ) : null}
                        </>
                    ) : (
                        <PreviewNoSnippet />
                    )}
                </View>

                <PreviewReadingEase readingEase={readingEase} />

                <View style={styles.previewMetaGrid}>
                    <PreviewMetadataItem first label={t('home.length')} value={formatWordCount(wordCount, t)} />
                    <PreviewMetadataItem label={t('home.level')} value={levelValue} />
                    <PreviewMetadataItem label={t('home.genre')} value={genreValue} />
                    <PreviewMetadataItem label={t('home.lastOpened')} value={formatPreviewDateTime(book?.lastOpenedAt, t, language)} />
                </View>

            </ScrollView>

            <View style={[styles.previewBottomBar, { paddingBottom: Spacing.xl3 + safeAreaInsets.bottom }]}>
                {isPublicDomain ? (
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityState={{ selected: isInLibrary, disabled: actionBusy && !isInLibrary }}
                        activeOpacity={Motion.pressedOpacity}
                        disabled={actionBusy && !isInLibrary}
                        onPress={isInLibrary ? onDelete : onAddToLibrary}
                        style={[
                            styles.previewSecondaryButton,
                            isInLibrary && styles.previewSecondaryButtonActive,
                        ]}
                    >
                        {isInLibrary ? (
                            <Feather name="check" size={16} color={HOME_COLORS.text} />
                        ) : null}
                        <Text style={styles.previewSecondaryButtonText} numberOfLines={1}>
                            {isInLibrary
                                ? t('home.onYourShelf')
                                : actionBusy ? t('home.addingToLibrary') : t('home.addToShelf')}
                        </Text>
                    </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityState={{ disabled: primaryDisabled, busy: showDownloadingCta }}
                    activeOpacity={Motion.pressedOpacity}
                    disabled={primaryDisabled}
                    onPress={handlePrimaryPress}
                    style={[
                        styles.previewPrimaryButton,
                        primaryDisabled && styles.previewPrimaryButtonDisabled,
                    ]}
                >
                    {showDownloadingCta ? (
                        <LoadingDots size={5} gap={5} color={HOME_COLORS.onAccent} />
                    ) : showDownloadCta ? (
                        <Feather name="download" size={18} color={HOME_COLORS.onAccent} />
                    ) : null}
                    <Text style={styles.previewPrimaryButtonText} numberOfLines={1}>{primaryLabel}</Text>
                </TouchableOpacity>
            </View>
        </View>
    );
};

// One cover in the featured carousel. Memoized so the active-book state
// changing mid-swipe doesn't re-render every cover.
const FeaturedCarouselItem = memo(({
    book,
    index,
    isLast,
    scrollX,
    snapInterval,
    coverWidth,
    coverHeight,
    onPressRef,
}) => {
    const { t } = useTranslation();
    const { styles } = useHomeTheme();
    const inputRange = [
        (index - 1) * snapInterval,
        index * snapInterval,
        (index + 1) * snapInterval,
    ];
    const scale = scrollX.interpolate({
        inputRange,
        outputRange: [HERO_SIDE_BOOK_SCALE, 1, HERO_SIDE_BOOK_SCALE],
        extrapolate: 'clamp',
    });
    const emphasis = scrollX.interpolate({
        inputRange,
        outputRange: [0, 1, 0],
        extrapolate: 'clamp',
    });
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={getBookTitle(book, t)}
            onPress={() => onPressRef.current?.(book, index)}
            style={[
                styles.heroItem,
                { width: coverWidth, marginRight: isLast ? 0 : HERO_ITEM_GAP },
            ]}
        >
            <Animated.View style={{ transform: [{ scale }] }}>
                <Book3D
                    width={coverWidth}
                    height={coverHeight}
                    radius={6}
                    shadowOpacity={emphasis}
                >
                    <BookCover
                        book={book}
                        width={coverWidth}
                        height={coverHeight}
                        style={styles.heroCover}
                    />
                </Book3D>
            </Animated.View>
        </Pressable>
    );
});

// The book a daily read's cover is drawn from before it is written.
const unmadeRead = (kind, reads, t) => (kind === 'classic'
    ? {
        id: `daily-classic-${reads?.selectedBook?.id}`,
        title: reads?.selectedBook?.title || t('home.dailyReads.classic'),
        author: t('home.dailyReads.title'),
    }
    : { id: 'daily-article', title: t('home.dailyReads.article'), author: t('home.dailyReads.title') });

// The top of Home: today's article, the reader's own book and a classic, in
// that order. Without daily reads (`reads` null: another language, a guest) the
// classic is a free book near their level (`classicBook`), and the article says
// it isn't there yet.
const FeaturedBookCarousel = ({
    book: ownBook,
    reads = null,
    classicBook = null,
    screenWidth,
    onResumeBook,
    onPressBook,
    onOpenReading,
    opening = false,
}) => {
    const { t, language } = useTranslation();
    const { homeColors: HOME_COLORS, styles } = useHomeTheme();
    const scrollRef = useRef(null);

    const slots = useMemo(() => {
        const readSlot = (kind) => ({
            kind,
            book: reads?.[kind].reading ? adaptedBookEntry(reads[kind].reading) : unmadeRead(kind, reads, t),
        });
        return [
            readSlot('article'),
            ...(ownBook ? [{ kind: 'book', book: ownBook }] : []),
            ...(reads ? [readSlot('classic')] : classicBook ? [{ kind: 'classic', book: classicBook }] : []),
        ];
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ownBook, classicBook, Boolean(reads), reads?.article.reading?.id, reads?.classic.reading?.id, reads?.selectedBook?.id, t]);

    const coverWidth = Math.round(screenWidth * HERO_COVER_WIDTH_RATIO);
    const coverHeight = Math.round(coverWidth * HERO_COVER_ASPECT_RATIO);
    const snapInterval = coverWidth + HERO_ITEM_GAP;
    const sidePadding = Math.max(0, Math.round((screenWidth - coverWidth) / 2));

    const count = slots.length;
    // The reader's own book leads.
    const firstIndex = Math.max(0, slots.findIndex((slot) => slot.kind === 'book'));
    const [activeIndex, setActiveIndex] = useState(firstIndex);
    const scrollX = useRef(new Animated.Value(firstIndex * snapInterval)).current;

    useEffect(() => {
        if (firstIndex > 0) {
            scrollRef.current?.scrollTo({ x: firstIndex * snapInterval, animated: false });
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const clampedIndex = clamp(activeIndex, 0, count - 1);
    const active = slots[clampedIndex];
    // A book that can be opened as it is: theirs, or a free classic.
    const isBook = active.kind === 'book' || active.book === classicBook;
    const read = active.kind === 'book' ? null : reads?.[active.kind] ?? null;

    const handleScroll = (event) => {
        const offset = event.nativeEvent.contentOffset.x;
        const nearest = clamp(Math.round(offset / snapInterval), 0, count - 1);
        setActiveIndex((current) => (current === nearest ? current : nearest));
    };

    const goTo = (index) => scrollRef.current?.scrollTo({ x: index * snapInterval, animated: true });

    // Read through a ref so the memoized covers keep a stable prop.
    const onPressRef = useRef(null);
    onPressRef.current = (book, index) => {
        if (index !== clampedIndex) {
            goTo(index);
        } else if (isBook) {
            onPressBook(book, clampedIndex);
        } else if (read?.reading) {
            onOpenReading(read.reading);
        }
    };

    // The line under the switch, and the one button, for the cover in front.
    let meta;
    let action;
    if (active.kind === 'book') {
        const percent = Math.round(getBookProgress(active.book) * 100);
        const wordCount = getBookWordCount(active.book);
        meta = [
            percent >= 100 ? t('finished.badge') : `${percent}%`,
            wordCount ? formatWordCount(wordCount, t) : null,
        ].filter(Boolean).join(' · ');
        action = { label: t('home.resume'), onPress: () => onResumeBook(active.book), busy: opening };
    } else if (isBook) {
        const { book } = active;
        const level = localizeBookLevelLabel(localizedLevelLabel(
            book.language, book.difficulty || book.bookLevel?.level || book.bookLevel?.proficiency_level, language
        ), t);
        const wordCount = getBookWordCount(active.book);
        meta = [
            level || null,
            wordCount ? formatWordCount(wordCount, t) : null,
        ].filter(Boolean).join(' · ');
        action = { label: t('home.dailyReads.read'), onPress: () => onResumeBook(active.book), busy: opening };
    } else if (!read) {
        meta = t('home.dailyReads.notYet');
        action = { label: t('home.dailyReads.read'), disabled: true };
    } else {
        if (read.making) {
            meta = t('home.dailyReads.making');
        } else if (active.kind === 'article') {
            meta = read.reading
                ? t('home.dailyReads.fromWikipedia', { title: read.reading.source?.title || read.reading.heading })
                : t('home.dailyReads.subtitle');
        } else if (read.reading) {
            meta = t('home.dailyReads.nextTomorrow');
        } else {
            meta = reads.allRead
                ? t('home.dailyReads.allRead')
                : t('home.dailyReads.episode', { episode: reads.episode, total: reads.selectedBook?.episodes });
        }
        const makeLabel = active.kind === 'article' ? t('home.dailyReads.adapt') : t('home.dailyReads.prepareEpisode');
        action = read.reading
            ? { label: t('home.dailyReads.read'), onPress: () => onOpenReading(read.reading), busy: opening }
            : {
                label: read.error ? t('home.dailyReads.tryAgain') : makeLabel,
                onPress: read.make,
                busy: read.making,
                disabled: !read.canMake,
            };
    }
    const resting = action.busy || action.disabled;

    return (
        <View style={styles.heroSection}>
            <Animated.ScrollView
                ref={scrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                decelerationRate="fast"
                snapToInterval={snapInterval}
                snapToAlignment="start"
                contentContainerStyle={[
                    styles.heroScrollContent,
                    { paddingHorizontal: sidePadding },
                ]}
                contentOffset={{ x: firstIndex * snapInterval, y: 0 }}
                onScroll={Animated.event(
                    [{ nativeEvent: { contentOffset: { x: scrollX } } }],
                    { useNativeDriver: true, listener: handleScroll }
                )}
                scrollEventThrottle={16}
            >
                {slots.map((slot, index) => (
                    <FeaturedCarouselItem
                        key={slot.kind}
                        book={slot.book}
                        index={index}
                        isLast={index === count - 1}
                        scrollX={scrollX}
                        snapInterval={snapInterval}
                        coverWidth={coverWidth}
                        coverHeight={coverHeight}
                        onPressRef={onPressRef}
                    />
                ))}
            </Animated.ScrollView>

            <HeroSwitch
                options={slots.map((slot) => ({
                    id: slot.kind,
                    label: slot.kind === 'book' ? t('home.book') : t(`home.dailyReads.${slot.kind}`),
                }))}
                activeId={active.kind}
                scrollX={scrollX}
                snapInterval={snapInterval}
                onPick={goTo}
            />

            {/* The cover already carries the title and author, so they are
                not repeated under it. */}
            <View style={styles.heroMeta}>
                <Text style={styles.heroMetaText} accessibilityLiveRegion={read ? 'polite' : 'none'}>{meta}</Text>
                {/* Greys out with a spinner the moment it's pressed: opening a
                    free book copies it in first, which takes a moment. */}
                <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={action.label}
                    accessibilityState={{ busy: Boolean(action.busy), disabled: Boolean(resting) }}
                    activeOpacity={Motion.pressedOpacity}
                    disabled={Boolean(resting)}
                    onPress={action.onPress}
                    style={[styles.heroResumeButton, resting && styles.heroResumeButtonOpening]}
                >
                    <Text style={[styles.heroResumeText, resting && styles.heroResumeTextOpening]}>
                        {action.label}
                    </Text>
                    {action.busy ? (
                        <LoadingDots size={5} gap={5} color={HOME_COLORS.tertiary} />
                    ) : (
                        <Feather
                            name="arrow-right"
                            size={17}
                            color={action.disabled ? HOME_COLORS.tertiary : HOME_COLORS.onAccent}
                        />
                    )}
                </TouchableOpacity>
                {read?.error && !read.reading && !read.making ? <Text style={styles.heroError}>{read.error}</Text> : null}
                {read && !read.reading && !read.making ? <DailyReadSetup kind={active.kind} reads={reads} /> : null}
            </View>
        </View>
    );
};

// The top of Home. The daily reads are watched here rather than in Home, which
// would redraw the whole shelf for every letter of a topic.
const HomeHero = ({ book, ownerId, profileId, language, ...rest }) => {
    const reads = useDailyReads({ ownerId, profileId, language });
    // An empty shelf suggests its first book below instead.
    if (!book && !reads) return null;
    return (
        <FeaturedBookCarousel
            key={`${language}:${reads ? 'reads' : 'books'}:${book ? getBookKey(book, 'featured') : ''}`}
            book={book}
            reads={reads}
            {...rest}
        />
    );
};

// Moves what is around a change of height in the shelf (a folder opening, a
// book filed away). iPhone only: Android has no layout animation switched on,
// so there the shelf fades (see shelfRevision).
const animateShelfLayout = () => {
    if (Platform.OS !== 'ios') return;
    LayoutAnimation.configureNext({
        duration: MOTION.standard,
        update: { type: LayoutAnimation.Types.easeInEaseOut },
    });
};

// Rows the shape of the shelf's, while a list is on its way.
const ShelfPlaceholder = ({ label, rows = 5 }) => {
    const { styles } = useHomeTheme();
    const { colors: themeColors } = useTheme();
    return (
        <Appear
            delay={MOTION.quick}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={label}
            style={styles.bookRows}
        >
            {Array.from({ length: rows }, (_, index) => (
                <View key={index} style={[styles.bookRow, index === rows - 1 && styles.bookRowLast]}>
                    <Placeholder colors={themeColors} width={ROW_COVER_WIDTH} height={ROW_COVER_HEIGHT} radius={3} />
                    <View style={styles.placeholderCopy}>
                        <Placeholder colors={themeColors} width={index % 2 ? '58%' : '74%'} height={14} />
                        <Placeholder colors={themeColors} width="40%" height={11} />
                    </View>
                </View>
            ))}
        </Appear>
    );
};

// How far along something is, moving to each new value rather than jumping.
const MovingFill = ({ percent, style }) => {
    const reduceMotion = useReduceMotion();
    const value = useRef(new Animated.Value(percent)).current;
    useEffect(() => {
        Animated.timing(value, {
            toValue: percent,
            duration: reduceMotion ? 0 : MOTION.standard,
            easing: MOTION.easing,
            useNativeDriver: false,
        }).start();
    }, [percent, reduceMotion, value]);
    return (
        <Animated.View
            style={[style, {
                width: value.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'], extrapolate: 'clamp' }),
            }]}
        />
    );
};

const Home = ({ books, setBooks, currentBook, setCurrentBook, setPreprocessOnOpen, navigation, user }) => {
    const { t, language } = useTranslation();
    const interfaceLanguage = language;
    const { languageSettingsReady, targetLanguage, setTargetLanguage, switchProfile, activeProfileId } = useAppContext();
    const { activeOwnerId, syncPaused, syncGeneration } = useLocalOwner();
    const { colors: themeColors } = useTheme();
    const colors = themeColors;
    const safeAreaInsets = useSafeAreaInsets();
    const navigationButtonsInset = useNavigationButtonsInset();
    const HOME_COLORS = useMemo(() => createHomeColors(colors), [colors]);
    const styles = useMemo(() => createStyles(HOME_COLORS, colors), [HOME_COLORS, colors]);
    const themedTabBarStyle = useMemo(() => createTabBarBaseStyle(colors), [colors]);
    const segmentStyles = useMemo(() => createReaderSettingsControlStyles(colors), [colors]);
    const homeThemeValue = useMemo(() => ({
        homeColors: HOME_COLORS,
        styles,
    }), [HOME_COLORS, styles]);
    const [editBook, setEditBook] = useState(null);
    const [editDraft, setEditDraft] = useState({ title: '', author: '', cover: '' });
    const [activeLibraryTab, setActiveLibraryTab] = useState('Books');
    const [activeBookFilter, setActiveBookFilter] = useState('all');
    // Rows by default: the title, author and the rest of what's known about
    // each book, rather than covers alone.
    const [collectionViewMode, setCollectionViewMode] = useState('list');
    const [activePublicDomainSort, setActivePublicDomainSort] = useState('ease');
    const [publicDomainSortDirection, setPublicDomainSortDirection] = useState('asc');
    const [publicLibraryBooks, setPublicLibraryBooks] = useState([]);
    const [publicLibraryLoading, setPublicLibraryLoading] = useState(false);
    const [publicLibraryError, setPublicLibraryError] = useState(null);
    // Counts the tries, so asking again loads it again.
    const [publicLibraryAttempt, setPublicLibraryAttempt] = useState(0);
    const [publicLibraryDiagnostics, setPublicLibraryDiagnostics] = useState(makePublicLibraryDiagnostics());
    const [publicLibraryDownloadStates, setPublicLibraryDownloadStates] = useState({});
    const [activeBookMenuKey, setActiveBookMenuKey] = useState(null);
    const [songs, setSongs] = useState([]);
    const [songsLoaded, setSongsLoaded] = useState(false);
    const [downloadingBookId, setDownloadingBookId] = useState(null);
    // Synchronous record of in-flight downloads (keyed by bookKey). The
    // downloadingBookId state lags a render behind, so two quick taps could
    // both pass a state check and download the same book twice.
    const downloadsInFlightRef = useRef(new Set());
    const [selectedSongId, setSelectedSongId] = useState(null);
    // The open song is the one on the phone: { title, artist }. Its lyrics
    // follow the music app instead of a video.
    const [followedSong, setFollowedSong] = useState(null);
    const [hiddenPlayingKey, setHiddenPlayingKey] = useState(null);
    // The playing song its lyrics are being looked for on the web.
    const [webSearchSong, setWebSearchSong] = useState(null);
    const [playingInviteOpen, setPlayingInviteOpen] = useState(false);
    const [selectedBookPreview, setSelectedBookPreview] = useState(null);
    // undefined until it has been worked out for the book on the page.
    const [previewReadingEase, setPreviewReadingEase] = useState(undefined);
    const [previewNote, setPreviewNote] = useState(null);
    // The page goes without its slide when a book is opening over it.
    const pageLeavesAtOnceRef = useRef(false);
    useEffect(() => {
        if (selectedSongId || selectedBookPreview) pageLeavesAtOnceRef.current = false;
    }, [selectedSongId, selectedBookPreview]);

    // Android hardware back closes the full-screen book preview instead of
    // exiting the app (Home is the tab-navigator root, so back would otherwise
    // fall through and quit). Only registers while a preview is open and Home
    // is in view: hidden, it would swallow every back press on another tab.
    useFocusEffect(useCallback(() => {
        if (!selectedBookPreview) {
            return undefined;
        }
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            setSelectedBookPreview(null);
            return true;
        });
        return () => subscription.remove();
    }, [selectedBookPreview]));

    // Android hardware back closes the full-screen song reader and returns to
    // Home instead of exiting the app. Only registers while a song is open.
    useFocusEffect(useCallback(() => {
        if (!selectedSongId) {
            return undefined;
        }
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            setSelectedSongId(null);
            return true;
        });
        return () => subscription.remove();
    }, [selectedSongId]));
    // Folders on "Your books" (services/bookFolders.js). openFolderId is the
    // folder being looked into; folderSheet is what the folder sheet is asked
    // to do (file a book, name a new folder, rename one), or null when closed.
    const [bookFolders, setBookFolders] = useState([]);
    const [openFolderId, setOpenFolderId] = useState(null);
    const [folderSheet, setFolderSheet] = useState(null);
    // Goes up as folders change on Android, where the shelf fades instead of
    // sliding into its new order.
    const [shelfRevision, setShelfRevision] = useState(0);
    // The shelf fades back in when a folder is closed, not when it first shows.
    const folderVisitedRef = useRef(false);
    if (openFolderId) folderVisitedRef.current = true;
    // Android hardware back steps out of an open folder first.
    useFocusEffect(useCallback(() => {
        if (!openFolderId || selectedBookPreview || selectedSongId) {
            return undefined;
        }
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            animateShelfLayout();
            setOpenFolderId(null);
            return true;
        });
        return () => subscription.remove();
    }, [openFolderId, selectedBookPreview, selectedSongId]));
    const [showAddSongModal, setShowAddSongModal] = useState(false);
    // A song just added from the add screen opens with its video playing.
    const [autoPlaySongId, setAutoPlaySongId] = useState(null);
    const songCloudSyncOwnerRef = useRef(null);
    const songStorageLimitAlertedRef = useRef(false);
    // Tracks which storage key (owner + target language) the current `songs`
    // state was loaded for. The persist effect writes only when this matches the
    // active key, so a target-language switch never flushes the previous
    // language's songs into the new language's key (which erased them).
    const loadedSongsStorageKeyRef = useRef(null);
    const activeOwnerIdRef = useRef(activeOwnerId);
    activeOwnerIdRef.current = activeOwnerId;
    const targetLanguageRef = useRef(targetLanguage);
    targetLanguageRef.current = targetLanguage;
    const publicDomainBookPressRef = useRef(null);
    const { width } = useWindowDimensions();
    // The pill rises above the navigation buttons; the shelf's end clears it
    // by the same amount.
    const pageEndRoom = HOME_PILL_CLEARANCE + navigationButtonsInset;
    // Where the page is scrolled to, and the shelf's place in it. Kept in refs:
    // only a change of tab needs them.
    const scrollY = useRef(new Animated.Value(0)).current;
    const scrollOffsetRef = useRef(0);
    const viewportHeightRef = useRef(0);
    const contentHeightRef = useRef(0);
    const pageScrollRef = useRef(null);
    const shelfTopRef = useRef(0);
    const [shelfMinHeight, setShelfMinHeight] = useState(0);
    const onHomeScroll = useMemo(() => Animated.event(
        [{ nativeEvent: { contentOffset: { y: scrollY } } }],
        {
            useNativeDriver: true,
            listener: (event) => { scrollOffsetRef.current = event.nativeEvent.contentOffset.y; },
        }
    ), [scrollY]);
    // The shelf is at least tall enough to reach the bottom of the screen from
    // where the page is scrolled to, so a shorter tab doesn't pull the page
    // (and the tabs just pressed) down the screen.
    const holdShelf = useCallback(() => {
        const reach = scrollOffsetRef.current + viewportHeightRef.current - shelfTopRef.current - pageEndRoom;
        setShelfMinHeight(Math.max(0, Math.ceil(reach)));
    }, [pageEndRoom]);
    // Scrolled back up: only as much of it as is still needed.
    const trimShelf = useCallback(() => {
        setShelfMinHeight((current) => {
            if (current === 0) return current;
            const reach = scrollOffsetRef.current + viewportHeightRef.current - shelfTopRef.current - pageEndRoom;
            return Math.max(0, Math.min(current, Math.ceil(reach)));
        });
    }, [pageEndRoom]);
    // The first shelf shown is simply there; the ones picked after fade in.
    const shelfChangedRef = useRef(false);
    const pickShelf = (tab) => {
        shelfChangedRef.current = true;
        holdShelf();
        setActiveBookMenuKey(null);
        setActiveLibraryTab(tab === 'songs' ? 'Songs' : 'Books');
        if (tab !== 'songs') setActiveBookFilter(tab === 'public-domain' ? 'public-domain' : 'all');
    };
    const pickViewMode = (mode) => {
        shelfChangedRef.current = true;
        holdShelf();
        setCollectionViewMode(mode);
    };
    const {
        isImporting,
        importProgress,
        openingBookUri,
        pdfCoverPrompt,
        pdfCoverPageInput,
        setPdfCoverPageInput,
        choosePdfCoverDefault,
        choosePdfCoverNone,
        choosePdfCoverCustom,
        addBook,
        confirmAddBook,
        importOpenedBook,
        handlePress,
    } = useBooks({
        books,
        setBooks,
        setCurrentBook,
        onBookImported: () => {},
        ownerId: activeOwnerId,
        targetLanguage,
        setTargetLanguage,
    });

    // Books opened in Noeul from another app, imported once Home is showing.
    const isFocused = useIsFocused();
    const nowPlaying = useNowPlaying({ language: normalizeBookLanguage(targetLanguage), active: isFocused });
    // A hidden screen isn't scrolled back when its content gets shorter (a book
    // opened from the long library list puts My books on the shelf), which
    // would leave the page blank on the way back.
    useEffect(() => {
        const end = Math.max(0, contentHeightRef.current - viewportHeightRef.current);
        if (isFocused && contentHeightRef.current > 0 && scrollOffsetRef.current > end) {
            pageScrollRef.current?.scrollTo({ y: end, animated: false });
        }
    }, [isFocused]);
    useOpenedBookFiles(importOpenedBook, isFocused && !isImporting);

    // The finishing screen for a book just read to the end (services/bookFinished).
    const [finishedBookUri, setFinishedBookUri] = useState(null);
    const [finishedStats, setFinishedStats] = useState(null);
    const [finishedAnnouncements, setFinishedAnnouncements] = useState(0);
    useEffect(() => subscribeBookFinished(() => setFinishedAnnouncements((count) => count + 1)), []);
    useEffect(() => {
        if (!isFocused || finishedBookUri) return;
        const uri = takeFinishedBook();
        if (uri) setFinishedBookUri(uri);
    }, [finishedAnnouncements, finishedBookUri, isFocused]);
    const finishedBook = useMemo(() => (
        finishedBookUri ? books.find((book) => book.uri === finishedBookUri) ?? null : null
    ), [books, finishedBookUri]);
    useEffect(() => {
        setFinishedStats(null);
        if (!finishedBook) return undefined;
        let active = true;
        getBookFinishCounts({
            ownerId: activeOwnerId,
            profileId: activeProfileId,
            language: finishedBook.language ?? targetLanguage,
            bookUri: finishedBook.uri,
        })
            .catch(() => ({ lookedUp: 0, saved: 0, days: 0 }))
            .then((counts) => {
                if (active) setFinishedStats({ wordCount: Number(finishedBook.wordCount) || null, ...counts });
            });
        return () => { active = false; };
        // Once per finished book; later changes to the book don't reload it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [finishedBook?.uri]);

    const languageFilteredBooks = useMemo(() => (
        // Daily adapted readings have their own place (the carousel), not a shelf spot.
        books.filter((book) => !book?.adaptedReading && normalizeBookLanguage(book?.language ?? 'ko') === targetLanguage)
    ), [books, targetLanguage]);

    // The current book is kept in the target language by the app shell
    // (services/currentBookForLanguage.js), which runs while Home is hidden.

    useEffect(() => {
        setSelectedSongId(null);
        setSelectedBookPreview(null);
        setShowAddSongModal(false);
    }, [targetLanguage]);

    const homeGridContentWidth = Math.max(width - (HOME_CONTENT_HORIZONTAL_PADDING * 2), 0);
    const bookTileWidth = Math.max(
        Math.floor((homeGridContentWidth - (BOOK_GRID_GAP * (BOOK_GRID_COLUMNS - 1))) / BOOK_GRID_COLUMNS),
        0
    );
    const bookCoverHeight = Math.round(bookTileWidth * 1.5);
    const useRemotePublicLibrary = targetLanguage === 'en';
    const bundledPublicDomainBooks = useMemo(() => getPublicDomainBooks(targetLanguage), [targetLanguage]);
    const publicDomainBooks = useMemo(() => (
        useRemotePublicLibrary ? publicLibraryBooks : bundledPublicDomainBooks
    ), [bundledPublicDomainBooks, publicLibraryBooks, useRemotePublicLibrary]);

    useEffect(() => {
        let isActive = true;

        if (!languageSettingsReady || !useRemotePublicLibrary) {
            setPublicLibraryBooks([]);
            setPublicLibraryDownloadStates({});
            setPublicLibraryError(null);
            setPublicLibraryLoading(false);
            setPublicLibraryDiagnostics(makePublicLibraryDiagnostics({
                stage: languageSettingsReady ? 'inactive' : 'waiting-language-settings',
                detail: languageSettingsReady
                    ? t('home.libraryOnlyEnglishDetail')
                    : t('home.libraryWaitingLanguageDetail'),
                targetLanguage,
            }));
            return () => {
                isActive = false;
            };
        }

        const loadPublicLibrary = async () => {
            setPublicLibraryLoading(true);
            setPublicLibraryError(null);
            setPublicLibraryDiagnostics(makePublicLibraryDiagnostics({
                stage: 'fetching-rows',
                detail: t('home.libraryQueryingDetail'),
                targetLanguage,
            }));

            try {
                const libraryBooks = await fetchPublicLibrary(targetLanguage);
                const downloadStates = {};
                let checkedCount = 0;

                if (isActive) {
                    setPublicLibraryDiagnostics(makePublicLibraryDiagnostics({
                        stage: 'checking-local-files',
                        detail: t('home.libraryRowsCheckingDetail', { count: libraryBooks.length }),
                        targetLanguage,
                        rowCount: libraryBooks.length,
                        checkedCount,
                    }));
                }

                for (const book of libraryBooks) {
                    const storagePath = book.storagePath ?? book.publicLibraryStoragePath;
                    if (storagePath) {
                        downloadStates[book.publicLibraryId] = await isPublicLibraryBookDownloaded(storagePath, book.format);
                    }
                    checkedCount += 1;

                    if (isActive) {
                        setPublicLibraryDiagnostics(makePublicLibraryDiagnostics({
                            stage: 'checking-local-files',
                            detail: t('home.libraryCheckedDetail', { checked: checkedCount, total: libraryBooks.length }),
                            targetLanguage,
                            rowCount: libraryBooks.length,
                            checkedCount,
                            downloadedCount: Object.values(downloadStates).filter(Boolean).length,
                        }));
                    }
                }

                if (!isActive) {
                    return;
                }

                setPublicLibraryBooks(libraryBooks);
                setPublicLibraryDownloadStates((current) => ({
                    ...downloadStates,
                    ...current,
                }));
                setPublicLibraryDiagnostics(makePublicLibraryDiagnostics({
                    stage: 'ready',
                    detail: t('home.libraryLoadedDetail', {
                        total: libraryBooks.length,
                        local: Object.values(downloadStates).filter(Boolean).length,
                    }),
                    targetLanguage,
                    rowCount: libraryBooks.length,
                    checkedCount,
                    downloadedCount: Object.values(downloadStates).filter(Boolean).length,
                }));
            } catch (error) {
                if (!isActive) {
                    return;
                }

                console.warn('[Home] Failed to load public library:', error?.message ?? error);
                setPublicLibraryBooks([]);
                setPublicLibraryDownloadStates({});
                setPublicLibraryError(error);
                setPublicLibraryDiagnostics(makePublicLibraryDiagnostics({
                    stage: 'error',
                    detail: t('home.libraryLoadFailedDetail'),
                    targetLanguage,
                    errorMessage: error?.message || String(error),
                }));
            } finally {
                if (isActive) {
                    setPublicLibraryLoading(false);
                }
            }
        };

        loadPublicLibrary();

        return () => {
            isActive = false;
        };
    }, [languageSettingsReady, publicLibraryAttempt, targetLanguage, useRemotePublicLibrary]);

    useEffect(() => {
        if (!languageSettingsReady || !useRemotePublicLibrary) {
            return undefined;
        }

        let isActive = true;
        downloadFeaturedBooks(targetLanguage, (book) => {
            if (!isActive) {
                return;
            }

            setPublicLibraryDownloadStates((current) => ({
                ...current,
                [book.publicLibraryId]: true,
            }));
            readPublicLibraryBookMetadataPatch(book, book.uri, t)
                .then((metadataPatch) => {
                    if (!isActive) {
                        return;
                    }

                    setPublicLibraryBooks((currentBooks) => currentBooks.map((candidate) => (
                        isSamePublicDomainBook(candidate, book)
                            ? {
                                ...candidate,
                                ...metadataPatch,
                                uri: book.uri,
                                downloaded: true,
                            }
                            : candidate
                    )));
                })
                .catch((error) => {
                    if (isActive) {
                        console.warn(
                            `[Home] Failed to read embedded cover for public book "${book.title}":`,
                            error?.message ?? error
                        );
                    }
                });
        }).catch((error) => {
            if (isActive) {
                console.warn('[Home] Failed to pre-download featured public books:', error?.message ?? error);
            }
        });

        return () => {
            isActive = false;
        };
    }, [languageSettingsReady, targetLanguage, useRemotePublicLibrary]);

    const publicDomainBookRows = useMemo(() => (
        publicDomainBooks.map((book) => {
            const localBook = languageFilteredBooks.find((candidate) => isSamePublicDomainBook(candidate, book));
            const catalogCoverColors = getPublicDomainBookCoverColors(book);
            const hasCustomCover = !!localBook?.cover;
            const publicLibrary = isPublicLibraryBook(book);
            const downloadState = publicLibraryDownloadStates[book.publicLibraryId];
            const downloaded = publicLibrary
                ? downloadState === true
                : localBook
                    ? isBookDownloaded(localBook)
                    : book.downloaded !== false;
            const localUri = downloaded
                ? localBook?.uri
                    ?? book.uri
                    ?? (publicLibrary ? getPublicLibraryLocalPath(book.storagePath ?? book.publicLibraryStoragePath) : null)
                : null;
            return localBook
                ? {
                    ...book,
                    ...localBook,
                    publicDomain: true,
                    publicLibrary,
                    publicLibraryId: localBook.publicLibraryId ?? book.publicLibraryId ?? null,
                    publicLibraryStoragePath: localBook.publicLibraryStoragePath ?? book.publicLibraryStoragePath ?? null,
                    storagePath: localBook.storagePath ?? book.storagePath ?? null,
                    uri: localBook.uri ?? localUri,
                    downloaded,
                    format: localBook.format ?? book.format ?? (publicLibrary ? 'epub' : 'txt'),
                    previewSource: localBook.previewSource ?? book.previewSource,
                    attributionCategory: localBook.attributionCategory ?? book.attributionCategory,
                    titleTranslation: localBook.titleTranslation ?? book.titleTranslation,
                    authorTranslation: localBook.authorTranslation ?? book.authorTranslation,
                    attribution: localBook.attribution ?? book.attribution,
                    snippet: localBook.snippet ?? book.snippet,
                    genre: localBook.genre ?? book.genre,
                    // The catalog's level (scored on the book's main content
                    // only) over one saved with the download or worked out on
                    // the device, which counted the front matter too.
                    difficulty: book.difficulty ?? localBook.difficulty,
                    bookLevel: book.bookLevel ?? localBook.bookLevel,
                    coverColor: book.coverColor,
                    coverAccentColor: hasCustomCover
                        ? localBook.coverAccentColor ?? catalogCoverColors.coverAccentColor
                        : catalogCoverColors.coverAccentColor,
                    coverBackgroundColor: hasCustomCover
                        ? localBook.coverBackgroundColor ?? catalogCoverColors.coverBackgroundColor
                        : catalogCoverColors.coverBackgroundColor,
                }
                : {
                    ...book,
                    ...catalogCoverColors,
                    uri: localUri,
                    downloaded,
                };
        })
    ), [languageFilteredBooks, publicDomainBooks, publicLibraryDownloadStates]);
    // Each book's level on the standard scale (rank, 1 = easiest) and, to
    // order books within a level, the share of its vocabulary a reader of
    // neutral ability knows. Neither depends on this reader.
    const publicDomainLevels = useMemo(() => {
        const levelsByKey = new Map();
        publicDomainBookRows.forEach((book, index) => {
            const stats = normalizeLegacyKoreanStats(book?.bookLevel, targetLanguage);
            const rank = Number(stats?.level_rank ?? stats?.proficiency_rank);
            const ease = bookEaseFromDistribution({
                theta: 0,
                language: targetLanguage,
                distribution: stats?.distribution,
            });
            levelsByKey.set(getBookKey(book, `${index}`), {
                rank: Number.isFinite(rank) && rank > 0 ? rank : null,
                ease: Number.isFinite(ease) ? ease : null,
            });
        });
        return levelsByKey;
    }, [publicDomainBookRows, targetLanguage]);
    const sortedPublicDomainBookRows = useMemo(() => (
        publicDomainBookRows
            .map((book, index) => ({ book, index }))
            .sort((a, b) => {
                const direction = publicDomainSortDirection === 'desc' ? -1 : 1;
                let sortResult = 0;

                if (activePublicDomainSort === 'ease') {
                    const levelA = publicDomainLevels.get(getBookKey(a.book, `${a.index}`)) ?? {};
                    const levelB = publicDomainLevels.get(getBookKey(b.book, `${b.index}`)) ?? {};
                    sortResult = ((levelA.rank ?? 99) - (levelB.rank ?? 99))
                        || ((levelB.ease ?? -1) - (levelA.ease ?? -1))
                        || compareSortText(getBookTitle(a.book), getBookTitle(b.book));
                    return sortResult ? sortResult * direction : a.index - b.index;
                }

                if (activePublicDomainSort === 'author') {
                    sortResult = (
                        compareSortText(getBookAuthor(a.book), getBookAuthor(b.book))
                        || compareSortText(getBookTitle(a.book), getBookTitle(b.book))
                    );
                    return sortResult ? sortResult * direction : a.index - b.index;
                }

                if (activePublicDomainSort === 'length') {
                    sortResult = (
                        (getBookWordCount(a.book) ?? Number.MAX_SAFE_INTEGER)
                        - (getBookWordCount(b.book) ?? Number.MAX_SAFE_INTEGER)
                        || compareSortText(getBookTitle(a.book), getBookTitle(b.book))
                    );
                    return sortResult ? sortResult * direction : a.index - b.index;
                }

                if (activePublicDomainSort === 'genre') {
                    sortResult = (
                        compareSortText(a.book?.genre, b.book?.genre)
                        || compareSortText(getBookTitle(a.book), getBookTitle(b.book))
                    );
                    return sortResult ? sortResult * direction : a.index - b.index;
                }

                sortResult = (
                    compareSortText(getBookTitle(a.book), getBookTitle(b.book))
                    || compareSortText(getBookAuthor(a.book), getBookAuthor(b.book))
                );

                return sortResult ? sortResult * direction : a.index - b.index;
            })
            .map(({ book }) => book)
    ), [activePublicDomainSort, publicDomainBookRows, publicDomainLevels, publicDomainSortDirection]);
    // The level sort shows the books in sections, one per level (A1, A2, ...;
    // HSK 1, 2, ...), then any book with no level yet.
    const publicDomainEaseSections = useMemo(() => {
        if (activePublicDomainSort !== 'ease') {
            return null;
        }
        const levelOptions = getProficiencyLevelOptions(targetLanguage);
        const sections = new Map();
        sortedPublicDomainBookRows.forEach((book) => {
            const index = publicDomainBookRows.indexOf(book);
            const rank = publicDomainLevels.get(getBookKey(book, `${index}`))?.rank ?? null;
            const key = rank == null ? 'unknown' : String(rank);
            if (!sections.has(key)) {
                const option = levelOptions.find((level) => level.rank === rank);
                sections.set(key, {
                    key,
                    title: rank == null
                        ? t('home.easeNotEstimated')
                        : localizedLevelLabel(targetLanguage, option?.label ?? rank, interfaceLanguage, option?.label ?? String(rank)),
                    books: [],
                });
            }
            sections.get(key).books.push(book);
        });
        // Books arrive sorted by level (either direction), so the sections are
        // already in order; the unleveled ones always go last.
        const ordered = [...sections.values()];
        return ordered.filter((section) => section.key !== 'unknown')
            .concat(ordered.filter((section) => section.key === 'unknown'));
    }, [
        activePublicDomainSort,
        interfaceLanguage,
        publicDomainBookRows,
        publicDomainLevels,
        sortedPublicDomainBookRows,
        t,
        targetLanguage,
    ]);
    const favoriteBooks = useMemo(() => languageFilteredBooks.filter(isBookFavorite), [languageFilteredBooks]);
    const recentBooks = useMemo(() => (
        languageFilteredBooks
            .map((book, index) => ({ book, index }))
            .sort((a, b) => {
                const timestampDiff = getBookRecentTimestamp(b.book) - getBookRecentTimestamp(a.book);
                return timestampDiff || a.index - b.index;
            })
            .map(({ book }) => book)
    ), [languageFilteredBooks]);
    const featuredBook = recentBooks[0] ?? null;
    const bookFilterCounts = useMemo(() => ({
        favorites: favoriteBooks.length,
        all: languageFilteredBooks.length,
        'public-domain': sortedPublicDomainBookRows.length,
    }), [favoriteBooks.length, languageFilteredBooks.length, sortedPublicDomainBookRows.length]);
    const filteredLibraryBooks = useMemo(() => {
        if (activeBookFilter === 'favorites') {
            return favoriteBooks;
        }

        return recentBooks;
    }, [activeBookFilter, favoriteBooks, recentBooks]);
    // "My books" is shown in two sections: the reader's own books, then the
    // public-domain books taken from the library. Each keeps the
    // most-recently-opened order. Favorites stay one flat list.
    const myBookSections = useMemo(() => {
        if (activeBookFilter === 'favorites') {
            return null;
        }
        const titles = {
            uploaded: t('home.shelfYourBooks'),
            library: t('home.publicDomainTag'),
        };
        return groupShelfBooks(recentBooks).map((section) => ({
            ...section,
            title: titles[section.key],
        }));
    }, [activeBookFilter, recentBooks, t]);

    // Folders are kept per account, profile and language, like the shelf.
    const folderScopeKey = getFoldersStorageKey({
        ownerId: activeOwnerId,
        profileId: activeProfileId,
        language: targetLanguage,
    });
    // The latest folders and the scope they belong to, readable at once (state
    // lags a render), so two quick changes never lose one, and a change is
    // never saved under a scope whose folders have not loaded yet.
    const bookFoldersRef = useRef([]);
    const loadedFolderScopeRef = useRef(null);
    useEffect(() => {
        let active = true;
        loadedFolderScopeRef.current = null;
        bookFoldersRef.current = [];
        setBookFolders([]);
        setOpenFolderId(null);
        setFolderSheet(null);
        loadFolders({ ownerId: activeOwnerId, profileId: activeProfileId, language: targetLanguage })
            .then((stored) => {
                if (!active) return;
                loadedFolderScopeRef.current = folderScopeKey;
                bookFoldersRef.current = stored;
                setBookFolders(stored);
            });
        return () => {
            active = false;
        };
    }, [activeOwnerId, activeProfileId, folderScopeKey, targetLanguage]);
    // Shows a folder change straight away (with a short slide as tiles move),
    // then saves it.
    const applyBookFolders = useCallback((change) => {
        if (loadedFolderScopeRef.current !== folderScopeKey) {
            return;
        }
        const next = change(bookFoldersRef.current);
        if (next === bookFoldersRef.current) {
            return;
        }
        bookFoldersRef.current = next;
        animateShelfLayout();
        setBookFolders(next);
        if (Platform.OS === 'android') setShelfRevision((revision) => revision + 1);
        saveFolders({ ownerId: activeOwnerId, profileId: activeProfileId, language: targetLanguage }, next);
    }, [activeOwnerId, activeProfileId, folderScopeKey, targetLanguage]);
    const yourBooksShelf = useMemo(() => (
        arrangeShelf(myBookSections?.find((section) => section.key === 'uploaded')?.books ?? [], bookFolders)
    ), [bookFolders, myBookSections]);
    const openFolderEntry = openFolderId
        ? yourBooksShelf.folders.find(({ folder }) => folder.id === openFolderId) ?? null
        : null;
    const handleOpenFolder = useCallback((folderId) => {
        holdShelf();
        animateShelfLayout();
        setOpenFolderId(folderId);
    }, [holdShelf]);
    // Holding one of the reader's own books offers to file it in a folder.
    const handleBookLongPress = useCallback((book) => {
        const bookKey = getFolderBookKey(book);
        if (!bookKey) {
            return;
        }
        Haptics.selectionAsync().catch(() => {});
        setFolderSheet({
            mode: 'move',
            book,
            bookTitle: getBookTitle(book, t),
            currentFolderId: findFolderOfBook(bookFoldersRef.current, bookKey)?.id ?? null,
        });
    }, [t]);
    const handleFolderSheetPick = useCallback((folderId) => {
        const bookKey = getFolderBookKey(folderSheet?.book);
        setFolderSheet(null);
        applyBookFolders((folders) => moveBookToFolder(folders, bookKey, folderId));
    }, [applyBookFolders, folderSheet]);
    const handleFolderSheetRemove = useCallback(() => {
        const bookKey = getFolderBookKey(folderSheet?.book);
        setFolderSheet(null);
        applyBookFolders((folders) => removeBookFromFolders(folders, bookKey));
    }, [applyBookFolders, folderSheet]);
    const handleFolderSheetName = useCallback((name) => {
        const request = folderSheet;
        setFolderSheet(null);
        if (request?.mode === 'rename') {
            applyBookFolders((folders) => renameFolder(folders, request.folder.id, name));
            return;
        }
        const bookKey = request?.mode === 'move' ? getFolderBookKey(request.book) : null;
        applyBookFolders((folders) => createFolder(folders, name, bookKey).folders);
    }, [applyBookFolders, folderSheet]);
    const handleDeleteFolder = useCallback((folder) => {
        showDialog({
            title: t('home.folderDelete'),
            body: t('home.folderDeleteBody', { name: folder.name }),
            cancelLabel: t('common.cancel'),
            confirmLabel: t('common.delete'),
            destructive: true,
            onConfirm: () => {
                setOpenFolderId(null);
                applyBookFolders((folders) => deleteFolder(folders, folder.id));
            },
        });
    }, [applyBookFolders, t]);
    const showingPublicDomainBooks = activeLibraryTab === 'Books' && activeBookFilter === 'public-domain';
    const showingEmptyMyBooks = activeLibraryTab === 'Books'
        && !showingPublicDomainBooks
        && filteredLibraryBooks.length === 0;

    // Empty-shelf starter suggestion: instead of a dead end, offer one short
    // bundled book matched to the reader (services/starterBook.js). The reader's
    // ability is read once per (owner, profile, language); the result is keyed so a language/profile switch never pairs the new
    // catalog with the previous profile's theta for a frame.
    const shelfIsEmpty = languageFilteredBooks.length === 0;
    const starterAbilityKey = `${activeOwnerId ?? ''}|${activeProfileId ?? ''}|${targetLanguage}`;
    const starterLookupEnabled = languageSettingsReady && publicDomainBooks.length > 0;
    const [starterAbility, setStarterAbility] = useState({ key: null, theta: null });
    useEffect(() => {
        if (!starterLookupEnabled) {
            return undefined;
        }

        let active = true;
        getProfileAbility({ ownerId: activeOwnerId, profileId: activeProfileId, language: targetLanguage })
            .then((ability) => {
                if (active) {
                    setStarterAbility({ key: starterAbilityKey, theta: starterThetaFromAbility(ability) });
                }
            })
            .catch((error) => {
                console.warn('[Home] Failed to read ability for the starter book:', error?.message ?? error);
                if (active) {
                    setStarterAbility({ key: starterAbilityKey, theta: null });
                }
            });

        return () => {
            active = false;
        };
    }, [activeOwnerId, activeProfileId, starterAbilityKey, starterLookupEnabled, targetLanguage]);
    const starterAbilityReady = starterAbility.key === starterAbilityKey;
    // Still waiting on the ability read: hold the empty-state space rather than
    // flashing the plain empty state (or the wrong book) for a frame.
    const starterBookPending = shelfIsEmpty && starterLookupEnabled
        && bundledPublicDomainBooks.length > 0 && !starterAbilityReady;
    // The classic in the carousel: picked the same way, from the free books
    // not on the shelf yet, so starting one brings up the next.
    const classicBook = useMemo(() => {
        if (shelfIsEmpty || !starterLookupEnabled || !starterAbilityReady) return null;
        const picked = pickStarterBook(
            publicDomainBooks.filter((book) => !languageFilteredBooks.some((own) => isSamePublicDomainBook(own, book))),
            { language: targetLanguage, theta: starterAbility.theta },
        );
        return picked && (publicDomainBookRows.find((row) => isSamePublicDomainBook(row, picked)) ?? picked);
    }, [
        languageFilteredBooks, publicDomainBookRows, publicDomainBooks, shelfIsEmpty,
        starterAbility.theta, starterAbilityReady, starterLookupEnabled, targetLanguage,
    ]);
    const starterBook = useMemo(() => {
        if (!shelfIsEmpty || !starterLookupEnabled || !starterAbilityReady) {
            return null;
        }

        const picked = pickStarterBook(bundledPublicDomainBooks, {
            language: targetLanguage,
            theta: starterAbility.theta,
        });
        if (!picked) {
            return null;
        }

        // Prefer the shelf row: it carries the catalog cover colors the Public
        // Domain tab shows, so the suggestion looks like the same book.
        return publicDomainBookRows.find((row) => isSamePublicDomainBook(row, picked)) ?? picked;
    }, [
        bundledPublicDomainBooks,
        publicDomainBookRows,
        shelfIsEmpty,
        starterAbility.theta,
        starterAbilityReady,
        starterLookupEnabled,
        targetLanguage,
    ]);
    const showingEmptyPublicDomain = showingPublicDomainBooks
        && !publicLibraryLoading
        && !publicLibraryError
        && sortedPublicDomainBookRows.length === 0;
    const showingEmptySongs = activeLibraryTab === 'Songs' && songsLoaded && songs.length === 0;
    const activeShelfTab = activeLibraryTab === 'Songs'
        ? 'songs'
        : activeBookFilter === 'public-domain' ? 'public-domain' : 'mine';
    const effectiveCollectionViewMode = activeLibraryTab === 'Songs' ? 'grid' : collectionViewMode;
    const bookSectionLabel = showingPublicDomainBooks
        ? formatBookCount(t, 'home.publicDomainCount', sortedPublicDomainBookRows.length)
        : activeBookFilter === 'favorites'
            ? formatBookCount(t, 'home.favoriteCount', favoriteBooks.length)
            : formatBookCount(t, 'home.bookCount', languageFilteredBooks.length);
    const bookSectionHint = showingPublicDomainBooks
        ? t('home.publicDomainHint')
        : null;
    const selectedSong = useMemo(() => (
        songs.find((song) => song.id === selectedSongId) ?? null
    ), [selectedSongId, songs]);
    const selectedPreviewBook = useMemo(() => {
        const previewBook = selectedBookPreview?.book;
        if (!previewBook) {
            return null;
        }

        if (previewBook.publicDomain || previewBook.uri?.startsWith('public-domain:')) {
            return publicDomainBookRows.find((book) => isSamePublicDomainBook(book, previewBook)) ?? previewBook;
        }

        return languageFilteredBooks.find((book) => (
            (previewBook.cloudId && book.cloudId === previewBook.cloudId)
            || (previewBook.uri && book.uri === previewBook.uri)
            || (previewBook.id && book.id === previewBook.id)
        )) ?? previewBook;
    }, [languageFilteredBooks, publicDomainBookRows, selectedBookPreview]);
    const previewInLibrary = useMemo(() => {
        if (!selectedPreviewBook) {
            return false;
        }

        if (selectedPreviewBook.publicDomain) {
            return books.some((book) => isSamePublicDomainBook(book, selectedPreviewBook));
        }

        // A non-public book only reaches the preview from the reader's own shelf.
        return true;
    }, [books, selectedPreviewBook]);
    const previewBookUri = selectedPreviewBook?.uri ?? null;
    const previewBookLevelRank = selectedPreviewBook?.bookLevel?.level_rank
        ?? selectedPreviewBook?.bookLevel?.proficiency_rank
        ?? null;
    const previewBookLanguage = selectedPreviewBook
        ? (normalizeBookLanguage(selectedPreviewBook.language ?? targetLanguage) || targetLanguage)
        : targetLanguage;

    // Estimate how easy this book is for the current reader (see estimateBookReadingEase).
    // Re-runs when the previewed book, the active profile, or the reader's ability
    // could have changed, so the percentage reflects the latest theta.
    useEffect(() => {
        if (!selectedPreviewBook) {
            setPreviewReadingEase(undefined);
            return undefined;
        }

        let active = true;
        estimateBookReadingEase({
            ownerId: activeOwnerId,
            profileId: activeProfileId,
            language: previewBookLanguage,
            levelRank: previewBookLevelRank,
            // Unlocks the distribution-refined estimate when the book has one
            // (accumulated by preprocessing, or bundled with the catalog).
            bookLevelStats: selectedPreviewBook?.bookLevel ?? null,
            bookUri: previewBookUri,
        })
            .then((result) => {
                if (active) {
                    setPreviewReadingEase(result);
                }
            })
            .catch((error) => {
                console.warn('[Home] Failed to estimate reading ease:', error?.message ?? error);
                if (active) {
                    setPreviewReadingEase(null);
                }
            });

        return () => {
            active = false;
        };
    }, [
        selectedPreviewBook,
        activeOwnerId,
        activeProfileId,
        previewBookLanguage,
        previewBookLevelRank,
        previewBookUri,
    ]);

    // Surface the reader's most recent "note to self" as a welcome-back card on
    // the book preview (thoughtful open). Only the latest note is shown.
    useEffect(() => {
        if (!selectedPreviewBook || !previewBookUri) {
            setPreviewNote(null);
            return undefined;
        }

        let active = true;
        getLatestBookNote(previewBookUri, {
            ownerId: activeOwnerId,
            profileId: activeProfileId,
            language: previewBookLanguage,
        })
            .then((note) => {
                if (active) setPreviewNote(note);
            })
            .catch((error) => {
                console.warn('[Home] Failed to load latest note:', error?.message ?? error);
                if (active) setPreviewNote(null);
            });

        return () => {
            active = false;
        };
    }, [selectedPreviewBook, activeOwnerId, activeProfileId, previewBookLanguage, previewBookUri]);
    const syncSongToCloud = useCallback((song) => {
        if (
            !user?.id
            || !song?.id
            || syncPaused
            || activeOwnerId !== user.id
            || !isCurrentSyncGeneration(syncGeneration)
        ) {
            return;
        }

        try {
            assertCanUploadForOwner({ ownerId: activeOwnerId, user });
        } catch (error) {
            console.warn('[Home] Refusing song upload:', error?.message ?? error);
            return;
        }

        upsertUserSong({
            user,
            ownerId: activeOwnerId,
            generation: syncGeneration,
            song: {
                ...song,
                language: normalizeBookLanguage(song.language ?? targetLanguage),
            },
        }).catch((error) => {
            console.warn('[Home] Failed to sync song:', error?.message ?? error);
        });
    }, [activeOwnerId, syncGeneration, syncPaused, targetLanguage, user]);

    const syncSongsFromCloud = useCallback(async () => {
        const ownerId = activeOwnerId;
        const generation = syncGeneration;

        if (
            !user?.id
            || syncPaused
            || ownerId !== user.id
            || !isCurrentSyncGeneration(generation)
        ) {
            return;
        }

        try {
            assertCanUploadForOwner({ ownerId, user });
        } catch (error) {
            console.warn('[Home] Refusing song cloud sync:', error?.message ?? error);
            return;
        }

        const language = targetLanguage;
        const isStale = () => (
            !isCurrentSyncGeneration(generation)
            || ownerId !== activeOwnerIdRef.current
            // The user switched target language while the fetch was in flight:
            // these rows belong to the old language's library.
            || language !== targetLanguageRef.current
        );

        const cloudRows = await fetchUserSongs(user.id, {
            includeDeleted: true,
            targetLanguage: language,
        });
        if (isStale()) {
            return;
        }

        const normalizeLocal = (list) => (list || [])
            .map((song) => normalizeStoredSong(song, language))
            .filter(Boolean);
        // Upload candidates come from the snapshot this sync started with.
        const { localOnly } = mergeLocalAndCloudSongs(normalizeLocal(songs), cloudRows, language);

        // Merge against the *current* state, not the snapshot, so a song the
        // user added while the fetch was running isn't dropped.
        setSongs((currentSongs) => (
            isStale()
                ? currentSongs
                : mergeLocalAndCloudSongs(normalizeLocal(currentSongs), cloudRows, language).songs
        ));

        if (isStale()) {
            return;
        }

        for (const song of localOnly) {
            if (isStale()) {
                return;
            }

            try {
                assertCanUploadForOwner({ ownerId, user });
                await upsertUserSong({
                    user,
                    ownerId,
                    generation,
                    song: {
                        ...song,
                        language: normalizeBookLanguage(song.language ?? targetLanguage),
                    },
                });
            } catch (error) {
                console.warn('[Home] Failed to upload local song:', error?.message ?? error);
            }
        }
    }, [activeOwnerId, songs, syncGeneration, syncPaused, targetLanguage, user]);

    useEffect(() => {
        if (!activeOwnerId) {
            return undefined;
        }

        let isActive = true;
        const ownerId = activeOwnerId;

        const loadSongs = async () => {
            setSongsLoaded(false);
            setSongs([]);
            setSelectedSongId(null);
            setShowAddSongModal(false);
            songCloudSyncOwnerRef.current = null;
            // Invalidate the persist guard until this load resolves — the in-state
            // songs no longer belong to any storage key, so nothing should flush.
            loadedSongsStorageKeyRef.current = null;

            const storageKey = getSongsStorageKey(ownerId, targetLanguage);

            try {
                let storedSongs = await AsyncStorage.getItem(storageKey);

                if (!storedSongs && ownerId === GUEST_OWNER_ID && targetLanguage === 'ko') {
                    const legacySongs = await AsyncStorage.getItem(LEGACY_SONGS_STORAGE_KEY);
                    if (legacySongs) {
                        const parsedLegacySongs = JSON.parse(legacySongs);
                        if (Array.isArray(parsedLegacySongs)) {
                            const normalizedLegacySongs = parsedLegacySongs
                                .map((song) => normalizeStoredSong(song, targetLanguage))
                                .filter(Boolean);
                            try {
                                storedSongs = serializeSongsForStorage(normalizedLegacySongs);
                                await AsyncStorage.setItem(storageKey, storedSongs);
                            } catch (error) {
                                if (!isSongStorageLimitError(error)) {
                                    throw error;
                                }

                                console.warn('[Home] Legacy songs exceed local storage cap:', error.message);
                                storedSongs = JSON.stringify(normalizedLegacySongs);
                                if (!songStorageLimitAlertedRef.current) {
                                    songStorageLimitAlertedRef.current = true;
                                    showSongStorageLimitAlert(error, t);
                                }
                            }
                        }
                    }
                }

                if (!isActive) {
                    return;
                }

                if (!storedSongs) {
                    return;
                }

                const parsedSongs = JSON.parse(storedSongs);
                if (!Array.isArray(parsedSongs)) {
                    return;
                }

                setSongs(parsedSongs
                    .map((song) => normalizeStoredSong(song, targetLanguage))
                    .filter((song) => song && normalizeBookLanguage(song.language ?? targetLanguage) === targetLanguage));
            } catch (error) {
                console.error('[Home] Failed to load songs:', error);
            } finally {
                if (isActive) {
                    // The in-state songs now correspond to this storage key, so the
                    // persist effect is cleared to flush future edits back to it.
                    loadedSongsStorageKeyRef.current = storageKey;
                    setSongsLoaded(true);
                }
            }
        };

        loadSongs();

        return () => {
            isActive = false;
        };
    }, [activeOwnerId, targetLanguage, t]);

    useEffect(() => {
        if (!songsLoaded || !activeOwnerId) {
            return;
        }

        const storageKey = getSongsStorageKey(activeOwnerId, targetLanguage);
        // On a target-language (or owner) switch this effect re-runs while `songs`
        // still holds the previous language's list — before loadSongs has swapped
        // it out. Writing here would clobber the new key with stale songs and
        // erase whatever was saved under it. Only persist once loadSongs has
        // confirmed the in-state songs belong to this exact key.
        if (loadedSongsStorageKeyRef.current !== storageKey) {
            return;
        }

        let serializedSongs;
        try {
            serializedSongs = serializeSongsForStorage(songs);
        } catch (error) {
            console.error('[Home] Failed to save songs:', error);
            if (isSongStorageLimitError(error) && !songStorageLimitAlertedRef.current) {
                songStorageLimitAlertedRef.current = true;
                showSongStorageLimitAlert(error, t);
            }
            return;
        }

        AsyncStorage.setItem(storageKey, serializedSongs)
            .then(() => {
                songStorageLimitAlertedRef.current = false;
            })
            .catch((error) => {
                console.error('[Home] Failed to save songs:', error);
            });
    }, [activeOwnerId, songs, songsLoaded, targetLanguage, t]);

    useEffect(() => {
        if (
            !user?.id
            || syncPaused
            || activeOwnerId !== user.id
            || !isCurrentSyncGeneration(syncGeneration)
        ) {
            songCloudSyncOwnerRef.current = null;
            return;
        }

        if (!songsLoaded) {
            return;
        }

        const syncKey = `${activeOwnerId}:${user.id}:${targetLanguage}`;
        if (songCloudSyncOwnerRef.current === syncKey) {
            return;
        }

        songCloudSyncOwnerRef.current = syncKey;
        syncSongsFromCloud().catch((error) => {
            songCloudSyncOwnerRef.current = null;
            console.warn('[Home] Failed to sync cloud songs:', error?.message ?? error);
        });
    }, [activeOwnerId, songsLoaded, syncGeneration, syncPaused, syncSongsFromCloud, targetLanguage, user?.id]);

    useEffect(() => {
        if (selectedSongId && !selectedSong) {
            setSelectedSongId(null);
        }
    }, [selectedSong, selectedSongId]);

    useEffect(() => {
        const shouldHideTabBar = !!selectedSong || !!selectedPreviewBook;

        navigation?.setOptions({
            tabBarStyle: shouldHideTabBar ? { display: 'none' } : themedTabBarStyle,
        });

        return () => {
            navigation?.setOptions({
                tabBarStyle: themedTabBarStyle,
            });
        };
    }, [navigation, selectedPreviewBook, selectedSong, themedTabBarStyle]);

    const updateBookRecord = useCallback((bookToUpdate, patch) => {
        setBooks((prevBooks) => prevBooks.map((book) => (
            (bookToUpdate?.cloudId && book.cloudId === bookToUpdate.cloudId)
            || (bookToUpdate?.uri && book.uri === bookToUpdate.uri)
            || (bookToUpdate?.id && book.id === bookToUpdate.id)
                ? { ...book, ...patch }
                : book
        )));
    }, [setBooks]);

    const handleDownloadBook = useCallback(async (book) => {
        if (
            !user?.id
            || !book?.cloudId
            || syncPaused
            || activeOwnerId !== user.id
            || !isCurrentSyncGeneration(syncGeneration)
        ) {
            showNotice(t('home.downloadUnavailableTitle'), t('home.downloadUnavailableBody'), t);
            return;
        }

        // It is on its way with the rest (services/bookTransfer.js).
        if (isGettingBooks()) {
            showNotice(t('transfer.title'), t('transfer.keepOpen'), t);
            return;
        }

        // Book files stay on the device they were imported on (the cloud
        // keeps the shelf entry and the reading position). Importing the
        // same file here makes it this book's file, at the saved position.
        if (book.cloudFileStored === false) {
            showDialog({
                title: t('home.bookFileElsewhereTitle'),
                body: t('home.bookFileElsewhereBody', { action: t('transfer.title') }),
                cancelLabel: t('common.cancel'),
                confirmLabel: t('home.bookFileElsewhereChoose'),
                onConfirm: () => addBook({ forBook: book }),
            });
            return;
        }

        const bookKey = getBookKey(book);
        if (downloadingBookId || downloadsInFlightRef.current.size > 0) {
            return;
        }

        downloadsInFlightRef.current.add(bookKey);
        setDownloadingBookId(bookKey);
        beginBookOpening(book);
        const ownerId = activeOwnerId;
        const generation = syncGeneration;

        try {
            const localBook = await downloadUserBook({
                user,
                ownerId,
                generation,
                cloudBook: book,
            });
            const downloadedCoverColors = localBook.cover
                ? await extractBookCoverColors({
                    coverUri: localBook.cover,
                    fallbackColor: book.coverAccentColor || book.coverColor,
                    cacheKey: `download:${book.cloudId || book.id || localBook.uri}`,
                })
                : {};
            if (!isCurrentSyncGeneration(generation) || activeOwnerIdRef.current !== ownerId) {
                endBookOpening();
                return;
            }

            await claimBookMarks(ownerId, book.cloudId, localBook.uri);
            const openedAt = new Date().toISOString();
            setBooks((prevBooks) => {
                let replaced = false;
                const nextBooks = prevBooks.map((candidate) => {
                    if (candidate.cloudId === book.cloudId || candidate.id === book.id) {
                        replaced = true;
                        return {
                            ...candidate,
                            ...localBook,
                            ...downloadedCoverColors,
                            downloaded: true,
                            lastOpenedAt: openedAt,
                        };
                    }

                    return candidate;
                });

                return replaced
                    ? nextBooks
                    : [...nextBooks, { ...localBook, ...downloadedCoverColors, lastOpenedAt: openedAt }];
            });
            setCurrentBook(localBook.uri);
            navigation.navigate('Read', { returnTo: 'Home' });
        } catch (error) {
            console.warn('[Home] Failed to download cloud book:', error?.message ?? error);
            endBookOpening();
            showNotice(t('home.downloadFailedTitle'), t(getDownloadErrorMessageKey(error), { action: t('transfer.title') }), t);
        } finally {
            downloadsInFlightRef.current.delete(bookKey);
            setDownloadingBookId(null);
        }
    }, [activeOwnerId, addBook, downloadingBookId, navigation, setBooks, setCurrentBook, syncGeneration, syncPaused, t, user]);

    const handleBookPress = useCallback((book) => {
        if (!book) {
            return;
        }

        if (activeBookMenuKey) {
            setActiveBookMenuKey(null);
            return;
        }

        if (isPublicLibraryBook(book)) {
            publicDomainBookPressRef.current?.(book);
            return;
        }

        if (!isBookDownloaded(book)) {
            handleDownloadBook(book);
            return;
        }

        beginBookOpening(book);
        const openedAt = new Date().toISOString();
        updateBookRecord(book, { lastOpenedAt: openedAt });
        handlePress(book.uri);
    }, [activeBookMenuKey, handleDownloadBook, handlePress, updateBookRecord]);

    const upsertPublicDomainBookInLibrary = useCallback((localBook) => {
        if (!localBook?.uri) {
            return;
        }

        setBooks((prevBooks) => {
            const exists = prevBooks.some((candidate) => isSamePublicDomainBook(candidate, localBook));
            if (exists) {
                return prevBooks.map((candidate) => (
                    isSamePublicDomainBook(candidate, localBook)
                        ? {
                            ...localBook,
                            ...candidate,
                            uri: localBook.uri,
                            publicDomain: true,
                            downloaded: true,
                            format: localBook.format ?? candidate.format ?? 'epub',
                            publicLibrary: localBook.publicLibrary ?? candidate.publicLibrary ?? false,
                            publicLibraryId: localBook.publicLibraryId ?? candidate.publicLibraryId ?? null,
                            publicLibraryStoragePath: localBook.publicLibraryStoragePath ?? candidate.publicLibraryStoragePath ?? null,
                            storagePath: localBook.storagePath ?? candidate.storagePath ?? null,
                            previewSource: candidate.previewSource ?? localBook.previewSource,
                            attributionCategory: candidate.attributionCategory ?? localBook.attributionCategory,
                            titleTranslation: candidate.titleTranslation ?? localBook.titleTranslation,
                            authorTranslation: candidate.authorTranslation ?? localBook.authorTranslation,
                            attribution: candidate.attribution ?? localBook.attribution,
                            snippet: candidate.snippet ?? localBook.snippet,
                            genre: candidate.genre ?? localBook.genre,
                            coverColor: localBook.coverColor,
                            coverAccentColor: localBook.coverAccentColor,
                            coverBackgroundColor: localBook.coverBackgroundColor,
                            lastOpenedAt: localBook.lastOpenedAt,
                        }
                        : candidate
                ));
            }

            return [...prevBooks, localBook];
        });
    }, [setBooks]);

    const downloadPublicLibraryBookToLocal = useCallback(async (book, patch = {}) => {
        const storagePath = book?.storagePath ?? book?.publicLibraryStoragePath;
        if (!storagePath) {
            showNotice(t('home.downloadFailedTitle'), t('home.downloadFailedBody'), t);
            return null;
        }

        const bookKey = getBookKey(book);
        // One download at a time, and never the same book twice.
        if (downloadsInFlightRef.current.size > 0) {
            return null;
        }

        downloadsInFlightRef.current.add(bookKey);
        setDownloadingBookId(bookKey);
        setPublicLibraryDownloadStates((current) => ({
            ...current,
            [book.publicLibraryId]: 'downloading',
        }));

        try {
            const uri = await downloadPublicBook(book, ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
                const expected = Number(totalBytesExpectedToWrite);
                const progress = expected > 0
                    ? totalBytesWritten / expected
                    : 'downloading';
                setPublicLibraryDownloadStates((current) => ({
                    ...current,
                    [book.publicLibraryId]: progress,
                    }));
                });
            const metadataPatch = await readPublicLibraryBookMetadataPatch(book, uri, t).catch((error) => {
                console.warn(
                    `[Home] Failed to read embedded cover for public book "${book.title}":`,
                    error?.message ?? error
                );
                return {};
            });
            const localBook = buildPublicDomainLocalBook(book, {
                ...patch,
                ...metadataPatch,
                uri,
                downloaded: true,
                format: book.format || 'epub',
            });

            setPublicLibraryDownloadStates((current) => ({
                ...current,
                [book.publicLibraryId]: true,
            }));
            setPublicLibraryBooks((currentBooks) => currentBooks.map((candidate) => (
                isSamePublicDomainBook(candidate, localBook)
                    ? {
                        ...candidate,
                        uri,
                        downloaded: true,
                    }
                    : candidate
            )));

            return localBook;
        } catch (error) {
            console.warn('[Home] Failed to download public library book:', error?.message ?? error);
            setPublicLibraryDownloadStates((current) => ({
                ...current,
                [book.publicLibraryId]: false,
            }));
            showNotice(t('home.downloadFailedTitle'), t(getDownloadErrorMessageKey(error), { action: t('transfer.title') }), t);
            return null;
        } finally {
            downloadsInFlightRef.current.delete(bookKey);
            setDownloadingBookId((current) => (current === bookKey ? null : current));
        }
    }, [t]);

    const handlePublicDomainBookPress = useCallback(async (book) => {
        if (!book) {
            return;
        }

        beginBookOpening(book);
        const openedAt = new Date().toISOString();
        const localBook = isPublicLibraryBook(book)
            ? await downloadPublicLibraryBookToLocal(book, { lastOpenedAt: openedAt })
            : buildPublicDomainLocalBook(book, {
                lastOpenedAt: openedAt,
                downloaded: true,
            });

        if (!localBook?.uri) {
            endBookOpening();
            return;
        }

        upsertPublicDomainBookInLibrary(localBook);
        setCurrentBook(localBook.uri);
        setPreprocessOnOpen(isPublicLibraryBook(localBook));
        navigation.navigate('Read', { returnTo: 'Home' });
    }, [
        downloadPublicLibraryBookToLocal,
        navigation,
        setCurrentBook,
        setPreprocessOnOpen,
        upsertPublicDomainBookInLibrary,
    ]);

    publicDomainBookPressRef.current = handlePublicDomainBookPress;

    // A daily adapted reading (in the carousel) opens like a library text:
    // a book entry (kept off the shelf) that the reader loads from its URI.
    const handleOpenAdaptedReading = useCallback((meta) => {
        if (!meta?.uri) return;
        const openedAt = new Date().toISOString();
        const existing = books.find((candidate) => candidate.uri === meta.uri) ?? null;
        const entry = { ...adaptedBookEntry(meta, existing), lastOpenedAt: openedAt };
        beginBookOpening(entry);
        setBooks((prevBooks) => (
            prevBooks.some((candidate) => candidate.uri === meta.uri)
                ? prevBooks.map((candidate) => (candidate.uri === meta.uri ? entry : candidate))
                : [entry, ...prevBooks]
        ));
        setCurrentBook(meta.uri);
        setPreprocessOnOpen(false);
        navigation.navigate('Read', { returnTo: 'Home' });
    }, [books, navigation, setBooks, setCurrentBook, setPreprocessOnOpen]);

    const addPublicDomainBookToLibrary = useCallback(async (book) => {
        if (!book) {
            return null;
        }

        const localBook = isPublicLibraryBook(book)
            ? await downloadPublicLibraryBookToLocal(book)
            : buildPublicDomainLocalBook(book);

        if (!localBook?.uri) {
            return null;
        }

        // Add in place: the reader stays on the preview (the action flips to
        // "Remove") rather than being yanked over to the My Books tab, so they can
        // keep browsing the public-domain shelf.
        upsertPublicDomainBookInLibrary(localBook);
        return localBook;
    }, [downloadPublicLibraryBookToLocal, upsertPublicDomainBookInLibrary]);

    const handleBookPreviewPress = useCallback((book, index = 0) => {
        if (!book) {
            return;
        }

        if (activeBookMenuKey) {
            setActiveBookMenuKey(null);
            return;
        }

        setSelectedBookPreview({ book, index });
    }, [activeBookMenuKey]);

    // Set from the press until the reader takes over (or the open fails).
    const [openingBook, setOpeningBook] = useState(false);
    useFocusEffect(useCallback(() => () => setOpeningBook(false), []));
    const openReaderFromPlayer = useCallback(() => {
        navigation?.navigate?.('Read', { returnTo: 'Home' });
    }, [navigation]);

    const handleResumeFeaturedBook = useCallback(async (book) => {
        if (!book) {
            return;
        }

        setOpeningBook(true);
        try {
            if (book.publicDomain) {
                await handlePublicDomainBookPress(book);
            } else {
                handleBookPress(book);
            }
        } finally {
            // Still here (the open failed or was a download): let go.
            setTimeout(() => setOpeningBook(false), 800);
        }
    }, [handleBookPress, handlePublicDomainBookPress]);

    const handleReadPreviewBook = useCallback(() => {
        if (!selectedPreviewBook) {
            return;
        }

        if (selectedPreviewBook.publicDomain) {
            handlePublicDomainBookPress(selectedPreviewBook);
        } else {
            handleBookPress(selectedPreviewBook);
        }

        // Nothing opened (a question instead): back to the shelf as usual.
        if (!getBookOpening().visible) {
            setSelectedBookPreview(null);
            return;
        }
        // The opening screen fades in over the page, which goes once it is
        // covered: sliding away behind it would show through.
        setTimeout(() => {
            pageLeavesAtOnceRef.current = true;
            setSelectedBookPreview(null);
        }, MOTION.standard);
    }, [handleBookPress, handlePublicDomainBookPress, selectedPreviewBook]);

    const handleAddPreviewBookToLibrary = useCallback(() => {
        if (!selectedPreviewBook?.publicDomain) {
            return;
        }

        addPublicDomainBookToLibrary(selectedPreviewBook);
    }, [addPublicDomainBookToLibrary, selectedPreviewBook]);

    const upsertPreviewBookPatch = useCallback((book, patch) => {
        if (!book) {
            return null;
        }

        const nextPatch = {
            ...patch,
            updatedAt: new Date().toISOString(),
        };

        if (book.publicDomain) {
            const localBook = buildPublicDomainLocalBook(book, nextPatch);
            setBooks((prevBooks) => {
                const exists = prevBooks.some((candidate) => isSamePublicDomainBook(candidate, localBook));
                if (exists) {
                    return prevBooks.map((candidate) => (
                        isSamePublicDomainBook(candidate, localBook)
                            ? {
                                ...localBook,
                                ...candidate,
                                ...nextPatch,
                                publicDomain: true,
                                downloaded: true,
                                format: localBook.format ?? candidate.format ?? 'epub',
                                publicLibrary: localBook.publicLibrary ?? candidate.publicLibrary ?? false,
                                publicLibraryId: localBook.publicLibraryId ?? candidate.publicLibraryId ?? null,
                                publicLibraryStoragePath: localBook.publicLibraryStoragePath ?? candidate.publicLibraryStoragePath ?? null,
                                storagePath: localBook.storagePath ?? candidate.storagePath ?? null,
                                coverColor: localBook.coverColor,
                                coverAccentColor: localBook.coverAccentColor,
                                coverBackgroundColor: localBook.coverBackgroundColor,
                            }
                            : candidate
                    ));
                }

                return [...prevBooks, localBook];
            });
            return localBook;
        }

        updateBookRecord(book, nextPatch);
        return { ...book, ...nextPatch };
    }, [setBooks, updateBookRecord]);

    const handleTogglePreviewFavorite = useCallback(() => {
        if (!selectedPreviewBook) {
            return;
        }

        const nextFavorite = !isBookFavorite(selectedPreviewBook);
        upsertPreviewBookPatch(selectedPreviewBook, {
            isFavorite: nextFavorite,
            favorite: nextFavorite,
        });
    }, [selectedPreviewBook, upsertPreviewBookPatch]);

    const handleDeleteBook = useCallback((bookToDelete) => {
        setActiveBookMenuKey(null);
        showDialog({
            title: t('home.removeBookTitle'),
            body: t('home.removeBookBody', { title: getBookTitle(bookToDelete, t) }),
            cancelLabel: t('common.cancel'),
            confirmLabel: t('common.remove'),
            destructive: true,
            onConfirm: async () => {
                if (bookToDelete.cloudId && user?.id) {
                    try {
                        await softDeleteUserBook({
                            user,
                            ownerId: activeOwnerId,
                            generation: syncGeneration,
                            cloudBookId: bookToDelete.cloudId,
                        });
                    } catch (error) {
                        console.warn('[Home] Failed to soft-delete cloud book:', error);
                    }
                }

                if (bookToDelete.uri) {
                    try {
                        await deleteBookIndexEntries(bookToDelete.uri, { ownerId: activeOwnerId });
                    } catch (error) {
                        // Leave the book in the library so the user can retry.
                        console.warn('[Home] Failed to delete book index entries:', error?.message ?? error);
                        showNotice(t('home.removeBookFailedTitle'), t('home.removeBookFailedBody'), t);
                        return;
                    }
                }

                setBooks((prevBooks) => {
                    const remainingBooks = prevBooks.filter((book) => (
                        bookToDelete.cloudId
                            ? book.cloudId !== bookToDelete.cloudId
                            : book.uri !== bookToDelete.uri
                    ));

                    if (currentBook === bookToDelete.uri) {
                        setCurrentBook(remainingBooks[0]?.uri ?? null);
                        setPreprocessOnOpen(false);
                    }

                    return remainingBooks;
                });
                setSelectedBookPreview((current) => {
                    const previewBook = current?.book;
                    if (!previewBook) {
                        return current;
                    }

                    const matchesDeletedBook = bookToDelete.cloudId
                        ? previewBook.cloudId === bookToDelete.cloudId
                        : bookToDelete.publicDomain
                            ? isSamePublicDomainBook(previewBook, bookToDelete)
                            : previewBook.uri === bookToDelete.uri;

                    return matchesDeletedBook ? null : current;
                });
            },
        });
    }, [activeOwnerId, currentBook, setBooks, setCurrentBook, setPreprocessOnOpen, syncGeneration, t, user]);

    const handleEditBook = useCallback((book) => {
        if (!book) {
            return;
        }

        setActiveBookMenuKey(null);
        setEditBook(book);
        setEditDraft({
            title: stripStoredPlaceholder(book.title),
            author: stripStoredPlaceholder(book.author),
            cover: book.cover || '',
        });
    }, []);

    const handleDeletePreviewBook = useCallback(() => {
        if (!selectedPreviewBook) {
            return;
        }

        const existsInLibrary = books.some((book) => (
            selectedPreviewBook.publicDomain
                ? isSamePublicDomainBook(book, selectedPreviewBook)
                : selectedPreviewBook.cloudId
                ? book.cloudId === selectedPreviewBook.cloudId
                : book.uri === selectedPreviewBook.uri
        ));

        if (selectedPreviewBook.publicDomain && !existsInLibrary) {
            showNotice(t('home.notInLibraryTitle'), t('home.notInLibraryBody'), t);
            return;
        }

        handleDeleteBook(selectedPreviewBook);
    }, [books, handleDeleteBook, selectedPreviewBook, t]);

    const handleEditPreviewBook = useCallback(async () => {
        if (!selectedPreviewBook) {
            return;
        }

        if (selectedPreviewBook.publicDomain) {
            const localBook = isPublicLibraryBook(selectedPreviewBook)
                ? await downloadPublicLibraryBookToLocal(selectedPreviewBook)
                : buildPublicDomainLocalBook(selectedPreviewBook);

            if (!localBook?.uri) {
                return;
            }

            upsertPublicDomainBookInLibrary(localBook);
            setSelectedBookPreview(null);
            handleEditBook(localBook);
            return;
        }

        setSelectedBookPreview(null);
        handleEditBook(selectedPreviewBook);
    }, [downloadPublicLibraryBookToLocal, handleEditBook, selectedPreviewBook, upsertPublicDomainBookInLibrary]);

    const handleResetBookToOriginal = useCallback(async (book) => {
        if (!book) {
            return;
        }

        setActiveBookMenuKey(null);

        const publicDomainOriginal = book.publicDomain
            ? publicDomainBooks.find((candidate) => isSamePublicDomainBook(candidate, book))
            : null;

        if (publicDomainOriginal) {
            updateBookRecord(book, {
                title: publicDomainOriginal.title,
                author: publicDomainOriginal.author,
                cover: publicDomainOriginal.cover ?? null,
                ...getPublicDomainBookCoverColors(publicDomainOriginal),
                originalTitle: publicDomainOriginal.title,
                originalAuthor: publicDomainOriginal.author,
                originalCover: publicDomainOriginal.cover ?? null,
            });
            return;
        }

        const hasStoredOriginal = !!book.originalTitle
            || !!book.originalAuthor
            || Object.prototype.hasOwnProperty.call(book, 'originalCover');

        if (hasStoredOriginal) {
            const cover = book.originalCover ?? null;
            const coverColors = cover
                ? await extractBookCoverColors({
                    coverUri: cover,
                    fallbackColor: book.coverAccentColor || book.coverColor,
                    cacheKey: `reset:${book.uri || book.id || book.cloudId || book.title}`,
                })
                : {
                    coverAccentColor: null,
                    coverBackgroundColor: null,
                };

            updateBookRecord(book, {
                title: stripStoredPlaceholder(book.originalTitle || book.title),
                author: stripStoredPlaceholder(book.originalAuthor || book.author),
                cover,
                ...coverColors,
            });
            return;
        }

        if (!isBookDownloaded(book) || !book.uri) {
            showNotice(t('home.resetUnavailableTitle'), t('home.resetUnavailableBody'), t);
            return;
        }

        try {
            const fallbackName = book.originalFilename || book.title || '';
            const metadata = isPdfBook(book)
                ? await readPdfMetadata(book.uri, fallbackName)
                : await readEpubMetadata(book.uri, fallbackName);
            // Missing values are stored empty; getBookTitle/getBookAuthor show the translated label.
            const title = String(metadata?.title || book.title || '').trim() || '';
            const author = String(metadata?.author || book.author || '').trim() || '';
            const cover = metadata?.cover ?? null;
            const coverColors = cover
                ? await extractBookCoverColors({
                    coverUri: cover,
                    fallbackColor: book.coverAccentColor || book.coverColor,
                    cacheKey: `metadata-reset:${book.uri || book.id || title}:${author}`,
                })
                : {
                    coverAccentColor: null,
                    coverBackgroundColor: null,
                };

            updateBookRecord(book, {
                title,
                author,
                cover,
                ...coverColors,
                originalTitle: title,
                originalAuthor: author,
                originalCover: cover,
                format: metadata?.format || book.format || 'epub',
            });
        } catch (error) {
            console.warn('[Home] Failed to reset book metadata:', error);
            showNotice(t('home.resetFailedTitle'), getUserFacingErrorMessage(error, t, 'home.resetFailedBody', language), t);
        }
    }, [language, publicDomainBooks, t, updateBookRecord]);

    const handlePickCover = useCallback(async () => {
        try {
            const { assets } = await DocumentPicker.getDocumentAsync({
                type: ['image/*'],
                copyToCacheDirectory: true,
            });

            if (!assets?.[0]?.uri) {
                return;
            }

            // Out of the picker's cache copy, which the system may clear.
            const cover = await persistPickedCoverFile(assets[0].uri);
            setEditDraft((prev) => ({ ...prev, cover }));
        } catch (error) {
            console.error('[Home] Failed to pick cover:', error);
        }
    }, []);

    const handleSaveBookEdit = useCallback(async () => {
        if (!editBook) {
            return;
        }

        const cover = editDraft.cover.trim() || null;
        const coverColors = cover
            ? await extractBookCoverColors({
                coverUri: cover,
                fallbackColor: editBook.coverAccentColor || editBook.coverColor,
                cacheKey: `edit:${editBook.uri || editBook.id || editBook.cloudId || editDraft.title}:${cover}`,
            })
            : {
                coverAccentColor: null,
                coverBackgroundColor: null,
            };

        const updatedAt = new Date().toISOString();
        const patch = {
            title: editDraft.title.trim(),
            author: editDraft.author.trim(),
            cover,
            ...coverColors,
            updatedAt,
        };

        updateBookRecord(editBook, patch);
        setEditBook(null);

        if (
            user?.id
            && activeOwnerId === user.id
            && editBook.cloudId
            && !syncPaused
            && isCurrentSyncGeneration(syncGeneration)
        ) {
            updateUserBookMetadata({
                user,
                ownerId: activeOwnerId,
                generation: syncGeneration,
                book: {
                    ...editBook,
                    ...patch,
                },
            }).catch((error) => {
                console.warn('[Home] Failed to sync edited book metadata:', error?.message ?? error);
            });
        }
    }, [
        activeOwnerId,
        editBook,
        editDraft.author,
        editDraft.cover,
        editDraft.title,
        syncGeneration,
        syncPaused,
        updateBookRecord,
        user,
        t,
    ]);

    const handleAddSong = useCallback(() => {
        setShowAddSongModal(true);
    }, []);

    const handleCancelSongAdd = useCallback(() => {
        setShowAddSongModal(false);
    }, []);

    // Adds a song found in the search or taken from a web page, then opens it
    // with its video playing. A song already in the library opens instead of
    // being added twice. syncedLyrics / duration come only from the search
    // (timed lyrics for the reader's player); web lyrics have neither.
    const handleUpdateSongRef = useRef(null);
    // `follow` is the phone's playing song these lyrics are of: they open
    // following it, over whichever tab is showing.
    const addSongAndOpen = useCallback((draft, { follow = null } = {}) => {
        const title = String(draft?.title || '').trim();
        const artist = String(draft?.artist || '').trim();
        const lyrics = String(draft?.lyrics || '').trim();
        if (!title || !lyrics) {
            showNotice(t('home.missingSongTitle'), t('home.missingSongBody'), t);
            return;
        }

        const openSong = (songId) => {
            setShowAddSongModal(false);
            if (!follow) setActiveLibraryTab('Songs');
            setFollowedSong(follow);
            setAutoPlaySongId(follow ? null : songId);
            setSelectedSongId(songId);
        };

        const key = songMatchKey(title, artist);
        const existing = songs.find((song) => songMatchKey(song.title, song.artist) === key);
        const syncedLyrics = String(draft?.syncedLyrics || '');
        if (existing) {
            // Timed lyrics the kept song was without.
            if (syncedLyrics && !existing.syncedLyrics) {
                handleUpdateSongRef.current?.(existing.id, {
                    syncedLyrics,
                    duration: plausibleDuration(draft?.duration, parseLrc(syncedLyrics)),
                });
            }
            openSong(existing.id);
            return;
        }

        const now = new Date().toISOString();
        const nextSong = {
            id: `song-${Date.now()}`,
            source: 'manual',
            title,
            artist,
            lyrics,
            syncedLyrics,
            // A length shorter than the timed lyrics is a bad upload's; the
            // player would find the wrong cut of the song by it.
            duration: syncedLyrics ? plausibleDuration(draft?.duration, parseLrc(syncedLyrics)) : null,
            lines: countSongLines(lyrics),
            fontSize: DEFAULT_SONG_FONT_SIZE,
            savedTerms: [],
            language: targetLanguage,
            createdAt: now,
            updatedAt: now,
        };

        const nextSongs = [nextSong, ...songs];
        try {
            serializeSongsForStorage(nextSongs);
        } catch (error) {
            if (isSongStorageLimitError(error)) {
                showSongStorageLimitAlert(error, t);
                return;
            }
            throw error;
        }

        setSongs(nextSongs);
        syncSongToCloud(nextSong);
        openSong(nextSong.id);
    }, [songs, syncSongToCloud, targetLanguage, t]);

    const songResultInLibrary = useCallback((result) => {
        const key = songMatchKey(result?.title, result?.artist);
        return songs.some((song) => songMatchKey(song.title, song.artist) === key);
    }, [songs]);

    // ── The song a music app is playing ──────────────────────────────────────
    const playingSong = nowPlaying.song;
    const savedPlayingSong = useMemo(() => {
        if (!playingSong) return null;
        const key = songMatchKey(playingSong.title, playingSong.artist);
        return songs.find((song) => songMatchKey(song.title, song.artist) === key) ?? null;
    }, [playingSong, songs]);
    // A song already on the shelf has its lyrics, whatever the lookup says.
    const playingFound = useMemo(() => (
        savedPlayingSong && nowPlaying.found.match !== 'show'
            ? { match: 'show', switchTo: null, song: null }
            : nowPlaying.found
    ), [nowPlaying.found, savedPlayingSong]);
    const canOpenPlaying = Boolean(playingSong) && songsLoaded && playingFound.match === 'show';

    // The phone's own title and artist are kept, so the song is known again
    // the next time it plays.
    const openPlayingSong = useCallback(() => {
        if (!playingSong || !canOpenPlaying) return;
        const follow = { title: playingSong.title, artist: playingSong.artist };
        addSongAndOpen({ ...(playingFound.song ?? savedPlayingSong), ...follow }, { follow });
    }, [addSongAndOpen, canOpenPlaying, playingFound.song, playingSong, savedPlayingSong]);

    const addPlayingSongFromWeb = useCallback((draft) => {
        const follow = webSearchSong && { title: webSearchSong.title, artist: webSearchSong.artist };
        setWebSearchSong(null);
        addSongAndOpen({ ...draft, ...follow }, { follow });
    }, [addSongAndOpen, webSearchSong]);

    const hidePlayingSong = useCallback(() => setHiddenPlayingKey(playingSong?.key ?? null), [playingSong?.key]);

    useEffect(() => {
        if (!nowPlaying.supported) return undefined;
        let active = true;
        AsyncStorage.getItem(PLAYING_INVITE_DISMISSED_KEY)
            .then((dismissed) => { if (active) setPlayingInviteOpen(!dismissed); })
            .catch(() => {});
        return () => { active = false; };
    }, [nowPlaying.supported]);
    const openSavedSong = useCallback((songId) => {
        setFollowedSong(null);
        setSelectedSongId(songId);
    }, []);
    const dismissPlayingInvite = useCallback(() => {
        setPlayingInviteOpen(false);
        AsyncStorage.setItem(PLAYING_INVITE_DISMISSED_KEY, '1').catch(() => {});
    }, []);
    // The tips icon: the same offer again.
    const reopenPlayingInvite = useCallback(() => {
        setPlayingInviteOpen(true);
        AsyncStorage.removeItem(PLAYING_INVITE_DISMISSED_KEY).catch(() => {});
    }, []);
    const playingAccessOff = nowPlaying.supported && !nowPlaying.access;

    const handleUpdateSong = useCallback((songId, patch) => {
        const currentSong = songs.find((song) => song.id === songId);
        if (!currentSong) {
            return;
        }

        const nextSong = {
            ...currentSong,
            ...patch,
            language: normalizeBookLanguage(patch.language ?? currentSong.language ?? targetLanguage),
            lines: patch.lyrics !== undefined ? countSongLines(patch.lyrics) : currentSong.lines,
            updatedAt: new Date().toISOString(),
        };
        const updatedSong = normalizeStoredSong(nextSong, targetLanguage) ?? currentSong;
        const nextSongs = songs.map((song) => (
            song.id === songId ? updatedSong : song
        ));

        try {
            serializeSongsForStorage(nextSongs);
        } catch (error) {
            if (isSongStorageLimitError(error)) {
                showSongStorageLimitAlert(error, t);
                return;
            }
            throw error;
        }

        setSongs(nextSongs);
        syncSongToCloud(updatedSong);
    }, [songs, syncSongToCloud, targetLanguage, t]);
    handleUpdateSongRef.current = handleUpdateSong;

    const handleDeleteSong = useCallback((songId) => {
        setSongs((previous) => previous.filter((song) => song.id !== songId));
        setSelectedSongId(null);

        if (
            !user?.id
            || syncPaused
            || activeOwnerId !== user.id
            || !isCurrentSyncGeneration(syncGeneration)
        ) {
            return;
        }

        try {
            assertCanUploadForOwner({ ownerId: activeOwnerId, user });
        } catch (error) {
            console.warn('[Home] Refusing song delete sync:', error?.message ?? error);
            return;
        }

        softDeleteUserSong({
            user,
            ownerId: activeOwnerId,
            generation: syncGeneration,
            songId,
            targetLanguage,
        }).catch((error) => {
            console.warn('[Home] Failed to delete cloud song:', error?.message ?? error);
        });
    }, [activeOwnerId, syncGeneration, syncPaused, targetLanguage, user]);

    const handleSelectedSongSavedTermsChange = useCallback((savedTerms) => {
        if (!selectedSong) {
            return;
        }

        const nextSongs = songs.map((song) => (
            song.id === selectedSong.id
                ? { ...song, savedTerms }
                : song
        ));

        try {
            serializeSongsForStorage(nextSongs);
        } catch (error) {
            if (isSongStorageLimitError(error)) {
                showSongStorageLimitAlert(error, t);
                return;
            }
            throw error;
        }

        setSongs(nextSongs);
    }, [selectedSong, songs, t]);

    // A row's one meta line: the author, then how far in (once a book has
    // been started) or its length. The section above already names the level.
    const getCollectionBookMeta = useCallback((book) => {
        const progress = typeof book?.progress === 'number' ? getBookProgress(book) : 0;
        const percent = Math.round(progress * 100);
        let detail = null;
        if (percent >= 100) {
            detail = t('finished.badge');
        } else if (percent > 0) {
            detail = t('home.percentComplete', { percent });
        } else {
            const wordCount = getBookWordCount(book);
            detail = wordCount ? formatWordCount(wordCount, t) : null;
        }
        return [getBookAuthor(book, t), detail].filter(Boolean).join(' · ');
    }, [t]);

    const renderCollectionEmptyState = ({
        icon,
        title,
        body,
        primaryLabel,
        primaryIcon,
        onPrimaryPress,
        secondaryLabel,
        onSecondaryPress,
    }) => (
        <View style={styles.collectionEmptyState}>
            <View style={styles.collectionEmptyIcon}>
                <Feather name={icon} size={22} color={HOME_COLORS.sub} />
            </View>
            <Text style={styles.collectionEmptyTitle}>{title}</Text>
            <Text style={styles.collectionEmptyCopy}>{body}</Text>
            <View style={styles.collectionEmptyActions}>
                {primaryLabel ? (
                    <TouchableOpacity
                        activeOpacity={Motion.pressedOpacity}
                        onPress={onPrimaryPress}
                        style={styles.collectionEmptyPrimary}
                    >
                        {primaryIcon ? <Feather name={primaryIcon} size={18} color={HOME_COLORS.onAccent} /> : null}
                        <Text style={styles.collectionEmptyPrimaryText}>{primaryLabel}</Text>
                    </TouchableOpacity>
                ) : null}
                {secondaryLabel ? (
                    <TouchableOpacity
                        activeOpacity={Motion.pressedOpacity}
                        onPress={onSecondaryPress}
                        style={styles.collectionEmptySecondary}
                    >
                        <Text style={styles.collectionEmptySecondaryText}>{secondaryLabel}</Text>
                    </TouchableOpacity>
                ) : null}
            </View>
        </View>
    );

    // Empty "My Books" when learning English: the two ways in, bring an EPUB or
    // take a free book from the library, with every free book listed under them.
    const renderStartWays = () => {
        const freeBooks = sortedPublicDomainBookRows;
        const options = [
            {
                key: 'own',
                icon: 'file-plus',
                title: t('home.startOwnTitle'),
                body: t('home.startOwnBody'),
                action: t('home.startOwnAction'),
                onPress: confirmAddBook,
                primary: false,
            },
            {
                key: 'free',
                icon: 'book-open',
                title: t('home.startFreeTitle'),
                body: t('home.startFreeBody'),
                action: t('home.startFreeAction'),
                onPress: () => pickShelf('public-domain'),
                primary: true,
            },
        ];

        return (
            <View>
                <View style={styles.startWaysWrap}>
                    <Text style={styles.startWaysTitle}>{t('home.startTwoWaysTitle')}</Text>
                    {options.map((option, index) => (
                        <View key={option.key} style={styles.startWayCard}>
                            <View style={styles.startWayHead}>
                                <View style={styles.startWayNumber}>
                                    <Text style={styles.startWayNumberText}>{index + 1}</Text>
                                </View>
                                <Text style={styles.startWayTitle}>{option.title}</Text>
                            </View>
                            <Text style={styles.starterCopy}>{option.body}</Text>
                            <TouchableOpacity
                                accessibilityRole="button"
                                activeOpacity={Motion.pressedOpacity}
                                onPress={option.onPress}
                                style={option.primary ? styles.starterPrimary : styles.startWaySecondary}
                            >
                                <Feather
                                    name={option.icon}
                                    size={18}
                                    color={option.primary ? HOME_COLORS.onAccent : HOME_COLORS.text}
                                />
                                <Text
                                    style={option.primary
                                        ? styles.collectionEmptyPrimaryText
                                        : styles.starterSecondaryText}
                                >
                                    {option.action}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    ))}
                </View>
                {publicLibraryLoading ? (
                    <View style={styles.startWaysLoading}>
                        <ShelfPlaceholder label={t('home.loadingPublicLibrary')} rows={4} />
                    </View>
                ) : freeBooks.length > 0 ? (
                    <View style={styles.easeSection}>
                        <View style={styles.easeSectionHeader}>
                            <Text style={styles.easeSectionTitle}>{t('home.publicDomain')}</Text>
                            <Text style={styles.easeSectionCount}>{formatNumber(freeBooks.length)}</Text>
                        </View>
                        {renderBookRows(freeBooks, t('home.publicDomain'))}
                    </View>
                ) : null}
            </View>
        );
    };

    // Empty "My Books" with a bundled book to suggest: a one-tap "Start reading"
    // card (adds the book to the shelf and opens it, exactly like Read on the
    // public-domain preview), with Import / Browse kept as secondary actions.
    const renderStarterBookCard = (book) => {
        const title = getBookTitle(book, t);
        const author = getBookAuthor(book, t);
        // The title is shown in the app's language; the original goes under it.
        const translatedTitle = getOriginalBookCredit(book, t);
        const wordCount = getBookWordCount(book);
        const meta = [
            wordCount ? formatWordCount(wordCount, t) : null,
            t('home.publicDomain'),
        ].filter(Boolean).join(' · ');
        const openStarterBook = () => handlePublicDomainBookPress(book);

        return (
            <Appear style={styles.starterWrap}>
                <View style={styles.starterCard}>
                    <Text style={styles.collectionEyebrow}>{t('home.starterEyebrow')}</Text>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('home.starterPreviewA11y', { title, author })}
                        onPress={() => handleBookPreviewPress(book, 0)}
                        style={({ pressed }) => [styles.starterBookRow, pressed && styles.pressed]}
                    >
                        <Book3D
                            width={66}
                            height={96}
                            radius={2}
                        >
                            <BookCover
                                book={book}
                                width={66}
                                height={96}
                                style={styles.bookRowCover}
                                titleStyle={styles.bookRowCoverText}
                            />
                        </Book3D>
                        <View style={styles.bookRowCopy}>
                            <Text
                                style={[styles.starterTitle, getSerifFontForText(title)]}
                                numberOfLines={2}
                            >
                                {title}
                            </Text>
                            {translatedTitle && translatedTitle !== title ? (
                                <Text style={styles.starterTranslatedTitle} numberOfLines={1}>
                                    {translatedTitle}
                                </Text>
                            ) : null}
                            <Text
                                style={[styles.bookRowAuthor, hasKoreanText(author) && styles.koreanInlineText]}
                                numberOfLines={1}
                            >
                                {author}
                            </Text>
                            {meta ? (
                                <Text style={styles.bookRowMeta} numberOfLines={1}>
                                    {meta}
                                </Text>
                            ) : null}
                        </View>
                    </Pressable>
                    <Text style={styles.starterCopy}>{t('home.starterBody')}</Text>
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={t('home.starterStartA11y', { title })}
                        activeOpacity={Motion.pressedOpacity}
                        onPress={openStarterBook}
                        style={styles.starterPrimary}
                    >
                        <Feather name="book-open" size={18} color={HOME_COLORS.onAccent} />
                        <Text style={styles.collectionEmptyPrimaryText}>{t('home.startReading')}</Text>
                    </TouchableOpacity>
                    <View style={styles.starterSecondaryActions}>
                        <TouchableOpacity
                            accessibilityRole="button"
                            activeOpacity={Motion.pressedOpacity}
                            onPress={confirmAddBook}
                            style={styles.starterSecondary}
                        >
                            <Text
                                style={styles.starterSecondaryText}
                                numberOfLines={1}
                                // Two half-width buttons: longer languages shrink to fit.
                                adjustsFontSizeToFit
                                minimumFontScale={0.75}
                            >
                                {t('home.importEpub')}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            accessibilityRole="button"
                            activeOpacity={Motion.pressedOpacity}
                            onPress={() => pickShelf('public-domain')}
                            style={styles.starterSecondary}
                        >
                            <Text style={styles.starterSecondaryText} numberOfLines={1}>{t('home.browse')}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Appear>
        );
    };

    const renderBookGrid = (items, style = null, { onLongPress = null } = {}) => (
        <View style={[styles.bookGrid, style]}>
            {items.map((book, index) => {
                const bookKey = getBookKey(book, `${index}`);
                const isDownloadingBook = downloadingBookId === bookKey;

                return (
                    <Pressable
                        key={book.uri || book.id || book.publicLibraryId || `${book.title}-${index}`}
                        accessibilityRole="button"
                        accessibilityLabel={`${getBookTitle(book, t)}, ${getBookAuthor(book, t)}`}
                        onPress={() => handleBookPreviewPress(book, index)}
                        onLongPress={onLongPress ? () => onLongPress(book) : undefined}
                        delayLongPress={280}
                        style={({ pressed }) => [
                            styles.bookTile,
                            { width: bookTileWidth },
                            pressed && styles.pressed,
                        ]}
                    >
                        <View style={styles.bookCoverContainer}>
                            <Book3D
                                width={bookTileWidth}
                                height={bookCoverHeight}
                                radius={2}
                            >
                                <BookCover
                                    book={book}
                                    width={bookTileWidth}
                                    height={bookCoverHeight}
                                    style={styles.bookCover}
                                    titleStyle={styles.bookCoverText}
                                />
                            </Book3D>
                            {isBookFinished(book) ? (
                                <FinishedRibbon
                                    color={HOME_COLORS.accent}
                                    iconColor={HOME_COLORS.onAccent}
                                    style={styles.bookGridFinishedRibbon}
                                />
                            ) : null}
                            {!isBookDownloaded(book) || isDownloadingBook ? (
                                <View style={styles.bookGridDownloadBadge}>
                                    {isDownloadingBook ? (
                                        <LoadingDots size={3} gap={2} color={HOME_COLORS.accent} />
                                    ) : (
                                        <Feather name="download" size={11} color={HOME_COLORS.accent} />
                                    )}
                                </View>
                            ) : null}
                        </View>
                    </Pressable>
                );
            })}
        </View>
    );

    const renderBookRows = (items, sourceLabel, { onLongPress = null, style = null } = {}) => (
        <View style={[styles.bookRows, style]}>
            {items.map((book, index) => {
                const bookKey = getBookKey(book, `${index}`);
                const isDownloadingBook = downloadingBookId === bookKey;

                return (
                    <Pressable
                        key={book.uri || book.id || book.publicLibraryId || `${book.title}-${index}`}
                        accessibilityRole="button"
                        onPress={() => handleBookPreviewPress(book, index)}
                        onLongPress={onLongPress ? () => onLongPress(book) : undefined}
                        delayLongPress={280}
                        style={({ pressed }) => [
                            styles.bookRow,
                            index === items.length - 1 && styles.bookRowLast,
                            pressed && styles.pressed,
                        ]}
                    >
                        <View>
                            <Book3D
                                width={ROW_COVER_WIDTH}
                                height={ROW_COVER_HEIGHT}
                                radius={2}
                            >
                                <BookCover
                                    book={book}
                                    width={ROW_COVER_WIDTH}
                                    height={ROW_COVER_HEIGHT}
                                    style={styles.bookRowCover}
                                    artOnly
                                />
                            </Book3D>
                            {isBookFinished(book) ? (
                                <FinishedRibbon
                                    color={HOME_COLORS.accent}
                                    iconColor={HOME_COLORS.onAccent}
                                    size="small"
                                    style={styles.bookRowFinishedRibbon}
                                />
                            ) : null}
                        </View>
                        <View style={styles.bookRowCopy}>
                            <View style={styles.bookRowTitleLine}>
                                <Text
                                    style={[
                                        styles.bookRowTitle,
                                        getSerifFontForText(getBookTitle(book, t), 'medium'),
                                    ]}
                                    numberOfLines={1}
                                >
                                    {getBookTitle(book, t)}
                                </Text>
                                {isPdfBook(book) ? (
                                    <View style={styles.inlineBadge}>
                                        <Text style={styles.inlineBadgeText}>PDF</Text>
                                    </View>
                                ) : null}
                            </View>
                            {/* One meta line: author, then progress or length. */}
                            <Text style={styles.bookRowMeta} numberOfLines={1}>
                                {isDownloadingBook
                                    ? t('home.downloading')
                                    : getCollectionBookMeta(book, sourceLabel)}
                            </Text>
                        </View>
                        <Feather name="chevron-right" size={18} color={HOME_COLORS.tertiary} />
                    </Pressable>
                );
            })}
        </View>
    );

    const renderFolderCover = (book, coverWidth, coverHeight) => (
        <BookCover
            book={book}
            width={coverWidth}
            height={coverHeight}
            style={styles.bookCover}
            titleStyle={styles.folderCoverText}
        />
    );

    // Folders as tiles: the pile of covers, then the name and count under it.
    const renderFolderGrid = (folders) => (
        <View style={[styles.bookGrid, styles.folderGrid]}>
            {folders.map(({ folder, books: folderBooks }) => (
                <Pressable
                    key={folder.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${folder.name}, ${formatBookCount(t, 'home.bookCount', folderBooks.length)}`}
                    onPress={() => handleOpenFolder(folder.id)}
                    style={({ pressed }) => [
                        styles.bookTile,
                        { width: bookTileWidth },
                        pressed && styles.folderPressed,
                    ]}
                >
                    <FolderStack
                        books={folderBooks}
                        width={bookTileWidth}
                        height={bookCoverHeight}
                        renderCover={renderFolderCover}
                        edgeColor={HOME_COLORS.bg}
                        emptyColor={HOME_COLORS.faint}
                    />
                    <Text style={styles.folderTileName} numberOfLines={1}>{folder.name}</Text>
                    <Text style={styles.folderTileCount}>{formatNumber(folderBooks.length)}</Text>
                </Pressable>
            ))}
        </View>
    );

    // Folders as rows, matching the book rows under them.
    const renderFolderRows = (folders, isLastGroup) => (
        <View style={[styles.bookRows, styles.folderRows]}>
            {folders.map(({ folder, books: folderBooks }, index) => (
                <Pressable
                    key={folder.id}
                    accessibilityRole="button"
                    onPress={() => handleOpenFolder(folder.id)}
                    style={({ pressed }) => [
                        styles.bookRow,
                        isLastGroup && index === folders.length - 1 && styles.bookRowLast,
                        pressed && styles.pressed,
                    ]}
                >
                    <FolderStack
                        books={folderBooks}
                        width={ROW_COVER_WIDTH}
                        height={ROW_COVER_HEIGHT}
                        renderCover={renderFolderCover}
                        edgeColor={HOME_COLORS.bg}
                        emptyColor={HOME_COLORS.faint}
                    />
                    <View style={styles.bookRowCopy}>
                        <Text style={[styles.bookRowTitle, getSerifFontForText(folder.name, 'medium')]} numberOfLines={1}>
                            {folder.name}
                        </Text>
                        <Text style={styles.bookRowMeta} numberOfLines={1}>
                            {formatBookCount(t, 'home.bookCount', folderBooks.length)}
                        </Text>
                    </View>
                    <Feather name="chevron-right" size={18} color={HOME_COLORS.tertiary} />
                </Pressable>
            ))}
        </View>
    );

    // "Your books": folders first, then the books in no folder. With a folder
    // open, the section shows that folder's books in place, with a way back.
    const renderYourBooksSection = (section) => {
        const isGrid = effectiveCollectionViewMode === 'grid';
        const longPress = { onLongPress: handleBookLongPress };
        const { folders, looseBooks } = yourBooksShelf;
        const renderBooks = (items) => (isGrid
            ? renderBookGrid(items, styles.bookGridInSection, longPress)
            : renderBookRows(items, t('home.onDevice'), longPress));

        if (openFolderEntry) {
            const { folder, books: folderBooks } = openFolderEntry;
            return (
                <Appear key={`folder:${folder.id}:${shelfRevision}`} style={styles.easeSection}>
                    <View style={styles.shelfSectionHeader}>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={section.title}
                            hitSlop={10}
                            onPress={() => handleOpenFolder(null)}
                            style={({ pressed }) => [styles.folderBackButton, pressed && styles.pressed]}
                        >
                            <Feather name="chevron-left" size={18} color={HOME_COLORS.accent} />
                            <Text style={styles.folderBackLabel} numberOfLines={1}>{section.title}</Text>
                        </Pressable>
                        <Text style={[styles.easeSectionTitle, styles.folderOpenName]} numberOfLines={1} accessibilityRole="header">
                            {folder.name}
                        </Text>
                        <View style={styles.shelfSectionSpacer} />
                        <Text style={styles.easeSectionCount}>{formatNumber(folderBooks.length)}</Text>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={t('home.folderRename')}
                            hitSlop={8}
                            onPress={() => setFolderSheet({ mode: 'rename', folder })}
                            style={({ pressed }) => [styles.shelfSectionButton, pressed && styles.pressed]}
                        >
                            <Feather name="edit-2" size={15} color={HOME_COLORS.sub} />
                        </Pressable>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={t('home.folderDelete')}
                            hitSlop={8}
                            onPress={() => handleDeleteFolder(folder)}
                            style={({ pressed }) => [styles.shelfSectionButton, pressed && styles.pressed]}
                        >
                            <Feather name="trash-2" size={15} color={HOME_COLORS.sub} />
                        </Pressable>
                    </View>
                    {folderBooks.length > 0
                        ? renderBooks(folderBooks)
                        : <Text style={styles.folderEmptyHint}>{t('home.folderEmpty')}</Text>}
                </Appear>
            );
        }

        return (
            <Appear
                key={`${section.key}:${shelfRevision}`}
                still={!folderVisitedRef.current && shelfRevision === 0}
                style={styles.easeSection}
            >
                <View style={styles.shelfSectionHeader}>
                    <Text style={styles.easeSectionTitle} accessibilityRole="header">{section.title}</Text>
                    <View style={styles.shelfSectionSpacer} />
                    <Text style={styles.easeSectionCount}>{formatNumber(section.books.length)}</Text>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('home.folderNew')}
                        hitSlop={8}
                        onPress={() => setFolderSheet({ mode: 'new' })}
                        style={({ pressed }) => [styles.shelfSectionButton, pressed && styles.pressed]}
                    >
                        <Feather name="folder-plus" size={17} color={HOME_COLORS.accent} />
                    </Pressable>
                </View>
                {folders.length > 0
                    ? (isGrid ? renderFolderGrid(folders) : renderFolderRows(folders, looseBooks.length === 0))
                    : null}
                {looseBooks.length > 0 ? renderBooks(looseBooks) : null}
            </Appear>
        );
    };

    // A song or a book's page, over the shelf (see PageStack).
    let openPage = null;
    if (selectedSong) {
        openPage = (
            <SongReader
                key={selectedSong.id}
                song={selectedSong}
                autoPlay={autoPlaySongId === selectedSong.id}
                follow={followedSong}
                onShowPlaying={canOpenPlaying ? openPlayingSong : null}
                onClose={() => {
                    setAutoPlaySongId(null);
                    setSelectedSongId(null);
                    setFollowedSong(null);
                }}
                onSongUpdate={(patch) => handleUpdateSong(selectedSong.id, patch)}
                onSongDelete={() => handleDeleteSong(selectedSong.id)}
                onSavedTermsChange={handleSelectedSongSavedTermsChange}
            />
        );
    } else if (selectedPreviewBook) {
        const previewKey = getBookKey(selectedPreviewBook, `${selectedBookPreview?.index ?? 0}`);
        const previewUri = selectedPreviewBook.uri;
        const previewPublicDownloadState = selectedPreviewBook.publicLibraryId
            ? publicLibraryDownloadStates[selectedPreviewBook.publicLibraryId]
            : null;
        const previewDownloadInProgress = previewPublicDownloadState === 'downloading'
            || typeof previewPublicDownloadState === 'number';
        const previewActionBusy = (
            (!isBookDownloaded(selectedPreviewBook) && downloadingBookId === previewKey)
            || previewDownloadInProgress
            || (!!previewUri && openingBookUri === previewUri)
        );

        openPage = (
            <BookPreview
                book={selectedPreviewBook}
                actionBusy={previewActionBusy}
                downloadProgress={typeof previewPublicDownloadState === 'number' ? previewPublicDownloadState : null}
                isInLibrary={previewInLibrary}
                readingEase={previewReadingEase}
                latestNote={previewNote}
                onBack={() => setSelectedBookPreview(null)}
                onRead={handleReadPreviewBook}
                onAddToLibrary={handleAddPreviewBookToLibrary}
                onToggleFavorite={handleTogglePreviewFavorite}
                onDelete={handleDeletePreviewBook}
                onEdit={handleEditPreviewBook}
            />
        );
    }

    return (
        <HomeThemeContext.Provider value={homeThemeValue}>
        <PageStack page={openPage} leaveAtOnce={pageLeavesAtOnceRef.current} backgroundColor={HOME_COLORS.bg}>
        <Screen backgroundColor={HOME_COLORS.bg} contentContainerStyle={styles.screenFrame}>
            {/* What the glass over the page (the top buttons, the calendar and
                the Read/Learn pill) shows through to. */}
            <GlassTarget>
            <Animated.ScrollView
                ref={pageScrollRef}
                onContentSizeChange={(_width, height) => { contentHeightRef.current = height; }}
                contentContainerStyle={styles.screenContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                onLayout={(event) => { viewportHeightRef.current = event.nativeEvent.layout.height; }}
                onScroll={onHomeScroll}
                onScrollEndDrag={trimShelf}
                onMomentumScrollEnd={trimShelf}
                scrollEventThrottle={16}
            >
            <Pressable
                accessible={false}
                disabled={!activeBookMenuKey}
                onPress={() => setActiveBookMenuKey(null)}
                style={[
                    styles.stack,
                    { paddingTop: TOP_BAR_HEIGHT, paddingBottom: pageEndRoom },
                ]}
            >
                {/* A book being added, and the step it is on. */}
                <Fold open={isImporting}>
                    <View style={styles.importStatusRow} accessibilityLiveRegion="polite">
                        <LoadingDots size={5} gap={5} color={HOME_COLORS.secondary} />
                        <Text style={styles.importStatusText} numberOfLines={1}>
                            {importProgress?.step === 'file' ? t('books.importingFile')
                                : importProgress?.step === 'text' ? t('books.importingText', { percent: formatNumber(importProgress.percent ?? 0) })
                                    : importProgress?.step === 'cover' ? t('books.importingCover')
                                        : t('books.importing')}
                        </Text>
                    </View>
                </Fold>

                {/* The reader's voice, while it's on: under the title bar. */}
                <ListenMiniPlayer onOpenReader={openReaderFromPlayer} />

                {/* The song a music app is playing, when there are lyrics to
                    read in the language being learned. */}
                <NowPlayingBar
                    song={canOpenPlaying && hiddenPlayingKey !== playingSong.key ? playingSong : null}
                    onOpen={openPlayingSong}
                    onHide={hidePlayingSong}
                />

                <HomeHero
                    book={featuredBook}
                    classicBook={classicBook}
                    ownerId={activeOwnerId}
                    profileId={activeProfileId}
                    language={targetLanguage}
                    screenWidth={width}
                    onResumeBook={handleResumeFeaturedBook}
                    opening={openingBook}
                    onPressBook={handleBookPreviewPress}
                    onOpenReading={handleOpenAdaptedReading}
                />

                <View style={styles.libraryControls}>
                    <View style={styles.libraryHeader}>
                        <Text style={styles.libraryTitle} accessibilityRole="header">{t('home.yourShelf')}</Text>
                        <View style={styles.collectionViewIcons}>
                            <ViewToggle
                                visible={activeLibraryTab === 'Books'}
                                value={collectionViewMode}
                                onChange={pickViewMode}
                                segmentStyles={segmentStyles}
                            />
                            {activeLibraryTab === 'Songs' && playingAccessOff && !playingInviteOpen ? (
                                <TouchableOpacity
                                    accessibilityRole="button"
                                    accessibilityLabel={t('song.playing.tips')}
                                    activeOpacity={Motion.pressedOpacity}
                                    onPress={reopenPlayingInvite}
                                    style={styles.collectionViewButton}
                                    testID="songs-tips"
                                >
                                    <MaterialIcons name="lightbulb-outline" size={22} color={HOME_COLORS.text} />
                                </TouchableOpacity>
                            ) : null}
                            <TouchableOpacity
                                accessibilityRole="button"
                                accessibilityLabel={activeLibraryTab === 'Songs' ? t('home.writeSong') : t('home.importBookAction')}
                                activeOpacity={Motion.pressedOpacity}
                                onPress={() => {
                                    if (activeLibraryTab === 'Songs') {
                                        handleAddSong();
                                    } else {
                                        confirmAddBook();
                                    }
                                }}
                                style={styles.collectionViewButton}
                            >
                                <Feather
                                    name="plus"
                                    size={22}
                                    color={HOME_COLORS.text}
                                />
                            </TouchableOpacity>
                        </View>
                    </View>
                    <ShelfTabs
                        activeId={activeShelfTab}
                        tabs={[
                            { id: 'mine', label: t('home.myBooks'), onPress: () => pickShelf('mine') },
                            { id: 'public-domain', label: t('home.publicDomain'), onPress: () => pickShelf('public-domain') },
                            { id: 'songs', label: t('home.songs'), onPress: () => pickShelf('songs') },
                        ]}
                    />
                </View>

            <View
                onLayout={(event) => { shelfTopRef.current = event.nativeEvent.layout.y; }}
                style={shelfMinHeight > 0 ? { minHeight: shelfMinHeight } : null}
            >
            {/* Each tab, and covers or rows, fades in as it is picked. */}
            <Appear
                key={`${activeShelfTab}:${effectiveCollectionViewMode}`}
                still={!shelfChangedRef.current}
            >
            {activeLibraryTab === 'Books' ? (
                <View style={styles.booksSection}>
                    <View style={styles.bookFilterRowHidden}>
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.bookFilterRow}
                    >
                        {BOOK_FILTERS.map((filter) => {
                            const isActive = activeBookFilter === filter.id;
                            const count = bookFilterCounts[filter.id] ?? 0;

                            return (
                                <TouchableOpacity
                                    key={filter.id}
                                    activeOpacity={Motion.pressedOpacity}
                                    onPress={() => {
                                        setActiveBookMenuKey(null);
                                        setActiveBookFilter(filter.id);
                                    }}
                                    accessibilityLabel={t('home.filterWithCount', {
                                        filter: t(filter.labelKey),
                                        books: formatBookCount(t, 'home.bookCount', count),
                                    })}
                                    style={[
                                        styles.bookFilterChip,
                                        filter.iconOnly && styles.bookFilterIconChip,
                                        isActive && styles.bookFilterChipActive,
                                    ]}
                                >
                                    {filter.iconOnly ? (
                                        <Ionicons
                                            name={isActive ? 'star' : 'star-outline'}
                                            size={17}
                                            color={isActive ? HOME_COLORS.bg : HOME_COLORS.accent}
                                        />
                                    ) : (
                                        <Text style={[
                                            styles.bookFilterChipText,
                                            isActive && styles.bookFilterChipTextActive,
                                        ]}>
                                            {t(filter.labelKey)}
                                        </Text>
                                    )}
                                    <Text style={[
                                        styles.bookFilterChipCount,
                                        isActive && styles.bookFilterChipCountActive,
                                    ]}>
                                        {count}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                    </View>

                    {!showingPublicDomainBooks ? (
                        <>
                            {filteredLibraryBooks.length === 0 && activeBookFilter !== 'favorites' && starterBook ? (
                                renderStarterBookCard(starterBook)
                            ) : filteredLibraryBooks.length === 0 && activeBookFilter !== 'favorites' && useRemotePublicLibrary ? (
                                renderStartWays()
                            ) : filteredLibraryBooks.length === 0 && activeBookFilter !== 'favorites' && starterBookPending ? (
                                <View style={styles.collectionEmptyState} />
                            ) : filteredLibraryBooks.length === 0 ? (
                                renderCollectionEmptyState({
                                    icon: activeBookFilter === 'favorites' ? 'star' : 'book-open',
                                    title: activeBookFilter === 'favorites' ? t('home.noFavoritesTitle') : t('home.shelfEmptyTitle'),
                                    body: activeBookFilter === 'favorites'
                                        ? t('home.noFavoritesBody')
                                        : t('home.shelfEmptyBody'),
                                    primaryLabel: activeBookFilter === 'favorites' ? null : t('home.importEpub'),
                                    primaryIcon: activeBookFilter === 'favorites' ? null : 'file-plus',
                                    onPrimaryPress: confirmAddBook,
                                    secondaryLabel: activeBookFilter === 'favorites' ? null : t('home.browse'),
                                    onSecondaryPress: () => pickShelf('public-domain'),
                                })
                            ) : myBookSections ? (
                                myBookSections.map((section) => (section.key === 'uploaded' ? renderYourBooksSection(section) : (
                                    <View key={section.key} style={styles.easeSection}>
                                        <View style={styles.easeSectionHeader}>
                                            <Text style={styles.easeSectionTitle} accessibilityRole="header">{section.title}</Text>
                                            <Text style={styles.easeSectionCount}>{formatNumber(section.books.length)}</Text>
                                        </View>
                                        {effectiveCollectionViewMode === 'grid'
                                            ? renderBookGrid(section.books, styles.bookGridInSection)
                                            : renderBookRows(section.books, t('home.onDevice'))}
                                    </View>
                                )))
                            ) : (
                                effectiveCollectionViewMode === 'grid'
                                    ? renderBookGrid(filteredLibraryBooks)
                                    : renderBookRows(filteredLibraryBooks, t('home.onDevice'))
                            )}
                        </>
                    ) : showingPublicDomainBooks ? (
                        <>
                            {publicLibraryLoading ? (
                                <>
                                    <ShelfPlaceholder label={t('home.loadingPublicLibrary')} />
                                    {__DEV__ ? (
                                        <View style={styles.publicLibraryDiagnostics}>
                                            {getPublicLibraryDiagnosticLines(publicLibraryDiagnostics, t).map((line) => (
                                                <Text key={line} style={styles.publicLibraryDiagnosticText}>
                                                    {line}
                                                </Text>
                                            ))}
                                        </View>
                                    ) : null}
                                </>
                            ) : publicLibraryError ? (
                                <View style={styles.emptyBooksPanel}>
                                    <Text style={styles.emptyBooksTitle}>{t('home.publicLibraryUnavailableTitle')}</Text>
                                    <RetryNotice
                                        colors={colors}
                                        text={t('home.publicLibraryUnavailableBody')}
                                        onRetry={() => setPublicLibraryAttempt((attempt) => attempt + 1)}
                                    />
                                    <View style={styles.publicLibraryDiagnostics}>
                                        {getPublicLibraryDiagnosticLines(publicLibraryDiagnostics, t).map((line) => (
                                            <Text key={line} style={styles.publicLibraryDiagnosticText}>
                                                {line}
                                            </Text>
                                        ))}
                                    </View>
                                </View>
                            ) : sortedPublicDomainBookRows.length === 0 ? (
                                renderCollectionEmptyState({
                                    icon: 'search',
                                    title: t('home.noMatchesTitle'),
                                    body: t('home.noMatchesBody'),
                                    primaryLabel: t('home.clearFilters'),
                                    primaryIcon: 'rotate-ccw',
                                    onPrimaryPress: () => {
                                        setActivePublicDomainSort('ease');
                                        setPublicDomainSortDirection('asc');
                                    },
                                })
                            ) : publicDomainEaseSections ? (
                                publicDomainEaseSections.map((section) => (
                                    <View key={section.key} style={styles.easeSection}>
                                        <View style={styles.easeSectionHeader}>
                                            <Text style={styles.easeSectionTitle}>{section.title}</Text>
                                            <Text style={styles.easeSectionCount}>{formatNumber(section.books.length)}</Text>
                                        </View>
                                        {effectiveCollectionViewMode === 'grid'
                                            ? renderBookGrid(section.books, styles.bookGridInSection)
                                            : renderBookRows(section.books, t('home.publicDomain'))}
                                    </View>
                                ))
                            ) : (
                                effectiveCollectionViewMode === 'grid'
                                    ? renderBookGrid(sortedPublicDomainBookRows)
                                    : renderBookRows(sortedPublicDomainBookRows, t('home.publicDomain'))
                            )}
                        </>
                    ) : null}
                </View>
            ) : (
                <View style={styles.songsPanel}>
                    {playingAccessOff && playingInviteOpen ? (
                        <NowPlayingInvite onDismiss={dismissPlayingInvite} />
                    ) : null}
                    <SongList
                        songs={savedPlayingSong ? songs.filter((song) => song.id !== savedPlayingSong.id) : songs}
                        loaded={songsLoaded}
                        describe={(song) => [
                            localizeStoredPlaceholder(song.artist, t),
                            formatSongWordCount(song, t),
                        ].filter(Boolean).join(' · ')}
                        onOpenSong={openSavedSong}
                        playing={playingSong ? {
                            song: playingSong,
                            found: playingFound,
                            onOpen: openPlayingSong,
                            onSwitch: setTargetLanguage,
                            onSearchWeb: () => setWebSearchSong(playingSong),
                            onRetry: nowPlaying.retry,
                        } : null}
                    />
                    {songsLoaded && songs.length === 0 && !playingSong ? (
                        renderCollectionEmptyState({
                            icon: 'music',
                            title: t('home.noSongsYet'),
                            body: t('home.noSongsBody'),
                            primaryLabel: t('home.writeSong'),
                            onPrimaryPress: handleAddSong,
                        })
                    ) : null}
                </View>
            )}
            </Appear>
            </View>
            </Pressable>
            </Animated.ScrollView>
            </GlassTarget>

            {/* Under the status bar, once the page has scrolled beneath it. */}
            <Animated.View
                pointerEvents="none"
                style={[styles.scrollEdge, {
                    opacity: scrollY.interpolate({ inputRange: [0, 24], outputRange: [0, 1], extrapolate: 'clamp' }),
                }]}
            />

            {/* Today's goal and the profile, shared with Learn. */}
            <AppTopBar
                ownerId={activeOwnerId}
                user={user}
                onProfilePress={() => navigation?.navigate?.('Profile')}
                scrollY={scrollY}
            />

            <FolderSheet
                request={folderSheet}
                folders={yourBooksShelf.folders}
                onClose={() => setFolderSheet(null)}
                onPickFolder={handleFolderSheetPick}
                onRemoveFromFolder={handleFolderSheetRemove}
                onSubmitName={handleFolderSheetName}
            />

            <BookFinishedModal
                book={finishedBook}
                title={finishedBook ? getBookTitle(finishedBook, t) : ''}
                author={finishedBook ? getBookAuthor(finishedBook, t) : ''}
                stats={finishedStats}
                renderCover={(coverWidth, coverHeight) => (
                    <BookCover
                        book={finishedBook}
                        width={coverWidth}
                        height={coverHeight}
                        style={styles.bookCover}
                        titleStyle={styles.bookCoverText}
                    />
                )}
                onClose={() => setFinishedBookUri(null)}
            />

            <PdfCoverSheet
                prompt={pdfCoverPrompt}
                pageInput={pdfCoverPageInput}
                onChangePageInput={setPdfCoverPageInput}
                onFirstPage={choosePdfCoverDefault}
                onNoCover={choosePdfCoverNone}
                onUsePage={choosePdfCoverCustom}
            />

            <EditBookSheet
                visible={!!editBook}
                draft={editDraft}
                onChangeDraft={setEditDraft}
                renderCover={() => (
                    <EditCoverPreview
                        book={{
                            ...editBook,
                            title: editDraft.title,
                            author: editDraft.author,
                            cover: null,
                        }}
                        cover={editDraft.cover}
                    />
                )}
                onPickCover={handlePickCover}
                onClose={() => setEditBook(null)}
                onSave={handleSaveBookEdit}
            />

            <AddSongScreen
                visible={showAddSongModal}
                language={normalizeBookLanguage(targetLanguage)}
                palette={HOME_COLORS}
                isInLibrary={songResultInLibrary}
                onClose={handleCancelSongAdd}
                onAdd={addSongAndOpen}
            />

            <LyricWebSearch
                visible={Boolean(webSearchSong)}
                query={webSearchSong ? `${webSearchSong.artist} ${webSearchSong.title}` : ''}
                language={normalizeBookLanguage(targetLanguage)}
                onClose={() => setWebSearchSong(null)}
                onAdd={addPlayingSongFromWeb}
            />
        </Screen>
        </PageStack>
        </HomeThemeContext.Provider>
    );
};

const createStyles = (HOME_COLORS, colors) => StyleSheet.create({
    screenFrame: {
        flex: 1,
        paddingHorizontal: 0,
        paddingTop: 0,
        paddingBottom: 0,
        position: 'relative',
    },
    screenContent: {
        flexGrow: 1,
        paddingHorizontal: 0,
        paddingTop: 0,
    },
    scrollEdge: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: StyleSheet.hairlineWidth,
        backgroundColor: HOME_COLORS.strongBorder,
    },
    stack: {
        flexGrow: 1,
        gap: 0,
    },
    importStatusRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: Spacing.sm,
        paddingHorizontal: Spacing.screenHorizontalDense,
        paddingVertical: Spacing.sm,
    },
    importStatusText: {
        ...textStyles.caption,
        color: HOME_COLORS.secondary,
        flexShrink: 1,
    },
    heroSection: {
        paddingTop: 0,
    },
    heroScrollContent: {
        paddingTop: Spacing.xl2,
        paddingBottom: Spacing.xl6,
        alignItems: 'center',
    },
    heroItem: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    heroCover: {
        // Book3D cuts the corners.
        borderRadius: 0,
    },
    heroMeta: {
        paddingHorizontal: HOME_CONTENT_HORIZONTAL_PADDING,
    },
    heroMetaText: {
        marginTop: Spacing.xl,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        textAlign: 'center',
        color: HOME_COLORS.sub,
    },
    heroError: {
        marginTop: Spacing.lg,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        textAlign: 'center',
        color: colors.danger,
    },
    heroResumeButton: {
        alignSelf: 'stretch',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: Spacing.md,
        height: 52,
        marginTop: Spacing.xl,
        borderRadius: 26,
        backgroundColor: HOME_COLORS.accent,
    },
    heroResumeButtonOpening: {
        backgroundColor: HOME_COLORS.surface2,
    },
    heroResumeTextOpening: {
        color: HOME_COLORS.tertiary,
    },
    heroResumeText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        lineHeight: 21,
        color: HOME_COLORS.onAccent,
    },
    previewScreen: {
        flex: 1,
        backgroundColor: HOME_COLORS.bg,
    },
    previewScrollContent: {
        paddingHorizontal: 0,
        paddingTop: 0,
        paddingBottom: 104,
    },
    previewScroll: {
        flex: 1,
    },
    previewTopBar: {
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: Spacing.xl,
        paddingTop: Spacing.sm,
        backgroundColor: HOME_COLORS.bg,
    },
    previewTopSpacer: {
        flex: 1,
    },
    previewIconButton: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    previewHero: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: Spacing.xl4,
        paddingHorizontal: Spacing.screenHorizontal,
        paddingTop: Spacing.md,
    },
    previewCover: {
        // Book3D cuts the corners.
        borderRadius: 0,
    },
    previewBookSpine: {
        display: 'none',
    },
    previewSpinePanel: {
        position: 'absolute',
        borderRadius: 3,
    },
    previewSpinePanelRule: {
        position: 'absolute',
        borderWidth: 1,
        opacity: 0.55,
    },
    previewSpineSeam: {
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        width: 1,
        backgroundColor: HOME_COLORS.divider,
    },
    previewSpineTitleBand: {
        position: 'absolute',
        left: 0,
        right: 0,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
    },
    previewSpineTitleGlyph: {
        width: '100%',
        fontFamily: fontFamilies.krSerifSemiBold,
        fontWeight: '600',
        textAlign: 'center',
        letterSpacing: 0,
    },
    previewHeroCopy: {
        flex: 1,
        minWidth: 0,
        gap: 4,
        paddingBottom: 4,
    },
    previewTitle: {
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 26,
        lineHeight: 33,
        color: colors.text,
    },
    previewTitleKorean: {
        fontFamily: fontFamilies.krSerifSemiBold,
        fontSize: 28,
        lineHeight: 36,
    },
    previewAuthor: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 20,
        color: colors.textMuted,
    },
    // The original title and author, under the translated ones.
    previewOriginalCredit: {
        marginTop: 4,
        fontFamily: fontFamilies.serifRegular,
        fontStyle: 'italic',
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    previewTagWrap: {
        alignSelf: 'flex-start',
        marginTop: Spacing.xl,
        borderRadius: radii.chip,
        paddingHorizontal: Spacing.md,
        paddingVertical: 3,
        backgroundColor: HOME_COLORS.surface2,
    },
    previewTagText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 12,
        lineHeight: 16,
        color: HOME_COLORS.secondary,
    },
    previewDownloadBlock: {
        paddingTop: Spacing.xl3,
        paddingHorizontal: Spacing.screenHorizontal,
    },
    previewDownloadNote: {
        marginTop: Spacing.xl3,
        paddingHorizontal: Spacing.screenHorizontal,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: HOME_COLORS.tertiary,
    },
    previewDownloadProgressRail: {
        height: 3,
        borderRadius: 2,
        backgroundColor: HOME_COLORS.divider,
        overflow: 'hidden',
    },
    previewDownloadProgressFill: {
        height: '100%',
        borderRadius: 2,
        backgroundColor: HOME_COLORS.accent,
    },
    // Reading ease: the section label, then a card with the number, the
    // band as meta beside it, a 6px bar and the note.
    previewEaseBlock: {
        marginTop: Spacing.xl6,
        marginHorizontal: Spacing.screenHorizontal,
        gap: Spacing.md,
    },
    previewEaseCard: {
        padding: Spacing.xl3,
        gap: Spacing.xl,
        borderWidth: 1,
        borderColor: HOME_COLORS.divider,
        borderRadius: radii.control,
        backgroundColor: HOME_COLORS.surface,
    },
    previewEaseHeader: {
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: Spacing.lg,
    },
    previewEasePercent: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 20,
        lineHeight: 26,
        color: colors.text,
        fontVariant: ['tabular-nums'],
    },
    previewEaseBand: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: HOME_COLORS.tertiary,
        textAlign: 'right',
    },
    previewEaseBandEasy: {
        color: colors.readerLevelUnderlineEasy,
    },
    previewEaseBandMid: {
        color: colors.readerLevelUnderlineMid,
    },
    previewEaseRail: {
        height: 6,
        borderRadius: 3,
        backgroundColor: HOME_COLORS.divider,
        overflow: 'hidden',
    },
    previewEaseFill: {
        height: '100%',
        borderRadius: 3,
        backgroundColor: HOME_COLORS.accent,
    },
    previewEaseNote: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: HOME_COLORS.tertiary,
    },
    previewEaseLoading: {
        gap: Spacing.xl,
    },
    previewEaseLoadingNumber: {
        marginVertical: 3,
    },
    previewEaseLoadingNote: {
        gap: 7,
        paddingVertical: 3,
    },
    previewEaseEmpty: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.lg,
    },
    previewEaseEmptyText: {
        flex: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: HOME_COLORS.tertiary,
    },
    // The facts (length, level, genre, last opened) as a list card.
    previewMetaGrid: {
        marginTop: Spacing.xl6,
        marginHorizontal: Spacing.screenHorizontal,
        paddingHorizontal: Spacing.xl3,
        borderWidth: 1,
        borderColor: HOME_COLORS.divider,
        borderRadius: radii.control,
        backgroundColor: HOME_COLORS.surface,
    },
    previewMetaItem: {
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: Spacing.xl3,
        paddingVertical: Spacing.lg,
    },
    previewMetaItemRule: {
        borderTopWidth: 1,
        borderTopColor: HOME_COLORS.divider,
    },
    previewMetaLabel: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 20,
        color: HOME_COLORS.secondary,
    },
    previewMetaValue: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
        color: colors.text,
        textAlign: 'right',
    },
    previewAboutSection: {
        marginTop: Spacing.xl5,
        marginHorizontal: Spacing.screenHorizontal,
        paddingTop: Spacing.xl4,
        gap: Spacing.md,
        borderTopWidth: 1,
        borderTopColor: HOME_COLORS.divider,
    },
    previewSectionLabel: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 18,
        color: HOME_COLORS.tertiary,
    },
    previewSnippetText: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 23,
        color: HOME_COLORS.secondary,
    },
    previewAttributionText: {
        fontFamily: fontFamilies.sansRegular,
        color: HOME_COLORS.faint,
        fontSize: 12,
        lineHeight: 16,
        textAlign: 'right',
    },
    previewNoteBlock: {
        marginTop: Spacing.xl5,
        marginHorizontal: Spacing.screenHorizontal,
    },
    previewNoteCard: {
        marginTop: Spacing.md,
        backgroundColor: HOME_COLORS.surface,
        borderWidth: 1,
        borderColor: HOME_COLORS.divider,
        borderRadius: radii.control,
        paddingVertical: Spacing.xl3,
        paddingHorizontal: Spacing.xl3,
    },
    previewNoteText: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 23,
        color: colors.text,
    },
    previewNoteTextKorean: {
        fontFamily: fontFamilies.krSerifRegular,
        fontSize: 16,
        lineHeight: 26,
    },
    previewNoSnippet: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.lg,
    },
    previewNoSnippetText: {
        flex: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: HOME_COLORS.tertiary,
    },
    previewBottomBar: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        flexDirection: 'row',
        gap: Spacing.lg,
        paddingTop: Spacing.xl2,
        paddingHorizontal: Spacing.screenHorizontal,
        backgroundColor: HOME_COLORS.bg,
        borderTopWidth: 1,
        borderTopColor: HOME_COLORS.divider,
    },
    previewSecondaryButton: {
        flex: 1,
        height: 52,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: Spacing.sm,
        paddingHorizontal: Spacing.md,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: HOME_COLORS.border,
        backgroundColor: HOME_COLORS.surface,
    },
    previewSecondaryButtonActive: {
        backgroundColor: HOME_COLORS.surface2,
    },
    previewSecondaryButtonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        lineHeight: 21,
        color: HOME_COLORS.text,
    },
    previewPrimaryButton: {
        flex: 1.4,
        height: 52,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: Spacing.md,
        paddingHorizontal: Spacing.md,
        borderRadius: 14,
        backgroundColor: HOME_COLORS.accent,
    },
    previewPrimaryButtonDisabled: {
        opacity: Motion.disabledOpacity,
    },
    previewPrimaryButtonText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        lineHeight: 21,
        color: HOME_COLORS.onAccent,
    },
    koreanInlineText: {
        fontFamily: fontFamilies.krSerifMedium,
    },
    libraryControls: {
        gap: 0,
        marginTop: Spacing.xl5,
        overflow: 'visible',
    },
    libraryHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.xs,
        paddingLeft: Spacing.screenHorizontalDense,
        paddingRight: Spacing.screenHorizontalDense - Spacing.md,
    },
    libraryTitle: {
        flex: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 21,
        lineHeight: 28,
        color: HOME_COLORS.text,
    },
    collectionEyebrow: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 18,
        color: HOME_COLORS.tertiary,
    },
    collectionViewIcons: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 0,
    },
    collectionViewButton: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    collectionViewButtonDisabled: {
        opacity: Motion.disabledOpacity,
    },
    libraryDivider: {
        height: 0,
    },
    booksSection: {
        gap: 0,
    },
    bookFilterRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: HOME_CONTENT_HORIZONTAL_PADDING,
        paddingTop: 14,
        paddingBottom: 14,
    },
    bookFilterRowHidden: {
        display: 'none',
    },
    bookFilterChip: {
        minHeight: 33,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 7,
        paddingHorizontal: 15,
        paddingVertical: 7,
        borderRadius: 0,
        borderWidth: 1,
        borderColor: HOME_COLORS.border,
        backgroundColor: HOME_COLORS.bg,
    },
    bookFilterIconChip: {
        minWidth: 48,
        paddingHorizontal: 14,
    },
    bookFilterChipActive: {
        borderColor: HOME_COLORS.text,
        backgroundColor: HOME_COLORS.text,
    },
    bookFilterChipText: {
        ...textStyles.sectionTitle,
        fontSize: 13,
        lineHeight: 17,
        color: HOME_COLORS.sub,
        letterSpacing: 0,
    },
    bookFilterChipTextActive: {
        color: HOME_COLORS.bg,
    },
    bookFilterChipCount: {
        fontFamily: fontFamilies.sansBold,
        fontSize: 12,
        lineHeight: 14,
        color: HOME_COLORS.faint,
        opacity: 0.65,
    },
    bookFilterChipCountActive: {
        color: HOME_COLORS.bg,
        opacity: 0.65,
    },
    bookSectionHeader: {
        minHeight: 19,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 14,
        paddingHorizontal: HOME_CONTENT_HORIZONTAL_PADDING,
        paddingTop: 14,
        paddingBottom: 12,
    },
    bookSectionCopy: {
        flex: 1,
        minWidth: 0,
        gap: 3,
    },
    bookSectionCount: {
        ...textStyles.body,
        fontSize: 10,
        lineHeight: 13,
        color: HOME_COLORS.tertiary,
        fontFamily: fontFamilies.sansBold,
        letterSpacing: 0,
    },
    bookSectionHint: {
        ...textStyles.caption,
        maxWidth: 340,
        fontSize: 12,
        lineHeight: 16,
        color: HOME_COLORS.faint,
        letterSpacing: 0,
    },
    bookSectionActions: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        flexWrap: 'wrap',
        flexShrink: 1,
        gap: spacing.sm,
    },
    importInlineButton: {
        minHeight: 28,
        justifyContent: 'center',
    },
    importInlineText: {
        ...textStyles.label,
        fontSize: 10,
        lineHeight: 13,
        color: HOME_COLORS.accent,
        letterSpacing: 0,
    },
    publicDomainSortRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 22,
        paddingTop: 0,
        paddingBottom: 14,
    },
    publicDomainSortChip: {
        minHeight: 30,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 3,
        borderWidth: 1,
        borderColor: HOME_COLORS.border,
        backgroundColor: HOME_COLORS.bg,
    },
    publicDomainSortChipActive: {
        borderColor: HOME_COLORS.accent,
        backgroundColor: HOME_COLORS.accent,
    },
    publicDomainSortChipText: {
        fontFamily: fontFamilies.sansBold,
        fontSize: 11,
        lineHeight: 14,
        color: HOME_COLORS.sub,
        letterSpacing: 0,
    },
    publicDomainSortChipTextActive: {
        color: HOME_COLORS.onAccent,
    },
    emptyBooksPanel: {
        minHeight: 132,
        justifyContent: 'center',
        gap: spacing.xs,
        marginHorizontal: HOME_CONTENT_HORIZONTAL_PADDING,
        marginTop: 8,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.lg,
        borderWidth: 1,
        borderColor: HOME_COLORS.border,
        borderRadius: 4,
        backgroundColor: HOME_COLORS.paper,
    },
    emptyBooksTitle: {
        ...textStyles.sectionTitle,
        fontSize: 18,
        lineHeight: 23,
        color: HOME_COLORS.text,
        letterSpacing: 0,
    },
    emptyBooksCopy: {
        ...textStyles.body,
        maxWidth: 360,
        fontSize: 14,
        lineHeight: 20,
        color: HOME_COLORS.sub,
    },
    collectionEmptyState: {
        minHeight: 320,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 40,
        paddingTop: Spacing.xl8,
        paddingBottom: Spacing.xl8,
    },
    collectionEmptyIcon: {
        width: 56,
        height: 56,
        borderRadius: 28,
        borderWidth: 1,
        borderColor: HOME_COLORS.border,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: Spacing.xl3,
    },
    collectionEmptyTitle: {
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 22,
        lineHeight: 28,
        textAlign: 'center',
        color: HOME_COLORS.text,
    },
    collectionEmptyCopy: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
        maxWidth: 320,
        marginTop: Spacing.lg,
        textAlign: 'center',
        color: HOME_COLORS.sub,
    },
    collectionEmptyActions: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        flexWrap: 'wrap',
        gap: Spacing.lg,
        marginTop: Spacing.xl3,
    },
    collectionEmptyPrimary: {
        height: 46,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: Spacing.md,
        paddingHorizontal: 22,
        borderRadius: 14,
        backgroundColor: HOME_COLORS.accent,
    },
    collectionEmptySecondary: {
        height: 46,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 22,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: HOME_COLORS.border,
        backgroundColor: HOME_COLORS.surface,
    },
    collectionEmptyPrimaryText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
        color: HOME_COLORS.onAccent,
    },
    collectionEmptySecondaryText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 19,
        color: HOME_COLORS.text,
    },
    starterWrap: {
        paddingHorizontal: Spacing.screenHorizontalDense,
        paddingTop: Spacing.xl3,
        paddingBottom: Spacing.xl8,
    },
    starterCard: {
        gap: Spacing.xl2,
        padding: Spacing.xl4,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: HOME_COLORS.divider,
        backgroundColor: HOME_COLORS.surface,
    },
    starterBookRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.xl2,
    },
    starterTitle: {
        fontSize: 19,
        lineHeight: 25,
        color: HOME_COLORS.text,
    },
    starterTranslatedTitle: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 19,
        color: HOME_COLORS.secondary,
        marginTop: 2,
    },
    starterCopy: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 15,
        lineHeight: 22,
        color: HOME_COLORS.secondary,
    },
    starterPrimary: {
        height: 48,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: Spacing.md,
        borderRadius: 14,
        backgroundColor: HOME_COLORS.accent,
    },
    // The English first-run "two ways to start".
    startWaysWrap: {
        gap: Spacing.xl2,
        paddingHorizontal: Spacing.screenHorizontalDense,
        paddingTop: Spacing.xl3,
        paddingBottom: Spacing.xl3,
    },
    startWaysTitle: {
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 22,
        lineHeight: 28,
        color: HOME_COLORS.text,
    },
    startWayCard: {
        gap: Spacing.xl,
        padding: Spacing.xl4,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: HOME_COLORS.divider,
        backgroundColor: HOME_COLORS.surface,
    },
    startWayHead: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.lg,
    },
    startWayNumber: {
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: HOME_COLORS.text,
    },
    startWayNumberText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 17,
        color: HOME_COLORS.surface,
    },
    startWayTitle: {
        flex: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 17,
        lineHeight: 23,
        color: HOME_COLORS.text,
    },
    startWaySecondary: {
        height: 48,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: Spacing.md,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: HOME_COLORS.border,
        backgroundColor: HOME_COLORS.surface,
    },
    startWaysLoading: {
        paddingTop: Spacing.xl,
    },
    starterSecondaryActions: {
        flexDirection: 'row',
        gap: Spacing.md,
    },
    starterSecondary: {
        flex: 1,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: Spacing.md,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: HOME_COLORS.border,
        backgroundColor: HOME_COLORS.surface,
    },
    starterSecondaryText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 14,
        lineHeight: 19,
        color: HOME_COLORS.text,
    },
    // Library ease groups: a small header over each group's books.
    easeSection: {
        paddingTop: Spacing.xl,
    },
    // Section label on the left, its count as meta on the right; no rule
    // under it (the rows carry the hairlines).
    easeSectionHeader: {
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: Spacing.sm,
        marginHorizontal: HOME_CONTENT_HORIZONTAL_PADDING,
        paddingTop: Spacing.sm,
    },
    easeSectionTitle: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 18,
        color: HOME_COLORS.tertiary,
    },
    easeSectionCount: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: HOME_COLORS.tertiary,
    },
    // "Your books" header: the label, then its count and the folder actions
    // at the end.
    shelfSectionHeader: {
        minHeight: 30,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.sm,
        marginHorizontal: HOME_CONTENT_HORIZONTAL_PADDING,
    },
    shelfSectionSpacer: {
        flex: 1,
    },
    shelfSectionButton: {
        width: 30,
        height: 30,
        alignItems: 'center',
        justifyContent: 'center',
    },
    folderBackButton: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 1,
        gap: 2,
        marginLeft: -4,
    },
    folderBackLabel: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 18,
        color: HOME_COLORS.accent,
    },
    folderOpenName: {
        flexShrink: 1,
    },
    folderGrid: {
        paddingTop: Spacing.lg,
        paddingBottom: 0,
    },
    folderRows: {
        paddingBottom: 0,
    },
    folderPressed: {
        opacity: 0.86,
        transform: [{ scale: 0.96 }],
    },
    folderCoverText: {
        fontSize: 15,
        lineHeight: 20,
    },
    folderTileName: {
        marginTop: Spacing.sm,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 12,
        lineHeight: 16,
        color: HOME_COLORS.text,
    },
    folderTileCount: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 11,
        lineHeight: 15,
        color: HOME_COLORS.tertiary,
    },
    folderEmptyHint: {
        paddingHorizontal: HOME_CONTENT_HORIZONTAL_PADDING,
        paddingTop: Spacing.xl2,
        paddingBottom: Spacing.xl8,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: HOME_COLORS.tertiary,
    },
    bookGridInSection: {
        paddingTop: Spacing.lg,
        paddingBottom: Spacing.md,
    },
    bookGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        columnGap: BOOK_GRID_GAP,
        rowGap: Spacing.xl2,
        paddingHorizontal: HOME_CONTENT_HORIZONTAL_PADDING,
        paddingTop: Spacing.xl2,
        paddingBottom: Spacing.xl8,
    },
    bookGridFinishedRibbon: {
        right: 8,
    },
    bookRowFinishedRibbon: {
        right: 5,
    },
    bookGridDownloadBadge: {
        position: 'absolute',
        left: 3,
        bottom: 3,
        width: 22,
        height: 22,
        borderRadius: 11,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: HOME_COLORS.bg,
        borderWidth: 1,
        borderColor: HOME_COLORS.border,
    },
    bookTile: {
        gap: 0,
    },
    bookCoverContainer: {
        position: 'relative',
    },
    bookRows: {
        paddingHorizontal: HOME_CONTENT_HORIZONTAL_PADDING,
        paddingTop: 0,
        paddingBottom: Spacing.xl8,
    },
    bookRow: {
        minHeight: 84,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.xl2,
        paddingVertical: Spacing.xl,
        borderBottomWidth: 1,
        borderBottomColor: HOME_COLORS.divider,
    },
    placeholderCopy: {
        flex: 1,
        gap: 9,
    },
    bookRowLast: {
        borderBottomWidth: 0,
    },
    bookRowCover: {
        borderRadius: Radii.cover,
    },
    bookRowCoverText: {
        fontSize: 12,
        lineHeight: 16,
    },
    bookRowCopy: {
        flex: 1,
        minWidth: 0,
        gap: 2,
    },
    bookRowTitleLine: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.md,
    },
    bookRowTitle: {
        flexShrink: 1,
        fontFamily: fontFamilies.krSerifMedium,
        fontSize: 17,
        lineHeight: 24,
        color: HOME_COLORS.text,
    },
    bookRowAuthor: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: HOME_COLORS.sub,
    },
    bookRowMeta: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: HOME_COLORS.tertiary,
    },
    inlineBadge: {
        borderWidth: Layout.tabBarBorderWidth,
        borderColor: HOME_COLORS.border,
        borderRadius: Radii.badge,
        paddingHorizontal: Spacing.sm,
        paddingVertical: Spacing.xs,
    },
    inlineBadgeText: {
        fontFamily: fontFamilies.sansBold,
        fontSize: TextStyles.labelSmall.fontSize,
        lineHeight: TextStyles.labelSmall.fontSize + Spacing.xs,
        letterSpacing: 0,
        color: HOME_COLORS.sub,
    },
    bookTileMenuOpen: {
        zIndex: 20,
    },
    coverImage: {
        resizeMode: 'cover',
        backgroundColor: HOME_COLORS.surface2,
    },
    defaultCover: {
        overflow: 'hidden',
        borderRadius: 2,
    },
    defaultCoverPatternRow: {
        flexDirection: 'row',
    },
    defaultCoverLabel: {
        flex: 1,
        justifyContent: 'center',
        backgroundColor: DEFAULT_COVER_LABEL_PAPER,
    },
    defaultCoverTitle: {
        width: '100%',
        letterSpacing: 0,
    },
    defaultCoverTitleKorean: {
        fontFamily: fontFamilies.krSerifBold,
    },
    defaultCoverTitleDisplay: {
        fontFamily: fontFamilies.displayBold,
    },
    defaultCoverAuthor: {
        width: '100%',
        fontFamily: fontFamilies.krSerifRegular,
    },
    bookCover: {
        borderRadius: 2,
    },
    bookCoverText: {
        fontSize: 21,
        lineHeight: 29,
    },
    bookProgressRail: {
        height: 3,
        marginTop: 5,
        borderRadius: 999,
        backgroundColor: HOME_COLORS.track,
        overflow: 'hidden',
    },
    bookProgressFill: {
        height: '100%',
        borderRadius: 2,
        backgroundColor: HOME_COLORS.accent,
    },
    bookProgressFillSuccess: {
        backgroundColor: HOME_COLORS.success,
    },
    publicDomainAuthor: {
        ...textStyles.caption,
        marginTop: 3,
        fontSize: 10,
        lineHeight: 13,
        color: HOME_COLORS.sub,
        letterSpacing: 0,
    },
    publicDomainMetaRow: {
        minHeight: 18,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        marginTop: 5,
    },
    publicDomainGenreTag: {
        flexShrink: 1,
        maxWidth: '62%',
        minHeight: 18,
        justifyContent: 'center',
        paddingHorizontal: 6,
        borderRadius: 9,
        backgroundColor: HOME_COLORS.accentBg,
    },
    publicDomainGenreText: {
        fontFamily: fontFamilies.sansBold,
        fontSize: 8,
        lineHeight: 11,
        color: HOME_COLORS.accentDeep,
        letterSpacing: 0,
    },
    publicDomainWordCount: {
        ...textStyles.caption,
        flexShrink: 1,
        fontSize: 9,
        lineHeight: 12,
        color: HOME_COLORS.faint,
        letterSpacing: 0,
    },
    publicLibraryDiagnostics: {
        gap: 3,
        marginTop: 8,
    },
    publicLibraryDiagnosticText: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 11,
        lineHeight: 15,
        color: HOME_COLORS.faint,
        letterSpacing: 0,
    },
    publicDomainActionButton: {
        minHeight: 28,
        marginTop: 7,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        paddingHorizontal: 8,
        borderRadius: 6,
        backgroundColor: HOME_COLORS.accent,
    },
    publicDomainActionButtonReady: {
        borderWidth: 1,
        borderColor: HOME_COLORS.accent,
        backgroundColor: HOME_COLORS.accentBg,
    },
    publicDomainActionButtonDisabled: {
        opacity: 0.78,
    },
    publicDomainActionText: {
        fontFamily: fontFamilies.sansBold,
        fontSize: 10,
        lineHeight: 13,
        color: HOME_COLORS.onAccent,
        letterSpacing: 0,
    },
    publicDomainActionTextReady: {
        color: HOME_COLORS.accentDeep,
    },
    bookMenuButton: {
        position: 'absolute',
        top: 8,
        right: 8,
        zIndex: 3,
        width: 30,
        height: 30,
        borderRadius: 15,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: HOME_COLORS.accent,
    },
    bookMenu: {
        position: 'absolute',
        top: 0,
        zIndex: 4,
        minWidth: 160,
        overflow: 'hidden',
        borderRadius: 4,
        borderWidth: 1,
        borderColor: HOME_COLORS.border,
        backgroundColor: HOME_COLORS.surface,
        shadowColor: HOME_COLORS.text,
        shadowOpacity: 0,
        shadowRadius: 0,
        shadowOffset: { width: 0, height: 0 },
        elevation: 0,
    },
    bookMenuLeft: {
        left: 0,
    },
    bookMenuRight: {
        right: 0,
    },
    bookMenuItem: {
        minHeight: 38,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        paddingHorizontal: spacing.sm,
        backgroundColor: HOME_COLORS.surface,
    },
    bookMenuDangerItem: {
        borderTopWidth: 1,
        borderTopColor: HOME_COLORS.border,
    },
    bookMenuSeparatedItem: {
        borderTopWidth: 1,
        borderTopColor: HOME_COLORS.border,
    },
    bookMenuItemText: {
        ...textStyles.body,
        fontSize: 13,
        lineHeight: 17,
        color: HOME_COLORS.text,
    },
    bookMenuDangerText: {
        color: colors.danger,
    },
    bookCloudMeta: {
        ...textStyles.caption,
        marginTop: 5,
        fontSize: 10,
        lineHeight: 13,
        color: HOME_COLORS.faint,
    },
    songsPanel: {
        gap: 12,
        paddingHorizontal: HOME_CONTENT_HORIZONTAL_PADDING,
        paddingTop: 6,
        paddingBottom: 28,
    },
    emptySongsPanel: {
        minHeight: 188,
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        paddingHorizontal: spacing.xl,
        paddingVertical: spacing.xl,
        borderRadius: 4,
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: HOME_COLORS.border,
        backgroundColor: HOME_COLORS.paper,
    },
    emptySongsTitle: {
        fontFamily: fontFamilies.serifBold,
        fontSize: 24,
        lineHeight: 30,
        textAlign: 'center',
        color: HOME_COLORS.text,
        letterSpacing: -0.2,
    },
    emptySongsCopy: {
        ...textStyles.body,
        maxWidth: 330,
        textAlign: 'center',
        fontSize: 15,
        lineHeight: 22,
        color: HOME_COLORS.sub,
    },
    fabScrim: {
        ...StyleSheet.absoluteFillObject,
        justifyContent: 'flex-end',
        alignItems: 'flex-end',
        zIndex: 20,
    },
    fabScrimBackdrop: {
        ...StyleSheet.absoluteFillObject,
        overflow: 'hidden',
    },
    fabScrimTint: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(27,28,28,0.34)',
    },
    fabMenu: {
        position: 'absolute',
        right: FAB_EDGE_OFFSET,
        bottom: FAB_WINDOW_BOTTOM_OFFSET + Layout.fabSize + FAB_MENU_GAP,
        alignItems: 'flex-end',
        gap: 14,
        zIndex: 22,
    },
    fabMenuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 12,
    },
    fabMenuText: {
        minHeight: 32,
        paddingHorizontal: 13,
        paddingVertical: 9,
        borderRadius: Radii.input,
        borderWidth: Layout.tabBarBorderWidth,
        borderColor: HOME_COLORS.border,
        backgroundColor: HOME_COLORS.bg,
        color: HOME_COLORS.text,
        fontFamily: fontFamilies.sansBold,
        fontSize: 10,
        lineHeight: 12,
        letterSpacing: 0,
        overflow: 'hidden',
        shadowColor: 'rgba(27,28,28,0.16)',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 1,
        shadowRadius: 16,
        elevation: 6,
    },
    fabMenuIcon: {
        width: 48,
        height: 48,
        borderRadius: Radii.pill,
        borderWidth: Layout.tabBarBorderWidth,
        borderColor: HOME_COLORS.border,
        backgroundColor: HOME_COLORS.bg,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: 'rgba(27,28,28,0.16)',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 1,
        shadowRadius: 16,
        elevation: 6,
    },
    fab: {
        position: 'absolute',
        right: FAB_EDGE_OFFSET,
        width: Layout.fabSize,
        height: Layout.fabSize,
        borderRadius: Radii.pill,
        backgroundColor: HOME_COLORS.accent,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 23,
        ...HOME_SHADOWS.cta,
    },
    fabScreenAnchor: {
        bottom: FAB_EDGE_OFFSET,
    },
    fabModalAnchor: {
        bottom: FAB_WINDOW_BOTTOM_OFFSET,
    },
    lyricsInput: {
        minHeight: 190,
        lineHeight: 22,
    },
    coverPreview: {
        width: 72,
        height: 108,
        borderRadius: 16,
        backgroundColor: colors.surfaceMuted,
    },
    songModalActions: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        gap: spacing.sm,
    },
    songModalButton: {
        minWidth: 94,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 999,
        paddingHorizontal: spacing.lg,
    },
    songModalButtonSecondary: {
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
    },
    songModalButtonPrimary: {
        backgroundColor: colors.text,
    },
    songModalButtonSecondaryText: {
        ...textStyles.sectionTitle,
        fontSize: 15,
        color: colors.textMuted,
        letterSpacing: 0,
    },
    songModalButtonPrimaryText: {
        ...textStyles.sectionTitle,
        fontSize: 15,
        color: colors.white,
        letterSpacing: 0,
    },
    pressed: {
        opacity: 0.78,
    },
});

const defaultHomeStyles = createStyles(HOME_COLORS, colors);

// Also drawn by the book-opening screen (components/shared/BookOpeningOverlay.js).
export { BookCover, getDefaultCoverPalette };

export default Home;
