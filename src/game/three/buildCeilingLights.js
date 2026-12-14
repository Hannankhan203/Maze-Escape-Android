import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE, gridToWorld } from '../world/worldCoords';
import { MAZE_CEILING_CONFIG } from './buildMazeCeiling';
import {
  FACE_TOP,
  buildMergedBoxesWithCulling,
  countKeptBoxTriangles,
} from './geometryOptimization';
import {
  buildChunkedInstancedLayerNode,
  buildChunkedLayerNode,
  createMazeChunkLayout,
  shouldChunkLayer,
  splitAxisAlignedBoxToChunks,
} from './spatialChunking';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDER_QUALITY_PRESETS,
  normalizeQualityPreset,
} from './renderConfig';
import {
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  getMaterialForQualityTier,
  isSharedResource,
  markSharedResource,
  registerSharedPoolClearer,
} from './sharedResources';

/**
 * Abandoned underground industrial ceiling light fixtures and strictly budgeted
 * overhead lighting controller for THE ABYSS Android.
 *
 * Implements:
 * - 3 industrial fixture types: recessed_panel, cage_bulkhead, fluorescent_batten
 * - Deterministic stratified states: ~58% working, ~24% flickering, ~18% burned_out
 * - Guaranteed working fixture near maze.start
 * - Strictly preset-budgeted localized non-shadow PointLights:
 *   * performance: 0 dynamic PointLights (emissive diffusers only, no halos/flicker)
 *   * balanced:    max 2 non-shadow PointLights + subtle flicker + radial DataTexture halos
 *   * high:        max 4 non-shadow PointLights + subtle flicker + radial DataTexture halos
 * - Zero SpotLights, zero shadow maps, zero CanvasTexture, zero per-frame allocations.
 */

export const CEILING_LIGHT_CONFIG = Object.freeze({
  minFixtureY: 3.3,
  maxPoolPointLights: 4,
  pointLightDistance: 14.5,
  pointLightDecay: 1.75,
});

export const CEILING_LIGHT_PALETTE = Object.freeze({
  housingSteel: 0x2c394b,
  workingWarmCool: 0xcbe4ff,
  workingIndustrial: 0xd8ebff,
  flickeringTint: 0xb7d4f2,
  burnedOutGlass: 0x1d2633,
  haloColor: 0x9ac4f5,
  pointLightColor: 0xc8e1ff,
});

const lightSharedPool = new Map();

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function hash2i(ix, iy, seed = 1301) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

export function resolveOverheadPointLightBudget(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const presetBudget =
    RENDER_QUALITY_PRESETS[presetId]?.environment?.maxDynamicLights;
  if (Number.isFinite(presetBudget)) {
    return Math.max(
      0,
      Math.min(CEILING_LIGHT_CONFIG.maxPoolPointLights, Math.floor(presetBudget))
    );
  }
  if (presetId === 'high') return 4;
  if (presetId === 'balanced') return 2;
  return 0;
}

function getPooledCeilingLightResources() {
  const key = 'ceiling-lights:shared';
  let entry = lightSharedPool.get(key);
  if (entry) return entry;

  // Unit diffuser box (scaled per fixture instance)
  const diffuserGeo = new THREE.BoxGeometry(1, 1, 1);
  // Unit downward-facing radial halo plane
  const haloGeo = new THREE.PlaneGeometry(1, 1);
  haloGeo.rotateX(Math.PI / 2);

  // Pure Uint8Array radial soft glow DataTexture (64x64)
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y += 1) {
    const dy = (y - half) / half;
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const r = Math.hypot(dx, dy);
      const falloff = r >= 1 ? 0 : Math.pow(1 - r, 2.35);
      const core = Math.exp(-r * r * 5.0) * 0.45;
      const alpha = clamp(falloff * 0.72 + core, 0, 1);
      const p = (y * size + x) * 4;
      data[p] = 255;
      data[p + 1] = 255;
      data[p + 2] = 255;
      data[p + 3] = Math.round(alpha * 255);
    }
  }

  const haloTex = new THREE.DataTexture(
    data,
    size,
    size,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  haloTex.colorSpace = THREE.SRGBColorSpace;
  haloTex.magFilter = THREE.LinearFilter;
  haloTex.minFilter = THREE.LinearFilter;
  haloTex.generateMipmaps = false;
  haloTex.needsUpdate = true;

  markSharedResource(diffuserGeo);
  markSharedResource(haloGeo);
  markSharedResource(haloTex);

  entry = { diffuserGeo, haloGeo, haloTex };
  lightSharedPool.set(key, entry);
  return entry;
}

