import fs from 'fs';
import path from 'path';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('three', () => {
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) {
      this.x = x;
      this.y = y;
      this.z = z;
    }
    set(x, y, z) {
      this.x = x;
      this.y = y;
      this.z = z;
      return this;
    }
  }

  class Object3D {
    constructor() {
      this.name = '';
      this.visible = true;
      this.position = new Vector3();
      this.rotation = { x: 0, y: 0, z: 0 };
      this.scale = new Vector3(1, 1, 1);
      this.children = [];
      this.parent = null;
      this.userData = {};
      this.castShadow = false;
      this.receiveShadow = false;
    }
    add(...items) {
      for (const item of items) {
        if (!item) continue;
        item.parent = this;
        this.children.push(item);
      }
      return this;
    }
  }

  class Group extends Object3D {}

  class BufferAttribute {
    constructor(array, itemSize) {
      this.array = array;
      this.itemSize = itemSize;
      this.count = array ? Math.floor(array.length / itemSize) : 0;
    }
  }

  class BufferGeometry {
    constructor() {
      this.attributes = {};
      this.index = null;
      this.boundingBox = null;
      this.boundingSphere = null;
      this.userData = {};
    }
    setAttribute(name, attr) {
      this.attributes[name] = attr;
      return this;
    }
    getAttribute(name) {
      return this.attributes[name];
    }
    setIndex(idx) {
      this.index = idx;
      return this;
    }
    computeBoundingBox() {
      this.boundingBox = { min: new Vector3(), max: new Vector3() };
    }
    computeBoundingSphere() {
      this.boundingSphere = { center: new Vector3(), radius: 1 };
    }
    computeVertexNormals() {}
    dispose() {}
  }

  class Material {
    constructor(params = {}) {
      Object.assign(this, params);
      this.userData = {};
    }
    dispose() {}
  }

  class Mesh extends Object3D {
    constructor(geometry = null, material = null) {
      super();
      this.geometry = geometry;
      this.material = material;
      this.isMesh = true;
    }
  }

  class Box3 {
    constructor() {
      this.min = new Vector3();
      this.max = new Vector3();
    }
  }

  class DataTexture {
    constructor(data, width, height) {
      this.data = data;
      this.image = { data, width, height };
      this.needsUpdate = false;
      this.repeat = { set() {} };
      this.offset = { set() {} };
    }
    dispose() {}
  }

  class Matrix3 {
    setNormalMatrix() {
      return this;
    }
    getNormalMatrix() {
      return this;
    }
    identity() {
      return this;
    }
  }

  class Matrix4 {
    makeRotationFromEuler() {
      return this;
    }
    identity() {
      return this;
    }
  }

  class Euler {
    constructor(x = 0, y = 0, z = 0, order = 'XYZ') {
      this.x = x;
      this.y = y;
      this.z = z;
      this.order = order;
    }
    set(x, y, z, order = this.order) {
      this.x = x;
      this.y = y;
      this.z = z;
      this.order = order;
      return this;
    }
  }

  return {
    ACESFilmicToneMapping: 4,
    SRGBColorSpace: 'srgb',
    NoColorSpace: '',
    RepeatWrapping: 1000,
    ClampToEdgeWrapping: 1001,
    LinearFilter: 1006,
    LinearMipmapLinearFilter: 1008,
    NearestFilter: 1003,
    RGBAFormat: 1023,
    UnsignedByteType: 1009,
    DoubleSide: 2,
    FrontSide: 0,
    BackSide: 1,
    NormalBlending: 1,
    Vector3,
    Matrix3,
    Matrix4,
    Euler,
    Box3,
    Object3D,
    Group,
    Mesh,
    BufferAttribute,
    BufferGeometry,
    Material,
    MeshStandardMaterial: class MeshStandardMaterial extends Material {},
    MeshLambertMaterial: class MeshLambertMaterial extends Material {},
    MeshBasicMaterial: class MeshBasicMaterial extends Material {},
    DataTexture,
    Color: class Color {
      constructor(v = 0) {
        this.v = v;
      }
    },
    MathUtils: {
      degToRad: (d) => (d * Math.PI) / 180,
      radToDeg: (r) => (r * 180) / Math.PI,
      clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    },
  };
});

const ROOT_DIR = path.resolve(__dirname, '../..');
const THREE_DIR = path.join(ROOT_DIR, 'src', 'game', 'three');

