import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  PixelRatio,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  MINIMAP_COLORS,
  MINIMAP_DEFAULT_HEIGHT,
  MINIMAP_DEFAULT_WIDTH,
  MINIMAP_PADDING,
  applyMinimapRevealEffects,
  buildDiscoveredTerrainRuns,
  buildMinimapSnapshot,
  computeMinimapPlayerCoords,
  computeMinimapProjection,
  createExplorationState,
  isCellDiscovered,
  resolveMinimapDpr,
  resolveVisibleMinimapEnemies,
  resolveVisibleMinimapHazards,
} from '../../game/mechanics/minimap';
import {
  DEFAULT_MAX_WAYFINDER_HINTS,
  WAYFINDER_HINT_DURATION_MS,
  computeWayfinderHint,
  formatWayfinderHintFromResolved,
  resolveWayfinderObjectiveTarget,
} from '../../game/mechanics/wayfinder';
import {
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
} from '../../theme/tokens';

const MINIMAP_ASPECT_RATIO = 160 / 130;
const ENEMY_ANIMATION_REDRAW_MS = 128;

export function resolveAuthoritativeMinimapLevel(currentLevel, maze) {
  if (Number.isInteger(currentLevel) && currentLevel >= 1) {
    return currentLevel;
  }
  if (Number.isInteger(maze?.level) && maze.level >= 1) {
    return maze.level;
  }
  if (Number.isInteger(maze?.currentLevel) && maze.currentLevel >= 1) {
    return maze.currentLevel;
  }
  return 1;
}

/**
 * Computes responsive landscape dimensions matching `.maze-minimap` CSS breakpoints
 * (`MINIMAP_VISUAL_REFERENCE.md`), clamping proportionally only if a compact phone
 * leaves less vertical clearance above touch controls.
 */
export function computeResponsiveMinimapDimensions(
  windowWidth,
  windowHeight,
  maxAllowedHeight = null
) {
  const safeW =
    Number.isFinite(windowWidth) && windowWidth > 0 ? windowWidth : 800;
  const safeH =
    Number.isFinite(windowHeight) && windowHeight > 0 ? windowHeight : 400;

  const isCompactHeight = safeH <= 620;
  const minScale = isCompactHeight ? 104 : 124;
  const maxScale = isCompactHeight ? 160 : 184;
  const heightRatio = isCompactHeight ? 0.18 : 0.19;
  const rawWidth = Math.min(safeW * 0.11, safeH * heightRatio);
  let width = Math.round(Math.max(minScale, Math.min(maxScale, rawWidth)));
  let height = Math.round(width / MINIMAP_ASPECT_RATIO);

  if (
    Number.isFinite(maxAllowedHeight) &&
    maxAllowedHeight > 48 &&
    height > maxAllowedHeight
  ) {
    height = Math.floor(maxAllowedHeight);
    width = Math.max(76, Math.round(height * MINIMAP_ASPECT_RATIO));
  }

  return {
    width,
    height,
    isNarrowViewport: safeW <= 860,
    isCompactHeight,
  };
}

function normalizeYawDegrees(yawRad) {
  const safeYaw = Number.isFinite(yawRad) ? yawRad : 0;
  const rawDeg = (-safeYaw * 180) / Math.PI;
  const wrapped = ((((rawDeg + 180) % 360) + 360) % 360) - 180;
  return wrapped;
}

function computeWayfinderRotationDeg(direction) {
  switch (direction) {
    case 'east':
      return '90deg';
    case 'south':
      return '180deg';
    case 'west':
      return '270deg';
    case 'north':
    default:
      return '0deg';
  }
}

const TerrainLayer = memo(function TerrainLayer({
  runs,
  cellSize,
  offsetX,
  offsetY,
}) {
  if (!Array.isArray(runs) || runs.length === 0 || !(cellSize > 0)) {
    return null;
  }
  const tileH = cellSize + 0.35;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {runs.map((run) => (
        <View
          key={run.key}
          style={{
            position: 'absolute',
            left: offsetX + run.colStart * cellSize,
            top: offsetY + run.row * cellSize,
            width: run.colSpan * cellSize + 0.35,
            height: tileH,
            backgroundColor: run.isWall
              ? MINIMAP_COLORS.wall
              : MINIMAP_COLORS.corridor,
          }}
        />
      ))}
    </View>
  );
});

