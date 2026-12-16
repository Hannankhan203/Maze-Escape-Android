import * as THREE from 'three';
import {
  HIDING_SPOT_CONFIG,
  HIDING_SPOT_TYPES,
  isValidHidingSpotType,
} from '../mechanics/hidingConfig';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  normalizeQualityPreset,
} from './renderConfig';
import {
  applyMaterialTierToObject3D,
  disposeMaterialWithTierPeer,
  isSharedResource,
  markSharedResource,
  registerSharedPoolClearer,
} from './sharedResources';
import {
  HIDING_SPOT_PALETTE,
  collectHidingSpotPresetTextures,
  createHidingSpotInstanceMaterial,
  disposeHidingSpotTexturePools,
  getHidingSpotTexturePoolStats,
  getPooledHidingMaterial,
  isHidingSpotPresetCached,
  pruneUnusedHidingSpotTexturePools,
  syncHidingSpotMaterialTextures,
  warmHidingSpotTextureSetAsync,
} from './hidingSpotTextures';

const _hidingGeoPool = new Map();

export const SUPPORTED_HIDING_SPOT_MESH_TYPES = Object.freeze(
  new Set([
    HIDING_SPOT_TYPES.METAL_CUPBOARD,
    HIDING_SPOT_TYPES.ELEVATED_PLATFORM,
    HIDING_SPOT_TYPES.PIPE_CRAWLSPACE,
    HIDING_SPOT_TYPES.MACHINERY_HIDING,
    HIDING_SPOT_TYPES.WALL_ALCOVE,
    HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS,
    HIDING_SPOT_TYPES.FLOOR_HATCH,
    HIDING_SPOT_TYPES.STORAGE_SHELVES,
  ])
);

const NO_SHADOW_PART_PREFIXES = [
  'hiding-indicator',
  'pit-floor',
  'crawl-floor-mat',
  'crawl-flange-',
  'crawl-pressure-gauge',
  'crawl-curtain-bracket-',
  'crawl-curtain-ring-',
  'crawl-flap-stripe',
  'crawl-curtain-weight-',
  'locker-interior-liner',
  'locker-louver-top-',
  'locker-stencil-plate',
  'locker-handle',
  'locker-rail',
  'locker-top-shelf',
  'locker-hinge-',
  'locker-latch-tab',
  'locker-catch-plate',
  'locker-door-seam-',
  'locker-seam-',
  'platform-foot-',
  'platform-deck-pad',
  'platform-edge-stripe',
  'platform-grab-bracket-',
  'platform-gusset-',
  'platform-wall-flange-',
  'platform-under-rib-',
  'platform-bolt-',
  'machinery-fin-',
  'machinery-flywheel-spoke-',
  'machinery-door-louver-',
  'machinery-door-hinge-',
  'machinery-latch-escutcheon',
  'machinery-panel-latch',
  'machinery-door-interior-handle',
  'alcove-flange-',
  'alcove-grab-',
  'alcove-threshold',
  'curtain-bracket-',
  'curtain-ring-',
  'curtain-weight-',
  'hatch-rung-',
  'hatch-warning-bar',
  'hatch-wheel-latch',
];

function isNonSilhouetteShadowDetail(name) {
  if (!name) return false;
  for (let i = 0; i < NO_SHADOW_PART_PREFIXES.length; i += 1) {
    if (name.startsWith(NO_SHADOW_PART_PREFIXES[i])) return true;
  }
  return false;
}

function getPooledBoxGeo(w, h, d) {
  const key = `box:${w.toFixed(4)}:${h.toFixed(4)}:${d.toFixed(4)}`;
  let geo = _hidingGeoPool.get(key);
  if (!geo) {
    geo = markSharedResource(new THREE.BoxGeometry(w, h, d));
    _hidingGeoPool.set(key, geo);
  }
  return geo;
}

function getPooledCylGeo(rTop, rBot, h, segs) {
  const key = `cyl:${rTop.toFixed(4)}:${rBot.toFixed(4)}:${h.toFixed(4)}:${segs}`;
  let geo = _hidingGeoPool.get(key);
  if (!geo) {
    geo = markSharedResource(new THREE.CylinderGeometry(rTop, rBot, h, segs));
    _hidingGeoPool.set(key, geo);
  }
  return geo;
}

export function disposeHidingSpotPools() {
  for (const geo of _hidingGeoPool.values()) {
    try {
      geo?.dispose?.();
    } catch {
      // Ignore partial GL teardown errors.
    }
  }
  _hidingGeoPool.clear();
  disposeHidingSpotTexturePools();
}

export function getHidingSpotPoolStats() {
  const texStats = getHidingSpotTexturePoolStats();
  return {
    geometries: _hidingGeoPool.size,
    materials: texStats.materialEntries,
    textureBundles: texStats.textureBundles,
  };
}

registerSharedPoolClearer(disposeHidingSpotPools);

export {
  HIDING_SPOT_PALETTE,
  collectHidingSpotPresetTextures,
  isHidingSpotPresetCached,
  pruneUnusedHidingSpotTexturePools as pruneUnusedHidingSpotPools,
  warmHidingSpotTextureSetAsync,
};

function setShadowFlags(obj, cast = true, receive = true) {
  obj.castShadow = Boolean(cast);
  obj.receiveShadow = Boolean(receive);
  return obj;
}

function addBoxPart(
  parent,
  w,
  h,
  d,
  x,
  y,
  z,
  mat,
  {
    name = '',
    castShadow = true,
    receiveShadow = true,
    rx = 0,
    ry = 0,
    rz = 0,
  } = {}
) {
  const geo = getPooledBoxGeo(w, h, d);
  const mesh = new THREE.Mesh(geo, mat);
  if (name) mesh.name = name;
  mesh.position.set(x, y, z);
  if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
  const detailSkip = !castShadow || isNonSilhouetteShadowDetail(name);
  if (detailSkip) {
    mesh.userData.noShadowCaster = true;
  }
  setShadowFlags(mesh, !detailSkip, receiveShadow);
  parent.add(mesh);
  return mesh;
}

function addCylPart(
  parent,
  rTop,
  rBot,
  h,
  segs,
  x,
  y,
  z,
  mat,
  {
    name = '',
    castShadow = true,
    receiveShadow = true,
    rx = 0,
    ry = 0,
    rz = 0,
  } = {}
) {
  const geo = getPooledCylGeo(rTop, rBot, h, segs);
  const mesh = new THREE.Mesh(geo, mat);
  if (name) mesh.name = name;
  mesh.position.set(x, y, z);
  if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
  const detailSkip = !castShadow || isNonSilhouetteShadowDetail(name);
  if (detailSkip) {
    mesh.userData.noShadowCaster = true;
  }
  setShadowFlags(mesh, !detailSkip, receiveShadow);
  parent.add(mesh);
  return mesh;
}

function createEmissiveIndicatorMat(
  qualityPreset,
  color = HIDING_SPOT_PALETTE.indicatorReady,
  intensity = 0.85
) {
  return createHidingSpotInstanceMaterial(
    {
      color,
      emissive: color,
      emissiveIntensity: intensity,
      roughness: 0.35,
      metalness: 0.15,
      envMapIntensity: 0.25,
      family: null,
    },
    qualityPreset
  );
}

/**
 * Archetype 1: Metal Cupboard (`metal_cupboard`)
 * Full-height industrial locker (1.16m x 2.02m x 0.60m) with acoustic liner,
 * internal coat rail + top shelf, external barrel hinges, latch catch, seam trim,
 * and hinged louvered front door with genuine horizontal eye-slit louvers and
 * per-instance cutaway materials.
 */
