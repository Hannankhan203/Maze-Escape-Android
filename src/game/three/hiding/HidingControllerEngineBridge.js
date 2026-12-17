import { HIDING_SPOT_TYPES } from '../../mechanics/hidingConfig';
import { CAMERA_MODES } from '../CameraRig';

export const ENEMY_STATES = Object.freeze({
  IDLE: 'idle',
  PATROL: 'patrol',
  INVESTIGATE: 'investigate',
  SEARCH: 'search',
  CHASE: 'chase',
  ATTACK: 'attack',
});

const DEDUP_AUDIO_WINDOW_MS = 2200;

function normalizeActionForDedup(action) {
  if (action === 'eject') return 'forced_exit';
  return String(action || '');
}

/**
 * Lightweight adapter exposing the web `MazeSceneEngine` hiding surface expected
 * by all eight archetype hiding controllers, backed by `NativeSceneSession` and
 * cleanly usable with mock subsystems in unit tests.
 */
export class HidingControllerEngineBridge {
  constructor(session = null, options = {}) {
    this.session = session || null;
    this.isDisposed = false;

    this._posScratch = { x: 0, y: 0, z: 0 };
    this._fallbackPos = { x: 0, y: 0, z: 0 };
    this._audioDedupMap = new Map();
    this._nowMs =
      typeof options.nowMs === 'function' ? options.nowMs : () => Date.now();

    this._isSprintingThisTick = false;
    this._isTraversingPipe = false;
    this._playerVerticalVelocity = 0;
    this._playerGrounded = true;

    this._horrorDirectorFallback = { reducedMotion: false };
    this._performanceProfileFallback = { reducedMotion: false };

    this._onHidingStateSynced = null;
    this._coordinator = null;

    const self = this;

    // Live proxy for engine._playerWorldPos so direct property reads & writes
    // stay synchronized with PlayerController and playerGroup without drift.
    this._playerWorldPos = {
      get x() {
        const pc = self._getPlayerController();
        if (pc && !pc.isDisposed && typeof pc.getPosition === 'function') {
          return pc.getPosition(self._posScratch).x;
        }
        return self._fallbackPos.x;
      },
      set x(value) {
        const nextX = Number(value) || 0;
        self._fallbackPos.x = nextX;
        const pc = self._getPlayerController();
        if (pc && !pc.isDisposed && typeof pc.getPosition === 'function') {
          const cur = pc.getPosition(self._posScratch);
          pc.setPosition(nextX, cur.y, cur.z);
        }
      },
      get y() {
        const pc = self._getPlayerController();
        if (pc && !pc.isDisposed && typeof pc.getPosition === 'function') {
          return pc.getPosition(self._posScratch).y;
        }
        return self._fallbackPos.y;
      },
      set y(value) {
        const nextY = Number(value) || 0;
        self._fallbackPos.y = nextY;
        const pc = self._getPlayerController();
        if (pc && !pc.isDisposed && typeof pc.getPosition === 'function') {
          const cur = pc.getPosition(self._posScratch);
          pc.setPosition(cur.x, nextY, cur.z);
        }
      },
      get z() {
        const pc = self._getPlayerController();
        if (pc && !pc.isDisposed && typeof pc.getPosition === 'function') {
          return pc.getPosition(self._posScratch).z;
        }
        return self._fallbackPos.z;
      },
      set z(value) {
        const nextZ = Number(value) || 0;
        self._fallbackPos.z = nextZ;
        const pc = self._getPlayerController();
        if (pc && !pc.isDisposed && typeof pc.getPosition === 'function') {
          const cur = pc.getPosition(self._posScratch);
          pc.setPosition(cur.x, cur.y, nextZ);
        }
      },
    };

    // CameraRig proxy intercepts setHidingState/clearHidingState/updateHidingPoseHeights
    // so NativeSceneSession._hidingInteraction & grounding suppression stay in sync.
    this.cameraRig = {
      get config() {
        return self._getCameraRig()?.config || null;
      },
      getMode() {
        return (
          self._getCameraRig()?.getMode?.() ||
          self.session?.getCameraMode?.() ||
          CAMERA_MODES.FIRST_PERSON
        );
      },
      isFirstPerson() {
        return Boolean(self._getCameraRig()?.isFirstPerson?.());
      },
      isFreeLookActive() {
        return Boolean(self._getCameraRig()?.isFreeLookActive?.());
      },
      getLookDirection() {
        return self._getCameraRig()?.getLookDirection?.() || null;
      },
      setLookDirection(yaw, pitch) {
        return self._getCameraRig()?.setLookDirection?.(yaw, pitch);
      },
      setCharacterYaw(yaw) {
        if (self.session && typeof self.session._fpBodyYaw === 'number') {
          self.session._fpBodyYaw = yaw;
        }
        self._getPlayerController()?.setYaw?.(yaw);
        return self._getCameraRig()?.setCharacterYaw?.(yaw);
      },
      setPlayerPosition(x, y, z) {
        const pc = self._getPlayerController();
        if (pc && !pc.isDisposed && typeof pc.setPosition === 'function') {
          pc.setPosition(x, y, z);
        }
        self._fallbackPos.x = x;
        self._fallbackPos.y = y;
        self._fallbackPos.z = z;
        return self._getCameraRig()?.setPlayerPosition?.(x, y, z);
      },
      getHidingState() {
        return (
          self.session?._hidingInteraction ||
          self._getCameraRig()?.getHidingState?.() ||
          null
        );
      },
      setHidingState(pose) {
        if (!pose || typeof pose !== 'object') {
          return this.clearHidingState();
        }
        const activeCtrl = self._coordinator?.getActiveController?.() || null;
        const enriched = {
          ...pose,
          ...(pose.spotType === HIDING_SPOT_TYPES.FLOOR_HATCH ||
          pose.spotType === HIDING_SPOT_TYPES.ELEVATED_PLATFORM ||
          pose.spotType === HIDING_SPOT_TYPES.MACHINERY_HIDING
            ? { suppressVerticalGrounding: true }
            : {}),
          ...(activeCtrl && Number.isFinite(activeCtrl._currentBodyYaw)
            ? { playerYaw: activeCtrl._currentBodyYaw }
            : {}),
        };
        if (typeof self.session?.setHidingState === 'function') {
          const res = self.session.setHidingState(enriched);
          self._onHidingStateSynced?.(enriched);
          return res;
        }
        const pc = self._getPlayerController();
        if (
          pc &&
          !pc.isDisposed &&
          typeof pc.setVerticalGroundingSuppressed === 'function'
        ) {
          const suppress = Boolean(enriched.suppressVerticalGrounding);
          pc.setVerticalGroundingSuppressed(suppress, {
            syncFloorHeight: !suppress,
          });
        }
        return self._getCameraRig()?.setHidingState?.(enriched);
      },
      clearHidingState() {
        if (typeof self.session?.clearHidingState === 'function') {
          const res = self.session.clearHidingState();
          self._onHidingStateSynced?.(null);
          return res;
        }
        const pc = self._getPlayerController();
        if (
          pc &&
          !pc.isDisposed &&
          typeof pc.setVerticalGroundingSuppressed === 'function'
        ) {
          pc.setVerticalGroundingSuppressed(false, { syncFloorHeight: true });
        }
        return self._getCameraRig()?.clearHidingState?.();
      },
      updateHidingPoseHeights(
        eyeHeight,
        followHeight,
        followDistance,
        freeLookTargetHeight,
        tpViewHeight,
        tpViewTargetHeight,
        tpViewDistance,
        tpViewSideOffset,
        fpEyeHeight,
        fpForwardOffset
      ) {
        if (typeof self.session?.updateHidingPoseHeights === 'function') {
          return self.session.updateHidingPoseHeights(
            eyeHeight,
            followHeight,
            followDistance,
            freeLookTargetHeight,
            tpViewHeight,
            tpViewTargetHeight,
            tpViewDistance,
            tpViewSideOffset,
            fpEyeHeight,
            fpForwardOffset
          );
        }
        return self._getCameraRig()?.updateHidingPoseHeights?.(
          eyeHeight,
          followHeight,
          followDistance,
          freeLookTargetHeight,
          tpViewHeight,
          tpViewTargetHeight,
          tpViewDistance,
          tpViewSideOffset,
          fpEyeHeight,
          fpForwardOffset
        );
      },
      update(dt = 0, options = undefined) {
        return self._getCameraRig()?.update?.(dt, options);
      },
    };

    // Audio engine proxy routes controller onHidingInteraction calls into
    // NativeSceneSession._emitHidingAudioEvent while deduplicating double enter/exit cues.
    this.audioEngine = {
      onHidingInteraction(action, spotType, worldPos) {
        self.emitHidingInteractionAudio(action, spotType, worldPos);
      },
    };
  }

