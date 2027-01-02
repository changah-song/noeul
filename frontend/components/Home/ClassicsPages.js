import { useMemo, useState, useSyncExternalStore } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import CLASSICS_ART from '../../assets/data/classics-art';
import CLASSIC_BOOKS from '../../assets/data/classic-books';
import { useTranslation } from '../../hooks/useTranslation';
import { ADAPTED_MINUTES, episodeArtOf } from '../../services/adaptedReadings';
import { Motion, Spacing, fontFamilies, useTheme } from '../../theme';
import PageStack from '../ui/PageStack';
import { readingSerif } from './DailyReadCover';
import DailyReadList, { ChangeNote, PictureRow } from './DailyReadList';
import PreviewPage, { CoverBand, Facts, Introduction } from './PreviewPage';

// The episodes shown before the reader asks for all of them.
const EPISODES_FIRST = 5;
// How many of the ones already read are shown then.
const EPISODES_BEHIND = 50;
const SIDE = Spacing.screenHorizontalDense;

const useStyles = () => {
    const { colors } = useTheme();
    return useMemo(() => createStyles(colors), [colors]);
};

const changeNote = (reads, t) => {
    const used = reads.classic.changedToday;
    return { used, text: t(used ? 'home.dailyReads.changedToday' : 'home.dailyReads.changeOnce') };
};

// The classics there are to follow, the one being followed marked.
const ClassicsList = ({ reads, onPick, onBack }) => {
    const { t } = useTranslation();
    const styles = useStyles();
    const current = reads.selectedBook?.id;
    return (
        <DailyReadList
            title={t('home.dailyReads.classics')}
            line={t('home.dailyReads.classicsLine')}
            onBack={onBack}
            note={changeNote(reads, t)}
        >
            {reads.classics.map((book) => (
                <PictureRow
                    key={book.id}
                    picture={CLASSIC_BOOKS[book.id]}
                    kicker={book.id === current
                        ? `${t('home.dailyReads.readingNow')} · ${t('home.dailyReads.episode', { episode: Math.min(reads.episodeOf(book.id), book.episodes), total: book.episodes })}`
                        : t('home.dailyReads.episodes', { count: book.episodes })}
                    title={book.local_title || book.title}
                    mark="chevron-right"
                    label={[
                        book.local_title || book.title,
                        book.local_blurb,
                        book.id === current ? t('home.dailyReads.readingNow') : null,
                    ].filter(Boolean).join(', ')}
                    onPress={() => onPick(book.id)}
                    testID={`classic-${book.id}`}
                >
                    {book.local_title && book.local_title !== book.title
                        ? <Text style={[styles.bookOriginal, readingSerif(book.language)]} numberOfLines={2}>{book.title}</Text>
                        : null}
                    {book.local_blurb
                        ? <Text style={styles.episodeLine} numberOfLines={3}>{book.local_blurb}</Text>
                        : null}
                </PictureRow>
            ))}
        </DailyReadList>
    );
};

const Episode = ({ cover, art: print, number, state, language }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const styles = useStyles();
    const art = CLASSICS_ART[print];
    const icon = { done: 'check', locked: 'lock' }[state];
    return (
        <View
            accessible
            accessibilityLabel={[
                t('home.dailyReads.episodeShort', { episode: number }),
                cover.title,
                cover.local_title,
                cover.subtitle,
                state === 'done' ? t('finished.badge') : state === 'locked' ? t('home.dailyReads.locked') : null,
            ].filter(Boolean).join(', ')}
            style={styles.episode}
            testID={`episode-${number}-${state}`}
        >
            <View style={styles.episodePicture}>
                {art ? (
                    <Image
                        source={art}
                        accessible={false}
                        fadeDuration={0}
                        resizeMode="cover"
                        // The prints are larger than this; 51 of them would fill the memory.
                        resizeMethod="resize"
                        style={[styles.fill, state === 'locked' && styles.pictureLocked]}
                    />
                ) : null}
            </View>
            <View style={styles.rowCopy}>
                <Text style={styles.rowKicker} numberOfLines={1}>
                    {t('home.dailyReads.episodeShort', { episode: number })}
                    {cover.title ? ' · ' : ''}
                    {cover.title ? <Text style={readingSerif(language)}>{cover.title}</Text> : null}
                </Text>
                {cover.local_title && cover.local_title !== cover.title
                    ? <Text style={styles.episodeTitle} numberOfLines={2}>{cover.local_title}</Text>
                    : null}
                {cover.subtitle ? <Text style={styles.episodeLine} numberOfLines={2}>{cover.subtitle}</Text> : null}
            </View>
            <View style={styles.episodeMark}>
                {icon ? <Feather name={icon} size={17} color={colors.textTertiary} /> : null}
            </View>
        </View>
    );
};