const EXPECTED_CEILING_CONFIG = Object.freeze({
  soffitY: 3.6,
  slabThickness: 0.82,
  parapetHeight: 0.24,
  eaveOverhang: 1.15,
  spandrelBottomY: 2.94,
  beamBottomY: 3.04,
  beamWidth: 0.78,
  ribBottomY: 3.38,
  ribWidth: 0.42,
  pilasterPlinthHeight: 0.22,
  pilasterShaftTopY: 2.79,
  pilasterCapitalTopY: 3.05,
  pilasterProtrusion: 0.04,
});

function parseLocalImports(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const dir = path.dirname(filePath);
  const imports = [];
  const re = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
  let match;
  while ((match = re.exec(src))) {
    const base = path.resolve(dir, match[1]);
    const resolved = [
      base,
      `${base}.js`,
      `${base}.jsx`,
      path.join(base, 'index.js'),
      path.join(base, 'index.jsx'),
    ].find((candidate) => fs.existsSync(candidate));
    if (resolved) {
      imports.push(resolved);
    }
  }
  return imports;
}

function createTestMaze() {
  // 9x9 concrete labyrinth with ample interior path cells for ceiling bays,
  // beams, pilasters, and soffit imperfection placements.
  const grid = Array.from({ length: 9 }, (_, r) =>
    Array.from({ length: 9 }, (_, c) => {
      if (r === 0 || r === 8 || c === 0 || c === 8) return 1;
      if (r % 2 === 0 && c % 2 === 0) return 1;
      return 0;
    })
  );
  return {
    id: 'cycle-test-maze',
    seed: 'cycle-test-seed-v1',
    rows: 9,
    cols: 9,
    grid,
    start: { row: 1, col: 1 },
    exit: { row: 7, col: 7 },
    hazards: [],
    props: [],
    items: [],
  };
}

function createStubSurfaceSet() {
  const THREE = require('three');
  const tex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  return {
    ceiling: { map: tex, roughnessMap: tex, bumpMap: null },
    wall: { map: tex, roughnessMap: tex, bumpMap: null },
    floor: { map: tex, roughnessMap: tex, bumpMap: null },
    wallDetailMaterial: new THREE.MeshBasicMaterial({ transparent: true }),
    floorDetailMaterial: new THREE.MeshBasicMaterial({ transparent: true }),
    graffitiMaterial: new THREE.MeshBasicMaterial({ transparent: true }),
  };
}

