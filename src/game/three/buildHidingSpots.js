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
  ])
);

const NO_SHADOW_PART_PREFIXES = [
  'hiding-indicator',
  'pit-floor',
  'crawl-floor-mat',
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

const BUILDERS = {
  [HIDING_SPOT_TYPES.METAL_CUPBOARD]: buildMetalCupboard,
  [HIDING_SPOT_TYPES.ELEVATED_PLATFORM]: buildElevatedPlatform,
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
 * Builds the Three.js scene sub-tree for a supported hiding-spot archetype.
 * Returns `null` cleanly for unimplemented P04–P06 archetypes so P02 metadata
 * and placement remain intact without creating fake placeholders.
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
    doorCutawayMaterials: null,
    doorCutawayMeshes: null,
    doorCutawayOpacity: 1,
    indicatorMesh: null,
    indicatorMat: null,
    _qualityPreset: qualityPreset,
    _qualityAllowCast: qualityPreset !== 'performance',
  };

  BUILDERS[type](root, userData, qualityPreset);
  root.userData = userData;

  syncHidingSpotQuality(root, qualityPreset);
  return root;
}

/**
 * Animates mechanical doors, cutaway opacity, and indicator LEDs based on
 * runtime hiding state.
 */
export function updateHidingSpotVisualState(
  root,
  {
    openProgress = 0,
    occupied = false,
    warning = false,
    compromised = false,
    doorCutawayOpacity = 1,
  } = {}
) {
  if (!root?.userData) return;
  const ud = root.userData;
  const type = ud.hidingSpotType;

  const safeOpen = Number.isFinite(openProgress)
    ? Math.max(0, Math.min(1, openProgress))
    : 0;
  ud._lastOpenProgress = safeOpen;
  ud._lastOccupied = Boolean(occupied);
  ud._lastWarning = Boolean(warning);
  ud._lastCompromised = Boolean(compromised);

  if (ud.doorPivot && type === HIDING_SPOT_TYPES.METAL_CUPBOARD) {
    ud.doorPivot.rotation.y = -safeOpen * 1.48;
  }

  if (
    type === HIDING_SPOT_TYPES.METAL_CUPBOARD &&
    Array.isArray(ud.doorCutawayMaterials)
  ) {
    const clampedOpacity = Number.isFinite(doorCutawayOpacity)
      ? Math.max(0.18, Math.min(1, doorCutawayOpacity))
      : 1;
    const nextTransparent = clampedOpacity < 0.995;
    ud.doorCutawayOpacity = clampedOpacity;

    for (let i = 0; i < ud.doorCutawayMaterials.length; i += 1) {
      const mat = ud.doorCutawayMaterials[i];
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

    if (Array.isArray(ud.doorCutawayMeshes)) {
      const qualityAllowCast = ud._qualityAllowCast !== false;
      for (let i = 0; i < ud.doorCutawayMeshes.length; i += 1) {
        const mesh = ud.doorCutawayMeshes[i];
        if (!mesh) continue;
        mesh.renderOrder = nextTransparent ? 2 : 0;
        if (!mesh.userData?.noShadowCaster) {
          mesh.castShadow = qualityAllowCast && !nextTransparent;
        }
      }
    }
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
      if (mat && !seen.has(mat)) {
        seen.add(mat);
        activeMats.push(mat);
      }
    }
    if (activeMats.length > 0) {
      ud.doorCutawayMaterials = activeMats;
    }
  }

  if (ud.indicatorMesh?.material) {
    ud.indicatorMat = ud.indicatorMesh.material;
    ud._lastIndicatorMat = null;
  }

  const isDoorCutawayTranslucent =
    Number.isFinite(ud.doorCutawayOpacity) && ud.doorCutawayOpacity < 0.995;
  const cutawayMeshes = Array.isArray(ud.doorCutawayMeshes)
    ? ud.doorCutawayMeshes
    : null;

  root.traverse?.((node) => {
    if (node.isMesh && node.name !== 'hiding-indicator') {
      const suppressedByCutaway =
        isDoorCutawayTranslucent &&
        cutawayMeshes &&
        cutawayMeshes.includes(node);
      node.castShadow =
        allowCast &&
        !suppressedByCutaway &&
        !node.userData?.noShadowCaster &&
        node.name !== 'pit-floor' &&
        node.name !== 'crawl-floor-mat';
    }
  });

  if (isDoorCutawayTranslucent || ud.indicatorMesh || ud.doorPivot) {
    updateHidingSpotVisualState(root, {
      openProgress: ud._lastOpenProgress ?? 0,
      occupied: Boolean(ud._lastOccupied),
      warning: Boolean(ud._lastWarning),
      compromised: Boolean(ud._lastCompromised),
      doorCutawayOpacity: ud.doorCutawayOpacity,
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