export function disposeCeilingLightPools() {
  for (const entry of lightSharedPool.values()) {
    if (!entry) continue;
    entry.diffuserGeo?.dispose?.();
    entry.haloGeo?.dispose?.();
    entry.haloTex?.dispose?.();
  }
  lightSharedPool.clear();
}

export function getCeilingLightPoolStats() {
  return {
    entries: lightSharedPool.size,
  };
}

registerSharedPoolClearer(disposeCeilingLightPools);

function overlapsRect(ax0, ax1, az0, az1, bx0, bx1, bz0, bz1, margin = 0) {
  return (
    ax0 < bx1 + margin &&
    ax1 > bx0 - margin &&
    az0 < bz1 + margin &&
    az1 > bz0 - margin
  );
}

/**
 * 2D grid line-of-sight check between two world points so pooled overhead
 * PointLights prioritize fixtures visible from the active camera corridor.
 */
function hasGridLineOfSight(grid, rows, cols, x0, z0, x1, z1) {
  if (!grid || rows <= 0 || cols <= 0) return true;
  const originX = -(cols * CELL_SIZE) * 0.5;
  const originZ = -(rows * CELL_SIZE) * 0.5;

  const dx = x1 - x0;
  const dz = z1 - z0;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.25) return true;

  const steps = Math.max(2, Math.min(24, Math.ceil(dist / (CELL_SIZE * 0.35))));
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const sx = x0 + dx * t;
    const sz = z0 + dz * t;
    const col = Math.floor((sx - originX) / CELL_SIZE);
    const row = Math.floor((sz - originZ) / CELL_SIZE);
    if (row < 0 || row >= rows || col < 0 || col >= cols) return false;
    if (grid[row][col] === CELL_TYPES.WALL) return false;
  }
  return true;
}

function buildHousingLayer(boxes, material, chunkLayout) {
  if (!boxes || boxes.length === 0) return null;

  const buckets = chunkLayout.isChunked
    ? Array.from({ length: chunkLayout.totalChunks }, () => [])
    : null;
  let occupiedChunks = 0;

  if (buckets) {
    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i];
      if (box.rx || box.ry || box.rz) {
        const cIdx = chunkLayout.getChunkIndex(box.cx, box.cz);
        if (buckets[cIdx].length === 0) occupiedChunks += 1;
        buckets[cIdx].push(box);
      } else {
        const pieces = splitAxisAlignedBoxToChunks(box, chunkLayout);
        for (let j = 0; j < pieces.length; j += 1) {
          const piece = pieces[j];
          if (buckets[piece.chunkIndex].length === 0) occupiedChunks += 1;
          buckets[piece.chunkIndex].push(piece.item);
        }
      }
    }
  }

  const useChunks = shouldChunkLayer({
    layout: chunkLayout,
    triangleCount: countKeptBoxTriangles(boxes),
    occupiedChunks,
  });

  const chunkEntries = [];
  if (useChunks) {
    for (let cIdx = 0; cIdx < buckets.length; cIdx += 1) {
      if (buckets[cIdx].length === 0) continue;
      const geo = buildMergedBoxesWithCulling(buckets[cIdx], {
        tileUnits: 1.2,
        worldTileUVs: false,
        includeVertexColors: true,
      });
      if (geo) chunkEntries.push({ chunkIndex: cIdx, geometry: geo });
    }
  } else {
    const geo = buildMergedBoxesWithCulling(boxes, {
      tileUnits: 1.2,
      worldTileUVs: false,
      includeVertexColors: true,
    });
    if (geo) chunkEntries.push({ chunkIndex: 0, geometry: geo });
  }

  return buildChunkedLayerNode({
    layerName: 'maze-ceiling-light-housings',
    chunkEntries,
    material,
    castShadow: false,
    receiveShadow: false,
    layout: useChunks ? chunkLayout : { ...chunkLayout, isChunked: false },
  });
}

function evaluateFixtureFlickerFactor(fixture, elapsedSec) {
  // Subtle, organic industrial ballast stutter (never strobe-like)
  const t = elapsedSec * fixture.flickerSpeed + fixture.phase;
  const slowWave = Math.sin(t) * 0.5 + 0.5;
  const fastHum = Math.sin(t * 5.7 + fixture.phase * 1.9) * 0.5 + 0.5;
  const dip = Math.sin(t * 0.37 + fixture.phase * 2.3);
  if (dip > 0.86) {
    return 0.24 + fastHum * 0.22;
  }
  return clamp(0.68 + slowWave * 0.22 + (fastHum - 0.5) * 0.14, 0.22, 1.0);
}

/**
 * Builds ceiling industrial lighting fixtures (housings, chunked instanced
 * diffusers, chunked radial halos, and a strictly preset-budgeted pool of
 * non-shadow-casting PointLights).
 */
