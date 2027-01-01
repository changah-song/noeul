import { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, BackHandler, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { HomeGoalCalendar, HomeGoalCluster, HomeGoalSun } from '../Goal/HomeGoalBar';
import ProfileAvatar from './ProfileAvatar';
import Glass from '../ui/Glass';
import { Motion, Spacing, textStyles, useTheme } from '../../theme';
import { useTranslation } from '../../hooks/useTranslation';

// Room a screen leaves at the top of its scroll content for a floating bar.
export const TOP_BAR_HEIGHT = 56;

/**
 * AppTopBar — the bar across the top of Home and Learn: today's reading goal
 * (the sunset mark and streak, then the title that turns into today's
 * countdown), and the profile avatar. The goal's calendar drops down from it,
 * over whatever the screen shows below.
 *
 * Render it as the first child of the screen's content: the calendar layer is
 * placed against that parent, from the bar's bottom edge down. `action` is an
 * optional icon button shown just before the avatar (Home's screen scanner).
 *
 * With `scrollY` (an Animated value on the native driver) the bar floats: put
 * it after the scroll view instead. Its two glass buttons stay where they are
 * as the page goes under them, and the title and dots scroll away with it.
 */
export default function AppTopBar({ ownerId, user, onProfilePress, action = null, scrollY = null }) {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);

    // Re-read the goal each time the screen is shown; the calendar closes
    // when it's left.
    const [focusKey, setFocusKey] = useState(0);
    const [calendarOpen, setCalendarOpen] = useState(false);
    const [barHeight, setBarHeight] = useState(64);
    useFocusEffect(useCallback(() => {
        setFocusKey((value) => value + 1);
        return () => setCalendarOpen(false);
    }, []));
    // The goal's dots, title and calendar subscribe to the reading clock
    // themselves (HomeGoalCluster / HomeGoalCalendar): it ticks every second
    // while a book is read, and the screen must not re-render on each tick.
    const toggleCalendar = useCallback(() => setCalendarOpen((value) => !value), []);
    const closeCalendar = useCallback(() => setCalendarOpen(false), []);
    // Android's back button puts the calendar away first.
    useEffect(() => {
        if (!calendarOpen) return undefined;
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            setCalendarOpen(false);
            return true;
        });
        return () => subscription.remove();
    }, [calendarOpen]);

    const floating = Boolean(scrollY);
    const middleMotion = useMemo(() => (scrollY ? {
        opacity: scrollY.interpolate({ inputRange: [8, 40], outputRange: [1, 0], extrapolate: 'clamp' }),
        transform: [{
            // Follows the page both ways, its bounce at the top included.
            translateY: scrollY.interpolate({
                inputRange: [-400, 0, 120],
                outputRange: [400, 0, -120],
                extrapolateRight: 'clamp',
            }),
        }],
    } : null), [scrollY]);

    const bar = (
        <>
            <View
                pointerEvents="box-none"
                style={[styles.bar, floating && styles.barFloating]}
                onLayout={(event) => setBarHeight(event.nativeEvent.layout.height)}
            >
                <Glass>
                    <HomeGoalSun
                        ownerId={ownerId}
                        focusKey={focusKey}
                        open={calendarOpen}
                        onPress={toggleCalendar}
                        style={styles.sunButton}
                    />
                </Glass>
                <Animated.View pointerEvents="box-none" style={[styles.middle, middleMotion]}>
                    <HomeGoalCluster
                        ownerId={ownerId}
                        focusKey={focusKey}
                        calendarOpen={calendarOpen}
                        onToggleCalendar={toggleCalendar}
                        textStyle={styles.titleText}
                    />
                </Animated.View>
                {action}
                <Glass>
                    <TouchableOpacity
                        activeOpacity={Motion.pressedOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={t('tabs.profile')}
                        onPress={onProfilePress}
                        style={styles.iconButton}
                    >
                        <ProfileAvatar user={user} size={34} bare />
                    </TouchableOpacity>
                </Glass>
            </View>
            <View pointerEvents="box-none" style={[styles.calendarLayer, { top: barHeight }]}>
                <HomeGoalCalendar
                    ownerId={ownerId}
                    focusKey={focusKey}
                    open={calendarOpen}
                    onClose={closeCalendar}
                />
            </View>
        </>
    );

    return floating ? <View pointerEvents="box-none" style={styles.floating}>{bar}</View> : bar;
}

const createStyles = (colors) => StyleSheet.create({
    bar: {
        minHeight: TOP_BAR_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        // In line with the page below.
        paddingHorizontal: Spacing.screenHorizontalDense,
        paddingTop: Spacing.sm,
        backgroundColor: colors.bgPage,
        // Over Learn's sticky tabs (a scroll view gives those 10), which would
        // cut the buttons' shadows off in a line.
        zIndex: 11,
    },
    barFloating: {
        backgroundColor: 'transparent',
    },
    floating: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 20,
    },
    middle: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
    },
    sunButton: {
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconButton: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    titleText: {
        textAlign: 'center',
        ...textStyles.appTitle,
        color: colors.text,
    },
    calendarLayer: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 30,
        elevation: 30,
    },
});
