import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTranslation } from '../../hooks/useTranslation';
import useBookIntro from '../../hooks/useBookIntro';
import { formatEasePercent } from '../../services/bookEase';
import { formatNumber } from '../../services/interfaceLanguage';
import { DEFAULT_GOAL_MINUTES, getGoalMinutes } from '../../services/readingGoal';
import { Motion, Spacing, fontFamilies, useTheme } from '../../theme';
import { SHEET_PADDING, SheetHandle, createSheetChromeStyles } from '../Read/ReaderSettingsControls';
import BottomSheet from '../ui/BottomSheet';
import Placeholder from '../ui/Placeholder';
import BookCover, { getBookAuthor, getBookTitle } from './BookCover';
import PreviewPage, { CoverBand, Facts, Introduction } from './PreviewPage';

// Words read in a minute by someone learning the language, looking some up.
const LEARNER_PACE = { en: 110, ko: 80, zh: 110 };
// Under this many reviews and lookups the estimate is still mostly a guess.
const SURE_AFTER_EVENTS = 10;

/** Days to read `words` at `minutes` a day, counting only what is left. */
export const daysToRead = ({ words, language, minutes, progress = 0 }) => (
    words && minutes
        ? Math.max(1, Math.ceil((words * (1 - Math.min(0.999, progress))) / ((LEARNER_PACE[language] ?? 100) * minutes)))
        : null
);

const KnownWords = ({ readingEase, styles }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    if (readingEase === undefined) {
        // The size of the answer, so the page under it stays put.
        return (
            <View style={styles.section}>
                <Placeholder colors={colors} width={230} height={18} />
                <Placeholder colors={colors} height={6} radius={3} />
            </View>
        );
    }
    const percent = formatEasePercent(readingEase?.ease);
    if (percent == null) return null;
    const isEarly = (readingEase.eventCount ?? 0) < SURE_AFTER_EVENTS || readingEase.easeSource === 'level';
    return (
        <View style={styles.section}>
            <Text style={styles.known}>{t('home.readingEaseNote', { percent })}</Text>
            <View style={styles.rail}>
                <View style={[styles.railFill, { width: `${percent}%` }]} />
            </View>
            {isEarly ? <Text style={styles.small}>{t('home.readingEaseEarlyHint')}</Text> : null}
        </View>
    );
};

// What else can be done with a book: as rows in a sheet.
const MoreSheet = ({ visible, title, rows, onClose }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const chrome = useMemo(() => createSheetChromeStyles(colors, insets), [colors, insets]);
    const styles = useMemo(() => createStyles(colors), [colors]);
    // Done once the sheet is gone: iOS opens no window while one is closing.
    const chosenRef = useRef(null);
    return (
        <BottomSheet
            visible={visible}
            onClose={onClose}
            onClosed={() => {
                const chosen = chosenRef.current;
                chosenRef.current = null;
                chosen?.();
            }}
            colors={colors}
            insets={insets}
            closeLabel={t('common.close')}
            sheetStyle={chrome.sheet}
            top={<SheetHandle styles={chrome} />}
        >
            <View style={styles.sheet}>
                <Text style={styles.sheetTitle} numberOfLines={1}>{title}</Text>
                {rows.map(({ id, icon, label, onPress }) => (
                    <TouchableOpacity
                        key={id}
                        accessibilityRole="button"
                        activeOpacity={Motion.pressedOpacity}
                        onPress={() => {
                            chosenRef.current = onPress;
                            onClose();
                        }}
                        style={styles.sheetRow}
                        testID={`book-${id}`}
                    >
                        <Feather name={icon} size={19} color={id === 'remove' ? colors.danger : colors.text} />
                        <Text style={[styles.sheetLabel, id === 'remove' && { color: colors.danger }]}>{label}</Text>
                    </TouchableOpacity>
                ))}
            </View>
        </BottomSheet>
    );
};

/**
 * BookPage — a book on Home, before it is opened (PreviewPage): what it is
 * about, how long it takes at the reader's daily goal, and how many of its
 * words they know.
 *
 * `facts` are what Home knows about it: { words, level, genre, description,
 * source, credit, progress (0–1), onDevice, size, favorite }. `onEdit` and
 * `onRemove` are left out where a book can't be.
 */
