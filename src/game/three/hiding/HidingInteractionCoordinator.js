import { HIDING_SPOT_TYPES } from '../../mechanics/hidingConfig';
import { MetalCupboardHidingController } from './MetalCupboardHidingController';
import { ElevatedPlatformHidingController } from './ElevatedPlatformHidingController';
import { PipeCrawlspaceHidingController } from './PipeCrawlspaceHidingController';
import { MachineryHidingController } from './MachineryHidingController';
import { WallAlcoveHidingController } from './WallAlcoveHidingController';
import { HeavyCurtainsHidingController } from './HeavyCurtainsHidingController';
import { FloorHatchHidingController } from './FloorHatchHidingController';
import { StorageShelvesHidingController } from './StorageShelvesHidingController';

/**
 * Coordinates all eight archetype-specific hiding controllers behind a single
 * lifecycle surface for `NativeSceneSession`, ensuring mutually exclusive
 * activation, smooth entry/exit choreography, cutaway syncing, and safe
 * cancellation across pause, damage, maze reset, and scene disposal.
 */
export class HidingInteractionCoordinator {
  constructor(bridge) {
    this.bridge = bridge || null;
    this.isDisposed = false;

    this.metalCupboardController = new MetalCupboardHidingController(bridge);
    this.elevatedPlatformController = new ElevatedPlatformHidingController(bridge);
    this.pipeCrawlspaceController = new PipeCrawlspaceHidingController(bridge);
    this.machineryController = new MachineryHidingController(bridge);
    this.wallAlcoveController = new WallAlcoveHidingController(bridge);
    this.heavyCurtainsController = new HeavyCurtainsHidingController(bridge);
    this.floorHatchController = new FloorHatchHidingController(bridge);
    this.storageShelvesController = new StorageShelvesHidingController(bridge);

    this._controllers = [
      this.metalCupboardController,
      this.elevatedPlatformController,
      this.pipeCrawlspaceController,
      this.machineryController,
      this.wallAlcoveController,
      this.heavyCurtainsController,
      this.floorHatchController,
      this.storageShelvesController,
    ];

    this._controllersByType = {
      [HIDING_SPOT_TYPES.METAL_CUPBOARD]: this.metalCupboardController,
      [HIDING_SPOT_TYPES.ELEVATED_PLATFORM]: this.elevatedPlatformController,
      [HIDING_SPOT_TYPES.PIPE_CRAWLSPACE]: this.pipeCrawlspaceController,
      [HIDING_SPOT_TYPES.MACHINERY_HIDING]: this.machineryController,
      [HIDING_SPOT_TYPES.WALL_ALCOVE]: this.wallAlcoveController,
      [HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS]: this.heavyCurtainsController,
      [HIDING_SPOT_TYPES.FLOOR_HATCH]: this.floorHatchController,
      [HIDING_SPOT_TYPES.STORAGE_SHELVES]: this.storageShelvesController,
    };

    if (bridge && typeof bridge.attachCoordinator === 'function') {
      bridge.attachCoordinator(this);
    }
  }

  getControllerForType(spotType) {
    return this._controllersByType[spotType] || null;
  }

  getActiveController() {
    if (this.isDisposed) return null;
    for (let i = 0; i < this._controllers.length; i += 1) {
      const ctrl = this._controllers[i];
      if (ctrl && !ctrl.isDisposed && ctrl.isActive()) {
        return ctrl;
      }
    }
    return null;
  }

  getActiveSpot() {
    return this.getActiveController()?.getActiveSpot?.() || null;
  }

  getActiveSpotType() {
    return this.getActiveSpot()?.type || null;
  }

  isActive() {
    return Boolean(this.getActiveController());
  }

  isEntering() {
    return Boolean(this.getActiveController()?.isEntering?.());
  }

  isConcealed() {
    return Boolean(this.getActiveController()?.isConcealed?.());
  }

  isExiting() {
    return Boolean(this.getActiveController()?.isExiting?.());
  }

  isTransitioning() {
    return Boolean(this.getActiveController()?.isTransitioning?.());
  }

  isBlockingMovement() {
    return Boolean(this.getActiveController()?.isBlockingMovement?.());
  }

