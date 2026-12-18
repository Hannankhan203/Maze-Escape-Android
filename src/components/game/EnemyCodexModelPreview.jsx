import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GLView } from 'expo-gl';
import * as THREE from 'three';
import { useSettingsOptional } from '../../context/SettingsContext';
import {
  CODEX_PREVIEW_STATES,
  getEnemyCodexEntry,
} from '../../game/mechanics/enemyCodexData';
import {
  buildEnemy,
  disposeEnemy,
  updateEnemyVisualState,
  updateRevenantVortexGeometry,
} from '../../game/three/buildEnemy';
import { createExpoWebGLRenderer } from '../../game/three/glRendererAdapter';
import { syncEnemyHighContrast } from '../../game/three/highContrastOutlines';
import { resolveRenderConfig } from '../../game/three/renderConfig';
import {
  acquireSharedPools,
  releaseSharedPools,
} from '../../game/three/sharedResources';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

const DEFAULT_BASE_YAW = Math.PI + 0.28;
const AUTO_ROTATE_RAD_PER_SEC = 0.42;
const DRAG_SENSITIVITY_RAD_PER_PX = 0.011;
const MAX_FRAME_DELTA_SEC = 0.05;

function disposeObjectSubtree(root) {
  if (!root) return;
  const disposedGeos = new Set();
  const disposedMats = new Set();
  root.traverse((node) => {
    if (node.geometry && !disposedGeos.has(node.geometry)) {
      disposedGeos.add(node.geometry);
      try {
        node.geometry.dispose?.();
      } catch {
        // Ignore teardown errors on lost GL context.
      }
    }
    if (node.material) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (let i = 0; i < mats.length; i += 1) {
        const mat = mats[i];
        if (mat && !disposedMats.has(mat)) {
          disposedMats.add(mat);
          try {
            mat.dispose?.();
          } catch {
            // Ignore teardown errors on lost GL context.
          }
        }
      }
    }
  });
}

function buildPedestalGroup(accentHex) {
  const pedestal = new THREE.Group();
  pedestal.name = 'codex-pedestal';

  const baseGeo = new THREE.CylinderGeometry(0.92, 1.04, 0.08, 32);
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x101826,
    roughness: 0.72,
    metalness: 0.35,
  });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.position.y = -0.04;
  pedestal.add(baseMesh);

  const ringGeo = new THREE.RingGeometry(0.84, 0.9, 40);
  const ringMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: 0.58,
    side: THREE.DoubleSide,
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.004;
  pedestal.add(ringMesh);

  pedestal.userData = { ringMat };
  return pedestal;
}

/**
 * Interactive native 3D showcase for the Enemy Codex using the real procedural
 * Android enemy builders (`buildEnemy` / `disposeEnemy`) over `expo-gl`.
 *
 * Participates in reference-counted shared pool ownership (`acquireSharedPools`
 * / `releaseSharedPools`) so Pause-menu usage leaves the mounted gameplay
 * viewport's shared pools intact while Start-screen Codex teardown cleanly
 * disposes pooled enemy geometries, materials, textures, and outlines.
 */