function buildMetalCupboard(root, userData, qualityPreset) {
  const bodyMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.lockerBlue,
    0.68,
    0.56,
    { qualityPreset, family: 'paintedSteel', bumpScale: 0.014 }
  );
  const trimMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.darkSteel,
    0.74,
    0.62,
    { qualityPreset, family: 'structuralIron', bumpScale: 0.015 }
  );
  const interiorMat = getPooledHidingMaterial(
    'matte',
    HIDING_SPOT_PALETTE.acousticDark,
    0.94,
    0.1,
    { qualityPreset, family: 'matteLiner', bumpScale: 0.012, envMapIntensity: 0.2 }
  );
  const catchMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.ochreStripe,
    0.52,
    0.65,
    { qualityPreset, family: 'paintedSteel', bumpScale: 0.01 }
  );
  const indicatorMat = createEmissiveIndicatorMat(
    qualityPreset,
    HIDING_SPOT_PALETTE.indicatorReady,
    0.9
  );

  // Outer cabinet box (open front +Z face)
  addBoxPart(root, 1.16, 2.02, 0.06, 0, 1.01, -0.28, bodyMat, {
    name: 'locker-back',
  });
  addBoxPart(root, 0.06, 2.02, 0.56, -0.55, 1.01, -0.02, bodyMat, {
    name: 'locker-left',
  });
  addBoxPart(root, 0.06, 2.02, 0.56, 0.55, 1.01, -0.02, bodyMat, {
    name: 'locker-right',
  });
  addBoxPart(root, 1.16, 0.06, 0.6, 0, 2.02, -0.01, trimMat, {
    name: 'locker-roof',
  });
  addBoxPart(root, 1.16, 0.08, 0.6, 0, 0.04, -0.01, trimMat, {
    name: 'locker-plinth',
  });
  addBoxPart(root, 1.02, 1.88, 0.04, 0, 0.99, -0.24, interiorMat, {
    name: 'locker-interior-liner',
    castShadow: false,
  });

  // Recessed interior door-frame stops & strike catch plate (no shadow cast)
  addBoxPart(root, 1.04, 0.025, 0.028, 0, 1.98, 0.245, trimMat, {
    name: 'locker-seam-top',
    castShadow: false,
  });
  addBoxPart(root, 1.04, 0.025, 0.028, 0, 0.09, 0.245, trimMat, {
    name: 'locker-seam-bottom',
    castShadow: false,
  });
  addBoxPart(root, 0.022, 1.88, 0.028, 0.508, 1.035, 0.245, trimMat, {
    name: 'locker-seam-right',
    castShadow: false,
  });
  addBoxPart(root, 0.02, 0.1, 0.032, 0.505, 1.03, 0.258, catchMat, {
    name: 'locker-catch-plate',
    castShadow: false,
  });

  // Internal coat bar & top shelf
  addBoxPart(root, 1.02, 0.04, 0.44, 0, 1.72, -0.04, trimMat, {
    name: 'locker-top-shelf',
  });
  addCylPart(root, 0.018, 0.018, 0.98, 8, 0, 1.62, -0.05, trimMat, {
    name: 'locker-rail',
    rz: Math.PI / 2,
  });

  // Hinged louvered steel door with dedicated per-instance materials (never pooled)
  // so third-person cutaway ONLY fades this cupboard's front door and never affects
  // cabinet walls, shelf, plinth, or any other cupboard/hiding spot instances.
  const doorBodyMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.lockerBlue,
      roughness: 0.68,
      metalness: 0.56,
      envMapIntensity: 0.45,
      family: 'paintedSteel',
      bumpScale: 0.014,
    },
    qualityPreset
  );
  const doorTrimMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.darkSteel,
      roughness: 0.74,
      metalness: 0.62,
      envMapIntensity: 0.45,
      family: 'structuralIron',
      bumpScale: 0.015,
    },
    qualityPreset
  );
  const doorLatchMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.ochreStripe,
      roughness: 0.52,
      metalness: 0.65,
      envMapIntensity: 0.45,
      family: 'paintedSteel',
      bumpScale: 0.01,
    },
    qualityPreset
  );

  const doorPivot = new THREE.Group();
  doorPivot.name = 'locker-door-pivot';
  doorPivot.position.set(-0.52, 1.01, 0.27);
  root.add(doorPivot);

  // Frame the door leaf around a genuine open horizontal louver viewing slit at
  // crouched first-person eye height (world Y = 1.23..1.45, doorPivot local Y = 0.22..0.44)
  // so first-person players genuinely peek out between the slats into the corridor.
  const doorCutawayMeshes = [];
  doorCutawayMeshes.push(
    addBoxPart(doorPivot, 1.04, 1.16, 0.045, 0.52, -0.36, 0, doorBodyMat, {
      name: 'locker-door-leaf',
    })
  );
  doorCutawayMeshes.push(
    addBoxPart(doorPivot, 1.04, 0.5, 0.045, 0.52, 0.69, 0, doorBodyMat, {
      name: 'locker-door-leaf-upper',
    })
  );
  doorCutawayMeshes.push(
    addBoxPart(doorPivot, 0.24, 0.22, 0.045, 0.12, 0.33, 0, doorBodyMat, {
      name: 'locker-door-stile-left',
    })
  );
  doorCutawayMeshes.push(
    addBoxPart(doorPivot, 0.24, 0.22, 0.045, 0.92, 0.33, 0, doorBodyMat, {
      name: 'locker-door-stile-right',
    })
  );
  // Subtle recessed panel seam trim around the door perimeter
  doorCutawayMeshes.push(
    addBoxPart(doorPivot, 0.94, 0.016, 0.012, 0.52, -0.88, 0.024, doorTrimMat, {
      name: 'locker-door-seam-bottom',
      castShadow: false,
    })
  );
  doorCutawayMeshes.push(
    addBoxPart(doorPivot, 0.94, 0.016, 0.012, 0.52, 0.89, 0.024, doorTrimMat, {
      name: 'locker-door-seam-top',
      castShadow: false,
    })
  );
  // 3 exterior barrel hinges aligned on the door pivot axis (x = 0)
  const hingeYOffsets = [-0.68, 0.0, 0.68];
  for (let i = 0; i < hingeYOffsets.length; i += 1) {
    doorCutawayMeshes.push(
      addCylPart(
        doorPivot,
        0.014,
        0.014,
        0.09,
        6,
        0.0,
        hingeYOffsets[i],
        0.022,
        doorTrimMat,
        {
          name: `locker-hinge-${i}`,
          castShadow: false,
        }
      )
    );
  }
  // Upper stencil plate mounted above the louver eye-slit band
  doorCutawayMeshes.push(
    addBoxPart(doorPivot, 0.28, 0.12, 0.015, 0.52, 0.56, 0.028, doorLatchMat, {
      name: 'locker-stencil-plate',
    })
  );
  // Physical angled horizontal louver slats across the eye-level opening (real sightline gaps)
  for (let i = 0; i < 3; i += 1) {
    doorCutawayMeshes.push(
      addBoxPart(
        doorPivot,
        0.56,
        0.014,
        0.036,
        0.52,
        0.265 + i * 0.068,
        0.004,
        doorTrimMat,
        {
          name: `locker-louver-top-${i}`,
          rx: 0.32,
        }
      )
    );
  }
  // Upper decorative ventilation louver slats above stencil plate
  doorCutawayMeshes.push(
    addBoxPart(doorPivot, 0.52, 0.026, 0.02, 0.52, 0.74, 0.024, doorTrimMat, {
      name: 'locker-louver-top-3',
      rx: 0.35,
    })
  );
  // Vertical lever handle + inner latch tongue
  doorCutawayMeshes.push(
    addBoxPart(doorPivot, 0.045, 0.24, 0.05, 0.94, 0.02, 0.035, doorLatchMat, {
      name: 'locker-handle',
    })
  );
  doorCutawayMeshes.push(
    addBoxPart(doorPivot, 0.03, 0.06, 0.024, 1.02, 0.02, -0.02, doorLatchMat, {
      name: 'locker-latch-tab',
      castShadow: false,
    })
  );

  const indicatorMesh = addBoxPart(
    doorPivot,
    0.05,
    0.05,
    0.02,
    0.94,
    0.2,
    0.03,
    indicatorMat,
    {
      name: 'hiding-indicator',
      castShadow: false,
    }
  );

  userData.doorPivot = doorPivot;
  userData.doorCutawayMaterials = [doorBodyMat, doorTrimMat, doorLatchMat];
  userData.doorCutawayMeshes = doorCutawayMeshes;
  userData.doorCutawayOpacity = 1;
  userData.indicatorMesh = indicatorMesh;
  userData.indicatorMat = indicatorMat;
  userData.materials = [
    bodyMat,
    trimMat,
    interiorMat,
    catchMat,
    doorBodyMat,
    doorTrimMat,
    doorLatchMat,
    indicatorMat,
  ];
  userData.materialBindings = [
    { mat: bodyMat, family: 'paintedSteel', bumpScale: 0.014 },
    { mat: trimMat, family: 'structuralIron', bumpScale: 0.015 },
    { mat: interiorMat, family: 'matteLiner', bumpScale: 0.012 },
    { mat: catchMat, family: 'paintedSteel', bumpScale: 0.01 },
    { mat: doorBodyMat, family: 'paintedSteel', bumpScale: 0.014 },
    { mat: doorTrimMat, family: 'structuralIron', bumpScale: 0.015 },
    { mat: doorLatchMat, family: 'paintedSteel', bumpScale: 0.01 },
  ];
}

/**
 * Archetype 2: Elevated Platform (`elevated_platform`)
 * Wall-anchored structural service catwalk deck at y = 1.84m (1.88m top pad),
 * rear columns + wall flanges + diagonal knee braces + gussets, center cantilever
 * spine & strut, perimeter I-beams, underside cross-ribs, anchor bolts,
 * non-slip rubber pad, ochre bullnose lip, climbable horizontal grab bar,
 * concealment coaming baffles, and top guardrails.
 */
function buildElevatedPlatform(root, userData, qualityPreset) {
  const frameMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.darkSteel,
    0.72,
    0.65,
    { qualityPreset, family: 'structuralIron', bumpScale: 0.016 }
  );
  const deckMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.midSteel,
    0.68,
    0.52,
    { qualityPreset, family: 'paintedSteel', bumpScale: 0.014 }
  );
  const railMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.ochreStripe,
    0.6,
    0.45,
    { qualityPreset, family: 'paintedSteel', bumpScale: 0.012 }
  );
  const rubberMat = getPooledHidingMaterial(
    'matte',
    HIDING_SPOT_PALETTE.rubberPad,
    0.92,
    0.05,
    { qualityPreset, family: 'matteLiner', bumpScale: 0.016, envMapIntensity: 0.2 }
  );
  const indicatorMat = createEmissiveIndicatorMat(
    qualityPreset,
    HIDING_SPOT_PALETTE.indicatorReady,
    0.85
  );

  // Elevated deck height: 1.84m steel deck center -> 1.88m top pad surface
  const deckY = 1.84;

  // Rear wall-anchored heavy structural columns + floor base plates + wall flanges (NO ladder)
  const rearColumnX = [-0.72, 0.72];
  for (let i = 0; i < rearColumnX.length; i += 1) {
    const lx = rearColumnX[i];
    const sideSuffix = i === 0 ? 'l' : 'r';
    addBoxPart(root, 0.1, deckY, 0.1, lx, deckY * 0.5, -0.44, frameMat, {
      name: `platform-leg-${i}`,
    });
    addBoxPart(root, 0.2, 0.035, 0.2, lx, 0.0175, -0.44, frameMat, {
      name: `platform-foot-${i}`,
    });
    addBoxPart(root, 0.16, 0.16, 0.04, lx, 1.12, -0.48, frameMat, {
      name: `platform-wall-flange-${sideSuffix}`,
    });
    // Anchor bolt accents on baseplates & wall flanges (non-shadow detail)
    addBoxPart(
      root,
      0.028,
      0.024,
      0.028,
      lx - 0.065,
      0.042,
      -0.375,
      railMat,
      { name: `platform-bolt-foot-${sideSuffix}0`, castShadow: false }
    );
    addBoxPart(
      root,
      0.028,
      0.024,
      0.028,
      lx + 0.065,
      0.042,
      -0.375,
      railMat,
      { name: `platform-bolt-foot-${sideSuffix}1`, castShadow: false }
    );
    // Diagonal cantilevered knee-brace from rear column up to front perimeter beam
    addBoxPart(root, 0.075, 1.32, 0.075, lx, 1.24, -0.03, frameMat, {
      name: `platform-brace-${sideSuffix}`,
      rx: 0.66,
    });
    // Heavy steel reinforcement gusset at rear cantilever junction
    addBoxPart(root, 0.05, 0.28, 0.28, lx, deckY - 0.18, -0.32, frameMat, {
      name: `platform-gusset-${sideSuffix}`,
    });
  }

  // Center wall-mount cantilever rib for torsional rigidity
  addBoxPart(root, 0.08, 0.56, 0.08, 0, deckY - 0.32, -0.45, frameMat, {
    name: 'platform-wall-spine',
  });
  addBoxPart(root, 0.06, 0.92, 0.06, 0, deckY - 0.24, -0.14, frameMat, {
    name: 'platform-center-strut',
    rx: 1.12,
  });

  // Structural perimeter I-beams
  addBoxPart(root, 1.56, 0.1, 0.09, 0, deckY - 0.05, -0.44, frameMat, {
    name: 'platform-beam-back',
  });
  addBoxPart(root, 1.56, 0.1, 0.09, 0, deckY - 0.05, 0.44, frameMat, {
    name: 'platform-beam-front',
  });
  addBoxPart(root, 0.09, 0.1, 0.94, -0.72, deckY - 0.05, 0, frameMat, {
    name: 'platform-beam-left',
  });
  addBoxPart(root, 0.09, 0.1, 0.94, 0.72, deckY - 0.05, 0, frameMat, {
    name: 'platform-beam-right',
  });
  // Underside cross-ribs visible when looking up from corridor floor
  addBoxPart(root, 0.055, 0.07, 0.8, -0.34, deckY - 0.065, 0, frameMat, {
    name: 'platform-under-rib-l',
    castShadow: false,
  });
  addBoxPart(root, 0.055, 0.07, 0.8, 0.34, deckY - 0.065, 0, frameMat, {
    name: 'platform-under-rib-r',
    castShadow: false,
  });

  // Main elevated steel deck + non-slip top pad + high-visibility front bullnose lip
  addBoxPart(root, 1.58, 0.07, 0.98, 0, deckY, 0, deckMat, {
    name: 'platform-deck',
  });
  addBoxPart(root, 1.36, 0.015, 0.78, 0, deckY + 0.0375, -0.03, rubberMat, {
    name: 'platform-deck-pad',
  });
  addBoxPart(root, 1.58, 0.055, 0.035, 0, deckY + 0.015, 0.49, railMat, {
    name: 'platform-edge-stripe',
  });

  // Climbable front horizontal hand-grip bar + side mounting brackets at y = 1.86m, z = 0.505m
  addCylPart(root, 0.022, 0.022, 1.12, 12, 0, 1.86, 0.505, railMat, {
    name: 'platform-grab-bar',
    rz: Math.PI / 2,
  });
  addBoxPart(root, 0.045, 0.055, 0.06, -0.56, 1.86, 0.49, frameMat, {
    name: 'platform-grab-bracket-l',
  });
  addBoxPart(root, 0.045, 0.055, 0.06, 0.56, 1.86, 0.49, frameMat, {
    name: 'platform-grab-bracket-r',
  });

  // Low perimeter concealment coaming baffles & compact top guardrails (fits cleanly under 3.0m ceiling)
  addBoxPart(root, 1.54, 0.04, 0.04, 0, deckY + 0.44, -0.46, railMat, {
    name: 'platform-rail-back',
  });
  addBoxPart(root, 0.035, 0.24, 0.88, -0.74, deckY + 0.16, -0.02, deckMat, {
    name: 'platform-baffle-left',
  });
  addBoxPart(root, 0.035, 0.24, 0.88, 0.74, deckY + 0.16, -0.02, deckMat, {
    name: 'platform-baffle-right',
  });
  addBoxPart(root, 0.04, 0.04, 0.92, -0.74, deckY + 0.44, 0, railMat, {
    name: 'platform-rail-left',
  });
  addBoxPart(root, 0.04, 0.04, 0.92, 0.74, deckY + 0.44, 0, railMat, {
    name: 'platform-rail-right',
  });
  addBoxPart(root, 0.05, 0.46, 0.05, -0.74, deckY + 0.23, 0.44, frameMat, {
    name: 'platform-post-fl',
  });
  addBoxPart(root, 0.05, 0.46, 0.05, 0.74, deckY + 0.23, 0.44, frameMat, {
    name: 'platform-post-fr',
  });
  addBoxPart(root, 0.05, 0.46, 0.05, -0.74, deckY + 0.23, -0.46, frameMat, {
    name: 'platform-post-bl',
  });
  addBoxPart(root, 0.05, 0.46, 0.05, 0.74, deckY + 0.23, -0.46, frameMat, {
    name: 'platform-post-br',
  });

  const indicatorMesh = addBoxPart(
    root,
    0.08,
    0.05,
    0.04,
    -0.64,
    deckY - 0.05,
    0.49,
    indicatorMat,
    {
      name: 'hiding-indicator',
      castShadow: false,
    }
  );

  userData.platformDeckY = 1.88;
  userData.grabEdgeLocal = { x: 0, y: 1.86, z: 0.505 };
  userData.climbEdgeLocal = { x: 0, y: 1.86, z: 0.76 };
  userData.interiorLocal = { x: 0, y: 1.88, z: -0.02 };
  userData.entryLocal = { x: 0, y: 0, z: 0.96 };
  userData.indicatorMesh = indicatorMesh;
  userData.indicatorMat = indicatorMat;
  userData.materials = [frameMat, deckMat, railMat, rubberMat, indicatorMat];
  userData.materialBindings = [
    { mat: frameMat, family: 'structuralIron', bumpScale: 0.016 },
    { mat: deckMat, family: 'paintedSteel', bumpScale: 0.014 },
    { mat: railMat, family: 'paintedSteel', bumpScale: 0.012 },
    { mat: rubberMat, family: 'matteLiner', bumpScale: 0.016 },
  ];
}

