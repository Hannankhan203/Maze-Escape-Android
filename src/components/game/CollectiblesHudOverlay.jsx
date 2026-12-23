import React, { memo, useCallback, useEffect, useRef } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  COLLECTIBLE_CONFIG,
  COLLECTIBLE_DEFINITIONS,
  COLLECTIBLE_TYPES,
  HOTKEY_COLLECTIBLE_ORDER,
} from '../../game/mechanics/collectiblesConfig';
import {
  COLORS,
  FONT_FAMILIES,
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

const PASSIVE_AND_AUTO_EFFECT_CHIPS = Object.freeze([
  {
    key: 'echoRevealRemainingMs',
    type: COLLECTIBLE_TYPES.ECHO_REVEAL,
    label: 'ECHO',
    color: '#2dd4bf',
    accentColor: '#99f6e4',
    bg: 'rgba(13, 45, 42, 0.88)',
  },
  {
    key: 'spectralCompassRemainingMs',
    type: COLLECTIBLE_TYPES.SPECTRAL_COMPASS,
    label: 'COMPASS',
    color: '#38bdf8',
    accentColor: '#bae6fd',
    bg: 'rgba(12, 36, 56, 0.88)',
  },
  {
    key: 'spiritLanternRemainingMs',
    type: COLLECTIBLE_TYPES.SPIRIT_LANTERN,
    label: 'LANTERN',
    color: '#fbbf24',
    accentColor: '#fef08a',
    bg: 'rgba(46, 34, 12, 0.88)',
  },
]);

const MANUAL_ABILITY_LABELS = Object.freeze({
  [COLLECTIBLE_TYPES.PHANTOM_VEIL]: 'VEIL',
  [COLLECTIBLE_TYPES.TIME_FRAGMENT]: 'TIME',
  [COLLECTIBLE_TYPES.WATCHERS_EYE]: 'EYE',
  [COLLECTIBLE_TYPES.ECHO_PULSE]: 'PULSE',
});

const ABILITY_EFFECT_KEY_BY_TYPE = Object.freeze({
  [COLLECTIBLE_TYPES.PHANTOM_VEIL]: 'phantomVeilRemainingMs',
  [COLLECTIBLE_TYPES.TIME_FRAGMENT]: 'timeFragmentRemainingMs',
  [COLLECTIBLE_TYPES.WATCHERS_EYE]: 'watchersEyeRemainingMs',
});

/**
 * Compact 11x11 pure React Native geometric icons matching AbilitiesContent.jsx
 * for top-HUD active ability and power chips.
 */
const MiniAbilityIcon = memo(function MiniAbilityIcon({
  type,
  color,
  accentColor,
}) {
  const stroke = accentColor || color || COLORS.textPrimary;
  const fill = color || COLORS.player;

  switch (type) {
    case COLLECTIBLE_TYPES.PHANTOM_VEIL:
      return (
        <View style={miniIconStyles.box} accessible={false}>
          <View style={[miniIconStyles.veilDome, { borderColor: stroke }]} />
          <View style={[miniIconStyles.veilCore, { backgroundColor: fill }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.TIME_FRAGMENT:
      return (
        <View style={miniIconStyles.box} accessible={false}>
          <View style={[miniIconStyles.hourglassTop, { borderColor: stroke }]} />
          <View style={[miniIconStyles.hourglassBot, { borderColor: stroke }]} />
          <View style={[miniIconStyles.centerDot, { backgroundColor: fill }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.WATCHERS_EYE:
      return (
        <View style={miniIconStyles.box} accessible={false}>
          <View style={[miniIconStyles.eyeOuter, { borderColor: stroke }]} />
          <View style={[miniIconStyles.eyeIris, { backgroundColor: fill }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.ECHO_PULSE:
      return (
        <View style={miniIconStyles.box} accessible={false}>
          <View style={[miniIconStyles.pulseOuter, { borderColor: stroke }]} />
          <View style={[miniIconStyles.pulseInner, { borderColor: fill }]} />
          <View style={[miniIconStyles.centerDot, { backgroundColor: stroke }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.ECHO_REVEAL:
      return (
        <View style={miniIconStyles.box} accessible={false}>
          <View style={[miniIconStyles.pathNodeA, { backgroundColor: stroke }]} />
          <View style={[miniIconStyles.pathLine, { backgroundColor: fill }]} />
          <View style={[miniIconStyles.pathNodeB, { backgroundColor: stroke }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.SPECTRAL_COMPASS:
      return (
        <View style={miniIconStyles.box} accessible={false}>
          <View style={[miniIconStyles.circleOuter, { borderColor: stroke }]} />
          <View style={[miniIconStyles.compassNeedle, { backgroundColor: fill }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.SPIRIT_LANTERN:
      return (
        <View style={miniIconStyles.box} accessible={false}>
          <View style={[miniIconStyles.lanternFrame, { borderColor: stroke }]}>
            <View style={[miniIconStyles.lanternFlame, { backgroundColor: fill }]} />
          </View>
        </View>
      );

    case COLLECTIBLE_TYPES.WARDING_CHARM:
      return (
        <View style={miniIconStyles.box} accessible={false}>
          <View style={[miniIconStyles.shieldOuter, { borderColor: stroke }]}>
            <View style={[miniIconStyles.shieldInner, { backgroundColor: fill }]} />
          </View>
        </View>
      );

    case 'wayfinder_hint':
      return (
        <View style={miniIconStyles.box} accessible={false}>
          <View style={[miniIconStyles.circleOuter, { borderColor: stroke }]} />
          <View style={[miniIconStyles.centerDot, { backgroundColor: fill }]} />
        </View>
      );

    default:
      return (
        <View style={miniIconStyles.box} accessible={false}>
          <View style={[miniIconStyles.centerDot, { backgroundColor: stroke }]} />
        </View>
      );
  }
});

export const CollectiblesVitalsHud = memo(function CollectiblesVitalsHud({
  visible = true,
  topOffset = 12,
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
  onBarLayout = null,
}) {
  const onBarLayoutRef = useRef(onBarLayout);
  useEffect(() => {
    onBarLayoutRef.current = onBarLayout;
  }, [onBarLayout]);

  const handleBarLayout = useCallback((event) => {
    const l = event?.nativeEvent?.layout;
    if (!l || typeof onBarLayoutRef.current !== 'function') return;
    onBarLayoutRef.current({
      x: l.x,
      y: l.y,
      width: l.width,
      height: l.height,
    });
  }, []);

  if (!visible) return null;

  const safeMaxHealth = Math.max(1, Number(maxHealth) || 100);
  const safeHealth = Math.max(0, Math.min(safeMaxHealth, Math.round(Number(health) || 0)));
  const hpRatio = safeHealth / safeMaxHealth;
  const hpColor =
    hpRatio <= 0.28 ? '#f43f5e' : hpRatio <= 0.55 ? '#fbbf24' : '#10b981';

  return (
    <View
      pointerEvents="none"
      style={[
        styles.vitalsContainer,
        {
          top: topOffset,
        },
      ]}
      testID="gameplay-vitals-hud"
    >
      <View
        collapsable={false}
        onLayout={handleBarLayout}
        style={styles.vitalsBar}
      >
        <View style={styles.vitalCell}>
          <Text
            style={styles.vitalTag}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
          >
            LV {Math.max(1, Number(currentLevel) || 1)}
          </Text>
        </View>

        <View style={styles.vitalDivider} />

        <View style={styles.healthGroup}>
          <Text
            style={styles.vitalLabel}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
          >
            HP
          </Text>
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
          <Text
            style={[styles.vitalValue, hpRatio <= 0.28 ? styles.vitalDanger : null]}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
          >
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
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
              >
                {isExitLocked ? 'KEYS' : 'GATE'}
              </Text>
              <Text
                style={[
                  styles.vitalValue,
                  !isExitLocked ? styles.vitalUnlockedValue : styles.vitalKeyValue,
                ]}
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                testID="gameplay-hud-keys"
              >
                {isExitLocked ? `${keysCollected}/${totalKeys}` : 'OPEN'}
              </Text>
            </View>
          </>
        ) : null}

        <View style={styles.vitalDivider} />

        <View style={styles.vitalCell}>
          <Text
            style={styles.vitalShardLabel}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
          >
            SHARD
          </Text>
          <Text
            style={styles.vitalShardValue}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            testID="gameplay-hud-shards"
          >
            {shardsCollected}/{Math.max(0, Number(totalShards) || 0)}
          </Text>
        </View>

        <View style={styles.vitalDivider} />

        <View style={styles.vitalCell}>
          <Text
            style={styles.vitalLabel}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
          >
            SCR
          </Text>
          <Text
            style={styles.vitalValue}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            testID="gameplay-hud-score"
          >
            {formatNumber(cumulativeScore)}
          </Text>
        </View>
      </View>
    </View>
  );
});

export const AbilityHotbar = memo(function AbilityHotbar({
  visible = true,
  topOffset = 42,
  leftBound = 0,
  rightBound = 0,
  maxWidth = 380,
  compact = false,
  showKeyHints = true,
  inventory = null,
  activeEffects = null,
  echoPulseRemainingMs = 0,
  controlsBlocked = false,
  wayfinderEnabled = true,
  wayfinderHintsRemaining = 3,
  keyBindings = null,
  activeTouchButtonId = null,
  onSlotBoundsChange = null,
  onStripHeightChange = null,
  onActivateAbility = null,
  onTriggerWayfinderHint = null,
}) {
  const containerLayoutRef = useRef(null);
  const panelLayoutRef = useRef(null);
  const slotLayoutsRef = useRef({});
  const onSlotBoundsChangeRef = useRef(onSlotBoundsChange);
  const onStripHeightChangeRef = useRef(onStripHeightChange);
  const lastReportedHeightRef = useRef(-1);

  useEffect(() => {
    onSlotBoundsChangeRef.current = onSlotBoundsChange;
  }, [onSlotBoundsChange]);

  useEffect(() => {
    onStripHeightChangeRef.current = onStripHeightChange;
  }, [onStripHeightChange]);

  const wardingCount = Math.max(0, Number(activeEffects?.wardingCharmsCount) || 0);
  const activeAutoEffects = PASSIVE_AND_AUTO_EFFECT_CHIPS.filter(
    (entry) => (Number(activeEffects?.[entry.key]) || 0) > 0
  );

  const visibleManualAbilities = [];
  for (let i = 0; i < HOTKEY_COLLECTIBLE_ORDER.length; i += 1) {
    const abilityType = HOTKEY_COLLECTIBLE_ORDER[i];
    const count = Math.max(0, Number(inventory?.[abilityType]) || 0);
    const isEchoPulse = abilityType === COLLECTIBLE_TYPES.ECHO_PULSE;
    const effectKey = ABILITY_EFFECT_KEY_BY_TYPE[abilityType];
    const remainingMs = isEchoPulse
      ? Math.max(0, Number(echoPulseRemainingMs) || 0)
      : effectKey
        ? Math.max(0, Number(activeEffects?.[effectKey]) || 0)
        : 0;
    const isActive = remainingMs > 0;
    if (count > 0 || isActive) {
      visibleManualAbilities.push({
        abilityType,
        count,
        remainingMs,
        isActive,
        isEchoPulse,
      });
    }
  }

  const showWayfinderChip = Boolean(
    wayfinderEnabled && wayfinderHintsRemaining > 0
  );

  const hasAnyVisibleIndicator =
    visible &&
    (wardingCount > 0 ||
      activeAutoEffects.length > 0 ||
      visibleManualAbilities.length > 0 ||
      showWayfinderChip);

  const visibleInteractiveSlotIds = visible
    ? [
        ...visibleManualAbilities.map((item) => `ability:${item.abilityType}`),
        ...(showWayfinderChip ? ['ability:wayfinder_hint'] : []),
      ]
    : [];
  const visibleInteractiveSignature = visibleInteractiveSlotIds.join('|');

  const publishStripHeight = useCallback((nextHeight) => {
    const safeHeight = Math.max(0, Math.round(Number(nextHeight) || 0));
    if (lastReportedHeightRef.current === safeHeight) return;
    lastReportedHeightRef.current = safeHeight;
    onStripHeightChangeRef.current?.(safeHeight);
  }, []);

  const publishSlotBounds = useCallback(() => {
    const cb = onSlotBoundsChangeRef.current;
    if (typeof cb !== 'function') return;
    const container = containerLayoutRef.current;
    const panel = panelLayoutRef.current;
    if (!container || !panel) {
      cb({});
      return;
    }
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

  useEffect(() => {
    if (!hasAnyVisibleIndicator) {
      slotLayoutsRef.current = {};
      containerLayoutRef.current = null;
      panelLayoutRef.current = null;
      onSlotBoundsChangeRef.current?.({});
      publishStripHeight(0);
      return;
    }

    const allowed = new Set(
      visibleInteractiveSignature ? visibleInteractiveSignature.split('|') : []
    );
    const existingKeys = Object.keys(slotLayoutsRef.current);
    let pruned = false;
    for (let i = 0; i < existingKeys.length; i += 1) {
      const key = existingKeys[i];
      if (!allowed.has(key)) {
        delete slotLayoutsRef.current[key];
        pruned = true;
      }
    }
    if (pruned || allowed.size === 0) {
      publishSlotBounds();
    }
  }, [
    hasAnyVisibleIndicator,
    publishSlotBounds,
    publishStripHeight,
    visibleInteractiveSignature,
  ]);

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
      publishStripHeight(l.height);
      publishSlotBounds();
    },
    [publishSlotBounds, publishStripHeight]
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

  if (!hasAnyVisibleIndicator) return null;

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
      collapsable={false}
      pointerEvents={Platform.OS === 'web' ? 'box-none' : 'none'}
      onLayout={handleContainerLayout}
      style={[
        styles.abilityStripContainer,
        {
          top: topOffset,
          left: leftBound,
          right: rightBound,
        },
      ]}
      testID="gameplay-ability-hotbar"
    >
      <View
        collapsable={false}
        pointerEvents={Platform.OS === 'web' ? 'box-none' : 'none'}
        onLayout={handlePanelLayout}
        style={[
          styles.abilityStripRow,
          compact ? styles.abilityStripRowCompact : null,
          maxWidth > 0 ? { maxWidth } : null,
        ]}
        testID="gameplay-active-effects"
      >
        {wardingCount > 0 ? (
          <View
            pointerEvents="none"
            style={[
              styles.abilityChip,
              compact ? styles.abilityChipCompact : null,
              styles.abilityChipWarding,
            ]}
            testID="active-effect-warding"
          >
            <MiniAbilityIcon
              type={COLLECTIBLE_TYPES.WARDING_CHARM}
              color="#f59e0b"
              accentColor="#fde68a"
            />
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={[styles.abilityChipLabel, { color: '#fde68a' }]}
            >
              WARD
            </Text>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={[styles.abilityChipMeta, { color: '#fbbf24' }]}
            >
              x{wardingCount}
            </Text>
          </View>
        ) : null}

        {activeAutoEffects.map((entry) => (
          <View
            key={entry.key}
            pointerEvents="none"
            style={[
              styles.abilityChip,
              compact ? styles.abilityChipCompact : null,
              {
                borderColor: entry.color,
                backgroundColor: entry.bg,
              },
            ]}
            testID={`active-effect-${entry.type}`}
          >
            <MiniAbilityIcon
              type={entry.type}
              color={entry.color}
              accentColor={entry.accentColor}
            />
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={[styles.abilityChipLabel, { color: entry.accentColor }]}
            >
              {entry.label}
            </Text>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={[styles.abilityChipTimer, { color: entry.color }]}
            >
              {formatSecondsCompact(activeEffects?.[entry.key])}
            </Text>
          </View>
        ))}

        {visibleManualAbilities.map(
          ({ abilityType, count, remainingMs, isActive, isEchoPulse }) => {
            const def = COLLECTIBLE_DEFINITIONS[abilityType];
            const cfg = COLLECTIBLE_CONFIG[abilityType];
            const disabled =
              controlsBlocked || count <= 0 || (!isEchoPulse && isActive);
            const keyLabel = getKeyLabel(abilityType);
            const accent = def?.color || COLORS.cyan;
            const accentSoft = def?.accentColor || COLORS.textPrimary;
            const slotButtonId = `ability:${abilityType}`;
            const isTouchPressed =
              !disabled && activeTouchButtonId === slotButtonId;
            const label =
              MANUAL_ABILITY_LABELS[abilityType] ||
              (cfg?.shortLabel || def?.shortName || '').toUpperCase();

            return (
              <Pressable
                key={abilityType}
                collapsable={false}
                pointerEvents={touchPointerMode}
                onLayout={(e) => handleSlotLayout(slotButtonId, e)}
                onPress={() => onActivateAbility?.(abilityType)}
                disabled={disabled}
                hitSlop={{ top: 13, bottom: 12, left: 1, right: 1 }}
                accessibilityRole="button"
                accessibilityLabel={`Activate ${def?.name || abilityType}`}
                accessibilityState={{ disabled, selected: isActive }}
                testID={`ability-slot-${abilityType}`}
                style={({ pressed }) => [
                  styles.abilityChip,
                  compact ? styles.abilityChipCompact : null,
                  { borderColor: accent },
                  isActive ? styles.abilityChipActive : styles.abilityChipReady,
                  disabled && !isActive ? styles.abilityChipDisabled : null,
                  (pressed || isTouchPressed) && !disabled
                    ? styles.abilityChipPressed
                    : null,
                ]}
              >
                <MiniAbilityIcon
                  type={abilityType}
                  color={accent}
                  accentColor={accentSoft}
                />
                {showKeyHints && keyLabel ? (
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.2}
                    style={styles.abilityChipKey}
                  >
                    {keyLabel}
                  </Text>
                ) : null}
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                  style={[styles.abilityChipLabel, { color: accentSoft }]}
                >
                  {label}
                </Text>
                {isActive ? (
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.2}
                    style={[styles.abilityChipTimer, { color: accent }]}
                  >
                    {formatSecondsCompact(remainingMs)}
                  </Text>
                ) : null}
                {count > 0 ? (
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.2}
                    style={[
                      styles.abilityChipMeta,
                      { color: isActive ? COLORS.textSecondary : accent },
                    ]}
                  >
                    x{count}
                  </Text>
                ) : null}
              </Pressable>
            );
          }
        )}

        {showWayfinderChip ? (
          <Pressable
            collapsable={false}
            pointerEvents={touchPointerMode}
            onLayout={(e) => handleSlotLayout('ability:wayfinder_hint', e)}
            onPress={() => onTriggerWayfinderHint?.()}
            disabled={controlsBlocked || wayfinderHintsRemaining <= 0}
            hitSlop={{ top: 13, bottom: 12, left: 1, right: 1 }}
            accessibilityRole="button"
            accessibilityLabel="Trigger Wayfinder Hint"
            accessibilityState={{
              disabled: controlsBlocked || wayfinderHintsRemaining <= 0,
            }}
            testID="gameplay-wayfinder-hint-btn"
            style={({ pressed }) => [
              styles.abilityChip,
              compact ? styles.abilityChipCompact : null,
              styles.abilityChipHint,
              controlsBlocked ? styles.abilityChipDisabled : null,
              (pressed ||
                activeTouchButtonId === 'ability:wayfinder_hint') &&
              !controlsBlocked
                ? styles.abilityChipPressed
                : null,
            ]}
          >
            <MiniAbilityIcon
              type="wayfinder_hint"
              color="#34d399"
              accentColor="#6ee7b7"
            />
            {showKeyHints ? (
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={styles.abilityChipKey}
              >
                {hintKeyLabel}
              </Text>
            ) : null}
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={[styles.abilityChipLabel, { color: '#6ee7b7' }]}
            >
              HINT
            </Text>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={[styles.abilityChipMeta, { color: '#34d399' }]}
            >
              x{wayfinderHintsRemaining}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

export const ToastOverlay = memo(function ToastOverlay({
  toasts = [],
  topOffset = 72,
}) {
  const hasToasts = Array.isArray(toasts) && toasts.length > 0;
  if (!hasToasts) return null;

  return (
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
  );
});

export const LevelCompleteModal = memo(function LevelCompleteModal({
  visible = false,
  summary = null,
  currentLevel = 1,
  cumulativeScore = 0,
  isSandbox = false,
  isBusy = false,
  objectivesEnabled = true,
  onAdvanceLevel = null,
  onReplayLevel = null,
  onRestartNewSeed = null,
  onReturnToSandbox = null,
  onMainMenu = null,
}) {
  const insets = useSafeAreaInsets();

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
    <View
      collapsable={false}
      pointerEvents="auto"
      accessibilityViewIsModal
      accessibilityLabel="Level Complete"
      style={[
        styles.victoryBackdrop,
        {
          paddingTop: Math.max(SPACING[3], insets.top + SPACING[2]),
          paddingBottom: Math.max(SPACING[3], insets.bottom + SPACING[2]),
          paddingLeft: Math.max(SPACING[4], insets.left + SPACING[2]),
          paddingRight: Math.max(SPACING[4], insets.right + SPACING[2]),
        },
      ]}
      testID="gameplay-level-complete-modal"
    >
      <View style={styles.victoryCard}>
        <ScrollView
          contentContainerStyle={styles.victoryScrollContent}
          showsVerticalScrollIndicator={false}
          bounces={false}
          overScrollMode="never"
        >
          <View style={styles.victoryHeader}>
            <Text
              style={styles.victoryEyebrow}
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
            >
              EXTRACTION COMPLETE
            </Text>
            <Text
              style={styles.victoryTitle}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              maxFontSizeMultiplier={1.3}
            >
              LEVEL {level} CLEARED
            </Text>
            <View style={styles.starsRow}>
              {[1, 2, 3].map((idx) => (
                <Text
                  key={idx}
                  maxFontSizeMultiplier={1.2}
                  style={[
                    styles.starGlyph,
                    idx <= stars ? styles.starEarned : styles.starEmpty,
                  ]}
                >
                  ★
                </Text>
              ))}
              <Text
                style={styles.clearTimeText}
                numberOfLines={1}
                maxFontSizeMultiplier={1.25}
              >
                {formatDurationClock(summary.completionTimeMs)}
              </Text>
            </View>
          </View>

          <View style={styles.breakdownBox}>
            {rows.map((row) => (
              <View key={row.label} style={styles.breakdownRow}>
                <Text
                  style={styles.breakdownLabel}
                  maxFontSizeMultiplier={1.35}
                >
                  {row.label}
                </Text>
                <Text
                  style={[
                    styles.breakdownValue,
                    row.danger ? styles.breakdownDanger : null,
                  ]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.3}
                >
                  {row.value}
                </Text>
              </View>
            ))}

            <View style={styles.breakdownDivider} />

            <View style={styles.breakdownRow}>
              <Text style={styles.totalLabel} maxFontSizeMultiplier={1.3}>
                LEVEL SCORE
              </Text>
              <Text
                style={styles.totalValue}
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
              >
                {formatNumber(summary.score)}
              </Text>
            </View>
            <View style={styles.breakdownRow}>
              <Text style={styles.totalLabel} maxFontSizeMultiplier={1.3}>
                CUMULATIVE SCORE
              </Text>
              <Text
                style={styles.cumulativeValue}
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
              >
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
                disabled={isBusy}
                testID="victory-next-level-btn"
              >
                {`Next Level (${level + 1})`}
              </Button>
            ) : null}

            <Button
              variant={isSandbox ? 'primary' : 'secondary'}
              size="md"
              onPress={onReplayLevel}
              disabled={isBusy}
              testID="victory-replay-btn"
            >
              {isSandbox ? 'Restart (Same Seed)' : 'Replay Level'}
            </Button>

            {isSandbox && typeof onRestartNewSeed === 'function' ? (
              <Button
                variant="secondary"
                size="md"
                onPress={onRestartNewSeed}
                disabled={isBusy}
                testID="victory-restart-new-seed-btn"
              >
                Restart (New Seed)
              </Button>
            ) : null}

            {isSandbox && typeof onReturnToSandbox === 'function' ? (
              <Button
                variant="secondary"
                size="md"
                onPress={onReturnToSandbox}
                disabled={isBusy}
                testID="victory-sandbox-config-btn"
              >
                Sandbox Config
              </Button>
            ) : null}

            <Button
              variant="ghost"
              size="md"
              onPress={onMainMenu}
              disabled={isBusy}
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
  },
  vitalsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.hudPanelDarkBg,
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
    backgroundColor: COLORS.hudDivider,
  },
  vitalTag: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11.5,
    letterSpacing: 0.7,
    color: COLORS.playerGlow,
    includeFontPadding: false,
  },
  vitalLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10.5,
    letterSpacing: 0.6,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  vitalValue: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11.5,
    letterSpacing: 0.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  vitalDanger: {
    color: COLORS.dangerHover,
  },
  vitalKeyLabel: {
    color: COLORS.cyanIce,
  },
  vitalKeyValue: {
    color: COLORS.cyanBright,
  },
  vitalUnlockedLabel: {
    color: COLORS.exitGlow,
  },
  vitalUnlockedValue: {
    color: COLORS.success,
  },
  vitalShardLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10.5,
    letterSpacing: 0.6,
    color: COLORS.shardVioletSoft,
    includeFontPadding: false,
  },
  vitalShardValue: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11.5,
    letterSpacing: 0.5,
    color: COLORS.shardVioletGlow,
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
    backgroundColor: COLORS.hudTrackSubtleBg,
    overflow: 'hidden',
  },
  healthFill: {
    height: '100%',
  },
  abilityStripContainer: {
    position: 'absolute',
    zIndex: 21,
    alignItems: 'center',
  },
  abilityStripRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  abilityStripRowCompact: {
    gap: 3,
  },
  abilityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
    minHeight: 22,
    paddingHorizontal: 5.5,
    paddingVertical: 2.5,
    borderRadius: RADII.xs,
    borderWidth: 1,
    backgroundColor: 'rgba(10, 15, 24, 0.84)',
  },
  abilityChipCompact: {
    minHeight: 20,
    paddingHorizontal: 4.5,
    paddingVertical: 2,
    gap: 3,
  },
  abilityChipWarding: {
    borderColor: COLORS.player,
    backgroundColor: 'rgba(46, 30, 10, 0.88)',
  },
  abilityChipReady: {
    backgroundColor: 'rgba(12, 18, 30, 0.86)',
  },
  abilityChipActive: {
    backgroundColor: 'rgba(15, 29, 44, 0.92)',
  },
  abilityChipHint: {
    borderColor: COLORS.success,
    backgroundColor: 'rgba(11, 34, 28, 0.86)',
  },
  abilityChipDisabled: {
    opacity: 0.52,
  },
  abilityChipPressed: {
    backgroundColor: 'rgba(30, 43, 62, 0.96)',
  },
  abilityChipKey: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 9.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  abilityChipLabel: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 10.5,
    letterSpacing: 0.4,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  abilityChipTimer: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 10.5,
    letterSpacing: 0.3,
    includeFontPadding: false,
  },
  abilityChipMeta: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 10.5,
    letterSpacing: 0.2,
    color: COLORS.textSecondary,
    includeFontPadding: false,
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
    backgroundColor: COLORS.hudPanelDenseBg,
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
    fontSize: 12,
    letterSpacing: 0.6,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  victoryBackdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 42,
    backgroundColor: COLORS.backdrop,
    alignItems: 'center',
    justifyContent: 'center',
  },
  victoryCard: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '94%',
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
    fontSize: 12,
    letterSpacing: 1.6,
    color: COLORS.exitGlow,
    includeFontPadding: false,
  },
  victoryTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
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
    gap: SPACING[3],
  },
  breakdownLabel: {
    flexShrink: 1,
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  breakdownValue: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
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
    fontSize: 12,
    letterSpacing: 0.9,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  totalValue: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 15,
    color: COLORS.playerGlow,
    includeFontPadding: false,
  },
  cumulativeValue: {
    fontFamily: FONT_FAMILIES.mono.bold,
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

const miniIconStyles = StyleSheet.create({
  box: {
    width: 11,
    height: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  veilDome: {
    width: 9,
    height: 9,
    borderTopLeftRadius: 5,
    borderTopRightRadius: 5,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
    borderWidth: 1.2,
  },
  veilCore: {
    position: 'absolute',
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  hourglassTop: {
    position: 'absolute',
    top: 0.5,
    width: 7,
    height: 4,
    borderTopWidth: 1.2,
    borderLeftWidth: 1.2,
    borderRightWidth: 1.2,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  hourglassBot: {
    position: 'absolute',
    bottom: 0.5,
    width: 7,
    height: 4,
    borderBottomWidth: 1.2,
    borderLeftWidth: 1.2,
    borderRightWidth: 1.2,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  centerDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  eyeOuter: {
    width: 10,
    height: 6.5,
    borderRadius: 4,
    borderWidth: 1.2,
  },
  eyeIris: {
    position: 'absolute',
    width: 3.2,
    height: 3.2,
    borderRadius: 1.6,
  },
  pulseOuter: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1,
    opacity: 0.8,
  },
  pulseInner: {
    position: 'absolute',
    width: 6.5,
    height: 6.5,
    borderRadius: 3.25,
    borderWidth: 1,
  },
  pathNodeA: {
    position: 'absolute',
    left: 1,
    bottom: 1.5,
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  pathLine: {
    width: 7,
    height: 1.5,
    borderRadius: 1,
    transform: [{ rotate: '-35deg' }],
  },
  pathNodeB: {
    position: 'absolute',
    right: 1,
    top: 1.5,
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  circleOuter: {
    position: 'absolute',
    width: 9.5,
    height: 9.5,
    borderRadius: 4.75,
    borderWidth: 1.2,
  },
  compassNeedle: {
    width: 2,
    height: 6,
    borderRadius: 1,
    transform: [{ rotate: '35deg' }],
  },
  lanternFrame: {
    width: 7.5,
    height: 9.5,
    borderRadius: 2,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lanternFlame: {
    width: 3,
    height: 4.5,
    borderRadius: 1.5,
  },
  shieldOuter: {
    width: 8.5,
    height: 9.5,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    borderBottomLeftRadius: 5,
    borderBottomRightRadius: 5,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shieldInner: {
    width: 3,
    height: 3.5,
    borderRadius: 1.5,
  },
});
