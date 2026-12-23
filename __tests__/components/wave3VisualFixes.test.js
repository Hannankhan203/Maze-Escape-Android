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
  }
  class Color {
    constructor(v = 0xffffff) {
      this.v = v;
    }
    setHex(v) {
      this.v = v;
      return this;
    }
    copy(c) {
      this.v = c.v;
      return this;
    }
    lerp() {
      return this;
    }
  }
  class Object3D {
    constructor() {
      this.name = '';
      this.visible = true;
      this.position = new Vector3();
      this.rotation = { x: 0, y: 0, z: 0, order: 'XYZ' };
      this.children = [];
      this.userData = {};
    }
    add(...items) {
      this.children.push(...items);
      return this;
    }
    traverse(cb) {
      cb(this);
      this.children.forEach((c) => c?.traverse?.(cb));
    }
  }
  class Light extends Object3D {
    constructor(color = 0xffffff, intensity = 1) {
      super();
      this.color = new Color(color);
      this.intensity = intensity;
    }
    dispose() {}
  }
  return {
    SRGBColorSpace: 'srgb',
    LinearFilter: 1006,
    RGBAFormat: 1023,
    ClampToEdgeWrapping: 1001,
    Vector3,
    Color,
    Matrix4: class Matrix4 {},
    Quaternion: class Quaternion {},
    Object3D,
    Group: class Group extends Object3D {},
    BoxGeometry: class BoxGeometry { dispose() {} },
    PlaneGeometry: class PlaneGeometry { rotateX() {} dispose() {} },
    DataTexture: class DataTexture { constructor() { this.needsUpdate = false; } dispose() {} },
    Mesh: class Mesh extends Object3D {
      constructor(geometry, material) {
        super();
        this.geometry = geometry;
        this.material = material;
      }
    },
    MeshStandardMaterial: class MeshStandardMaterial {
      constructor(p = {}) {
        Object.assign(this, p);
        this.color = new Color(p.color ?? 0xffffff);
        this.emissive = new Color(p.emissive ?? 0x000000);
      }
      dispose() {}
    },
    PointLight: class PointLight extends Light {
      constructor(c, i = 1, d = 0, dec = 2) {
        super(c, i);
        this.distance = d;
        this.decay = dec;
      }
    },
  };
});

const THREE = require('three');

const mockUseWindowDimensions = jest.fn(() => ({ width: 800, height: 400 }));

const mockKeyboardMetrics = {
  windowWidth: 800,
  windowHeight: 400,
  stableWidth: 860,
  stableHeight: 420,
  keyboardHeight: 0,
  isKeyboardVisible: false,
  additionalBottomInset: 0,
};

jest.mock('react-native', () => {
  const React = require('react');

  class MockAnimatedValue {
    constructor(v) {
      this._value = v;
    }
    setValue(v) {
      this._value = v;
    }
    stopAnimation() {}
    interpolate({ inputRange, outputRange }) {
      return outputRange?.[0] ?? 0;
    }
  }

  const createAnimHandle = () => ({
    start: (cb) => cb?.({ finished: true }),
    stop: jest.fn(),
  });

  const createHost = (name) => {
    const Comp = React.forwardRef((props, ref) =>
      React.createElement(name, { ...props, ref }, props.children)
    );
    Comp.displayName = name;
    return Comp;
  };

  return {
    Animated: {
      Value: MockAnimatedValue,
      View: createHost('Animated.View'),
      Text: createHost('Animated.Text'),
      timing: jest.fn(() => createAnimHandle()),
      sequence: jest.fn(() => createAnimHandle()),
      parallel: jest.fn(() => createAnimHandle()),
      loop: jest.fn(() => createAnimHandle()),
    },
    BackHandler: {
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    Easing: {
      bezier: () => (t) => t,
      ease: (t) => t,
      quad: (t) => t,
      cubic: (t) => t,
      linear: (t) => t,
      out: (fn) => fn,
      inOut: (fn) => fn,
    },
    Image: createHost('Image'),
    Platform: {
      OS: 'android',
      select: (obj) => obj.android ?? obj.default,
    },
    Pressable: createHost('Pressable'),
    ScrollView: createHost('ScrollView'),
    StyleSheet: {
      create: (styles) => styles,
      flatten: (style) =>
        Array.isArray(style)
          ? Object.assign({}, ...style.filter(Boolean))
          : style || {},
      absoluteFill: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
      },
      absoluteFillObject: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
      },
    },
    Text: createHost('Text'),
    View: createHost('View'),
    useWindowDimensions: mockUseWindowDimensions,
  };
});

jest.mock('expo-linear-gradient', () => ({
  LinearGradient: (props) => {
    const React = require('react');
    return React.createElement('LinearGradient', props, props.children);
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 20, bottom: 24, left: 16, right: 18 }),
}));