/**
 * Archetype 3: Pipe Crawlspace (`pipe_crawlspace`)
 * Heavy overhead industrial conduits supported by steel stanchion frames over a
 * recessed rubberized crawl mat (`clear width 1.34m`, lowest pipe underside `1.13m`),
 * fronted by 6 articulated alternating vinyl/canvas strip curtains on a brass-ring
 * track with per-instance cutaway materials.
 */
function buildPipeCrawlspace(root, userData, qualityPreset) {
  const pipeMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.rustedIron,
    0.74,
    0.58,
    { qualityPreset, family: 'rustedIron', bumpScale: 0.016 }
  );
  const shroudMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.darkSteel,
    0.7,
    0.62,
    { qualityPreset, family: 'structuralIron', bumpScale: 0.014 }
  );
  const railMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.midSteel,
    0.64,
    0.66,
    { qualityPreset, family: 'paintedSteel', bumpScale: 0.012 }
  );
  const brassMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.copperBrass,
    0.48,
    0.78,
    { qualityPreset, family: 'copperBrass', bumpScale: 0.011 }
  );
  const padMat = getPooledHidingMaterial(
    'matte',
    HIDING_SPOT_PALETTE.rubberPad,
    0.95,
    0.04,
    { qualityPreset, family: 'matteLiner', bumpScale: 0.014, envMapIntensity: 0.18 }
  );
  const indicatorMat = createEmissiveIndicatorMat(
    qualityPreset,
    HIDING_SPOT_PALETTE.indicatorReady,
    0.85
  );

  // Dedicated per-instance curtain panel materials so third-person interior cutaway
  // opacity never mutates pooled materials on other hiding spots.
  const curtainVinylMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.heavyVinyl,
      roughness: 0.86,
      metalness: 0.12,
      envMapIntensity: 0.25,
      family: 'heavyVinyl',
      bumpScale: 0.014,
    },
    qualityPreset
  );
  const curtainCanvasMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.canvasTarp,
      roughness: 0.9,
      metalness: 0.08,
      envMapIntensity: 0.22,
      family: 'canvasTarp',
      bumpScale: 0.015,
    },
    qualityPreset
  );

  // Left & right support stanchion frames leaving hollow under-pipe crawl bay (clear width 1.34m)
  addBoxPart(root, 0.14, 1.48, 0.76, -0.74, 0.74, -0.02, shroudMat, {
    name: 'crawl-frame-left',
  });
  addBoxPart(root, 0.14, 1.48, 0.76, 0.74, 0.74, -0.02, shroudMat, {
    name: 'crawl-frame-right',
  });
  addBoxPart(root, 1.62, 0.16, 0.82, 0, 1.42, -0.02, shroudMat, {
    name: 'crawl-hood-header',
  });
  addBoxPart(root, 1.28, 0.016, 0.7, 0, 0.008, 0.0, padMat, {
    name: 'crawl-floor-mat',
    castShadow: false,
  });

  // Clustered overhead industrial conduits + flanges (lowest pipe underside y = 1.13m, flange y = 1.1014m)
  const pipeOffsets = [
    { y: 1.56, z: -0.2, r: 0.12 },
    { y: 1.58, z: 0.08, r: 0.14 },
    { y: 1.24, z: -0.26, r: 0.11 },
    { y: 1.82, z: -0.14, r: 0.09 },
  ];
  for (let i = 0; i < pipeOffsets.length; i += 1) {
    const p = pipeOffsets[i];
    addCylPart(root, p.r, p.r, 1.64, 12, 0, p.y, p.z, pipeMat, {
      name: `crawl-pipe-${i}`,
      rz: Math.PI / 2,
    });
    addCylPart(
      root,
      p.r * 1.26,
      p.r * 1.26,
      0.06,
      12,
      -0.52,
      p.y,
      p.z,
      shroudMat,
      {
        name: `crawl-flange-l-${i}`,
        rz: Math.PI / 2,
      }
    );
    addCylPart(
      root,
      p.r * 1.26,
      p.r * 1.26,
      0.06,
      12,
      0.52,
      p.y,
      p.z,
      shroudMat,
      {
        name: `crawl-flange-r-${i}`,
        rz: Math.PI / 2,
      }
    );
  }

  // Brass valve wheel & gauge
  addCylPart(root, 0.09, 0.09, 0.04, 12, -0.45, 1.66, 0.24, brassMat, {
    name: 'crawl-pressure-gauge',
    rx: Math.PI / 2,
  });

  // Overhead steel curtain track rail & mounting brackets bolted to front stanchion corners
  addBoxPart(root, 0.06, 0.05, 0.08, -0.66, 1.335, 0.365, railMat, {
    name: 'crawl-curtain-bracket-l',
  });
  addBoxPart(root, 0.06, 0.05, 0.08, 0.66, 1.335, 0.365, railMat, {
    name: 'crawl-curtain-bracket-r',
  });
  addCylPart(root, 0.018, 0.018, 1.36, 10, 0, 1.335, 0.375, railMat, {
    name: 'crawl-curtain-rail',
    rz: Math.PI / 2,
  });

  // Full-width, full-drop heavy industrial curtain (y = 1.335m down to y = 0.0325m)
  // Built as 6 overlapping articulated strip panels under `crawl-flap-pivot`
  const flapPivot = new THREE.Group();
  flapPivot.name = 'crawl-flap-pivot';
  flapPivot.position.set(0, 1.335, 0.375);
  root.add(flapPivot);

  const stripCenters = [-0.555, -0.335, -0.112, 0.112, 0.335, 0.555];
  const stripWidth = 0.186;
  const stripHeight = 1.27;
  const crawlCurtainStrips = [];
  const curtainCutawayMeshes = [];
  const curtainCutawayPanelMeshes = [];

  for (let i = 0; i < stripCenters.length; i += 1) {
    const sx = stripCenters[i];
    const zStagger = i % 2 === 0 ? 0.008 : -0.008;
    const sideSign = i < 3 ? -1 : 1;
    const distFromCenterIndex = sideSign < 0 ? 2 - i : i - 3;
    const sweepWeight =
      distFromCenterIndex === 0 ? 1.0 : distFromCenterIndex === 1 ? 0.78 : 0.48;

    const stripPivot = new THREE.Group();
    stripPivot.name = `crawl-curtain-strip-${i}`;
    stripPivot.position.set(sx, 0, zStagger);
    stripPivot.userData = {
      baseX: sx,
      index: i,
      sideSign,
      sweepWeight,
    };
    flapPivot.add(stripPivot);

    addCylPart(stripPivot, 0.028, 0.028, 0.03, 8, 0, 0, 0, brassMat, {
      name: `crawl-curtain-ring-${i}`,
      rz: Math.PI / 2,
    });

    const panelMesh = addBoxPart(
      stripPivot,
      stripWidth,
      stripHeight,
      0.022,
      0,
      -stripHeight * 0.5 - 0.01,
      0,
      i % 2 === 0 ? curtainVinylMat : curtainCanvasMat,
      { name: `crawl-curtain-panel-${i}` }
    );
    curtainCutawayMeshes.push(panelMesh);
    curtainCutawayPanelMeshes.push(panelMesh);

    const stripeMesh = addBoxPart(
      stripPivot,
      stripWidth * 0.94,
      0.045,
      0.028,
      0,
      -1.225,
      0,
      brassMat,
      { name: i === 2 ? 'crawl-flap-stripe' : `crawl-flap-stripe-${i}` }
    );
    curtainCutawayMeshes.push(stripeMesh);

    const weightMesh = addBoxPart(
      stripPivot,
      stripWidth * 0.96,
      0.055,
      0.03,
      0,
      -1.275,
      0,
      shroudMat,
      { name: `crawl-curtain-weight-${i}` }
    );
    curtainCutawayMeshes.push(weightMesh);

    crawlCurtainStrips.push(stripPivot);
  }

  const indicatorMesh = addBoxPart(
    root,
    0.07,
    0.05,
    0.04,
    0.62,
    1.38,
    0.38,
    indicatorMat,
    {
      name: 'hiding-indicator',
      castShadow: false,
    }
  );

  userData.doorPivot = flapPivot;
  userData.crawlCurtainStrips = crawlCurtainStrips;
  userData.curtainCutawayMaterials = [curtainVinylMat, curtainCanvasMat];
  userData.curtainCutawayMeshes = curtainCutawayMeshes;
  userData.curtainCutawayPanelMeshes = curtainCutawayPanelMeshes;
  userData.curtainCutawayOpacity = 1;
  userData.indicatorMesh = indicatorMesh;
  userData.indicatorMat = indicatorMat;
  userData.entryLocal = { x: 0, y: 0, z: 0.95 };
  userData.exitLocal = { x: 0, y: 0, z: 0.95 };
  userData.approachLocal = { x: 0, y: 0, z: 0.86 };
  userData.thresholdLocal = { x: 0, y: 0, z: 0.28 };
  userData.interiorLocal = { x: 0, y: 0, z: -0.175 };
  userData.curtainPlaneLocal = { x: 0, y: 1.335, z: 0.375 };
  userData.deckY = 0;
  userData.overheadClearance = 1.1014;
  userData.lowestObstacleHeight = 1.1014;
  userData.clearSpanWidth = 1.34;
  userData.concealedYawOffset = 0.28;
  userData.suppressVerticalGrounding = false;
  userData.materials = [
    pipeMat,
    shroudMat,
    railMat,
    brassMat,
    padMat,
    curtainVinylMat,
    curtainCanvasMat,
    indicatorMat,
  ];
  userData.materialBindings = [
    { mat: pipeMat, family: 'rustedIron', bumpScale: 0.016 },
    { mat: shroudMat, family: 'structuralIron', bumpScale: 0.014 },
    { mat: railMat, family: 'paintedSteel', bumpScale: 0.012 },
    { mat: brassMat, family: 'copperBrass', bumpScale: 0.011 },
    { mat: padMat, family: 'matteLiner', bumpScale: 0.014 },
    { mat: curtainVinylMat, family: 'heavyVinyl', bumpScale: 0.014 },
    { mat: curtainCanvasMat, family: 'canvasTarp', bumpScale: 0.015 },
  ];
}

