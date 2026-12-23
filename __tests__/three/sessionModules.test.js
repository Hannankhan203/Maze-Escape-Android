jest.mock('three', () => ({
  ACESFilmicToneMapping: 4,
  SRGBColorSpace: 'srgb',
  MathUtils: {
    degToRad: (deg) => (deg * Math.PI) / 180,
    radToDeg: (rad) => (rad * 180) / Math.PI,
  },
}));

import { resolveRenderConfig } from '../../src/game/three/renderConfig';
import {
  buildShaderCompileSignature,
  buildVisualConfigSignature,
  hasPendingVisualConfigChange,
  prepareMazeSwapConfig,
  resolveStagedHighFirstFrameConfig,
} from '../../src/game/three/session/visualConfigSignatures';
import {
  applyBatteryValue,
  canToggleFlashlightState,
  resolveFlashlightActiveState,
  stepFlashlightBatteryState,
} from '../../src/game/three/session/flashlightBatteryController';
import {
  MINIMAP_ENEMY_TELEMETRY_INTERVAL_MS,
  MINIMAP_TELEMETRY_INTERVAL_MS,
  createMinimapTelemetryState,
  evaluateMinimapPublishGate,
  populateMinimapFrameScratch,
  resetMinimapTelemetryState,
  shouldSkipStationaryMinimapPublish,
} from '../../src/game/three/session/minimapTelemetry';
import {
  populateDuctClearingStageAudioEvent,
  populateHazardInteractionAudioEvent,
  populateStopDuctAudioEvent,
  safeInvokeAudioCallback,
} from '../../src/game/three/session/sessionAudioCoordinator';
import {
  cancelAnimationFrameHandle,
  computeClampedFrameDelta,
  scheduleAnimationFrameHandle,
} from '../../src/game/three/session/frameScheduler';

