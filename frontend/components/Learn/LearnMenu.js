import React, { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { useTranslation } from '../../hooks/useTranslation';
import { fontFamilies, useTheme } from '../../theme';

// The ⋮ menu beside Learn's tabs: what is used now and then, kept out of the
// way. Hiding the word on the one-at-a-time cards (dictation), and a
// worksheet of the tab's words to print or save as a PDF.

const LearnMenu = ({ visible, top, hideWords, onToggleHideWords, onWorksheet, onClose }) => {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const rows = [
    {
      key: 'hide',
      icon: hideWords ? 'eye-off' : 'eye',
      label: t('learn.menuHideWords'),
      hint: t('learn.menuHideWordsHint'),
      checked: hideWords,
      onPress: () => {
        onToggleHideWords();
        onClose();
      },
    },
    {
      key: 'worksheet',
      icon: 'printer',
      label: t('learn.menuWorksheet'),
      onPress: onWorksheet,
    },
  ];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('common.close')}>
        <View style={[styles.menu, { top }]} accessibilityRole="menu">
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
      </Pressable>
    </Modal>
  );
};

const createStyles = (colors) => StyleSheet.create({
  backdrop: {
    flex: 1,
  },
  menu: {
    position: 'absolute',
    right: 12,
    width: 260,
    borderRadius: 14,
    paddingVertical: 4,
    backgroundColor: colors.surfaceElevated ?? colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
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
