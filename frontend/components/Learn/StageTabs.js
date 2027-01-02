import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import useReduceMotion from '../../hooks/useReduceMotion';
import { fontFamilies, useTheme } from '../../theme';
import { MOTION } from '../ui/motion';

const HEIGHT = 46;
const INSET = 3;

/**
 * StageTabs — Today / Learning / Long-term, at the top of Learn: a track with
 * a chip that slides along it, the larger sister of Home's switch (components/Home/HeroSwitch.js).
 *
 * `tabs` is [{ key, label, count, weight }]; `weight` is a tab's share of the
 * width (default 1). `pulse` ({ key, nonce }) makes that tab's label swell
 * once: a swiped word landed there.
 */
const StageTabs = ({ tabs, value, onChange, pulse = null, style }) => {
  const { colors } = useTheme();
  const [trackWidth, setTrackWidth] = useState(0);
  const reduceMotion = useReduceMotion();
  const activeIndex = Math.max(0, tabs.findIndex((tab) => tab.key === value));
  const position = useRef(new Animated.Value(activeIndex)).current;
  const pulseScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.timing(position, {
      toValue: activeIndex,
      duration: reduceMotion ? 0 : MOTION.standard,
      easing: MOTION.easing,
      // Width changes between tabs, which the native driver cannot animate.
      useNativeDriver: false,
    }).start();
  }, [activeIndex, position, reduceMotion]);

  useEffect(() => {
    if (!pulse?.nonce || reduceMotion) {
      return;
    }
    pulseScale.setValue(1.1);
    Animated.timing(pulseScale, {
      toValue: 1,
      duration: MOTION.slow,
      easing: MOTION.easing,
      useNativeDriver: true,
    }).start();
    // Only a new word landing sets it off.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulse?.nonce, pulseScale]);

  const totalWeight = tabs.reduce((sum, tab) => sum + (tab.weight ?? 1), 0);
  const innerWidth = Math.max(0, trackWidth - INSET * 2);
  const widths = tabs.map((tab) => (innerWidth * (tab.weight ?? 1)) / totalWeight);
  const offsets = widths.map((_, index) => widths.slice(0, index).reduce((sum, width) => sum + width, 0));
  const indexes = tabs.map((_, index) => index);
  const count = (tab) => (tab.count
    ? <Text style={{ color: colors.textTertiary }}>{` ${tab.count}`}</Text>
    : null);

  return (
    <View
      accessibilityRole="tablist"
      style={[styles.track, { backgroundColor: colors.surfaceMuted }, style]}
      onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
    >
      {innerWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.chip, {
            backgroundColor: colors.segmentChip,
            width: position.interpolate({ inputRange: indexes, outputRange: widths }),
            left: position.interpolate({
              inputRange: indexes,
              outputRange: offsets.map((offset) => offset + INSET),
            }),
          }]}
        />
      ) : null}
      {tabs.map((tab) => (
        <TouchableOpacity
          key={tab.key}
          onPress={() => onChange(tab.key)}
          activeOpacity={0.7}
          style={[styles.tab, { flex: tab.weight ?? 1 }]}
          accessibilityRole="tab"
          accessibilityLabel={[tab.label, tab.count].filter(Boolean).join(' ')}
          accessibilityState={{ selected: tab.key === value }}
        >
          <Animated.Text
            numberOfLines={1}
            style={[
              styles.label,
              { color: colors.textSecondary },
              tab.key === value && [styles.labelActive, { color: colors.text }],
              pulse?.key === tab.key && { transform: [{ scale: pulseScale }] },
            ]}
          >
            {tab.label}
            {count(tab)}
          </Animated.Text>
        </TouchableOpacity>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    height: HEIGHT,
    padding: INSET,
    borderRadius: HEIGHT / 2,
  },
  chip: {
    position: 'absolute',
    top: INSET,
    bottom: INSET,
    borderRadius: HEIGHT / 2 - INSET,
  },
  tab: {
    height: HEIGHT - INSET * 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  label: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 15,
    lineHeight: 20,
  },
  labelActive: {
    fontFamily: fontFamilies.sansSemiBold,
  },
});

export default StageTabs;