describe('Prompt 3 — AUD-L2 Circular Import Resolution (Maze Ceiling & Surface Imperfections)', () => {
  test('mazeCeilingConfig.js is a zero-dependency leaf and no cycle exists between ceiling and imperfection modules', () => {
    const configPath = path.join(THREE_DIR, 'mazeCeilingConfig.js');
    const ceilingPath = path.join(THREE_DIR, 'buildMazeCeiling.js');
    const imperfectionsPath = path.join(THREE_DIR, 'buildSurfaceImperfections.js');

    const configImports = parseLocalImports(configPath);
    const ceilingImports = parseLocalImports(ceilingPath);
    const imperfectionsImports = parseLocalImports(imperfectionsPath);

    expect(configImports).toEqual([]);
    expect(ceilingImports).toContain(configPath);
    expect(ceilingImports).toContain(imperfectionsPath);
    expect(imperfectionsImports).toContain(configPath);
    expect(imperfectionsImports).not.toContain(ceilingPath);

    // DFS cycle check restricted to src/game/three modules reachable from the pair
    const visited = new Set();
    const stack = new Set();
    const cycles = [];

    function dfs(node, trail) {
      if (stack.has(node)) {
        const idx = trail.indexOf(node);
        cycles.push(trail.slice(idx).concat(node).map((p) => path.relative(ROOT_DIR, p)));
        return;
      }
      if (visited.has(node)) return;
      visited.add(node);
      stack.add(node);
      const deps = parseLocalImports(node).filter((d) => d.startsWith(THREE_DIR));
      for (const dep of deps) {
        dfs(dep, trail.concat(node));
      }
      stack.delete(node);
    }

    dfs(ceilingPath, []);
    dfs(imperfectionsPath, []);
    dfs(configPath, []);

    expect(cycles).toEqual([]);
  });

  test('all three modules import cleanly in any order via isolated module registries', () => {
    // Order A: leaf config -> surface imperfections -> maze ceiling
    jest.isolateModules(() => {
      const cfg = require('../../src/game/three/mazeCeilingConfig');
      const imp = require('../../src/game/three/buildSurfaceImperfections');
      const ceil = require('../../src/game/three/buildMazeCeiling');
      expect(cfg.MAZE_CEILING_CONFIG).toEqual(EXPECTED_CEILING_CONFIG);
      expect(ceil.MAZE_CEILING_CONFIG).toBe(cfg.MAZE_CEILING_CONFIG);
      expect(typeof imp.buildCeilingImperfectionMesh).toBe('function');
      expect(typeof ceil.buildMazeCeiling).toBe('function');
    });

    // Order B: surface imperfections first
    jest.isolateModules(() => {
      const imp = require('../../src/game/three/buildSurfaceImperfections');
      const ceil = require('../../src/game/three/buildMazeCeiling');
      expect(typeof imp.buildSelectiveGraffitiMesh).toBe('function');
      expect(typeof imp.buildWallImperfectionMesh).toBe('function');
      expect(typeof imp.buildFloorImperfectionMesh).toBe('function');
      expect(typeof imp.buildCeilingImperfectionMesh).toBe('function');
      expect(ceil.MAZE_CEILING_CONFIG).toEqual(EXPECTED_CEILING_CONFIG);
    });

    // Order C: maze ceiling first
    jest.isolateModules(() => {
      const ceil = require('../../src/game/three/buildMazeCeiling');
      const cfg = require('../../src/game/three/mazeCeilingConfig');
      const imp = require('../../src/game/three/buildSurfaceImperfections');
      expect(Object.isFrozen(cfg.MAZE_CEILING_CONFIG)).toBe(true);
      expect(ceil.MAZE_CEILING_CONFIG).toBe(cfg.MAZE_CEILING_CONFIG);
      expect(ceil.MAZE_CEILING_PALETTE).toBeDefined();
      expect(Object.isFrozen(ceil.MAZE_CEILING_PALETTE)).toBe(true);
      expect(imp.CEILING_SOFFIT_POOLS).toBeDefined();
      expect(imp.WALL_ZONE_POOLS).toBeDefined();
      expect(imp.WALL_CORNER_POOL).toBeDefined();
      expect(imp.FLOOR_ZONE_POOLS).toBeDefined();
    });
  });

  test('buildMazeCeiling and buildCeilingImperfectionMesh build valid geometry cleanly', () => {
    const { MAZE_CEILING_CONFIG } = require('../../src/game/three/mazeCeilingConfig');
    const { buildMazeCeiling } = require('../../src/game/three/buildMazeCeiling');
    const {
      buildCeilingImperfectionMesh,
    } = require('../../src/game/three/buildSurfaceImperfections');

    const maze = createTestMaze();
    const surfaceSet = createStubSurfaceSet();

    const ceilingGroup = buildMazeCeiling(maze, {
      surfaceSet,
      qualityPreset: 'balanced',
    });

    expect(ceilingGroup).toBeTruthy();
    expect(ceilingGroup.name).toBe('maze-ceiling-group');
    expect(ceilingGroup.userData.isMazeCeiling).toBe(true);
    expect(ceilingGroup.userData.soffitY).toBe(MAZE_CEILING_CONFIG.soffitY);
    expect(ceilingGroup.userData.slabTopY).toBeCloseTo(
      MAZE_CEILING_CONFIG.soffitY + MAZE_CEILING_CONFIG.slabThickness,
      5
    );
    expect(ceilingGroup.userData.beamBottomY).toBe(MAZE_CEILING_CONFIG.beamBottomY);
    expect(ceilingGroup.userData.spandrelBottomY).toBe(
      MAZE_CEILING_CONFIG.spandrelBottomY
    );
    expect(ceilingGroup.userData.deckMesh).toBeTruthy();
    expect(ceilingGroup.userData.beamsMesh).toBeTruthy();

    const directImperfections = buildCeilingImperfectionMesh(
      maze,
      surfaceSet.wallDetailMaterial
    );
    if (directImperfections) {
      expect(directImperfections.name).toBe('maze-ceiling-imperfections');
    }
    expect(ceilingGroup.userData.ceilingImperfectionsMesh?.name ?? null).toBe(
      directImperfections?.name ?? null
    );
  });
});
