import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { fontFamilies } from '../../theme';
import useReduceMotion from '../../hooks/useReduceMotion';
import { MOTION } from '../ui/motion';

// A saved word that is due, as a row in the Learn list. Touching it shows the
// meaning; the same touch can carry on into a swipe that grades it: right =
// known (green), left = not known (red). The row then slides off and closes
// up, and only after that tells the list, which moves the word to its queue.
// A meaning shown and not acted on fades away again a few seconds after the
// finger lifts, so the list goes back to being a test.

// A drag has to be clearly sideways before the row takes it from the list.
const SWIPE_START_DISTANCE = 8;
// A quick flick counts as a full swipe: px/ms, measured over the last moments
// of the drag rather than at the instant the finger lifts (it slows as it
// leaves the glass, and Android often reports almost nothing there).
const FLING_VELOCITY = 0.3;
const FLING_MIN_DISTANCE = 24;
const FLING_WINDOW_MS = 120;
// How far a release is carried on at its speed when judging the line.
const FLING_PROJECTION_MS = 120;
// How long a shown meaning stays after the finger lifts, and its fade out.
const MEANING_HOLD_MS = 3000;
const MEANING_FADE_MS = 450;
const FLY_OUT_MS = 170;
const COLLAPSE_MS = 200;
// The strip behind the row is a wash of its colour, a shade deeper once
// letting go would grade the word; the row itself only takes a hint of it.
const STRIP_OPACITY = 0.12;
const STRIP_OPACITY_PAST = 0.2;
const ROW_TINT_OPACITY = 0.05;

// The drag's speed as it was let go: the fastest of its last moments in the
// direction it moved, unless it was being pulled back at the end.
export const flickVelocity = (samples, releaseVx, dx, now) => {
  const direction = Math.sign(dx);
  if (direction === 0) return 0;
  if (Math.sign(releaseVx) === -direction && Math.abs(releaseVx) > FLING_VELOCITY / 2) {
    return releaseVx;
  }
  const recent = (samples || [])
    .filter((sample) => now - sample.at <= FLING_WINDOW_MS)
    .map((sample) => sample.vx * direction);
  const fastest = Math.max(releaseVx * direction, ...recent);
  return fastest * direction;
};

// Whether a let-go row goes all the way: it is past the line, would carry
// past it at the speed it was moving, or was flicked.
export const isFullSwipe = (dx, vx, threshold) => {
  if (Math.abs(dx) >= threshold) return true;
  if (Math.sign(vx) !== Math.sign(dx)) return false;
  if (Math.abs(dx) + Math.abs(vx) * FLING_PROJECTION_MS >= threshold) return true;
  return Math.abs(vx) > FLING_VELOCITY && Math.abs(dx) > FLING_MIN_DISTANCE;
};

