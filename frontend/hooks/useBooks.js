import { useEffect, useRef, useState } from 'react';
import { discardPersistedCopy, persistPickedBookFile } from '../services/bookFiles';
import { discardOpenedCopy, stageOpenedBookFile } from '../services/openedBookFiles';
import { Platform } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import { isBookPreprocessed } from '../services/Database';
import { showDialog } from '../services/dialog';
import { findFileElsewhereMatch } from '../services/cloudBookFiles';
import { claimBookMarks } from '../services/bookMarksTransfer';
import { extractBookCoverColors } from '../services/bookCoverColors';
import { readEpubMetadata } from '../services/epubMetadata';
import { subscribeBookLoadProgress } from '../services/bookLoadProgress';
import { readPdfMetadata, renderPdfCover } from '../services/pdfMetadata';
import { SUPPORTED_BOOK_LANGUAGES, normalizeBookLanguage } from '../constants/languages';
import { getLocalizedLanguageName, getUserFacingErrorMessage } from '../i18n/userFacing';
import { useTranslation } from './useTranslation';

const createBookId = () => {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
        return globalThis.crypto.randomUUID();
    }

    return `book-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
};

const useBooks = ({
    books,
    setBooks,
    setCurrentBook,
    onBookImported,
    ownerId,
    targetLanguage = 'ko',
    setTargetLanguage = () => {},
}) => {
    const [isImporting, setIsImporting] = useState(false);
    // The step an import is on ({ step, percent }), for Home to show.
    const [importProgress, setImportProgress] = useState(null);
    const isImportingRef = useRef(false);
    isImportingRef.current = isImporting;

    useEffect(() => subscribeBookLoadProgress(({ step, fraction }) => {
        if (!isImportingRef.current || !['file', 'text', 'cover'].includes(step)) {
            return;
        }
        const percent = fraction === null ? null : Math.round(fraction * 100);
        setImportProgress((current) => (
            current?.step === step && current?.percent === percent ? current : { step, percent }
        ));
    }), []);

    useEffect(() => {
        if (!isImporting) {
            setImportProgress(null);
        }
    }, [isImporting]);
    const [openingBookUri, setOpeningBookUri] = useState(null);
    const [pdfCoverPrompt, setPdfCoverPrompt] = useState(null);
    const [pdfCoverPageInput, setPdfCoverPageInput] = useState('1');
    const pdfCoverChoiceResolverRef = useRef(null);

    const navigation = useNavigation();
    const { t, language } = useTranslation();
    const activeTargetLanguage = normalizeBookLanguage(targetLanguage);

    const showNotice = (title, body) => showDialog({ title, body, confirmLabel: t('common.close') });

    const localizedLanguageName = (code) => getLocalizedLanguageName(code, t);

    const getAssetFormat = (asset) => {
        const name = String(asset?.name || '').toLowerCase();
        const mimeType = String(asset?.mimeType || '').toLowerCase();
        const uri = String(asset?.uri || '').toLowerCase();

        if (
            name.endsWith('.pdf') ||
            uri.endsWith('.pdf') ||
            mimeType === 'application/pdf'
        ) {
            return 'pdf';
        }

        if (
            name.endsWith('.epub') ||
            uri.endsWith('.epub') ||
            mimeType === 'application/epub+zip'
        ) {
            return 'epub';
        }

        return null;
    };

    const pickBookAsset = async () => {
        const { assets, canceled } = await DocumentPicker.getDocumentAsync({
            copyToCacheDirectory: true,
        });

        if (canceled || !assets?.[0]) {
            return null;
        }

        const pickedAsset = assets[0];
        const format = getAssetFormat(pickedAsset);
        if (!format) {
            showNotice(
                t('books.unsupportedFileTitle'),
                t('books.chooseFileBody')
            );
            return null;
        }

        // PDFs need the native extractor (Android: pdfbox, iOS: PDFKit).
        if (format === 'pdf' && Platform.OS !== 'android' && Platform.OS !== 'ios') {
            showNotice(
                t('books.pdfUnavailableTitle'),
                t('books.pdfUnavailableBody')
            );
            return null;
        }

        return { ...pickedAsset, format };
    };

    const promptForPdfCoverChoice = (metadata = {}) => new Promise((resolve) => {
        if (pdfCoverChoiceResolverRef.current) {
            pdfCoverChoiceResolverRef.current({ type: 'page', pageNumber: 1 });
        }

        pdfCoverChoiceResolverRef.current = resolve;
        setPdfCoverPageInput('1');
        setPdfCoverPrompt({
            title: metadata.title || t('common.untitled'),
            author: metadata.author || '',
            pageCount: Number(metadata.pageCount) || null,
        });
    });

    const resolvePdfCoverChoice = (choice) => {
        const resolver = pdfCoverChoiceResolverRef.current;
        pdfCoverChoiceResolverRef.current = null;
        setPdfCoverPrompt(null);
        setPdfCoverPageInput('1');
        resolver?.(choice);
    };

    const handlePdfCoverPageInputChange = (value) => {
        setPdfCoverPageInput(String(value || '').replace(/[^\d]/g, '').slice(0, 5));
    };

    const parsePdfCoverPageNumber = (value) => {
        const pageNumber = Number.parseInt(String(value || '1'), 10);
        const pageCount = Number(pdfCoverPrompt?.pageCount) || null;

        if (!Number.isInteger(pageNumber) || pageNumber < 1) {
            return null;
        }

        if (pageCount && pageNumber > pageCount) {
            return null;
        }

        return pageNumber;
    };

    const choosePdfCoverDefault = () => {
        resolvePdfCoverChoice({ type: 'page', pageNumber: 1 });
    };

    const choosePdfCoverNone = () => {
        resolvePdfCoverChoice({ type: 'none' });
    };

    const choosePdfCoverCustom = () => {
        const pageNumber = parsePdfCoverPageNumber(pdfCoverPageInput);
        if (!pageNumber) {
            const pageCount = Number(pdfCoverPrompt?.pageCount) || null;
            showNotice(
                t('books.invalidPageTitle'),
                pageCount
                    ? t('books.invalidPageRangeBody', { count: pageCount })
                    : t('books.invalidPageMinBody')
            );
            return;
        }

        resolvePdfCoverChoice({ type: 'page', pageNumber });
    };

    // Drop the Documents copy made for an import that no book took.
    const discardUnusedCopy = (pendingCopy) => {
        if (!pendingCopy) return;
        if (pendingCopy.opened) discardOpenedCopy(pendingCopy.copy);
        else discardPersistedCopy(pendingCopy.copy, pendingCopy.picked);
    };

    // forBook: a book on the shelf whose file is on another device; the
    // picked file becomes that book's file (see attachToShelfBook below).
    const addBook = async ({ forBook = null } = {}) => {
        let pickedAsset = null;
        try {
            pickedAsset = await pickBookAsset();
        } catch (error) {
            console.error("[useBooks] Error picking a book:", error);
            showNotice(t('books.importFailedTitle'), getUserFacingErrorMessage(error, t, 'books.importFailedBody', language));
        }
        if (pickedAsset) await importBookAsset(pickedAsset, { forBook });
    };

    // A book opened in Noeul from another app (services/openedBookFiles).
    const importOpenedBook = async (url) => {
        let staged = null;
        try {
            staged = await stageOpenedBookFile(url);
        } catch (error) {
            console.error("[useBooks] Error copying an opened book:", error);
            showNotice(t('books.importFailedTitle'), getUserFacingErrorMessage(error, t, 'books.importFailedBody', language));
            return;
        }
        if (staged.unsupported) {
            showNotice(t('books.unsupportedFileTitle'), t('books.chooseFileBody'));
            return;
        }
        await importBookAsset(staged, { opened: true });
    };

    const importBookAsset = async (pickedAsset, { opened = false, forBook = null } = {}) => {
        // The Documents copy of the file, until a new book owns it.
        let pendingCopy = null;
        try {
            // Shown from the start: copying a large file takes a while too.
            setIsImporting(true);
            // Keep the book in Documents: the picker's copy sits in the
            // cache directory, which the system may clear. (An opened file
            // was copied there already.)
            const uri = opened ? pickedAsset.uri : await persistPickedBookFile(pickedAsset.uri);
            pendingCopy = { copy: uri, picked: pickedAsset.uri, opened };
            const format = pickedAsset.format || 'epub';

            const fallbackName = pickedAsset?.name || uri.split('/').pop() || '';
            const metadata = format === 'pdf'
                ? await readPdfMetadata(uri, fallbackName)
                : await readEpubMetadata(uri, fallbackName);
            const { title, author, language, wordCount } = metadata;
            // Book-driven import: keep the book's own language when we can read it.
            // metadata.language is ko/zh/en, another language the text is written
            // in ('ja'), or null (unknown / untagged, e.g. most PDFs) — fall back to
            // the learner's current target for untagged books.
            const taggedLanguage = language
                ? (normalizeBookLanguage(language, null) ?? String(language))
                : null;
            const detectedLanguage = taggedLanguage ?? activeTargetLanguage;
            if (!SUPPORTED_BOOK_LANGUAGES.includes(detectedLanguage)) {
                showNotice(
                    t('books.languageUnsupportedTitle'),
                    t('books.languageUnsupportedBody', { language: localizedLanguageName(detectedLanguage) })
                );
                setIsImporting(false);
                discardUnusedCopy(pendingCopy);
                return;
            }

            // Importing a book in another supported language moves the learner into
            // that language, so the shelf (filtered by target language) shows it and
            // the per-language level/profile context matches what they're reading.
            if (detectedLanguage !== activeTargetLanguage) {
                setTargetLanguage(detectedLanguage);
            }
            let cover = metadata.cover;
            let pdfCoverPageNumber = null;

            if (format === 'pdf') {
                const coverChoice = await promptForPdfCoverChoice(metadata);
                if (coverChoice?.type === 'page') {
                    pdfCoverPageNumber = coverChoice.pageNumber || 1;
                    try {
                        cover = await renderPdfCover(uri, fallbackName, pdfCoverPageNumber);
                    } catch (coverError) {
                        console.warn('[useBooks] PDF cover render failed; importing without cover:', coverError);
                        showNotice(
                            t('books.coverNotGeneratedTitle'),
                            t('books.coverNotGeneratedBody')
                        );
                        cover = null;
                        pdfCoverPageNumber = null;
                    }
                } else {
                    cover = null;
                }
            }

            const coverColors = cover
                ? await extractBookCoverColors({
                    coverUri: cover,
                    cacheKey: `import:${uri}:${title}:${author}`,
                })
                : {};

            const existingBook = books.find(
                (book) => book.downloaded !== false
                && normalizeBookLanguage(book.language ?? 'ko') === detectedLanguage
                && (
                    book.uri === uri
                    || (
                        // Untitled books (empty title) never match by metadata.
                        title
                        && book.title === title
                        && book.author === author
                        && String(book.format || 'epub').toLowerCase() === format
                    )
                )
            );

            if (existingBook) {
                const needsMetadataPatch = !existingBook.originalTitle
                    || !existingBook.originalAuthor
                    || !Object.prototype.hasOwnProperty.call(existingBook, 'originalCover')
                    || (!existingBook.cover && cover)
                    || (!existingBook.language && detectedLanguage)
                    || (!existingBook.wordCount && wordCount)
                    || (!existingBook.format && format)
                    || (!existingBook.coverAccentColor && coverColors.coverAccentColor)
                    || (!existingBook.coverBackgroundColor && coverColors.coverBackgroundColor)
                    || (!existingBook.pdfCoverPageNumber && pdfCoverPageNumber);

                const openedAt = new Date().toISOString();
                setBooks((prevBooks) => prevBooks.map((book) => (
                    book.id === existingBook.id
                        ? {
                            ...book,
                            ...(needsMetadataPatch ? {
                                cover: book.cover || cover,
                                coverAccentColor: book.coverAccentColor || coverColors.coverAccentColor,
                                coverBackgroundColor: book.coverBackgroundColor || coverColors.coverBackgroundColor,
                                originalTitle: book.originalTitle || title,
                                originalAuthor: book.originalAuthor || author,
                                originalCover: Object.prototype.hasOwnProperty.call(book, 'originalCover')
                                    ? book.originalCover
                                    : cover ?? null,
                                originalFilename: book.originalFilename || fallbackName,
                                format: book.format || format,
                                language: book.language || detectedLanguage || null,
                                wordCount: book.wordCount || wordCount || null,
                                pdfCoverPageNumber: book.pdfCoverPageNumber || pdfCoverPageNumber || null,
                            } : null),
                            lastOpenedAt: openedAt,
                        }
                        : book
                )));
                setCurrentBook(existingBook.uri);
                setIsImporting(false);
                navigation.navigate('Read', { returnTo: 'Home' });
                // Already on the shelf: the new copy isn't needed.
                if (existingBook.uri !== uri) discardUnusedCopy(pendingCopy);
                return;
            }
            // A book on the shelf from another device (its row synced, its
            // file stays on that device): the picked file becomes its file,
            // so the reader carries on where they left off instead of getting
            // a second copy at the start.
            const shelfBook = (forBook?.cloudId
                ? books.find((book) => book.cloudId === forBook.cloudId && book.downloaded === false)
                : null)
                ?? findFileElsewhereMatch(books, {
                    title,
                    author,
                    format,
                    language: detectedLanguage,
                    filename: fallbackName,
                });
            if (shelfBook) {
                pendingCopy = null;
                await claimBookMarks(ownerId, shelfBook.cloudId, uri);
                const preprocessed = await isBookPreprocessed(uri, { ownerId });
                const openedAt = new Date().toISOString();
                setBooks((prevBooks) => prevBooks.map((book) => (
                    book.id === shelfBook.id
                        ? {
                            ...book,
                            uri,
                            size: pickedAsset?.size ?? book.size ?? null,
                            format: book.format || format,
                            cover: book.cover || cover || null,
                            coverAccentColor: book.coverAccentColor || coverColors.coverAccentColor,
                            coverBackgroundColor: book.coverBackgroundColor || coverColors.coverBackgroundColor,
                            originalCover: book.originalCover ?? cover ?? null,
                            originalFilename: book.originalFilename || fallbackName,
                            wordCount: book.wordCount || wordCount || null,
                            pdfCoverPageNumber: book.pdfCoverPageNumber || pdfCoverPageNumber || null,
                            preprocessed,
                            preprocessing: false,
                            downloaded: true,
                            lastOpenedAt: openedAt,
                        }
                        : book
                )));
                setCurrentBook(uri);
                setIsImporting(false);
                navigation.navigate('Read', { returnTo: 'Home' });
                return;
            }
            pendingCopy = null;

            const preprocessed = await isBookPreprocessed(uri, { ownerId });
            const openedAt = new Date().toISOString();
            const newBook = {
                id: createBookId(),
                uri,
                size: pickedAsset?.size ?? null,
                format,
                title,
                author,
                cover,
                ...coverColors,
                language: detectedLanguage,
                wordCount: wordCount ?? null,
                pdfCoverPageNumber,
                originalTitle: title,
                originalAuthor: author,
                originalCover: cover ?? null,
                originalFilename: fallbackName,
                location: null,
                nativePosition: null,
                progress: 0,
                preprocessed,
                preprocessing: false,
                cloudId: null,
                cloudFilePath: null,
                cloudSyncedAt: null,
                downloaded: true,
                createdAt: openedAt,
                lastOpenedAt: openedAt,
            };

            setBooks((prevBooks) => [...prevBooks, newBook]);

            setCurrentBook(uri);
            onBookImported?.(newBook);
            setIsImporting(false);
            navigation.navigate('Read', { returnTo: 'Home' });

            // The cloud copy (row, and file while it's among the recently
            // opened books) follows from useAppSetup's cloud book sync.
        } catch (error) {
            discardUnusedCopy(pendingCopy);
            console.error("[useBooks] Error importing a book:", error);
            showNotice(
                t('books.importFailedTitle'),
                getUserFacingErrorMessage(error, t, 'books.importFailedBody', language)
            );
            setIsImporting(false);
        }
    };

    const confirmAddBook = () => {
        showDialog({
            title: t('books.importBookTitle'),
            body: t('books.chooseFileBody'),
            cancelLabel: t('common.cancel'),
            confirmLabel: t('books.importCta'),
            onConfirm: () => addBook(),
        });
    };

    const handlePress = async (uri) => {
        try {
            setOpeningBookUri(uri);
            setCurrentBook(uri);
            navigation.navigate('Read', { returnTo: 'Home' });
        } catch (error) {
            console.error("[useBooks] Error handling book press:", error);
        } finally {
            setTimeout(() => {
                setOpeningBookUri((current) => (current === uri ? null : current));
            }, 900);
        }
    };

    return {
        isImporting,
        importProgress,
        openingBookUri,
        pdfCoverPrompt,
        pdfCoverPageInput,
        setPdfCoverPageInput: handlePdfCoverPageInputChange,
        choosePdfCoverDefault,
        choosePdfCoverNone,
        choosePdfCoverCustom,
        addBook,
        importOpenedBook,
        confirmAddBook,
        handlePress,
    };
};

export default useBooks;
