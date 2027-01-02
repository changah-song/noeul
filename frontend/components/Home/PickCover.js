import { Animated, Image, StyleSheet, Text, View } from 'react-native';

import ARTICLE_PICTURES from '../../assets/data/article-topics';
import CLASSIC_BOOKS from '../../assets/data/classic-books';
import { useTranslation } from '../../hooks/useTranslation';
import { TOPIC_CATEGORIES } from '../../services/dailyTopics';
import { fontFamilies } from '../../theme';
import { TitleSlip } from './DailyReadCover';

const LOOKS = {
    article: { paper: '#ffffff', line: '#dedcd9' },
    classic: { paper: '#fbf6e9', line: '#e2d8c0' },
};

/**
 * PickCover — stands where a daily read will, until the reader picks what to
 * follow: the classics' covers in strips with their names, or a picture for
 * each of the articles' topics. Drawn 190 points wide, like DailyReadCover, and
 * paper in every theme. `classics` is left out for the articles.
 */
const PickCover = ({ classics = null, width, height, shadowOpacity = 1 }) => {
    const { t } = useTranslation();
    const unit = width / 190;
    const sized = (size, line) => ({ fontSize: size * unit, lineHeight: line * unit });
    const look = LOOKS[classics ? 'classic' : 'article'];
    const picture = (source) => (
        <Image source={source} accessible={false} fadeDuration={0} resizeMode="cover" style={styles.picture} />
    );
    return (
        <View style={{ width, height }}>
            <Animated.View pointerEvents="none" style={[styles.shadow, { opacity: shadowOpacity }]} />
            <View style={[styles.sheet, { width, height, backgroundColor: look.paper, borderColor: look.line }]}>
                <View style={[styles.pictures, { height: 176 * unit }]}>
                    {classics ? classics.slice(0, 3).map((book) => (
                        <View key={book.id} style={styles.strip}>
                            {picture(CLASSIC_BOOKS[book.id])}
                            <TitleSlip
                                title={book.title}
                                language={book.language}
                                // An English name is as wide as the strip lets it be.
                                unit={unit * (book.language === 'en' ? 0.7 : 0.86)}
                                style={{ right: (book.language === 'en' ? 4 : 8) * unit, top: 9 * unit }}
                            />
                        </View>
                    )) : TOPIC_CATEGORIES.map(({ id }) => (
                        <View key={id} style={styles.tile}>{picture(ARTICLE_PICTURES[id])}</View>
                    ))}
                </View>
                <View style={{ paddingHorizontal: 13 * unit, paddingTop: 12 * unit, gap: 4 * unit }}>
                    <Text allowFontScaling={false} numberOfLines={2} style={[styles.title, sized(18, 23)]}>
                        {t(classics ? 'home.dailyReads.pickClassic' : 'home.dailyReads.pickTopic')}
                    </Text>
                    <Text allowFontScaling={false} numberOfLines={3} style={[styles.line, sized(12, 17)]}>
                        {t(classics ? 'home.dailyReads.classicsLine' : 'home.dailyReads.articlesLine')}
                    </Text>
                </View>
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    shadow: {
        position: 'absolute',
        top: 1,
        left: 1,
        right: 1,
        bottom: 1,
        backgroundColor: '#0b0d12',
        shadowColor: '#000000',
        shadowOpacity: 0.14,
        shadowRadius: 9,
        shadowOffset: { width: 0, height: 5 },
        elevation: 5,
    },
    sheet: {
        borderWidth: StyleSheet.hairlineWidth,
        overflow: 'hidden',
    },
    pictures: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 2,
        overflow: 'hidden',
    },
    strip: {
        flex: 1,
        height: '100%',
        overflow: 'hidden',
    },
    tile: {
        flexGrow: 1,
        flexBasis: '32%',
        height: '49.5%',
        overflow: 'hidden',
    },
    picture: {
        width: '100%',
        height: '100%',
    },
    title: {
        fontFamily: fontFamilies.sansBold,
        color: '#1b1c1c',
    },
    line: {
        fontFamily: fontFamilies.sansRegular,
        color: '#5b616c',
    },
});

export default PickCover;
