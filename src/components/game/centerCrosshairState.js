/**
 * Pure state helpers and constants for the Persistent Center-Screen Gameplay Crosshair.
 * Adapted for THE ABYSS Android from reference/web-first-person-mode/src/components/game/centerCrosshairState.js.
 */

import { WEAPON_SLOTS, WEAPON_STATES } from '../../game/mechanics/flareGunConfig';

export const CROSSHAIR_TARGET_STATES = Object.freeze({
  NORMAL: 'normal',
  VALID_TARGET: 'valid_target',
  CARRYING: 'carrying',
  INVALID_PLACEMENT: 'invalid_placement',
  WEAPON_READY: 'weapon_ready',
  WEAPON_AIMING: 'weapon_aiming',
  WEAPON_NEEDS_RELOAD: 'weapon_needs_reload',
});

/**
 * Pure helper that determines whether the persistent gameplay crosshair should be visible.
 */
export function resolveCrosshairVisibility({
  controlsEnabled = true,
  hasWon = false,
  isGameOver = false,
  isPaused = false,
  isTransitioning = false,
  isLevelTransitioning = false,
  isExtractionSequenceActive = false,
  showDiagnosticsModal = false,
} = {}) {
  return Boolean(
    controlsEnabled &&
      !hasWon &&
      !isGameOver &&
      !isPaused &&
      !isTransitioning &&
      !isLevelTransitioning &&
      !isExtractionSequenceActive &&
      !showDiagnosticsModal
  );
}

/**
 * Pure helper that resolves the current crosshair visual state and concise contextual hint
 * from the interaction state snapshot and authoritative weapon state.
 */
