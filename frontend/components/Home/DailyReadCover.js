import { useState } from 'react';
import { Animated, Image, Platform, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import CLASSICS_ART from '../../assets/data/classics-art';
import { useTranslation } from '../../hooks/useTranslation';
import { NativeFadedView } from '../../modules/glass-view/src';
import { PICTURE_HEADERS, pictureUrisOf } from '../../services/adaptedReadings';
import { formatDate } from '../../services/interfaceLanguage';
import { fontFamilies } from '../../theme';

// Drawn at 190 points wide and scaled to the size asked for, sheets included.
const SHEET_WIDTH = 190;
const STACK = 4;
const PADDING = 13;
const TEXT_WIDTH = SHEET_WIDTH - PADDING * 2;
const LOOKS = {
    article: { paper: '#ffffff', line: '#dedcd9', blank: '#eceef1', strip: 26, picture: 146, gap: 11 },
    classic: { paper: '#fbf6e9', line: '#e2d8c0', blank: '#eadfc4', strip: 0, picture: 156, gap: 9 },
};
const INK = '#1b1c1c';
const SOFT_INK = '#5b616c';
// How much colour a finished read keeps, and the page laid over it.
const FADED_COLOUR = 0.45;

// A cover is paper in every theme, like a book's.
export const readingSerif = (language) => (language === 'zh'
    ? { fontFamily: Platform.select({ ios: 'Songti SC', default: 'serif' }), fontWeight: '700' }
    : { fontFamily: fontFamilies.krSerifBold });

const isWide = (char) => /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uffef]/.test(char);
// Near enough to tell how many lines a text takes before it is drawn.
const linesFor = (text, size) => Math.max(1, Math.ceil(
    Array.from(text || '').reduce((sum, char) => sum + (isWide(char) ? 0.98 : 0.54), 0) * size / TEXT_WIDTH
));

// Sizes that let the title, its translation and the line about it all fit
// under the picture.
const fitText = ({ title, localTitle, subtitle, room }) => {
    const big = title && linesFor(title, 23) > 1;
    const titleText = big ? { size: 17, line: 23 } : { size: 23, line: 31 };
    const titleLines = title ? Math.min(2, linesFor(title, titleText.size)) : 0;
    const wantLocal = localTitle ? Math.min(2, linesFor(localTitle, 13.5)) : 0;
    const left = (localLines) => room - titleLines * titleText.line - localLines * 19 - 4;
    // The line about it gets two rows before the translation gets a second.
    const localLines = wantLocal === 2 && left(2) < Math.min(2, linesFor(subtitle, 12)) * 17 ? 1 : wantLocal;
    return {
        titleText,
        titleLines,
        localLines,
        subtitleLines: subtitle ? Math.max(0, Math.floor(left(localLines) / 17)) : 0,
    };
};

// "2027-01-02" as that day here, not the evening before.
const dayLabel = (day, language) => {
    const [year, month, date] = String(day || '').split('-').map(Number);
    return date ? formatDate(new Date(year, month - 1, date), { month: 'short', day: 'numeric' }, language) : '';
};

/** The cover's picture as an Image source: the print bundled for an episode, or an article's. */
export const coverPictureSource = (cover, failed = []) => {
    const art = cover.art ? CLASSICS_ART[cover.art] : null;
    if (art) return art;
    const uri = pictureUrisOf(cover).find((candidate) => !failed.includes(candidate));
    if (!uri) return null;
    return uri.startsWith('http') ? { uri, headers: PICTURE_HEADERS } : { uri };
};

// The picture fills its box; a tall one keeps more of its top, where faces are.
const CoverPicture = ({ cover, width, height }) => {
    const [failed, setFailed] = useState([]);
    const source = coverPictureSource(cover, failed);
    const uri = source?.uri;
    const look = LOOKS[cover.kind] || LOOKS.article;
    if (!source) {
        // No picture good enough: the title's first letter, large.
        return (
            <View style={[styles.blank, { width, height, backgroundColor: look.blank }]}>
                <Text allowFontScaling={false} style={[styles.blankLetter, readingSerif(cover.language), { fontSize: height * 0.56, lineHeight: height * 0.8 }]}>
                    {Array.from(cover.title || '?')[0]}
                </Text>
            </View>
        );
    }
    const natural = cover.picture;
    const fullHeight = uri && natural?.width > 0 && natural?.height > 0
        ? Math.max(height, Math.round(width * (natural.height / natural.width)))
        : height;
    return (
        <View style={{ width, height, overflow: 'hidden' }}>
            <Image
                source={source}
                accessible={false}
                fadeDuration={0}
                resizeMode="cover"
                onError={uri ? () => setFailed((list) => [...list, uri]) : undefined}
                style={{ width, height: fullHeight, marginTop: -(fullHeight - height) * 0.28 }}
            />
        </View>
    );
};

