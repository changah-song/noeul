import { useMemo, useState } from 'react';
import { Image, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import CLASSIC_BOOKS from '../../assets/data/classic-books';
import { Motion, Spacing, fontFamilies, useTheme } from '../../theme';
import { useTranslation } from '../../hooks/useTranslation';
import { TOPIC_MAX_LENGTH } from '../../hooks/useDailyReads';
import { TOPIC_CATEGORIES } from '../../services/dailyTopics';
import { TitleSlip, coverPictureSource } from './DailyReadCover';

const GAP = 10;
const BOOK_WIDTH_MAX = 150;

const BookChoice = ({ book, width, styles, onPress }) => {
    const height = Math.round(width * 1.5);
    const source = CLASSIC_BOOKS[book.id] ?? coverPictureSource(book.covers?.[0] || {});
    return (
        <TouchableOpacity
            style={{ width }}
            onPress={onPress}
            activeOpacity={Motion.pressedOpacity}
            accessibilityRole="button"
            accessibilityLabel={[book.title, book.local_title, book.local_blurb].filter(Boolean).join(', ')}
            testID={`pick-${book.id}`}
        >
            <View style={{ width, height }}>
                <View style={[styles.sheet, { left: 3, top: 3, right: 0, bottom: 0 }]} />
                <View style={[styles.sheet, styles.frontSheet, { left: 0, top: 0, right: 3, bottom: 3 }]}>
                    {source ? <Image source={source} accessible={false} fadeDuration={0} resizeMode="cover" style={styles.picture} /> : null}
                    <TitleSlip title={book.title} language={book.language} unit={width / 140} style={styles.slip} />
                </View>
            </View>
            <Text style={styles.bookName} numberOfLines={2}>{book.local_title || book.title}</Text>
            {book.local_blurb ? <Text style={styles.bookLine} numberOfLines={3}>{book.local_blurb}</Text> : null}
        </TouchableOpacity>
    );
};

/**
 * DailyReadChooser — where a daily read starts: which classic to follow, or what
 * today's article is about (a category, whose topic the day decides, or the
 * reader's own). It takes the carousel's place, `width` across. `reads` is from
 * hooks/useDailyReads.js; `onPicked` follows a choice, and `onCancel`, when
 * there is something to go back to, leaves it.
 */
const DailyReadChooser = ({ kind, reads, width, onPicked, onCancel = null }) => {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const [typed, setTyped] = useState('');
    const room = width - Spacing.screenHorizontalDense * 2;
    const isClassic = kind === 'classic';

    const pickTyped = () => {
        if (!typed.trim()) return;
        reads.pickTopic(typed);
        onPicked();
    };

    const columns = Math.min(3, Math.max(2, reads.classics.length));
    const columnWidth = Math.floor((room - GAP * (columns - 1)) / columns);

    return (
        <View style={[styles.chooser, { width }]}>
            <View style={styles.heading}>
                <Text style={styles.title} accessibilityRole="header">
                    {t(isClassic ? 'home.dailyReads.pickClassic' : 'home.dailyReads.pickTopic')}
                </Text>
                {onCancel ? (
                    <TouchableOpacity
                        style={styles.cancel}
                        onPress={onCancel}
                        activeOpacity={Motion.pressedOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={t('common.cancel')}
                    >
                        <Feather name="x" size={20} color={colors.textSecondary} />
                    </TouchableOpacity>
                ) : null}
            </View>
            {reads[kind].usesChange ? <Text style={styles.note}>{t('home.dailyReads.switchOnce')}</Text> : null}
            {isClassic ? (
                <View style={styles.books}>
                    {reads.classics.map((book) => (
                        <View key={book.id} style={{ width: columnWidth }}>
                            <BookChoice
                                book={book}
                                width={Math.min(BOOK_WIDTH_MAX, columnWidth)}
                                styles={styles}
                                onPress={() => {
                                    reads.pickBook(book.id);
                                    onPicked();
                                }}
                            />
                        </View>
                    ))}
                </View>
            ) : (
                <>
                    <View style={styles.categories}>
                        {TOPIC_CATEGORIES.map(({ id, icon }) => (
                            <TouchableOpacity
                                key={id}
                                style={[styles.category, { width: Math.floor((room - GAP) / 2) }]}
                                onPress={() => {
                                    reads.pickCategory(id);
                                    onPicked();
                                }}
                                activeOpacity={Motion.pressedOpacity}
                                accessibilityRole="button"
                                accessibilityLabel={t(`home.dailyReads.topic.${id}`)}
                                testID={`pick-${id}`}
                            >
                                <Feather name={icon} size={20} color={colors.textSecondary} />
                                <Text style={styles.categoryName} numberOfLines={1}>{t(`home.dailyReads.topic.${id}`)}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                    <View style={styles.own}>
                        <TextInput
                            style={styles.ownInput}
                            value={typed}
                            onChangeText={setTyped}
                            placeholder={t('home.dailyReads.typeTopic')}
                            placeholderTextColor={colors.textTertiary}
                            maxLength={TOPIC_MAX_LENGTH}
                            returnKeyType="go"
                            onSubmitEditing={pickTyped}
                        />
                        <TouchableOpacity
                            style={styles.ownGo}
                            onPress={pickTyped}
                            disabled={!typed.trim()}
                            activeOpacity={Motion.pressedOpacity}
                            accessibilityRole="button"
                            accessibilityLabel={t('home.dailyReads.pickTopic')}
                            testID="pick-typed"
                        >
                            <Feather name="arrow-right" size={20} color={typed.trim() ? colors.text : colors.textTertiary} />
                        </TouchableOpacity>
                    </View>
                </>
            )}
        </View>
    );
};

const createStyles = (colors) => StyleSheet.create({
    chooser: {
        paddingHorizontal: Spacing.screenHorizontalDense,
        paddingTop: Spacing.lg,
        paddingBottom: Spacing.xl2,
    },
    heading: {
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    title: {
        flexShrink: 1,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 21,
        lineHeight: 28,
        color: colors.text,
    },
    cancel: {
        width: 44,
        height: 44,
        marginRight: -12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    note: {
        marginBottom: 10,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textTertiary,
    },
    books: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: GAP,
        paddingTop: 4,
    },
    // Paper in every theme, like the covers themselves.
    sheet: {
        position: 'absolute',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: '#e2d8c0',
        backgroundColor: '#fbf6e9',
    },
    frontSheet: {
        elevation: 3,
        shadowColor: '#000000',
        shadowOpacity: 0.14,
        shadowRadius: 7,
        shadowOffset: { width: 0, height: 4 },
    },
    picture: {
        width: '100%',
        height: '100%',
    },
    slip: {
        right: 7,
        top: 7,
    },
    bookName: {
        marginTop: 12,
        fontFamily: fontFamilies.sansSemiBold,
        fontSize: 15,
        lineHeight: 19,
        color: colors.text,
    },
    bookLine: {
        marginTop: 3,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 13,
        lineHeight: 18,
        color: colors.textSecondary,
    },
    categories: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: GAP,
        paddingTop: 4,
    },
    category: {
        height: 62,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
    },
    categoryName: {
        flex: 1,
        fontFamily: fontFamilies.sansMedium,
        fontSize: 16,
        lineHeight: 21,
        color: colors.text,
    },
    own: {
        height: 48,
        marginTop: GAP + 6,
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.border,
    },
    ownInput: {
        flex: 1,
        height: '100%',
        paddingLeft: 16,
        paddingVertical: 0,
        fontFamily: fontFamilies.sansRegular,
        fontSize: 16,
        color: colors.text,
    },
    ownGo: {
        width: 48,
        height: 48,
        alignItems: 'center',
        justifyContent: 'center',
    },
});

export default DailyReadChooser;