/**
 * Archetype 4: Compressor Housing (`machinery_hiding`)
 * Heavy bolted steel skid (`1.58m x 0.12m x 0.90m`), left compressor turbine
 * cylinder with cooling fins, overhead hopper & spinning flywheel (`-X`), and
 * right recessed maintenance bay with armored louver-slotted hinged door,
 * exterior cam-latch pivot, interior grab D-handle, and per-instance door
 * cutaway materials.
 */
function buildMachineryHiding(root, userData, qualityPreset) {
  const skidMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.darkSteel,
    0.78,
    0.65,
    { qualityPreset, family: 'structuralIron', bumpScale: 0.016 }
  );
  const housingMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.oliveMetal,
    0.66,
    0.45,
    { qualityPreset, family: 'paintedSteel', bumpScale: 0.014 }
  );
  const copperMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.copperBrass,
    0.44,
    0.8,
    { qualityPreset, family: 'copperBrass', bumpScale: 0.012 }
  );
  const baffleMat = getPooledHidingMaterial(
    'matte',
    HIDING_SPOT_PALETTE.acousticDark,
    0.9,
    0.14,
    { qualityPreset, family: 'matteLiner', bumpScale: 0.012, envMapIntensity: 0.2 }
  );
  const indicatorMat = createEmissiveIndicatorMat(
    qualityPreset,
    HIDING_SPOT_PALETTE.indicatorReady,
    0.85
  );

  // Dedicated per-instance non-pooled materials for hinged door + latch + louvers
  const doorPlateMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.oliveMetal,
      roughness: 0.66,
      metalness: 0.45,
      family: 'paintedSteel',
      bumpScale: 0.014,
    },
    qualityPreset
  );
  const doorFrameMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.darkSteel,
      roughness: 0.74,
      metalness: 0.62,
      family: 'structuralIron',
      bumpScale: 0.014,
    },
    qualityPreset
  );
  const doorLatchMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.copperBrass,
      roughness: 0.42,
      metalness: 0.82,
      family: 'copperBrass',
      bumpScale: 0.01,
    },
    qualityPreset
  );

  // Heavy bolted base skid (bay floor surface at y = 0.12m)
  addBoxPart(root, 1.58, 0.12, 0.9, 0, 0.06, -0.02, skidMat, {
    name: 'machinery-skid',
  });

  // Main compressor turbine cylinder cleanly isolated on the left half (X: [-0.71, -0.03])
  addCylPart(root, 0.33, 0.33, 0.68, 16, -0.37, 0.76, -0.06, housingMat, {
    name: 'machinery-turbine-core',
    rz: Math.PI / 2,
  });
  // Cooling fin ribs (strictly left of bulkhead x = -0.04)
  for (let i = 0; i < 4; i += 1) {
    addBoxPart(
      root,
      0.035,
      0.74,
      0.72,
      -0.6 + i * 0.16,
      0.76,
      -0.06,
      skidMat,
      { name: `machinery-fin-${i}` }
    );
  }
  addBoxPart(root, 0.42, 0.56, 0.5, -0.44, 1.32, -0.14, skidMat, {
    name: 'machinery-hopper',
  });

  // Rotating flywheel at left end
  const flywheelPivot = new THREE.Group();
  flywheelPivot.name = 'machinery-flywheel-pivot';
  flywheelPivot.position.set(-0.74, 0.76, -0.06);
  root.add(flywheelPivot);
  addCylPart(flywheelPivot, 0.28, 0.28, 0.06, 16, 0, 0, 0, copperMat, {
    name: 'machinery-flywheel-rim',
    rz: Math.PI / 2,
  });
  addBoxPart(flywheelPivot, 0.08, 0.48, 0.05, 0, 0, 0, skidMat, {
    name: 'machinery-flywheel-spoke-a',
  });
  addBoxPart(flywheelPivot, 0.08, 0.05, 0.48, 0, 0, 0, skidMat, {
    name: 'machinery-flywheel-spoke-b',
  });

  // Fully walled & baffled recessed maintenance bay (inner cavity X:[0.02, 0.72], Y:[0.12, 1.72], Z:[-0.40, 0.36])
  addBoxPart(root, 0.06, 1.64, 0.84, -0.01, 0.94, -0.04, baffleMat, {
    name: 'machinery-bay-left',
  });
  addBoxPart(root, 0.82, 1.66, 0.06, 0.35, 0.94, -0.43, baffleMat, {
    name: 'machinery-bay-back',
  });
  addBoxPart(root, 0.07, 1.66, 0.84, 0.755, 0.94, -0.04, housingMat, {
    name: 'machinery-bay-side',
  });
  addBoxPart(root, 0.86, 0.08, 0.88, 0.35, 1.76, -0.04, skidMat, {
    name: 'machinery-bay-roof',
  });

  // Front structural doorframe (lintel, sill, left strike jamb, right hinge jamb)
  addBoxPart(root, 0.78, 0.14, 0.06, 0.36, 1.65, 0.37, skidMat, {
    name: 'machinery-door-lintel',
  });
  addBoxPart(root, 0.78, 0.04, 0.05, 0.36, 0.14, 0.37, skidMat, {
    name: 'machinery-door-sill',
  });
  addBoxPart(root, 0.05, 1.52, 0.06, 0.025, 0.89, 0.37, skidMat, {
    name: 'machinery-jamb-left',
  });
  addBoxPart(root, 0.04, 1.52, 0.06, 0.71, 0.89, 0.37, skidMat, {
    name: 'machinery-jamb-right',
  });

  // Hinged front heavy steel inspection door (pivot on right jamb at x=0.70, y=0.87, z=0.38)
  const panelPivot = new THREE.Group();
  panelPivot.name = 'machinery-panel-pivot';
  panelPivot.position.set(0.7, 0.87, 0.38);
  root.add(panelPivot);

  const doorCutawayMeshes = [];
  // Lower main steel door leaf (worldY: 0.15..1.22 -> localY: -0.72..+0.35)
  doorCutawayMeshes.push(
    addBoxPart(panelPivot, 0.66, 1.07, 0.04, -0.33, -0.185, 0, doorPlateMat, {
      name: 'machinery-door-panel',
    })
  );
  // Upper steel header leaf (worldY: 1.31..1.59 -> localY: +0.44..+0.72)
  doorCutawayMeshes.push(
    addBoxPart(panelPivot, 0.66, 0.28, 0.04, -0.33, 0.58, 0, doorPlateMat, {
      name: 'machinery-door-upper-panel',
    })
  );
  // Flanking stiles framing horizontal armored louver viewport (worldY: 1.22..1.31)
  doorCutawayMeshes.push(
    addBoxPart(panelPivot, 0.07, 0.09, 0.04, -0.625, 0.395, 0, doorPlateMat, {
      name: 'machinery-door-stile-left',
    }),
    addBoxPart(panelPivot, 0.07, 0.09, 0.04, -0.035, 0.395, 0, doorPlateMat, {
      name: 'machinery-door-stile-right',
    })
  );
  // Angled louver rim slats framing clear horizontal eye slot at worldY = 1.265m (localY = +0.395)
  doorCutawayMeshes.push(
    addBoxPart(panelPivot, 0.52, 0.012, 0.032, -0.33, 0.356, 0, doorFrameMat, {
      name: 'machinery-door-louver-bottom',
      rx: -0.28,
    }),
    addBoxPart(panelPivot, 0.52, 0.012, 0.032, -0.33, 0.434, 0, doorFrameMat, {
      name: 'machinery-door-louver-top',
      rx: -0.28,
    })
  );
  // Hinge knuckles along right edge
  doorCutawayMeshes.push(
    addCylPart(panelPivot, 0.016, 0.016, 0.1, 8, 0, 0.46, 0.01, doorFrameMat, {
      name: 'machinery-door-hinge-top',
    }),
    addCylPart(
      panelPivot,
      0.016,
      0.016,
      0.1,
      8,
      0,
      -0.46,
      0.01,
      doorFrameMat,
      {
        name: 'machinery-door-hinge-bottom',
      }
    )
  );

  // Exterior cam-latch handle pivot (world when closed: x = +0.12, y = 0.93, z = +0.405)
  const latchPivot = new THREE.Group();
  latchPivot.name = 'machinery-latch-pivot';
  latchPivot.position.set(-0.58, 0.06, 0.025);
  panelPivot.add(latchPivot);
  doorCutawayMeshes.push(
    addBoxPart(latchPivot, 0.045, 0.07, 0.02, 0, 0, -0.005, doorFrameMat, {
      name: 'machinery-latch-escutcheon',
    }),
    addBoxPart(latchPivot, 0.16, 0.032, 0.03, 0.07, 0, 0.015, doorLatchMat, {
      name: 'machinery-panel-latch',
    })
  );

  // Interior emergency grab D-handle on inside face of door
  doorCutawayMeshes.push(
    addBoxPart(panelPivot, 0.035, 0.16, 0.03, -0.56, 0.06, -0.032, doorLatchMat, {
      name: 'machinery-door-interior-handle',
    })
  );

  const indicatorMesh = addBoxPart(
    root,
    0.06,
    0.06,
    0.03,
    -0.04,
    1.56,
    0.39,
    indicatorMat,
    {
      name: 'hiding-indicator',
      castShadow: false,
    }
  );

  userData.flywheelPivot = flywheelPivot;
  userData.doorPivot = panelPivot;
  userData.latchPivot = latchPivot;
  userData.doorCutawayMaterials = [doorPlateMat, doorFrameMat, doorLatchMat];
  userData.doorCutawayMeshes = doorCutawayMeshes;
  userData.doorCutawayOpacity = 1;
  userData.indicatorMesh = indicatorMesh;
  userData.indicatorMat = indicatorMat;
  userData.entryLocal = { x: -0.04, y: 0, z: 0.92 };
  userData.exitLocal = { x: -0.04, y: 0, z: 0.92 };
  userData.approachLocal = { x: -0.04, y: 0, z: 0.92 };
  userData.thresholdLocal = { x: 0.36, y: 0.06, z: 0.45 };
  userData.interiorLocal = { x: 0.38, y: 0.12, z: -0.09 };
  userData.latchLocal = { x: 0.12, y: 0.93, z: 0.405 };
  userData.hingeLocal = { x: 0.7, y: 0.87, z: 0.38 };
  userData.interiorHandleLocal = { x: -0.56, y: 0.06, z: -0.032 };
  userData.platformDeckY = 0.12;
  userData.deckY = 0.12;
  userData.playerOffsetY = 0.12;
  userData.lintelHeight = 1.58;
  userData.sillHeight = 0.14;
  userData.bayInteriorHeight = 1.6;
  userData.bayInteriorWidth = 0.7;
  userData.bayInteriorDepth = 0.76;
  userData.doorwayWidth = 0.64;
  userData.louverEyeSlotWorldY = 1.265;
  userData.concealedYawOffset = -0.26;
  userData.suppressVerticalGrounding = true;
  userData.materials = [
    skidMat,
    housingMat,
    copperMat,
    baffleMat,
    indicatorMat,
    doorPlateMat,
    doorFrameMat,
    doorLatchMat,
  ];
  userData.materialBindings = [
    { mat: skidMat, family: 'structuralIron', bumpScale: 0.016 },
    { mat: housingMat, family: 'paintedSteel', bumpScale: 0.014 },
    { mat: copperMat, family: 'copperBrass', bumpScale: 0.012 },
    { mat: baffleMat, family: 'matteLiner', bumpScale: 0.012 },
    { mat: doorPlateMat, family: 'paintedSteel', bumpScale: 0.014 },
    { mat: doorFrameMat, family: 'structuralIron', bumpScale: 0.014 },
    { mat: doorLatchMat, family: 'copperBrass', bumpScale: 0.01 },
  ];
}