  attachCoordinator(coordinator) {
    this._coordinator = coordinator || null;
  }

  _getPlayerController() {
    return this.session?.playerController || null;
  }

  _getCameraRig() {
    return this.session?.cameraRig || null;
  }

  get _playerGroup() {
    return this.session?.mazeController?.playerGroup || null;
  }

  get hidingSpotManager() {
    return this.session?.mazeController?.hidingSpotManager || null;
  }

  get _currentMaze() {
    return this.session?.mazeSceneData?.maze || null;
  }

  get _motionSample() {
    return this.session?._animatorMotionScratch || null;
  }

  get _playerAnimator() {
    return this.session?.mazeController?.playerAnimator || null;
  }

  get enemyManager() {
    return this.session?.enemyManager || null;
  }

  get _activeEffects() {
    return this.session?._gameplayState?.activeEffects || null;
  }

  get health() {
    return Number.isFinite(this.session?._gameplayState?.health)
      ? this.session._gameplayState.health
      : 100;
  }

  get isGameOver() {
    return Boolean(this.session?._isGameOver);
  }

  get hasWon() {
    return Boolean(this.session?._hasWon);
  }

  get isPaused() {
    return Boolean(this.session?._paused);
  }

  get horrorDirector() {
    if (this.session?.horrorDirector && !this.session.horrorDirector.isDisposed) {
      return this.session.horrorDirector;
    }
    if (this.session?._renderConfig) {
      this._horrorDirectorFallback.reducedMotion = Boolean(
        this.session._renderConfig.reducedMotion
      );
    }
    return this._horrorDirectorFallback;
  }

