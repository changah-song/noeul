import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { getPublicDomainBookCopy } from '../../assets/data/public-domain/catalogI18n';
import { useTranslation } from '../../hooks/useTranslation';
import { localizeStoredPlaceholder } from '../../i18n/userFacing';
import {
    colorLuminance as getCoverColorLuminance,
    contrastRatio as getCoverContrastRatio,
    darkenHex,
    COVER_PATTERN_COLUMNS,
    getCoverPatternTiles,
    getGeneratedBookCoverPalette,
    normalizeHexColor,
} from '../../services/bookCoverColors';
import { getRuntimeInterfaceLanguage, tRuntime } from '../../services/interfaceLanguage';
import { bundledCoverOf, bundledCoverToShow } from '../../services/publicLibraryService';
import { colors as lightColors, fontFamilies, Layout, useTheme } from '../../theme';

// A book's cover (its picture, or a pattern with its title) and the title and
// author to show with it. Shared by Home, the finished reads in Profile and the
// book-opening screen.

const DEFAULT_COVER_REF_WIDTH = Layout.bookPreviewCoverWidth;
const DEFAULT_COVER_REF_HEIGHT = Layout.bookPreviewCoverHeight;
// A generated cover's label is paper with ink on it in every theme: it is
// part of the book, not of the app's chrome.
const DEFAULT_COVER_LABEL_PAPER = '#faf8f5';
const DEFAULT_COVER_LABEL_INK = '#1b1c1c';
const DEFAULT_COVER_LABEL_MUTED = '#5c5e63';

const hasKoreanText = (value) => /[\u3131-\u318e\uac00-\ud7a3]/.test(String(value || ''));

// Free (public-domain and library) books show their title and author in the
// app's language, as the book is published there (catalogI18n); the original
// is kept in book.title / book.author (getOriginalBookTitle).
export const translatedBookCopy = (book) => (
    book && (book.publicDomain || book.publicDomainId || book.publicLibraryId)
        ? getPublicDomainBookCopy(book, getRuntimeInterfaceLanguage())
        : null
);
export const getBookTitle = (book, t = tRuntime) => (
    localizeStoredPlaceholder(translatedBookCopy(book)?.title || book?.title, t) || t('common.untitled')
);
export const getBookAuthor = (book, t = tRuntime) => (
    localizeStoredPlaceholder(translatedBookCopy(book)?.author || book?.author, t) || t('common.unknownAuthor')
);

const getReadableCoverColor = ({
    background,
    preferred,
    light = lightColors.surface,
    dark = lightColors.text,
    minContrast = 4.5,
}) => {
    const preferredColor = normalizeHexColor(preferred);
    if (preferredColor && getCoverContrastRatio(background, preferredColor) >= minContrast) {
        return preferredColor;
    }

    const lightColor = normalizeHexColor(light) || lightColors.surface;
    const darkColor = normalizeHexColor(dark) || lightColors.text;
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

export const getDefaultCoverPalette = (book, homeColors = lightColors) => {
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
export const BookCover = ({ book, width, height, style, titleStyle, artOnly = false }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const coverUri = typeof book?.cover === 'string' ? book.cover.trim() : '';
    const [failedCoverUri, setFailedCoverUri] = useState(null);
    // A free book shows the cover bundled with the app (bookCovers.js in
    // assets/data/public-domain), and so does a library book not downloaded yet
    // (libraryMeta.js); the easy children's books show it always, in place of
    // the one in their file.
    const bundledCover = coverUri && coverUri === failedCoverUri
        ? bundledCoverOf(book)
        : bundledCoverToShow(book);

    if (bundledCover) {
        return (
            <Image
                source={bundledCover}
                accessibilityLabel={getBookTitle(book, t)}
                fadeDuration={0}
                style={[styles.coverImage, { backgroundColor: colors.surfaceMuted }, style, { width, height }]}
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
                style={[styles.coverImage, { backgroundColor: colors.surfaceMuted }, style, { width, height }]}
            />
        );
    }

    // No cover image: a tile pattern in the book's own two colours over a
    // cream label with the title and author.
    const palette = getDefaultCoverPalette(book, colors);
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
                            hasKoreanText(author) && styles.defaultCoverAuthorKorean,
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

const styles = StyleSheet.create({
    coverImage: {
        resizeMode: 'cover',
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
    defaultCoverAuthorKorean: {
        fontFamily: fontFamilies.krSerifMedium,
    },
});

export default BookCover;
