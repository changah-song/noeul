import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { Motion, Spacing, fontFamilies, useTheme } from '../../theme';
import { useTranslation } from '../../hooks/useTranslation';
import { ADAPTED_MINUTES } from '../../services/adaptedReadings';

// Topics to start from, in the language the article is written in; the reader
// can type any other.
const SUGGESTED_TOPICS = {
    zh: ['大熊猫', '长城', '茶', '故宫', '火锅', '京剧', '月球', '咖啡'],
    ko: ['김치', '한글', '제주도', '경복궁', '떡볶이', '판소리', '달', '커피'],
};

/**
 * DailyReadSetup — what to choose before today's article or episode is
 * written: its topic or which classic, and how long it should take. Shown
 * under the carousel's button until the read is made. `reads` is from
 * hooks/useDailyReads.js.
 */
const DailyReadSetup = ({ kind, reads }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);

    const chip = (key, label, selected, onPress) => (
        <TouchableOpacity
            key={key}
            style={[styles.chip, selected && styles.chipActive]}
            onPress={onPress}
            activeOpacity={Motion.pressedOpacity}
            hitSlop={{ top: 5, bottom: 5 }}
            accessibilityRole="button"
            accessibilityState={{ selected }}
        >
            <Text style={[styles.chipText, selected && styles.chipTextActive]}>{label}</Text>
        </TouchableOpacity>
    );

    return (
        <View style={styles.setup}>
            {kind === 'article' ? (
                <>
                    <TextInput
                        style={styles.topicInput}
                        value={reads.topic}
                        onChangeText={reads.setTopic}
                        placeholder={t('home.dailyReads.topicPlaceholder')}
                        placeholderTextColor={colors.textTertiary}
                        maxLength={60}
                        returnKeyType="go"
                        onSubmitEditing={reads.article.make}
                    />
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={styles.topicChips}
                    >
                        {(SUGGESTED_TOPICS[reads.language] ?? []).map((item) => (
                            chip(item, item, item === reads.topic, () => reads.setTopic(item))
                        ))}
                    </ScrollView>
                </>
            ) : (
                <View style={styles.bookRow}>
                    {reads.classics.map((book) => {
                        const selected = book.id === reads.selectedBook?.id;
                        return (
                            <TouchableOpacity
                                key={book.id}
                                style={[styles.bookChip, selected && styles.chipActive]}
                                onPress={() => reads.pickBook(book.id)}
                                activeOpacity={Motion.pressedOpacity}
                                accessibilityRole="button"
                                accessibilityState={{ selected }}
                            >
                                <Text style={[styles.bookTitle, selected && styles.chipTextActive]}>{book.title}</Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>
            )}
            <View style={styles.minutesRow}>
                {ADAPTED_MINUTES.map((value) => (
                    chip(value, t('home.dailyReads.minutes', { count: value }), value === reads.minutes, () => reads.setMinutes(value))
                ))}
            </View>
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    setup: {
        paddingTop: Spacing.xl3,
        gap: 12,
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
    topicInput: {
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

export default DailyReadSetup;
