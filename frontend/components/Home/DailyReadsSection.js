import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';

import { Motion, Spacing, fontFamilies, useTheme } from '../../theme';
import LoadingDots from '../shared/LoadingDots';
import { useTranslation } from '../../hooks/useTranslation';
import { localizeApiError } from '../../i18n/contentStrings';
import { getReaderLevel, viewData } from '../../services/Database';
import { tierLabelForTheta } from '../../services/levelSummary';
import { LEARNED_LEVEL } from '../../services/savedWordFade';
import {
    ADAPTED_LANGUAGES,
    ADAPTED_MINUTES,
    clearMakeError,
    isMakingReading,
    lastMakeError,
    loadAdaptedState,
    makeAdaptedReading,
    nextEpisodeFor,
    setAdaptedMinutes,
    subscribeAdaptedReadings,
    syncAdaptedStatus,
    todaysReading,
} from '../../services/adaptedReadings';

// Topics to start from; the reader can type any other. Chinese, the language
// the article is written in (the only language with adapted readings so far).
const SUGGESTED_TOPICS = ['大熊猫', '长城', '茶', '故宫', '火锅', '京剧', '月球', '咖啡'];
const SAVED_WORDS_SENT = 400;
const RETURNING_WORDS_SENT = 4;

// The server's day (UTC): the cap and "today's reading" follow it.
const utcDay = () => new Date().toISOString().slice(0, 10);

const timeOf = (value) => {
    const time = new Date(value ?? 0).getTime();
    return Number.isFinite(time) ? time : 0;
};

// What the server needs to write for this reader: their level, their saved
// words (recent first: the words they are still learning) and a few saved
// words due for review, to meet again in the reading.
export const readerInputs = async ({ ownerId, profileId, language }) => {
    const [level, rows] = await Promise.all([
        getReaderLevel({ ownerId, profileId, language }).catch(() => null),
        viewData({ ownerId, profileId, language }).catch(() => []),
    ]);
    const learning = (rows || []).filter((row) => row?.word && row.level !== LEARNED_LEVEL);
    const recent = [...learning].sort((a, b) => timeOf(b.created_at) - timeOf(a.created_at));
    const savedWords = [...new Set(recent.map((row) => row.word))].slice(0, SAVED_WORDS_SENT);
    const now = Date.now();
    const due = learning
        .filter((row) => row.next_review_at && timeOf(row.next_review_at) <= now && row.level !== 'unorganized')
        .sort((a, b) => timeOf(a.next_review_at) - timeOf(b.next_review_at));
    const returningWords = [...new Set((due.length ? due : recent).map((row) => row.word))].slice(0, RETURNING_WORDS_SENT);
    const levelLabel = Number.isFinite(level?.theta) && level?.hasRow ? tierLabelForTheta(language, level.theta) : null;
    return { language, levelLabel: levelLabel || '', savedWords, returningWords };
};

/**
 * DailyReadsSection — Home's "Daily reads": today's episode of a classic and an
 * article on a topic the reader picks, each written for their level by the
 * server (services/adaptedReadings.js). Shown only to accounts the server has
 * the feature on for. Making a reading takes up to a minute; it keeps running
 * if the reader leaves Home.
 */