/**
 * Archetype 5: Recessed Wall Alcove (`wall_alcove`)
 * Deep steel-and-concrete shadow portal (`1.48m` lintel, `0.32m` back recess at
 * `Z = -0.32m`), acoustic back liner pad, poured-concrete flanking pillars,
 * internal steel I-flanges, brass grab rails, hooded overhead status bulkhead,
 * and low-profile threshold plate.
 */
function buildWallAlcove(root, userData, qualityPreset) {
  const concreteMat = getPooledHidingMaterial(
    'matte',
    HIDING_SPOT_PALETTE.concreteDark,
    0.92,
    0.08,
    { qualityPreset, family: 'concreteWall', bumpScale: 0.016, envMapIntensity: 0.25 }
  );
  const beamMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.darkSteel,
    0.72,
    0.62,
    { qualityPreset, family: 'structuralIron', bumpScale: 0.014 }
  );
  const padMat = getPooledHidingMaterial(
    'matte',
    HIDING_SPOT_PALETTE.acousticDark,
    0.95,
    0.05,
    { qualityPreset, family: 'matteLiner', bumpScale: 0.014, envMapIntensity: 0.18 }
  );
  const grabMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.copperBrass,
    0.48,
    0.7,
    { qualityPreset, family: 'copperBrass', bumpScale: 0.011 }
  );
  const indicatorMat = createEmissiveIndicatorMat(
    qualityPreset,
    HIDING_SPOT_PALETTE.indicatorReady,
    0.8
  );

  // Deep steel & concrete shadow portal surround with extended back recess (Z: -0.32)
  addBoxPart(root, 1.36, 2.26, 0.06, 0, 1.13, -0.32, padMat, {
    name: 'alcove-back-padding',
  });
  addBoxPart(root, 0.16, 2.3, 0.58, -0.66, 1.15, -0.11, concreteMat, {
    name: 'alcove-left-pillar',
  });
  addBoxPart(root, 0.16, 2.3, 0.58, 0.66, 1.15, -0.11, concreteMat, {
    name: 'alcove-right-pillar',
  });
  addBoxPart(root, 1.48, 0.22, 0.62, 0, 2.26, -0.04, beamMat, {
    name: 'alcove-lintel',
  });
  addBoxPart(root, 1.24, 0.04, 0.56, 0, 0.02, -0.04, beamMat, {
    name: 'alcove-threshold',
  });

  // Internal side steel I-flanges & grab handles extending deeper into recess
  addBoxPart(root, 0.05, 2.08, 0.48, -0.56, 1.1, -0.06, beamMat, {
    name: 'alcove-flange-l',
  });
  addBoxPart(root, 0.05, 2.08, 0.48, 0.56, 1.1, -0.06, beamMat, {
    name: 'alcove-flange-r',
  });
  addCylPart(root, 0.02, 0.02, 0.72, 8, -0.48, 1.15, 0.02, grabMat, {
    name: 'alcove-grab-l',
  });
  addCylPart(root, 0.02, 0.02, 0.72, 8, 0.48, 1.15, 0.02, grabMat, {
    name: 'alcove-grab-r',
  });

  // Hooded overhead bulkhead light housing
  addBoxPart(root, 0.36, 0.1, 0.18, 0, 2.11, 0.14, beamMat, {
    name: 'alcove-hood',
  });
  const indicatorMesh = addBoxPart(
    root,
    0.24,
    0.04,
    0.08,
    0,
    2.07,
    0.14,
    indicatorMat,
    {
      name: 'hiding-indicator',
      castShadow: false,
    }
  );

  userData.indicatorMesh = indicatorMesh;
  userData.indicatorMat = indicatorMat;
  userData.entryLocal = { x: 0, y: 0, z: 0.92 };
  userData.exitLocal = { x: 0, y: 0, z: 0.92 };
  userData.approachLocal = { x: 0, y: 0, z: 0.92 };
  userData.thresholdLocal = { x: 0, y: 0, z: 0.22 };
  userData.interiorLocal = { x: 0, y: 0, z: -0.12 };
  userData.deckY = 0;
  userData.concealedYawOffset = 0;
  userData.suppressVerticalGrounding = false;
  userData.recessDepth = 0.32;
  userData.alcoveOpeningWidth = 1.07;
  userData.pillarSpanWidth = 1.16;
  userData.lintelHeight = 2.15;
  userData.thresholdHeight = 0.04;
  userData.materials = [concreteMat, beamMat, padMat, grabMat, indicatorMat];
  userData.materialBindings = [
    { mat: concreteMat, family: 'concreteWall', bumpScale: 0.016 },
    { mat: beamMat, family: 'structuralIron', bumpScale: 0.014 },
    { mat: padMat, family: 'matteLiner', bumpScale: 0.014 },
    { mat: grabMat, family: 'copperBrass', bumpScale: 0.011 },
  ];
}

/**
 * Archetype 6: Heavy Industrial Curtains (`heavy_industrial_curtains`)
 * Overhead tubular steel gantry track (`1.62m` wide at `Y = 2.24m`, `Z = 0.18m`),
 * wall-mounted brackets & side stanchion posts, 6 articulated weighted PVC
 * strip panels (`0.20m` wide on `0.24m` center pitch) with brass grommet rings
 * and per-instance cutaway vinyl materials.
 */
function buildHeavyIndustrialCurtains(root, userData, qualityPreset) {
  const railMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.midSteel,
    0.65,
    0.68,
    { qualityPreset, family: 'paintedSteel', bumpScale: 0.012 }
  );
  const grommetMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.copperBrass,
    0.45,
    0.75,
    { qualityPreset, family: 'copperBrass', bumpScale: 0.011 }
  );
  const weightMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.darkSteel,
    0.75,
    0.6,
    { qualityPreset, family: 'structuralIron', bumpScale: 0.014 }
  );
  const indicatorMat = createEmissiveIndicatorMat(
    qualityPreset,
    HIDING_SPOT_PALETTE.indicatorReady,
    0.82
  );

  // Dedicated per-instance curtain strip materials so third-person cutaway opacity
  // never mutates pooled materials or Pipe Crawlspace curtains.
  const vinylMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.heavyVinyl,
      roughness: 0.86,
      metalness: 0.12,
      envMapIntensity: 0.25,
      family: 'heavyVinyl',
      bumpScale: 0.014,
    },
    qualityPreset
  );
  const vinylAltMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.acousticDark,
      roughness: 0.9,
      metalness: 0.1,
      envMapIntensity: 0.25,
      family: 'heavyVinyl',
      bumpScale: 0.014,
    },
    qualityPreset
  );

  // Overhead tubular gantry rail + end posts
  addBoxPart(root, 0.08, 2.26, 0.08, -0.76, 1.13, 0.12, railMat, {
    name: 'curtain-post-l',
  });
  addBoxPart(root, 0.08, 2.26, 0.08, 0.76, 1.13, 0.12, railMat, {
    name: 'curtain-post-r',
  });
  addBoxPart(root, 0.06, 0.06, 0.44, -0.76, 2.24, -0.06, railMat, {
    name: 'curtain-bracket-l',
  });
  addBoxPart(root, 0.06, 0.06, 0.44, 0.76, 2.24, -0.06, railMat, {
    name: 'curtain-bracket-r',
  });
  addCylPart(root, 0.032, 0.032, 1.62, 10, 0, 2.24, 0.18, railMat, {
    name: 'curtain-track-rod',
    rz: Math.PI / 2,
  });

  // 6 suspended weighted strip curtains along track (0.24m center spacing, 0.20m strip width)
  const stripCount = 6;
  const stripSpan = 1.44;
  const stripWidth = 0.2;
  const curtainStrips = [];
  const curtainCutawayMeshes = [];
  const curtainCutawayPanelMeshes = [];

  for (let i = 0; i < stripCount; i += 1) {
    const sx = -stripSpan * 0.5 + (i + 0.5) * (stripSpan / stripCount);
    const sideSign = i < stripCount / 2 ? -1 : 1;
    const distFromCenterIndex = sideSign < 0 ? 2 - i : i - 3;
    const sweepWeight =
      distFromCenterIndex === 0 ? 1.0 : distFromCenterIndex === 1 ? 0.72 : 0.44;

    const stripPivot = new THREE.Group();
    stripPivot.name = `curtain-strip-${i}`;
    stripPivot.position.set(sx, 2.22, 0.18 + (i % 2 === 0 ? 0.012 : -0.012));
    stripPivot.userData = {
      baseX: sx,
      index: i,
      sideSign,
      sweepWeight,
    };
    root.add(stripPivot);

    addCylPart(stripPivot, 0.042, 0.042, 0.04, 8, 0, 0, 0, grommetMat, {
      name: `curtain-ring-${i}`,
      rz: Math.PI / 2,
    });
    const panelMesh = addBoxPart(
      stripPivot,
      stripWidth,
      2.06,
      0.024,
      0,
      -1.06,
      0,
      i % 2 === 0 ? vinylMat : vinylAltMat,
      { name: `curtain-panel-${i}` }
    );
    curtainCutawayMeshes.push(panelMesh);
    curtainCutawayPanelMeshes.push(panelMesh);

    const weightMesh = addBoxPart(
      stripPivot,
      stripWidth * 0.96,
      0.05,
      0.032,
      0,
      -2.07,
      0,
      weightMat,
      { name: `curtain-weight-${i}` }
    );
    curtainCutawayMeshes.push(weightMesh);
    curtainStrips.push(stripPivot);
  }

  const indicatorMesh = addBoxPart(
    root,
    0.06,
    0.06,
    0.06,
    -0.76,
    1.95,
    0.18,
    indicatorMat,
    {
      name: 'hiding-indicator',
      castShadow: false,
    }
  );

  userData.curtainStrips = curtainStrips;
  userData.curtainCutawayMaterials = [vinylMat, vinylAltMat];
  userData.curtainCutawayMeshes = curtainCutawayMeshes;
  userData.curtainCutawayPanelMeshes = curtainCutawayPanelMeshes;
  userData.curtainCutawayOpacity = 1;
  userData.indicatorMesh = indicatorMesh;
  userData.indicatorMat = indicatorMat;
  userData.entryLocal = { x: 0, y: 0, z: 0.98 };
  userData.exitLocal = { x: 0, y: 0, z: 0.98 };
  userData.approachLocal = { x: 0, y: 0, z: 0.98 };
  userData.thresholdLocal = { x: 0, y: 0, z: 0.24 };
  userData.interiorLocal = { x: 0, y: 0, z: -0.16 };
  userData.curtainPlaneLocal = { x: 0, y: 2.22, z: 0.18 };
  userData.deckY = 0;
  userData.curtainRailY = 2.24;
  userData.clearSpanWidth = stripSpan;
  userData.concealedYawOffset = 0;
  userData.suppressVerticalGrounding = false;
  userData.materials = [
    railMat,
    grommetMat,
    vinylMat,
    vinylAltMat,
    weightMat,
    indicatorMat,
  ];
  userData.materialBindings = [
    { mat: railMat, family: 'paintedSteel', bumpScale: 0.012 },
    { mat: grommetMat, family: 'copperBrass', bumpScale: 0.011 },
    { mat: weightMat, family: 'structuralIron', bumpScale: 0.014 },
    { mat: vinylMat, family: 'heavyVinyl', bumpScale: 0.014 },
    { mat: vinylAltMat, family: 'heavyVinyl', bumpScale: 0.014 },
  ];
}

