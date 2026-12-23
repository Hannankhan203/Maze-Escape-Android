/**
 * Deterministic HUD layout helpers for THE ABYSS (Android).
 *
 * Pure calculations free of React Native runtime imports so both GameplayScreen
 * and Jest tests can verify spacing across compact phones, standard phones,
 * and wide tablets without drift between independent HUD offsets.
 */

export const COMPACT_TOP_HUD_MAX_WIDTH = 480;
export const COMPACT_VITALS_MAX_WIDTH = 680;
export const MIN_CENTERED_VITALS_SPAN = 332;
export const DEFAULT_BANNER_GAP = 6;

export function estimateCenteredVitalsClearance({
  windowWidth = 0,
  leftInset = 20,
  rightInset = 20,
  isCompactTopHud = false,
  topHudOverlayWidth = 0,
  estimatedStaminaGaugeWidth = 112,
}) {
  const safeLeftClusterWidth =
    topHudOverlayWidth > 0
      ? topHudOverlayWidth
      : isCompactTopHud
        ? 84
        : 154;
  const topLeftReservedWidth = leftInset + safeLeftClusterWidth + 8;
  const topRightReservedWidth = rightInset + estimatedStaminaGaugeWidth + 8;
  const centeredTopSpanWidth =
    windowWidth > 0
      ? windowWidth - 2 * Math.max(topLeftReservedWidth, topRightReservedWidth)
      : 420;

  return {
    topLeftReservedWidth,
    topRightReservedWidth,
    centeredTopSpanWidth,
  };
}

/**
 * Computes deterministic top-HUD offsets so SandboxHudStrip, CollectiblesVitalsHud,
 * LiveAbilityHotbar, and downstream banners maintain a single vertical relationship
 * across compact (<480dp), mid-compact (480–679dp), and wide (>=680dp) widths.
 */
export function computeTopHudLayout({
  windowWidth = 0,
  topInset = 12,
  leftInset = 20,
  rightInset = 20,
  isSandboxHudVisible = false,
  topHudOverlayHeight = 0,
  topHudOverlayWidth = 0,
  sandboxHudHeight = 0,
  vitalsBarHeight = 26,
  abilityStripHeight = 0,
} = {}) {
  const isCompactTopHud =
    windowWidth > 0 && windowWidth < COMPACT_TOP_HUD_MAX_WIDTH;

  const estimatedStaminaGaugeWidth = Math.max(
    106,
    Math.min(138, Math.round((windowWidth || 720) * 0.155))
  );

  const {
    topLeftReservedWidth,
    topRightReservedWidth,
    centeredTopSpanWidth,
  } = estimateCenteredVitalsClearance({
    windowWidth,
    leftInset,
    rightInset,
    isCompactTopHud,
    topHudOverlayWidth,
    estimatedStaminaGaugeWidth,
  });

  const resolvedTopHudHeight =
    topHudOverlayHeight > 0
      ? Math.round(topHudOverlayHeight)
      : isCompactTopHud
        ? 66
        : 32;

  const sandboxHudTopOffset = topInset + resolvedTopHudHeight + 6;
  const resolvedSandboxHeight = isSandboxHudVisible
    ? sandboxHudHeight > 0
      ? Math.round(sandboxHudHeight)
      : isCompactTopHud
        ? 34
        : 30
    : 0;

  const leftHudBottom = isSandboxHudVisible
    ? sandboxHudTopOffset + resolvedSandboxHeight
    : topInset + resolvedTopHudHeight;

  const isCompactVitalsLayout =
    windowWidth > 0 &&
    (windowWidth < COMPACT_VITALS_MAX_WIDTH ||
      centeredTopSpanWidth < MIN_CENTERED_VITALS_SPAN);

  // When vitals drop off the top center row (phones / narrow split widths),
  // anchor them cleanly below the entire occupied upper-left HUD cluster
  // (including SandboxHudStrip when active) so they never overlap sandbox pills.
  const vitalsTopOffset = isCompactVitalsLayout
    ? leftHudBottom + 6
    : topInset;

  const abilityStripTopOffset = vitalsTopOffset + vitalsBarHeight + 4;
  const abilityStripClearsLeftHud = abilityStripTopOffset >= leftHudBottom + 2;
  const abilityLeftObstacle = abilityStripClearsLeftHud
    ? leftInset + 8
    : topLeftReservedWidth;
  const abilityRightObstacle = topRightReservedWidth;
  const symmetricAbilitySide = Math.max(
    abilityLeftObstacle,
    abilityRightObstacle
  );
  const symmetricAbilitySpan =
    windowWidth > 0 ? windowWidth - 2 * symmetricAbilitySide : 420;
  const useSymmetricAbilityBounds = symmetricAbilitySpan >= 240;
  const abilityStripLeftBound = useSymmetricAbilityBounds
    ? symmetricAbilitySide
    : abilityLeftObstacle;
  const abilityStripRightBound = useSymmetricAbilityBounds
    ? symmetricAbilitySide
    : abilityRightObstacle;
  const abilityStripAvailableWidth =
    windowWidth > 0
      ? Math.max(
          160,
          windowWidth - abilityStripLeftBound - abilityStripRightBound
        )
      : 420;
  const abilityStripMaxWidth = Math.min(440, abilityStripAvailableWidth);
  const isAbilityStripCompact = abilityStripAvailableWidth < 320;

  const vitalsStackBottom =
    vitalsTopOffset +
    vitalsBarHeight +
    (abilityStripHeight > 0 ? abilityStripHeight + 10 : 8);

  const belowTopHudOffset = Math.max(
    vitalsStackBottom,
    isSandboxHudVisible ? leftHudBottom + 6 : 0
  );

  return {
    isCompactTopHud,
    topLeftReservedWidth,
    topRightReservedWidth,
    centeredTopSpanWidth,
    isCompactVitalsLayout,
    sandboxHudTopOffset,
    leftHudBottom,
    vitalsTopOffset,
    abilityStripTopOffset,
    abilityStripLeftBound,
    abilityStripRightBound,
    abilityStripMaxWidth,
    isAbilityStripCompact,
    belowTopHudOffset,
  };
}

