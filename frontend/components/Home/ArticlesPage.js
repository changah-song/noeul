import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import ARTICLE_PICTURES from '../../assets/data/article-topics';
import { TOPIC_MAX_LENGTH } from '../../hooks/useDailyReads';
import { useTranslation } from '../../hooks/useTranslation';
import { ADAPTED_MINUTES } from '../../services/adaptedReadings';
import { TOPIC_CATEGORIES } from '../../services/dailyTopics';
import { Spacing, fontFamilies, serifForText, useTheme } from '../../theme';
import DailyReadList, { PictureRow } from './DailyReadList';
import { PageFooter } from './PreviewPage';

const OWN = 'own';

/**
 * ArticlesPage — what today's article is about: a category, whose topic the
 * day decides, or the reader's own. One is chosen, then "Read" has it written.
 * A topic can be changed once a day, like a classic.
 *
 * `readsBox` holds what hooks/useDailyReads.js says (see box.js). `onStarted`
 * follows "Read" on an article yet to be written: Home then shows its cover.
 */
const ArticlesPage = ({ readsBox, isReadingFinished, onOpenReading, onStarted, onBack }) => {
    const { t } = useTranslation();
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const reads = useSyncExternalStore(readsBox.subscribe, readsBox.get);
    const current = reads?.topicPick ? reads.topicPick.category || OWN : null;
    const [chosen, setChosen] = useState(current);
    const [typed, setTyped] = useState(current === OWN ? reads.topicPick.topic : '');
    // What is kept on the phone can arrive after the page.
    useEffect(() => {
        setChosen((choice) => choice ?? current);
    }, [current]);
    if (!reads) return null;

    const { article } = reads;
    const reading = article.reading;
    const topic = chosen === OWN ? typed.trim() : reads.topicOf(chosen);
    const isCurrent = Boolean(topic) && topic === reads.topicPick?.topic;
    // Only the one being read can be opened once the change is used.
    const fixed = article.picked && !article.canSwitch;
    const label = t('home.dailyReads.read');
    const resting = (line) => ({ label, disabled: true, lines: [line] });
    const footer = () => {
        if (reads.access === 'off') return resting(t('home.dailyReads.notYet'));
        if (article.making) return { ...resting(t('home.dailyReads.making')), busy: true };
        if (!topic) return resting(t('home.dailyReads.pickTopic'));
        if (isCurrent && reading && isReadingFinished(reading.uri)) return resting(t('home.dailyReads.articleTomorrow'));
        const lines = [topic, t('goal.perDay', { count: ADAPTED_MINUTES })];
        if (isCurrent && reading) return { label, lines, onPress: () => onOpenReading(reading) };
        return {
            label,
            lines,
            onPress: () => {
                reads.startTopic(chosen === OWN ? { topic } : { category: chosen });
                onStarted();
            },
        };
    };

    return (
        <DailyReadList
            title={t('home.dailyReads.articles')}
            line={t('home.dailyReads.articlesLine')}
            onBack={onBack}
            note={{
                used: article.changedToday,
                text: t(article.changedToday ? 'home.dailyReads.topicChangedToday' : 'home.dailyReads.changeTopicOnce'),
            }}
            footer={<PageFooter {...footer()} />}
        >
            {TOPIC_CATEGORIES.map(({ id }) => {
                const selected = chosen === id;
                const today = reads.topicOf(id);
                const name = t(`home.dailyReads.topic.${id}`);
                return (
                    <PictureRow
                        key={id}
                        picture={ARTICLE_PICTURES[id]}
                        kicker={id === current ? t('home.dailyReads.yourTopic') : null}
                        title={name}
                        mark={selected ? 'check-circle' : 'circle'}
                        selected={selected}
                        resting={fixed && id !== current}
                        label={[name, today].filter(Boolean).join(', ')}
                        onPress={() => setChosen(id)}
                        testID={`topic-${id}`}
                    >
                        {today ? (
                            <Text style={styles.today} numberOfLines={1}>
                                {`${t('home.dailyReads.topicToday')} `}
                                <Text style={[styles.topic, serifForText(today)]}>{today}</Text>
                            </Text>
                        ) : null}
                    </PictureRow>
                );
            })}
            <View style={[styles.own, chosen === OWN && styles.ownChosen, fixed && current !== OWN && styles.ownResting]}>
                <TextInput
                    style={styles.input}
                    value={typed}
                    editable={!fixed}
                    onChangeText={(value) => {
                        setTyped(value);
                        setChosen(value.trim() ? OWN : current === OWN ? null : current);
                    }}
                    placeholder={t('home.dailyReads.typeTopic')}
                    placeholderTextColor={colors.textTertiary}
                    maxLength={TOPIC_MAX_LENGTH}
                    returnKeyType="done"
                    testID="topic-typed"
                />
            </View>
        </DailyReadList>
    );
};

const createStyles = (colors) => StyleSheet.create({
    today: {
        fontFamily: fontFamilies.sansRegular,
        fontSize: 14,
        lineHeight: 21,
        color: colors.textSecondary,
    },
    topic: {
        color: colors.text,
    },
    own: {
        height: 52,
        marginTop: 20,
        marginHorizontal: Spacing.screenHorizontalDense,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
    },
    ownChosen: {
        borderColor: colors.text,
    },
    ownResting: {
        opacity: 0.5,
    },
    input: {
        flex: 1,
        paddingHorizontal: 16,
        paddingVertical: 0,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 16,
        color: colors.text,
    },
});

export default ArticlesPage;
