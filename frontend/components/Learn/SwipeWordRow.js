import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { fontFamilies } from '../../theme';

// A saved word that is due, as a row in the Learn list. Touching it shows the
// meaning; the same touch can carry on into a swipe that grades it: right =
// known (green), left = not known (red). The row then slides off and closes
// up, and only after that tells the list, which moves the word to its queue.
// A meaning shown and not acted on fades away again a few seconds after the
// finger lifts, so the list goes back to being a test.

const KNOWN_GREEN = '#2e8b57';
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
const COLLAPSE_MS = 150;
// The row itself only washes with the colour, so the word stays readable.
const ROW_TINT_OPACITY = 0.3;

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
  // Rock the row once to show it can be swiped (first visit only).
  nudge = false,
  renderContent,
  onGrade,
  onOpen,
  onSwipeActive,
}) => {
  // Sideways offset of the row. Driven natively for the fly-out and the
  // spring back; set directly while the finger is down.
  const pan = useRef(new Animated.Value(0)).current;
  const reveal = useRef(new Animated.Value(0)).current;
  const collapse = useRef(new Animated.Value(1)).current;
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
  const [collapseHeight, setCollapseHeight] = useState(null);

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
    setCollapseHeight(heightRef.current);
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
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }).start(() => onGrade(word, status));
    });
  }, [cancelHide, collapse, onGrade, onSwipeActive, pan, screenWidth, word]);

  const springBack = useCallback(() => {
    draggingRef.current = false;
    onSwipeActive(false);
    pastThresholdRef.current = false;
    Animated.spring(pan, {
      toValue: 0,
      bounciness: 4,
      speed: 20,
      useNativeDriver: true,
    }).start();
    scheduleHide();
  }, [onSwipeActive, pan, scheduleHide]);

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
      const past = Math.abs(gesture.dx) >= threshold;
      if (past !== pastThresholdRef.current) {
        pastThresholdRef.current = past;
        if (past) {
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
  }), [grade, onSwipeActive, pan, showMeaning, springBack, threshold]);

  // The row tints as it moves, and the strip it uncovers behind it is the
  // full colour: red to the left (not known), green to the right (known).
  const unknownTint = pan.interpolate({
    inputRange: [-threshold, 0],
    outputRange: [ROW_TINT_OPACITY, 0],
    extrapolate: 'clamp',
  });
  const knownTint = pan.interpolate({
    inputRange: [0, threshold],
    outputRange: [0, ROW_TINT_OPACITY],
    extrapolate: 'clamp',
  });
  const unknownBackdrop = pan.interpolate({
    inputRange: [-1, 0],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const knownBackdrop = pan.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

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
        style={[styles.backdrop, styles.backdropUnknown, { backgroundColor: colors.danger, opacity: unknownBackdrop }]}
      >
        <View style={styles.backdropContent}>
          {unknownHint ? <Text style={styles.backdropText}>{unknownHint}</Text> : null}
          <Feather name="x" size={20} color="#ffffff" />
        </View>
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[styles.backdrop, styles.backdropKnown, { opacity: knownBackdrop }]}
      >
        <View style={styles.backdropContent}>
          <Feather name="check" size={20} color="#ffffff" />
          {knownHint ? <Text style={styles.backdropText}>{knownHint}</Text> : null}
        </View>
      </Animated.View>

      <Animated.View
        style={[styles.row, { backgroundColor: colors.bgPage, transform: [{ translateX: pan }] }]}
        {...panResponder.panHandlers}
      >
        <Animated.View
          pointerEvents="none"
          style={[styles.tint, { backgroundColor: colors.danger, opacity: unknownTint }]}
        />
        <Animated.View
          pointerEvents="none"
          style={[styles.tint, styles.tintKnown, { opacity: knownTint }]}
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
    backgroundColor: KNOWN_GREEN,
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
    color: '#ffffff',
  },
  row: {},
  tint: {
    ...StyleSheet.absoluteFillObject,
  },
  tintKnown: {
    backgroundColor: KNOWN_GREEN,
  },
});

const MemoRow = React.memo((props) => <SwipeWordRow {...props} styles={styles} />);

export default MemoRow;
