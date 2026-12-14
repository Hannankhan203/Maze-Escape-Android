import React, { memo, useCallback, useEffect, useRef } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  COLLECTIBLE_CONFIG,
  COLLECTIBLE_DEFINITIONS,
  COLLECTIBLE_TYPES,
  HOTKEY_COLLECTIBLE_ORDER,
} from '../../game/mechanics/collectiblesConfig';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SHADOWS,
  SPACING,
} from '../../theme/tokens';
import Button from '../common/Button';

function formatSecondsCompact(ms) {
  const safe = Math.max(0, Number(ms) || 0);
  const sec = safe / 1000;
  return sec >= 10 ? `${Math.ceil(sec)}s` : `${sec.toFixed(1)}s`;
}

function formatDurationClock(ms) {
  const safeMs = Math.max(0, Math.round(Number(ms) || 0));
  const totalTenths = Math.floor(safeMs / 100);
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return `${mm}:${ss}.${tenths}`;
}

function formatNumber(n) {
  const val = Math.round(Number(n) || 0);
  return val.toLocaleString('en-US');
}

const ACTIVE_EFFECT_CHIPS = [
  {
    key: 'echoRevealRemainingMs',
    label: 'ECHO PATH',
    color: '#2dd4bf',
    bg: 'rgba(45, 212, 191, 0.16)',
  },
  {
    key: 'spectralCompassRemainingMs',
    label: 'MAGNET',
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.16)',
  },
  {
    key: 'spiritLanternRemainingMs',
    label: 'LANTERN',
    color: '#fbbf24',
    bg: 'rgba(251, 191, 36, 0.16)',
  },
  {
    key: 'phantomVeilRemainingMs',
    label: 'VEIL',
    color: '#06b6d4',
    bg: 'rgba(6, 182, 212, 0.18)',
  },
  {
    key: 'timeFragmentRemainingMs',
    label: 'TIME SLOW',
    color: '#ec4899',
    bg: 'rgba(236, 72, 153, 0.16)',
  },
  {
    key: 'watchersEyeRemainingMs',
    label: 'EYE',
    color: '#8b5cf6',
    bg: 'rgba(139, 92, 246, 0.16)',
  },
];

