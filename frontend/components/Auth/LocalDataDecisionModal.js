import React, { useMemo } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { fontFamilies, radii, spacing, textStyles, useTheme } from '../../theme';
import { useTranslation } from '../../hooks/useTranslation';
import { showDialog } from '../../services/dialog';
import LoadingDots from '../shared/LoadingDots';
import CardModal from '../ui/CardModal';
import Fold from '../ui/Fold';

// These choices erase this device's offline data, which can't be undone, so
// they ask for a second confirmation.
const DISCARD_CONFIRM = {
  titleKey: 'localData.confirmDiscardTitle',
  bodyKey: 'localData.confirmDiscardBody',
};
const START_FRESH_CONFIRM = {
  titleKey: 'localData.confirmStartFreshTitle',
  bodyKey: 'localData.confirmStartFreshBody',
};

const DECISION_CONTENT = {
  'legacy-signed-in': {
    titleKey: 'localData.legacyTitle',
    bodyKey: 'localData.legacyBody',
    actions: [
      { action: 'import-to-account', labelKey: 'localData.importAccount', tone: 'primary' },
      { action: 'keep-as-guest', labelKey: 'localData.keepGuest', tone: 'secondary' },
      { action: 'discard', labelKey: 'localData.discard', tone: 'danger', confirm: DISCARD_CONFIRM },
    ],
  },
  'guest-signup-empty-remote': {
    titleKey: 'localData.saveProgressTitle',
    bodyKey: 'localData.saveProgressBody',
    actions: [
      { action: 'save-progress', labelKey: 'localData.saveProgress', tone: 'primary' },
      { action: 'start-fresh', labelKey: 'localData.startFresh', tone: 'secondary', confirm: START_FRESH_CONFIRM },
    ],
  },
  'guest-login-existing-remote': {
    titleKey: 'localData.offlineFoundTitle',
    bodyKey: 'localData.offlineFoundBody',
    actions: [
      { action: 'merge', labelKey: 'localData.merge', tone: 'primary' },
      { action: 'discard', labelKey: 'localData.discard', tone: 'danger', confirm: DISCARD_CONFIRM },
    ],
  },
};

const getContent = (decision) => (
  DECISION_CONTENT[decision?.type] ?? {
    titleKey: 'localData.reviewTitle',
    bodyKey: 'localData.reviewBody',
    actions: [],
  }
);

const LocalDataDecisionModal = ({
  decision,
  user,
  onResolve,
  onCancel,
  busy = false,
}) => {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const visible = Boolean(decision);
  const content = getContent(decision);
  const email = user?.email || user?.user_metadata?.email || '';

  const handleAction = (item) => {
    if (!item.confirm) {
      onResolve?.(item.action);
      return;
    }
    showDialog({
      title: t(item.confirm.titleKey),
      body: t(item.confirm.bodyKey),
      cancelLabel: t('common.cancel'),
      confirmLabel: t(item.labelKey),
      destructive: true,
      onConfirm: () => onResolve?.(item.action),
    });
  };

  return (
    // It has to be answered: only the back button may put it off. It is asked
    // as the sign-in window closes, and iOS can't open a Modal while another is
    // closing, so it is drawn in place there.
    <CardModal
      visible={visible}
      inline={Platform.OS === 'ios'}
      dismissable={false}
      onBack={() => {
        if (!busy) {
          onCancel?.();
        }
      }}
      colors={colors}
    >
      <Text style={styles.title}>{t(content.titleKey)}</Text>
      {email ? <Text style={styles.account}>{email}</Text> : null}
      <Text style={styles.body}>{t(content.bodyKey)}</Text>

      <View style={styles.actions}>
        {content.actions.map((item) => (
          <Pressable
            key={item.action}
            disabled={busy}
            onPress={() => handleAction(item)}
            style={({ pressed }) => [
              styles.button,
              item.tone === 'primary' && styles.primaryButton,
              item.tone === 'danger' && styles.dangerButton,
              item.tone === 'secondary' && styles.secondaryButton,
              pressed && !busy && styles.pressed,
              busy && styles.disabled,
            ]}
          >
            <Text
              style={[
                styles.buttonText,
                item.tone === 'primary' && styles.primaryButtonText,
                item.tone === 'danger' && styles.dangerButtonText,
              ]}
            >
              {t(item.labelKey)}
            </Text>
          </Pressable>
        ))}
      </View>

      <Fold open={busy}>
        <View style={styles.busyRow}>
          <LoadingDots size={5} gap={4} color={colors.textMuted} />
          <Text style={styles.busyText}>{t('localData.resolving')}</Text>
        </View>
      </Fold>
    </CardModal>
  );
};

const createStyles = (colors) => StyleSheet.create({
  title: {
    fontFamily: fontFamilies.displaySemiBold,
    fontSize: 23,
    lineHeight: 28,
    color: colors.text,
  },
  account: {
    ...textStyles.caption,
    color: colors.textMuted,
  },
  body: {
    ...textStyles.body,
    color: colors.textMuted,
    lineHeight: 22,
  },
  actions: {
    gap: spacing.sm,
  },
  button: {
    minHeight: 46,
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  primaryButton: {
    backgroundColor: colors.inkSlate,
    borderColor: colors.inkSlate,
  },
  secondaryButton: {
    backgroundColor: colors.surfaceMuted,
  },
  dangerButton: {
    backgroundColor: colors.surface,
    borderColor: colors.borderStrong,
  },
  buttonText: {
    ...textStyles.label,
    color: colors.text,
  },
  primaryButtonText: {
    color: colors.white,
  },
  dangerButtonText: {
    color: colors.danger,
  },
  pressed: {
    opacity: 0.82,
  },
  disabled: {
    opacity: 0.6,
  },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  busyText: {
    ...textStyles.caption,
    color: colors.textMuted,
  },
});

export default LocalDataDecisionModal;