// What the button on a classic's page does, and the lines beside it.
const classicFooter = ({ book, reads, isReadingFinished, onOpenReading, onStarted, t }) => {
    const read = reads.classic;
    const label = t('home.dailyReads.read');
    const facts = [
        t('home.dailyReads.episode', { episode: Math.min(reads.episodeOf(book.id), book.episodes), total: book.episodes }),
        t('goal.perDay', { count: ADAPTED_MINUTES }),
    ];
    const start = () => {
        reads.startBook(book.id);
        onStarted();
    };
    const resting = (line) => ({ label, disabled: true, lines: [line] });
    if (reads.access === 'off') return resting(t('home.dailyReads.notYet'));
    if (read.making) return { ...resting(t('home.dailyReads.making')), busy: reads.selectedBook?.id === book.id };
    if (reads.selectedBook?.id !== book.id) {
        if (!read.picked || read.canSwitch) return { label, onPress: start, lines: facts };
        return resting(t(read.changedToday ? 'home.dailyReads.changedToday' : 'home.dailyReads.nextTomorrow'));
    }
    if (reads.allRead) return resting(t('home.dailyReads.allRead'));
    if (read.reading) {
        return isReadingFinished(read.reading.uri)
            ? resting(t('home.dailyReads.nextTomorrow'))
            : { label, onPress: () => onOpenReading(read.reading), lines: facts };
    }
    return { label, onPress: start, lines: facts };
};

const ClassicPage = ({ book, reads, onBack, isReadingFinished, ...rest }) => {
    const { t } = useTranslation();
    const styles = useStyles();
    const [showAll, setShowAll] = useState(false);
    const isCurrent = reads.selectedBook?.id === book.id;
    const at = reads.episodeOf(book.id);
    const readToday = isCurrent && Boolean(reads.classic.reading) && isReadingFinished(reads.classic.reading.uri);
    // As far as the covers are prepared; a long novel has hundreds more.
    const last = Math.min(book.episodes, Math.max(book.covers.length, at));
    const from = Math.max(0, showAll ? at - EPISODES_BEHIND : Math.min(at - 1, last - EPISODES_FIRST));
    const shown = Array.from({ length: (showAll ? last : Math.min(last, from + EPISODES_FIRST)) - from }, (_, index) => from + index + 1);
    const stateOf = (number) => (number < at || (readToday && number === at) ? 'done' : number === at ? 'open' : 'locked');
    const isTranslated = book.local_title && book.local_title !== book.title;

    return (
        <PreviewPage
            onBack={onBack}
            picture={(
                <CoverBand hasStrip>
                    {() => <Image source={CLASSIC_BOOKS[book.id]} accessible={false} fadeDuration={0} resizeMode="cover" style={styles.fill} />}
                </CoverBand>
            )}
            strip={t('home.dailyReads.classicsLine')}
            title={book.local_title || book.title}
            under={(
                <>
                    {isTranslated ? <Text style={readingSerif(book.language)}>{book.title}</Text> : null}
                    {isTranslated && book.author ? ' · ' : ''}
                    {book.author}
                </>
            )}
            footer={classicFooter({ book, reads, t, isReadingFinished, ...rest })}
        >
            <Facts
                items={[
                    { icon: 'layers', text: isCurrent && at > 1
                        ? t('home.dailyReads.episode', { episode: Math.min(at, book.episodes), total: book.episodes })
                        : t('home.dailyReads.episodes', { count: book.episodes }) },
                    { icon: 'clock', text: t('goal.perDay', { count: ADAPTED_MINUTES }) },
                    { icon: 'bar-chart-2', text: t('home.dailyReads.matched') },
                ]}
            />
            <Introduction text={book.local_intro || book.local_blurb || book.blurb} />
            {reads.classic.picked ? <ChangeNote {...changeNote(reads, t)} style={styles.pageNote} /> : null}
            <View style={styles.episodes}>
                <Text style={styles.heading} accessibilityRole="header">{t('home.dailyReads.whatYouWillRead')}</Text>
                <Text style={styles.headingLine}>{t('home.dailyReads.unlocks')}</Text>
                {shown.map((number) => (
                    <Episode
                        key={number}
                        cover={book.covers[number - 1] || {}}
                        art={episodeArtOf(book, number)}
                        number={number}
                        state={stateOf(number)}
                        language={book.language}
                    />
                ))}
                {!showAll && last > EPISODES_FIRST ? (
                    <TouchableOpacity
                        accessibilityRole="button"
                        activeOpacity={Motion.pressedOpacity}
                        onPress={() => setShowAll(true)}
                        style={styles.all}
                        testID="all-episodes"
                    >
                        <Text style={styles.allText}>{t('home.dailyReads.showEpisodes')}</Text>
                    </TouchableOpacity>
                ) : book.episodes > last ? (
                    <Text style={styles.more}>{t('home.dailyReads.episodesAfter', { count: book.episodes - last })}</Text>
                ) : null}
            </View>
        </PreviewPage>
    );
};