/**
 * Archetype 7: Floor Hatch (`floor_hatch`)
 * Sub-floor maintenance vault with raised steel coaming collar, recessed concrete
 * pit shaft (-1.28m pit floor, -1.24m standing deck), vertical 4-rung brass/steel
 * ladder, hinged diamond-plate lid with hazard bar + wheel latch, and per-instance
 * lid cutaway materials.
 */
function buildFloorHatch(root, userData, qualityPreset) {
  const coamingMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.darkSteel,
    0.72,
    0.65,
    { qualityPreset, family: 'structuralIron', bumpScale: 0.015 }
  );
  const lidMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.midSteel,
      roughness: 0.64,
      metalness: 0.6,
      envMapIntensity: 0.45,
      family: 'paintedSteel',
      bumpScale: 0.014,
    },
    qualityPreset
  );
  const stripeMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.ochreStripe,
      roughness: 0.58,
      metalness: 0.42,
      envMapIntensity: 0.45,
      family: 'paintedSteel',
      bumpScale: 0.01,
    },
    qualityPreset
  );
  const pitMat = getPooledHidingMaterial(
    'matte',
    HIDING_SPOT_PALETTE.concreteDark,
    0.94,
    0.08,
    { qualityPreset, family: 'concreteWall', bumpScale: 0.016, envMapIntensity: 0.18 }
  );
  const ladderMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.copperBrass,
    0.55,
    0.68,
    { qualityPreset, family: 'copperBrass', bumpScale: 0.012 }
  );
  const wheelLatchMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.copperBrass,
      roughness: 0.55,
      metalness: 0.68,
      envMapIntensity: 0.45,
      family: 'copperBrass',
      bumpScale: 0.012,
    },
    qualityPreset
  );
  const indicatorMat = createEmissiveIndicatorMat(
    qualityPreset,
    HIDING_SPOT_PALETTE.indicatorReady,
    0.85
  );

  // Raised steel coaming collar frame around cut-out pit (1.12m inner opening)
  addBoxPart(root, 1.28, 0.12, 0.09, 0, 0.06, -0.59, coamingMat, {
    name: 'hatch-collar-back',
  });
  addBoxPart(root, 1.28, 0.12, 0.09, 0, 0.06, 0.59, coamingMat, {
    name: 'hatch-collar-front',
  });
  addBoxPart(root, 0.09, 0.12, 1.12, -0.59, 0.06, 0, coamingMat, {
    name: 'hatch-collar-left',
  });
  addBoxPart(root, 0.09, 0.12, 1.12, 0.59, 0.06, 0, coamingMat, {
    name: 'hatch-collar-right',
  });

  // Recessed maintenance pit shaft walls & sub-floor (-1.28m deep)
  addBoxPart(root, 1.14, 1.28, 0.06, 0, -0.64, -0.56, pitMat, {
    name: 'pit-wall-back',
  });
  addBoxPart(root, 1.14, 1.28, 0.06, 0, -0.64, 0.56, pitMat, {
    name: 'pit-wall-front',
  });
  addBoxPart(root, 0.06, 1.28, 1.12, -0.56, -0.64, 0, pitMat, {
    name: 'pit-wall-left',
  });
  addBoxPart(root, 0.06, 1.28, 1.12, 0.56, -0.64, 0, pitMat, {
    name: 'pit-wall-right',
  });
  addBoxPart(root, 1.18, 0.08, 1.18, 0, -1.28, 0, pitMat, {
    name: 'pit-floor',
    castShadow: false,
  });

  // Sub-floor vertical descent ladder mounted inside the front pit wall (+0.46m)
  const ladderGroup = new THREE.Group();
  ladderGroup.name = 'hatch-ladder';
  ladderGroup.position.set(0, 0, 0.46);
  root.add(ladderGroup);
  addBoxPart(ladderGroup, 0.04, 1.22, 0.04, -0.19, -0.61, 0, coamingMat, {
    name: 'hatch-rail-l',
  });
  addBoxPart(ladderGroup, 0.04, 1.22, 0.04, 0.19, -0.61, 0, coamingMat, {
    name: 'hatch-rail-r',
  });
  for (let i = 0; i < 4; i += 1) {
    addCylPart(
      ladderGroup,
      0.016,
      0.016,
      0.38,
      8,
      0,
      -0.22 - i * 0.28,
      0,
      ladderMat,
      {
        name: `hatch-rung-${i}`,
        rz: Math.PI / 2,
      }
    );
  }

  // Hinged diamond-plate hatch lid with wheel handle
  const hatchLidPivot = new THREE.Group();
  hatchLidPivot.name = 'hatch-lid-pivot';
  hatchLidPivot.position.set(0, 0.12, -0.55);
  root.add(hatchLidPivot);
  const lidPlateMesh = addBoxPart(
    hatchLidPivot,
    1.14,
    0.045,
    1.14,
    0,
    0.022,
    0.55,
    lidMat,
    { name: 'hatch-lid-plate' }
  );
  const warningBarMesh = addBoxPart(
    hatchLidPivot,
    1.06,
    0.015,
    0.08,
    0,
    0.05,
    1.04,
    stripeMat,
    { name: 'hatch-warning-bar', castShadow: false }
  );
  const wheelLatchMesh = addCylPart(
    hatchLidPivot,
    0.12,
    0.12,
    0.03,
    12,
    0,
    0.07,
    0.72,
    wheelLatchMat,
    { name: 'hatch-wheel-latch', castShadow: false }
  );

  const indicatorMesh = addBoxPart(
    root,
    0.09,
    0.04,
    0.04,
    0.45,
    0.1,
    0.62,
    indicatorMat,
    {
      name: 'hiding-indicator',
      castShadow: false,
    }
  );

  userData.hatchLidPivot = hatchLidPivot;
  userData.ladderGroup = ladderGroup;
  userData.wheelLatchMesh = wheelLatchMesh;
  userData.indicatorMesh = indicatorMesh;
  userData.indicatorMat = indicatorMat;
  userData.doorCutawayMaterials = [lidMat, stripeMat, wheelLatchMat];
  userData.doorCutawayMeshes = [lidPlateMesh, warningBarMesh, wheelLatchMesh];
  userData.doorCutawayOpacity = 1;
  userData.entryLocal = { x: 0, y: 0, z: 1.05 };
  userData.exitLocal = { x: 0, y: 0, z: 1.05 };
  userData.approachLocal = { x: 0, y: 0, z: 0.76 };
  userData.thresholdLocal = { x: 0, y: 0, z: 0.42 };
  userData.interiorLocal = { x: 0, y: -1.24, z: -0.08 };
  userData.ladderTopLocal = { x: 0, y: -0.2, z: 0.08 };
  userData.ladderBottomLocal = { x: 0, y: -1.24, z: 0.08 };
  userData.deckY = -1.24;
  userData.concealedYawOffset = 0;
  userData.suppressVerticalGrounding = true;
  userData.materials = [
    coamingMat,
    lidMat,
    stripeMat,
    pitMat,
    ladderMat,
    wheelLatchMat,
    indicatorMat,
  ];
  userData.materialBindings = [
    { mat: coamingMat, family: 'structuralIron', bumpScale: 0.015 },
    { mat: lidMat, family: 'paintedSteel', bumpScale: 0.014 },
    { mat: stripeMat, family: 'paintedSteel', bumpScale: 0.01 },
    { mat: pitMat, family: 'concreteWall', bumpScale: 0.016 },
    { mat: ladderMat, family: 'copperBrass', bumpScale: 0.012 },
    { mat: wheelLatchMat, family: 'copperBrass', bumpScale: 0.012 },
  ];
}

/**
 * Archetype 8: Storage Shelves (`storage_shelves`)
 * Open steel industrial warehouse racking with hollow crouched lower bay,
 * flanking cargo crates & rusted steel drum, upper shelf cargo, and
 * suspended hinged canvas tarpaulin drop flap with per-instance cutaway material.
 */
function buildStorageShelves(root, userData, qualityPreset) {
  const frameMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.darkSteel,
    0.74,
    0.62,
    { qualityPreset, family: 'structuralIron', bumpScale: 0.015 }
  );
  const shelfMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.midSteel,
    0.76,
    0.5,
    { qualityPreset, family: 'paintedSteel', bumpScale: 0.014 }
  );
  const crateMat = getPooledHidingMaterial(
    'matte',
    HIDING_SPOT_PALETTE.timberCrate,
    0.9,
    0.05,
    { qualityPreset, family: 'timberCrate', bumpScale: 0.016, envMapIntensity: 0.22 }
  );
  const drumMat = getPooledHidingMaterial(
    'metal',
    HIDING_SPOT_PALETTE.rustedIron,
    0.78,
    0.48,
    { qualityPreset, family: 'rustedIron', bumpScale: 0.016 }
  );
  const tarpMat = createHidingSpotInstanceMaterial(
    {
      color: HIDING_SPOT_PALETTE.canvasTarp,
      roughness: 0.92,
      metalness: 0.06,
      envMapIntensity: 0.2,
      family: 'canvasTarp',
      bumpScale: 0.015,
    },
    qualityPreset
  );
  const indicatorMat = createEmissiveIndicatorMat(
    qualityPreset,
    HIDING_SPOT_PALETTE.indicatorReady,
    0.85
  );

  // 4 slotted angle uprights (height 2.16m)
  const xs = [-0.76, 0.76];
  const zs = [-0.34, 0.34];
  for (let xi = 0; xi < xs.length; xi += 1) {
    for (let zi = 0; zi < zs.length; zi += 1) {
      addBoxPart(root, 0.06, 2.16, 0.06, xs[xi], 1.08, zs[zi], frameMat, {
        name: `shelf-post-${xi}-${zi}`,
      });
    }
  }

  // Shelf decks (keeping lower bay hollow for crouched hiding pocket)
  addBoxPart(root, 1.56, 0.05, 0.72, 0, 1.38, 0, shelfMat, {
    name: 'shelf-deck-mid',
  });
  addBoxPart(root, 1.56, 0.05, 0.72, 0, 2.08, 0, shelfMat, {
    name: 'shelf-deck-top',
  });

  // Crates and drums on middle & top shelves + left/right flanking floor cargo
  addBoxPart(root, 0.44, 0.44, 0.44, -0.44, 1.625, -0.02, crateMat, {
    name: 'shelf-crate-mid-l',
  });
  addBoxPart(root, 0.38, 0.34, 0.38, 0.48, 1.575, 0.02, crateMat, {
    name: 'shelf-crate-mid-r',
    ry: 0.14,
  });
  addCylPart(root, 0.14, 0.14, 0.52, 12, -0.62, 0.26, 0.1, drumMat, {
    name: 'shelf-drum-floor-l',
  });
  addBoxPart(root, 0.36, 0.42, 0.38, 0.62, 0.21, 0.08, crateMat, {
    name: 'shelf-crate-floor-r',
  });
  addBoxPart(root, 0.52, 0.32, 0.42, 0.08, 2.265, -0.04, crateMat, {
    name: 'shelf-crate-top',
  });

  // Suspended tarpaulin drop flap covering the front crouch bay
  const tarpPivot = new THREE.Group();
  tarpPivot.name = 'shelf-tarp-pivot';
  tarpPivot.position.set(0, 1.36, 0.38);
  root.add(tarpPivot);
  const tarpMesh = addBoxPart(tarpPivot, 0.96, 1.06, 0.025, 0, -0.53, 0, tarpMat, {
    name: 'shelf-tarp-flap',
  });

  const indicatorMesh = addBoxPart(
    root,
    0.06,
    0.05,
    0.04,
    -0.76,
    1.24,
    0.36,
    indicatorMat,
    {
      name: 'hiding-indicator',
      castShadow: false,
    }
  );

  userData.doorPivot = tarpPivot;
  userData.indicatorMesh = indicatorMesh;
  userData.indicatorMat = indicatorMat;
  userData.doorCutawayMaterials = [tarpMat];
  userData.doorCutawayMeshes = [tarpMesh];
  userData.doorCutawayOpacity = 1;
  userData.entryLocal = { x: 0, y: 0, z: 0.94 };
  userData.exitLocal = { x: 0, y: 0, z: 0.94 };
  userData.approachLocal = { x: 0, y: 0, z: 0.88 };
  userData.thresholdLocal = { x: 0, y: 0, z: 0.34 };
  userData.interiorLocal = { x: -0.02, y: 0, z: -0.06 };
  userData.tarpPivotLocal = { x: 0, y: 1.36, z: 0.38 };
  userData.deckY = 0;
  userData.concealedYawOffset = 0.16;
  userData.suppressVerticalGrounding = false;
  userData.materials = [
    frameMat,
    shelfMat,
    crateMat,
    drumMat,
    tarpMat,
    indicatorMat,
  ];
  userData.materialBindings = [
    { mat: frameMat, family: 'structuralIron', bumpScale: 0.015 },
    { mat: shelfMat, family: 'paintedSteel', bumpScale: 0.014 },
    { mat: crateMat, family: 'timberCrate', bumpScale: 0.016 },
    { mat: drumMat, family: 'rustedIron', bumpScale: 0.016 },
    { mat: tarpMat, family: 'canvasTarp', bumpScale: 0.015 },
  ];
}