  startEntry(spotOrDescriptor, options = {}) {
    if (this.isDisposed || !this.bridge) {
      return { handled: false, action: null, reason: 'disposed' };
    }

    const active = this.getActiveController();
    if (active) {
      return {
        handled: false,
        action: null,
        reason: active.isConcealed() ? 'already_concealed' : 'transition_in_progress',
      };
    }

    const mgr = this.bridge.hidingSpotManager;
    const spot =
      spotOrDescriptor &&
      spotOrDescriptor.worldPos &&
      spotOrDescriptor.entryAnchor &&
      typeof spotOrDescriptor.enter === 'function' &&
      typeof spotOrDescriptor.getCameraPose === 'function'
        ? spotOrDescriptor
        : mgr?.getHidingSpot?.(
            typeof spotOrDescriptor === 'string'
              ? spotOrDescriptor
              : spotOrDescriptor?.id
          ) || null;

    if (!spot || spot.isDisposed) {
      return { handled: false, action: null, reason: 'invalid_spot' };
    }

    const ctrl = this.getControllerForType(spot.type);
    if (!ctrl || ctrl.isDisposed) {
      return { handled: false, action: null, reason: 'unsupported_spot_type' };
    }

    const spottedEntering =
      options?.spottedEntering !== undefined
        ? Boolean(options.spottedEntering)
        : Boolean(this.bridge._wasPlayerSpottedEnteringHiding?.(spot));

    return ctrl.startEntry(spot, {
      ...options,
      spottedEntering,
    });
  }

  startExit(options = {}) {
    if (this.isDisposed || !this.bridge) {
      return { handled: false, action: null, reason: 'disposed' };
    }

    const active = this.getActiveController();
    if (active) {
      return active.startExit(options);
    }

    if (this.bridge.hidingSpotManager?.isPlayerHiding?.()) {
      return this.bridge.hidingSpotManager.exitActiveSpot(options);
    }

    return { handled: false, action: null, reason: 'not_hiding' };
  }

  cancel(options = {}) {
    let anyCancelled = false;
    for (let i = 0; i < this._controllers.length; i += 1) {
      const ctrl = this._controllers[i];
      if (ctrl && !ctrl.isDisposed && ctrl.isActive()) {
        const res = ctrl.cancel(options);
        if (res) anyCancelled = true;
      }
    }
    return anyCancelled;
  }

  handleDamage(options = {}) {
    const active = this.getActiveController();
    if (!active) return false;
    return Boolean(active.handleDamage(options));
  }

  syncCameraModeState(options = {}) {
    if (this.isDisposed) return false;
    const active = this.getActiveController();
    if (!active) return false;
    let changed = false;
    if (typeof active.syncCameraModeState === 'function') {
      changed = Boolean(active.syncCameraModeState(options));
    }
    this.bridge?.syncPlayerVisibility?.();
    return changed;
  }

  update(dt = 0) {
    if (this.isDisposed) return false;
    const active = this.getActiveController();
    if (!active) return false;
    const res = active.update(dt);
    return Boolean(res?.active);
  }

  populateAnimatorMotion(animMotion) {
    if (!animMotion || typeof animMotion !== 'object') return;
    animMotion.metalCupboard = this.metalCupboardController?.getAnimatorPayload?.() || null;
    animMotion.elevatedPlatform =
      this.elevatedPlatformController?.getAnimatorPayload?.() || null;
    animMotion.pipeCrawlspace = this.pipeCrawlspaceController?.getAnimatorPayload?.() || null;
    animMotion.machinery = this.machineryController?.getAnimatorPayload?.() || null;
    animMotion.wallAlcove = this.wallAlcoveController?.getAnimatorPayload?.() || null;
    animMotion.heavyCurtains = this.heavyCurtainsController?.getAnimatorPayload?.() || null;
    animMotion.floorHatch = this.floorHatchController?.getAnimatorPayload?.() || null;
    animMotion.storageShelves = this.storageShelvesController?.getAnimatorPayload?.() || null;
  }

  getSnapshot() {
    const active = this.getActiveController();
    const spot = active?.getActiveSpot?.() || null;
    return {
      active: Boolean(active),
      spotId: spot?.id || null,
      spotType: spot?.type || null,
      state: active?.getState?.() || 'idle',
      isEntering: Boolean(active?.isEntering?.()),
      isConcealed: Boolean(active?.isConcealed?.()),
      isExiting: Boolean(active?.isExiting?.()),
      isTransitioning: Boolean(active?.isTransitioning?.()),
      isBlockingMovement: Boolean(active?.isBlockingMovement?.()),
      currentBodyYaw: Number.isFinite(active?._currentBodyYaw)
        ? active._currentBodyYaw
        : null,
    };
  }

  reset() {
    this.cancel({ immediate: true, reason: 'reset', placeAtEntry: false });
    this.bridge?.resetAudioDeduplication?.();
  }

  dispose() {
    if (this.isDisposed) return false;
    this.isDisposed = true;
    for (let i = 0; i < this._controllers.length; i += 1) {
      this._controllers[i]?.dispose?.();
    }
    this.bridge?.attachCoordinator?.(null);
    this.bridge = null;
    return true;
  }
}

export default HidingInteractionCoordinator;