export function resolveCrosshairFeedbackState(
  stealthState = {},
  weaponState = null,
  reloadKeyLabel = 'RELOAD'
) {
  const rubbleState = stealthState?.rubbleState || 'idle';
  const canPickup = Boolean(stealthState?.rubbleCanPickup);
  const canPlace = Boolean(stealthState?.rubbleCanPlace);
  const placementValid = Boolean(stealthState?.rubblePlacementValid);
  const feedback = stealthState?.rubbleFeedback || null;
  const targetedPieceId = stealthState?.rubbleTargetedPieceId || null;
  const carriedPieceId = stealthState?.rubbleCarriedPieceId || null;

  const furnitureState = stealthState?.furnitureState || 'idle';
  const furnitureCanGrip = Boolean(stealthState?.furnitureCanGrip);
  const furnitureIsHandling = Boolean(stealthState?.furnitureIsHandling);
  const furnitureTargetedHazardId = stealthState?.furnitureTargetedHazardId || null;
  const furnitureActiveHazardId = stealthState?.furnitureActiveHazardId || null;
  const furnitureFeedback = stealthState?.furnitureFeedback || null;

  const pipesState = stealthState?.pipesState || 'idle';
  const pipesCanGrip = Boolean(stealthState?.pipesCanGrip);
  const pipesIsHandling = Boolean(stealthState?.pipesIsHandling);
  const pipesTargetedHazardId = stealthState?.pipesTargetedHazardId || null;
  const pipesActiveHazardId = stealthState?.pipesActiveHazardId || null;
  const pipesFeedback = stealthState?.pipesFeedback || null;

  const hidingInteractionState = stealthState?.interactionState || 'idle';
  const hidingDenialReason = stealthState?.hidingDenialReason || null;
  const nearbyHidingPrompt = stealthState?.nearbyHidingPrompt || null;
  const exitHidingPrompt = stealthState?.exitHidingPrompt || null;
  const hidingInteractionPrompt = stealthState?.interactionPrompt || null;

  if (hidingDenialReason) {
    return {
      targetState: CROSSHAIR_TARGET_STATES.INVALID_PLACEMENT,
      rubbleState,
      targetedPieceId,
      carriedPieceId,
      furnitureState,
      furnitureTargetedHazardId,
      furnitureActiveHazardId,
      pipesState,
      pipesTargetedHazardId,
      pipesActiveHazardId,
      hintKey: null,
      hintText: hidingInteractionPrompt || 'Cannot hide right now',
    };
  }

  if (feedback || (canPlace && !placementValid)) {
    return {
      targetState: CROSSHAIR_TARGET_STATES.INVALID_PLACEMENT,
      rubbleState,
      targetedPieceId,
      carriedPieceId,
      furnitureState,
      furnitureTargetedHazardId,
      furnitureActiveHazardId,
      pipesState,
      pipesTargetedHazardId,
      pipesActiveHazardId,
      hintKey: null,
      hintText: feedback || 'Placement blocked',
    };
  }

  if (furnitureFeedback) {
    return {
      targetState: CROSSHAIR_TARGET_STATES.INVALID_PLACEMENT,
      rubbleState,
      targetedPieceId,
      carriedPieceId,
      furnitureState,
      furnitureTargetedHazardId,
      furnitureActiveHazardId,
      pipesState,
      pipesTargetedHazardId,
      pipesActiveHazardId,
      hintKey: null,
      hintText: furnitureFeedback,
    };
  }

  if (pipesFeedback) {
    return {
      targetState: CROSSHAIR_TARGET_STATES.INVALID_PLACEMENT,
      rubbleState,
      targetedPieceId,
      carriedPieceId,
      furnitureState,
      furnitureTargetedHazardId,
      furnitureActiveHazardId,
      pipesState,
      pipesTargetedHazardId,
      pipesActiveHazardId,
      hintKey: null,
      hintText: pipesFeedback,
    };
  }

  if (hidingInteractionState === 'entering' || hidingInteractionState === 'exiting') {
    return {
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
      rubbleState,
      targetedPieceId: null,
      carriedPieceId: null,
      furnitureState,
      furnitureTargetedHazardId,
      furnitureActiveHazardId,
      pipesState,
      pipesTargetedHazardId,
      pipesActiveHazardId,
      hintKey: null,
      hintText:
        hidingInteractionState === 'entering'
          ? 'Entering cover...'
          : 'Exiting cover...',
    };
  }

  if (hidingInteractionState === 'concealed' || stealthState?.isHiding) {
    return {
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      rubbleState,
      targetedPieceId: null,
      carriedPieceId: null,
      furnitureState,
      furnitureTargetedHazardId,
      furnitureActiveHazardId,
      pipesState,
      pipesTargetedHazardId,
      pipesActiveHazardId,
      hintKey: null,
      hintText: exitHidingPrompt || 'Exit Hiding',
    };
  }

  if (canPlace || rubbleState === 'carrying' || rubbleState === 'placing') {
    return {
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
      rubbleState,
      targetedPieceId,
      carriedPieceId,
      furnitureState,
      furnitureTargetedHazardId,
      furnitureActiveHazardId,
      pipesState,
      pipesTargetedHazardId,
      pipesActiveHazardId,
      hintKey: null,
      hintText: rubbleState === 'placing' ? 'Placing rubble' : 'Place rubble',
    };
  }

  if (
    furnitureIsHandling ||
    furnitureState === 'handling' ||
    furnitureState === 'releasing'
  ) {
    return {
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
      rubbleState,
      targetedPieceId: furnitureTargetedHazardId,
      carriedPieceId: furnitureActiveHazardId,
      furnitureState,
      furnitureTargetedHazardId,
      furnitureActiveHazardId,
      pipesState,
      pipesTargetedHazardId,
      pipesActiveHazardId,
      hintKey: null,
      hintText:
        furnitureState === 'releasing' ? 'Releasing furniture' : 'Handling furniture',
    };
  }

  if (
    pipesIsHandling ||
    pipesState === 'handling' ||
    pipesState === 'releasing'
  ) {
    return {
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
      rubbleState,
      targetedPieceId: pipesTargetedHazardId,
      carriedPieceId: pipesActiveHazardId,
      furnitureState,
      furnitureTargetedHazardId,
      furnitureActiveHazardId,
      pipesState,
      pipesTargetedHazardId,
      pipesActiveHazardId,
      hintKey: null,
      hintText: pipesState === 'releasing' ? 'Placing pipes' : 'Carrying pipes',
    };
  }

  if (
    weaponState &&
    weaponState.equippedSlot === WEAPON_SLOTS.FLARE_GUN &&
    !stealthState?.isHiding &&
    !stealthState?.isHazardActive
  ) {
    const baseWeaponFeedback = {
      rubbleState,
      targetedPieceId: null,
      carriedPieceId: null,
      furnitureState,
      furnitureTargetedHazardId: null,
      furnitureActiveHazardId: null,
      pipesState,
      pipesTargetedHazardId: null,
      pipesActiveHazardId: null,
    };

    if (
      weaponState.state === WEAPON_STATES.RELOADING ||
      weaponState.isReloading
    ) {
      return {
        ...baseWeaponFeedback,
        targetState: CROSSHAIR_TARGET_STATES.WEAPON_NEEDS_RELOAD,
        hintKey: null,
        hintText: 'RELOADING...',
      };
    }

    if (!weaponState.chamberLoaded && Number(weaponState.flareAmmo) > 0) {
      return {
        ...baseWeaponFeedback,
        targetState: CROSSHAIR_TARGET_STATES.WEAPON_NEEDS_RELOAD,
        hintKey: reloadKeyLabel || 'RELOAD',
        hintText: 'RELOAD',
      };
    }

    if (weaponState.state === WEAPON_STATES.AIMING || weaponState.isAiming) {
      return {
        ...baseWeaponFeedback,
        targetState: CROSSHAIR_TARGET_STATES.WEAPON_AIMING,
        hintKey: null,
        hintText: null,
      };
    }

    if (nearbyHidingPrompt) {
      return {
        ...baseWeaponFeedback,
        targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
        hintKey: null,
        hintText: nearbyHidingPrompt,
      };
    }

    return {
      ...baseWeaponFeedback,
      targetState: CROSSHAIR_TARGET_STATES.WEAPON_READY,
      hintKey: null,
      hintText: null,
    };
  }

  if (canPickup || rubbleState === 'picking_up') {
    return {
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      rubbleState,
      targetedPieceId,
      carriedPieceId,
      furnitureState,
      furnitureTargetedHazardId,
      furnitureActiveHazardId,
      pipesState,
      pipesTargetedHazardId,
      pipesActiveHazardId,
      hintKey: null,
      hintText: rubbleState === 'picking_up' ? 'Lifting rubble' : 'Pick up rubble',
    };
  }

  if (furnitureCanGrip || furnitureState === 'gripping') {
    return {
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      rubbleState,
      targetedPieceId: furnitureTargetedHazardId,
      carriedPieceId: furnitureActiveHazardId,
      furnitureState,
      furnitureTargetedHazardId,
      furnitureActiveHazardId,
      pipesState,
      pipesTargetedHazardId,
      pipesActiveHazardId,
      hintKey: null,
      hintText:
        furnitureState === 'gripping'
          ? 'Gripping furniture'
          : 'Grip furniture',
    };
  }

  if (pipesCanGrip || pipesState === 'gripping') {
    return {
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      rubbleState,
      targetedPieceId: pipesTargetedHazardId,
      carriedPieceId: pipesActiveHazardId,
      furnitureState,
      furnitureTargetedHazardId,
      furnitureActiveHazardId,
      pipesState,
      pipesTargetedHazardId,
      pipesActiveHazardId,
      hintKey: null,
      hintText:
        pipesState === 'gripping' ? 'Picking up pipes' : 'Pick up pipes',
    };
  }

  if (nearbyHidingPrompt) {
    return {
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      rubbleState,
      targetedPieceId: null,
      carriedPieceId: null,
      furnitureState,
      furnitureTargetedHazardId: null,
      furnitureActiveHazardId: null,
      pipesState,
      pipesTargetedHazardId: null,
      pipesActiveHazardId: null,
      hintKey: null,
      hintText: nearbyHidingPrompt,
    };
  }

  return {
    targetState: CROSSHAIR_TARGET_STATES.NORMAL,
    rubbleState,
    targetedPieceId: null,
    carriedPieceId: null,
    furnitureState,
    furnitureTargetedHazardId: null,
    furnitureActiveHazardId: null,
    pipesState,
    pipesTargetedHazardId: null,
    pipesActiveHazardId: null,
    hintKey: null,
    hintText: null,
  };
}