jest.mock('../../src/hooks/useKeyboardMetrics', () => ({
  useKeyboardMetrics: () => mockKeyboardMetrics,
}));

jest.mock('../../src/context/useAuth', () => ({
  useAuth: () => ({
    email: 'operator@abyss.local',
    isGuest: true,
    isLocalGuest: false,
    isAuthenticated: true,
    isConfigured: true,
    isLoading: false,
    isSubmitting: false,
    authError: null,
    clearError: jest.fn(),
  }),
}));

jest.mock('../../src/theme/tokens', () => {
  const actual = jest.requireActual('../../src/theme/tokens');
  return {
    ...actual,
    getStartScreenBackgroundAsset: () => ({ uri: 'mock://start-bg' }),
  };
});

const {
  CEILING_LIGHT_CONFIG,
  CEILING_POWER_OUTAGE_PHASES,
  resolveOverheadPointLightBudget,
  stepCeilingLights,
  syncCeilingLightsQuality,
} = require('../../src/game/three/buildCeilingLights');
const { updateEnemyVisualState } = require('../../src/game/three/buildEnemy');
const {
  LevelCompleteModal,
  ToastOverlay,
} = require('../../src/components/game/CollectiblesHudOverlay');
const StartTransitionOverlay =
  require('../../src/components/game/StartTransitionOverlay').default;
const ElevatorTransitionOverlay =
  require('../../src/components/game/ElevatorTransitionOverlay').default;
const AbilitiesContent =
  require('../../src/components/game/AbilitiesContent').default;
const AccountStatusBar =
  require('../../src/components/auth/AccountStatusBar').default;
const FlashlightIndicator =
  require('../../src/components/game/FlashlightIndicator').default;
const StaminaIndicator =
  require('../../src/components/game/StaminaIndicator').default;

function findElements(node, predicate, acc = []) {
  if (!node) return acc;
  if (Array.isArray(node)) {
    for (const item of node) findElements(item, predicate, acc);
    return acc;
  }
  if (typeof node === 'object') {
    if (predicate(node)) acc.push(node);
    if (node.props?.children) {
      findElements(node.props.children, predicate, acc);
    }
  }
  return acc;
}

function renderWithHooks(Component, props = {}) {
  const React = require('react');
  const internals =
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const states = [];
  const refs = [];
  let stateCursor = 0;
  let refCursor = 0;

  const Target = Component?.$$typeof ? Component.type : Component;
  const prevDispatcher = internals.H;
  internals.H = {
    useState: (initial) => {
      const idx = stateCursor++;
      if (!(idx in states)) {
        states[idx] = typeof initial === 'function' ? initial() : initial;
      }
      return [
        states[idx],
        (next) => {
          states[idx] = typeof next === 'function' ? next(states[idx]) : next;
        },
      ];
    },
    useReducer: (reducer, initial) => [initial, () => {}],
    useRef: (initial) => {
      const idx = refCursor++;
      if (!(idx in refs)) refs[idx] = { current: initial };
      return refs[idx];
    },
    useEffect: () => {},
    useLayoutEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (factory) => factory(),
    useContext: () => ({}),
    useImperativeHandle: () => {},
    useDebugValue: () => {},
  };

  try {
    return Target(props);
  } finally {
    internals.H = prevDispatcher;
  }
}

function createCeilingLightsHarness(presetId) {
  const budget = resolveOverheadPointLightBudget(presetId);
  const pointLightPool = [];
  for (let i = 0; i < CEILING_LIGHT_CONFIG.maxPoolPointLights; i += 1) {
    const pl = new THREE.PointLight(0xc8e1ff, 0, 14.5, 1.75);
    pl.visible = i < budget;
    pointLightPool.push(pl);
  }

  const group = new THREE.Group();
  group.userData = {
    isCeilingLights: true,
    qualityPreset: presetId,
    activeLightBudget: budget,
    pointLightPool,
    fixtures: [
      {
        x: 0,
        z: 0,
        lightY: 3.1,
        condition: 'working',
        flickerRate: 1,
        flickerStyle: 'sag',
        phase: 0,
        baseIntensity: 1,
        baseColor: new THREE.Color(0xcbe4ff),
        currentFactor: 1,
        diffuserBindings: [],
        haloBinding: null,
      },
    ],
    outageState: {
      phase: CEILING_POWER_OUTAGE_PHASES.NORMAL,
      phaseElapsed: 0,
      phaseDuration: 30,
      powerLevel: 1,
      lastElapsedSec: null,
      rng: () => 0.5,
      cycleCount: 0,
    },
    scratch: {
      color: new THREE.Color(),
      amberColor: new THREE.Color(0xd9a86c),
      burnedColor: new THREE.Color(0x1d2633),
      matrix: new THREE.Matrix4(),
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      scale: new THREE.Vector3(),
      topIndices: new Int32Array(CEILING_LIGHT_CONFIG.maxPoolPointLights),
      topDistSq: new Float64Array(CEILING_LIGHT_CONFIG.maxPoolPointLights),
      dirtyDiffuserMeshes: new Set(),
      dirtyHaloMeshes: new Set(),
    },
  };
  return group;
}

