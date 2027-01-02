import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { HomeGoalCalendar, HomeGoalCluster, HomeGoalSun } from '../Goal/HomeGoalBar';
import ProfileAvatar from './ProfileAvatar';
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
 * Render it as the first child of the screen's content, and a TopBarCalendar
 * after that content, given here as `calendarRef`. `action` is an optional icon button shown just before
 * the avatar (Home's screen scanner).
 *
 * With `scrollY` (an Animated value on the native driver) the bar floats: put
 * it after the content instead. Its two buttons stay where they are
 * as the page goes under them, and the title and dots scroll away with it.
 */
export default function AppTopBar({ ownerId, user, onProfilePress, calendarRef, action = null, scrollY = null }) {
    const { colors } = useTheme();
    const { t } = useTranslation();
    const styles = useMemo(() => createStyles(colors), [colors]);

    // Re-read the goal each time the screen is shown; the calendar closes
    // when it's left.
    const [focusKey, setFocusKey] = useState(0);
    const [calendarOpen, setCalendarOpen] = useState(false);
    const barRef = useRef(null);
    useFocusEffect(useCallback(() => {
        setFocusKey((value) => value + 1);
        return () => setCalendarOpen(false);
    }, []));
    // The goal's dots, title and calendar subscribe to the reading clock
    // themselves (HomeGoalCluster / HomeGoalCalendar): it ticks every second
    // while a book is read, and the screen must not re-render on each tick.
    const toggleCalendar = useCallback(() => setCalendarOpen((value) => !value), []);
    const closeCalendar = useCallback(() => setCalendarOpen(false), []);
    useEffect(() => {
        calendarRef?.current?.show({ ownerId, focusKey, open: calendarOpen, onClose: closeCalendar, barRef });
    }, [calendarRef, ownerId, focusKey, calendarOpen, closeCalendar]);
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

    return (
        <View
            ref={barRef}
            collapsable={false}
            pointerEvents="box-none"
            style={[styles.bar, floating && styles.barFloating]}
        >
            <View style={styles.flatButton}>
                <HomeGoalSun
                    ownerId={ownerId}
                    focusKey={focusKey}
                    open={calendarOpen}
                    onPress={toggleCalendar}
                    style={styles.sunButton}
                />
            </View>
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
            <View style={styles.flatButton}>
                <TouchableOpacity
                    activeOpacity={Motion.pressedOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={t('tabs.profile')}
                    onPress={onProfilePress}
                    style={styles.iconButton}
                >
                    <ProfileAvatar user={user} size={34} bare />
                </TouchableOpacity>
            </View>
        </View>
    );
}

/**
 * TopBarCalendar — the goal's calendar, from the bottom edge of the AppTopBar
 * that shows it (wherever the page is scrolled to) down. It covers the page
 * below, which stays put until the calendar is closed.
 */
export const TopBarCalendar = forwardRef((_props, ref) => {
    const layerRef = useRef(null);
    const [shown, setShown] = useState(null);
    const [top, setTop] = useState(TOP_BAR_HEIGHT);
    useImperativeHandle(ref, () => ({
        show: ({ barRef, ...next }) => {
            if (!next.open) {
                setShown(next);
                return;
            }
            const layer = layerRef.current;
            const bar = barRef.current;
            if (!layer?.measureInWindow || !bar?.measureInWindow) {
                setShown(next);
                return;
            }
            layer.measureInWindow((_x, layerY) => {
                bar.measureInWindow((_barX, barY, _width, height) => {
                    if (Number.isFinite(barY - layerY) && height > 0) setTop(Math.max(0, barY - layerY + height));
                    setShown(next);
                });
            });
        },
    }), []);

    return (
        <View ref={layerRef} collapsable={false} pointerEvents="box-none" style={layerStyles.screen}>
            <View pointerEvents="box-none" style={[layerStyles.calendar, { top }]}>
                {shown ? (
                    <HomeGoalCalendar
                        ownerId={shown.ownerId}
                        focusKey={shown.focusKey}
                        open={shown.open}
                        onClose={shown.onClose}
                    />
                ) : null}
            </View>
        </View>
    );
});

const layerStyles = StyleSheet.create({
    screen: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 30,
    },
    calendar: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
    },
});

const createStyles = (colors) => StyleSheet.create({
    bar: {
        minHeight: TOP_BAR_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        // In line with the page below.
        paddingHorizontal: Spacing.screenHorizontalDense,
        paddingTop: Spacing.sm,
        backgroundColor: colors.bgPage,
    },
    barFloating: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        backgroundColor: 'transparent',
        zIndex: 20,
    },
    middle: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
    },
    // Flat: its own ground, for when the page goes under it, and no shadow.
    flatButton: {
        borderRadius: 22,
        backgroundColor: colors.surfaceMuted,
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
});