/** A classic's name on a pasted slip, top to bottom. `unit` scales it. */
export const TitleSlip = ({ title, language, unit, style }) => (
    <View style={[styles.slip, { padding: 2 * unit }, style]}>
        <View style={[styles.slipLine, { paddingHorizontal: 3 * unit, paddingVertical: 5 * unit }]}>
            {Array.from(title).map((char, index) => (
                <Text
                    // eslint-disable-next-line react/no-array-index-key
                    key={index}
                    allowFontScaling={false}
                    style={[styles.slipText, readingSerif(language), { fontSize: 17 * unit, lineHeight: 21 * unit }]}
                >
                    {char}
                </Text>
            ))}
        </View>
    </View>
);

/**
 * DailyReadCover — the cover of a daily read, as a few loose sheets of paper
 * (a book has a spine, see Book3D): an article like a page of a magazine, a
 * classic's episode under an old print with the book's name on a slip. Each
 * has its title in the language being learned, the same title in the reader's
 * own, and one line about it.
 *
 * `cover` is readCoverOf / episodeCoverOf (services/adaptedReadings.js).
 * `done` greys it a little and ticks it, on the edge given by `tickSide`. `mini`
 * is the picture and title only, for a list. `cornerRoom` keeps that much of
 * the top right corner clear, for a button over the cover.
 */
const DailyReadCover = ({
    cover,
    width,
    height,
    done = false,
    tickSide = cover.kind === 'article' ? 'right' : 'left',
    mini = false,
    cornerRoom = 0,
    shadowOpacity = 1,
}) => {
    const { t, language: interfaceLanguage } = useTranslation();
    const look = LOOKS[cover.kind] || LOOKS.article;
    const isClassic = cover.kind === 'classic';
    const unit = width / (SHEET_WIDTH + STACK);
    const stack = mini ? 2 : STACK * unit;
    const sheetWidth = width - stack;
    const sheetHeight = height - stack;
    const sheet = (offset) => [styles.sheet, {
        left: offset,
        top: offset,
        width: sheetWidth,
        height: sheetHeight,
        backgroundColor: look.paper,
        borderColor: look.line,
    }];
    const inner = sheetWidth - StyleSheet.hairlineWidth * 2;
    const strip = mini ? (isClassic ? 0 : 6) : look.strip * unit;
    const pictureHeight = mini ? sheetHeight * (isClassic ? 0.63 : 0.57) : look.picture * unit;
    const bookName = cover.bookLocalTitle || cover.bookTitle;
    const kicker = isClassic && !mini
        ? [bookName, cover.episode ? t('home.dailyReads.episodeShort', { episode: cover.episode }) : null].filter(Boolean).join(' · ')
        : '';
    const text = fitText({ ...cover, room: sheetHeight / unit - look.strip - look.picture - look.gap - (kicker ? 16 : 0) });
    const sized = (size, line) => ({ fontSize: size * unit, lineHeight: line * unit });
    const Drain = done ? NativeFadedView : null;

    const page = (
        <View style={sheet(0)}>
            {mini && strip ? <View style={{ height: strip }} /> : null}
            {!mini && !isClassic ? (
                <View style={[styles.strip, { height: strip, paddingHorizontal: PADDING * unit, gap: 7 * unit }]}>
                    <Text allowFontScaling={false} numberOfLines={1} style={[styles.stripLabel, sized(11, 15)]}>
                        {t('home.dailyReads.todaysArticle')}
                    </Text>
                    <Text allowFontScaling={false} numberOfLines={1} style={[styles.stripDate, sized(11, 15)]}>
                        {dayLabel(cover.day, interfaceLanguage)}
                    </Text>
                </View>
            ) : null}
            <CoverPicture cover={cover} width={inner} height={pictureHeight} />
            {isClassic && !mini && cover.bookTitle ? (
                <TitleSlip
                    title={cover.bookTitle}
                    language={cover.language}
                    unit={unit}
                    style={{ right: 11 * unit, top: Math.max(11 * unit, cornerRoom) }}
                />
            ) : null}
            {mini ? (
                <Text allowFontScaling={false} numberOfLines={1} ellipsizeMode="clip" style={[styles.title, styles.miniTitle, readingSerif(cover.language)]}>
                    {cover.title}
                </Text>
            ) : (
                <View style={{ paddingHorizontal: PADDING * unit, paddingTop: look.gap * unit }}>
                    {kicker ? <Text allowFontScaling={false} numberOfLines={1} style={[styles.kicker, sized(11, 15), { marginBottom: unit }]}>{kicker}</Text> : null}
                    {cover.title ? (
                        <Text allowFontScaling={false} numberOfLines={text.titleLines} style={[styles.title, readingSerif(cover.language), sized(text.titleText.size, text.titleText.line)]}>
                            {cover.title}
                        </Text>
                    ) : null}
                    {cover.localTitle ? (
                        <Text allowFontScaling={false} numberOfLines={text.localLines} style={[styles.localTitle, sized(13.5, 19)]}>{cover.localTitle}</Text>
                    ) : null}
                    {text.subtitleLines > 0 ? (
                        <Text allowFontScaling={false} numberOfLines={text.subtitleLines} style={[styles.subtitle, sized(12, 17), { marginTop: 4 * unit }]}>{cover.subtitle}</Text>
                    ) : null}
                </View>
            )}
            {done ? <View style={styles.wash} /> : null}
        </View>
    );

    return (
        <View style={{ width, height }}>
            <Animated.View pointerEvents="none" style={[styles.shadow, { right: stack + 1, bottom: stack + 1, opacity: shadowOpacity }]} />
            <View style={sheet(stack)} />
            {mini ? null : <View style={sheet(stack / 2)} />}
            {Drain ? <Drain colour={FADED_COLOUR} style={{ width, height }}>{page}</Drain> : page}
            {done && !mini ? (
                <View
                    testID="daily-read-tick"
                    style={[styles.tick, {
                        // On the sheet, not the stack behind it.
                        [tickSide]: 10 * unit + (tickSide === 'right' ? stack : 0),
                        top: (look.strip + 10) * unit,
                        width: 24 * unit,
                        height: 24 * unit,
                        borderRadius: 12 * unit,
                    }]}
                >
                    <Feather name="check" size={14 * unit} color="#202631" />
                </View>
            ) : null}
        </View>
    );
};

