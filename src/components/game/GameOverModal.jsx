import React, { memo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  COLORS,
  FONT_FAMILIES,
  RADII,
  SHADOWS,
  SPACING,
} from '../../theme/tokens';
import Button from '../common/Button';

function formatNumber(n) {
  const val = Math.round(Number(n) || 0);
  return val.toLocaleString('en-US');
}

const GameOverModal = memo(function GameOverModal({
  visible = false,
  summary = null,
  currentLevel = 1,
  isSandbox = false,
  isBusy = false,
  onRestartSameSeed = null,
  onRestartNewSeed = null,
  onReturnToSandbox = null,
  onMainMenu = null,
}) {
  const insets = useSafeAreaInsets();

  if (!visible) {
    return null;
  }

  const level = summary?.currentLevel ?? currentLevel ?? 1;
  const objectivesEnabled = summary?.objectivesEnabled !== false;
  const keysCollected = Number(summary?.keysCollected) || 0;
  const totalKeys = Number(summary?.totalKeys) || 0;
  const shardsCollected = Number(summary?.shardsCollected) || 0;
  const totalShards = Number(summary?.totalShards) || 0;
  const cumulativeScore = Number(summary?.cumulativeScore) || 0;

  const showSandboxConfig = Boolean(
    isSandbox && typeof onReturnToSandbox === 'function'
  );

  const rows = [
    ...(objectivesEnabled
      ? [
          {
            label: 'Keycards Collected',
            value: `${keysCollected}/${totalKeys}`,
          },
        ]
      : []),
    {
      label: 'Soul Shards',
      value: `${shardsCollected}/${totalShards}`,
    },
  ];

  return (
    <View
      collapsable={false}
      pointerEvents="auto"
      accessibilityViewIsModal
      accessibilityLabel="Game Over"
      style={[
        styles.backdrop,
        {
          paddingTop: Math.max(SPACING[3], insets.top + SPACING[2]),
          paddingBottom: Math.max(SPACING[3], insets.bottom + SPACING[2]),
          paddingLeft: Math.max(SPACING[4], insets.left + SPACING[2]),
          paddingRight: Math.max(SPACING[4], insets.right + SPACING[2]),
        },
      ]}
      testID="gameplay-game-over-modal"
    >
      <View style={styles.card}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          bounces={false}
          overScrollMode="never"
        >
          <View style={styles.header}>
            <Text
              style={styles.eyebrow}
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
            >
              SIGNAL LOST
            </Text>
            <Text
              style={styles.title}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              maxFontSizeMultiplier={1.3}
            >
              YOU DIED
            </Text>
            <Text
              style={styles.subtitle}
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
            >
              {isSandbox ? `LEVEL ${level} · SANDBOX` : `LEVEL ${level}`}
            </Text>
          </View>

          <View style={styles.summaryBox}>
            {rows.map((row) => (
              <View key={row.label} style={styles.summaryRow}>
                <Text
                  style={styles.summaryLabel}
                  maxFontSizeMultiplier={1.35}
                >
                  {row.label}
                </Text>
                <Text
                  style={styles.summaryValue}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.3}
                >
                  {row.value}
                </Text>
              </View>
            ))}

            <View style={styles.divider} />

            <View style={styles.summaryRow}>
              <Text style={styles.totalLabel} maxFontSizeMultiplier={1.3}>
                CUMULATIVE SCORE
              </Text>
              <Text
                style={styles.totalValue}
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
              >
                {formatNumber(cumulativeScore)}
              </Text>
            </View>
          </View>

          <View style={styles.actions}>
            {typeof onRestartSameSeed === 'function' ? (
              <Button
                variant="primary"
                size="md"
                disabled={isBusy}
                onPress={onRestartSameSeed}
                testID="gameover-restart-same-seed-btn"
              >
                Restart (Same Seed)
              </Button>
            ) : null}

            {typeof onRestartNewSeed === 'function' ? (
              <Button
                variant="secondary"
                size="md"
                disabled={isBusy}
                onPress={onRestartNewSeed}
                testID="gameover-restart-new-seed-btn"
              >
                Restart (New Seed)
              </Button>
            ) : null}

            {showSandboxConfig ? (
              <Button
                variant="secondary"
                size="md"
                disabled={isBusy}
                onPress={onReturnToSandbox}
                testID="gameover-sandbox-config-btn"
              >
                Sandbox Config
              </Button>
            ) : null}

            {typeof onMainMenu === 'function' ? (
              <Button
                variant="ghost"
                size="md"
                disabled={isBusy}
                onPress={onMainMenu}
                testID="gameover-main-menu-btn"
              >
                Main Menu
              </Button>
            ) : null}
          </View>
        </ScrollView>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 42,
    backgroundColor: COLORS.backdrop,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '94%',
    borderRadius: RADII.lg,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.danger,
    ...SHADOWS.elevated,
  },
  scrollContent: {
    padding: SPACING[5],
    gap: SPACING[4],
  },
  header: {
    alignItems: 'center',
    gap: 4,
  },
  eyebrow: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 12,
    letterSpacing: 1.8,
    color: COLORS.dangerHover,
    includeFontPadding: false,
  },
  title: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontSize: 24,
    letterSpacing: 1.8,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: FONT_FAMILIES.mono.medium,
    fontSize: 12,
    letterSpacing: 1.2,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  summaryBox: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    gap: 6,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING[3],
  },
  summaryLabel: {
    flexShrink: 1,
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  summaryValue: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.borderStone,
    marginVertical: 2,
  },
  totalLabel: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 12,
    letterSpacing: 0.9,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  totalValue: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 15,
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: SPACING[2],
  },
});

export default GameOverModal;