export function buildCeilingLights(
  maze,
  {
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    chunkLayout: providedChunkLayout = null,
    ventMetadata = [],
    ductTrunks = [],
    excludedCutouts = [],
  } = {}
) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0) return null;

  const rows = grid.length;
  const cols = Array.isArray(grid[0]) ? grid[0].length : 0;
  if (cols === 0) return null;

  const preset = normalizeQualityPreset(qualityPreset);
  const chunkLayout = providedChunkLayout || createMazeChunkLayout(maze);
  const soffitY = MAZE_CEILING_CONFIG.soffitY; // 3.60m

  const startCell = maze?.start || { row: 1, col: 1 };
  const fixtureTypes = ['recessed_panel', 'cage_bulkhead', 'fluorescent_batten'];

  // Collect candidate walkable corridor cells with spacing so lights rhythmically
  // punctuate corridors without cluttering every tile.
  const candidates = [];
  for (let r = 1; r <= rows - 2; r += 1) {
    for (let c = 1; c <= cols - 2; c += 1) {
      if (grid[r][c] !== CELL_TYPES.PATH) continue;

      const isNearStart =
        Math.abs(r - startCell.row) + Math.abs(c - startCell.col) <= 1 &&
        !(r === startCell.row && c === startCell.col);

      // Rhythmic checkerboard-stride placement along corridors + guaranteed near start
      const strideHit = ((r + c) % 2 === 0 && hash2i(r, c, 1409) < 0.62) || isNearStart;
      if (!strideHit) continue;

      const wp = gridToWorld(r, c, maze);
      if (!wp) continue;

      // Align fixture orientation with dominant corridor axis
      const openX =
        (c > 0 && grid[r][c - 1] === CELL_TYPES.PATH) ||
        (c < cols - 1 && grid[r][c + 1] === CELL_TYPES.PATH);
      const openZ =
        (r > 0 && grid[r - 1][c] === CELL_TYPES.PATH) ||
        (r < rows - 1 && grid[r + 1][c] === CELL_TYPES.PATH);
      const alignX = openX && !openZ ? true : !openX && openZ ? false : hash2i(r, c, 1447) > 0.5;

      // Try subtle sub-coffer offsets (prefer central corridor axis, shift off ribs if needed)
      const offsetCandidates = [
        { ox: 0, oz: -0.58 },
        { ox: 0, oz: 0.58 },
        { ox: 0.56, oz: -0.56 },
        { ox: -0.56, oz: 0.56 },
      ];

      let chosen = null;
      for (let o = 0; o < offsetCandidates.length; o += 1) {
        const fx = wp.x + offsetCandidates[o].ox;
        const fz = wp.z + offsetCandidates[o].oz;
        const halfX = alignX ? 0.62 : 0.28;
        const halfZ = alignX ? 0.28 : 0.62;

        // Avoid elevator shaft cutouts
        let blocked = false;
        for (let k = 0; k < excludedCutouts.length; k += 1) {
          const cut = excludedCutouts[k];
          if (
            overlapsRect(
              fx - halfX,
              fx + halfX,
              fz - halfZ,
              fz + halfZ,
              cut.minX,
              cut.maxX,
              cut.minZ,
              cut.maxZ,
              0.25
            )
          ) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        // Avoid HVAC trunks
        for (let t = 0; t < ductTrunks.length; t += 1) {
          const tr = ductTrunks[t];
          if (
            overlapsRect(
              fx - halfX,
              fx + halfX,
              fz - halfZ,
              fz + halfZ,
              tr.minX,
              tr.maxX,
              tr.minZ,
              tr.maxZ,
              0.14
            )
          ) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        // Avoid vents
        for (let v = 0; v < ventMetadata.length; v += 1) {
          const vm = ventMetadata[v];
          if (
            overlapsRect(
              fx - halfX,
              fx + halfX,
              fz - halfZ,
              fz + halfZ,
              vm.x - vm.width * 0.5,
              vm.x + vm.width * 0.5,
              vm.z - vm.depth * 0.5,
              vm.z + vm.depth * 0.5,
              0.16
            )
          ) {
            blocked = true;
            break;
          }
        }
        if (!blocked) {
          chosen = { fx, fz };
          break;
        }
      }

      if (!chosen) continue;

      candidates.push({
        row: r,
        col: c,
        x: chosen.fx,
        z: chosen.fz,
        alignX,
        isNearStart,
        distToStart: Math.hypot(r - startCell.row, c - startCell.col),
      });
    }
  }

  // Cap total fixtures reasonably on huge 51x51 mazes while preserving full density on 13x13
  const maxFixtures = rows >= 35 ? 180 : rows >= 21 ? 96 : 42;
  candidates.sort((a, b) => a.distToStart - b.distToStart);
  const selected = candidates.slice(0, maxFixtures);

  // Assign deterministic stratified states (~58% working, ~24% flickering, ~18% burned_out)
  // guaranteeing the closest corridor fixture to maze.start (index 0) is always 'working'.
  const totalSelected = selected.length;
  const targetFlickering =
    totalSelected > 2 ? Math.max(1, Math.round(totalSelected * 0.24)) : 0;
  const targetBurnedOut =
    totalSelected > 3 ? Math.max(1, Math.round(totalSelected * 0.18)) : 0;

  const stateByIdx = new Array(totalSelected).fill('working');
  if (totalSelected > 1) {
    const rankedNonStart = [];
    for (let i = 1; i < totalSelected; i += 1) {
      const item = selected[i];
      rankedNonStart.push({
        idx: i,
        score: hash2i(item.row, item.col, 1613),
      });
    }
    rankedNonStart.sort((a, b) => a.score - b.score);

    let cursor = 0;
    for (let k = 0; k < targetBurnedOut && cursor < rankedNonStart.length; k += 1) {
      stateByIdx[rankedNonStart[cursor].idx] = 'burned_out';
      cursor += 1;
    }
    for (let k = 0; k < targetFlickering && cursor < rankedNonStart.length; k += 1) {
      stateByIdx[rankedNonStart[cursor].idx] = 'flickering';
      cursor += 1;
    }
  }

  const fixtures = [];
  const housingBoxes = [];
  let workingCount = 0;
  let flickeringCount = 0;
  let burnedOutCount = 0;

  for (let i = 0; i < totalSelected; i += 1) {
    const item = selected[i];
    const typeIdx =
      Math.floor(hash2i(item.row, item.col, 1559) * fixtureTypes.length) %
      fixtureTypes.length;
    const fixtureType = fixtureTypes[typeIdx];
    const state = stateByIdx[i];

    if (state === 'working') workingCount += 1;
    else if (state === 'flickering') flickeringCount += 1;
    else burnedOutCount += 1;

    const len =
      fixtureType === 'fluorescent_batten'
        ? 1.12
        : fixtureType === 'recessed_panel'
          ? 0.92
          : 0.48;
    const wid =
      fixtureType === 'fluorescent_batten'
        ? 0.24
        : fixtureType === 'recessed_panel'
          ? 0.44
          : 0.32;
    const sx = item.alignX ? len : wid;
    const sz = item.alignX ? wid : len;

    const housingH =
      fixtureType === 'fluorescent_batten'
        ? 0.1
        : fixtureType === 'cage_bulkhead'
          ? 0.14
          : 0.06;
    const housingCy = soffitY - housingH * 0.5;
    const diffuserY = Math.max(
      CEILING_LIGHT_CONFIG.minFixtureY,
      soffitY - housingH - 0.015
    );

    // Build industrial fixture housing geometry
    if (fixtureType === 'fluorescent_batten') {
      // Spine channel + twin angled reflector wings
      housingBoxes.push({
        cx: item.x,
        cy: housingCy + 0.015,
        cz: item.z,
        sx: sx * 1.02,
        sy: 0.065,
        sz: sz * 0.7,
        shade: 0.94,
        cullFaces: FACE_TOP,
      });
      const wingOff = wid * 0.48;
      if (item.alignX) {
        housingBoxes.push(
          {
            cx: item.x,
            cy: housingCy - 0.015,
            cz: item.z - wingOff,
            sx: sx * 0.98,
            sy: 0.018,
            sz: 0.12,
            rx: 0.48,
            shade: 0.86,
          },
          {
            cx: item.x,
            cy: housingCy - 0.015,
            cz: item.z + wingOff,
            sx: sx * 0.98,
            sy: 0.018,
            sz: 0.12,
            rx: -0.48,
            shade: 0.86,
          }
        );
      } else {
        housingBoxes.push(
          {
            cx: item.x - wingOff,
            cy: housingCy - 0.015,
            cz: item.z,
            sx: 0.12,
            sy: 0.018,
            sz: sz * 0.98,
            rz: -0.48,
            shade: 0.86,
          },
          {
            cx: item.x + wingOff,
            cy: housingCy - 0.015,
            cz: item.z,
            sx: 0.12,
            sy: 0.018,
            sz: sz * 0.98,
            rz: 0.48,
            shade: 0.86,
          }
        );
      }
    } else if (fixtureType === 'cage_bulkhead') {
      // Heavy cast bulkhead base + protective outer wire-guard bars
      housingBoxes.push(
        {
          cx: item.x,
          cy: soffitY - 0.035,
          cz: item.z,
          sx: sx + 0.08,
          sy: 0.07,
          sz: sz + 0.08,
          shade: 0.88,
          cullFaces: FACE_TOP,
        },
        {
          cx: item.x,
          cy: diffuserY - 0.025,
          cz: item.z,
          sx: item.alignX ? sx * 0.95 : 0.03,
          sy: 0.02,
          sz: item.alignX ? 0.03 : sz * 0.95,
          shade: 0.74,
        },
        {
          cx: item.x,
          cy: diffuserY - 0.025,
          cz: item.z,
          sx: item.alignX ? 0.03 : sx * 0.95,
          sy: 0.02,
          sz: item.alignX ? sz * 0.95 : 0.03,
          shade: 0.74,
        }
      );
    } else {
      // Recessed industrial troffer bezel
      housingBoxes.push({
        cx: item.x,
        cy: housingCy,
        cz: item.z,
        sx: sx + 0.08,
        sy: housingH,
        sz: sz + 0.08,
        shade: 0.92,
        cullFaces: FACE_TOP,
      });
    }

    const baseColorHex =
      state === 'burned_out'
        ? CEILING_LIGHT_PALETTE.burnedOutGlass
        : state === 'flickering'
          ? CEILING_LIGHT_PALETTE.flickeringTint
          : i % 2 === 0
            ? CEILING_LIGHT_PALETTE.workingIndustrial
            : CEILING_LIGHT_PALETTE.workingWarmCool;

    fixtures.push({
      index: i,
      row: item.row,
      col: item.col,
      x: item.x,
      y: diffuserY,
      z: item.z,
      sx: sx * 0.88,
      sy: fixtureType === 'cage_bulkhead' ? 0.07 : 0.035,
      sz: sz * 0.88,
      haloRadius: fixtureType === 'cage_bulkhead' ? 1.55 : 2.1,
      type: fixtureType,
      state,
      baseColorHex,
      phase: hash2i(item.row, item.col, 1721) * Math.PI * 2,
      flickerSpeed: 2.1 + hash2i(item.row, item.col, 1759) * 2.4,
      currentFactor: state === 'burned_out' ? 0.0 : state === 'working' ? 1.0 : 0.74,
    });
  }

  const shared = getPooledCeilingLightResources();
  const group = new THREE.Group();
  group.name = 'maze-ceiling-lights-group';

  // 1. Merged / chunked fixture steel housings
  const housingMat = createTieredMaterial(
    {
      color: CEILING_LIGHT_PALETTE.housingSteel,
      roughness: 0.74,
      metalness: 0.5,
      vertexColors: true,
    },
    { useLambert: preset === 'performance' }
  );
  const housingsNode = buildHousingLayer(housingBoxes, housingMat, chunkLayout);
  if (housingsNode) {
    group.add(housingsNode);
  }

  // 2. Chunked InstancedMesh emissive diffusers (unlit MeshBasicMaterial -> crisp emissive look without shader cost)
  const diffuserMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    fog: true,
  });
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();

  const diffuserResult = buildChunkedInstancedLayerNode({
    layerName: 'maze-ceiling-light-diffusers',
    items: fixtures,
    geometry: shared.diffuserGeo,
    material: diffuserMat,
    getCoords: (f) => ({ x: f.x, z: f.z }),
    applyInstance: (f, _idx, _mesh, matrix, color) => {
      tmpPos.set(f.x, f.y, f.z);
      tmpScale.set(f.sx, f.sy, f.sz);
      matrix.compose(tmpPos, tmpQuat, tmpScale);
      color.setHex(f.baseColorHex).multiplyScalar(f.state === 'burned_out' ? 1.0 : f.currentFactor);
    },
    layout: chunkLayout,
    trackColors: true,
  });
  if (diffuserResult.node) {
    group.add(diffuserResult.node);
  }

  // 3. Chunked InstancedMesh soft radial halos (hidden on Performance preset)
  const activeFixtures = fixtures.filter((f) => f.state !== 'burned_out');
  const haloMat = new THREE.MeshBasicMaterial({
    map: shared.haloTex,
    color: CEILING_LIGHT_PALETTE.haloColor,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  const haloResult = buildChunkedInstancedLayerNode({
    layerName: 'maze-ceiling-light-halos',
    items: activeFixtures,
    geometry: shared.haloGeo,
    material: haloMat,
    getCoords: (f) => ({ x: f.x, z: f.z }),
    applyInstance: (f, _idx, _mesh, matrix, color) => {
      tmpPos.set(f.x, f.y - 0.04, f.z);
      tmpScale.set(f.haloRadius, 1, f.haloRadius);
      matrix.compose(tmpPos, tmpQuat, tmpScale);
      color.setHex(f.baseColorHex).multiplyScalar(f.currentFactor);
    },
    layout: chunkLayout,
    trackColors: true,
  });
  if (haloResult.node) {
    group.add(haloResult.node);
  }

  // Map fixture.index -> halo target for zero-allocation flicker updates
  const haloTargetByFixtureIndex = new Map();
  for (let i = 0; i < activeFixtures.length; i += 1) {
    haloTargetByFixtureIndex.set(activeFixtures[i].index, haloResult.itemTargets[i]);
  }

  // 4. Strictly preset-budgeted pooled non-shadow-casting PointLights
  // Stored in `pointLightPool` (4 reusable lights) and ONLY `0 / 2 / 4` are
  // attached to `pointLightsGroup` based on active quality preset.
  const pointLightsGroup = new THREE.Group();
  pointLightsGroup.name = 'maze-ceiling-point-lights';
  group.add(pointLightsGroup);

  const pointLightPool = [];
  for (let i = 0; i < CEILING_LIGHT_CONFIG.maxPoolPointLights; i += 1) {
    const pl = new THREE.PointLight(
      CEILING_LIGHT_PALETTE.pointLightColor,
      0,
      CEILING_LIGHT_CONFIG.pointLightDistance,
      CEILING_LIGHT_CONFIG.pointLightDecay
    );
    pl.name = `ceiling-overhead-point-light-${i}`;
    pl.castShadow = false;
    pl.visible = false;
    pointLightPool.push(pl);
  }

  // Preallocated scratch structures for zero-allocation per-frame updates
  const flickeringFixtures = fixtures.filter((f) => f.state === 'flickering');
  const dirtyDiffuserMeshes = new Set();
  const dirtyHaloMeshes = new Set();

  group.userData = {
    isCeilingLights: true,
    mazeGrid: grid,
    mazeRows: rows,
    mazeCols: cols,
    fixtures,
    activeFixtures,
    flickeringFixtures,
    fixtureCount: fixtures.length,
    stateCounts: {
      working: workingCount,
      flickering: flickeringCount,
      burnedOut: burnedOutCount,
    },
    housingsNode,
    diffuserNode: diffuserResult.node,
    diffuserTargets: diffuserResult.itemTargets,
    diffuserMeshes: diffuserResult.meshes,
    haloNode: haloResult.node,
    haloTargetByFixtureIndex,
    haloMeshes: haloResult.meshes,
    housingMat,
    diffuserMat,
    haloMat,
    pointLightsGroup,
    pointLightPool,
    activeLightBudget: 0,
    activePreset: preset,
    tempColor: new THREE.Color(),
    dirtyDiffuserMeshes,
    dirtyHaloMeshes,
    topCandidates: new Array(CEILING_LIGHT_CONFIG.maxPoolPointLights).fill(null),
    topScores: new Float32Array(CEILING_LIGHT_CONFIG.maxPoolPointLights),
    lastFocusX: Number.NaN,
    lastFocusZ: Number.NaN,
    lastHighContrast: null,
    settledStaticFlicker: false,
    lastFlickerUpdateSec: -Infinity,
  };

  syncCeilingLightsQuality(group, preset);
  return group;
}

/**
 * Synchronizes halo visibility and strictly enforces the active PointLight
 * budget (`0` performance, `2` balanced, `4` high) without rebuilding fixtures.
 */
export function syncCeilingLightsQuality(
  lightsGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  { reducedMotion = false } = {}
) {
  if (!lightsGroup || !lightsGroup.userData?.isCeilingLights) return;
  const preset = normalizeQualityPreset(qualityPreset);
  const ud = lightsGroup.userData;
  const budget = resolveOverheadPointLightBudget(preset);
  const enableHalos =
    preset !== 'performance' &&
    Boolean(RENDER_QUALITY_PRESETS[preset]?.environment?.enableFixtureHalos);

  const useLambert = preset === 'performance';
  if (ud.housingsNode) {
    applyMaterialTierToObject3D(ud.housingsNode, useLambert);
  }
  if (ud.housingMat) {
    ud.housingMat = getMaterialForQualityTier(ud.housingMat, useLambert);
  }

  if (ud.haloNode) {
    ud.haloNode.visible = enableHalos;
  }

  // Attach strictly `budget` PointLights to the scene graph (0 on performance!)
  const pool = ud.pointLightPool;
  const plGroup = ud.pointLightsGroup;
  for (let i = 0; i < pool.length; i += 1) {
    const pl = pool[i];
    if (i < budget) {
      pl.visible = true;
      if (pl.parent !== plGroup) {
        plGroup.add(pl);
      }
    } else {
      pl.visible = false;
      pl.intensity = 0;
      if (pl.parent === plGroup) {
        plGroup.remove(pl);
      }
    }
  }

  ud.activeLightBudget = budget;
  ud.activePreset = preset;
  ud.lastFocusX = Number.NaN;
  ud.lastFocusZ = Number.NaN;
  ud.lastHighContrast = null;
  ud.lastFlickerUpdateSec = -Infinity;

  // On performance or reducedMotion, settle flickering fixtures to calm static glow
  if (preset === 'performance' || reducedMotion) {
    applyStaticFlickerState(ud);
  } else {
    ud.settledStaticFlicker = false;
  }
}

function applyStaticFlickerState(ud) {
  if (ud.settledStaticFlicker) return;
  const col = ud.tempColor;
  ud.dirtyDiffuserMeshes.clear();
  ud.dirtyHaloMeshes.clear();

  for (let i = 0; i < ud.flickeringFixtures.length; i += 1) {
    const f = ud.flickeringFixtures[i];
    f.currentFactor = 0.74;
    const dTarget = ud.diffuserTargets[f.index];
    if (dTarget) {
      col.setHex(f.baseColorHex).multiplyScalar(0.74);
      dTarget.mesh.setColorAt(dTarget.instanceIndex, col);
      ud.dirtyDiffuserMeshes.add(dTarget.mesh);
    }
    const hTarget = ud.haloTargetByFixtureIndex.get(f.index);
    if (hTarget && ud.haloNode?.visible) {
      col.setHex(f.baseColorHex).multiplyScalar(0.74);
      hTarget.mesh.setColorAt(hTarget.instanceIndex, col);
      ud.dirtyHaloMeshes.add(hTarget.mesh);
    }
  }

  for (const m of ud.dirtyDiffuserMeshes) {
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  for (const m of ud.dirtyHaloMeshes) {
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  ud.settledStaticFlicker = true;
}

/**
 * Steps subtle industrial ceiling light flicker and anchors pooled overhead
 * PointLights to the nearest visible corridor fixtures around `focusWorldPos`.
 * Zero per-frame allocations; completely skips flicker animation when paused,
 * reducedMotion, or on Performance preset.
 */
export function stepCeilingLights(
  lightsGroup,
  elapsedSec,
  {
    focusWorldPos = null,
    reducedMotion = false,
    highContrast = false,
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    paused = false,
  } = {}
) {
  if (!lightsGroup || !lightsGroup.userData?.isCeilingLights) return;
  if (paused) return;

  const ud = lightsGroup.userData;
  const preset = normalizeQualityPreset(qualityPreset || ud.activePreset);
  const animateFlicker =
    !reducedMotion &&
    preset !== 'performance' &&
    Boolean(RENDER_QUALITY_PRESETS[preset]?.environment?.enableFixtureAnimation);

  // 1. Update subtle flickering diffusers & halos at ~22 Hz (only when active)
  if (animateFlicker && ud.flickeringFixtures.length > 0) {
    ud.settledStaticFlicker = false;
    const flickerDue =
      !Number.isFinite(ud.lastFlickerUpdateSec) ||
      elapsedSec < ud.lastFlickerUpdateSec ||
      elapsedSec - ud.lastFlickerUpdateSec >= 0.045;
    if (flickerDue) {
      ud.lastFlickerUpdateSec = elapsedSec;
      ud.dirtyDiffuserMeshes.clear();
      ud.dirtyHaloMeshes.clear();
      const col = ud.tempColor;
      const halosVisible = Boolean(ud.haloNode?.visible);
      const hasFocus =
        Number.isFinite(focusWorldPos?.x) && Number.isFinite(focusWorldPos?.z);
      const fxFocus = hasFocus ? focusWorldPos.x : 0;
      const fzFocus = hasFocus ? focusWorldPos.z : 0;
      const maxFlickerDistSq = 34 * 34;

      for (let i = 0; i < ud.flickeringFixtures.length; i += 1) {
        const f = ud.flickeringFixtures[i];
        if (hasFocus) {
          const dx = f.x - fxFocus;
          const dz = f.z - fzFocus;
          if (dx * dx + dz * dz > maxFlickerDistSq) {
            continue;
          }
        }
        const factor = evaluateFixtureFlickerFactor(f, elapsedSec);
        const prevFactor = Number.isFinite(f.currentFactor) ? f.currentFactor : -1;
        if (Math.abs(factor - prevFactor) < 0.008) {
          continue;
        }
        f.currentFactor = factor;

        const dTarget = ud.diffuserTargets[f.index];
        if (dTarget) {
          col.setHex(f.baseColorHex).multiplyScalar(factor);
          dTarget.mesh.setColorAt(dTarget.instanceIndex, col);
          ud.dirtyDiffuserMeshes.add(dTarget.mesh);
        }
        if (halosVisible) {
          const hTarget = ud.haloTargetByFixtureIndex.get(f.index);
          if (hTarget) {
            col.setHex(f.baseColorHex).multiplyScalar(factor);
            hTarget.mesh.setColorAt(hTarget.instanceIndex, col);
            ud.dirtyHaloMeshes.add(hTarget.mesh);
          }
        }
      }

      for (const m of ud.dirtyDiffuserMeshes) {
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
      for (const m of ud.dirtyHaloMeshes) {
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
  } else if (!animateFlicker) {
    applyStaticFlickerState(ud);
  }

  // 2. Anchor active pooled PointLights (0 on performance, <=2 balanced, <=4 high)
  const budget = ud.activeLightBudget;
  if (budget <= 0 || ud.activeFixtures.length === 0) return;

  const fx = Number.isFinite(focusWorldPos?.x) ? focusWorldPos.x : 0;
  const fz = Number.isFinite(focusWorldPos?.z) ? focusWorldPos.z : 0;
  const topCandidates = ud.topCandidates;
  const topScores = ud.topScores;
  const moveDx = fx - ud.lastFocusX;
  const moveDz = fz - ud.lastFocusZ;
  const needsReselect =
    Number.isNaN(ud.lastFocusX) ||
    Number.isNaN(ud.lastFocusZ) ||
    ud.lastHighContrast !== Boolean(highContrast) ||
    moveDx * moveDx + moveDz * moveDz > 1.0;

  if (needsReselect) {
    ud.lastFocusX = fx;
    ud.lastFocusZ = fz;
    ud.lastHighContrast = Boolean(highContrast);

    for (let i = 0; i < budget; i += 1) {
      topCandidates[i] = null;
      topScores[i] = Infinity;
    }

    const activeList = ud.activeFixtures;
    for (let i = 0; i < activeList.length; i += 1) {
      const f = activeList[i];
      const dx = f.x - fx;
      const dz = f.z - fz;
      const distSq = dx * dx + dz * dz;
      if (distSq > 900) continue; // Ignore fixtures beyond 30m

      const los = hasGridLineOfSight(
        ud.mazeGrid,
        ud.mazeRows,
        ud.mazeCols,
        fx,
        fz,
        f.x,
        f.z
      );
      // Prioritize same-corridor line-of-sight fixtures over behind-wall fixtures
      const score = distSq * (los ? 1.0 : 4.2);

      // Insert into tiny sorted top-K (K <= 4)
      let slot = -1;
      for (let k = 0; k < budget; k += 1) {
        if (score < topScores[k]) {
          slot = k;
          break;
        }
      }
      if (slot !== -1) {
        for (let m = budget - 1; m > slot; m -= 1) {
          topScores[m] = topScores[m - 1];
          topCandidates[m] = topCandidates[m - 1];
        }
        topScores[slot] = score;
        topCandidates[slot] = f;
      }
    }
  }

  const baseIntensity = highContrast ? 2.55 : 2.05;
  const pool = ud.pointLightPool;
  for (let i = 0; i < budget; i += 1) {
    const pl = pool[i];
    const chosen = topCandidates[i];
    if (chosen) {
      pl.visible = true;
      if (needsReselect) {
        pl.position.set(chosen.x, chosen.y - 0.14, chosen.z);
      }
      pl.intensity = baseIntensity * chosen.currentFactor;
    } else {
      pl.visible = false;
      pl.intensity = 0;
    }
  }
}

export function disposeCeilingLights(lightsGroup) {
  if (!lightsGroup) return false;
  const ud = lightsGroup.userData || {};

  if (Array.isArray(ud.pointLightPool)) {
    for (let i = 0; i < ud.pointLightPool.length; i += 1) {
      const pl = ud.pointLightPool[i];
      if (pl?.parent) pl.parent.remove(pl);
      try {
        pl?.dispose?.();
      } catch {
        // Ignore teardown errors on lost context.
      }
    }
    ud.pointLightPool.length = 0;
  }

  const disposedGeos = new Set();
  const disposedMats = new Set();

  lightsGroup.traverse((node) => {
    if (node.geometry && !isSharedResource(node.geometry) && !disposedGeos.has(node.geometry)) {
      disposedGeos.add(node.geometry);
      try {
        node.geometry.dispose?.();
      } catch {
        // Ignore teardown errors.
      }
    }
    if (node.material) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (let i = 0; i < mats.length; i += 1) {
        const m = mats[i];
        if (m && !isSharedResource(m) && !disposedMats.has(m)) {
          disposedMats.add(m);
          disposeMaterialWithTierPeer(m);
        }
      }
    }
  });

  if (lightsGroup.parent) {
    lightsGroup.parent.remove(lightsGroup);
  }
  lightsGroup.clear();
  return true;
}