const styles = StyleSheet.create({
    shadow: {
        position: 'absolute',
        top: 1,
        left: 1,
        backgroundColor: '#0b0d12',
        shadowColor: '#000000',
        shadowOpacity: 0.14,
        shadowRadius: 9,
        shadowOffset: { width: 0, height: 5 },
        elevation: 5,
    },
    sheet: {
        position: 'absolute',
        borderWidth: StyleSheet.hairlineWidth,
        overflow: 'hidden',
    },
    strip: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    stripLabel: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansBold,
        color: INK,
    },
    stripDate: {
        fontFamily: fontFamilies.sansRegular,
        color: SOFT_INK,
    },
    blank: {
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
    },
    blankLetter: {
        color: '#202631',
        opacity: 0.82,
    },
    slip: {
        position: 'absolute',
        backgroundColor: '#fbf4e2',
        elevation: 2,
        shadowColor: '#000000',
        shadowOpacity: 0.3,
        shadowRadius: 2,
        shadowOffset: { width: 0, height: 1 },
    },
    slipLine: {
        alignItems: 'center',
        borderWidth: StyleSheet.hairlineWidth * 2,
        borderColor: '#2a2320',
    },
    slipText: {
        color: '#1d1816',
        includeFontPadding: false,
    },
    kicker: {
        fontFamily: fontFamilies.sansMedium,
        color: SOFT_INK,
    },
    title: {
        color: INK,
        includeFontPadding: false,
    },
    miniTitle: {
        fontSize: 8.5,
        lineHeight: 12,
        paddingHorizontal: 4,
        paddingTop: 4,
    },
    localTitle: {
        fontFamily: fontFamilies.sansBold,
        color: INK,
    },
    subtitle: {
        fontFamily: fontFamilies.sansRegular,
        color: SOFT_INK,
    },
    wash: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: '#fbfaf9',
        opacity: 0.16,
    },
    tick: {
        position: 'absolute',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#ffffff',
        elevation: 3,
        shadowColor: '#000000',
        shadowOpacity: 0.2,
        shadowRadius: 2,
        shadowOffset: { width: 0, height: 1 },
    },
});

export default DailyReadCover;
