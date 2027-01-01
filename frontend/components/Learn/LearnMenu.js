import React, { useMemo } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import usePresence from '../../hooks/usePresence';
import useReduceMotion from '../../hooks/useReduceMotion';
import { useTranslation } from '../../hooks/useTranslation';
import { fontFamilies, useTheme } from '../../theme';
import Glass from '../ui/Glass';
import { MOTION } from '../ui/motion';

// The ⋮ menu beside Learn's tabs: what is used now and then, kept out of the
// way. For now, a worksheet of the tab's words to print or save as a PDF.
// It grows out of its button and is drawn over the screen rather than in a
// Modal, so the worksheet can open while it closes.

const RADIUS = 22;

const LearnMenu = ({ visible, top, onWorksheet, onClose }) => {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const reduceMotion = useReduceMotion();
  const { mounted, progress } = usePresence(visible, {
    duration: MOTION.standard - 60,
    easing: MOTION.easing,
    reduceMotion,
  });
  if (!mounted) return null;

  const rows = [
    {
      key: 'worksheet',
      icon: 'printer',
      label: t('learn.menuWorksheet'),
      onPress: onWorksheet,
    },
  ];

  return (
    <View
      style={styles.layer}
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('common.close')} />
      <Animated.View
        accessibilityRole="menu"
        style={[
          styles.menu,
          {
            top,
            opacity: progress,
            transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }],
          },
        ]}
      >
        <Glass tone="panel" radius={RADIUS}>
        <View style={styles.rows}>
        {rows.map((row, index) => (
          <Pressable
            key={row.key}
            accessibilityRole="menuitem"
            accessibilityState={row.checked === undefined ? undefined : { checked: row.checked }}
            onPress={row.onPress}
            style={({ pressed }) => [
              styles.row,
              index > 0 && styles.rowDivided,
              pressed && styles.rowPressed,
            ]}
          >
            <Feather name={row.icon} size={18} color={colors.text} />
            <View style={styles.rowText}>
              <Text style={styles.label}>{row.label}</Text>
              {row.hint ? <Text style={styles.hint}>{row.hint}</Text> : null}
            </View>
            {row.checked ? <Feather name="check" size={18} color={colors.text} /> : null}
          </Pressable>
        ))}
        </View>
        </Glass>
      </Animated.View>
    </View>
  );
};

const createStyles = (colors) => StyleSheet.create({
  layer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 40,
    elevation: 12,
  },
  backdrop: {
    flex: 1,
  },
  menu: {
    position: 'absolute',
    transformOrigin: 'top right',
    right: 12,
    width: 260,
  },
  rows: {
    borderRadius: RADIUS,
    overflow: 'hidden',
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  rowDivided: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
  },
  rowPressed: {
    backgroundColor: colors.surfaceMuted ?? colors.surface,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontFamily: fontFamilies.sansMedium,
    fontSize: 15,
    color: colors.text,
  },
  hint: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 12,
    lineHeight: 16,
    color: colors.textMuted,
  },
});

export default LearnMenu;