const SwipeWordRow = ({
  word,
  screenWidth,
  styles,
  colors,
  knownLabel,
  unknownLabel,
  // When the word comes back for each answer, shown behind the row as it is
  // dragged so the outcome is visible before letting go.
  knownHint = '',
  unknownHint = '',
  // How a word just taken back by Undo left: { status, height }. The row
  // opens up and slides back in from that side.
  returnFrom = null,
  // Rock the row once to show it can be swiped (first visit only).
  nudge = false,
  renderContent,
  onGrade,
  onOpen,
  onSwipeActive,
}) => {
  // Sideways offset of the row. Driven natively for the fly-out and the
  // spring back; set directly while the finger is down.
  const reduceMotion = useReduceMotion();
  const returnRef = useRef(returnFrom?.height > 0 && !reduceMotion ? returnFrom : null);
  const pan = useRef(new Animated.Value(
    returnRef.current ? (returnRef.current.status === 'good' ? screenWidth : -screenWidth) : 0
  )).current;
  // 0..1 as the row passes the line where letting go grades the word.
  const past = useRef(new Animated.Value(0)).current;
  const reveal = useRef(new Animated.Value(0)).current;
  const collapse = useRef(new Animated.Value(returnRef.current ? 0 : 1)).current;
  const heightRef = useRef(0);
  const gradedRef = useRef(false);
  const pastThresholdRef = useRef(false);
  const revealedRef = useRef(false);
  // Whether the meaning was already showing when the current touch began.
  const openOnPressRef = useRef(false);
  const hideTimerRef = useRef(null);
  // While the row is being dragged the meaning stays, whatever the press does.
  const draggingRef = useRef(false);
  // Recent sideways speeds of the drag ({ at, vx }), for a flick's speed.
  const recentVelocityRef = useRef([]);
  const [revealed, setRevealed] = useState(false);
  const [collapseHeight, setCollapseHeight] = useState(returnRef.current?.height ?? null);

  const threshold = Math.min(100, screenWidth * 0.24);

  const cancelHide = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const hideMeaning = useCallback(() => {
    hideTimerRef.current = null;
    if (gradedRef.current || !revealedRef.current) {
      return;
    }
    revealedRef.current = false;
    setRevealed(false);
    Animated.timing(reveal, {
      toValue: 0,
      duration: MEANING_FADE_MS,
      easing: Easing.inOut(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [reveal]);

  // Called when the finger lifts: the meaning stays a moment, then goes.
  const scheduleHide = useCallback(() => {
    cancelHide();
    if (gradedRef.current || !revealedRef.current || draggingRef.current) {
      return;
    }
    hideTimerRef.current = setTimeout(hideMeaning, MEANING_HOLD_MS);
  }, [cancelHide, hideMeaning]);

  useEffect(() => cancelHide, [cancelHide]);

  useEffect(() => {
    if (!returnRef.current) return undefined;
    const animation = Animated.parallel([
      Animated.timing(collapse, {
        toValue: 1, duration: COLLAPSE_MS, easing: MOTION.easing, useNativeDriver: false,
      }),
      Animated.timing(pan, {
        toValue: 0, duration: MOTION.standard + 60, easing: MOTION.easing, useNativeDriver: true,
      }),
    ]);
    animation.start(({ finished }) => {
      if (finished && !gradedRef.current) setCollapseHeight(null);
    });
    return () => animation.stop();
    // Once, as the row comes back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setPast = useCallback((value) => {
    Animated.timing(past, {
      toValue: value ? 1 : 0,
      duration: reduceMotion ? 0 : MOTION.quick,
      easing: MOTION.easing,
      useNativeDriver: true,
    }).start();
  }, [past, reduceMotion]);

  const showMeaning = useCallback(() => {
    cancelHide();
    if (gradedRef.current || revealedRef.current) {
      return;
    }
    revealedRef.current = true;
    setRevealed(true);
    Animated.timing(reveal, {
      toValue: 1,
      // Slow enough to read as the meaning surfacing, short enough that a
      // quick swipe is never left waiting on it.
      duration: 380,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [cancelHide, reveal]);

  const grade = useCallback((status, velocity = 0) => {
    if (gradedRef.current) {
      return;
    }
    gradedRef.current = true;
    cancelHide();
    onSwipeActive(false);
    setPast(true);
    const height = heightRef.current || returnRef.current?.height || 0;
    setCollapseHeight(height);
    const direction = status === 'good' ? 1 : -1;
    Animated.timing(pan, {
      toValue: direction * screenWidth,
      // A hard flick leaves faster than a slow drag past the line.
      duration: Math.abs(velocity) > 1.2 ? FLY_OUT_MS * 0.7 : FLY_OUT_MS,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start(() => {
      Animated.timing(collapse, {
        toValue: 0,
        duration: COLLAPSE_MS,
        easing: MOTION.easing,
        useNativeDriver: false,
      }).start(() => onGrade(word, status, height));
    });
  }, [cancelHide, collapse, onGrade, onSwipeActive, pan, screenWidth, setPast, word]);

  const springBack = useCallback(() => {
    draggingRef.current = false;
    onSwipeActive(false);
    if (pastThresholdRef.current) setPast(false);
    pastThresholdRef.current = false;
    Animated.spring(pan, {
      toValue: 0,
      bounciness: 0,
      speed: 20,
      useNativeDriver: true,
    }).start();
    scheduleHide();
  }, [onSwipeActive, pan, scheduleHide, setPast]);

  useEffect(() => {
    if (!nudge) {
      return undefined;
    }
    const step = (toValue) => Animated.timing(pan, {
      toValue,
      duration: 260,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    });
    const timer = setTimeout(() => {
      if (!gradedRef.current) {
        Animated.sequence([step(56), step(0), step(-56), step(0)]).start();
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [nudge, pan]);

  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, gesture) => (
      !gradedRef.current
      && Math.abs(gesture.dx) > SWIPE_START_DISTANCE
      && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5
    ),
    onPanResponderGrant: () => {
      pastThresholdRef.current = false;
      recentVelocityRef.current = [];
      draggingRef.current = true;
      showMeaning();
      onSwipeActive(true);
    },
    onPanResponderMove: (_, gesture) => {
      pan.setValue(gesture.dx);
      const now = Date.now();
      recentVelocityRef.current = recentVelocityRef.current
        .filter((sample) => now - sample.at <= FLING_WINDOW_MS)
        .concat({ at: now, vx: gesture.vx });
      const isPast = Math.abs(gesture.dx) >= threshold;
      if (isPast !== pastThresholdRef.current) {
        pastThresholdRef.current = isPast;
        setPast(isPast);
        if (isPast) {
          Haptics.selectionAsync().catch(() => {});
        }
      }
    },
    onPanResponderRelease: (_, gesture) => {
      const vx = flickVelocity(recentVelocityRef.current, gesture.vx, gesture.dx, Date.now());
      if (isFullSwipe(gesture.dx, vx, threshold)) {
        draggingRef.current = false;
        grade(gesture.dx > 0 ? 'good' : 'bad', vx);
        return;
      }
      springBack();
    },
    onPanResponderTerminate: springBack,
    onPanResponderTerminationRequest: () => false,
  }), [grade, onSwipeActive, pan, setPast, showMeaning, springBack, threshold]);

  // The row takes a hint of the colour as it moves, and the strip it uncovers
  // is a wash of it: red to the left (not known), green to the right (known).
  const side = (direction) => ({
    tint: pan.interpolate({
      inputRange: direction > 0 ? [0, threshold] : [-threshold, 0],
      outputRange: direction > 0 ? [0, ROW_TINT_OPACITY] : [ROW_TINT_OPACITY, 0],
      extrapolate: 'clamp',
    }),
    shown: pan.interpolate({
      inputRange: direction > 0 ? [0, 1] : [-1, 0],
      outputRange: direction > 0 ? [0, 1] : [1, 0],
      extrapolate: 'clamp',
    }),
    // The answer comes up with the drag rather than all at once.
    label: pan.interpolate({
      inputRange: direction > 0 ? [0, threshold * 0.6] : [-threshold * 0.6, 0],
      outputRange: direction > 0 ? [0, 1] : [1, 0],
      extrapolate: 'clamp',
    }),
  });
  const known = side(1);
  const unknown = side(-1);
  const stripOpacity = past.interpolate({
    inputRange: [0, 1],
    outputRange: [STRIP_OPACITY, STRIP_OPACITY_PAST],
  });
  const iconScale = past.interpolate({ inputRange: [0, 1], outputRange: [1, 1.2] });

  return (
    <Animated.View
      style={[
        styles.rowOuter,
        collapseHeight != null && {
          height: collapse.interpolate({ inputRange: [0, 1], outputRange: [0, collapseHeight] }),
        },
      ]}
      onLayout={(event) => {
        if (collapseHeight == null) {
          heightRef.current = event.nativeEvent.layout.height;
        }
      }}
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.backdrop, styles.backdropUnknown, { opacity: unknown.shown }]}
      >
        <Animated.View style={[styles.tint, { backgroundColor: colors.danger, opacity: stripOpacity }]} />
        <Animated.View style={[styles.backdropContent, { opacity: unknown.label }]}>
          {unknownHint ? <Text style={[styles.backdropText, { color: colors.danger }]}>{unknownHint}</Text> : null}
          <Animated.View style={{ transform: [{ scale: iconScale }] }}>
            <Feather name="x" size={20} color={colors.danger} />
          </Animated.View>
        </Animated.View>
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[styles.backdrop, styles.backdropKnown, { opacity: known.shown }]}
      >
        <Animated.View style={[styles.tint, { backgroundColor: colors.known, opacity: stripOpacity }]} />
        <Animated.View style={[styles.backdropContent, { opacity: known.label }]}>
          <Animated.View style={{ transform: [{ scale: iconScale }] }}>
            <Feather name="check" size={20} color={colors.known} />
          </Animated.View>
          {knownHint ? <Text style={[styles.backdropText, { color: colors.known }]}>{knownHint}</Text> : null}
        </Animated.View>
      </Animated.View>

      <Animated.View
        style={[styles.row, { backgroundColor: colors.bgPage, transform: [{ translateX: pan }] }]}
        {...panResponder.panHandlers}
      >
        <Animated.View
          pointerEvents="none"
          style={[styles.tint, { backgroundColor: colors.danger, opacity: unknown.tint }]}
        />
        <Animated.View
          pointerEvents="none"
          style={[styles.tint, { backgroundColor: colors.known, opacity: known.tint }]}
        />
        {/* The row's look belongs to the list. It gets the press handlers
            and the meaning's opacity: the meaning shows the moment the finger
            lands, so the same touch can carry straight on into the swipe. A
            tap on a row whose meaning is already showing opens the word. */}
        {renderContent(word, {
          reveal,
          revealed,
          pressableProps: {
            onPressIn: () => {
              openOnPressRef.current = revealedRef.current;
              showMeaning();
            },
            onPressOut: scheduleHide,
            onPress: () => {
              if (openOnPressRef.current && !gradedRef.current) {
                onOpen?.(word);
              }
            },
            accessibilityRole: 'button',
            accessibilityActions: [
              { name: 'known', label: knownLabel },
              { name: 'unknown', label: unknownLabel },
            ],
            onAccessibilityAction: (event) => {
              grade(event.nativeEvent.actionName === 'known' ? 'good' : 'bad');
            },
          },
        })}
      </Animated.View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  rowOuter: {
    overflow: 'hidden',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  // A row dragged left uncovers its right edge, and the other way round.
  backdropUnknown: {
    alignItems: 'flex-end',
  },
  backdropKnown: {
    alignItems: 'flex-start',
  },
  backdropContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backdropText: {
    fontFamily: fontFamilies.sansSemiBold,
    fontSize: 14,
    lineHeight: 20,
  },
  row: {},
  tint: {
    ...StyleSheet.absoluteFillObject,
  },
});

const MemoRow = React.memo((props) => <SwipeWordRow {...props} styles={styles} />);

export default MemoRow;