const BUILDERS = {
  [HIDING_SPOT_TYPES.METAL_CUPBOARD]: buildMetalCupboard,
  [HIDING_SPOT_TYPES.ELEVATED_PLATFORM]: buildElevatedPlatform,
  [HIDING_SPOT_TYPES.PIPE_CRAWLSPACE]: buildPipeCrawlspace,
  [HIDING_SPOT_TYPES.MACHINERY_HIDING]: buildMachineryHiding,
  [HIDING_SPOT_TYPES.WALL_ALCOVE]: buildWallAlcove,
  [HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS]: buildHeavyIndustrialCurtains,
  [HIDING_SPOT_TYPES.FLOOR_HATCH]: buildFloorHatch,
  [HIDING_SPOT_TYPES.STORAGE_SHELVES]: buildStorageShelves,
};

export function isHidingSpotMeshSupported(type) {
  return SUPPORTED_HIDING_SPOT_MESH_TYPES.has(type);
}

function resolveQualityPresetArg(input) {
  if (typeof input === 'string') {
    return normalizeQualityPreset(input);
  }
  if (input && typeof input === 'object') {
    return normalizeQualityPreset(
      input.qualityPreset || input.presetId || DEFAULT_RENDER_QUALITY_PRESET
    );
  }
  return DEFAULT_RENDER_QUALITY_PRESET;
}

/**
 * Builds an industrial 3D composite Group for one of the 8 hiding spot archetypes
 * (`metal_cupboard`, `elevated_platform`, `pipe_crawlspace`, `machinery_hiding`,
 * `wall_alcove`, `heavy_industrial_curtains`, `floor_hatch`, `storage_shelves`).
 */
export function buildHidingSpotMesh(spec, options = {}) {
  const type = spec?.type;
  if (!isValidHidingSpotType(type) || typeof BUILDERS[type] !== 'function') {
    return null;
  }

  const qualityPreset = resolveQualityPresetArg(options);

  const root = new THREE.Group();
  root.name = `hiding-spot-${type}-${spec.id || 'spot'}`;
  const wx = Number.isFinite(spec.worldPos?.x) ? spec.worldPos.x : 0;
  const wy = Number.isFinite(spec.worldPos?.y) ? spec.worldPos.y : 0;
  const wz = Number.isFinite(spec.worldPos?.z) ? spec.worldPos.z : 0;
  root.position.set(wx, wy, wz);
  root.rotation.y = Number.isFinite(spec.wallYaw) ? spec.wallYaw : 0;

  const cfg = HIDING_SPOT_CONFIG[type];
  const userData = {
    hidingSpotId: spec.id || null,
    hidingSpotType: type,
    label: cfg.label,
    wallYaw: root.rotation.y,
    halfWidth: cfg.placement.halfWidth,
    halfDepth: (cfg.placement.halfDepthBack + cfg.placement.halfDepthFront) * 0.5,
    enclosure: cfg.enclosure,
    materials: [],
    materialBindings: [],
    doorPivot: null,
    hatchLidPivot: null,
    latchPivot: null,
    flywheelPivot: null,
    crawlCurtainStrips: null,
    curtainStrips: null,
    doorCutawayMaterials: null,
    doorCutawayMeshes: null,
    doorCutawayOpacity: 1,
    curtainCutawayMaterials: null,
    curtainCutawayMeshes: null,
    curtainCutawayPanelMeshes: null,
    curtainCutawayOpacity: 1,
    indicatorMesh: null,
    indicatorMat: null,
    _lastOpenProgress: 0,
    _lastLatchProgress: 0,
    _lastFlywheelAngle: 0,
    _lastSwayPhase: 0,
    _lastSwayAmp: 0,
    _lastCurtainSweepRight: null,
    _lastCurtainSweepLeft: null,
    _lastCurtainForwardPush: null,
    _lastCurtainPendulum: 0,
    _qualityPreset: qualityPreset,
    _qualityAllowCast: qualityPreset !== 'performance',
  };

  BUILDERS[type](root, userData, qualityPreset);
  root.userData = userData;

  syncHidingSpotQuality(root, qualityPreset);
  return root;
}

function applyCutawayMaterialsAndMeshes(materials, meshes, opacity, qualityAllowCast) {
  const clampedOpacity = Number.isFinite(opacity)
    ? Math.max(0.18, Math.min(1, opacity))
    : 1;
  const nextTransparent = clampedOpacity < 0.995;

  for (let i = 0; i < materials.length; i += 1) {
    const mat = materials[i];
    if (!mat) continue;
    const transparencyChanged = mat.transparent !== nextTransparent;
    mat.transparent = nextTransparent;
    mat.opacity = nextTransparent ? clampedOpacity : 1;
    mat.depthWrite = !nextTransparent;
    if (transparencyChanged) {
      mat.needsUpdate = true;
    }
    const peer = mat.userData?.tierPeer;
    if (peer) {
      const peerChanged = peer.transparent !== nextTransparent;
      peer.transparent = nextTransparent;
      peer.opacity = nextTransparent ? clampedOpacity : 1;
      peer.depthWrite = !nextTransparent;
      if (peerChanged) {
        peer.needsUpdate = true;
      }
    }
  }

  if (Array.isArray(meshes)) {
    for (let i = 0; i < meshes.length; i += 1) {
      const mesh = meshes[i];
      if (!mesh) continue;
      mesh.renderOrder = nextTransparent ? 2 : 0;
      if (!mesh.userData?.noShadowCaster) {
        mesh.castShadow = qualityAllowCast && !nextTransparent;
      }
    }
  }

  return clampedOpacity;
}

/**
 * Animates mechanical doors, latches, flywheels, articulated curtain strips,
 * cutaway opacity, and indicator LEDs based on runtime hiding state.
 */