  get performanceProfile() {
    if (this.session?._renderConfig) {
      this._performanceProfileFallback.reducedMotion = Boolean(
        this.session._renderConfig.reducedMotion
      );
    }
    return this._performanceProfileFallback;
  }

  getCameraMode() {
    return (
      this.session?.getCameraMode?.() ||
      this._getCameraRig()?.getMode?.() ||
      CAMERA_MODES.FIRST_PERSON
    );
  }

  isLevelTransitionActive() {
    return Boolean(this.session?.isLevelTransitionActive?.());
  }

  isSpawnSequenceActive() {
    return Boolean(this.session?.isSpawnSequenceActive?.());
  }

  isExtractionSequenceActive() {
    return Boolean(this.session?.isExtractionSequenceActive?.());
  }

  isHazardBlockingHidingEntry() {
    return Boolean(this.session?._hazardInteraction?.active);
  }

  isAnyHazardInteractionActive() {
    return Boolean(this.session?._hazardInteraction?.active);
  }

  _syncHidingSpotColliders() {
    return Boolean(this.session?.mazeController?.syncHidingSpotColliders?.());
  }

  _syncFlashlightRig() {
    this.session?._syncFlashlightRig?.();
  }

  _updateFlashlightShadowCache() {
    this.session?._updateFlashlightShadowCache?.();
  }

  syncPlayerVisibility() {
    const coordinator = this._coordinator;
    const isTp =
      this.getCameraMode() === CAMERA_MODES.THIRD_PERSON ||
      Boolean(this.session?._cameraVisibilityHandoff?.active &&
        this.session?._cameraVisibilityHandoff?.direction === 'to-fp');

    if (coordinator) {
      const ctrl = coordinator.getActiveController?.();
      const spot = ctrl?.getActiveSpot?.();
      if (spot && !spot.isDisposed) {
        if (typeof ctrl.getDoorCutawayOpacity === 'function') {
          if (ctrl === coordinator.metalCupboardController) {
            const visible = ctrl.isConcealed() || ctrl.getState() === 'entering_close_door';
            spot.setDoorCutawayOpacity?.(isTp && visible ? ctrl.getDoorCutawayOpacity() : 1);
          } else if (ctrl === coordinator.machineryController) {
            const visible = ctrl.isConcealed() || ctrl.getState() === 'entering_close_door';
            spot.setDoorCutawayOpacity?.(isTp && visible ? ctrl.getDoorCutawayOpacity() : 1);
          } else if (ctrl === coordinator.floorHatchController) {
            const visible = ctrl.isConcealed() || ctrl.getState() === 'entering_close_hatch';
            spot.setDoorCutawayOpacity?.(isTp && visible ? ctrl.getDoorCutawayOpacity() : 1);
          } else if (ctrl === coordinator.storageShelvesController) {
            const visible = ctrl.isConcealed() || ctrl.getState() === 'entering_settle';
            spot.setDoorCutawayOpacity?.(isTp && visible ? ctrl.getDoorCutawayOpacity() : 1);
          }
        }
        if (typeof ctrl.getCurtainCutawayOpacity === 'function') {
          const visible = ctrl.isConcealed() || ctrl.getState() === 'entering_settle';
          spot.setCurtainCutawayOpacity?.(isTp && visible ? ctrl.getCurtainCutawayOpacity() : 1);
        }
      }
    }

    if (this.session) {
      this.session._applyPresentationAndWeaponSync?.(0, null);
    }
  }

  _notifyStealthChange(force = false) {
    if (!this.session) return;
    this.session._syncMovementLockToController?.();
    this.session._publishWeaponHud?.(Boolean(force));
    this.session._publishSpecialCameraState?.(Boolean(force));
  }