const CollectibleMarker = memo(function CollectibleMarker({
  item,
  x,
  y,
  cellSize,
}) {
  const itemRadius = Math.max(1.8, cellSize * 0.22);

  switch (item.type) {
    case 'health_capsule': {
      const arm = Math.max(2.1, itemRadius * 1.15);
      const thick = Math.max(1.2, arm * 0.45);
      return (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: x,
            top: y,
            width: 0,
            height: 0,
          }}
        >
          <View
            style={{
              position: 'absolute',
              left: -arm,
              top: -thick / 2,
              width: arm * 2,
              height: thick,
              backgroundColor: '#f43f5e',
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: -thick / 2,
              top: -arm,
              width: thick,
              height: arm * 2,
              backgroundColor: '#f43f5e',
            }}
          />
        </View>
      );
    }

    case 'soul_shards': {
      const r = Math.max(2.2, itemRadius * 1.2);
      const side = r * 1.32;
      return (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: x - side / 2,
            top: y - side / 2,
            width: side,
            height: side,
            backgroundColor: '#a855f7',
            borderWidth: 0.85,
            borderColor: '#e9d5ff',
            transform: [{ scaleX: 0.72 }, { rotate: '45deg' }],
          }}
        />
      );
    }

    case 'energy_cell': {
      const bw = Math.max(2.2, itemRadius * 1.05);
      const bh = Math.max(3.0, itemRadius * 1.45);
      const capH = Math.max(0.9, bh * 0.2);
      const capW = bw * 0.56;
      return (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: x,
            top: y,
            width: 0,
            height: 0,
          }}
        >
          <View
            style={{
              position: 'absolute',
              left: -capW / 2,
              top: -bh / 2 - capH,
              width: capW,
              height: capH,
              backgroundColor: '#fbbf24',
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: -bw / 2,
              top: -bh / 2,
              width: bw,
              height: bh,
              backgroundColor: '#10b981',
              borderWidth: 0.75,
              borderColor: '#a7f3d0',
            }}
          />
        </View>
      );
    }

    case 'echo_reveal': {
      const outerR = itemRadius * 1.35;
      return (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: x,
            top: y,
            width: 0,
            height: 0,
          }}
        >
          <View
            style={{
              position: 'absolute',
              left: -outerR,
              top: -outerR,
              width: outerR * 2,
              height: outerR * 2,
              borderRadius: outerR,
              borderWidth: 0.85,
              borderColor: '#e0f2fe',
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: -itemRadius,
              top: -itemRadius,
              width: itemRadius * 2,
              height: itemRadius * 2,
              borderRadius: itemRadius,
              backgroundColor: '#38bdf8',
            }}
          />
        </View>
      );
    }

    case 'time_fragment': {
      const r = Math.max(2.1, itemRadius * 1.15);
      return (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: x,
            top: y,
            width: 0,
            height: 0,
          }}
        >
          <View
            style={{
              position: 'absolute',
              left: -r,
              top: -r,
              width: 0,
              height: 0,
              borderLeftWidth: r,
              borderRightWidth: r,
              borderTopWidth: r,
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderTopColor: '#ec4899',
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: -r,
              top: 0,
              width: 0,
              height: 0,
              borderLeftWidth: r,
              borderRightWidth: r,
              borderBottomWidth: r,
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderBottomColor: '#ec4899',
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: -r,
              top: -r,
              width: r * 2,
              height: 0.8,
              backgroundColor: '#fbcfe8',
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: -r,
              top: r - 0.8,
              width: r * 2,
              height: 0.8,
              backgroundColor: '#fbcfe8',
            }}
          />
        </View>
      );
    }

    case 'watchers_eye': {
      const rxEye = Math.max(2.6, itemRadius * 1.35);
      const ryEye = Math.max(1.6, itemRadius * 0.85);
      const eyeSize = ryEye * 1.5;
      const pupilR = Math.max(1, itemRadius * 0.42);
      return (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: x,
            top: y,
            width: 0,
            height: 0,
          }}
        >
          <View
            style={{
              position: 'absolute',
              left: -eyeSize / 2,
              top: -eyeSize / 2,
              width: eyeSize,
              height: eyeSize,
              backgroundColor: '#8b5cf6',
              borderWidth: 0.8,
              borderColor: '#ddd6fe',
              transform: [
                { scaleX: rxEye / Math.max(1, ryEye) },
                { rotate: '45deg' },
              ],
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: -pupilR,
              top: -pupilR,
              width: pupilR * 2,
              height: pupilR * 2,
              borderRadius: pupilR,
              backgroundColor: '#fde047',
            }}
          />
        </View>
      );
    }

    case 'echo_pulse': {
      const outerR = itemRadius * 1.3;
      const coreR = itemRadius * 0.65;
      return (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: x,
            top: y,
            width: 0,
            height: 0,
          }}
        >
          <View
            style={{
              position: 'absolute',
              left: -outerR,
              top: -outerR,
              width: outerR * 2,
              height: outerR * 2,
              borderRadius: outerR,
              borderWidth: 1.1,
              borderColor: '#06b6d4',
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: -coreR,
              top: -coreR,
              width: coreR * 2,
              height: coreR * 2,
              borderRadius: coreR,
              backgroundColor: '#67e8f9',
            }}
          />
        </View>
      );
    }

    case 'spirit_lantern': {
      const r = Math.max(2.2, itemRadius * 1.2);
      return (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: x,
            top: y,
            width: 0,
            height: 0,
          }}
        >
          <View
            style={{
              position: 'absolute',
              left: -r * 0.8,
              top: -r,
              width: 0,
              height: 0,
              borderLeftWidth: r * 0.8,
              borderRightWidth: r * 0.8,
              borderBottomWidth: r * 0.8,
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderBottomColor: '#fef3c7',
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: -r * 0.65,
              top: -r * 0.25,
              width: r * 1.3,
              height: r * 1.25,
              backgroundColor: '#fbbf24',
              borderWidth: 0.9,
              borderColor: '#fef3c7',
            }}
          />
        </View>
      );
    }

    case 'spectral_compass': {
      const r = itemRadius * 1.1;
      return (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: x - r,
            top: y - r,
            width: r * 2,
            height: r * 2,
            borderRadius: r,
            backgroundColor: '#3b82f6',
            borderWidth: 0.85,
            borderColor: '#bfdbfe',
          }}
        />
      );
    }

    case 'phantom_veil': {
      const r = itemRadius * 1.05;
      return (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: x - r,
            top: y - r,
            width: r * 2,
            height: r * 2,
            borderRadius: r,
            backgroundColor: '#22d3ee',
            borderWidth: 0.85,
            borderColor: '#cffafe',
          }}
        />
      );
    }

    case 'warding_charm': {
      const r = Math.max(2.1, itemRadius * 1.15);
      return (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: x,
            top: y,
            width: 0,
            height: 0,
          }}
        >
          <View
            style={{
              position: 'absolute',
              left: -r * 0.78,
              top: -r * 0.75,
              width: r * 1.56,
              height: r * 1.15,
              backgroundColor: '#f59e0b',
              borderWidth: 0.85,
              borderColor: '#fef3c7',
              borderTopLeftRadius: 2,
              borderTopRightRadius: 2,
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: -r * 0.72,
              top: r * 0.3,
              width: 0,
              height: 0,
              borderLeftWidth: r * 0.72,
              borderRightWidth: r * 0.72,
              borderTopWidth: r * 0.72,
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderTopColor: '#f59e0b',
            }}
          />
        </View>
      );
    }

    default:
      return (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: x - itemRadius,
            top: y - itemRadius,
            width: itemRadius * 2,
            height: itemRadius * 2,
            borderRadius: itemRadius,
            backgroundColor: '#fbbf24',
          }}
        />
      );
  }
});

const EnemyMarker = memo(function EnemyMarker({
  enemy,
  x,
  y,
  cellSize,
}) {
  const enemyR = Math.max(2.3, cellSize * 0.3);
  const isEyeReveal = enemy.visibilityReason === 'watchers_eye';
  const enemyType = enemy.type || 'wraith';

  if (enemyType === 'revenant') {
    const revR = enemyR * 1.18;
    const outerR = revR * 1.24;
    const shieldW = revR * 1.72;
    const shieldH = revR * 1.2;
    const tipH = revR * 0.78;
    const coreR = Math.max(1.1, revR * 0.28);

    const outerStroke = isEyeReveal
      ? 'rgba(217, 70, 239, 0.85)'
      : 'rgba(251, 146, 60, 0.85)';
    const shieldFill = isEyeReveal ? '#a855f7' : '#dc2626';
    const shieldStroke = isEyeReveal ? '#fae8ff' : '#fcd34d';
    const coreFill = isEyeReveal ? '#faf5ff' : '#fde68a';

    return (
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: x,
          top: y,
          width: 0,
          height: 0,
        }}
      >
        <View
          style={{
            position: 'absolute',
            left: -outerR,
            top: -outerR,
            width: outerR * 2,
            height: outerR * 2,
            borderRadius: outerR,
            borderWidth: 1.15,
            borderColor: outerStroke,
          }}
        />
        <View
          style={{
            position: 'absolute',
            left: -shieldW / 2,
            top: -revR * 0.88,
            width: shieldW,
            height: shieldH,
            backgroundColor: shieldFill,
            borderWidth: 1.05,
            borderColor: shieldStroke,
            borderTopLeftRadius: revR * 0.35,
            borderTopRightRadius: revR * 0.35,
          }}
        />
        <View
          style={{
            position: 'absolute',
            left: -shieldW * 0.45,
            top: revR * 0.24,
            width: 0,
            height: 0,
            borderLeftWidth: shieldW * 0.45,
            borderRightWidth: shieldW * 0.45,
            borderTopWidth: tipH,
            borderLeftColor: 'transparent',
            borderRightColor: 'transparent',
            borderTopColor: shieldFill,
          }}
        />
        <View
          style={{
            position: 'absolute',
            left: -coreR,
            top: revR * 0.06 - coreR,
            width: coreR * 2,
            height: coreR * 2,
            borderRadius: coreR,
            backgroundColor: coreFill,
          }}
        />
      </View>
    );
  }

  const outerR = enemyR * 1.25;
  const starSize = enemyR * 1.48;
  const outerStroke = isEyeReveal
    ? 'rgba(192, 132, 252, 0.78)'
    : 'rgba(244, 63, 94, 0.78)';
  const starFill = isEyeReveal ? '#c084fc' : '#e11d48';
  const starStroke = isEyeReveal ? '#f3e8ff' : '#fecdd3';

  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: 0,
        height: 0,
      }}
    >
      <View
        style={{
          position: 'absolute',
          left: -outerR,
          top: -outerR,
          width: outerR * 2,
          height: outerR * 2,
          borderRadius: outerR,
          borderWidth: 0.9,
          borderColor: outerStroke,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: -starSize / 2,
          top: -starSize / 2,
          width: starSize,
          height: starSize,
          backgroundColor: starFill,
          borderWidth: 0.85,
          borderColor: starStroke,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: -starSize / 2,
          top: -starSize / 2,
          width: starSize,
          height: starSize,
          backgroundColor: starFill,
          borderWidth: 0.85,
          borderColor: starStroke,
          transform: [{ rotate: '45deg' }],
        }}
      />
    </View>
  );
});