describe('Prompt 13 Wave 3 Visual Fixes', () => {
  beforeEach(() => {
    mockUseWindowDimensions.mockClear();
  });

  test('VIS-008: ceiling PointLight pool and enemy sensorLight dim via intensity=0 without runtime .visible toggles', () => {
    for (const presetId of ['performance', 'balanced', 'high']) {
      const budget = resolveOverheadPointLightBudget(presetId);
      const group = createCeilingLightsHarness(presetId);
      const pool = group.userData.pointLightPool;
      const writes = pool.map(() => []);

      pool.forEach((pl, idx) => {
        let backing = pl.visible;
        Object.defineProperty(pl, 'visible', {
          configurable: true,
          get: () => backing,
          set: (next) => {
            backing = Boolean(next);
            writes[idx].push(backing);
          },
        });
      });

      // Normal step near working fixture
      stepCeilingLights(group, 1.0, {
        qualityPreset: presetId,
        focusWorldPos: { x: 0, y: 0, z: 0 },
      });
      // Out of range step
      stepCeilingLights(group, 2.0, {
        qualityPreset: presetId,
        focusWorldPos: { x: 999, y: 0, z: 999 },
      });
      expect(pool[0].intensity).toBe(0);
      // Outage step
      group.userData.outageState.phase = CEILING_POWER_OUTAGE_PHASES.OUTAGE;
      group.userData.outageState.powerLevel = 0;
      stepCeilingLights(group, 2.2, {
        qualityPreset: presetId,
        focusWorldPos: { x: 0, y: 0, z: 0 },
      });
      expect(pool[0].intensity).toBe(0);
      // Recovery step
      group.userData.outageState.phase = CEILING_POWER_OUTAGE_PHASES.NORMAL;
      group.userData.outageState.powerLevel = 1;
      stepCeilingLights(group, 2.4, {
        qualityPreset: presetId,
        focusWorldPos: { x: 0, y: 0, z: 0 },
      });

      for (let i = 0; i < pool.length; i += 1) {
        expect(pool[i].visible).toBe(i < budget);
        expect(new Set(writes[i]).size).toBeLessThanOrEqual(1);
      }

      syncCeilingLightsQuality(group, 'high');
      expect(pool[0].visible).toBe(true);
      expect(pool[1].visible).toBe(true);
      syncCeilingLightsQuality(group, 'performance');
      expect(pool[0].visible).toBe(false);
      expect(pool[0].intensity).toBe(0);
    }

    // Enemy sensorLight stays visible=true and dims intensity=0 when stunned
    const sensorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 1,
    });
    const sensorLight = new THREE.PointLight(0xffffff, 1.5, 7.5, 2);
    const enemyGroup = new THREE.Group();
    enemyGroup.userData = {
      sensorLightEnabled: true,
      typePalette: {
        sensorNormal: 0x38bdf8,
        sensorAlert: 0xfb7185,
        sensorStun: 0x64748b,
        particleOpacity: 0.7,
      },
      lightConfig: { intensity: 1.5 },
      rig: {
        sensorMesh: new THREE.Mesh(new THREE.BoxGeometry(), sensorMat),
        sensorLight,
      },
    };
    const lightWrites = [];
    let lightVis = sensorLight.visible;
    Object.defineProperty(sensorLight, 'visible', {
      configurable: true,
      get: () => lightVis,
      set: (v) => {
        lightVis = Boolean(v);
        lightWrites.push(lightVis);
      },
    });

    updateEnemyVisualState(enemyGroup, 'chase', { incapacitated: false });
    expect(sensorLight.visible).toBe(true);
    expect(sensorLight.intensity).toBeGreaterThan(0);

    updateEnemyVisualState(enemyGroup, 'incapacitated', { incapacitated: true });
    expect(sensorLight.visible).toBe(true);
    expect(sensorLight.intensity).toBe(0);
    expect(lightWrites).not.toContain(false);

    // buildMazeScene flarePointLight contract check
    const mazeSceneSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/game/three/buildMazeScene.js'),
      'utf8'
    );
    expect(mazeSceneSrc).toMatch(/flarePointLight\.visible\s*=\s*\(activeConfig\?\.environment\?\.maxDynamicLights/);
    expect(mazeSceneSrc).toMatch(/flarePointLight\.intensity\s*=\s*0;/);
  });

  test('VIS-011: LevelCompleteModal matches GameOverModal safe-area, accessibility, and scroll parity', () => {
    const { StyleSheet } = require('react-native');
    const tree = renderWithHooks(LevelCompleteModal, {
      visible: true,
      summary: {
        level: 2,
        stars: 3,
        baseScore: 1000,
        timeBonus: 250,
        healthBonus: 150,
        keysCollected: 3,
        totalKeys: 3,
        keycardBonus: 300,
        shardsCollected: 4,
        totalShards: 5,
        shardBonus: 400,
        collectibleBonus: 100,
        score: 2200,
        cumulativeScore: 4200,
        completionTimeMs: 42300,
      },
      onAdvanceLevel: jest.fn(),
      onReplayLevel: jest.fn(),
      onMainMenu: jest.fn(),
    });

    expect(tree).toBeTruthy();
    expect(tree.props.testID).toBe('gameplay-level-complete-modal');
    expect(tree.props.collapsable).toBe(false);
    expect(tree.props.pointerEvents).toBe('auto');
    expect(tree.props.accessibilityViewIsModal).toBe(true);
    expect(tree.props.accessibilityLabel).toBe('Level Complete');

    const backdropStyle = StyleSheet.flatten(tree.props.style);
    expect(backdropStyle.zIndex).toBe(42);
    // Insets mocked as top: 20, bottom: 24, left: 16, right: 18 (+ SPACING[2] = 8)
    expect(backdropStyle.paddingTop).toBe(28);
    expect(backdropStyle.paddingBottom).toBe(32);
    expect(backdropStyle.paddingLeft).toBe(24);
    expect(backdropStyle.paddingRight).toBe(26);

    const scrollViews = findElements(
      tree,
      (n) => n.type === 'ScrollView' || n.type?.displayName === 'ScrollView'
    );
    expect(scrollViews).toHaveLength(1);
    expect(scrollViews[0].props.bounces).toBe(false);
    expect(scrollViews[0].props.overScrollMode).toBe('never');
  });

  test('VIS-012: ToastOverlay is decoupled from subtitles and dead legacy files are deleted', () => {
    const toastTree = renderWithHooks(ToastOverlay, {
      toasts: [{ id: 1, tone: 'info', message: 'Keycard acquired' }],
      topOffset: 80,
    });
    expect(toastTree.props.testID).toBe('gameplay-toast-stack');
    const subNodes = findElements(
      toastTree,
      (n) => n.props?.testID === 'gameplay-audio-subtitle'
    );
    expect(subNodes).toHaveLength(0);

    const deadPaths = [
      'src/components/game/PauseMenu.jsx',
      'src/components/sandbox/SandboxCollectiblesConfigSection.jsx',
      'src/components/sandbox/SandboxEnemyConfigSection.jsx',
      'src/components/sandbox/SandboxEnvironmentalObjectsSection.jsx',
      'src/components/sandbox/SandboxHazardsConfigSection.jsx',
      'src/components/sandbox/SandboxHidingSpotTestingSection.jsx',
    ];
    for (const rel of deadPaths) {
      expect(fs.existsSync(path.join(process.cwd(), rel))).toBe(false);
    }

    const gameplaySrc = fs.readFileSync(
      path.join(process.cwd(), 'src/screens/GameplayScreen.jsx'),
      'utf8'
    );
    expect(gameplaySrc).not.toContain('ToastAndSubtitleOverlay');
  });

  test('VIS-013: migrated overlays and compact UI components use useKeyboardMetrics instead of useWindowDimensions', () => {
    renderWithHooks(StartTransitionOverlay, { visible: true, isReady: false });
    renderWithHooks(ElevatorTransitionOverlay, {
      transitionState: { active: true, phase: 'traveling', transitionId: 1, fromLevel: 1, toLevel: 2 },
    });
    const abilitiesTree = renderWithHooks(AbilitiesContent, {
      inventory: {},
      activeEffects: {},
    });
    expect(abilitiesTree).toBeTruthy();

    renderWithHooks(AccountStatusBar, { placement: 'pause' });
    renderWithHooks(FlashlightIndicator, { visible: true, battery: 80 });
    renderWithHooks(StaminaIndicator, { visible: true, stamina: 90 });

    expect(mockUseWindowDimensions).not.toHaveBeenCalled();

    const diagnosticsSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/sandbox/SandboxDiagnosticsModal.jsx'),
      'utf8'
    );
    expect(diagnosticsSrc).not.toContain('useWindowDimensions');
    expect(diagnosticsSrc).toContain('useKeyboardMetrics');
  });
});
