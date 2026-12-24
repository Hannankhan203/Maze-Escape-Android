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
    copy(v) {
      this.x = v.x;
      this.y = v.y;
      this.z = v.z;
      return this;
    }
    clone() {
      return new Vector3(this.x, this.y, this.z);
    }
    add(v) {
      this.x += v.x;
      this.y += v.y;
      this.z += v.z;
      return this;
    }
    sub(v) {
      this.x -= v.x;
      this.y -= v.y;
      this.z -= v.z;
      return this;
    }
    addVectors(a, b) {
      this.x = a.x + b.x;
      this.y = a.y + b.y;
      this.z = a.z + b.z;
      return this;
    }
    normalize() {
      const len = Math.hypot(this.x, this.y, this.z) || 1;
      this.x /= len;
      this.y /= len;
      this.z /= len;
      return this;
    }
    crossVectors(a, b) {
      const ax = a.x, ay = a.y, az = a.z;
      const bx = b.x, by = b.y, bz = b.z;
      this.x = ay * bz - az * by;
      this.y = az * bx - ax * bz;
      this.z = ax * by - ay * bx;
      return this;
    }
    multiplyScalar(s) {
      this.x *= s;
      this.y *= s;
      this.z *= s;
      return this;
    }
    length() {
      return Math.hypot(this.x, this.y, this.z);
    }
    lengthSq() {
      return this.x * this.x + this.y * this.y + this.z * this.z;
    }
    applyQuaternion() {
      return this;
    }
    applyMatrix3() {
      return this;
    }
    setFromMatrixPosition(m) {
      this.x = m?.elements?.[12] || 0;
      this.y = m?.elements?.[13] || 0;
      this.z = m?.elements?.[14] || 0;
      return this;
    }
  }

  class Vector2 {
    constructor(x = 0, y = 0) {
      this.x = x;
      this.y = y;
    }
    set(x, y) {
      this.x = x;
      this.y = y;
      return this;
    }
    clone() {
      return new Vector2(this.x, this.y);
    }
  }

  class Quaternion {
    constructor(x = 0, y = 0, z = 0, w = 1) {
      this.x = x;
      this.y = y;
      this.z = z;
      this.w = w;
    }
    set(x, y, z, w) {
      this.x = x;
      this.y = y;
      this.z = z;
      this.w = w;
      return this;
    }
    copy(q) {
      this.x = q.x;
      this.y = q.y;
      this.z = q.z;
      this.w = q.w;
      return this;
    }
    clone() {
      return new Quaternion(this.x, this.y, this.z, this.w);
    }
    setFromEuler() {
      return this;
    }
    setFromAxisAngle() {
      return this;
    }
    setFromUnitVectors() {
      return this;
    }
    setFromRotationMatrix() {
      return this;
    }
    multiply() {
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
    copy(e) {
      this.x = e.x;
      this.y = e.y;
      this.z = e.z;
      this.order = e.order;
      return this;
    }
  }

  class Matrix4 {
    constructor() {
      this.elements = new Float32Array(16);
      this.identity();
    }
    identity() {
      this.elements.fill(0);
      this.elements[0] = 1;
      this.elements[5] = 1;
      this.elements[10] = 1;
      this.elements[15] = 1;
      return this;
    }
    compose(pos) {
      this.identity();
      if (pos) {
        this.elements[12] = pos.x;
        this.elements[13] = pos.y;
        this.elements[14] = pos.z;
      }
      return this;
    }
    copy(m) {
      this.elements.set(m.elements);
      return this;
    }
    clone() {
      return new Matrix4().copy(this);
    }
    makeRotationX() {
      return this;
    }
    makeRotationY() {
      return this;
    }
    makeRotationZ() {
      return this;
    }
    makeTranslation(x, y, z) {
      this.identity();
      this.elements[12] = x;
      this.elements[13] = y;
      this.elements[14] = z;
      return this;
    }
    makeScale(x, y, z) {
      this.identity();
      this.elements[0] = x;
      this.elements[5] = y;
      this.elements[10] = z;
      return this;
    }
    multiply() {
      return this;
    }
    multiplyMatrices() {
      return this;
    }
    premultiply() {
      return this;
    }
    makeRotationFromQuaternion() {
      return this;
    }
    makeRotationFromEuler() {
      return this;
    }
    setPosition(x, y, z) {
      if (typeof x === 'object' && x !== null) {
        this.elements[12] = x.x || 0;
        this.elements[13] = x.y || 0;
        this.elements[14] = x.z || 0;
      } else {
        this.elements[12] = x || 0;
        this.elements[13] = y || 0;
        this.elements[14] = z || 0;
      }
      return this;
    }
    lookAt() {
      return this;
    }
  }

  class Matrix3 {
    constructor() {
      this.elements = new Float32Array(9);
      this.elements[0] = 1;
      this.elements[4] = 1;
      this.elements[8] = 1;
    }
    getNormalMatrix() {
      return this;
    }
    setFromMatrix4() {
      return this;
    }
  }

  class Color {
    constructor(v = 0xffffff) {
      this._hex = typeof v === 'number' ? v : 0xffffff;
    }
    set(v) {
      this._hex = typeof v === 'number' ? v : this._hex;
      return this;
    }
    setHex(v) {
      this._hex = v;
      return this;
    }
    getHex() {
      return this._hex;
    }
    setRGB() {
      return this;
    }
    setHSL() {
      return this;
    }
    offsetHSL() {
      return this;
    }
    copy(c) {
      this._hex = c?._hex ?? 0xffffff;
      return this;
    }
    clone() {
      return new Color(this._hex);
    }
    lerp() {
      return this;
    }
    multiplyScalar() {
      return this;
    }
  }

  class Box3 {
    constructor() {
      this.min = new Vector3(Infinity, Infinity, Infinity);
      this.max = new Vector3(-Infinity, -Infinity, -Infinity);
    }
    set(min, max) {
      this.min.copy(min);
      this.max.copy(max);
      return this;
    }
    setFromObject() {
      return this;
    }
    makeEmpty() {
      return this;
    }
  }

  class Sphere {
    constructor() {
      this.center = new Vector3();
      this.radius = 1;
    }
  }

  class BufferAttribute {
    constructor(array, itemSize) {
      this.array = array;
      this.itemSize = itemSize;
      this.count = array ? Math.floor(array.length / itemSize) : 0;
      this.needsUpdate = false;
    }
    setUsage() {
      return this;
    }
    getX(i) {
      return this.array[i * this.itemSize];
    }
    getY(i) {
      return this.array[i * this.itemSize + 1];
    }
    getZ(i) {
      return this.array[i * this.itemSize + 2];
    }
    setXYZ(i, x, y, z) {
      const o = i * this.itemSize;
      this.array[o] = x;
      this.array[o + 1] = y;
      this.array[o + 2] = z;
      return this;
    }
    setXY(i, x, y) {
      const o = i * this.itemSize;
      this.array[o] = x;
      this.array[o + 1] = y;
      return this;
    }
    clone() {
      return new BufferAttribute(
        this.array ? new this.array.constructor(this.array) : new Float32Array(0),
        this.itemSize
      );
    }
  }

  class BufferGeometry {
    constructor() {
      this.attributes = {};
      this.index = null;
      this.userData = {};
      this.boundingBox = null;
      this.boundingSphere = null;
      this.drawRange = { start: 0, count: Infinity };
    }
    setAttribute(name, attr) {
      this.attributes[name] = attr;
      return this;
    }
    getAttribute(name) {
      return this.attributes[name];
    }
    setIndex(idx) {
      this.index = Array.isArray(idx)
        ? new BufferAttribute(new Uint32Array(idx), 1)
        : idx;
      return this;
    }
    getIndex() {
      return this.index;
    }
    setDrawRange(start, count) {
      this.drawRange = { start, count };
    }
    computeBoundingBox() {
      this.boundingBox = new Box3();
    }
    computeBoundingSphere() {
      this.boundingSphere = new Sphere();
    }
    computeVertexNormals() {
      const pos = this.attributes.position;
      if (pos && !this.attributes.normal) {
        this.attributes.normal = new BufferAttribute(
          new Float32Array(pos.count * 3),
          3
        );
      }
    }
    translate() {
      return this;
    }
    rotateX() {
      return this;
    }
    rotateY() {
      return this;
    }
    rotateZ() {
      return this;
    }
    scale() {
      return this;
    }
    applyMatrix4() {
      return this;
    }
    toNonIndexed() {
      return this.clone();
    }
    clone() {
      const g = new BufferGeometry();
      for (const [k, v] of Object.entries(this.attributes)) {
        g.attributes[k] = v.clone();
      }
      if (this.index) g.index = this.index.clone();
      return g;
    }
    dispose() {}
  }

  function createPrimitiveGeo(count = 24) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
    const idx = new Uint16Array(Math.floor(count / 4) * 6);
    for (let i = 0; i < idx.length; i += 1) idx[i] = i % count;
    g.setIndex(new BufferAttribute(idx, 1));
    return g;
  }

  class Material {
    constructor(p = {}) {
      this.userData = {};
      Object.assign(this, p);
      if (p.color !== undefined) this.color = new Color(p.color);
      else this.color = new Color(0xffffff);
      if (p.emissive !== undefined) this.emissive = new Color(p.emissive);
      else this.emissive = new Color(0x000000);
      this.needsUpdate = false;
    }
    dispose() {}
  }

  class MeshStandardMaterial extends Material {
    constructor(p = {}) {
      super(p);
      this.isMeshStandardMaterial = true;
      globalThis.__testStdMatAllocCount = (globalThis.__testStdMatAllocCount || 0) + 1;
    }
  }
  class MeshLambertMaterial extends Material {
    constructor(p = {}) {
      super(p);
      this.isMeshLambertMaterial = true;
    }
  }
  class MeshBasicMaterial extends Material {
    constructor(p = {}) {
      super(p);
      this.isMeshBasicMaterial = true;
    }
  }
  class PointsMaterial extends Material {
    constructor(p = {}) {
      super(p);
      this.isPointsMaterial = true;
    }
  }
  class LineBasicMaterial extends Material {
    constructor(p = {}) {
      super(p);
      this.isLineBasicMaterial = true;
    }
  }
  class ShaderMaterial extends Material {
    constructor(p = {}) {
      super(p);
      this.isShaderMaterial = true;
    }
  }

  class Object3D {
    constructor() {
      this.name = '';
      this.visible = true;
      this.position = new Vector3();
      this.rotation = new Euler();
      this.quaternion = new Quaternion();
      this.scale = new Vector3(1, 1, 1);
      this.matrix = new Matrix4();
      this.matrixWorld = new Matrix4();
      this.children = [];
      this.parent = null;
      this.userData = {};
      this.castShadow = false;
      this.receiveShadow = false;
      this.frustumCulled = true;
    }
    add(...items) {
      for (const item of items) {
        if (!item) continue;
        if (item.parent && item.parent !== this) {
          item.parent.remove(item);
        }
        item.parent = this;
        if (!this.children.includes(item)) {
          this.children.push(item);
        }
      }
      return this;
    }
    remove(item) {
      this.children = this.children.filter((c) => c !== item);
      if (item && item.parent === this) item.parent = null;
      return this;
    }
    clear() {
      for (const c of this.children) {
        if (c) c.parent = null;
      }
      this.children = [];
    }
    traverse(cb) {
      cb(this);
      for (const c of this.children) {
        c?.traverse?.(cb);
      }
    }
    updateMatrix() {
      this.matrix.compose(this.position, this.quaternion, this.scale);
    }
    updateMatrixWorld() {}
    lookAt() {}
  }
  Object3D.DEFAULT_UP = new Vector3(0, 1, 0);

  class Group extends Object3D {
    constructor() {
      super();
      this.isGroup = true;
    }
  }
  class Scene extends Object3D {
    constructor() {
      super();
      this.isScene = true;
      this.fog = null;
      this.background = null;
    }
  }
  class Mesh extends Object3D {
    constructor(geometry, material) {
      super();
      this.isMesh = true;
      this.geometry = geometry;
      this.material = material;
    }
  }
  class InstancedMesh extends Mesh {
    constructor(geometry, material, count = 0) {
      super(geometry, material);
      this.isInstancedMesh = true;
      this.count = count;
      this.instanceMatrix = new BufferAttribute(new Float32Array(count * 16), 16);
      this.instanceColor = null;
    }
    setMatrixAt(idx, mat) {
      if (mat?.elements && idx >= 0 && idx < this.count) {
        this.instanceMatrix.array.set(mat.elements, idx * 16);
      }
    }
    setColorAt(idx, col) {
      if (!this.instanceColor) {
        this.instanceColor = new BufferAttribute(new Float32Array(this.count * 3), 3);
      }
      if (idx >= 0 && idx < this.count && col) {
        this.instanceColor.array[idx * 3] = 1;
        this.instanceColor.array[idx * 3 + 1] = 1;
        this.instanceColor.array[idx * 3 + 2] = 1;
      }
    }
    computeBoundingBox() {
      this.boundingBox = new Box3();
    }
    computeBoundingSphere() {
      this.boundingSphere = new Sphere();
    }
    dispose() {}
  }
  class Points extends Object3D {
    constructor(geometry, material) {
      super();
      this.isPoints = true;
      this.geometry = geometry;
      this.material = material;
    }
  }
  class Line extends Object3D {
    constructor(geometry, material) {
      super();
      this.isLine = true;
      this.geometry = geometry;
      this.material = material;
    }
  }
  class Light extends Object3D {
    constructor(color = 0xffffff, intensity = 1) {
      super();
      this.isLight = true;
      this.color = new Color(color);
      this.intensity = intensity;
    }
    dispose() {}
  }

  class DataTexture {
    constructor(data, width, height) {
      this.data = data;
      this.width = width;
      this.height = height;
      this.isDataTexture = true;
      this.isTexture = true;
      this.repeat = new Vector2(1, 1);
      this.offset = new Vector2(0, 0);
      this.userData = {};
      this.needsUpdate = false;
    }
    dispose() {}
  }

  class FogExp2 {
    constructor(color, density = 0.05) {
      this.isFogExp2 = true;
      this.color = new Color(color);
      this.density = density;
    }
  }

  class Shape {
    moveTo() {}
    lineTo() {}
    quadraticCurveTo() {}
    bezierCurveTo() {}
    absarc() {}
    absellipse() {}
    closePath() {}
  }

  class CurvePath {
    add() {}
  }

  class QuadraticBezierCurve3 {
    constructor(v0, v1, v2) {
      this.v0 = v0;
      this.v1 = v1;
      this.v2 = v2;
    }
    getPoint(t, target = new Vector3()) {
      const omt = 1 - t;
      return target.set(
        omt * omt * this.v0.x + 2 * omt * t * this.v1.x + t * t * this.v2.x,
        omt * omt * this.v0.y + 2 * omt * t * this.v1.y + t * t * this.v2.y,
        omt * omt * this.v0.z + 2 * omt * t * this.v1.z + t * t * this.v2.z
      );
    }
    getTangent(_t, target = new Vector3()) {
      return target.set(0, 1, 0);
    }
  }

  class CatmullRomCurve3 {
    constructor(pts = []) {
      this.points = pts;
    }
    getPoint(t, target = new Vector3()) {
      const p0 = this.points[0] || new Vector3();
      const p1 = this.points[this.points.length - 1] || p0;
      return target.set(
        p0.x + (p1.x - p0.x) * t,
        p0.y + (p1.y - p0.y) * t,
        p0.z + (p1.z - p0.z) * t
      );
    }
    getTangent(_t, target = new Vector3()) {
      return target.set(0, 1, 0);
    }
  }

  const makeGeoClass = () =>
    class MockGeo extends BufferGeometry {
      constructor() {
        super();
        const base = createPrimitiveGeo(24);
        this.attributes = base.attributes;
        this.index = base.index;
      }
    };

  return {
    DoubleSide: 2,
    FrontSide: 0,
    BackSide: 1,
    SRGBColorSpace: 'srgb',
    LinearSRGBColorSpace: 'linear-srgb',
    NoColorSpace: '',
    LinearFilter: 1006,
    LinearMipmapLinearFilter: 1008,
    NearestFilter: 1003,
    RGBAFormat: 1023,
    UnsignedByteType: 1009,
    RepeatWrapping: 1000,
    ClampToEdgeWrapping: 1001,
    AdditiveBlending: 2,
    NormalBlending: 1,
    DynamicDrawUsage: 35048,
    StaticDrawUsage: 35044,
    Vector2,
    Vector3,
    Quaternion,
    Euler,
    Matrix3,
    Matrix4,
    Color,
    Box3,
    Sphere,
    BufferAttribute,
    Float32BufferAttribute: class Float32BufferAttribute extends BufferAttribute {
      constructor(arr, itemSize) {
        super(arr instanceof Float32Array ? arr : new Float32Array(arr), itemSize);
      }
    },
    Uint16BufferAttribute: class Uint16BufferAttribute extends BufferAttribute {
      constructor(arr, itemSize) {
        super(arr instanceof Uint16Array ? arr : new Uint16Array(arr), itemSize);
      }
    },
    BufferGeometry,
    BoxGeometry: makeGeoClass(),
    PlaneGeometry: makeGeoClass(),
    CylinderGeometry: makeGeoClass(),
    SphereGeometry: makeGeoClass(),
    TorusGeometry: makeGeoClass(),
    TorusKnotGeometry: makeGeoClass(),
    ConeGeometry: makeGeoClass(),
    OctahedronGeometry: makeGeoClass(),
    DodecahedronGeometry: makeGeoClass(),
    IcosahedronGeometry: makeGeoClass(),
    TetrahedronGeometry: makeGeoClass(),
    CircleGeometry: makeGeoClass(),
    RingGeometry: makeGeoClass(),
    CapsuleGeometry: makeGeoClass(),
    ExtrudeGeometry: makeGeoClass(),
    TubeGeometry: makeGeoClass(),
    Shape,
    CurvePath,
    QuadraticBezierCurve3,
    CatmullRomCurve3,
    Material,
    MeshStandardMaterial,
    MeshLambertMaterial,
    MeshBasicMaterial,
    PointsMaterial,
    LineBasicMaterial,
    ShaderMaterial,
    Object3D,
    Group,
    Scene,
    Mesh,
    InstancedMesh,
    Points,
    Line,
    Light,
    AmbientLight: class AmbientLight extends Light {},
    HemisphereLight: class HemisphereLight extends Light {
      constructor(sky, ground, intensity) {
        super(sky, intensity);
        this.groundColor = new Color(ground);
      }
    },
    DirectionalLight: class DirectionalLight extends Light {
      constructor(c, i) {
        super(c, i);
        this.target = new Object3D();
      }
    },
    PointLight: class PointLight extends Light {
      constructor(c, i = 1, d = 0, dec = 2) {
        super(c, i);
        this.distance = d;
        this.decay = dec;
      }
    },
    DataTexture,
    FogExp2,
  };
});