describe('Prompt 17 — Extracted NativeSceneSession helper modules', () => {
  describe('visualConfigSignatures', () => {
    test('builds deterministic visual and shader signatures across presets', () => {
      const perf = resolveRenderConfig({ qualityPreset: 'performance' });
      const high = resolveRenderConfig({ qualityPreset: 'high' });

      expect(buildVisualConfigSignature(null)).toBe('');
      expect(buildShaderCompileSignature(null)).toBe('');

      const perfSig = buildVisualConfigSignature(perf);
      const highSig = buildVisualConfigSignature(high);
      expect(perfSig).not.toBe(highSig);
      expect(buildShaderCompileSignature(perf)).toContain('flat|');
      expect(buildShaderCompileSignature(high)).toContain('pbr|');
      expect(hasPendingVisualConfigChange(null, perfSig)).toBe(false);
      expect(hasPendingVisualConfigChange(perf, perfSig)).toBe(false);
      expect(hasPendingVisualConfigChange(high, perfSig)).toBe(true);
    });

    test('stages uncached high preset to balanced on first frame and maze swap', () => {
      const high = resolveRenderConfig({ qualityPreset: 'high' });
      const perf = resolveRenderConfig({ qualityPreset: 'performance' });

      expect(resolveStagedHighFirstFrameConfig(perf)).toBe(perf);
      const staged = resolveStagedHighFirstFrameConfig(high, { highContrast: true });
      expect(staged.presetId).toBe('balanced');
      expect(staged.highContrast).toBe(true);

      const uncachedSwap = prepareMazeSwapConfig({
        renderConfig: high,
        isHighPresetCached: false,
        flashlightActive: false,
        battery: 50,
      });
      expect(uncachedSwap.stageHighOnSwap).toBe(true);
      expect(uncachedSwap.builtConfig.presetId).toBe('balanced');
      expect(uncachedSwap.deferSwapInactiveShadow).toBe(true);

      const cachedLitSwap = prepareMazeSwapConfig({
        renderConfig: high,
        isHighPresetCached: true,
        flashlightActive: true,
        battery: 50,
      });
      expect(cachedLitSwap.stageHighOnSwap).toBe(false);
      expect(cachedLitSwap.builtConfig.presetId).toBe('high');
      expect(cachedLitSwap.deferSwapInactiveShadow).toBe(false);
    });
  });

  describe('flashlightBatteryController', () => {
    test('drains, depletes, recharges, and respects freeze/terminal guards', () => {
      const drained = stepFlashlightBatteryState({
        active: true,
        battery: 5,
        maxBattery: 100,
        drainRate: 10,
        rechargeRate: 4,
        dt: 1,
      });
      expect(drained).toEqual({
        active: false,
        battery: 0,
        depleted: true,
        changed: true,
      });

      const recharged = stepFlashlightBatteryState({
        active: false,
        battery: 40,
        maxBattery: 100,
        drainRate: 10,
        rechargeRate: 4,
        dt: 2,
      });
      expect(recharged).toEqual({
        active: false,
        battery: 48,
        depleted: false,
        changed: true,
      });

      const frozen = stepFlashlightBatteryState({
        active: true,
        battery: 75,
        maxBattery: 100,
        drainRate: 10,
        rechargeRate: 4,
        dt: 3,
        freezeBattery: true,
      });
      expect(frozen).toEqual({
        active: true,
        battery: 75,
        depleted: false,
        changed: false,
      });

      const invalidDt = stepFlashlightBatteryState({
        active: true,
        battery: 50,
        maxBattery: 100,
        drainRate: 10,
        rechargeRate: 4,
        dt: NaN,
      });
      expect(invalidDt.battery).toBe(50);
      expect(invalidDt.changed).toBe(false);
    });

    test('gates toggling, active resolution, and battery clamping', () => {
      expect(
        canToggleFlashlightState({ initialized: true, active: false, battery: 0 })
      ).toBe(false);
      expect(
        canToggleFlashlightState({
          initialized: true,
          sequenceProtected: true,
          active: false,
          battery: 80,
        })
      ).toBe(false);
      expect(
        canToggleFlashlightState({ initialized: true, active: false, battery: 80 })
      ).toBe(true);

      expect(
        resolveFlashlightActiveState({ requested: true, battery: 10 })
      ).toBe(true);
      expect(
        resolveFlashlightActiveState({ requested: true, battery: 10, hasWon: true })
      ).toBe(false);

      expect(
        applyBatteryValue({
          currentBattery: 50,
          maxBattery: 100,
          nextBattery: NaN,
          active: true,
        })
      ).toEqual({ battery: 50, active: true, depleted: false });
      expect(
        applyBatteryValue({
          currentBattery: 50,
          maxBattery: 100,
          nextBattery: 0,
          active: true,
        })
      ).toEqual({ battery: 0, active: false, depleted: true });
    });
  });

  describe('minimapTelemetry', () => {
    test('throttles steady frames, flushes discrete changes, and runs enemy heartbeat', () => {
      const state = createMinimapTelemetryState();
      state.lastPublishMs = 100;
      state.lastEnemyPublishMs = 100;
      state.lastEnemyCount = 1;
      state.lastHazardCount = 2;
      state.lastHazardSignature = 99;
      state.lastCellRow = 3;
      state.lastCellCol = 4;
      state.lastWorldX = 6;
      state.lastWorldZ = 8;
      state.lastYaw = 0.5;

      expect(
        evaluateMinimapPublishGate(state, {
          nowMs: 100 + MINIMAP_TELEMETRY_INTERVAL_MS - 1,
          enemyCount: 1,
          hazardCount: 2,
          hazardSignature: 99,
        }).shouldAttempt
      ).toBe(false);

      expect(
        evaluateMinimapPublishGate(state, {
          nowMs: 100 + 5,
          enemyCount: 1,
          hazardCount: 2,
          hazardSignature: 100,
        })
      ).toEqual({ shouldAttempt: true, immediate: true, enemyCountChanged: false });

      expect(
        shouldSkipStationaryMinimapPublish(state, {
          cellRow: 3,
          cellCol: 4,
          worldX: 6,
          worldZ: 8,
          yaw: 0.5,
          enemyCount: 1,
          nowMs: 100 + MINIMAP_TELEMETRY_INTERVAL_MS,
        })
      ).toBe(true);

      expect(
        shouldSkipStationaryMinimapPublish(state, {
          cellRow: 3,
          cellCol: 4,
          worldX: 6,
          worldZ: 8,
          yaw: 0.5,
          enemyCount: 1,
          nowMs: 100 + MINIMAP_ENEMY_TELEMETRY_INTERVAL_MS,
        })
      ).toBe(false);

      const scratch = {
        maze: null,
        playerWorldPos: { x: 0, y: 0, z: 0 },
        playerGridCell: { row: 0, col: 0 },
        yaw: 0,
        enemies: null,
        hazards: null,
        hazardManager: null,
      };
      const out = populateMinimapFrameScratch(scratch, {
        maze: { id: 'm1' },
        x: 1,
        y: 2,
        z: 3,
        cellRow: 4,
        cellCol: 5,
        yaw: 0.75,
        enemies: [],
        hazards: [],
        hazardManager: null,
      });
      expect(out).toBe(scratch);
      expect(out.playerWorldPos).toEqual({ x: 1, y: 2, z: 3 });
      expect(out.playerGridCell).toEqual({ row: 4, col: 5 });

      resetMinimapTelemetryState(state);
      expect(state.lastPublishMs).toBe(-Infinity);
      expect(state.lastEnemyCount).toBe(-1);
    });
  });

  describe('sessionAudioCoordinator', () => {
    test('isolates listener errors and populates reusable audio payloads without allocating positions', () => {
      const boom = () => {
        throw new Error('audio failure');
      };
      expect(safeInvokeAudioCallback(boom, { action: 'play' })).toBeUndefined();
      expect(
        safeInvokeAudioCallback(boom, { action: 'play' }, { returnBoolean: true })
      ).toBe(false);
      expect(
        safeInvokeAudioCallback(() => 1, { action: 'play' }, { returnBoolean: true })
      ).toBe(true);

      const ev = {};
      const worldPosScratch = { x: 0, y: 0, z: 0 };
      const listenerPos = { x: 1, y: 0, z: 2 };
      const maze = { id: 'm' };

      expect(
        populateHazardInteractionAudioEvent(ev, {
          action: 'start',
          hazardType: 'CEILING_RUBBLE',
          worldPos: { x: 5, y: 1, z: 6 },
          worldPosScratch,
          listenerPos,
          maze,
          nowMs: 1234,
        })
      ).toBe(true);
      expect(ev.worldPos).toBe(worldPosScratch);
      expect(worldPosScratch).toEqual({ x: 5, y: 1, z: 6 });
      expect(ev.action).toBe('interaction');
      expect(ev.nowMs).toBe(1234);

      expect(
        populateDuctClearingStageAudioEvent(ev, {
          stage: 'push',
          worldPosScratch,
          listenerPos,
          maze,
          nowMs: 2000,
        })
      ).toBe(true);
      expect(ev.action).toBe('duct_stage');
      expect(ev.worldPos).toBe(listenerPos);
      expect(ev.stage).toBe('push');

      expect(populateStopDuctAudioEvent(ev, { immediate: true, nowMs: 2500 })).toBe(true);
      expect(ev.action).toBe('stop_duct');
      expect(ev.immediate).toBe(true);
      expect(ev.worldPos).toBeNull();
      expect(ev.maze).toBeNull();
    });
  });

  describe('frameScheduler', () => {
    test('clamps delta time and guards request/cancel animation frame lifecycle', () => {
      expect(computeClampedFrameDelta(null, 1000, 0.05)).toEqual({
        dt: 0,
        nextLastFrameTimeMs: 1000,
      });
      expect(computeClampedFrameDelta(1000, 1016, 0.05).dt).toBeCloseTo(0.016, 5);
      expect(computeClampedFrameDelta(1000, 2000, 0.05).dt).toBe(0.05);
      expect(computeClampedFrameDelta(2000, 1500, 0.05).dt).toBe(0);

      const raf = jest.fn(() => 42);
      const caf = jest.fn();
      const cb = jest.fn();

      expect(
        scheduleAnimationFrameHandle({
          currentRafId: null,
          isDisposed: false,
          running: true,
          paused: true,
          callback: cb,
          requestFrameFn: raf,
        })
      ).toBeNull();
      expect(
        scheduleAnimationFrameHandle({
          currentRafId: 9,
          isDisposed: false,
          running: true,
          paused: false,
          callback: cb,
          requestFrameFn: raf,
        })
      ).toBe(9);
      expect(
        scheduleAnimationFrameHandle({
          currentRafId: null,
          isDisposed: false,
          running: true,
          paused: false,
          callback: cb,
          requestFrameFn: raf,
        })
      ).toBe(42);
      expect(raf).toHaveBeenCalledTimes(1);

      expect(
        cancelAnimationFrameHandle({ currentRafId: 42, cancelFrameFn: caf })
      ).toBeNull();
      expect(caf).toHaveBeenCalledWith(42);
      expect(
        cancelAnimationFrameHandle({ currentRafId: null, cancelFrameFn: caf })
      ).toBeNull();
      expect(caf).toHaveBeenCalledTimes(1);
    });
  });
});
