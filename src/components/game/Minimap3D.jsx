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
  Image,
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
  buildMinimapSnapshot,
  computeMinimapHazardsStateMeta,
  computeMinimapPlayerCoords,
  computeMinimapProjection,
  createExplorationState,
  createMinimapPlayerCoordsScratch,
  createMinimapProjectionScratch,
  isCellDiscovered,
  resolveMinimapDpr,
  resolveVisibleMinimapEnemies,
  resolveVisibleMinimapHazards,
} from '../../game/mechanics/minimap';
import {
  buildMinimapTerrainRaster,
  createTerrainRasterScratch,
} from '../../game/mechanics/minimapTerrainRaster';
import {
  isDevDiagnosticsRuntime,
  recordDevMinimapEvent,
} from '../../game/three/session/performanceDiagnostics';
import {
  DEFAULT_MAX_WAYFINDER_HINTS,
  WAYFINDER_HINT_DURATION_MS,
  computeWayfinderHint,
  createWayfinderFormatScratch,
  formatWayfinderHintFromResolved,
  resolveWayfinderObjectiveTarget,
} from '../../game/mechanics/wayfinder';
import {
  COLORS,
  FONT_FAMILIES,
  RADII,
} from '../../theme/tokens';

const MINIMAP_ASPECT_RATIO = 160 / 130;
const ENEMY_ANIMATION_REDRAW_MS = 128;
const MINIMAP_SYNC_FRAME_MIN_INTERVAL_MS = 45;
const MINIMAP_ANIM_POS_EPSILON_PX = 0.25;
const MINIMAP_ANIM_YAW_EPSILON_DEG = 0.5;
const EMPTY_ARRAY = Object.freeze([]);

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

export const TerrainLayer = memo(function TerrainLayer({
  terrainRaster,
  cellSize,
  offsetX,
  offsetY,
}) {
  if (!terrainRaster?.source || !(cellSize > 0)) {
    return null;
  }
  const width = terrainRaster.cols * cellSize;
  const height = terrainRaster.rows * cellSize;
  if (!(width > 0) || !(height > 0)) {
    return null;
  }

  return (
    <Image
      source={terrainRaster.source}
      fadeDuration={0}
      resizeMode="stretch"
      resizeMethod="scale"
      accessible={false}
      pointerEvents="none"
      testID="minimap-terrain-raster"
      style={{
        position: 'absolute',
        left: offsetX,
        top: offsetY,
        width,
        height,
      }}
    />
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

const EchoDotsLayer = memo(function EchoDotsLayer({
  echoDots,
  cellSize,
  offsetX,
  offsetY,
}) {
  if (!(cellSize > 0) || !Array.isArray(echoDots) || echoDots.length === 0) {
    return null;
  }
  const echoR = Math.max(1.1, cellSize * 0.16);
  const diameter = echoR * 2;

  return (
    <>
      {echoDots.map((dot) => {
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
              width: diameter,
              height: diameter,
              borderRadius: echoR,
              backgroundColor: MINIMAP_COLORS.echoDot,
            }}
          />
        );
      })}
    </>
  );
});