const THREE = require('three');

const {
  buildCeilingLights,
  disposeCeilingLightPools,
  disposeCeilingLights,
  getCeilingLightPoolStats,
  stepCeilingLights,
  syncCeilingLightsQuality,
} = require('../../src/game/three/buildCeilingLights');
const {
  applyEnvironmentConfig,
  buildEnvironment,
  disposeEnvironment,
  stepSpiritLanternLighting,
} = require('../../src/game/three/buildEnvironment');
const {
  buildWaterTankDecoys,
  disposeHazardDecoys,
  stepWaterTankDecoys,
} = require('../../src/game/three/buildHazardDecoys');
const {
  buildCollectibleItemMesh,
  buildKeycardMesh,
  disposeCollectiblePools,
  syncCollectibleObjectQuality,
} = require('../../src/game/three/buildCollectibles');
const {
  buildEnemy,
  disposeEnemyPools,
} = require('../../src/game/three/buildEnemy');
const { disposeAllSharedPools } = require('../../src/game/three/sharedResources');
const { findCollisionAwarePath } = require('../../src/game/generation/pathfinder');
const { CELL_TYPES } = require('../../src/game/generation/mazeConfig');
const { COLLECTIBLE_TYPES } = require('../../src/game/mechanics/collectiblesConfig');
const { gridToWorld } = require('../../src/game/world/worldCoords');