/**
 * Computes Torch, Hiding, and Hazard Primary/Secondary button coordinates on the
 * right side so short landscape screens (~360dp tall) never push conditional
 * actions upward into TopRightVitalsHud or AudioSubtitlesOverlay.
 *
 * Normal-height viewports preserve the standard single-column stack verbatim.
 */
export function computeRightActionStackLayout({
  windowHeight = 0,
  topInset = 12,
  bottomInset = 16,
  rightInset = 20,
  isTouchHudVisible = true,
  isHidingActionVisible = false,
  isHazardPrimaryVisible = false,
  isHazardSecondaryVisible = false,
  isFlareEquipped = false,
  staminaHudHeight = 74,
  subtitlesEnabled = false,
  subtitleEstimatedHeight = 46,
  weaponHudHeight = 0,
  sprintButtonSize = 58,
  sprintHitPadding = 8,
  torchButtonSize = 48,
  actionButtonHeight = 40,
  actionColumnWidth = 118,
} = {}) {
  const torchButtonBottomOffset =
    bottomInset +
    12 +
    (isTouchHudVisible ? sprintButtonSize + sprintHitPadding + 10 : 0);

  const torchButtonRightOffset =
    rightInset +
    (isTouchHudVisible
      ? Math.round((sprintButtonSize - torchButtonSize) / 2)
      : 0);

  const standardHidingBottom =
    torchButtonBottomOffset + torchButtonSize + 12;
  const standardHazardPrimaryBottom =
    standardHidingBottom + (isHidingActionVisible ? actionButtonHeight + 10 : 0);
  const standardHazardSecondaryBottom =
    standardHazardPrimaryBottom +
    (isHazardPrimaryVisible ? actionButtonHeight + 10 : 0);

  const highestStandardBottom = isHazardSecondaryVisible
    ? standardHazardSecondaryBottom
    : isHazardPrimaryVisible
      ? standardHazardPrimaryBottom
      : isHidingActionVisible
        ? standardHidingBottom
        : torchButtonBottomOffset;

  const topClearance =
    topInset +
    staminaHudHeight +
    8 +
    (subtitlesEnabled ? subtitleEstimatedHeight : 0);

  const maxAllowedBottomOffset =
    windowHeight > 0
      ? windowHeight - topClearance - actionButtonHeight
      : Number.POSITIVE_INFINITY;

  // Normal viewports keep exact single-column stack layout.
  if (
    windowHeight <= 0 ||
    highestStandardBottom <= maxAllowedBottomOffset
  ) {
    return {
      isCompactRightStack: false,
      usedDualColumn: false,
      torchButtonBottomOffset,
      torchButtonRightOffset,
      hidingActionBottomOffset: standardHidingBottom,
      hidingActionRightOffset: rightInset,
      hazardPrimaryBottomOffset: standardHazardPrimaryBottom,
      hazardPrimaryRightOffset: rightInset,
      hazardSecondaryBottomOffset: standardHazardSecondaryBottom,
      hazardSecondaryRightOffset: rightInset,
      topClearance,
      maxAllowedBottomOffset,
    };
  }

  // First try compressed single-column spacing before splitting into 2 columns.
  const tightActionStep = actionButtonHeight + 6;
  const tightHidingBottom = torchButtonBottomOffset + torchButtonSize + 8;
  const tightPrimaryBottom =
    tightHidingBottom + (isHidingActionVisible ? tightActionStep : 0);
  const tightSecondaryBottom =
    tightPrimaryBottom + (isHazardPrimaryVisible ? tightActionStep : 0);
  const highestTightBottom = isHazardSecondaryVisible
    ? tightSecondaryBottom
    : isHazardPrimaryVisible
      ? tightPrimaryBottom
      : isHidingActionVisible
        ? tightHidingBottom
        : torchButtonBottomOffset;

  if (highestTightBottom <= maxAllowedBottomOffset) {
    return {
      isCompactRightStack: true,
      usedDualColumn: false,
      torchButtonBottomOffset,
      torchButtonRightOffset,
      hidingActionBottomOffset: tightHidingBottom,
      hidingActionRightOffset: rightInset,
      hazardPrimaryBottomOffset: tightPrimaryBottom,
      hazardPrimaryRightOffset: rightInset,
      hazardSecondaryBottomOffset: tightSecondaryBottom,
      hazardSecondaryRightOffset: rightInset,
      topClearance,
      maxAllowedBottomOffset,
    };
  }

  // Dual-column compact right-edge stack: keep Torch + first conditional action
  // in the primary right column, and shift overflow conditional actions to an
  // adjacent inner-right column safely above the weapon HUD.
  const visibleActions = [];
  if (isHidingActionVisible) visibleActions.push('hiding');
  if (isHazardPrimaryVisible) visibleActions.push('hazardPrimary');
  if (isHazardSecondaryVisible) visibleActions.push('hazardSecondary');

  const estimatedWeaponTopFromBottom =
    bottomInset +
    12 +
    (weaponHudHeight > 0
      ? weaponHudHeight
      : isFlareEquipped
        ? 84
        : 36);
  const col1FloorBottom = Math.max(
    torchButtonBottomOffset,
    estimatedWeaponTopFromBottom + 8
  );
  const col1RightOffset = rightInset + actionColumnWidth + 10;

  const placements = {
    hiding: { bottom: tightHidingBottom, right: rightInset },
    hazardPrimary: { bottom: tightHidingBottom, right: rightInset },
    hazardSecondary: { bottom: tightHidingBottom, right: rightInset },
  };

  let col0TopBottom = torchButtonBottomOffset + torchButtonSize + 8;
  let col1NextBottom = col1FloorBottom;

  for (let i = 0; i < visibleActions.length; i += 1) {
    const key = visibleActions[i];
    if (i === 0) {
      placements[key] = {
        bottom: Math.min(col0TopBottom, maxAllowedBottomOffset),
        right: rightInset,
      };
      col0TopBottom += tightActionStep;
    } else if (col0TopBottom <= maxAllowedBottomOffset) {
      placements[key] = {
        bottom: col0TopBottom,
        right: rightInset,
      };
      col0TopBottom += tightActionStep;
    } else {
      placements[key] = {
        bottom: Math.min(col1NextBottom, maxAllowedBottomOffset),
        right: col1RightOffset,
      };
      col1NextBottom += tightActionStep;
    }
  }

  return {
    isCompactRightStack: true,
    usedDualColumn: visibleActions.length > 1 && col0TopBottom > maxAllowedBottomOffset,
    torchButtonBottomOffset,
    torchButtonRightOffset,
    hidingActionBottomOffset: placements.hiding.bottom,
    hidingActionRightOffset: placements.hiding.right,
    hazardPrimaryBottomOffset: placements.hazardPrimary.bottom,
    hazardPrimaryRightOffset: placements.hazardPrimary.right,
    hazardSecondaryBottomOffset: placements.hazardSecondary.bottom,
    hazardSecondaryRightOffset: placements.hazardSecondary.right,
    topClearance,
    maxAllowedBottomOffset,
  };
}