export const CollectiblesVitalsHud = memo(function CollectiblesVitalsHud({
  visible = true,
  topOffset = 12,
  isCompact = false,
  currentLevel = 1,
  health = 100,
  maxHealth = 100,
  keysCollected = 0,
  totalKeys = 0,
  isExitLocked = false,
  objectivesEnabled = true,
  shardsCollected = 0,
  totalShards = 0,
  cumulativeScore = 0,
  activeEffects = null,
}) {
  if (!visible) return null;

  const safeMaxHealth = Math.max(1, Number(maxHealth) || 100);
  const safeHealth = Math.max(0, Math.min(safeMaxHealth, Math.round(Number(health) || 0)));
  const hpRatio = safeHealth / safeMaxHealth;
  const hpColor =
    hpRatio <= 0.28 ? '#f43f5e' : hpRatio <= 0.55 ? '#fbbf24' : '#10b981';

  const wardingCount = Math.max(0, Number(activeEffects?.wardingCharmsCount) || 0);
  const activeTimers = ACTIVE_EFFECT_CHIPS.filter(
    (entry) => (Number(activeEffects?.[entry.key]) || 0) > 0
  );

  return (
    <View
      pointerEvents="none"
      style={[
        styles.vitalsContainer,
        {
          top: isCompact ? topOffset + 66 : topOffset,
        },
      ]}
      testID="gameplay-vitals-hud"
    >
      <View style={styles.vitalsBar}>
        <View style={styles.vitalCell}>
          <Text style={styles.vitalTag}>LV {Math.max(1, Number(currentLevel) || 1)}</Text>
        </View>

        <View style={styles.vitalDivider} />

        <View style={styles.healthGroup}>
          <Text style={styles.vitalLabel}>HP</Text>
          <View style={styles.healthTrack}>
            <View
              style={[
                styles.healthFill,
                {
                  width: `${Math.round(hpRatio * 100)}%`,
                  backgroundColor: hpColor,
                },
              ]}
            />
          </View>
          <Text style={[styles.vitalValue, hpRatio <= 0.28 ? styles.vitalDanger : null]}>
            {safeHealth}
          </Text>
        </View>

        {objectivesEnabled && totalKeys > 0 ? (
          <>
            <View style={styles.vitalDivider} />
            <View style={styles.vitalCell}>
              <Text
                style={[
                  styles.vitalLabel,
                  !isExitLocked ? styles.vitalUnlockedLabel : styles.vitalKeyLabel,
                ]}
              >
                {isExitLocked ? 'KEYS' : 'GATE'}
              </Text>
              <Text
                style={[
                  styles.vitalValue,
                  !isExitLocked ? styles.vitalUnlockedValue : styles.vitalKeyValue,
                ]}
                testID="gameplay-hud-keys"
              >
                {isExitLocked ? `${keysCollected}/${totalKeys}` : 'OPEN'}
              </Text>
            </View>
          </>
        ) : null}

        <View style={styles.vitalDivider} />

        <View style={styles.vitalCell}>
          <Text style={styles.vitalShardLabel}>SHARD</Text>
          <Text style={styles.vitalShardValue} testID="gameplay-hud-shards">
            {shardsCollected}/{Math.max(0, Number(totalShards) || 0)}
          </Text>
        </View>

        <View style={styles.vitalDivider} />

        <View style={styles.vitalCell}>
          <Text style={styles.vitalLabel}>SCR</Text>
          <Text style={styles.vitalValue} testID="gameplay-hud-score">
            {formatNumber(cumulativeScore)}
          </Text>
        </View>
      </View>

      {activeTimers.length > 0 || wardingCount > 0 ? (
        <View style={styles.activeBuffsRow} testID="gameplay-active-effects">
          {wardingCount > 0 ? (
            <View style={[styles.buffBadge, styles.buffBadgeWarding]}>
              <Text style={[styles.buffText, { color: '#fde68a' }]}>
                WARD x{wardingCount}
              </Text>
            </View>
          ) : null}
          {activeTimers.map((entry) => (
            <View
              key={entry.key}
              style={[
                styles.buffBadge,
                {
                  borderColor: entry.color,
                  backgroundColor: entry.bg,
                },
              ]}
            >
              <Text style={[styles.buffText, { color: entry.color }]}>
                {entry.label} {formatSecondsCompact(activeEffects?.[entry.key])}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
});

const ABILITY_EFFECT_KEY_BY_TYPE = Object.freeze({
  [COLLECTIBLE_TYPES.PHANTOM_VEIL]: 'phantomVeilRemainingMs',
  [COLLECTIBLE_TYPES.TIME_FRAGMENT]: 'timeFragmentRemainingMs',
  [COLLECTIBLE_TYPES.WATCHERS_EYE]: 'watchersEyeRemainingMs',
});

export const AbilityHotbar = memo(function AbilityHotbar({
  visible = true,
  bottomOffset = 14,
  leftBound = 0,
  rightBound = 0,
  compact = false,
  showKeyHints = true,
  inventory = null,
  activeEffects = null,
  controlsBlocked = false,
  wayfinderEnabled = true,
  wayfinderHintsRemaining = 3,
  keyBindings = null,
  activeTouchButtonId = null,
  onSlotBoundsChange = null,
  onActivateAbility = null,
  onTriggerWayfinderHint = null,
}) {
  const containerLayoutRef = useRef(null);
  const panelLayoutRef = useRef(null);
  const slotLayoutsRef = useRef({});
  const onSlotBoundsChangeRef = useRef(onSlotBoundsChange);
  useEffect(() => {
    onSlotBoundsChangeRef.current = onSlotBoundsChange;
  }, [onSlotBoundsChange]);

  const publishSlotBounds = useCallback(() => {
    const cb = onSlotBoundsChangeRef.current;
    if (typeof cb !== 'function') return;
    const container = containerLayoutRef.current;
    const panel = panelLayoutRef.current;
    if (!container || !panel) return;
    const nextBounds = {};
    const slots = slotLayoutsRef.current;
    const keys = Object.keys(slots);
    for (let i = 0; i < keys.length; i += 1) {
      const slotId = keys[i];
      const s = slots[slotId];
      if (!s || s.width <= 0 || s.height <= 0) continue;
      nextBounds[slotId] = {
        x: container.x + panel.x + s.x,
        y: container.y + panel.y + s.y,
        width: s.width,
        height: s.height,
      };
    }
    cb(nextBounds);
  }, []);

  const handleContainerLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      containerLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      publishSlotBounds();
    },
    [publishSlotBounds]
  );

  const handlePanelLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      panelLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      publishSlotBounds();
    },
    [publishSlotBounds]
  );

  const handleSlotLayout = useCallback(
    (slotId, event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      slotLayoutsRef.current[slotId] = {
        x: l.x,
        y: l.y,
        width: l.width,
        height: l.height,
      };
      publishSlotBounds();
    },
    [publishSlotBounds]
  );

  if (!visible) return null;

  const touchPointerMode = Platform.OS === 'web' ? 'auto' : 'none';

  const getKeyLabel = (abilityType) => {
    switch (abilityType) {
      case COLLECTIBLE_TYPES.PHANTOM_VEIL:
        return String(keyBindings?.phantomVeil || 'q').toUpperCase();
      case COLLECTIBLE_TYPES.TIME_FRAGMENT:
        return String(keyBindings?.timeFragment || 't').toUpperCase();
      case COLLECTIBLE_TYPES.WATCHERS_EYE:
        return String(keyBindings?.watchersEye || 'f').toUpperCase();
      case COLLECTIBLE_TYPES.ECHO_PULSE:
        return String(keyBindings?.echoPulse || 'e').toUpperCase();
      default:
        return '';
    }
  };

  const hintKeyLabel = String(keyBindings?.wayfinder || 'h').toUpperCase();

  return (
    <View
      pointerEvents={Platform.OS === 'web' ? 'box-none' : 'none'}
      onLayout={handleContainerLayout}
      style={[
        styles.hotbarContainer,
        {
          bottom: bottomOffset,
          left: leftBound,
          right: rightBound,
        },
      ]}
      testID="gameplay-ability-hotbar"
    >
      <View
        pointerEvents={Platform.OS === 'web' ? 'box-none' : 'none'}
        onLayout={handlePanelLayout}
        style={[
          styles.hotbarPanel,
          compact ? styles.hotbarPanelCompact : null,
        ]}
      >
        {HOTKEY_COLLECTIBLE_ORDER.map((abilityType) => {
          const def = COLLECTIBLE_DEFINITIONS[abilityType];
          const cfg = COLLECTIBLE_CONFIG[abilityType];
          const count = Math.max(0, Number(inventory?.[abilityType]) || 0);
          const effectKey = ABILITY_EFFECT_KEY_BY_TYPE[abilityType];
          const remainingMs = effectKey
            ? Math.max(0, Number(activeEffects?.[effectKey]) || 0)
            : 0;
          const isActive = remainingMs > 0;
          const isEchoPulse = abilityType === COLLECTIBLE_TYPES.ECHO_PULSE;
          const disabled =
            controlsBlocked || count <= 0 || (!isEchoPulse && isActive);
          const keyLabel = getKeyLabel(abilityType);
          const accent = def?.color || COLORS.cyan;
          const slotButtonId = `ability:${abilityType}`;
          const isTouchPressed =
            !disabled && activeTouchButtonId === slotButtonId;

          return (
            <Pressable
              key={abilityType}
              pointerEvents={touchPointerMode}
              onLayout={(e) => handleSlotLayout(slotButtonId, e)}
              onPress={() => onActivateAbility?.(abilityType)}
              disabled={disabled}
              hitSlop={{ top: 6, bottom: 6, left: 3, right: 3 }}
              accessibilityRole="button"
              accessibilityLabel={`Activate ${def?.name || abilityType}`}
              accessibilityState={{ disabled, selected: isActive }}
              testID={`ability-slot-${abilityType}`}
              style={({ pressed }) => [
                styles.hotbarSlot,
                compact ? styles.hotbarSlotCompact : null,
                count > 0 || isActive
                  ? { borderColor: accent }
                  : styles.hotbarSlotEmpty,
                isActive ? { backgroundColor: 'rgba(15, 23, 42, 0.94)' } : null,
                disabled && !isActive ? styles.hotbarSlotDisabled : null,
                (pressed || isTouchPressed) && !disabled
                  ? styles.hotbarSlotPressed
                  : null,
              ]}
            >
              <View
                style={[
                  styles.hotbarSlotHeader,
                  !showKeyHints ? styles.hotbarSlotHeaderCentered : null,
                ]}
              >
                {showKeyHints ? (
                  <Text style={styles.hotbarKey}>{keyLabel}</Text>
                ) : null}
                <Text
                  style={[
                    styles.hotbarCount,
                    count > 0 ? { color: def?.accentColor || COLORS.textPrimary } : null,
                  ]}
                >
                  x{count}
                </Text>
              </View>
              <Text
                numberOfLines={1}
                style={[
                  styles.hotbarName,
                  compact ? styles.hotbarNameCompact : null,
                  isActive || count > 0 ? { color: accent } : null,
                ]}
              >
                {isActive
                  ? formatSecondsCompact(remainingMs)
                  : cfg?.shortLabel || def?.shortName || ''}
              </Text>
            </Pressable>
          );
        })}

        {wayfinderEnabled ? (
          <Pressable
            pointerEvents={touchPointerMode}
            onLayout={(e) => handleSlotLayout('ability:wayfinder_hint', e)}
            onPress={() => onTriggerWayfinderHint?.()}
            disabled={controlsBlocked || wayfinderHintsRemaining <= 0}
            hitSlop={{ top: 6, bottom: 6, left: 3, right: 3 }}
            accessibilityRole="button"
            accessibilityLabel="Trigger Wayfinder Hint"
            accessibilityState={{
              disabled: controlsBlocked || wayfinderHintsRemaining <= 0,
            }}
            testID="gameplay-wayfinder-hint-btn"
            style={({ pressed }) => [
              styles.hotbarSlot,
              compact ? styles.hotbarSlotCompact : null,
              wayfinderHintsRemaining > 0
                ? styles.hotbarHintReady
                : styles.hotbarSlotEmpty,
              controlsBlocked || wayfinderHintsRemaining <= 0
                ? styles.hotbarSlotDisabled
                : null,
              (pressed ||
                activeTouchButtonId === 'ability:wayfinder_hint') &&
              !controlsBlocked &&
              wayfinderHintsRemaining > 0
                ? styles.hotbarSlotPressed
                : null,
            ]}
          >
            <View
              style={[
                styles.hotbarSlotHeader,
                !showKeyHints ? styles.hotbarSlotHeaderCentered : null,
              ]}
            >
              {showKeyHints ? (
                <Text style={styles.hotbarKey}>{hintKeyLabel}</Text>
              ) : null}
              <Text
                style={[
                  styles.hotbarCount,
                  wayfinderHintsRemaining > 0 ? { color: '#6ee7b7' } : null,
                ]}
              >
                x{wayfinderHintsRemaining}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              style={[
                styles.hotbarName,
                compact ? styles.hotbarNameCompact : null,
                wayfinderHintsRemaining > 0 ? { color: '#34d399' } : null,
              ]}
            >
              HINT
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

export const ToastAndSubtitleOverlay = memo(function ToastAndSubtitleOverlay({
  toasts = [],
  subtitle = null,
  topOffset = 72,
  subtitleTopOffset = 94,
  subtitleRightOffset = 20,
  subtitleMaxWidth = 228,
}) {
  const hasToasts = Array.isArray(toasts) && toasts.length > 0;
  if (!hasToasts && !subtitle) return null;

  return (
    <>
      {hasToasts ? (
        <View
          pointerEvents="none"
          style={[styles.toastStack, { top: topOffset }]}
          testID="gameplay-toast-stack"
        >
          {toasts.map((toast) => (
            <View
              key={toast.id}
              style={[
                styles.toastCard,
                toast.tone === 'warning'
                  ? styles.toastCardWarning
                  : toast.tone === 'success'
                    ? styles.toastCardSuccess
                    : styles.toastCardInfo,
              ]}
            >
              <Text style={styles.toastText}>{toast.message}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {subtitle ? (
        <View
          pointerEvents="none"
          style={[
            styles.subtitleContainer,
            {
              top: subtitleTopOffset,
              right: subtitleRightOffset,
              maxWidth: subtitleMaxWidth,
            },
          ]}
          testID="gameplay-audio-subtitle"
        >
          <View style={styles.subtitleBox}>
            <Text numberOfLines={3} style={styles.subtitleText}>
              {subtitle}
            </Text>
          </View>
        </View>
      ) : null}
    </>
  );
});

export const LevelCompleteModal = memo(function LevelCompleteModal({
  visible = false,
  summary = null,
  currentLevel = 1,
  cumulativeScore = 0,
  isSandbox = false,
  objectivesEnabled = true,
  onAdvanceLevel = null,
  onReplayLevel = null,
  onMainMenu = null,
}) {
  if (!visible || !summary) return null;

  const level = summary.level ?? currentLevel ?? 1;
  const stars = Math.max(0, Math.min(3, Number(summary.stars) || 0));

  const rows = [
    { label: 'Base Clear', value: `+${formatNumber(summary.baseScore)}` },
    { label: 'Time Bonus', value: `+${formatNumber(summary.timeBonus)}` },
    { label: 'Health Bonus', value: `+${formatNumber(summary.healthBonus)}` },
    ...(objectivesEnabled
      ? [
          {
            label: `Keycards (${summary.keysCollected ?? 0}/${summary.totalKeys ?? 0})`,
            value: `+${formatNumber(summary.keycardBonus ?? summary.keyBonus)}`,
          },
        ]
      : []),
    {
      label: `Soul Shards (${summary.shardsCollected ?? 0}/${summary.totalShards ?? 0})`,
      value: `+${formatNumber(summary.shardBonus)}`,
    },
    {
      label: 'Collectibles',
      value: `+${formatNumber(summary.collectibleBonus)}`,
    },
    ...(Number(summary.damagePenalty) > 0
      ? [
          {
            label: 'Damage Penalty',
            value: `-${formatNumber(summary.damagePenalty)}`,
            danger: true,
          },
        ]
      : []),
  ];

  return (
    <View style={styles.victoryBackdrop} testID="gameplay-level-complete-modal">
      <View style={styles.victoryCard}>
        <ScrollView
          contentContainerStyle={styles.victoryScrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.victoryHeader}>
            <Text style={styles.victoryEyebrow}>EXTRACTION COMPLETE</Text>
            <Text style={styles.victoryTitle}>LEVEL {level} CLEARED</Text>
            <View style={styles.starsRow}>
              {[1, 2, 3].map((idx) => (
                <Text
                  key={idx}
                  style={[
                    styles.starGlyph,
                    idx <= stars ? styles.starEarned : styles.starEmpty,
                  ]}
                >
                  ★
                </Text>
              ))}
              <Text style={styles.clearTimeText}>
                {formatDurationClock(summary.completionTimeMs)}
              </Text>
            </View>
          </View>

          <View style={styles.breakdownBox}>
            {rows.map((row) => (
              <View key={row.label} style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>{row.label}</Text>
                <Text
                  style={[
                    styles.breakdownValue,
                    row.danger ? styles.breakdownDanger : null,
                  ]}
                >
                  {row.value}
                </Text>
              </View>
            ))}

            <View style={styles.breakdownDivider} />

            <View style={styles.breakdownRow}>
              <Text style={styles.totalLabel}>LEVEL SCORE</Text>
              <Text style={styles.totalValue}>{formatNumber(summary.score)}</Text>
            </View>
            <View style={styles.breakdownRow}>
              <Text style={styles.totalLabel}>CUMULATIVE SCORE</Text>
              <Text style={styles.cumulativeValue}>
                {formatNumber(summary.cumulativeScore ?? cumulativeScore)}
              </Text>
            </View>
          </View>

          <View style={styles.victoryActions}>
            {!isSandbox && typeof onAdvanceLevel === 'function' ? (
              <Button
                variant="primary"
                size="md"
                onPress={onAdvanceLevel}
                testID="victory-next-level-btn"
              >
                Next Level ({level + 1})
              </Button>
            ) : null}

            <Button
              variant={isSandbox ? 'primary' : 'secondary'}
              size="md"
              onPress={onReplayLevel}
              testID="victory-replay-btn"
            >
              Replay Level
            </Button>

            <Button
              variant="ghost"
              size="md"
              onPress={onMainMenu}
              testID="victory-main-menu-btn"
            >
              Main Menu
            </Button>
          </View>
        </ScrollView>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  vitalsContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 19,
    alignItems: 'center',
    gap: 5,
  },
  vitalsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(11, 16, 26, 0.84)',
    borderWidth: 1,
    borderColor: COLORS.borderActive,
  },
  vitalCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  vitalDivider: {
    width: 1,
    height: 12,
    backgroundColor: 'rgba(74, 98, 133, 0.5)',
  },
  vitalTag: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: COLORS.playerGlow,
    includeFontPadding: false,
  },
  vitalLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 9.5,
    letterSpacing: 0.6,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  vitalValue: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 10.5,
    letterSpacing: 0.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  vitalDanger: {
    color: '#fb7185',
  },
  vitalKeyLabel: {
    color: '#67e8f9',
  },
  vitalKeyValue: {
    color: '#22d3ee',
  },
  vitalUnlockedLabel: {
    color: '#6ee7b7',
  },
  vitalUnlockedValue: {
    color: '#34d399',
  },
  vitalShardLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 9.5,
    letterSpacing: 0.6,
    color: '#c4b5fd',
    includeFontPadding: false,
  },
  vitalShardValue: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 10.5,
    letterSpacing: 0.5,
    color: '#e9d5ff',
    includeFontPadding: false,
  },
  healthGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  healthTrack: {
    width: 48,
    height: 6,
    borderRadius: 2,
    backgroundColor: 'rgba(241, 245, 249, 0.14)',
    overflow: 'hidden',
  },
  healthFill: {
    height: '100%',
  },
  activeBuffsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 5,
    maxWidth: 480,
  },
  buffBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: RADII.xs,
    borderWidth: 1,
  },
  buffBadgeWarding: {
    borderColor: '#f59e0b',
    backgroundColor: 'rgba(245, 158, 11, 0.18)',
  },
  buffText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 9,
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  hotbarContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 21,
    alignItems: 'center',
  },
  hotbarPanel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 5,
    paddingVertical: 4,
    borderRadius: RADII.sm,
    backgroundColor: 'rgba(10, 15, 24, 0.84)',
    borderWidth: 1,
    borderColor: COLORS.borderStone,
  },
  hotbarPanelCompact: {
    gap: 3,
    paddingHorizontal: 4,
    paddingVertical: 3,
  },
  hotbarSlot: {
    minWidth: 44,
    paddingHorizontal: 5,
    paddingVertical: 3.5,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(17, 25, 39, 0.9)',
    borderWidth: 1,
    borderColor: COLORS.borderActive,
    alignItems: 'center',
    gap: 1.5,
  },
  hotbarSlotCompact: {
    minWidth: 38,
    paddingHorizontal: 3.5,
    paddingVertical: 3,
  },
  hotbarSlotEmpty: {
    borderColor: 'rgba(74, 98, 133, 0.42)',
  },
  hotbarHintReady: {
    borderColor: '#34d399',
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
  },
  hotbarSlotDisabled: {
    opacity: 0.48,
  },
  hotbarSlotPressed: {
    backgroundColor: 'rgba(30, 43, 62, 0.95)',
  },
  hotbarSlotHeader: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
  },
  hotbarSlotHeaderCentered: {
    justifyContent: 'center',
  },
  hotbarKey: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 8.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  hotbarCount: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 9,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  hotbarName: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 9,
    letterSpacing: 0.4,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  hotbarNameCompact: {
    fontSize: 8.2,
    letterSpacing: 0.2,
  },
  toastStack: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 24,
    alignItems: 'center',
    gap: 5,
  },
  toastCard: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.xs,
    borderWidth: 1,
    backgroundColor: 'rgba(11, 16, 26, 0.92)',
  },
  toastCardInfo: {
    borderColor: COLORS.infoBorder,
  },
  toastCardSuccess: {
    borderColor: COLORS.successBorder,
  },
  toastCardWarning: {
    borderColor: COLORS.warningBorder,
  },
  toastText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 10.5,
    letterSpacing: 0.6,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  subtitleContainer: {
    position: 'absolute',
    zIndex: 23,
    alignItems: 'flex-end',
  },
  subtitleBox: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(5, 7, 11, 0.88)',
    borderWidth: 1,
    borderColor: COLORS.borderStone,
  },
  subtitleText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontWeight: FONT_WEIGHTS.medium,
    fontSize: 11,
    lineHeight: 15,
    textAlign: 'right',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  victoryBackdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 40,
    backgroundColor: COLORS.backdrop,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING[4],
  },
  victoryCard: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '92%',
    borderRadius: RADII.lg,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderActive,
    ...SHADOWS.elevated,
  },
  victoryScrollContent: {
    padding: SPACING[5],
    gap: SPACING[4],
  },
  victoryHeader: {
    alignItems: 'center',
    gap: 4,
  },
  victoryEyebrow: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 10,
    letterSpacing: 1.6,
    color: COLORS.exitGlow,
    includeFontPadding: false,
  },
  victoryTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 22,
    letterSpacing: 1.4,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  starGlyph: {
    fontSize: 18,
    includeFontPadding: false,
  },
  starEarned: {
    color: COLORS.playerHover,
  },
  starEmpty: {
    color: 'rgba(148, 163, 184, 0.28)',
  },
  clearTimeText: {
    marginLeft: 6,
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 12,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  breakdownBox: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    gap: 6,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  breakdownLabel: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  breakdownValue: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  breakdownDanger: {
    color: COLORS.dangerHover,
  },
  breakdownDivider: {
    height: 1,
    backgroundColor: COLORS.borderStone,
    marginVertical: 2,
  },
  totalLabel: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 11.5,
    letterSpacing: 0.9,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  totalValue: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 15,
    color: COLORS.playerGlow,
    includeFontPadding: false,
  },
  cumulativeValue: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 15,
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  victoryActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: SPACING[2],
  },
});