const BookPage = ({
    book,
    facts,
    busy = false,
    readingEase,
    note = '',
    onBack,
    onRead,
    onToggleFavorite,
    onEdit = null,
    onRemove = null,
}) => {
    const { t, language: interfaceLanguage } = useTranslation();
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const [moreOpen, setMoreOpen] = useState(false);
    const [goal, setGoal] = useState(DEFAULT_GOAL_MINUTES);
    useEffect(() => {
        let active = true;
        getGoalMinutes().then((minutes) => { if (active) setGoal(minutes); });
        return () => { active = false; };
    }, []);

    const title = getBookTitle(book, t);
    const author = getBookAuthor(book, t);
    const { words, progress, onDevice } = facts;
    const percent = Math.round(progress * 100);
    const started = percent > 0 && percent < 100;
    // Only for the reader's own books: ours come with an introduction.
    const intro = useBookIntro(
        facts.description || book.publicDomain || !book.title
            ? null
            : { title: book.title, author: book.author, language: book.language },
        interfaceLanguage
    );

    const days = daysToRead({ words, language: book.language, minutes: goal, progress: started ? progress : 0 });
    const dayLine = days
        ? t(`home.${started ? 'daysLeft' : 'daysToRead'}${days === 1 ? 'One' : 'Other'}`, { count: formatNumber(days) })
        : null;
    const lines = onDevice
        ? [dayLine, dayLine && t('goal.perDay', { count: goal })]
        : [facts.size ? t('home.availableOfflineWithSize', { size: facts.size }) : t('home.availableOffline')];
    const label = !onDevice ? t('home.downloadToDevice') : started ? t('home.resume') : t('home.startReading');

    return (
        <>
            <PreviewPage
                onBack={onBack}
                backLabel={t('home.backToLibrary')}
                action={{ icon: 'more-horizontal', label: t('home.bookOptions', { title }), onPress: () => setMoreOpen(true) }}
                picture={(
                    <CoverBand hasStrip={percent > 0}>
                        {(size) => <BookCover book={book} {...size} style={styles.cover} />}
                    </CoverBand>
                )}
                strip={percent >= 100 ? t('finished.badge') : percent > 0 ? t('home.percentComplete', { percent }) : null}
                title={title}
                under={author}
                footer={{ label, lines, busy, onPress: onRead, icon: onDevice ? null : 'download' }}
            >
                <Facts
                    items={[
                        words ? { icon: 'file-text', text: t('home.words', { count: formatNumber(words) }) } : null,
                        facts.level ? { icon: 'bar-chart-2', text: facts.level } : null,
                        facts.genre ? { icon: 'bookmark', text: facts.genre.split(/\s*\/\s*/)[0] } : null,
                    ].filter(Boolean)}
                />
                {note ? (
                    <View style={styles.section}>
                        <Text style={styles.small}>{t('home.noteToSelfLabel')}</Text>
                        <Text style={styles.note}>{note}</Text>
                    </View>
                ) : null}
                {facts.description ? <Introduction text={facts.description} source={facts.source} /> : null}
                {intro.text ? <Introduction text={intro.text} source={t('home.introByAi')} /> : null}
                {intro.unknown ? <View style={styles.section}><Text style={styles.small}>{t('home.introUnknown')}</Text></View> : null}
                {intro.asking ? (
                    <View style={styles.section}>
                        <Placeholder colors={colors} height={14} />
                        <Placeholder colors={colors} height={14} />
                        <Placeholder colors={colors} width="58%" height={14} />
                    </View>
                ) : null}
                <KnownWords readingEase={readingEase} styles={styles} />
                {facts.credit ? <View style={styles.section}><Text style={styles.small}>{facts.credit}</Text></View> : null}
            </PreviewPage>
            <MoreSheet
                visible={moreOpen}
                title={title}
                onClose={() => setMoreOpen(false)}
                rows={[
                    {
                        id: 'favorite',
                        icon: 'star',
                        label: t(facts.favorite ? 'home.removeFavorite' : 'home.favoriteBook'),
                        onPress: onToggleFavorite,
                    },
                    onEdit ? { id: 'edit', icon: 'edit-2', label: t('common.edit'), onPress: onEdit } : null,
                    onRemove ? { id: 'remove', icon: 'trash-2', label: t('home.removeBookTitle'), onPress: onRemove } : null,
                ].filter(Boolean)}
            />
        </>
    );
};

const createStyles = (colors) => StyleSheet.create({
    cover: {
        borderRadius: 0,
    },
    section: {
        paddingTop: 22,
        paddingHorizontal: Spacing.screenHorizontalDense,
        gap: 9,
    },
    known: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 15,
        lineHeight: 21,
        color: colors.text,
    },
    rail: {
        height: 6,
        borderRadius: 3,
        overflow: 'hidden',
        backgroundColor: colors.surfaceMuted,
    },
    railFill: {
        height: '100%',
        backgroundColor: colors.inkSlate,
    },
    small: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    note: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 16,
        lineHeight: 24,
        color: colors.text,
    },
    sheet: {
        paddingTop: 10,
    },
    sheetTitle: {
        paddingHorizontal: SHEET_PADDING,
        paddingBottom: 6,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    sheetRow: {
        minHeight: 52,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingHorizontal: SHEET_PADDING,
    },
    sheetLabel: {
        flex: 1,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 16,
        lineHeight: 22,
        color: colors.text,
    },
});

export default BookPage;