export function updateHidingSpotVisualState(
  root,
  {
    openProgress = 0,
    latchProgress = 0,
    occupied = false,
    warning = false,
    compromised = false,
    swayPhase = 0,
    swayAmp = 0,
    flywheelAngle = 0,
    reducedMotion = false,
    doorCutawayOpacity = 1,
    curtainSweepRight = null,
    curtainSweepLeft = null,
    curtainForwardPush = null,
    curtainPendulum = 0,
    curtainCutawayOpacity = 1,
  } = {}
) {
  if (!root?.userData) return;
  const ud = root.userData;
  const type = ud.hidingSpotType;

  const safeOpen = Number.isFinite(openProgress)
    ? Math.max(0, Math.min(1, openProgress))
    : 0;
  const safeLatch = Number.isFinite(latchProgress)
    ? Math.max(0, Math.min(1, latchProgress))
    : 0;
  const safeFlywheel = Number.isFinite(flywheelAngle) ? flywheelAngle : 0;
  const safeSwayPhase = Number.isFinite(swayPhase) ? swayPhase : 0;
  const safeSwayAmp = Number.isFinite(swayAmp) ? swayAmp : 0;

  ud._lastOpenProgress = safeOpen;
  ud._lastLatchProgress = safeLatch;
  ud._lastFlywheelAngle = safeFlywheel;
  ud._lastSwayPhase = safeSwayPhase;
  ud._lastSwayAmp = safeSwayAmp;
  ud._lastCurtainSweepRight = Number.isFinite(curtainSweepRight)
    ? curtainSweepRight
    : null;
  ud._lastCurtainSweepLeft = Number.isFinite(curtainSweepLeft)
    ? curtainSweepLeft
    : null;
  ud._lastCurtainForwardPush = Number.isFinite(curtainForwardPush)
    ? curtainForwardPush
    : null;
  ud._lastCurtainPendulum = Number.isFinite(curtainPendulum)
    ? curtainPendulum
    : 0;
  ud._lastOccupied = Boolean(occupied);
  ud._lastWarning = Boolean(warning);
  ud._lastCompromised = Boolean(compromised);

  if (ud.doorPivot) {
    if (type === HIDING_SPOT_TYPES.METAL_CUPBOARD) {
      ud.doorPivot.rotation.y = -safeOpen * 1.48;
    } else if (type === HIDING_SPOT_TYPES.PIPE_CRAWLSPACE) {
      const pendulumAngle = Number.isFinite(curtainPendulum) ? curtainPendulum : 0;
      const forwardPush = Number.isFinite(curtainForwardPush)
        ? curtainForwardPush
        : safeOpen;
      ud.doorPivot.rotation.x =
        -Math.max(-0.22, Math.min(0.65, forwardPush * 0.42 + pendulumAngle));
    } else if (type === HIDING_SPOT_TYPES.MACHINERY_HIDING) {
      ud.doorPivot.rotation.y = safeOpen * 1.64;
      if (ud.latchPivot) {
        ud.latchPivot.rotation.z = -safeLatch * 0.92;
      }
    } else if (type === HIDING_SPOT_TYPES.STORAGE_SHELVES) {
      ud.doorPivot.rotation.x = -safeOpen * 1.44;
    }
  }

  if (ud.hatchLidPivot) {
    ud.hatchLidPivot.rotation.x =
      safeOpen > 0 ? -safeOpen * Math.PI * 0.54 : 0;
  }

  if (
    type === HIDING_SPOT_TYPES.PIPE_CRAWLSPACE &&
    Array.isArray(ud.crawlCurtainStrips)
  ) {
    const scale = reducedMotion ? 0.25 : 1.0;
    const rightSweep = Number.isFinite(curtainSweepRight)
      ? Math.max(-0.2, Math.min(1.2, curtainSweepRight))
      : safeOpen;
    const leftSweep = Number.isFinite(curtainSweepLeft)
      ? Math.max(-0.2, Math.min(1.2, curtainSweepLeft))
      : safeOpen * 0.72;
    const forwardPush = Number.isFinite(curtainForwardPush)
      ? Math.max(-0.25, Math.min(1.2, curtainForwardPush))
      : safeOpen;
    const pendulumAngle = Number.isFinite(curtainPendulum) ? curtainPendulum : 0;

    for (let i = 0; i < ud.crawlCurtainStrips.length; i += 1) {
      const strip = ud.crawlCurtainStrips[i];
      if (!strip) continue;
      const sideSign = strip.userData?.sideSign || 1;
      const sweepWeight = strip.userData?.sweepWeight || 0.75;
      const sideSweep = sideSign > 0 ? rightSweep : leftSweep;
      const draft =
        (safeSwayAmp * 0.22 + (occupied ? 0.012 : 0.008)) *
        scale *
        Math.sin(safeSwayPhase + i * 0.9);
      strip.rotation.z =
        sideSign * sideSweep * sweepWeight * 0.56 + draft * 0.35;
      strip.rotation.x =
        -forwardPush * sweepWeight * 0.24 -
        pendulumAngle * (0.45 + 0.35 * sweepWeight) +
        draft * (i % 2 === 0 ? 0.4 : -0.3);
    }

    if (Array.isArray(ud.curtainCutawayMaterials)) {
      ud.curtainCutawayOpacity = applyCutawayMaterialsAndMeshes(
        ud.curtainCutawayMaterials,
        ud.curtainCutawayMeshes,
        curtainCutawayOpacity,
        ud._qualityAllowCast !== false
      );
    }
  }

  if (
    type === HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS &&
    Array.isArray(ud.curtainStrips)
  ) {
    const scale = reducedMotion ? 0.25 : 1.0;
    const rightSweep = Number.isFinite(curtainSweepRight)
      ? Math.max(-0.2, Math.min(1.2, curtainSweepRight))
      : safeOpen;
    const leftSweep = Number.isFinite(curtainSweepLeft)
      ? Math.max(-0.2, Math.min(1.2, curtainSweepLeft))
      : safeOpen;
    const forwardPush = Number.isFinite(curtainForwardPush)
      ? Math.max(-0.25, Math.min(1.2, curtainForwardPush))
      : safeOpen * 0.35;
    const pendulumAngle = Number.isFinite(curtainPendulum) ? curtainPendulum : 0;

    for (let i = 0; i < ud.curtainStrips.length; i += 1) {
      const strip = ud.curtainStrips[i];
      if (!strip) continue;
      const baseX = Number.isFinite(strip.userData?.baseX)
        ? strip.userData.baseX
        : strip.position.x;
      const sideSign = strip.userData?.sideSign || 1;
      const sweepWeight = strip.userData?.sweepWeight || 0.75;
      const sideSweep = sideSign > 0 ? rightSweep : leftSweep;
      const draft =
        (safeSwayAmp * 0.24 + (occupied ? 0.012 : 0.008)) *
        scale *
        Math.sin(safeSwayPhase + i * 0.85);
      strip.position.x = baseX + sideSign * sideSweep * sweepWeight * 0.1;
      strip.rotation.z =
        sideSign * sideSweep * sweepWeight * 0.286 + draft * 0.35;
      strip.rotation.x =
        -forwardPush * sweepWeight * 0.22 -
        pendulumAngle * (0.45 + 0.35 * sweepWeight) +
        draft * (i % 2 === 0 ? 0.35 : -0.25);
    }

    if (Array.isArray(ud.curtainCutawayMaterials)) {
      ud.curtainCutawayOpacity = applyCutawayMaterialsAndMeshes(
        ud.curtainCutawayMaterials,
        ud.curtainCutawayMeshes,
        curtainCutawayOpacity,
        ud._qualityAllowCast !== false
      );
    }
  }

  if (
    (type === HIDING_SPOT_TYPES.METAL_CUPBOARD ||
      type === HIDING_SPOT_TYPES.MACHINERY_HIDING ||
      type === HIDING_SPOT_TYPES.FLOOR_HATCH ||
      type === HIDING_SPOT_TYPES.STORAGE_SHELVES) &&
    Array.isArray(ud.doorCutawayMaterials)
  ) {
    ud.doorCutawayOpacity = applyCutawayMaterialsAndMeshes(
      ud.doorCutawayMaterials,
      ud.doorCutawayMeshes,
      doorCutawayOpacity,
      ud._qualityAllowCast !== false
    );
  }

  if (ud.flywheelPivot) {
    ud.flywheelPivot.rotation.x = reducedMotion ? 0 : safeFlywheel;
  }

  const activeIndicatorMat = ud.indicatorMesh?.material || ud.indicatorMat;
  if (activeIndicatorMat) {
    const targetHex = compromised
      ? HIDING_SPOT_PALETTE.indicatorDanger
      : warning
        ? HIDING_SPOT_PALETTE.indicatorWarn
        : HIDING_SPOT_PALETTE.indicatorReady;
    const targetIntensity = compromised
      ? 1.35
      : warning
        ? 1.15
        : occupied
          ? 0.45
          : 0.85;

    if (
      ud._lastIndicatorHex !== targetHex ||
      ud._lastIndicatorMat !== activeIndicatorMat
    ) {
      activeIndicatorMat.color?.setHex(targetHex);
      activeIndicatorMat.emissive?.setHex(targetHex);
      ud._lastIndicatorHex = targetHex;
    }
    if (
      ud._lastIndicatorIntensity !== targetIntensity ||
      ud._lastIndicatorMat !== activeIndicatorMat
    ) {
      activeIndicatorMat.emissiveIntensity = targetIntensity;
      ud._lastIndicatorIntensity = targetIntensity;
    }
    ud._lastIndicatorMat = activeIndicatorMat;
  }
}

export function syncHidingSpotQuality(
  root,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  if (!root) return false;
  const presetId = resolveQualityPresetArg(qualityPreset);
  const useLambert = presetId === 'performance';
  const allowCast = !useLambert;
  const ud = root.userData || {};
  ud._qualityPreset = presetId;
  ud._qualityAllowCast = allowCast;

  applyMaterialTierToObject3D(root, useLambert);

  if (Array.isArray(ud.materialBindings)) {
    for (let i = 0; i < ud.materialBindings.length; i += 1) {
      const binding = ud.materialBindings[i];
      if (!binding || !binding.mat || !binding.family) continue;
      syncHidingSpotMaterialTextures(
        binding.mat,
        binding.family,
        presetId,
        binding.bumpScale || 0.014
      );
    }
  }

  if (Array.isArray(ud.doorCutawayMeshes)) {
    const activeMats = [];
    const seen = new Set();
    for (let i = 0; i < ud.doorCutawayMeshes.length; i += 1) {
      const mat = ud.doorCutawayMeshes[i]?.material;
      if (mat && !isSharedResource(mat) && !seen.has(mat)) {
        seen.add(mat);
        activeMats.push(mat);
      }
    }
    if (activeMats.length > 0) {
      ud.doorCutawayMaterials = activeMats;
    }
  }

  const curtainPanelSource = Array.isArray(ud.curtainCutawayPanelMeshes)
    ? ud.curtainCutawayPanelMeshes
    : ud.curtainCutawayMeshes;
  if (Array.isArray(curtainPanelSource)) {
    const activeCurtainMats = [];
    const seenCurtain = new Set();
    for (let i = 0; i < curtainPanelSource.length; i += 1) {
      const mat = curtainPanelSource[i]?.material;
      if (mat && !isSharedResource(mat) && !seenCurtain.has(mat)) {
        seenCurtain.add(mat);
        activeCurtainMats.push(mat);
      }
    }
    if (activeCurtainMats.length > 0) {
      ud.curtainCutawayMaterials = activeCurtainMats;
    }
  }

  if (ud.indicatorMesh?.material) {
    ud.indicatorMat = ud.indicatorMesh.material;
    ud._lastIndicatorMat = null;
  }

  const isDoorCutawayTranslucent =
    Number.isFinite(ud.doorCutawayOpacity) && ud.doorCutawayOpacity < 0.995;
  const isCurtainCutawayTranslucent =
    Number.isFinite(ud.curtainCutawayOpacity) && ud.curtainCutawayOpacity < 0.995;
  const cutawayMeshes = Array.isArray(ud.doorCutawayMeshes)
    ? ud.doorCutawayMeshes
    : null;
  const curtainMeshes = Array.isArray(ud.curtainCutawayMeshes)
    ? ud.curtainCutawayMeshes
    : null;

  root.traverse?.((node) => {
    if (node.isMesh && node.name !== 'hiding-indicator') {
      const suppressedByCutaway =
        (isDoorCutawayTranslucent &&
          cutawayMeshes &&
          cutawayMeshes.includes(node)) ||
        (isCurtainCutawayTranslucent &&
          curtainMeshes &&
          curtainMeshes.includes(node));
      node.castShadow =
        allowCast &&
        !suppressedByCutaway &&
        !node.userData?.noShadowCaster &&
        node.name !== 'pit-floor' &&
        node.name !== 'crawl-floor-mat';
    }
  });

  if (
    isDoorCutawayTranslucent ||
    isCurtainCutawayTranslucent ||
    ud.indicatorMesh ||
    ud.doorPivot ||
    ud.hatchLidPivot ||
    ud.flywheelPivot ||
    ud.curtainStrips
  ) {
    updateHidingSpotVisualState(root, {
      openProgress: ud._lastOpenProgress ?? 0,
      latchProgress: ud._lastLatchProgress ?? 0,
      occupied: Boolean(ud._lastOccupied),
      warning: Boolean(ud._lastWarning),
      compromised: Boolean(ud._lastCompromised),
      swayPhase: ud._lastSwayPhase ?? 0,
      swayAmp: ud._lastSwayAmp ?? 0,
      flywheelAngle: ud._lastFlywheelAngle ?? 0,
      doorCutawayOpacity: ud.doorCutawayOpacity,
      curtainSweepRight: ud._lastCurtainSweepRight,
      curtainSweepLeft: ud._lastCurtainSweepLeft,
      curtainForwardPush: ud._lastCurtainForwardPush,
      curtainPendulum: ud._lastCurtainPendulum ?? 0,
      curtainCutawayOpacity: ud.curtainCutawayOpacity,
    });
  }

  return true;
}

export function disposeHidingSpotMesh(root) {
  if (!root) return false;
  const disposedGeos = new Set();
  const disposedMats = new Set();

  root.traverse?.((node) => {
    if (
      node.geometry &&
      !isSharedResource(node.geometry) &&
      !disposedGeos.has(node.geometry)
    ) {
      disposedGeos.add(node.geometry);
      try {
        node.geometry.dispose?.();
      } catch {
        // Ignore partial GL disposal errors.
      }
    }
    if (node.material) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (let i = 0; i < mats.length; i += 1) {
        const m = mats[i];
        if (m && !isSharedResource(m) && !disposedMats.has(m)) {
          disposedMats.add(m);
          disposeMaterialWithTierPeer(m, { allowShared: false });
        }
      }
    }
  });

  if (root.parent) {
    root.parent.remove(root);
  }
  root.clear?.();
  return true;
}