const ROOT = path.resolve(__dirname, '../..');

function createTestMaze(rows = 9, cols = 9) {
  const grid = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => {
      if (r === 0 || c === 0 || r === rows - 1 || c === cols - 1) {
        return CELL_TYPES.WALL;
      }
      if (r % 2 === 0 && c % 2 === 0) {
        return CELL_TYPES.WALL;
      }
      return CELL_TYPES.PATH;
    })
  );
  return {
    seed: 4242,
    level: 1,
    rows,
    cols,
    grid,
    start: { row: 1, col: 1 },
    exit: { row: rows - 2, col: cols - 2 },
    environmentalProps: [],
    propColliders: [],
    hazardDecoys: null,
  };
}

function readSource(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Prompt 3 — LOW Scene & Gameplay Performance Optimizations', () => {
  afterEach(() => {
    disposeCeilingLightPools();
    disposeCollectiblePools();
    disposeEnemyPools();
    disposeAllSharedPools();
    jest.restoreAllMocks();
  });

  test('buildCeilingLights omits halo assets and unused PointLights on LOW and lazily allocates them on upgrade', () => {
    const maze = createTestMaze(11, 11);
    const lowLights = buildCeilingLights(maze, { qualityPreset: 'performance' });

    expect(lowLights).toBeTruthy();
    expect(lowLights.userData.pointLightPool).toEqual([]);
    expect(lowLights.userData.activeLightBudget).toBe(0);
    expect(lowLights.userData.haloNode).toBeNull();
    expect(lowLights.userData.haloMat).toBeNull();

    const poolStatsLow = getCeilingLightPoolStats();
    expect(poolStatsLow.textures).toBe(0);

    // First step paints initial state; second steady-state step should early-return without dirtying diffusers
    stepCeilingLights(lowLights, 0, {
      qualityPreset: 'performance',
      reducedMotion: false,
      highContrast: false,
      suppressOutages: true,
    });
    expect(lowLights.userData.lastPaintState).toEqual({
      effectivePowerLevel: 1,
      highContrast: false,
      allowAnim: false,
      allowHalos: false,
      lightBudget: 0,
    });
    const fixtures = lowLights.userData.fixtures;
    const sampleWorking = fixtures.find((f) => f.condition === 'working');
    if (sampleWorking) {
      sampleWorking.currentFactor = -999; // Sentinel: skipped when steady-state fast path runs
    }
    stepCeilingLights(lowLights, 1.0, {
      qualityPreset: 'performance',
      reducedMotion: false,
      highContrast: false,
      suppressOutages: true,
    });
    if (sampleWorking) {
      expect(sampleWorking.currentFactor).toBe(-999);
    }

    // Live upgrade to balanced creates the 1 budgeted PointLight & halo assets lazily
    syncCeilingLightsQuality(lowLights, 'balanced');
    expect(lowLights.userData.activeLightBudget).toBe(1);
    expect(lowLights.userData.pointLightPool.length).toBe(1);
    expect(lowLights.userData.pointLightPool[0].visible).toBe(true);
    expect(lowLights.userData.haloNode).toBeTruthy();
    expect(lowLights.userData.haloNode.visible).toBe(true);
    expect(getCeilingLightPoolStats().textures).toBe(1);

    // Upgrade to high brings pool to 2 budgeted PointLights
    syncCeilingLightsQuality(lowLights, 'high');
    expect(lowLights.userData.activeLightBudget).toBe(2);
    expect(lowLights.userData.pointLightPool.length).toBe(2);

    disposeCeilingLights(lowLights);
  });

  test('buildEnvironment omits plinth and dust motes on LOW, preserves light invariants, and fast-paths steady state', () => {
    const maze = createTestMaze(9, 9);
    const scene = new THREE.Scene();
    const envLow = buildEnvironment(maze, {
      renderConfig: { presetId: 'performance' },
    });
    applyEnvironmentConfig(envLow, scene, { presetId: 'performance' });

    expect(envLow.userData.plinthMesh).toBeNull();
    expect(envLow.userData.dustPoints).toBeNull();
    expect(envLow.userData.lights.spiritLanternLight.visible).toBe(true);
    expect(envLow.userData.lights.spiritLanternLight.intensity).toBe(0);
    expect(envLow.userData.lights.fillLight.visible).toBe(false);

    // First step marks steady state; forcing lantern hidden must still restore visibility
    stepSpiritLanternLighting(envLow, scene, { active: false, dt: 0.016 });
    expect(envLow.userData._lightingSteadyState).toBe(true);

    const baseAmbient = envLow.userData.lights.ambientLight.intensity;
    envLow.userData.lights.ambientLight.intensity = 123; // Sentinel: skipped when steady-state active
    envLow.userData.lights.spiritLanternLight.visible = false;
    stepSpiritLanternLighting(envLow, scene, { active: false, dt: 0.016 });
    expect(envLow.userData.lights.spiritLanternLight.visible).toBe(true);
    expect(envLow.userData.lights.ambientLight.intensity).toBe(123);

    // Reset and verify active lantern exits steady state and illuminates
    envLow.userData.lights.ambientLight.intensity = baseAmbient;
    stepSpiritLanternLighting(envLow, scene, {
      active: true,
      dt: 0.2,
      playerPosition: { x: 1, y: 0, z: 2 },
    });
    expect(envLow.userData._lightingSteadyState).toBe(false);
    expect(envLow.userData.lights.spiritLanternLight.intensity).toBeGreaterThan(0);

    // Live upgrade to high lazily constructs plinthMesh, dustPoints, and enables fillLight
    applyEnvironmentConfig(envLow, scene, {
      presetId: 'high',
      environment: { particlesEnabled: true, maxParticles: 60 },
    });
    expect(envLow.userData.plinthMesh).toBeTruthy();
    expect(envLow.userData.plinthMesh.visible).toBe(true);
    expect(envLow.userData.dustPoints).toBeTruthy();
    expect(envLow.userData.lights.fillLight.visible).toBe(true);

    disposeEnvironment(envLow, scene);
  });

  test('buildWaterTankDecoys skips condensation drip pool on LOW and stepWaterTankDecoys honors preset gating', () => {
    const maze = createTestMaze(9, 9);
    const decoys = [
      {
        row: 1,
        col: 2,
        tankYaw: 0,
        mountType: 'ceiling_wall_brace',
      },
    ];

    const lowGroup = buildWaterTankDecoys(maze, decoys, {
      qualityPreset: 'performance',
    });
    expect(lowGroup).toBeTruthy();
    expect(lowGroup.userData.decoyDripsInst).toBeNull();
    expect(
      stepWaterTankDecoys(lowGroup, 1.0, { qualityPreset: 'performance' })
    ).toBe(false);

    const balGroup = buildWaterTankDecoys(maze, decoys, {
      qualityPreset: 'balanced',
    });
    expect(balGroup.userData.decoyDripsInst).toBeTruthy();
    expect(
      stepWaterTankDecoys(balGroup, 1.0, { qualityPreset: 'performance' })
    ).toBe(true);
    expect(balGroup.userData.decoyDripsInst.visible).toBe(false);
    expect(
      stepWaterTankDecoys(balGroup, 2.0, { qualityPreset: 'performance' })
    ).toBe(false);

    disposeHazardDecoys(lowGroup);
    disposeHazardDecoys(balGroup);
  });

  test('buildCollectibles and buildEnemy create MeshLambertMaterial directly on LOW without throwaway MeshStandardMaterial allocations', () => {
    globalThis.__testStdMatAllocCount = 0;

    const itemMesh = buildCollectibleItemMesh(
      { id: 'c1', type: COLLECTIBLE_TYPES.HEALTH_CAPSULE, row: 1, col: 1 },
      { qualityPreset: 'performance' }
    );
    const keycardMesh = buildKeycardMesh(
      { id: 'k1', row: 1, col: 2 },
      { qualityPreset: 'performance' }
    );
    const enemyMesh = buildEnemy({ type: 'stalker', qualityPreset: 'performance' });

    expect(globalThis.__testStdMatAllocCount).toBe(0);

    let lambertCount = 0;
    const countLambert = (obj) => {
      obj.traverse((node) => {
        if (node.isMesh && node.material?.isMeshLambertMaterial) {
          lambertCount += 1;
        }
      });
    };
    countLambert(itemMesh);
    countLambert(keycardMesh);
    countLambert(enemyMesh);
    expect(lambertCount).toBeGreaterThan(0);

    // Live upgrade from LOW -> HIGH lazily creates MeshStandardMaterial peers
    syncCollectibleObjectQuality(itemMesh, 'high');
    let upgradedStandard = 0;
    itemMesh.traverse((node) => {
      if (node.isMesh && node.material?.isMeshStandardMaterial) {
        upgradedStandard += 1;
      }
    });
    expect(upgradedStandard).toBeGreaterThan(0);
    expect(globalThis.__testStdMatAllocCount).toBeGreaterThan(0);
  });

  test('findCollisionAwarePath enforces bounded expansion defaults and allowFullFallback: false', () => {
    const maze = createTestMaze(11, 11);
    const start = gridToWorld(1, 1, maze);
    const end = gridToWorld(9, 9, maze);

    const res = findCollisionAwarePath(maze, start, end, {
      clearanceRadius: 0.5,
      physicalRadius: 0.45,
    });
    expect(res.found).toBe(true);
    expect(res.waypoints.length).toBeGreaterThan(0);
    expect(res.expandedCount).toBeLessThanOrEqual(8000);

    // Unreachable cell inside a disconnected scoped corridor must NOT fall back when allowFullFallback === false
    const scopedFail = findCollisionAwarePath(maze, start, end, {
      clearanceRadius: 0.5,
      physicalRadius: 0.45,
      corridorCells: [{ row: 1, col: 1 }],
      allowFullFallback: false,
      maxExpansionsScoped: 500,
    });
    expect(scopedFail.found).toBe(false);
    expect(scopedFail.usedFullSearch).toBe(false);
    expect(scopedFail.expandedCount).toBeLessThanOrEqual(500);
  });

  test('source contracts preserve BALANCED/HIGH behavior and enforce LOW/runtime optimizations', () => {
    const detSrc = readSource('src/game/three/buildStructuralDeterioration.js');
    expect(detSrc).toMatch(/performance:\s*0\.34/);
    expect(detSrc).toMatch(/balanced:\s*0\.82/);
    expect(detSrc).toMatch(/high:\s*1\.0/);

    const propsSrc = readSource('src/game/three/buildEnvironmentalProps.js');
    expect(propsSrc).toMatch(/instanced\.receiveShadow\s*=\s*shadowsAllowed;/);
    expect(propsSrc).toMatch(/node\.receiveShadow\s*=\s*shadowsAllowed;/);

    const sceneSrc = readSource('src/game/three/buildMazeScene.js');
    expect(sceneSrc).toMatch(/activeQualityPreset\s*!==\s*'performance'/);
    expect(sceneSrc).toMatch(/hazardDecoysStepOptions\.qualityPreset\s*=\s*qualityPreset;/);

    const pathSrc = readSource('src/game/generation/pathfinder.js');
    expect(pathSrc).toMatch(/:\s*15000;/);
    expect(pathSrc).toMatch(/:\s*35000;/);

    const agentSrc = readSource('src/game/three/EnemyAgent.js');
    expect(agentSrc).toMatch(/maxDetourSearchesPerRepath\s*=\s*this\._isPerformancePreset\(\)\s*\?\s*2\s*:\s*Infinity;/);
    expect(agentSrc).toMatch(/prevStuckTimer\s*<\s*0\.5\s*&&\s*this\._stuckTimer\s*>=\s*0\.5/);
    expect(agentSrc).toMatch(/!this\._reducedMotion/);

    const sessionSrc = readSource('src/game/three/NativeSceneSession.js');
    expect(sessionSrc).toMatch(/rubbleNeedsHandSync\s*\|\|\s*pipesNeedsHandSync/);
  });
});