/**
 * ClassicsPages — the classics to follow, and a page about each one.
 *
 * `at` is { fromList, bookId }: the list, a classic opened from it, or (without
 * `fromList`) the classic in front on Home. `onMove` takes the next `at`, null
 * to go back to Home. `readsBox` holds what hooks/useDailyReads.js says, which
 * Home's carousel keeps (see box.js). `onStarted` follows "Read" on a classic
 * whose episode is yet to be written: Home then shows its cover.
 */
const ClassicsPages = ({ at, onMove, readsBox, ...rest }) => {
    const { colors } = useTheme();
    const reads = useSyncExternalStore(readsBox.subscribe, readsBox.get);
    if (!reads?.classic) return null;
    const book = at.bookId ? reads.classics.find(({ id }) => id === at.bookId) : null;
    const page = book ? (
        <ClassicPage
            key={book.id}
            book={book}
            reads={reads}
            onBack={() => onMove(at.fromList ? { fromList: true } : null)}
            {...rest}
        />
    ) : null;
    if (!at.fromList) return page;
    return (
        <PageStack page={page} backgroundColor={colors.bgPage}>
            <ClassicsList reads={reads} onPick={(bookId) => onMove({ fromList: true, bookId })} onBack={() => onMove(null)} />
        </PageStack>
    );
};

const createStyles = (colors) => StyleSheet.create({
    fill: {
        width: '100%',
        height: '100%',
    },
    rowCopy: {
        flex: 1,
        minWidth: 0,
        gap: 2,
    },
    rowKicker: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 19,
        color: colors.textSecondary,
    },
    bookOriginal: {
        fontSize: 15,
        lineHeight: 21,
        color: colors.textSecondary,
    },
    pageNote: {
        marginTop: 22,
        marginHorizontal: SIDE,
    },
    episodes: {
        paddingTop: 28,
        paddingHorizontal: SIDE,
    },
    heading: {
        fontFamily: fontFamilies.sansBold,
        fontSize: 19,
        lineHeight: 26,
        color: colors.text,
    },
    headingLine: {
        marginTop: 2,
        marginBottom: 8,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textSecondary,
    },
    episode: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingVertical: 10,
    },
    episodePicture: {
        // The prints are 760 x 624.
        width: 84,
        height: 69,
        borderRadius: 6,
        overflow: 'hidden',
        backgroundColor: colors.surfaceMuted,
    },
    pictureLocked: {
        opacity: 0.55,
    },
    episodeTitle: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15.5,
        lineHeight: 21,
        color: colors.text,
    },
    episodeLine: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13.5,
        lineHeight: 19,
        color: colors.textSecondary,
    },
    episodeMark: {
        width: 20,
        alignItems: 'center',
    },
    all: {
        minHeight: 48,
        marginTop: 10,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 24,
        backgroundColor: colors.surfaceMuted,
    },
    allText: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 20,
        color: colors.text,
    },
    more: {
        paddingTop: 16,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textSecondary,
    },
});

export default ClassicsPages;
