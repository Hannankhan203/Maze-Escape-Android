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

  const steamRepairState = stealthState?.steamRepairState || 'idle';
  const steamRepairActive = Boolean(stealthState?.steamRepairActive);
  const steamRepairProgress = Number.isFinite(stealthState?.steamRepairProgress)
    ? Math.max(0, Math.min(1, stealthState.steamRepairProgress))
    : 0;
  const steamRepairReachableHazardId =
    stealthState?.steamRepairReachableHazardId || null;

  const electricalWiringState = stealthState?.electricalWiringState || 'idle';
  const electricalWiringActive = Boolean(stealthState?.electricalWiringActive);
  const electricalWiringProgress = Number.isFinite(
    stealthState?.electricalWiringProgress
  )
    ? Math.max(0, Math.min(1, stealthState.electricalWiringProgress))
    : 0;
  const electricalWiringPhase = stealthState?.electricalWiringPhase || 'idle';
  const electricalWiringReachableHazardId =
    stealthState?.electricalWiringReachableHazardId || null;

  const floorGrateState = stealthState?.floorGrateState || 'idle';
  const floorGrateActive = Boolean(stealthState?.floorGrateActive);
  const floorGrateProgress = Number.isFinite(stealthState?.floorGrateProgress)
    ? Math.max(0, Math.min(1, stealthState.floorGrateProgress))
    : 0;

  const wallCollapseState = stealthState?.wallCollapseState || 'idle';
  const wallCollapseActive = Boolean(stealthState?.wallCollapseActive);
  const wallCollapseProgress = Number.isFinite(stealthState?.wallCollapseProgress)
    ? Math.max(0, Math.min(1, stealthState.wallCollapseProgress))
    : 0;

  const waterTankState = stealthState?.waterTankState || 'idle';
  const waterTankActive = Boolean(stealthState?.waterTankActive);
  const waterTankProgress = Number.isFinite(stealthState?.waterTankProgress)
    ? Math.max(0, Math.min(1, stealthState.waterTankProgress))
    : 0;

  const suspendedMachineryState = stealthState?.suspendedMachineryState || 'idle';
  const suspendedMachineryActive = Boolean(stealthState?.suspendedMachineryActive);
  const suspendedMachineryProgress = Number.isFinite(
    stealthState?.suspendedMachineryProgress
  )
    ? Math.max(0, Math.min(1, stealthState.suspendedMachineryProgress))
    : 0;

  const ventilationDuctState = stealthState?.ventilationDuctState || 'idle';
  const ventilationDuctActive = Boolean(stealthState?.ventilationDuctActive);
  const ventilationDuctProgress = Number.isFinite(
    stealthState?.ventilationDuctProgress
  )
    ? Math.max(0, Math.min(1, stealthState.ventilationDuctProgress))
    : 0;

  const nearbyHazardAction = stealthState?.nearbyHazardAction || null;
  const nearbyHazardLabel = stealthState?.nearbyHazardLabel || null;

  const hidingInteractionState = stealthState?.interactionState || 'idle';
  const hidingDenialReason = stealthState?.hidingDenialReason || null;
  const nearbyHidingPrompt = stealthState?.nearbyHidingPrompt || null;
  const exitHidingPrompt = stealthState?.exitHidingPrompt || null;
  const hidingInteractionPrompt = stealthState?.interactionPrompt || null;

  const sharedP05Fields = {
    rubbleState,
    targetedPieceId,
    carriedPieceId,
    furnitureState,
    furnitureTargetedHazardId,
    furnitureActiveHazardId,
    pipesState,
    pipesTargetedHazardId,
    pipesActiveHazardId,
    steamRepairState,
    steamRepairActive,
    steamRepairProgress,
    steamRepairReachableHazardId,
    electricalWiringState,
    electricalWiringActive,
    electricalWiringProgress,
    electricalWiringPhase,
    electricalWiringReachableHazardId,
    floorGrateState,
    floorGrateActive,
    floorGrateProgress,
    wallCollapseState,
    wallCollapseActive,
    wallCollapseProgress,
    waterTankState,
    waterTankActive,
    waterTankProgress,
    suspendedMachineryState,
    suspendedMachineryActive,
    suspendedMachineryProgress,
    ventilationDuctState,
    ventilationDuctActive,
    ventilationDuctProgress,
    progress: null,
  };

  if (hidingDenialReason) {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.INVALID_PLACEMENT,
      hintKey: null,
      hintText: hidingInteractionPrompt || 'Cannot hide right now',
    };
  }

  if (feedback || (canPlace && !placementValid)) {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.INVALID_PLACEMENT,
      hintKey: null,
      hintText: feedback || 'Placement blocked',
    };
  }

  if (furnitureFeedback) {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.INVALID_PLACEMENT,
      hintKey: null,
      hintText: furnitureFeedback,
    };
  }

  if (pipesFeedback) {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.INVALID_PLACEMENT,
      hintKey: null,
      hintText: pipesFeedback,
    };
  }

  if (hidingInteractionState === 'entering' || hidingInteractionState === 'exiting') {
    return {
      ...sharedP05Fields,
      targetedPieceId: null,
      carriedPieceId: null,
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
      hintKey: null,
      hintText:
        hidingInteractionState === 'entering'
          ? 'Entering cover...'
          : 'Exiting cover...',
    };
  }

  if (hidingInteractionState === 'concealed' || stealthState?.isHiding) {
    return {
      ...sharedP05Fields,
      targetedPieceId: null,
      carriedPieceId: null,
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      hintKey: null,
      hintText: exitHidingPrompt || 'Exit Hiding',
    };
  }

  if (steamRepairActive || steamRepairState === 'repairing') {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
      progress: steamRepairProgress,
      hintKey: null,
      hintText: 'Sealing steam pipe…',
    };
  }

  if (electricalWiringActive || electricalWiringState === 'neutralizing') {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
      progress: electricalWiringProgress,
      hintKey: null,
      hintText:
        electricalWiringPhase === 'operate' ||
        electricalWiringPhase === 'withdraw' ||
        electricalWiringPhase === 'pull_lever' ||
        electricalWiringPhase === 'neutralizing'
          ? 'Pulling breaker…'
          : 'Isolating breaker…',
    };
  }

  if (floorGrateActive || floorGrateState === 'securing') {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
      progress: floorGrateProgress,
      hintKey: null,
      hintText: 'Securing grate…',
    };
  }

  if (wallCollapseActive || wallCollapseState === 'clearing') {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
      progress: wallCollapseProgress,
      hintKey: null,
      hintText: 'Clearing masonry…',
    };
  }

  if (waterTankActive || waterTankState === 'clearing') {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
      progress: waterTankProgress,
      hintKey: null,
      hintText: 'Moving tank…',
    };
  }

  if (suspendedMachineryActive || suspendedMachineryState === 'clearing') {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
      progress: suspendedMachineryProgress,
      hintKey: null,
      hintText: 'Moving machinery…',
    };
  }

  if (ventilationDuctActive || ventilationDuctState === 'clearing') {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
      progress: ventilationDuctProgress,
      hintKey: null,
      hintText: 'Moving duct…',
    };
  }

  if (canPlace || rubbleState === 'carrying' || rubbleState === 'placing') {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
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
      ...sharedP05Fields,
      targetedPieceId: furnitureTargetedHazardId,
      carriedPieceId: furnitureActiveHazardId,
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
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
      ...sharedP05Fields,
      targetedPieceId: pipesTargetedHazardId,
      carriedPieceId: pipesActiveHazardId,
      targetState: CROSSHAIR_TARGET_STATES.CARRYING,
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
      ...sharedP05Fields,
      targetedPieceId: null,
      carriedPieceId: null,
      furnitureTargetedHazardId: null,
      furnitureActiveHazardId: null,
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

    if (canPickup) {
      return {
        ...baseWeaponFeedback,
        targetedPieceId,
        targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
        hintKey: null,
        hintText: 'Pick up rubble',
      };
    }

    if (furnitureCanGrip) {
      return {
        ...baseWeaponFeedback,
        furnitureTargetedHazardId,
        targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
        hintKey: null,
        hintText: 'Grip furniture',
      };
    }

    if (pipesCanGrip) {
      return {
        ...baseWeaponFeedback,
        pipesTargetedHazardId,
        targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
        hintKey: null,
        hintText: 'Pick up pipes',
      };
    }

    if (steamRepairReachableHazardId || nearbyHazardAction === 'seal_steam_pipe') {
      return {
        ...baseWeaponFeedback,
        targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
        hintKey: null,
        hintText: nearbyHazardLabel || 'Seal Steam Pipe',
      };
    }

    if (
      electricalWiringReachableHazardId ||
      nearbyHazardAction === 'insulate_wiring'
    ) {
      return {
        ...baseWeaponFeedback,
        targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
        hintKey: null,
        hintText: nearbyHazardLabel || 'Insulate Exposed Wiring',
      };
    }

    if (
      nearbyHazardAction === 'secure_floor_opening' ||
      nearbyHazardAction === 'clear_rubble' ||
      nearbyHazardAction === 'clear_tank' ||
      nearbyHazardAction === 'clear_machinery' ||
      nearbyHazardAction === 'clear_duct'
    ) {
      return {
        ...baseWeaponFeedback,
        targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
        hintKey: null,
        hintText:
          nearbyHazardLabel ||
          (nearbyHazardAction === 'secure_floor_opening'
            ? 'Secure Floor Opening'
            : nearbyHazardAction === 'clear_rubble'
              ? 'Clear Fallen Masonry'
              : nearbyHazardAction === 'clear_tank'
                ? 'Move Fallen Tank'
                : nearbyHazardAction === 'clear_machinery'
                  ? 'Move Fallen Machinery'
                  : 'Move Fallen Duct'),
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
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      hintKey: null,
      hintText: rubbleState === 'picking_up' ? 'Lifting rubble' : 'Pick up rubble',
    };
  }

  if (furnitureCanGrip || furnitureState === 'gripping') {
    return {
      ...sharedP05Fields,
      targetedPieceId: furnitureTargetedHazardId,
      carriedPieceId: furnitureActiveHazardId,
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      hintKey: null,
      hintText:
        furnitureState === 'gripping'
          ? 'Gripping furniture'
          : 'Grip furniture',
    };
  }

  if (pipesCanGrip || pipesState === 'gripping') {
    return {
      ...sharedP05Fields,
      targetedPieceId: pipesTargetedHazardId,
      carriedPieceId: pipesActiveHazardId,
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      hintKey: null,
      hintText:
        pipesState === 'gripping' ? 'Picking up pipes' : 'Pick up pipes',
    };
  }

  if (steamRepairReachableHazardId || nearbyHazardAction === 'seal_steam_pipe') {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      hintKey: null,
      hintText: nearbyHazardLabel || 'Seal Steam Pipe',
    };
  }

  if (
    electricalWiringReachableHazardId ||
    nearbyHazardAction === 'insulate_wiring'
  ) {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      hintKey: null,
      hintText: nearbyHazardLabel || 'Insulate Exposed Wiring',
    };
  }

  if (
    nearbyHazardAction === 'secure_floor_opening' ||
    nearbyHazardAction === 'clear_rubble' ||
    nearbyHazardAction === 'clear_tank' ||
    nearbyHazardAction === 'clear_machinery' ||
    nearbyHazardAction === 'clear_duct'
  ) {
    return {
      ...sharedP05Fields,
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      hintKey: null,
      hintText:
        nearbyHazardLabel ||
        (nearbyHazardAction === 'secure_floor_opening'
          ? 'Secure Floor Opening'
          : nearbyHazardAction === 'clear_rubble'
            ? 'Clear Fallen Masonry'
            : nearbyHazardAction === 'clear_tank'
              ? 'Move Fallen Tank'
              : nearbyHazardAction === 'clear_machinery'
                ? 'Move Fallen Machinery'
                : 'Move Fallen Duct'),
    };
  }

  if (nearbyHidingPrompt) {
    return {
      ...sharedP05Fields,
      targetedPieceId: null,
      carriedPieceId: null,
      furnitureTargetedHazardId: null,
      furnitureActiveHazardId: null,
      pipesTargetedHazardId: null,
      pipesActiveHazardId: null,
      targetState: CROSSHAIR_TARGET_STATES.VALID_TARGET,
      hintKey: null,
      hintText: nearbyHidingPrompt,
    };
  }

  return {
    ...sharedP05Fields,
    targetedPieceId: null,
    carriedPieceId: null,
    furnitureTargetedHazardId: null,
    furnitureActiveHazardId: null,
    pipesTargetedHazardId: null,
    pipesActiveHazardId: null,
    targetState: CROSSHAIR_TARGET_STATES.NORMAL,
    hintKey: null,
    hintText: null,
  };
}