const Minimap3D = forwardRef(function Minimap3D(
  {
    maze = null,
    runId = 1,
    currentLevel = null,
    playerCell = null,
    items = [],
    keycards = [],
    echoPath = [],
    activeEffects = null,
    hazards = null,
    enemies = null,
    objectivesEnabled = false,
    isExitLocked = false,
    controlsEnabled = true,
    wayfinderEnabled = true,
    spiritLanternActive = false,
    echoRevealActive = false,
    watchersEyeActive = false,
    spectralCompassActive = false,
    maxAllowedHeight = null,
    testID = 'maze-minimap',
  },
  ref
) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const dimensions = useMemo(
    () =>
      computeResponsiveMinimapDimensions(
        windowWidth,
        windowHeight,
        maxAllowedHeight
      ),
    [windowWidth, windowHeight, maxAllowedHeight]
  );

  const resolvedLevel = resolveAuthoritativeMinimapLevel(currentLevel, maze);
  const runKey = `${resolvedLevel}-${maze?.id || 'none'}-${maze?.seed ?? 's'}-${runId}`;

  const explorationRef = useRef(null);
  const liveMotionRef = useRef({
    runKey,
    cell: playerCell,
    worldPos: null,
    yaw: 0,
    enemies: null,
    hazards: null,
  });
  const lastRevealSigRef = useRef('');
  const lastSceneSigRef = useRef('');
  const lastEnemyRedrawMsRef = useRef(0);
  const canvasSizeRef = useRef({
    width: Math.max(1, dimensions.width - 6),
    height: Math.max(1, dimensions.height - 6),
  });
  const wayfinderRouteCacheRef = useRef({ key: '', resolved: null });
  const hintTimeoutRef = useRef(null);

  // Imperative 60fps player motion values (never cause React re-renders)
  const playerXAnim = useRef(new Animated.Value(0)).current;
  const playerYAnim = useRef(new Animated.Value(0)).current;
  const playerYawDegAnim = useRef(new Animated.Value(0)).current;
  const playerYawRotate = useMemo(
    () =>
      playerYawDegAnim.interpolate({
        inputRange: [-180, 180],
        outputRange: ['-180deg', '180deg'],
      }),
    [playerYawDegAnim]
  );

  const hintRemainingRef = useRef({
    runKey,
    remaining: DEFAULT_MAX_WAYFINDER_HINTS,
  });

  const [hintState, setHintState] = useState({
    runKey,
    remaining: DEFAULT_MAX_WAYFINDER_HINTS,
    isOpen: false,
    activeHint: null,
  });

  // Scoped visual snapshot for layers that only change on cell/reveal/item/enemy updates
  const [sceneSnapshot, setSceneSnapshot] = useState({
    projection: null,
    terrainRuns: [],
    echoDots: [],
    startMarker: null,
    exitMarker: null,
    visibleHazards: [],
    visibleItems: [],
    visibleKeycards: [],
    visibleEnemies: [],
    wayfinderOverlay: null,
    activeHintLabel: null,
    isEchoActive: false,
    isCompassActive: false,
    isLanternActive: false,
  });

  const effectiveCell = playerCell || maze?.start || null;
  const effRow = effectiveCell?.row ?? -1;
  const effCol = effectiveCell?.col ?? -1;

  const keycardsSig = useMemo(() => {
    if (!Array.isArray(keycards) || keycards.length === 0) return '';
    let s = String(keycards.length);
    for (let i = 0; i < keycards.length; i += 1) {
      const k = keycards[i];
      s += `|${k?.id || ''}:${k?.row ?? ''},${k?.col ?? ''}`;
    }
    return s;
  }, [keycards]);

  const liveWayfinderTarget = useMemo(() => {
    if (!wayfinderEnabled || !maze || effRow < 0 || effCol < 0) return null;
    const cell = { row: effRow, col: effCol };
    return computeWayfinderHint({
      maze,
      playerCell: cell,
      keycards,
      objectivesEnabled,
      isExitLocked,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    wayfinderEnabled,
    maze,
    effRow,
    effCol,
    keycardsSig,
    objectivesEnabled,
    isExitLocked,
  ]);

  const isHintBannerOpen =
    wayfinderEnabled &&
    hintState.runKey === runKey &&
    Boolean(hintState.isOpen || hintState.activeHint);

  const activeHint = isHintBannerOpen
    ? liveWayfinderTarget?.found
      ? liveWayfinderTarget
      : hintState.activeHint
    : null;

  const resolvedSpiritLantern = Boolean(
    spiritLanternActive || (activeEffects?.spiritLanternRemainingMs || 0) > 0
  );
  const resolvedEchoReveal = Boolean(
    echoRevealActive || (activeEffects?.echoRevealRemainingMs || 0) > 0
  );
  const resolvedWatchersEye = Boolean(
    watchersEyeActive || (activeEffects?.watchersEyeRemainingMs || 0) > 0
  );
  const resolvedSpectralCompass = Boolean(
    spectralCompassActive ||
      (activeEffects?.spectralCompassRemainingMs || 0) > 0
  );

  const minimapActiveEffects = useMemo(
    () => ({
      spiritLanternRemainingMs: resolvedSpiritLantern ? 1 : 0,
      echoRevealRemainingMs: resolvedEchoReveal ? 1 : 0,
      watchersEyeRemainingMs: resolvedWatchersEye ? 1 : 0,
      spectralCompassRemainingMs: resolvedSpectralCompass ? 1 : 0,
    }),
    [
      resolvedSpiritLantern,
      resolvedEchoReveal,
      resolvedWatchersEye,
      resolvedSpectralCompass,
    ]
  );

  const latestDataRef = useRef({
    maze,
    runKey,
    resolvedLevel,
    playerCell,
    items,
    keycards,
    echoPath,
    activeEffects: minimapActiveEffects,
    hazards,
    enemies,
    objectivesEnabled,
    isExitLocked,
    wayfinderEnabled,
    activeHint,
    liveWayfinderTarget,
    spiritLanternActive: resolvedSpiritLantern,
    echoRevealActive: resolvedEchoReveal,
    watchersEyeActive: resolvedWatchersEye,
    spectralCompassActive: resolvedSpectralCompass,
  });

  latestDataRef.current = {
    maze,
    runKey,
    resolvedLevel,
    playerCell,
    items,
    keycards,
    echoPath,
    activeEffects: minimapActiveEffects,
    hazards,
    enemies,
    objectivesEnabled,
    isExitLocked,
    wayfinderEnabled,
    activeHint,
    liveWayfinderTarget,
    spiritLanternActive: resolvedSpiritLantern,
    echoRevealActive: resolvedEchoReveal,
    watchersEyeActive: resolvedWatchersEye,
    spectralCompassActive: resolvedSpectralCompass,
  };

  useEffect(() => {
    const motionRef = liveMotionRef;
    const expRef = explorationRef;
    const revealSigRef = lastRevealSigRef;
    const sceneSigRef = lastSceneSigRef;
    return () => {
      if (hintTimeoutRef.current) {
        clearTimeout(hintTimeoutRef.current);
        hintTimeoutRef.current = null;
      }
      expRef.current = null;
      revealSigRef.current = '';
      sceneSigRef.current = '';
      motionRef.current = {
        runKey: '',
        cell: null,
        worldPos: null,
        yaw: 0,
        enemies: null,
        hazards: null,
      };
    };
  }, []);

  useEffect(() => {
    if (!wayfinderEnabled) {
      if (hintTimeoutRef.current) {
        clearTimeout(hintTimeoutRef.current);
        hintTimeoutRef.current = null;
      }
      setHintState((prev) =>
        prev.isOpen || prev.activeHint
          ? { ...prev, isOpen: false, activeHint: null }
          : prev
      );
    }
  }, [wayfinderEnabled]);

  const ensureExploration = useCallback((data) => {
    if (!data?.maze) return null;
    if (
      !explorationRef.current ||
      explorationRef.current.runKey !== data.runKey
    ) {
      const nextExp = createExplorationState(data.maze);
      nextExp.runKey = data.runKey;
      explorationRef.current = nextExp;
      liveMotionRef.current = {
        runKey: data.runKey,
        cell: data.playerCell || data.maze.start || null,
        worldPos: null,
        yaw: 0,
        enemies: null,
        hazards: null,
      };
      lastRevealSigRef.current = '';
      lastSceneSigRef.current = '';
      wayfinderRouteCacheRef.current = { key: '', resolved: null };
    }
    return explorationRef.current;
  }, []);

  const syncMinimapVisuals = useCallback(
    (force = false) => {
      const data = latestDataRef.current;
      if (!data.maze) return;

      const exploration = ensureExploration(data);
      if (!exploration) return;

      const motion = liveMotionRef.current;
      const coords = computeMinimapPlayerCoords(
        data.maze,
        motion.cell || data.maze.start,
        motion.worldPos,
        motion.yaw
      );
      const activeCell = { row: coords.row, col: coords.col };
      motion.cell = activeCell;

      const revealSig = `${data.runKey}|${activeCell.row},${activeCell.col}|${data.spiritLanternActive ? 1 : 0}${data.echoRevealActive ? 1 : 0}${data.spectralCompassActive ? 1 : 0}|${data.items.length}|${data.keycards.length}|${data.echoPath?.length || 0}`;
      if (force || revealSig !== lastRevealSigRef.current) {
        lastRevealSigRef.current = revealSig;
        applyMinimapRevealEffects(exploration, data.maze, {
          playerCell: activeCell,
          activeEffects: data.activeEffects,
          echoPath: data.echoPath,
          items: data.items,
          keycards: data.keycards,
          spiritLanternActive: data.spiritLanternActive,
          echoRevealActive: data.echoRevealActive,
          spectralCompassActive: data.spectralCompassActive,
        });
      }

      const logicalWidth = Math.max(
        1,
        Math.round(canvasSizeRef.current.width || MINIMAP_DEFAULT_WIDTH)
      );
      const logicalHeight = Math.max(
        1,
        Math.round(canvasSizeRef.current.height || MINIMAP_DEFAULT_HEIGHT)
      );
      const projection = computeMinimapProjection(
        data.maze,
        logicalWidth,
        logicalHeight,
        MINIMAP_PADDING
      );
      if (!projection) return;

      // Update imperative 60fps player translation & heading angle immediately (zero React re-render)
      const px = projection.offsetX + coords.colFrac * projection.cellSize;
      const py = projection.offsetY + coords.rowFrac * projection.cellSize;
      playerXAnim.setValue(px);
      playerYAnim.setValue(py);
      playerYawDegAnim.setValue(normalizeYawDegrees(coords.yaw));

      let currentWayfinder = null;
      if (data.wayfinderEnabled) {
        const keycardList = Array.isArray(data.keycards) ? data.keycards : [];
        let kSig = String(keycardList.length);
        for (let i = 0; i < keycardList.length; i += 1) {
          const k = keycardList[i];
          kSig += `,${k?.row ?? ''}:${k?.col ?? ''}`;
        }
        const routeKey = `${data.runKey}|${activeCell.row},${activeCell.col}|${Boolean(data.objectivesEnabled)}|${Boolean(data.isExitLocked)}|${kSig}`;
        let resolvedRoute = wayfinderRouteCacheRef.current.resolved;
        if (wayfinderRouteCacheRef.current.key !== routeKey || !resolvedRoute) {
          resolvedRoute = resolveWayfinderObjectiveTarget({
            maze: data.maze,
            playerCell: activeCell,
            keycards: keycardList,
            objectivesEnabled: data.objectivesEnabled,
            isExitLocked: data.isExitLocked,
          });
          wayfinderRouteCacheRef.current.key = routeKey;
          wayfinderRouteCacheRef.current.resolved = resolvedRoute;
        }
        currentWayfinder = formatWayfinderHintFromResolved(resolvedRoute, {
          maze: data.maze,
          playerCell: activeCell,
          playerWorldPos: motion.worldPos,
          yaw: coords.yaw,
          objectivesEnabled: data.objectivesEnabled,
          isExitLocked: data.isExitLocked,
        });
      }

      const activeEnemies = motion.enemies ?? data.enemies;
      const activeHazards = motion.hazards ?? data.hazards ?? data.maze?.hazards;
      const hasEnemies = Boolean(
        activeEnemies &&
          (Array.isArray(activeEnemies)
            ? activeEnemies.length > 0
            : (activeEnemies.size || 0) > 0)
      );

      let enemyBucket = 'ne';
      if (hasEnemies) {
        const nowMs = Date.now();
        if (
          force ||
          nowMs - lastEnemyRedrawMsRef.current >= ENEMY_ANIMATION_REDRAW_MS
        ) {
          lastEnemyRedrawMsRef.current = nowMs;
        }
        enemyBucket = `${data.watchersEyeActive ? 'eye' : 'los'}:${Math.floor(lastEnemyRedrawMsRef.current / ENEMY_ANIMATION_REDRAW_MS)}:${activeCell.row},${activeCell.col}`;
      }

      const dpr = resolveMinimapDpr(PixelRatio.get());
      const resolvedWayfinder =
        data.activeHint || (data.wayfinderEnabled ? currentWayfinder : null);
      const isBeaconActive = Boolean(data.activeHint);
      const activeHintLabel =
        isBeaconActive && data.wayfinderEnabled
          ? currentWayfinder?.found
            ? currentWayfinder.label
            : data.activeHint?.label || null
          : null;
      const wfSig = resolvedWayfinder
        ? `${resolvedWayfinder.direction || 'here'}:${resolvedWayfinder.targetType || ''}:${isBeaconActive ? 1 : 0}:${activeHintLabel || ''}`
        : 'none';
      const effectSig = `${data.spiritLanternActive ? 1 : 0}${data.echoRevealActive ? 1 : 0}${data.watchersEyeActive ? 1 : 0}${data.spectralCompassActive ? 1 : 0}`;

      const sceneSig = `${data.runKey}|${logicalWidth}x${logicalHeight}@${dpr}|${exploration.discoveredCount}|${data.items.length}|${data.keycards.length}|${data.echoPath?.length || 0}|${data.objectivesEnabled ? 1 : 0}|${data.isExitLocked ? 1 : 0}|${effectSig}|${wfSig}|${enemyBucket}`;

      if (!force && sceneSig === lastSceneSigRef.current) {
        return;
      }
      lastSceneSigRef.current = sceneSig;

      const terrainRuns = buildDiscoveredTerrainRuns(data.maze, exploration);

      const isEchoActive = Boolean(data.echoRevealActive);
      const echoDots = [];
      if (isEchoActive && Array.isArray(data.echoPath) && data.echoPath.length > 0) {
        for (let i = 0; i < data.echoPath.length; i += 1) {
          const step = data.echoPath[i];
          if (!step || !isCellDiscovered(exploration, step.row, step.col)) {
            continue;
          }
          echoDots.push({
            key: `echo-${i}-${step.row}-${step.col}`,
            row: step.row,
            col: step.col,
          });
        }
      }

      const startMarker =
        data.maze.start &&
        isCellDiscovered(exploration, data.maze.start.row, data.maze.start.col)
          ? { row: data.maze.start.row, col: data.maze.start.col }
          : null;

      const exitMarker =
        data.maze.exit &&
        isCellDiscovered(exploration, data.maze.exit.row, data.maze.exit.col)
          ? {
              row: data.maze.exit.row,
              col: data.maze.exit.col,
              locked: Boolean(data.objectivesEnabled && data.isExitLocked),
            }
          : null;

      const visibleHazards = activeHazards
        ? resolveVisibleMinimapHazards({
            maze: data.maze,
            exploration,
            hazards: activeHazards,
          })
        : [];

      const visibleItems = Array.isArray(data.items)
        ? data.items.filter(
            (item) => item && isCellDiscovered(exploration, item.row, item.col)
          )
        : [];

      const visibleKeycards =
        data.objectivesEnabled && Array.isArray(data.keycards)
          ? data.keycards.filter(
              (k) => k && isCellDiscovered(exploration, k.row, k.col)
            )
          : [];

      const visibleEnemies = activeEnemies
        ? resolveVisibleMinimapEnemies({
            maze: data.maze,
            exploration,
            enemies: activeEnemies,
            playerCell: activeCell,
            playerWorldPos: motion.worldPos,
            watchersEyeActive: data.watchersEyeActive,
            activeEffects: data.activeEffects,
          })
        : [];

      const wayfinderOverlay =
        resolvedWayfinder &&
        resolvedWayfinder.direction &&
        resolvedWayfinder.direction !== 'here'
          ? {
              direction: resolvedWayfinder.direction,
              targetType: resolvedWayfinder.targetType || 'exit',
              isBeaconActive,
            }
          : null;

      setSceneSnapshot({
        projection,
        terrainRuns,
        echoDots,
        startMarker,
        exitMarker,
        visibleHazards,
        visibleItems,
        visibleKeycards,
        visibleEnemies,
        wayfinderOverlay,
        activeHintLabel,
        isEchoActive,
        isCompassActive: Boolean(data.spectralCompassActive),
        isLanternActive: Boolean(data.spiritLanternActive),
      });
    },
    [ensureExploration, playerXAnim, playerYAnim, playerYawDegAnim]
  );

  useEffect(() => {
    const isRunChange = liveMotionRef.current.runKey !== runKey;
    if (isRunChange) {
      liveMotionRef.current = {
        runKey,
        cell: playerCell || maze?.start || null,
        worldPos: null,
        yaw: 0,
        enemies: null,
        hazards: null,
      };
      if (hintTimeoutRef.current) {
        clearTimeout(hintTimeoutRef.current);
        hintTimeoutRef.current = null;
      }
      hintRemainingRef.current = {
        runKey,
        remaining: DEFAULT_MAX_WAYFINDER_HINTS,
      };
      setHintState({
        runKey,
        remaining: DEFAULT_MAX_WAYFINDER_HINTS,
        isOpen: false,
        activeHint: null,
      });
    } else if (playerCell) {
      liveMotionRef.current.cell = playerCell;
    }
    syncMinimapVisuals(isRunChange);
  }, [
    maze,
    runKey,
    playerCell,
    items,
    keycards,
    echoPath,
    minimapActiveEffects,
    hazards,
    enemies,
    objectivesEnabled,
    isExitLocked,
    wayfinderEnabled,
    activeHint,
    resolvedSpiritLantern,
    resolvedEchoReveal,
    resolvedWatchersEye,
    resolvedSpectralCompass,
    syncMinimapVisuals,
  ]);

  const handleCanvasLayout = useCallback(
    (event) => {
      const layout = event?.nativeEvent?.layout;
      if (!layout || layout.width <= 0 || layout.height <= 0) return;
      const w = Math.round(layout.width);
      const h = Math.round(layout.height);
      if (
        canvasSizeRef.current.width === w &&
        canvasSizeRef.current.height === h
      ) {
        return;
      }
      canvasSizeRef.current = { width: w, height: h };
      syncMinimapVisuals(true);
    },
    [syncMinimapVisuals]
  );

  const triggerHint = useCallback(() => {
    if (!controlsEnabled || !wayfinderEnabled) return null;
    const data = latestDataRef.current;
    if (!data.maze) return null;

    if (hintRemainingRef.current.runKey !== data.runKey) {
      hintRemainingRef.current = {
        runKey: data.runKey,
        remaining: DEFAULT_MAX_WAYFINDER_HINTS,
      };
    }

    const currentRemaining = hintRemainingRef.current.remaining;
    if (currentRemaining <= 0) {
      return null;
    }

    const currentCell =
      liveMotionRef.current.cell || playerCell || data.maze.start;
    const hint = computeWayfinderHint({
      maze: data.maze,
      playerCell: currentCell,
      playerWorldPos: liveMotionRef.current.worldPos,
      yaw: liveMotionRef.current.yaw,
      keycards: data.keycards,
      objectivesEnabled: data.objectivesEnabled,
      isExitLocked: data.isExitLocked,
    });

    if (!hint.found) return null;

    const nextRemaining = Math.max(0, currentRemaining - 1);
    hintRemainingRef.current = {
      runKey: data.runKey,
      remaining: nextRemaining,
    };

    setHintState({
      runKey: data.runKey,
      remaining: nextRemaining,
      isOpen: true,
      activeHint: hint,
    });

    if (hintTimeoutRef.current) {
      clearTimeout(hintTimeoutRef.current);
    }
    const scheduledKey = data.runKey;
    hintTimeoutRef.current = setTimeout(() => {
      hintTimeoutRef.current = null;
      setHintState((prev) =>
        prev.runKey === scheduledKey
          ? { ...prev, isOpen: false, activeHint: null }
          : prev
      );
    }, WAYFINDER_HINT_DURATION_MS);

    return hint;
  }, [controlsEnabled, wayfinderEnabled, playerCell]);

  useImperativeHandle(
    ref,
    () => ({
      syncFrame(frameData) {
        if (!frameData) return;
        if (frameData.playerGridCell) {
          liveMotionRef.current.cell = frameData.playerGridCell;
        }
        if (frameData.playerWorldPos) {
          liveMotionRef.current.worldPos = frameData.playerWorldPos;
        }
        if (Number.isFinite(frameData.yaw)) {
          liveMotionRef.current.yaw = frameData.yaw;
        }
        if (frameData.enemies !== undefined) {
          liveMotionRef.current.enemies = frameData.enemies;
        } else if (frameData.enemyManager?.enemies) {
          liveMotionRef.current.enemies = frameData.enemyManager.enemies;
        }
        if (frameData.hazards !== undefined) {
          liveMotionRef.current.hazards = frameData.hazards;
        } else if (frameData.hazardManager?.hazards) {
          liveMotionRef.current.hazards = frameData.hazardManager.hazards;
        }

        syncMinimapVisuals(false);
      },
      triggerHint,
      getExplorationState() {
        return ensureExploration(latestDataRef.current);
      },
      getSnapshot(options = {}) {
        const data = latestDataRef.current;
        const exploration = ensureExploration(data);
        if (!data.maze || !exploration) return null;
        const motion = liveMotionRef.current;
        return buildMinimapSnapshot({
          maze: data.maze,
          exploration,
          playerCell: motion.cell || data.maze.start,
          playerWorldPos: motion.worldPos,
          yaw: motion.yaw,
          items: data.items,
          keycards: data.keycards,
          hazards:
            options.includeHazards !== false
              ? (motion.hazards ?? data.hazards ?? data.maze.hazards)
              : undefined,
          enemies: motion.enemies ?? data.enemies,
          watchersEyeActive: data.watchersEyeActive,
          activeEffects: data.activeEffects,
          includeThreatVisibility: Boolean(options.includeThreatVisibility),
          objectivesEnabled: data.objectivesEnabled,
          isExitLocked: data.isExitLocked,
          activeHint: data.activeHint || data.liveWayfinderTarget,
        });
      },
      getWayfinderState() {
        const data = latestDataRef.current;
        const currentRemaining =
          hintState.runKey === data.runKey
            ? hintState.remaining
            : DEFAULT_MAX_WAYFINDER_HINTS;
        return {
          wayfinderEnabled: Boolean(data.wayfinderEnabled),
          remainingHints: currentRemaining,
          activeHint: data.activeHint,
          target: data.liveWayfinderTarget,
        };
      },
    }),
    [
      ensureExploration,
      hintState.remaining,
      hintState.runKey,
      syncMinimapVisuals,
      triggerHint,
    ]
  );

  if (!maze) {
    return null;
  }

  const {
    projection,
    terrainRuns,
    echoDots,
    startMarker,
    exitMarker,
    visibleHazards,
    visibleItems,
    visibleKeycards,
    visibleEnemies,
    wayfinderOverlay,
    activeHintLabel,
    isCompassActive,
    isLanternActive,
  } = sceneSnapshot;
  const resolvedHintBannerText = activeHintLabel || activeHint?.label || null;

  const cellSize = projection?.cellSize || 0;
  const offsetX = projection?.offsetX || 0;
  const offsetY = projection?.offsetY || 0;

  // Derived player overlay geometry
  const ringRadius = Math.max(6, cellSize * 0.95);
  const compassR = Math.max(8, cellSize * 1.85);
  const lanternR = Math.max(10, cellSize * 2.2);
  const coneLen = Math.max(7, cellSize * 1.45);
  const coneHalf = Math.max(3.5, cellSize * 0.6);
  const arrowSize = Math.max(3.2, cellSize * 0.44);

  const arrowOuterHalf = arrowSize * 0.85 + 1.1;
  const arrowOuterH = arrowSize * 2.15 + 2.1;
  const arrowOuterTop = -arrowSize * 1.35 - 1.1;
  const arrowInnerHalf = arrowSize * 0.85;
  const arrowInnerH = arrowSize * 2.15;
  const arrowInnerTop = -arrowSize * 1.35;

  const startR = Math.max(2, cellSize * 0.24);
  const exitR = Math.max(2.6, cellSize * 0.34);
  const exitInnerR = Math.max(1.1, exitR * 0.45);
  const echoR = Math.max(1.1, cellSize * 0.16);
  const hazR = Math.max(1.9, cellSize * 0.24);
  const keyR = Math.max(2.3, cellSize * 0.28);

  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[
        styles.container,
        {
          width: dimensions.width,
          height: dimensions.height,
        },
      ]}
      testID={testID}
    >
      {activeHint && resolvedHintBannerText ? (
        <View
          pointerEvents="none"
          style={[
            styles.hintBanner,
            dimensions.isNarrowViewport && styles.hintBannerNarrow,
            {
              maxWidth: dimensions.isNarrowViewport
                ? Math.min(192, Math.round(windowWidth * 0.55))
                : Math.min(224, Math.round(windowWidth * 0.52)),
            },
          ]}
          testID="minimap-wayfinder-hint-banner"
        >
          <Text
            style={[
              styles.hintBannerText,
              dimensions.isNarrowViewport && styles.hintBannerTextNarrow,
            ]}
          >
            {resolvedHintBannerText}
          </Text>
        </View>
      ) : null}

      <View pointerEvents="none" style={styles.body}>
        <View
          pointerEvents="none"
          onLayout={handleCanvasLayout}
          style={styles.canvasSurface}
          testID="minimap-canvas-surface"
        >
          {/* Layer 1 & 2: Explored Wall & Corridor Terrain Runs */}
          <TerrainLayer
            runs={terrainRuns}
            cellSize={cellSize}
            offsetX={offsetX}
            offsetY={offsetY}
          />

          {/* Layer 3: Echo Reveal Path Dots */}
          {cellSize > 0 &&
            echoDots.map((dot) => {
              const ex = offsetX + (dot.col + 0.5) * cellSize;
              const ey = offsetY + (dot.row + 0.5) * cellSize;
              return (
                <View
                  key={dot.key}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: ex - echoR,
                    top: ey - echoR,
                    width: echoR * 2,
                    height: echoR * 2,
                    borderRadius: echoR,
                    backgroundColor: MINIMAP_COLORS.echoDot,
                  }}
                />
              );
            })}

          {/* Layer 4: Discovered Start Elevator */}
          {cellSize > 0 && startMarker ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: offsetX + (startMarker.col + 0.5) * cellSize - startR,
                top: offsetY + (startMarker.row + 0.5) * cellSize - startR,
                width: startR * 2,
                height: startR * 2,
                borderWidth: 1.25,
                borderColor: MINIMAP_COLORS.startBorder,
              }}
              testID="minimap-start-marker"
            />
          ) : null}

          {/* Layer 5: Discovered Exit Gate (Locked/Unlocked with non-color symbol) */}
          {cellSize > 0 && exitMarker ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: offsetX + (exitMarker.col + 0.5) * cellSize - exitR,
                top: offsetY + (exitMarker.row + 0.5) * cellSize - exitR,
                width: exitR * 2,
                height: exitR * 2,
                backgroundColor: exitMarker.locked
                  ? MINIMAP_COLORS.exitLockedFill
                  : MINIMAP_COLORS.exitUnlockedFill,
                borderWidth: 1,
                borderColor: exitMarker.locked
                  ? MINIMAP_COLORS.exitLockedBorder
                  : MINIMAP_COLORS.exitUnlockedBorder,
                alignItems: 'center',
                justifyContent: 'center',
              }}
              testID="minimap-exit-marker"
            >
              {exitMarker.locked ? (
                <View
                  style={{
                    width: exitR * 1.1,
                    height: 1,
                    backgroundColor: MINIMAP_COLORS.exitLockedBorder,
                  }}
                />
              ) : (
                <View
                  style={{
                    width: exitInnerR * 2,
                    height: exitInnerR * 2,
                    borderRadius: exitInnerR,
                    borderWidth: 1,
                    borderColor: MINIMAP_COLORS.exitUnlockedBorder,
                  }}
                />
              )}
            </View>
          ) : null}

          {/* Layer 6: Discovered Hazards (Inverted Warning Triangle) */}
          {cellSize > 0 &&
            visibleHazards.map((haz) => {
              const hx = offsetX + (haz.col + 0.5) * cellSize;
              const hy = offsetY + (haz.row + 0.5) * cellSize;
              const isDisabled = haz.state === 'disabled';
              const outerW = hazR * 0.85 + 0.8;
              const outerH = hazR * 1.6 + 1.2;
              const innerW = hazR * 0.85;
              const innerH = hazR * 1.6;
              return (
                <View
                  key={haz.id}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: hx,
                    top: hy,
                    width: 0,
                    height: 0,
                  }}
                >
                  <View
                    style={{
                      position: 'absolute',
                      left: -outerW,
                      top: -hazR * 0.7 - 0.5,
                      width: 0,
                      height: 0,
                      borderLeftWidth: outerW,
                      borderRightWidth: outerW,
                      borderTopWidth: outerH,
                      borderLeftColor: 'transparent',
                      borderRightColor: 'transparent',
                      borderTopColor: isDisabled
                        ? MINIMAP_COLORS.hazardDisabledBorder
                        : MINIMAP_COLORS.hazardActiveBorder,
                    }}
                  />
                  <View
                    style={{
                      position: 'absolute',
                      left: -innerW,
                      top: -hazR * 0.7,
                      width: 0,
                      height: 0,
                      borderLeftWidth: innerW,
                      borderRightWidth: innerW,
                      borderTopWidth: innerH,
                      borderLeftColor: 'transparent',
                      borderRightColor: 'transparent',
                      borderTopColor: isDisabled
                        ? MINIMAP_COLORS.hazardDisabledFill
                        : MINIMAP_COLORS.hazardActiveFill,
                    }}
                  />
                </View>
              );
            })}

          {/* Layer 7: Discovered Collectibles */}
          {cellSize > 0 &&
            visibleItems.map((item, idx) => (
              <CollectibleMarker
                key={item.id || `item-${item.row}-${item.col}-${idx}`}
                item={item}
                x={offsetX + (item.col + 0.5) * cellSize}
                y={offsetY + (item.row + 0.5) * cellSize}
                cellSize={cellSize}
              />
            ))}

          {/* Layer 8: Discovered Keycards (Upward Cyan Triangle) */}
          {cellSize > 0 &&
            visibleKeycards.map((keycard, idx) => {
              const kx = offsetX + (keycard.col + 0.5) * cellSize;
              const ky = offsetY + (keycard.row + 0.5) * cellSize;
              const outerW = keyR * 0.9 + 0.85;
              const outerH = keyR * 1.8 + 1.3;
              const innerW = keyR * 0.9;
              const innerH = keyR * 1.8;
              return (
                <View
                  key={keycard.id || `key-${keycard.row}-${keycard.col}-${idx}`}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: kx,
                    top: ky,
                    width: 0,
                    height: 0,
                  }}
                >
                  <View
                    style={{
                      position: 'absolute',
                      left: -outerW,
                      top: -keyR - 0.8,
                      width: 0,
                      height: 0,
                      borderLeftWidth: outerW,
                      borderRightWidth: outerW,
                      borderBottomWidth: outerH,
                      borderLeftColor: 'transparent',
                      borderRightColor: 'transparent',
                      borderBottomColor: MINIMAP_COLORS.keycardBorder,
                    }}
                  />
                  <View
                    style={{
                      position: 'absolute',
                      left: -innerW,
                      top: -keyR,
                      width: 0,
                      height: 0,
                      borderLeftWidth: innerW,
                      borderRightWidth: innerW,
                      borderBottomWidth: innerH,
                      borderLeftColor: 'transparent',
                      borderRightColor: 'transparent',
                      borderBottomColor: MINIMAP_COLORS.keycardFill,
                    }}
                  />
                </View>
              );
            })}

          {/* Layer 9: Visibility-Filtered Enemies */}
          {cellSize > 0 &&
            visibleEnemies.map((enemy) => (
              <EnemyMarker
                key={enemy.id}
                enemy={enemy}
                x={offsetX + enemy.colFrac * cellSize}
                y={offsetY + enemy.rowFrac * cellSize}
                cellSize={cellSize}
              />
            ))}

          {/* Layers 10–14: Player-Centered Rings, Wayfinder, Heading Cone & Arrow */}
          {cellSize > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: 0,
                height: 0,
                transform: [
                  { translateX: playerXAnim },
                  { translateY: playerYAnim },
                ],
              }}
            >
              {/* Layer 10: Wayfinder Compass Ring + Cardinal Pointer */}
              {wayfinderOverlay ? (
                <>
                  <View
                    style={{
                      position: 'absolute',
                      left: -ringRadius,
                      top: -ringRadius,
                      width: ringRadius * 2,
                      height: ringRadius * 2,
                      borderRadius: ringRadius,
                      borderWidth: wayfinderOverlay.isBeaconActive ? 1.25 : 1,
                      borderColor:
                        wayfinderOverlay.targetType === 'keycard'
                          ? wayfinderOverlay.isBeaconActive
                            ? 'rgba(34, 211, 238, 0.8)'
                            : 'rgba(34, 211, 238, 0.45)'
                          : wayfinderOverlay.isBeaconActive
                            ? 'rgba(52, 211, 153, 0.72)'
                            : 'rgba(52, 211, 153, 0.42)',
                    }}
                  />
                  <View
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      width: 0,
                      height: 0,
                      transform: [
                        {
                          rotate: computeWayfinderRotationDeg(
                            wayfinderOverlay.direction
                          ),
                        },
                      ],
                    }}
                  >
                    {(() => {
                      const tipExtra = wayfinderOverlay.isBeaconActive
                        ? 3.5
                        : 2.6;
                      const wingSize = wayfinderOverlay.isBeaconActive
                        ? 3.2
                        : 2.3;
                      const pointerH = tipExtra + 1.5;
                      return (
                        <View
                          style={{
                            position: 'absolute',
                            left: -wingSize,
                            top: -(ringRadius + tipExtra),
                            width: 0,
                            height: 0,
                            borderLeftWidth: wingSize,
                            borderRightWidth: wingSize,
                            borderBottomWidth: pointerH,
                            borderLeftColor: 'transparent',
                            borderRightColor: 'transparent',
                            borderBottomColor:
                              wayfinderOverlay.targetType === 'keycard'
                                ? '#22d3ee'
                                : '#34d399',
                          }}
                        />
                      );
                    })()}
                  </View>
                </>
              ) : null}

              {/* Layer 11: Spectral Compass Aura */}
              {isCompassActive ? (
                <View
                  style={{
                    position: 'absolute',
                    left: -compassR,
                    top: -compassR,
                    width: compassR * 2,
                    height: compassR * 2,
                    borderRadius: compassR,
                    borderWidth: 1.1,
                    borderColor: MINIMAP_COLORS.spectralCompassRing,
                  }}
                />
              ) : null}

              {/* Layer 12: Spirit Lantern Illumination Aura */}
              {isLanternActive ? (
                <View
                  style={{
                    position: 'absolute',
                    left: -lanternR,
                    top: -lanternR,
                    width: lanternR * 2,
                    height: lanternR * 2,
                    borderRadius: lanternR,
                    backgroundColor: MINIMAP_COLORS.spiritLanternFill,
                    borderWidth: 1.25,
                    borderColor: MINIMAP_COLORS.spiritLanternStroke,
                  }}
                />
              ) : null}

              {/* Layer 13 & 14: Heading Cone & Player Directional Chevron (drawn last on top) */}
              <Animated.View
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: 0,
                  height: 0,
                  transform: [{ rotate: playerYawRotate }],
                }}
              >
                <View
                  style={{
                    position: 'absolute',
                    left: -coneHalf,
                    top: -coneLen,
                    width: 0,
                    height: 0,
                    borderLeftWidth: coneHalf,
                    borderRightWidth: coneHalf,
                    borderTopWidth: coneLen,
                    borderLeftColor: 'transparent',
                    borderRightColor: 'transparent',
                    borderTopColor: MINIMAP_COLORS.playerCone,
                  }}
                />
                <View
                  style={{
                    position: 'absolute',
                    left: -arrowOuterHalf,
                    top: arrowOuterTop,
                    width: 0,
                    height: 0,
                    borderLeftWidth: arrowOuterHalf,
                    borderRightWidth: arrowOuterHalf,
                    borderBottomWidth: arrowOuterH,
                    borderLeftColor: 'transparent',
                    borderRightColor: 'transparent',
                    borderBottomColor: MINIMAP_COLORS.playerBorder,
                  }}
                />
                <View
                  style={{
                    position: 'absolute',
                    left: -arrowInnerHalf,
                    top: arrowInnerTop,
                    width: 0,
                    height: 0,
                    borderLeftWidth: arrowInnerHalf,
                    borderRightWidth: arrowInnerHalf,
                    borderBottomWidth: arrowInnerH,
                    borderLeftColor: 'transparent',
                    borderRightColor: 'transparent',
                    borderBottomColor: MINIMAP_COLORS.playerFill,
                  }}
                />
              </Animated.View>
            </Animated.View>
          ) : null}
        </View>
      </View>
    </View>
  );
});