function EnemyCodexModelPreview({
  enemyType = 'wraith',
  previewHeight = 250,
}) {
  const settingsContext = useSettingsOptional();
  const reducedMotion = Boolean(settingsContext?.settings?.graphics?.reducedMotion);
  const highContrast = Boolean(settingsContext?.settings?.graphics?.highContrast);
  const qualityPreset =
    settingsContext?.settings?.graphics?.qualityPreset || 'balanced';

  const entry = useMemo(() => getEnemyCodexEntry(enemyType), [enemyType]);

  const [previewState, setPreviewState] = useState('patrol');
  const [glReady, setGlReady] = useState(false);
  const [glError, setGlError] = useState(null);

  const containerSizeRef = useRef({ width: 0, height: previewHeight });
  const mountedRef = useRef(true);
  const appActiveRef = useRef(AppState.currentState === 'active');
  const rafIdRef = useRef(null);
  const lastFrameTimeRef = useRef(0);
  const elapsedSecRef = useRef(0);
  const yawOffsetRef = useRef(0);
  const isDraggingRef = useRef(false);
  const dragStartYawRef = useRef(0);

  const enemyTypeRef = useRef(enemyType);
  const previewStateRef = useRef(previewState);
  const reducedMotionRef = useRef(reducedMotion);
  const highContrastRef = useRef(highContrast);
  const qualityPresetRef = useRef(qualityPreset);

  const glStateRef = useRef({
    adapter: null,
    scene: null,
    camera: null,
    turntable: null,
    pedestal: null,
    rimLight: null,
    enemyGroup: null,
    currentType: null,
    disposed: false,
  });

  useEffect(() => {
    enemyTypeRef.current = enemyType;
  }, [enemyType]);

  useEffect(() => {
    previewStateRef.current = previewState;
  }, [previewState]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    highContrastRef.current = highContrast;
  }, [highContrast]);

  useEffect(() => {
    qualityPresetRef.current = qualityPreset;
  }, [qualityPreset]);

  const renderSingleFrame = useCallback(() => {
    const state = glStateRef.current;
    if (
      state.disposed ||
      !state.adapter ||
      !state.scene ||
      !state.camera ||
      state.adapter.isContextLost()
    ) {
      return;
    }

    try {
      const surfaceMetrics = state.adapter.syncSurfaceIfChanged();
      if (surfaceMetrics && surfaceMetrics.aspect > 0) {
        state.camera.aspect = surfaceMetrics.aspect;
        state.camera.updateProjectionMatrix();
      }
      state.adapter.renderScene(state.scene, state.camera);
      state.adapter.presentFrame();
    } catch {
      // Guard against transient surface teardown during screen dismissal.
    }
  }, []);

  const applyCameraFraming = useCallback((type) => {
    const state = glStateRef.current;
    if (!state.camera || state.disposed) return;
    const codexEntry = getEnemyCodexEntry(type);
    const camCfg = codexEntry.previewCamera;
    state.camera.position.set(0, camCfg.cameraY, camCfg.distance);
    state.camera.lookAt(0, camCfg.targetY, 0);
    state.camera.updateMatrixWorld(true);
  }, []);

  const applyVisualStateToRig = useCallback((group, visualState, useHighContrast) => {
    if (!group) return;
    const isIncapacitated = visualState === 'incapacitated';
    updateEnemyVisualState(group, visualState, {
      incapacitated: isIncapacitated,
      slowed: false,
      recovering: false,
    });
    syncEnemyHighContrast(group, useHighContrast);

    const rig = group.userData?.rig;
    if (rig?.scaleGroup) {
      if (isIncapacitated) {
        rig.scaleGroup.rotation.x = 0.24;
        rig.scaleGroup.position.y = -0.14;
      } else {
        rig.scaleGroup.rotation.x = 0;
        rig.scaleGroup.position.y = 0;
      }
    }
  }, []);

  const mountEnemyRig = useCallback(
    (type) => {
      const state = glStateRef.current;
      if (state.disposed || !state.turntable) return;

      if (state.enemyGroup) {
        state.turntable.remove(state.enemyGroup);
        disposeEnemy(state.enemyGroup);
        state.enemyGroup = null;
      }

      const codexEntry = getEnemyCodexEntry(type);
      const nextPreset =
        qualityPresetRef.current === 'high' ? 'high' : 'balanced';
      const nextGroup = buildEnemy({
        type: codexEntry.type,
        id: `codex-preview-${codexEntry.type}`,
        qualityPreset: nextPreset,
        sensorLightEnabled: false,
      });

      state.enemyGroup = nextGroup;
      state.currentType = codexEntry.type;
      state.turntable.add(nextGroup);
      state.turntable.rotation.y = DEFAULT_BASE_YAW + yawOffsetRef.current;

      if (state.rimLight) {
        state.rimLight.color.setHex(codexEntry.accentHex);
      }
      if (state.pedestal?.userData?.ringMat) {
        state.pedestal.userData.ringMat.color.setHex(codexEntry.accentHex);
      }

      applyCameraFraming(codexEntry.type);
      applyVisualStateToRig(
        nextGroup,
        previewStateRef.current,
        highContrastRef.current
      );

      if (state.adapter && state.scene && state.camera) {
        try {
          state.adapter.compileScene(state.scene, state.camera);
        } catch {
          // Best-effort shader warm-up.
        }
      }

      renderSingleFrame();
    },
    [applyCameraFraming, applyVisualStateToRig, renderSingleFrame]
  );

  const stopLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    lastFrameTimeRef.current = 0;
  }, []);

  const startLoop = useCallback(() => {
    const state = glStateRef.current;
    if (
      state.disposed ||
      !state.adapter ||
      !appActiveRef.current ||
      reducedMotionRef.current ||
      rafIdRef.current !== null
    ) {
      return;
    }

    const tick = (nowMs) => {
      rafIdRef.current = null;
      const current = glStateRef.current;
      if (
        !mountedRef.current ||
        current.disposed ||
        !appActiveRef.current ||
        reducedMotionRef.current ||
        !current.adapter ||
        current.adapter.isContextLost()
      ) {
        return;
      }

      const prevMs = lastFrameTimeRef.current || nowMs;
      lastFrameTimeRef.current = nowMs;
      const dt = Math.min(
        MAX_FRAME_DELTA_SEC,
        Math.max(0.001, (nowMs - prevMs) / 1000)
      );
      elapsedSecRef.current += dt;

      if (!isDraggingRef.current && current.turntable) {
        yawOffsetRef.current += AUTO_ROTATE_RAD_PER_SEC * dt;
        current.turntable.rotation.y = DEFAULT_BASE_YAW + yawOffsetRef.current;
      }

      const group = current.enemyGroup;
      const rig = group?.userData?.rig;
      if (group && rig) {
        const isIncapacitated = previewStateRef.current === 'incapacitated';
        const t = elapsedSecRef.current;
        if (!isIncapacitated && rig.scaleGroup) {
          const hoverBob =
            current.currentType === 'wraith'
              ? Math.sin(t * 2.1) * 0.055
              : current.currentType === 'revenant'
                ? Math.sin(t * 1.4) * 0.03
                : Math.sin(t * 2.4) * 0.014;
          rig.scaleGroup.position.y = hoverBob;
        }
        if (current.currentType === 'revenant') {
          const alertBoost =
            previewStateRef.current === 'chase'
              ? 0.95
              : previewStateRef.current === 'investigate'
                ? 0.48
                : isIncapacitated
                  ? 0
                  : 0.16;
          if (rig.particleInner?.geometry) {
            updateRevenantVortexGeometry(
              rig.particleInner.geometry,
              t,
              alertBoost,
              isIncapacitated ? 0.15 : 1.0
            );
          }
          if (rig.particleOuter?.geometry) {
            updateRevenantVortexGeometry(
              rig.particleOuter.geometry,
              t * 0.85,
              alertBoost,
              isIncapacitated ? 0.15 : 1.0
            );
          }
        }
      }

      renderSingleFrame();
      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
  }, [renderSingleFrame]);

  useEffect(() => {
    mountedRef.current = true;
    const poolOwnerToken = Symbol('enemy-codex-preview');
    acquireSharedPools(poolOwnerToken);

    const sub = AppState.addEventListener('change', (nextAppState) => {
      const active = nextAppState === 'active';
      appActiveRef.current = active;
      if (!active) {
        stopLoop();
      } else if (!reducedMotionRef.current) {
        startLoop();
      } else {
        renderSingleFrame();
      }
    });

    return () => {
      mountedRef.current = false;
      sub?.remove?.();
      stopLoop();

      const state = glStateRef.current;
      state.disposed = true;

      if (state.enemyGroup) {
        state.turntable?.remove?.(state.enemyGroup);
        disposeEnemy(state.enemyGroup);
        state.enemyGroup = null;
      }
      if (state.pedestal) {
        state.scene?.remove?.(state.pedestal);
        disposeObjectSubtree(state.pedestal);
        state.pedestal = null;
      }
      if (state.scene) {
        state.scene.clear();
        state.scene = null;
      }
      if (state.adapter) {
        state.adapter.dispose();
        state.adapter = null;
      }
      state.camera = null;
      state.turntable = null;
      state.rimLight = null;
      releaseSharedPools(poolOwnerToken);
    };
  }, [renderSingleFrame, startLoop, stopLoop]);

  useEffect(() => {
    yawOffsetRef.current = 0;
    if (glReady && !glStateRef.current.disposed) {
      mountEnemyRig(enemyType);
    }
  }, [enemyType, glReady, mountEnemyRig]);

  useEffect(() => {
    const state = glStateRef.current;
    if (!glReady || state.disposed || !state.enemyGroup) return;
    applyVisualStateToRig(state.enemyGroup, previewState, highContrast);
    renderSingleFrame();
  }, [applyVisualStateToRig, glReady, highContrast, previewState, renderSingleFrame]);

  useEffect(() => {
    if (!glReady || glStateRef.current.disposed) return;
    if (reducedMotion) {
      stopLoop();
      const group = glStateRef.current.enemyGroup;
      if (group?.userData?.rig?.scaleGroup && previewStateRef.current !== 'incapacitated') {
        group.userData.rig.scaleGroup.position.y = 0;
      }
      renderSingleFrame();
    } else if (appActiveRef.current) {
      startLoop();
    }
  }, [glReady, reducedMotion, renderSingleFrame, startLoop, stopLoop]);

  const handleLayout = useCallback(
    (event) => {
      const { width, height } = event.nativeEvent.layout;
      if (!width || !height) return;
      containerSizeRef.current = { width, height };
      const state = glStateRef.current;
      if (state.adapter && state.camera && !state.disposed) {
        const metrics = state.adapter.syncSize(width, height);
        if (metrics && metrics.aspect > 0) {
          state.camera.aspect = metrics.aspect;
          state.camera.updateProjectionMatrix();
        }
        renderSingleFrame();
      }
    },
    [renderSingleFrame]
  );

  const handleContextCreate = useCallback(
    (gl) => {
      const state = glStateRef.current;
      if (!mountedRef.current || state.disposed) return;

      try {
        const renderConfig = resolveRenderConfig({
          qualityPreset: 'performance',
          antialias: true,
          fogEnabled: false,
          particlesEnabled: true,
        });
        const { width, height } = containerSizeRef.current;
        const adapter = createExpoWebGLRenderer({
          gl,
          renderConfig,
          layoutWidth: width,
          layoutHeight: height,
        });

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x070c14);

        const aspect =
          adapter.initialMetrics?.aspect > 0
            ? adapter.initialMetrics.aspect
            : width > 0 && height > 0
              ? width / height
              : 1.25;
        const camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 30);

        const hemiLight = new THREE.HemisphereLight(0xb8d4f0, 0x162030, 1.45);
        scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight(0xf1f7ff, 1.9);
        keyLight.position.set(2.2, 3.6, 3.8);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0x8aa8c8, 0.72);
        fillLight.position.set(-2.4, 1.6, 2.2);
        scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(entry.accentHex, 1.25);
        rimLight.position.set(-2.4, 2.8, -2.8);
        scene.add(rimLight);

        const turntable = new THREE.Group();
        turntable.name = 'codex-turntable';
        scene.add(turntable);

        const pedestal = buildPedestalGroup(entry.accentHex);
        scene.add(pedestal);

        state.adapter = adapter;
        state.scene = scene;
        state.camera = camera;
        state.turntable = turntable;
        state.pedestal = pedestal;
        state.rimLight = rimLight;

        setGlError(null);
        setGlReady(true);
        mountEnemyRig(enemyTypeRef.current);

        if (!reducedMotionRef.current && appActiveRef.current) {
          startLoop();
        }
      } catch (err) {
        setGlError(
          err?.message || '3D enemy preview is unavailable on this surface.'
        );
        setGlReady(false);
      }
    },
    [entry.accentHex, mountEnemyRig, startLoop]
  );

  const handleResetAngle = useCallback(() => {
    yawOffsetRef.current = 0;
    const state = glStateRef.current;
    if (state.turntable && !state.disposed) {
      state.turntable.rotation.y = DEFAULT_BASE_YAW;
      renderSingleFrame();
    }
  }, [renderSingleFrame]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gestureState) =>
          Math.abs(gestureState.dx) > 6 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.2,
        onPanResponderGrant: () => {
          isDraggingRef.current = true;
          dragStartYawRef.current = yawOffsetRef.current;
        },
        onPanResponderMove: (_, gestureState) => {
          const nextYaw =
            dragStartYawRef.current +
            gestureState.dx * DRAG_SENSITIVITY_RAD_PER_PX;
          yawOffsetRef.current = nextYaw;
          const state = glStateRef.current;
          if (state.turntable && !state.disposed) {
            state.turntable.rotation.y = DEFAULT_BASE_YAW + nextYaw;
            if (reducedMotionRef.current) {
              renderSingleFrame();
            }
          }
        },
        onPanResponderRelease: () => {
          isDraggingRef.current = false;
        },
        onPanResponderTerminate: () => {
          isDraggingRef.current = false;
        },
      }),
    [renderSingleFrame]
  );

  return (
    <View
      style={[
        styles.wrapper,
        { borderColor: entry.accentBorder },
      ]}
      testID="enemy-codex-model-preview"
    >
      <View
        style={[styles.viewportFrame, { height: previewHeight }]}
        onLayout={handleLayout}
        {...panResponder.panHandlers}
      >
        {!glError ? (
          <GLView
            style={styles.glView}
            msaaSamples={0}
            onContextCreate={handleContextCreate}
            testID="enemy-codex-glview"
          />
        ) : (
          <View style={styles.fallbackBox} testID="enemy-codex-gl-fallback">
            <Text style={[styles.fallbackTitle, { color: entry.accentColor }]}>
              {entry.name.toUpperCase()} SILHOUETTE
            </Text>
            <Text style={styles.fallbackBody}>{entry.silhouette}</Text>
          </View>
        )}

        {!glReady && !glError ? (
          <View pointerEvents="none" style={styles.loadingOverlay}>
            <ActivityIndicator size="small" color={entry.accentColor} />
            <Text style={styles.loadingText}>Rendering 3D model...</Text>
          </View>
        ) : null}

        <View pointerEvents="box-none" style={styles.topOverlayRow}>
          <View
            style={[
              styles.classBadge,
              {
                backgroundColor: entry.accentSoftBg,
                borderColor: entry.accentBorder,
              },
            ]}
          >
            <Text style={[styles.classBadgeText, { color: entry.accentColor }]}>
              {entry.classification.toUpperCase()}
            </Text>
          </View>

          <Pressable
            onPress={handleResetAngle}
            style={({ pressed }) => [
              styles.resetAngleBtn,
              pressed && styles.resetAngleBtnPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Reset 3D model view angle"
            testID="enemy-codex-reset-angle-btn"
          >
            <Text style={styles.resetAngleText}>Reset View</Text>
          </Pressable>
        </View>

        <View pointerEvents="none" style={styles.bottomHintBar}>
          <Text style={styles.bottomHintText}>
            {reducedMotion
              ? 'Drag horizontally to inspect · Reduced Motion active'
              : 'Drag horizontally to rotate 3D entity'}
          </Text>
        </View>
      </View>

      {/* State inspection bar: Patrol / Alert / Chase / Stunned */}
      <View style={styles.stateRow} accessibilityRole="tablist">
        {CODEX_PREVIEW_STATES.map((item) => {
          const selected = previewState === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => setPreviewState(item.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              testID={`enemy-codex-state-${item.id}`}
              style={({ pressed }) => [
                styles.stateBtn,
                selected && {
                  backgroundColor: entry.accentSoftBg,
                  borderColor: entry.accentBorder,
                },
                pressed && styles.stateBtnPressed,
              ]}
            >
              <Text
                style={[
                  styles.stateBtnText,
                  selected && { color: entry.accentColor },
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const MemoizedEnemyCodexModelPreview = memo(EnemyCodexModelPreview);
MemoizedEnemyCodexModelPreview.displayName = 'EnemyCodexModelPreview';

export default MemoizedEnemyCodexModelPreview;

const styles = StyleSheet.create({
  wrapper: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    backgroundColor: '#070c14',
    overflow: 'hidden',
  },
  viewportFrame: {
    width: '100%',
    backgroundColor: '#070c14',
    position: 'relative',
    overflow: 'hidden',
  },
  glView: {
    width: '100%',
    height: '100%',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[2],
    backgroundColor: 'rgba(7, 12, 20, 0.72)',
  },
  loadingText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
  },
  fallbackBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING[5],
    gap: SPACING[2],
  },
  fallbackTitle: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: 1.1,
  },
  fallbackBody: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 18,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  topOverlayRow: {
    position: 'absolute',
    top: SPACING[2.5],
    left: SPACING[2.5],
    right: SPACING[2.5],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  classBadge: {
    paddingHorizontal: SPACING[2.5],
    paddingVertical: SPACING[1],
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  classBadgeText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.bold,
    letterSpacing: 0.9,
  },
  resetAngleBtn: {
    paddingHorizontal: SPACING[2.5],
    paddingVertical: SPACING[1],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.34)',
    backgroundColor: 'rgba(8, 13, 22, 0.8)',
  },
  resetAngleBtnPressed: {
    opacity: 0.78,
  },
  resetAngleText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.textSecondary,
  },
  bottomHintBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: SPACING[3],
    paddingVertical: SPACING[1.5],
    backgroundColor: 'rgba(6, 10, 18, 0.72)',
    alignItems: 'center',
  },
  bottomHintText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: 11,
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  stateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[1.5],
    padding: SPACING[2],
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.16)',
    backgroundColor: 'rgba(10, 16, 26, 0.92)',
  },
  stateBtn: {
    flex: 1,
    minHeight: 32,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    backgroundColor: 'rgba(15, 23, 38, 0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING[1.5],
  },
  stateBtnPressed: {
    opacity: 0.82,
  },
  stateBtnText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: 11,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.textSecondary,
  },
});