const DailyReadsSection = ({ ownerId, profileId, language, onOpenReading }) => {
    const { colors } = useTheme();
    const { t, language: interfaceLanguage } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const scope = useMemo(() => ({ ownerId, profileId, language }), [ownerId, profileId, language]);
    const [state, setState] = useState(null);
    const [status, setStatus] = useState(null);
    const [bookId, setBookId] = useState(null);
    const [topic, setTopic] = useState('');
    const [, setTick] = useState(0);

    const reload = useCallback(async () => {
        setState(await loadAdaptedState(scope));
    }, [scope]);

    useEffect(() => {
        let active = true;
        setStatus(null);
        if (!ADAPTED_LANGUAGES.includes(language)) return undefined;
        reload();
        syncAdaptedStatus(scope)
            .then((next) => {
                if (active) setStatus(next);
                reload();
            })
            .catch(() => {
                // Offline: the section shows what this device last knew.
                if (active) setStatus(undefined);
            });
        return () => {
            active = false;
        };
    }, [scope, reload, language]);

    useEffect(() => subscribeAdaptedReadings(() => {
        setTick((value) => value + 1);
        reload();
    }), [reload]);

    const known = status || (status === undefined ? state?.lastStatus : null);
    const classics = known?.classics ?? [];
    const day = utcDay();
    const latestClassic = state?.readings?.find((item) => item.kind === 'classic');
    const selectedBook = classics.find((book) => book.id === (bookId || latestClassic?.bookId)) || classics[0];

    if (!known?.enabled || !state || !ADAPTED_LANGUAGES.includes(language)) {
        return null;
    }

    const minutes = state.minutes;
    const classicToday = todaysReading(state, 'classic', day);
    const articleToday = todaysReading(state, 'article', day);
    const episode = selectedBook ? nextEpisodeFor(state, selectedBook.id) : 1;

    const make = async (kind, params) => {
        clearMakeError(kind);
        try {
            const inputs = await readerInputs(scope);
            const meta = await makeAdaptedReading(scope, kind, { ...inputs, minutes, ...params });
            if (kind === 'article') setTopic('');
            return meta;
        } catch {
            return null;
        }
    };

    const errorText = (kind) => {
        const error = lastMakeError(kind);
        return error ? localizeApiError(error, interfaceLanguage) : null;
    };

    const renderAction = (kind, reading, start, startLabel, tomorrowLabel, disabled = false) => {
        if (isMakingReading(kind)) {
            return (
                <View style={styles.makingRow}>
                    <LoadingDots size={6} gap={6} color={colors.accent} />
                    <Text style={styles.note}>{t('home.dailyReads.making')}</Text>
                </View>
            );
        }
        if (reading) {
            return (
                <View style={styles.readRow}>
                    <TouchableOpacity
                        style={styles.primary}
                        onPress={() => onOpenReading?.(reading)}
                        activeOpacity={Motion.pressedOpacity}
                        accessibilityRole="button"
                    >
                        <MaterialIcons name="menu-book" size={18} color={colors.readerTappedWordText} />
                        <Text style={styles.primaryText} numberOfLines={1}>
                            {`${t('home.dailyReads.read')} · ${reading.title}`}
                        </Text>
                    </TouchableOpacity>
                    <Text style={styles.note}>{tomorrowLabel}</Text>
                </View>
            );
        }
        const error = errorText(kind);
        return (
            <View style={styles.readRow}>
                <TouchableOpacity
                    style={[styles.primary, disabled && styles.primaryDisabled]}
                    onPress={start}
                    disabled={disabled}
                    activeOpacity={Motion.pressedOpacity}
                    accessibilityRole="button"
                >
                    <Text style={styles.primaryText}>{error ? t('home.dailyReads.tryAgain') : startLabel}</Text>
                </TouchableOpacity>
                {error ? <Text style={styles.error}>{error}</Text> : null}
            </View>
        );
    };

    const allRead = selectedBook && episode > selectedBook.episodes;

    return (
        <View style={styles.section}>
            <View style={styles.header}>
                <View style={styles.headerText}>
                    <Text style={styles.title} accessibilityRole="header">{t('home.dailyReads.title')}</Text>
                    <Text style={styles.subtitle}>{t('home.dailyReads.subtitle')}</Text>
                </View>
            </View>
            <View style={styles.minutesRow}>
                {ADAPTED_MINUTES.map((value) => (
                    <TouchableOpacity
                        key={value}
                        style={[styles.chip, value === minutes && styles.chipActive]}
                        onPress={() => setAdaptedMinutes(scope, value).then(reload)}
                        activeOpacity={Motion.pressedOpacity}
                        accessibilityRole="button"
                        accessibilityState={{ selected: value === minutes }}
                    >
                        <Text style={[styles.chipText, value === minutes && styles.chipTextActive]}>
                            {t('home.dailyReads.minutes', { count: value })}
                        </Text>
                    </TouchableOpacity>
                ))}
            </View>

            <View style={styles.card}>
                <Text style={styles.eyebrow}>{t('home.dailyReads.classic')}</Text>
                <View style={styles.bookRow}>
                    {classics.map((book) => (
                        <TouchableOpacity
                            key={book.id}
                            style={[styles.bookChip, book.id === selectedBook?.id && styles.chipActive]}
                            onPress={() => setBookId(book.id)}
                            disabled={!!classicToday || isMakingReading('classic')}
                            activeOpacity={Motion.pressedOpacity}
                            accessibilityRole="button"
                            accessibilityState={{ selected: book.id === selectedBook?.id }}
                        >
                            <Text style={[styles.bookTitle, book.id === selectedBook?.id && styles.chipTextActive]}>
                                {book.title}
                            </Text>
                        </TouchableOpacity>
                    ))}
                </View>
                {selectedBook && !classicToday ? (
                    <Text style={styles.note}>
                        {allRead
                            ? t('home.dailyReads.allRead')
                            : t('home.dailyReads.episode', { episode, total: selectedBook.episodes })}
                    </Text>
                ) : null}
                {renderAction(
                    'classic',
                    classicToday,
                    () => make('classic', { bookId: selectedBook.id, episode }),
                    t('home.dailyReads.prepareEpisode'),
                    t('home.dailyReads.nextTomorrow'),
                    !selectedBook || allRead
                )}
            </View>

            <View style={styles.card}>
                <Text style={styles.eyebrow}>{t('home.dailyReads.article')}</Text>
                {articleToday ? (
                    <Text style={styles.note}>
                        {t('home.dailyReads.fromWikipedia', { title: articleToday.source?.title || articleToday.heading })}
                    </Text>
                ) : !isMakingReading('article') ? (
                    <>
                        <View style={styles.topicRow}>
                            <TextInput
                                style={styles.topicInput}
                                value={topic}
                                onChangeText={setTopic}
                                placeholder={t('home.dailyReads.topicPlaceholder')}
                                placeholderTextColor={colors.textSubtle}
                                maxLength={60}
                                returnKeyType="go"
                                onSubmitEditing={() => topic.trim() && make('article', { topic: topic.trim() })}
                            />
                        </View>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.topicChips}>
                            {SUGGESTED_TOPICS.map((item) => (
                                <TouchableOpacity
                                    key={item}
                                    style={[styles.chip, item === topic && styles.chipActive]}
                                    onPress={() => setTopic(item)}
                                    activeOpacity={Motion.pressedOpacity}
                                    accessibilityRole="button"
                                >
                                    <Text style={[styles.chipText, item === topic && styles.chipTextActive]}>{item}</Text>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    </>
                ) : null}
                {renderAction(
                    'article',
                    articleToday,
                    () => make('article', { topic: topic.trim() }),
                    t('home.dailyReads.adapt'),
                    t('home.dailyReads.articleTomorrow'),
                    !topic.trim()
                )}
            </View>
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    section: {
        marginHorizontal: 16,
        // Same gap as the shelf header below, so it doesn't sit on the Resume button.
        marginTop: Spacing.xl5,
        marginBottom: 16,
        gap: 12,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'flex-end',
    },
    headerText: {
        flex: 1,
        gap: 2,
    },
    title: {
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 23,
        lineHeight: 28,
        color: colors.text,
    },
    subtitle: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 19,
        color: colors.textSecondary,
    },
    minutesRow: {
        flexDirection: 'row',
        gap: 8,
    },
    chip: {
        minHeight: 34,
        paddingHorizontal: 12,
        borderRadius: 17,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.surface,
    },
    chipActive: {
        borderColor: colors.accent,
        backgroundColor: colors.surfaceMuted,
    },
    chipText: {
        fontFamily: fontFamilies.sansMedium,
        fontSize: 14,
        color: colors.textSecondary,
    },
    chipTextActive: {
        color: colors.text,
    },
    card: {
        gap: 12,
        padding: 16,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: colors.divider,
        backgroundColor: colors.surface,
    },
    eyebrow: {
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    bookRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    bookChip: {
        minHeight: 44,
        paddingHorizontal: 16,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        justifyContent: 'center',
        backgroundColor: colors.surface,
    },
    bookTitle: {
        fontFamily: fontFamilies.displaySemiBold,
        fontSize: 18,
        color: colors.textSecondary,
    },
    note: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.textSecondary,
    },
    error: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 20,
        color: colors.danger,
    },
    readRow: {
        gap: 8,
    },
    makingRow: {
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    primary: {
        height: 48,
        paddingHorizontal: 16,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        borderRadius: 14,
        backgroundColor: colors.accent,
    },
    primaryDisabled: {
        opacity: 0.45,
    },
    primaryText: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 16,
        color: colors.readerTappedWordText,
    },
    topicRow: {
        flexDirection: 'row',
    },
    topicInput: {
        flex: 1,
        height: 44,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 16,
        color: colors.text,
        backgroundColor: colors.bgPage,
    },
    topicChips: {
        gap: 8,
    },
});

export default DailyReadsSection;