/**
 * Resolves vertical top offsets for hiding status banners and toast alerts so
 * toasts stack cleanly below any visible hiding cover/leak banner and immediately
 * reclaim normal position once hiding status disappears.
 */
export function computeBannerStackOffsets({
  belowTopHudOffset = 72,
  isHidingConcealedHudVisible = false,
  isHidingLeakAlertVisible = false,
  measuredHidingBannerHeight = 0,
  bannerGap = DEFAULT_BANNER_GAP,
} = {}) {
  const isHidingBannerVisible = Boolean(
    isHidingConcealedHudVisible || isHidingLeakAlertVisible
  );
  const hidingLeakTopOffset = belowTopHudOffset;

  if (!isHidingBannerVisible) {
    return {
      isHidingBannerVisible: false,
      hidingLeakTopOffset,
      toastTopOffset: belowTopHudOffset,
    };
  }

  const estimatedBannerHeight =
    (isHidingConcealedHudVisible ? 38 : 0) +
    (isHidingLeakAlertVisible ? 26 : 0) +
    (isHidingConcealedHudVisible && isHidingLeakAlertVisible ? 4 : 0);

  const effectiveHeight =
    measuredHidingBannerHeight > 0
      ? Math.max(measuredHidingBannerHeight, estimatedBannerHeight)
      : estimatedBannerHeight;

  return {
    isHidingBannerVisible: true,
    hidingLeakTopOffset,
    toastTopOffset: belowTopHudOffset + effectiveHeight + bannerGap,
  };
}
