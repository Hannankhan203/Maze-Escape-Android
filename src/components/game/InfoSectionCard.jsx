import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

/**
 * Shared dark industrial section card used by HowToPlayView and AboutView.
 * Matches the recessed surface, amber uppercase mono headings, and readable
 * body typography established by SettingsView and SaveLoadView.
 */
export default function InfoSectionCard({
  title,
  statusLabel = '',
  statusTone = 'pending',
  compact = false,
  testID,
  children,
}) {
  const isAvailable = statusTone === 'available';
  const isPartial = statusTone === 'partial';

  return (
    <View
      style={[styles.card, compact && styles.cardCompact]}
      testID={testID}
    >
      <View style={styles.headerRow}>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        {statusLabel ? (
          <View
            style={[
              styles.badge,
              isAvailable
                ? styles.badgeAvailable
                : isPartial
                  ? styles.badgePartial
                  : styles.badgePending,
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                isAvailable
                  ? styles.badgeTextAvailable
                  : isPartial
                    ? styles.badgeTextPartial
                    : styles.badgeTextPending,
              ]}
            >
              {statusLabel}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.bodyStack}>{children}</View>
    </View>
  );
}

export function InfoParagraph({ children, compact = false }) {
  return (
    <Text style={[styles.body, compact && styles.bodyCompact]}>{children}</Text>
  );
}

export function InfoStrong({ children }) {
  return <Text style={styles.strong}>{children}</Text>;
}

export function InfoStatusNote({ label = 'Android Status', children }) {
  return (
    <View style={styles.noteBox}>
      <Text style={styles.noteLabel}>{label}</Text>
      <Text style={styles.noteText}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.md,
    padding: SPACING[4],
    gap: SPACING[2],
  },
  cardCompact: {
    padding: SPACING[3],
    gap: 7,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  title: {
    flexShrink: 1,
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: Math.round(TYPOGRAPHY.sizes.xs * TYPOGRAPHY.lineHeights.snug),
    letterSpacing: 0.85,
    textTransform: 'uppercase',
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  badge: {
    flexShrink: 0,
    paddingVertical: 2,
    paddingHorizontal: 7,
    borderRadius: RADII.xs,
    borderWidth: 1,
  },
  badgeAvailable: {
    backgroundColor: COLORS.successBg,
    borderColor: COLORS.successBorder,
  },
  badgePartial: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warningBorder,
  },
  badgePending: {
    backgroundColor: COLORS.bgChamber,
    borderColor: COLORS.borderStone,
  },
  badgeText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 10,
    letterSpacing: 0.45,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  badgeTextAvailable: {
    color: COLORS.successText,
  },
  badgeTextPartial: {
    color: COLORS.warningText,
  },
  badgeTextPending: {
    color: COLORS.textMuted,
  },
  bodyStack: {
    gap: SPACING[2],
  },
  body: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontWeight: FONT_WEIGHTS.regular,
    fontSize: TYPOGRAPHY.sizes.sm,
    lineHeight: Math.round(TYPOGRAPHY.sizes.sm * TYPOGRAPHY.lineHeights.normal),
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  bodyCompact: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  strong: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    color: COLORS.textPrimary,
  },
  noteBox: {
    marginTop: 2,
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.player,
    gap: 3,
  },
  noteLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 10.5,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: COLORS.player,
    includeFontPadding: false,
  },
  noteText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontWeight: FONT_WEIGHTS.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
});