const ObjectivesMarkersLayer = memo(function ObjectivesMarkersLayer({
  startMarker,
  exitMarker,
  cellSize,
  offsetX,
  offsetY,
}) {
  if (!(cellSize > 0) || (!startMarker && !exitMarker)) {
    return null;
  }
  const startR = Math.max(2, cellSize * 0.24);
  const exitR = Math.max(2.6, cellSize * 0.34);
  const exitInnerR = Math.max(1.1, exitR * 0.45);

  return (
    <>
      {startMarker ? (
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

      {exitMarker ? (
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
    </>
  );
});

const HazardsLayer = memo(function HazardsLayer({
  visibleHazards,
  cellSize,
  offsetX,
  offsetY,
}) {
  if (
    !(cellSize > 0) ||
    !Array.isArray(visibleHazards) ||
    visibleHazards.length === 0
  ) {
    return null;
  }
  const hazR = Math.max(1.9, cellSize * 0.24);
  const outerW = hazR * 0.85 + 0.8;
  const outerH = hazR * 1.6 + 1.2;
  const innerW = hazR * 0.85;
  const innerH = hazR * 1.6;
  const outerTop = -hazR * 0.7 - 0.5;
  const innerTop = -hazR * 0.7;

  return (
    <>
      {visibleHazards.map((haz) => {
        const hx = offsetX + (haz.col + 0.5) * cellSize;
        const hy = offsetY + (haz.row + 0.5) * cellSize;
        const isDisabled = haz.state === 'disabled';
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
                top: outerTop,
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
                top: innerTop,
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
    </>
  );
});

const CollectiblesLayer = memo(function CollectiblesLayer({
  visibleItems,
  cellSize,
  offsetX,
  offsetY,
}) {
  if (
    !(cellSize > 0) ||
    !Array.isArray(visibleItems) ||
    visibleItems.length === 0
  ) {
    return null;
  }

  return (
    <>
      {visibleItems.map((item, idx) => (
        <CollectibleMarker
          key={item.id || `item-${item.row}-${item.col}-${idx}`}
          item={item}
          x={offsetX + (item.col + 0.5) * cellSize}
          y={offsetY + (item.row + 0.5) * cellSize}
          cellSize={cellSize}
        />
      ))}
    </>
  );
});

const KeycardsLayer = memo(function KeycardsLayer({
  visibleKeycards,
  cellSize,
  offsetX,
  offsetY,
}) {
  if (
    !(cellSize > 0) ||
    !Array.isArray(visibleKeycards) ||
    visibleKeycards.length === 0
  ) {
    return null;
  }
  const keyR = Math.max(2.3, cellSize * 0.28);
  const outerW = keyR * 0.9 + 0.85;
  const outerH = keyR * 1.8 + 1.3;
  const innerW = keyR * 0.9;
  const innerH = keyR * 1.8;
  const outerTop = -keyR - 0.8;

  return (
    <>
      {visibleKeycards.map((keycard, idx) => {
        const kx = offsetX + (keycard.col + 0.5) * cellSize;
        const ky = offsetY + (keycard.row + 0.5) * cellSize;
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
                top: outerTop,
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
    </>
  );
});

const EnemiesLayer = memo(function EnemiesLayer({
  visibleEnemies,
  cellSize,
  offsetX,
  offsetY,
}) {
  if (
    !(cellSize > 0) ||
    !Array.isArray(visibleEnemies) ||
    visibleEnemies.length === 0
  ) {
    return null;
  }

  return (
    <>
      {visibleEnemies.map((enemy) => (
        <EnemyMarker
          key={enemy.id}
          enemy={enemy}
          x={offsetX + enemy.colFrac * cellSize}
          y={offsetY + enemy.rowFrac * cellSize}
          cellSize={cellSize}
        />
      ))}
    </>
  );
});

function createResetRevealState() {
  return {
    runKey: '',
    row: -1,
    col: -1,
    spiritLantern: false,
    echoReveal: false,
    spectralCompass: false,
    itemsRef: null,
    itemsLen: -1,
    keycardsRef: null,
    keycardsLen: -1,
    echoRef: null,
    echoLen: -1,
  };
}

function getCollectionCount(collection) {
  if (!collection) return 0;
  if (Array.isArray(collection)) return collection.length;
  return Number.isFinite(collection.size) ? collection.size : 0;
}

function createResetSceneState() {
  return {
    runKey: '',
    width: -1,
    height: -1,
    dpr: -1,
    discoveredCount: -1,
    itemsRef: null,
    itemsLen: -1,
    keycardsRef: null,
    keycardsLen: -1,
    keycardsHash: 0,
    echoRef: null,
    echoLen: -1,
    objectivesEnabled: false,
    isExitLocked: false,
    spiritLantern: false,
    echoReveal: false,
    watchersEye: false,
    spectralCompass: false,
    wfDirection: '',
    wfTargetType: '',
    wfBeacon: false,
    wfLabel: null,
    hasEnemies: false,
    enemyCount: -1,
    enemyBucket: -1,
    enemyRow: -1,
    enemyCol: -1,
    enemyEye: false,
    hazardsRef: null,
    hazardCount: -1,
    hazardSignature: 0,
  };
}

function createResetLayerCache() {
  return {
    echoRunKey: '',
    echoDiscoveredCount: -1,
    echoActive: false,
    echoPathRef: null,
    echoPathLen: -1,
    echoDots: EMPTY_ARRAY,

    startRunKey: '',
    startDiscovered: false,
    startMarker: null,

    exitRunKey: '',
    exitDiscovered: false,
    exitLocked: false,
    exitMarker: null,

    hazardsRunKey: '',
    hazardsDiscoveredCount: -1,
    hazardsRef: null,
    hazardsCount: -1,
    hazardsSignature: 0,
    visibleHazards: EMPTY_ARRAY,

    itemsRunKey: '',
    itemsDiscoveredCount: -1,
    itemsRef: null,
    itemsLen: -1,
    visibleItems: EMPTY_ARRAY,

    keycardsRunKey: '',
    keycardsDiscoveredCount: -1,
    keycardsObjectives: false,
    keycardsRef: null,
    keycardsLen: -1,
    visibleKeycards: EMPTY_ARRAY,

    enemiesRunKey: '',
    enemiesDiscoveredCount: -1,
    enemiesRef: null,
    enemiesCount: -1,
    enemiesBucket: -1,
    enemiesRow: -1,
    enemiesCol: -1,
    enemiesEye: false,
    visibleEnemies: EMPTY_ARRAY,

    wfDirection: '',
    wfTargetType: '',
    wfBeacon: false,
    wayfinderOverlay: null,
  };
}

const Minimap3D = forwardRef(function Minimap3D(
  {
    maze = null,
    runId = 1,
    currentLevel = null,
    playerCell = null,
    items = EMPTY_ARRAY,
    keycards = EMPTY_ARRAY,
    echoPath = EMPTY_ARRAY,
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
    visible = true,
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

  const dpr = useMemo(
    () => resolveMinimapDpr(PixelRatio.get()),
    [windowWidth, windowHeight]
  );

  const resolvedLevel = resolveAuthoritativeMinimapLevel(currentLevel, maze);
  const runKey = `${resolvedLevel}-${maze?.id || 'none'}-${maze?.seed ?? 's'}-${runId}`;

  const explorationRef = useRef(null);
  const lastEffectRunKeyRef = useRef(runKey);
  const liveMotionRef = useRef({
    runKey,
    syncedMaze: null,
    hasCell: Boolean(playerCell),
    cell: {
      row: Number.isInteger(playerCell?.row) ? playerCell.row : -1,
      col: Number.isInteger(playerCell?.col) ? playerCell.col : -1,
    },
    hasWorldPos: false,
    worldPos: { x: 0, y: 0, z: 0 },
    yaw: 0,
    enemies: null,
    enemyCount: 0,
    hazards: null,
    hazardCount: 0,
    hazardSignature: 0,
  });
  const hazardMetaScratchRef = useRef({ count: 0, signature: 0 });
  const syncHazardMetaScratchRef = useRef({ count: 0, signature: 0 });
  const coordsScratchRef = useRef(null);
  const projectionScratchRef = useRef(null);
  const revealResultScratchRef = useRef({ changed: false, newlyRevealed: 0 });
  const revealOptionsScratchRef = useRef({
    playerCell: null,
    activeEffects: null,
    echoPath: EMPTY_ARRAY,
    items: EMPTY_ARRAY,
    keycards: EMPTY_ARRAY,
    spiritLanternActive: false,
    echoRevealActive: false,
    spectralCompassActive: false,
    out: null,
  });
  const wayfinderScratchRef = useRef(null);
  const wayfinderFormatOptionsScratchRef = useRef({
    maze: null,
    playerCell: null,
    playerWorldPos: null,
    yaw: 0,
    objectivesEnabled: false,
    isExitLocked: false,
    includeRelative: false,
    scratch: null,
  });
  const lastRevealStateRef = useRef(createResetRevealState());
  const lastSceneStateRef = useRef(createResetSceneState());
  const lastAnimValuesRef = useRef({ x: NaN, y: NaN, yawDeg: NaN });
  const lastSyncFrameMsRef = useRef(0);
  const lastEnemyRedrawMsRef = useRef(0);
  const canvasSizeRef = useRef({
    width: Math.max(1, dimensions.width - 6),
    height: Math.max(1, dimensions.height - 6),
  });
  const projectionCacheRef = useRef({
    rows: -1,
    cols: -1,
    width: -1,
    height: -1,
    value: null,
  });
  const terrainCacheRef = useRef({
    runKey: '',
    mazeRef: null,
    discoveredCount: -1,
    raster: null,
  });
  const terrainRasterScratchRef = useRef(null);
  const terrainDiagScratchRef = useRef({ rasterMs: 0, base64Ms: 0 });
  const visibleRef = useRef(Boolean(visible));
  visibleRef.current = Boolean(visible);
  const pendingSyncOnVisibleRef = useRef(false);
  const layerCacheRef = useRef(createResetLayerCache());
  const wayfinderRouteCacheRef = useRef({
    runKey: '',
    row: -1,
    col: -1,
    objectivesEnabled: false,
    isExitLocked: false,
    keycardsRef: null,
    keycardsLen: -1,
    keycardsHash: 0,
    resolved: null,
    formatted: null,
  });
  const hintTimeoutRef = useRef(null);

  // Imperative player motion values (never cause React re-renders)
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
    terrainRaster: null,
    echoDots: EMPTY_ARRAY,
    startMarker: null,
    exitMarker: null,
    visibleHazards: EMPTY_ARRAY,
    visibleItems: EMPTY_ARRAY,
    visibleKeycards: EMPTY_ARRAY,
    visibleEnemies: EMPTY_ARRAY,
    wayfinderOverlay: null,
    activeHintLabel: null,
    isEchoActive: false,
    isCompassActive: false,
    isLanternActive: false,
  });

  const effectiveCell = playerCell || maze?.start || null;
  const effRow = effectiveCell?.row ?? -1;
  const effCol = effectiveCell?.col ?? -1;

  const keycardsHash = useMemo(() => {
    if (!Array.isArray(keycards) || keycards.length === 0) return 0;
    let hash = keycards.length | 0;
    for (let i = 0; i < keycards.length; i += 1) {
      const k = keycards[i];
      hash = (hash * 31 + ((k?.row ?? -1) + 17)) | 0;
      hash = (hash * 31 + ((k?.col ?? -1) + 31)) | 0;
    }
    return hash;
  }, [keycards]);

  const isHintBannerOpen =
    wayfinderEnabled &&
    hintState.runKey === runKey &&
    Boolean(hintState.isOpen || hintState.activeHint);

  const liveWayfinderTarget = useMemo(() => {
    if (
      !isHintBannerOpen ||
      !wayfinderEnabled ||
      !maze ||
      effRow < 0 ||
      effCol < 0
    ) {
      return null;
    }
    return computeWayfinderHint({
      maze,
      playerCell: { row: effRow, col: effCol },
      keycards,
      objectivesEnabled,
      isExitLocked,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isHintBannerOpen,
    wayfinderEnabled,
    maze,
    effRow,
    effCol,
    keycardsHash,
    objectivesEnabled,
    isExitLocked,
  ]);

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
    dpr,
    playerCell,
    items,
    keycards,
    keycardsHash,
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

  latestDataRef.current.maze = maze;
  latestDataRef.current.runKey = runKey;
  latestDataRef.current.resolvedLevel = resolvedLevel;
  latestDataRef.current.dpr = dpr;
  latestDataRef.current.playerCell = playerCell;
  latestDataRef.current.items = items;
  latestDataRef.current.keycards = keycards;
  latestDataRef.current.keycardsHash = keycardsHash;
  latestDataRef.current.echoPath = echoPath;
  latestDataRef.current.activeEffects = minimapActiveEffects;
  latestDataRef.current.hazards = hazards;
  latestDataRef.current.enemies = enemies;
  latestDataRef.current.objectivesEnabled = objectivesEnabled;
  latestDataRef.current.isExitLocked = isExitLocked;
  latestDataRef.current.wayfinderEnabled = wayfinderEnabled;
  latestDataRef.current.activeHint = activeHint;
  latestDataRef.current.liveWayfinderTarget = liveWayfinderTarget;
  latestDataRef.current.spiritLanternActive = resolvedSpiritLantern;
  latestDataRef.current.echoRevealActive = resolvedEchoReveal;
  latestDataRef.current.watchersEyeActive = resolvedWatchersEye;
  latestDataRef.current.spectralCompassActive = resolvedSpectralCompass;

  const resetInstanceCaches = useCallback(() => {
    lastRevealStateRef.current = createResetRevealState();
    lastSceneStateRef.current = createResetSceneState();
    lastAnimValuesRef.current.x = NaN;
    lastAnimValuesRef.current.y = NaN;
    lastAnimValuesRef.current.yawDeg = NaN;
    lastSyncFrameMsRef.current = 0;
    lastEnemyRedrawMsRef.current = 0;
    projectionCacheRef.current = {
      rows: -1,
      cols: -1,
      width: -1,
      height: -1,
      value: null,
    };
    terrainCacheRef.current = {
      runKey: '',
      mazeRef: null,
      discoveredCount: -1,
      raster: null,
    };
    terrainRasterScratchRef.current = null;
    layerCacheRef.current = createResetLayerCache();
    wayfinderRouteCacheRef.current = {
      runKey: '',
      row: -1,
      col: -1,
      objectivesEnabled: false,
      isExitLocked: false,
      keycardsRef: null,
      keycardsLen: -1,
      keycardsHash: 0,
      resolved: null,
      formatted: null,
    };
  }, []);

  useEffect(() => {
    return () => {
      if (hintTimeoutRef.current) {
        clearTimeout(hintTimeoutRef.current);
        hintTimeoutRef.current = null;
      }
      explorationRef.current = null;
      coordsScratchRef.current = null;
      projectionScratchRef.current = null;
      wayfinderScratchRef.current = null;
      revealOptionsScratchRef.current.playerCell = null;
      revealOptionsScratchRef.current.activeEffects = null;
      revealOptionsScratchRef.current.echoPath = EMPTY_ARRAY;
      revealOptionsScratchRef.current.items = EMPTY_ARRAY;
      revealOptionsScratchRef.current.keycards = EMPTY_ARRAY;
      revealOptionsScratchRef.current.out = null;
      wayfinderFormatOptionsScratchRef.current.maze = null;
      wayfinderFormatOptionsScratchRef.current.playerCell = null;
      wayfinderFormatOptionsScratchRef.current.playerWorldPos = null;
      wayfinderFormatOptionsScratchRef.current.scratch = null;
      liveMotionRef.current.runKey = '';
      liveMotionRef.current.syncedMaze = null;
      liveMotionRef.current.hasCell = false;
      liveMotionRef.current.hasWorldPos = false;
      liveMotionRef.current.yaw = 0;
      liveMotionRef.current.enemies = null;
      liveMotionRef.current.enemyCount = 0;
      liveMotionRef.current.hazards = null;
      liveMotionRef.current.hazardCount = 0;
      liveMotionRef.current.hazardSignature = 0;
      terrainRasterScratchRef.current = null;
      pendingSyncOnVisibleRef.current = false;
      resetInstanceCaches();
    };
  }, [resetInstanceCaches]);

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

  const ensureExploration = useCallback(
    (data) => {
      if (!data?.maze) return null;
      if (
        !explorationRef.current ||
        explorationRef.current.runKey !== data.runKey
      ) {
        const nextExp = createExplorationState(data.maze);
        nextExp.runKey = data.runKey;
        explorationRef.current = nextExp;
        const seedCell = data.playerCell || data.maze.start || null;
        liveMotionRef.current.runKey = data.runKey;
        liveMotionRef.current.syncedMaze = null;
        if (seedCell && Number.isInteger(seedCell.row) && Number.isInteger(seedCell.col)) {
          liveMotionRef.current.cell.row = seedCell.row;
          liveMotionRef.current.cell.col = seedCell.col;
          liveMotionRef.current.hasCell = true;
        } else {
          liveMotionRef.current.hasCell = false;
        }
        liveMotionRef.current.hasWorldPos = false;
        liveMotionRef.current.yaw = 0;
        liveMotionRef.current.enemies = null;
        liveMotionRef.current.enemyCount = 0;
        liveMotionRef.current.hazards = null;
        liveMotionRef.current.hazardCount = 0;
        liveMotionRef.current.hazardSignature = 0;
        resetInstanceCaches();
      }
      return explorationRef.current;
    },
    [resetInstanceCaches]
  );

  const syncMinimapVisuals = useCallback(
    (force = false) => {
      const data = latestDataRef.current;
      if (!data.maze) return;

      const exploration = ensureExploration(data);
      if (!exploration) return;

      if (!coordsScratchRef.current) {
        coordsScratchRef.current = createMinimapPlayerCoordsScratch();
      }
      if (!projectionScratchRef.current) {
        projectionScratchRef.current = createMinimapProjectionScratch();
      }

      const motion = liveMotionRef.current;
      const inputCell = motion.hasCell ? motion.cell : data.maze.start;
      const inputWorldPos = motion.hasWorldPos ? motion.worldPos : null;
      const coords = computeMinimapPlayerCoords(
        data.maze,
        inputCell,
        inputWorldPos,
        motion.yaw,
        coordsScratchRef.current
      );
      motion.cell.row = coords.row;
      motion.cell.col = coords.col;
      motion.hasCell = true;
      const activeCell = motion.cell;

      const itemsList = Array.isArray(data.items) ? data.items : EMPTY_ARRAY;
      const keycardsList = Array.isArray(data.keycards)
        ? data.keycards
        : EMPTY_ARRAY;
      const echoPathList = Array.isArray(data.echoPath)
        ? data.echoPath
        : EMPTY_ARRAY;

      const lastReveal = lastRevealStateRef.current;
      const revealDirty =
        force ||
        lastReveal.runKey !== data.runKey ||
        lastReveal.row !== activeCell.row ||
        lastReveal.col !== activeCell.col ||
        lastReveal.spiritLantern !== data.spiritLanternActive ||
        lastReveal.echoReveal !== data.echoRevealActive ||
        lastReveal.spectralCompass !== data.spectralCompassActive ||
        lastReveal.itemsRef !== itemsList ||
        lastReveal.itemsLen !== itemsList.length ||
        lastReveal.keycardsRef !== keycardsList ||
        lastReveal.keycardsLen !== keycardsList.length ||
        lastReveal.echoRef !== echoPathList ||
        lastReveal.echoLen !== echoPathList.length;

      if (revealDirty) {
        lastReveal.runKey = data.runKey;
        lastReveal.row = activeCell.row;
        lastReveal.col = activeCell.col;
        lastReveal.spiritLantern = data.spiritLanternActive;
        lastReveal.echoReveal = data.echoRevealActive;
        lastReveal.spectralCompass = data.spectralCompassActive;
        lastReveal.itemsRef = itemsList;
        lastReveal.itemsLen = itemsList.length;
        lastReveal.keycardsRef = keycardsList;
        lastReveal.keycardsLen = keycardsList.length;
        lastReveal.echoRef = echoPathList;
        lastReveal.echoLen = echoPathList.length;

        const revealOpts = revealOptionsScratchRef.current;
        revealOpts.playerCell = activeCell;
        revealOpts.activeEffects = data.activeEffects;
        revealOpts.echoPath = echoPathList;
        revealOpts.items = itemsList;
        revealOpts.keycards = keycardsList;
        revealOpts.spiritLanternActive = data.spiritLanternActive;
        revealOpts.echoRevealActive = data.echoRevealActive;
        revealOpts.spectralCompassActive = data.spectralCompassActive;
        revealOpts.out = revealResultScratchRef.current;
        applyMinimapRevealEffects(exploration, data.maze, revealOpts);
      }

      const logicalWidth = Math.max(
        1,
        Math.round(canvasSizeRef.current.width || MINIMAP_DEFAULT_WIDTH)
      );
      const logicalHeight = Math.max(
        1,
        Math.round(canvasSizeRef.current.height || MINIMAP_DEFAULT_HEIGHT)
      );
      const scratchProjection = computeMinimapProjection(
        data.maze,
        logicalWidth,
        logicalHeight,
        MINIMAP_PADDING,
        projectionScratchRef.current
      );
      if (!scratchProjection) return;

      // Update imperative player translation & heading angle only when changed beyond epsilon
      const px =
        scratchProjection.offsetX + coords.colFrac * scratchProjection.cellSize;
      const py =
        scratchProjection.offsetY + coords.rowFrac * scratchProjection.cellSize;
      const yawDeg = normalizeYawDegrees(coords.yaw);
      const lastAnim = lastAnimValuesRef.current;
      if (force || !(Math.abs(px - lastAnim.x) < MINIMAP_ANIM_POS_EPSILON_PX)) {
        lastAnim.x = px;
        playerXAnim.setValue(px);
      }
      if (force || !(Math.abs(py - lastAnim.y) < MINIMAP_ANIM_POS_EPSILON_PX)) {
        lastAnim.y = py;
        playerYAnim.setValue(py);
      }
      if (
        force ||
        !(Math.abs(yawDeg - lastAnim.yawDeg) < MINIMAP_ANIM_YAW_EPSILON_DEG)
      ) {
        lastAnim.yawDeg = yawDeg;
        playerYawDegAnim.setValue(yawDeg);
      }

      let currentWayfinder = null;
      if (data.wayfinderEnabled) {
        const wfCache = wayfinderRouteCacheRef.current;
        const objectivesEnabledBool = Boolean(data.objectivesEnabled);
        const isExitLockedBool = Boolean(data.isExitLocked);
        const routeChanged =
          !wfCache.resolved ||
          !wfCache.formatted ||
          wfCache.runKey !== data.runKey ||
          wfCache.row !== activeCell.row ||
          wfCache.col !== activeCell.col ||
          wfCache.objectivesEnabled !== objectivesEnabledBool ||
          wfCache.isExitLocked !== isExitLockedBool ||
          wfCache.keycardsLen !== keycardsList.length ||
          (wfCache.keycardsRef !== keycardsList &&
            wfCache.keycardsHash !== data.keycardsHash);

        if (routeChanged) {
          if (!wayfinderScratchRef.current) {
            wayfinderScratchRef.current = createWayfinderFormatScratch();
          }
          const resolvedRoute = resolveWayfinderObjectiveTarget({
            maze: data.maze,
            playerCell: activeCell,
            keycards: keycardsList,
            objectivesEnabled: objectivesEnabledBool,
            isExitLocked: isExitLockedBool,
          });
          const wfFormatOpts = wayfinderFormatOptionsScratchRef.current;
          wfFormatOpts.maze = data.maze;
          wfFormatOpts.playerCell = activeCell;
          wfFormatOpts.playerWorldPos = null;
          wfFormatOpts.yaw = 0;
          wfFormatOpts.objectivesEnabled = objectivesEnabledBool;
          wfFormatOpts.isExitLocked = isExitLockedBool;
          wfFormatOpts.includeRelative = false;
          wfFormatOpts.scratch = wayfinderScratchRef.current;
          const formatted = formatWayfinderHintFromResolved(
            resolvedRoute,
            wfFormatOpts
          );
          wfCache.runKey = data.runKey;
          wfCache.row = activeCell.row;
          wfCache.col = activeCell.col;
          wfCache.objectivesEnabled = objectivesEnabledBool;
          wfCache.isExitLocked = isExitLockedBool;
          wfCache.keycardsRef = keycardsList;
          wfCache.keycardsLen = keycardsList.length;
          wfCache.keycardsHash = data.keycardsHash;
          wfCache.resolved = resolvedRoute;
          wfCache.formatted = formatted;
        }
        currentWayfinder = wfCache.formatted;
      }

      const activeEnemies = motion.enemies ?? data.enemies;
      const activeHazards = motion.hazards ?? data.hazards ?? data.maze?.hazards;
      const hazardMeta = computeMinimapHazardsStateMeta(
        activeHazards,
        syncHazardMetaScratchRef.current
      );
      const hazardCount = hazardMeta.count;
      const hazardSignature = hazardMeta.signature;
      const enemyCount = getCollectionCount(activeEnemies);
      const hasEnemies = enemyCount > 0;

      let enemyBucket = -1;
      let enemyRow = -1;
      let enemyCol = -1;
      let enemyEye = false;
      if (hasEnemies) {
        const nowMs = Date.now();
        if (
          force ||
          nowMs - lastEnemyRedrawMsRef.current >= ENEMY_ANIMATION_REDRAW_MS
        ) {
          lastEnemyRedrawMsRef.current = nowMs;
        }
        enemyBucket = Math.floor(
          lastEnemyRedrawMsRef.current / ENEMY_ANIMATION_REDRAW_MS
        );
        enemyRow = activeCell.row;
        enemyCol = activeCell.col;
        enemyEye = Boolean(data.watchersEyeActive);
      }

      const resolvedWayfinder =
        data.activeHint || (data.wayfinderEnabled ? currentWayfinder : null);
      const isBeaconActive = Boolean(data.activeHint);
      const activeHintLabel =
        isBeaconActive && data.wayfinderEnabled
          ? currentWayfinder?.found
            ? currentWayfinder.label
            : data.activeHint?.label || null
          : null;
      const wfDirection = resolvedWayfinder
        ? resolvedWayfinder.direction || 'here'
        : '';
      const wfTargetType = resolvedWayfinder
        ? resolvedWayfinder.targetType || ''
        : '';

      const lastScene = lastSceneStateRef.current;
      const sceneUnchanged =
        !force &&
        lastScene.runKey === data.runKey &&
        lastScene.width === logicalWidth &&
        lastScene.height === logicalHeight &&
        lastScene.dpr === data.dpr &&
        lastScene.discoveredCount === exploration.discoveredCount &&
        lastScene.itemsRef === itemsList &&
        lastScene.itemsLen === itemsList.length &&
        lastScene.keycardsRef === keycardsList &&
        lastScene.keycardsLen === keycardsList.length &&
        lastScene.keycardsHash === data.keycardsHash &&
        lastScene.echoRef === echoPathList &&
        lastScene.echoLen === echoPathList.length &&
        lastScene.objectivesEnabled === Boolean(data.objectivesEnabled) &&
        lastScene.isExitLocked === Boolean(data.isExitLocked) &&
        lastScene.spiritLantern === data.spiritLanternActive &&
        lastScene.echoReveal === data.echoRevealActive &&
        lastScene.watchersEye === data.watchersEyeActive &&
        lastScene.spectralCompass === data.spectralCompassActive &&
        lastScene.wfDirection === wfDirection &&
        lastScene.wfTargetType === wfTargetType &&
        lastScene.wfBeacon === isBeaconActive &&
        lastScene.wfLabel === activeHintLabel &&
        lastScene.hasEnemies === hasEnemies &&
        lastScene.enemyCount === enemyCount &&
        lastScene.enemyBucket === enemyBucket &&
        lastScene.enemyRow === enemyRow &&
        lastScene.enemyCol === enemyCol &&
        lastScene.enemyEye === enemyEye &&
        lastScene.hazardsRef === activeHazards &&
        lastScene.hazardCount === hazardCount &&
        lastScene.hazardSignature === hazardSignature;

      if (sceneUnchanged) {
        return;
      }

      lastScene.runKey = data.runKey;
      lastScene.width = logicalWidth;
      lastScene.height = logicalHeight;
      lastScene.dpr = data.dpr;
      lastScene.discoveredCount = exploration.discoveredCount;
      lastScene.itemsRef = itemsList;
      lastScene.itemsLen = itemsList.length;
      lastScene.keycardsRef = keycardsList;
      lastScene.keycardsLen = keycardsList.length;
      lastScene.keycardsHash = data.keycardsHash;
      lastScene.echoRef = echoPathList;
      lastScene.echoLen = echoPathList.length;
      lastScene.objectivesEnabled = Boolean(data.objectivesEnabled);
      lastScene.isExitLocked = Boolean(data.isExitLocked);
      lastScene.spiritLantern = data.spiritLanternActive;
      lastScene.echoReveal = data.echoRevealActive;
      lastScene.watchersEye = data.watchersEyeActive;
      lastScene.spectralCompass = data.spectralCompassActive;
      lastScene.wfDirection = wfDirection;
      lastScene.wfTargetType = wfTargetType;
      lastScene.wfBeacon = isBeaconActive;
      lastScene.wfLabel = activeHintLabel;
      lastScene.hasEnemies = hasEnemies;
      lastScene.enemyCount = enemyCount;
      lastScene.enemyBucket = enemyBucket;
      lastScene.enemyRow = enemyRow;
      lastScene.enemyCol = enemyCol;
      lastScene.enemyEye = enemyEye;
      lastScene.hazardsRef = activeHazards;
      lastScene.hazardCount = hazardCount;
      lastScene.hazardSignature = hazardSignature;

      const projCache = projectionCacheRef.current;
      let stableProjection = projCache.value;
      if (
        !stableProjection ||
        projCache.rows !== scratchProjection.rows ||
        projCache.cols !== scratchProjection.cols ||
        projCache.width !== scratchProjection.width ||
        projCache.height !== scratchProjection.height
      ) {
        stableProjection = {
          rows: scratchProjection.rows,
          cols: scratchProjection.cols,
          width: scratchProjection.width,
          height: scratchProjection.height,
          cellSize: scratchProjection.cellSize,
          offsetX: scratchProjection.offsetX,
          offsetY: scratchProjection.offsetY,
        };
        projCache.rows = scratchProjection.rows;
        projCache.cols = scratchProjection.cols;
        projCache.width = scratchProjection.width;
        projCache.height = scratchProjection.height;
        projCache.value = stableProjection;
      }

      const terrainCache = terrainCacheRef.current;
      if (
        terrainCache.runKey !== data.runKey ||
        terrainCache.mazeRef !== data.maze ||
        terrainCache.discoveredCount !== exploration.discoveredCount
      ) {
        if (!terrainRasterScratchRef.current) {
          terrainRasterScratchRef.current = createTerrainRasterScratch();
        }
        terrainCache.runKey = data.runKey;
        terrainCache.mazeRef = data.maze;
        terrainCache.discoveredCount = exploration.discoveredCount;
        const trackTerrainDiag = isDevDiagnosticsRuntime();
        const terrainDiag = trackTerrainDiag
          ? terrainDiagScratchRef.current
          : null;
        if (terrainDiag) {
          terrainDiag.rasterMs = 0;
          terrainDiag.base64Ms = 0;
        }
        terrainCache.raster = buildMinimapTerrainRaster(
          data.maze,
          exploration,
          terrainRasterScratchRef.current,
          terrainDiag
        );
        if (trackTerrainDiag && terrainCache.raster) {
          recordDevMinimapEvent('terrainRasterRebuild', terrainDiag);
        }
      }
      const terrainRaster = terrainCache.raster;

      const layerCache = layerCacheRef.current;
      const isEchoActive = Boolean(data.echoRevealActive);
      if (
        layerCache.echoRunKey !== data.runKey ||
        layerCache.echoDiscoveredCount !== exploration.discoveredCount ||
        layerCache.echoActive !== isEchoActive ||
        layerCache.echoPathRef !== echoPathList ||
        layerCache.echoPathLen !== echoPathList.length
      ) {
        layerCache.echoRunKey = data.runKey;
        layerCache.echoDiscoveredCount = exploration.discoveredCount;
        layerCache.echoActive = isEchoActive;
        layerCache.echoPathRef = echoPathList;
        layerCache.echoPathLen = echoPathList.length;
        if (isEchoActive && echoPathList.length > 0) {
          const nextEchoDots = [];
          for (let i = 0; i < echoPathList.length; i += 1) {
            const step = echoPathList[i];
            if (!step || !isCellDiscovered(exploration, step.row, step.col)) {
              continue;
            }
            nextEchoDots.push({
              key: `echo-${i}-${step.row}-${step.col}`,
              row: step.row,
              col: step.col,
            });
          }
          layerCache.echoDots =
            nextEchoDots.length > 0 ? nextEchoDots : EMPTY_ARRAY;
        } else {
          layerCache.echoDots = EMPTY_ARRAY;
        }
      }

      const startDiscovered = Boolean(
        data.maze.start &&
          isCellDiscovered(
            exploration,
            data.maze.start.row,
            data.maze.start.col
          )
      );
      if (
        layerCache.startRunKey !== data.runKey ||
        layerCache.startDiscovered !== startDiscovered
      ) {
        layerCache.startRunKey = data.runKey;
        layerCache.startDiscovered = startDiscovered;
        layerCache.startMarker = startDiscovered
          ? { row: data.maze.start.row, col: data.maze.start.col }
          : null;
      }

      const exitDiscovered = Boolean(
        data.maze.exit &&
          isCellDiscovered(exploration, data.maze.exit.row, data.maze.exit.col)
      );
      const exitLocked = Boolean(data.objectivesEnabled && data.isExitLocked);
      if (
        layerCache.exitRunKey !== data.runKey ||
        layerCache.exitDiscovered !== exitDiscovered ||
        layerCache.exitLocked !== exitLocked
      ) {
        layerCache.exitRunKey = data.runKey;
        layerCache.exitDiscovered = exitDiscovered;
        layerCache.exitLocked = exitLocked;
        layerCache.exitMarker = exitDiscovered
          ? {
              row: data.maze.exit.row,
              col: data.maze.exit.col,
              locked: exitLocked,
            }
          : null;
      }

      if (
        layerCache.hazardsRunKey !== data.runKey ||
        layerCache.hazardsDiscoveredCount !== exploration.discoveredCount ||
        layerCache.hazardsRef !== activeHazards ||
        layerCache.hazardsCount !== hazardCount ||
        layerCache.hazardsSignature !== hazardSignature
      ) {
        layerCache.hazardsRunKey = data.runKey;
        layerCache.hazardsDiscoveredCount = exploration.discoveredCount;
        layerCache.hazardsRef = activeHazards;
        layerCache.hazardsCount = hazardCount;
        layerCache.hazardsSignature = hazardSignature;
        if (activeHazards) {
          const nextHazards = resolveVisibleMinimapHazards({
            maze: data.maze,
            exploration,
            hazards: activeHazards,
          });
          layerCache.visibleHazards =
            nextHazards.length > 0 ? nextHazards : EMPTY_ARRAY;
        } else {
          layerCache.visibleHazards = EMPTY_ARRAY;
        }
      }

      if (
        layerCache.itemsRunKey !== data.runKey ||
        layerCache.itemsDiscoveredCount !== exploration.discoveredCount ||
        layerCache.itemsRef !== itemsList ||
        layerCache.itemsLen !== itemsList.length
      ) {
        layerCache.itemsRunKey = data.runKey;
        layerCache.itemsDiscoveredCount = exploration.discoveredCount;
        layerCache.itemsRef = itemsList;
        layerCache.itemsLen = itemsList.length;
        if (itemsList.length > 0) {
          const nextItems = [];
          for (let i = 0; i < itemsList.length; i += 1) {
            const item = itemsList[i];
            if (item && isCellDiscovered(exploration, item.row, item.col)) {
              nextItems.push(item);
            }
          }
          layerCache.visibleItems =
            nextItems.length > 0 ? nextItems : EMPTY_ARRAY;
        } else {
          layerCache.visibleItems = EMPTY_ARRAY;
        }
      }

      const objectivesEnabledBool = Boolean(data.objectivesEnabled);
      if (
        layerCache.keycardsRunKey !== data.runKey ||
        layerCache.keycardsDiscoveredCount !== exploration.discoveredCount ||
        layerCache.keycardsObjectives !== objectivesEnabledBool ||
        layerCache.keycardsRef !== keycardsList ||
        layerCache.keycardsLen !== keycardsList.length
      ) {
        layerCache.keycardsRunKey = data.runKey;
        layerCache.keycardsDiscoveredCount = exploration.discoveredCount;
        layerCache.keycardsObjectives = objectivesEnabledBool;
        layerCache.keycardsRef = keycardsList;
        layerCache.keycardsLen = keycardsList.length;
        if (objectivesEnabledBool && keycardsList.length > 0) {
          const nextKeycards = [];
          for (let i = 0; i < keycardsList.length; i += 1) {
            const k = keycardsList[i];
            if (k && isCellDiscovered(exploration, k.row, k.col)) {
              nextKeycards.push(k);
            }
          }
          layerCache.visibleKeycards =
            nextKeycards.length > 0 ? nextKeycards : EMPTY_ARRAY;
        } else {
          layerCache.visibleKeycards = EMPTY_ARRAY;
        }
      }

      if (
        layerCache.enemiesRunKey !== data.runKey ||
        layerCache.enemiesDiscoveredCount !== exploration.discoveredCount ||
        layerCache.enemiesRef !== activeEnemies ||
        layerCache.enemiesCount !== enemyCount ||
        layerCache.enemiesBucket !== enemyBucket ||
        layerCache.enemiesRow !== enemyRow ||
        layerCache.enemiesCol !== enemyCol ||
        layerCache.enemiesEye !== enemyEye
      ) {
        layerCache.enemiesRunKey = data.runKey;
        layerCache.enemiesDiscoveredCount = exploration.discoveredCount;
        layerCache.enemiesRef = activeEnemies;
        layerCache.enemiesCount = enemyCount;
        layerCache.enemiesBucket = enemyBucket;
        layerCache.enemiesRow = enemyRow;
        layerCache.enemiesCol = enemyCol;
        layerCache.enemiesEye = enemyEye;
        if (hasEnemies) {
          if (isDevDiagnosticsRuntime()) {
            recordDevMinimapEvent('enemyMarkerRefresh');
          }
          const nextEnemies = resolveVisibleMinimapEnemies({
            maze: data.maze,
            exploration,
            enemies: activeEnemies,
            playerCell: activeCell,
            playerWorldPos: inputWorldPos,
            watchersEyeActive: data.watchersEyeActive,
            activeEffects: data.activeEffects,
          });
          layerCache.visibleEnemies =
            nextEnemies.length > 0 ? nextEnemies : EMPTY_ARRAY;
        } else {
          layerCache.visibleEnemies = EMPTY_ARRAY;
        }
      }

      const hasWayfinderOverlay = Boolean(
        resolvedWayfinder &&
          resolvedWayfinder.direction &&
          resolvedWayfinder.direction !== 'here'
      );
      const nextWfDir = hasWayfinderOverlay ? resolvedWayfinder.direction : '';
      const nextWfType = hasWayfinderOverlay
        ? resolvedWayfinder.targetType || 'exit'
        : '';
      if (
        layerCache.wfDirection !== nextWfDir ||
        layerCache.wfTargetType !== nextWfType ||
        layerCache.wfBeacon !== isBeaconActive
      ) {
        layerCache.wfDirection = nextWfDir;
        layerCache.wfTargetType = nextWfType;
        layerCache.wfBeacon = isBeaconActive;
        layerCache.wayfinderOverlay = hasWayfinderOverlay
          ? {
              direction: nextWfDir,
              targetType: nextWfType,
              isBeaconActive,
            }
          : null;
      }

      if (isDevDiagnosticsRuntime()) {
        recordDevMinimapEvent('snapshotPublish');
      }
      setSceneSnapshot({
        projection: stableProjection,
        terrainRaster,
        echoDots: layerCache.echoDots,
        startMarker: layerCache.startMarker,
        exitMarker: layerCache.exitMarker,
        visibleHazards: layerCache.visibleHazards,
        visibleItems: layerCache.visibleItems,
        visibleKeycards: layerCache.visibleKeycards,
        visibleEnemies: layerCache.visibleEnemies,
        wayfinderOverlay: layerCache.wayfinderOverlay,
        activeHintLabel,
        isEchoActive,
        isCompassActive: Boolean(data.spectralCompassActive),
        isLanternActive: Boolean(data.spiritLanternActive),
      });
    },
    [ensureExploration, playerXAnim, playerYAnim, playerYawDegAnim]
  );

  useEffect(() => {
    const isRunChange =
      lastEffectRunKeyRef.current !== runKey ||
      liveMotionRef.current.runKey !== runKey;
    lastEffectRunKeyRef.current = runKey;
    if (isRunChange) {
      const alreadySyncedForCurrentMaze = Boolean(
        maze &&
          liveMotionRef.current.runKey === runKey &&
          liveMotionRef.current.syncedMaze === maze
      );
      if (!alreadySyncedForCurrentMaze) {
        const seedCell = playerCell || maze?.start || null;
        liveMotionRef.current.runKey = runKey;
        liveMotionRef.current.syncedMaze = null;
        if (seedCell && Number.isInteger(seedCell.row) && Number.isInteger(seedCell.col)) {
          liveMotionRef.current.cell.row = seedCell.row;
          liveMotionRef.current.cell.col = seedCell.col;
          liveMotionRef.current.hasCell = true;
        } else {
          liveMotionRef.current.hasCell = false;
        }
        liveMotionRef.current.hasWorldPos = false;
        liveMotionRef.current.yaw = 0;
        liveMotionRef.current.enemies = null;
        liveMotionRef.current.enemyCount = 0;
        liveMotionRef.current.hazards = null;
        liveMotionRef.current.hazardCount = 0;
        liveMotionRef.current.hazardSignature = 0;
        resetInstanceCaches();
      }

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
    } else if (
      playerCell &&
      Number.isInteger(playerCell.row) &&
      Number.isInteger(playerCell.col)
    ) {
      liveMotionRef.current.cell.row = playerCell.row;
      liveMotionRef.current.cell.col = playerCell.col;
      liveMotionRef.current.hasCell = true;
    }
    if (!visibleRef.current) {
      pendingSyncOnVisibleRef.current = true;
      return;
    }
    pendingSyncOnVisibleRef.current = false;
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
    resetInstanceCaches,
    syncMinimapVisuals,
  ]);

  useEffect(() => {
    if (visible && pendingSyncOnVisibleRef.current) {
      pendingSyncOnVisibleRef.current = false;
      syncMinimapVisuals(true);
    }
  }, [visible, syncMinimapVisuals]);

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
      canvasSizeRef.current.width = w;
      canvasSizeRef.current.height = h;
      if (!visibleRef.current) {
        pendingSyncOnVisibleRef.current = true;
        return;
      }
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

    const motion = liveMotionRef.current;
    const currentCell = motion.hasCell
      ? motion.cell
      : playerCell || data.maze.start;
    const hint = computeWayfinderHint({
      maze: data.maze,
      playerCell: currentCell,
      playerWorldPos: motion.hasWorldPos ? motion.worldPos : null,
      yaw: motion.yaw,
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

  const resolveOnDemandWayfinderTarget = useCallback((data) => {
    if (!data?.wayfinderEnabled || !data?.maze) return null;
    if (data.liveWayfinderTarget) return data.liveWayfinderTarget;
    const motion = liveMotionRef.current;
    const cell = motion.hasCell
      ? motion.cell
      : data.playerCell || data.maze.start;
    if (!cell) return null;
    return computeWayfinderHint({
      maze: data.maze,
      playerCell: cell,
      playerWorldPos: motion.hasWorldPos ? motion.worldPos : null,
      yaw: motion.yaw,
      keycards: data.keycards,
      objectivesEnabled: data.objectivesEnabled,
      isExitLocked: data.isExitLocked,
    });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      syncFrame(frameData) {
        if (!frameData) return;
        if (isDevDiagnosticsRuntime()) {
          recordDevMinimapEvent('syncCall');
        }
        const data = latestDataRef.current;
        if (frameData.maze && data.maze && frameData.maze !== data.maze) {
          return;
        }
        // Ensure runKey exploration/cache reset completes BEFORE writing live pose/enemies
        // so frames published during NativeGameplayViewport's setMaze() effect are preserved.
        ensureExploration(data);

        const motion = liveMotionRef.current;
        if (frameData.maze && frameData.maze === data.maze) {
          motion.syncedMaze = frameData.maze;
        }
        let discreteChange = Boolean(frameData.force);

        if (
          frameData.playerGridCell &&
          Number.isInteger(frameData.playerGridCell.row) &&
          Number.isInteger(frameData.playerGridCell.col)
        ) {
          if (
            !motion.hasCell ||
            motion.cell.row !== frameData.playerGridCell.row ||
            motion.cell.col !== frameData.playerGridCell.col
          ) {
            discreteChange = true;
          }
          motion.cell.row = frameData.playerGridCell.row;
          motion.cell.col = frameData.playerGridCell.col;
          motion.hasCell = true;
        }
        if (
          frameData.playerWorldPos &&
          Number.isFinite(frameData.playerWorldPos.x) &&
          Number.isFinite(frameData.playerWorldPos.z)
        ) {
          motion.worldPos.x = frameData.playerWorldPos.x;
          motion.worldPos.y = Number.isFinite(frameData.playerWorldPos.y)
            ? frameData.playerWorldPos.y
            : 0;
          motion.worldPos.z = frameData.playerWorldPos.z;
          motion.hasWorldPos = true;
        }
        if (Number.isFinite(frameData.yaw)) {
          motion.yaw = frameData.yaw;
        }
        if (frameData.enemies !== undefined) {
          const nextCount = getCollectionCount(frameData.enemies);
          if (
            motion.enemies !== frameData.enemies ||
            motion.enemyCount !== nextCount
          ) {
            discreteChange = true;
          }
          motion.enemies = frameData.enemies;
          motion.enemyCount = nextCount;
        } else if (frameData.enemyManager?.enemies) {
          const nextEnemies = frameData.enemyManager.enemies;
          const nextCount = getCollectionCount(nextEnemies);
          if (
            motion.enemies !== nextEnemies ||
            motion.enemyCount !== nextCount
          ) {
            discreteChange = true;
          }
          motion.enemies = nextEnemies;
          motion.enemyCount = nextCount;
        }
        if (frameData.hazards !== undefined) {
          const nextHazards = frameData.hazards;
          const nextMeta = computeMinimapHazardsStateMeta(
            nextHazards,
            hazardMetaScratchRef.current
          );
          if (
            motion.hazards !== nextHazards ||
            motion.hazardCount !== nextMeta.count ||
            motion.hazardSignature !== nextMeta.signature
          ) {
            discreteChange = true;
          }
          motion.hazards = nextHazards;
          motion.hazardCount = nextMeta.count;
          motion.hazardSignature = nextMeta.signature;
        } else if (frameData.hazardManager !== undefined) {
          const nextHazards = frameData.hazardManager?.hazards ?? null;
          const nextMeta = computeMinimapHazardsStateMeta(
            nextHazards,
            hazardMetaScratchRef.current
          );
          if (
            motion.hazards !== nextHazards ||
            motion.hazardCount !== nextMeta.count ||
            motion.hazardSignature !== nextMeta.signature
          ) {
            discreteChange = true;
          }
          motion.hazards = nextHazards;
          motion.hazardCount = nextMeta.count;
          motion.hazardSignature = nextMeta.signature;
        }

        if (!visibleRef.current) {
          pendingSyncOnVisibleRef.current = true;
          return;
        }
        const nowMs = Date.now();
        if (
          !discreteChange &&
          nowMs - lastSyncFrameMsRef.current < MINIMAP_SYNC_FRAME_MIN_INTERVAL_MS
        ) {
          return;
        }
        lastSyncFrameMsRef.current = nowMs;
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
        const resolvedHint =
          data.activeHint || resolveOnDemandWayfinderTarget(data);
        return buildMinimapSnapshot({
          maze: data.maze,
          exploration,
          playerCell: motion.hasCell ? motion.cell : data.maze.start,
          playerWorldPos: motion.hasWorldPos ? motion.worldPos : null,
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
          activeHint: resolvedHint,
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
          target: resolveOnDemandWayfinderTarget(data),
        };
      },
    }),
    [
      ensureExploration,
      hintState.remaining,
      hintState.runKey,
      resolveOnDemandWayfinderTarget,
      syncMinimapVisuals,
      triggerHint,
    ]
  );

  if (!maze) {
    return null;
  }

  const {
    projection,
    terrainRaster,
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
          {/* Layer 1 & 2: Explored Wall & Corridor Terrain Raster */}
          <TerrainLayer
            terrainRaster={terrainRaster}
            cellSize={cellSize}
            offsetX={offsetX}
            offsetY={offsetY}
          />

          {/* Layer 3: Echo Reveal Path Dots */}
          <EchoDotsLayer
            echoDots={echoDots}
            cellSize={cellSize}
            offsetX={offsetX}
            offsetY={offsetY}
          />

          {/* Layer 4 & 5: Discovered Start Elevator & Exit Gate */}
          <ObjectivesMarkersLayer
            startMarker={startMarker}
            exitMarker={exitMarker}
            cellSize={cellSize}
            offsetX={offsetX}
            offsetY={offsetY}
          />

          {/* Layer 6: Discovered Hazards */}
          <HazardsLayer
            visibleHazards={visibleHazards}
            cellSize={cellSize}
            offsetX={offsetX}
            offsetY={offsetY}
          />

          {/* Layer 7: Discovered Collectibles */}
          <CollectiblesLayer
            visibleItems={visibleItems}
            cellSize={cellSize}
            offsetX={offsetX}
            offsetY={offsetY}
          />

          {/* Layer 8: Discovered Keycards */}
          <KeycardsLayer
            visibleKeycards={visibleKeycards}
            cellSize={cellSize}
            offsetX={offsetX}
            offsetY={offsetY}
          />

          {/* Layer 9: Visibility-Filtered Enemies */}
          <EnemiesLayer
            visibleEnemies={visibleEnemies}
            cellSize={cellSize}
            offsetX={offsetX}
            offsetY={offsetY}
          />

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
    shadowColor: COLORS.shadowDeep,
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
    shadowColor: COLORS.shadowDeep,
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
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: MINIMAP_COLORS.hintBannerText,
    includeFontPadding: false,
  },
  hintBannerTextNarrow: {
    fontSize: 11,
  },
});