const MemoizedMinimap3D = memo(Minimap3D);
MemoizedMinimap3D.displayName = 'Minimap3D';

export default MemoizedMinimap3D;

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    zIndex: 18,
    margin: 0,
    padding: 0,
  },
  body: {
    width: '100%',
    height: '100%',
    padding: 2,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: MINIMAP_COLORS.frameBorder,
    backgroundColor: MINIMAP_COLORS.frameBg,
    overflow: 'hidden',
    shadowColor: '#06090e',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.55,
    shadowRadius: 12,
    elevation: 6,
  },
  canvasSurface: {
    flex: 1,
    width: '100%',
    height: '100%',
    borderRadius: 6,
    backgroundColor: MINIMAP_COLORS.fogBg,
    overflow: 'hidden',
    position: 'relative',
  },
  hintBanner: {
    position: 'absolute',
    left: 0,
    bottom: '100%',
    marginBottom: 4,
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: MINIMAP_COLORS.hintBannerBorder,
    backgroundColor: MINIMAP_COLORS.hintBannerBg,
    shadowColor: '#06090e',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.55,
    shadowRadius: 12,
    elevation: 5,
  },
  hintBannerNarrow: {
    paddingVertical: 2.5,
    paddingHorizontal: 6,
  },
  hintBannerText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 9.5,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: MINIMAP_COLORS.hintBannerText,
    includeFontPadding: false,
  },
  hintBannerTextNarrow: {
    fontSize: 8.5,
  },
});
