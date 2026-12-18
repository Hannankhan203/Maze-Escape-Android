import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  CROSSHAIR_TARGET_STATES,
  resolveCrosshairFeedbackState,
} from './centerCrosshairState';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
} from '../../theme/tokens';

/**
 * Persistent Center-Screen Gameplay Crosshair for THE ABYSS Android.
 *
 * Strictly `pointerEvents="none"` so touch-look dragging across the center-right
 * viewport is never intercepted. Visually reflects:
 *   - NORMAL: subtle contrast-backed center dot
 *   - VALID_TARGET: teal/cyan highlight dot + interaction prompt caption
 *   - CARRYING: emerald highlight dot + carrying/placing caption
 *   - INVALID_PLACEMENT: crimson dot + blocked-action caption
 *   - WEAPON_READY: 4-tick tactical reticle + center pip
 *   - WEAPON_AIMING: tightened ADS focus sight
 *   - WEAPON_NEEDS_RELOAD: amber warning reticle + concise RELOAD / RELOADING... caption
 */
function CenterCrosshair({
  visible = true,
  weaponState = null,
  stealthState = null,
  reloadKeyLabel = 'RELOAD',
  reducedMotion = false,
  testID = 'center-crosshair',
}) {
  const feedback = useMemo(
    () =>
      resolveCrosshairFeedbackState(
        stealthState || {},
        weaponState,
        reloadKeyLabel
      ),
    [stealthState, weaponState, reloadKeyLabel]
  );

  if (!visible) {
    return null;
  }

  const targetState = feedback.targetState;
  const isAiming = targetState === CROSSHAIR_TARGET_STATES.WEAPON_AIMING;
  const isReady = targetState === CROSSHAIR_TARGET_STATES.WEAPON_READY;
  const isNeedsReload =
    targetState === CROSSHAIR_TARGET_STATES.WEAPON_NEEDS_RELOAD;
  const isValidTarget = targetState === CROSSHAIR_TARGET_STATES.VALID_TARGET;
  const isCarrying = targetState === CROSSHAIR_TARGET_STATES.CARRYING;
  const isInvalid =
    targetState === CROSSHAIR_TARGET_STATES.INVALID_PLACEMENT;
  const isWeaponReticle = isAiming || isReady || isNeedsReload;

  const isEmptyClip = Boolean(
    weaponState &&
      !weaponState.chamberLoaded &&
      Number(weaponState.flareAmmo) <= 0
  );

  const tickGap = isAiming ? 6 : isNeedsReload ? 11 : 10;
  const tickLength = isAiming ? 7 : 6;
  const tickColor = isNeedsReload
    ? COLORS.player
    : isAiming
      ? COLORS.playerGlow
      : isEmptyClip
        ? COLORS.textMuted
        : COLORS.textPrimary;

  const pipStyle = isAiming
    ? styles.pipAiming
    : isNeedsReload
      ? styles.pipWarning
      : isInvalid
        ? styles.pipDanger
        : isValidTarget
          ? styles.pipValidTarget
          : isCarrying
            ? styles.pipCarrying
            : isReady
              ? isEmptyClip
                ? styles.pipDimmed
                : styles.pipReady
              : styles.pipNormal;

  const hintLabel = feedback.hintText || feedback.hintKey || null;
  const hasProgress =
    typeof feedback.progress === 'number' &&
    Number.isFinite(feedback.progress) &&
    feedback.progress > 0;
  const progressPct = hasProgress
    ? `${Math.round(Math.max(0, Math.min(1, feedback.progress)) * 100)}%`
    : null;

  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      collapsable={false}
      style={styles.overlay}
      testID={testID}
    >
      <View pointerEvents="none" style={styles.centerFrame}>
        <View
          style={[
            styles.reticleBox,
            reducedMotion ? styles.reticleStatic : null,
          ]}
          testID={`${testID}-${targetState}`}
        >
          {isWeaponReticle ? (
            <>
              <View
                style={[
                  styles.tickVertical,
                  {
                    height: tickLength,
                    bottom: 18 + tickGap,
                    backgroundColor: tickColor,
                  },
                ]}
              />
              <View
                style={[
                  styles.tickVertical,
                  {
                    height: tickLength,
                    top: 18 + tickGap,
                    backgroundColor: tickColor,
                  },
                ]}
              />
              <View
                style={[
                  styles.tickHorizontal,
                  {
                    width: tickLength,
                    right: 18 + tickGap,
                    backgroundColor: tickColor,
                  },
                ]}
              />
              <View
                style={[
                  styles.tickHorizontal,
                  {
                    width: tickLength,
                    left: 18 + tickGap,
                    backgroundColor: tickColor,
                  },
                ]}
              />
            </>
          ) : null}

          <View style={[styles.pipBase, pipStyle]} />
        </View>

        {hintLabel ? (
          <View
            style={[
              styles.hintBadge,
              isNeedsReload
                ? styles.hintBadgeWarning
                : isInvalid
                  ? styles.hintBadgeDanger
                  : isValidTarget
                    ? styles.hintBadgeValidTarget
                    : isCarrying
                      ? styles.hintBadgeCarrying
                      : null,
            ]}
            testID={`${testID}-hint`}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.hintText,
                isNeedsReload
                  ? styles.hintTextWarning
                  : isInvalid
                    ? styles.hintTextDanger
                    : isValidTarget
                      ? styles.hintTextValidTarget
                      : isCarrying
                        ? styles.hintTextCarrying
                        : null,
              ]}
            >
              {hintLabel}
            </Text>
            {progressPct ? (
              <View style={styles.hintProgressTrack}>
                <View
                  style={[styles.hintProgressFill, { width: progressPct }]}
                />
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const MemoizedCenterCrosshair = memo(CenterCrosshair);
MemoizedCenterCrosshair.displayName = 'CenterCrosshair';

export default MemoizedCenterCrosshair;

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 10,
  },
  centerFrame: {
    flex: 1,
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reticleBox: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  reticleStatic: {
    opacity: 0.96,
  },
  pipBase: {
    borderRadius: RADII.full,
    borderWidth: 1,
    borderColor: 'rgba(5, 8, 14, 0.85)',
  },
  pipNormal: {
    width: 5,
    height: 5,
    backgroundColor: 'rgba(241, 245, 249, 0.72)',
  },
  pipValidTarget: {
    width: 6,
    height: 6,
    backgroundColor: COLORS.cyan,
  },
  pipCarrying: {
    width: 6,
    height: 6,
    backgroundColor: COLORS.exitGlow,
  },
  pipReady: {
    width: 5,
    height: 5,
    backgroundColor: COLORS.textPrimary,
  },
  pipDimmed: {
    width: 5,
    height: 5,
    backgroundColor: COLORS.textMuted,
  },
  pipAiming: {
    width: 4,
    height: 4,
    backgroundColor: COLORS.playerGlow,
    borderColor: 'rgba(180, 83, 9, 0.95)',
  },
  pipWarning: {
    width: 6,
    height: 6,
    backgroundColor: COLORS.player,
  },
  pipDanger: {
    width: 6,
    height: 6,
    backgroundColor: COLORS.danger,
  },
  tickVertical: {
    position: 'absolute',
    width: 2,
    borderRadius: 1,
    left: 17,
  },
  tickHorizontal: {
    position: 'absolute',
    height: 2,
    borderRadius: 1,
    top: 17,
  },
  hintBadge: {
    position: 'absolute',
    top: '50%',
    marginTop: 26,
    paddingHorizontal: SPACING[2],
    paddingVertical: 3,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(10, 15, 24, 0.82)',
    borderWidth: 1,
    borderColor: COLORS.borderActive,
  },
  hintBadgeValidTarget: {
    borderColor: COLORS.infoBorder,
    backgroundColor: 'rgba(8, 28, 36, 0.86)',
  },
  hintBadgeCarrying: {
    borderColor: COLORS.successBorder,
    backgroundColor: 'rgba(8, 28, 22, 0.86)',
  },
  hintBadgeWarning: {
    borderColor: COLORS.warningBorder,
    backgroundColor: 'rgba(24, 18, 10, 0.86)',
  },
  hintBadgeDanger: {
    borderColor: COLORS.errorBorder,
    backgroundColor: 'rgba(28, 12, 18, 0.86)',
  },
  hintText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 10,
    letterSpacing: 1.1,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  hintTextValidTarget: {
    color: COLORS.infoText,
  },
  hintTextCarrying: {
    color: COLORS.successText,
  },
  hintTextWarning: {
    color: COLORS.playerGlow,
  },
  hintTextDanger: {
    color: COLORS.dangerText,
  },
  hintProgressTrack: {
    width: '100%',
    minWidth: 74,
    height: 3,
    borderRadius: 2,
    marginTop: 3,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    overflow: 'hidden',
  },
  hintProgressFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: COLORS.exitGlow,
  },
});