  _tryHandleHidingDenial(spot, options = {}) {
    if (!spot || spot.isDisposed) {
      return { handled: false, action: null, reason: 'invalid_spot' };
    }
    const mgr = this.hidingSpotManager;
    if (mgr && typeof mgr._entryBlocker === 'function') {
      const blocked = mgr._entryBlocker(spot, options);
      if (blocked) {
        return {
          handled: false,
          action: null,
          reason: typeof blocked === 'string' ? blocked : blocked.reason || 'blocked',
        };
      }
    }
    if (typeof this.session?._tryHandleHidingDenial === 'function') {
      const sessionDenial = this.session._tryHandleHidingDenial(spot, options);
      if (sessionDenial) {
        return sessionDenial;
      }
    }
    if (mgr && typeof mgr._entryValidator === 'function' && !options?.bypassThreatValidation) {
      const denial = mgr._entryValidator(spot, options);
      if (denial) {
        this.emitHidingAudioEvent({
          action: 'hide_denied',
          spotId: spot.id,
          spotType: spot.type,
          worldPos: spot.worldPos,
          reason: denial.reason || 'threat',
        });
        return {
          handled: true,
          action: 'hide_denied',
          denied: true,
          ...denial,
        };
      }
    }
    return null;
  }

  _wasPlayerSpottedEnteringHiding(targetSpot = null) {
    const resolvedSpot =
      targetSpot ||
      this._coordinator?.getActiveSpot?.() ||
      this.hidingSpotManager?.getActiveSpot?.() ||
      null;
    if (typeof this.session?._wasPlayerSpottedEnteringHiding === 'function') {
      return Boolean(this.session._wasPlayerSpottedEnteringHiding(resolvedSpot));
    }
    return false;
  }

  _notifyEnemiesOnHidingExit(spot = null, options = {}) {
    const resolvedSpot =
      spot ||
      this._coordinator?.getActiveSpot?.() ||
      this.hidingSpotManager?.getActiveSpot?.() ||
      null;
    if (typeof this.session?._notifyEnemiesOnHidingExit === 'function') {
      this.session._notifyEnemiesOnHidingExit(resolvedSpot, options);
    }
  }

  emitSound(position = null, range = 5.5, duration = 0.6, meta = null) {
    return this.session?.emitSound?.(position, range, duration, meta) || null;
  }

  /**
   * Deduplicates `enter`/`exit`/`forced_exit` events emitted by both `HidingSpotAgent`
   * (when committing `enterSpot`/`exitActiveSpot`) and archetype choreography controllers
   * (on startEntry/startExit) within a 2.2s window per spot & canonical action.
   */
  shouldDispatchHidingAudioEvent(payload) {
    if (!payload || !payload.action) return false;
    const action = payload.action;
    if (
      action !== 'enter' &&
      action !== 'exit' &&
      action !== 'forced_exit' &&
      action !== 'eject'
    ) {
      return true;
    }

    const spotKey = payload.spotId || payload.spotType || 'global';
    const canonical = normalizeActionForDedup(action);
    const key = `${spotKey}:${canonical}`;
    const now = this._nowMs();
    const lastMs = this._audioDedupMap.get(key);
    if (Number.isFinite(lastMs) && now - lastMs < DEDUP_AUDIO_WINDOW_MS) {
      return false;
    }
    this._audioDedupMap.set(key, now);
    return true;
  }

  emitHidingAudioEvent(payload) {
    if (!payload || !this.shouldDispatchHidingAudioEvent(payload)) {
      return false;
    }
    this.session?._emitHidingAudioEvent?.(payload);
    return true;
  }

  emitHidingInteractionAudio(action, spotType, worldPos = null) {
    const activeSpot =
      this._coordinator?.getActiveSpot?.() ||
      this.hidingSpotManager?.getActiveSpot?.() ||
      null;
    const canonicalAction = action === 'eject' ? 'forced_exit' : action;
    const config = activeSpot?.config || null;
    const subtitle =
      canonicalAction === 'enter'
        ? config?.subtitles?.enter || null
        : canonicalAction === 'forced_exit'
          ? config?.subtitles?.eject || null
          : canonicalAction === 'exit'
            ? config?.subtitles?.exit || null
            : null;
    this.emitHidingAudioEvent({
      action: canonicalAction,
      spotId: activeSpot?.id || spotType || 'active',
      spotType: spotType || activeSpot?.type || null,
      worldPos: worldPos || activeSpot?.entryAnchor || activeSpot?.worldPos || null,
      subtitle,
    });
  }

  resetAudioDeduplication() {
    this._audioDedupMap.clear();
  }

  dispose() {
    if (this.isDisposed) return false;
    this.isDisposed = true;
    this._audioDedupMap.clear();
    this._coordinator = null;
    this._onHidingStateSynced = null;
    this.session = null;
    return true;
  }
}

export default HidingControllerEngineBridge;
