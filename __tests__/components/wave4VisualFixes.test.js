import fs from 'fs';
import path from 'path';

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
  }
  class Object3D {
    constructor() {
      this.position = new Vector3();
      this.rotation = { x: 0, y: 0, z: 0, order: 'XYZ' };
      this.children = [];
      this.userData = {};
    }
    add(...items) {
      this.children.push(...items);
      return this;
    }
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
    Mesh: class Mesh extends Object3D {},
    MeshStandardMaterial: class MeshStandardMaterial { dispose() {} },
    PointLight: class PointLight extends Object3D { dispose() {} },
  };
});

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('expo-linear-gradient', () => ({
  LinearGradient: (props) => {
    const React = require('react');
    return React.createElement('LinearGradient', props, props.children);
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 12, bottom: 16, left: 16, right: 16 }),
}));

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
    interpolate({ outputRange }) {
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
    Keyboard: {
      addListener: jest.fn(() => ({ remove: jest.fn() })),
    },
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
    TextInput: createHost('TextInput'),
    View: createHost('View'),
    Easing: {
      bezier: () => (t) => t,
      ease: (t) => t,
      quad: (t) => t,
      cubic: (t) => t,
      linear: (t) => t,
      out: (fn) => fn,
      inOut: (fn) => fn,
    },
    useWindowDimensions: () => ({ width: 840, height: 412 }),
  };
});

jest.mock('../../src/hooks/useKeyboardMetrics', () => ({
  useKeyboardMetrics: () => ({
    windowWidth: 840,
    windowHeight: 412,
    stableWidth: 840,
    stableHeight: 412,
    keyboardHeight: 0,
    isKeyboardVisible: false,
    additionalBottomInset: 0,
  }),
}));

const mockAuthState = {
  email: 'operator@abyss.local',
  isGuest: true,
  isLocalGuest: false,
  isAuthenticated: true,
  hasActiveSession: true,
  isConfigured: true,
  isLoading: false,
  isSubmitting: false,
  authError: null,
  clearError: jest.fn(),
  openAuthModal: jest.fn(),
  closeAuthModal: jest.fn(),
};

jest.mock('../../src/context/useAuth', () => ({
  useAuth: () => mockAuthState,
}));

jest.mock('../../src/components/common/ModalPortal', () => ({
  useModalPortalStore: () => ({ getSnapshot: () => [] }),
}));

const {
  COLORS,
  FONT_WEIGHTS,
  RADII,
  TYPOGRAPHY,
} = require('../../src/theme/tokens');
const { StyleSheet } = require('react-native');
const AuthModal = require('../../src/components/auth/AuthModal').default;
const SandboxCategorySection =
  require('../../src/components/sandbox/SandboxCategorySection').default;
const {
  SandboxSwitchIndicator,
} = require('../../src/components/sandbox/SandboxCategorySection');
const {
  AudioSubtitlesOverlay,
} = require('../../src/components/game/AudioSubtitlesOverlay');
const {
  LevelCompleteModal,
  ToastOverlay,
} = require('../../src/components/game/CollectiblesHudOverlay');
const FlashlightIndicator =
  require('../../src/components/game/FlashlightIndicator').default;
const StaminaIndicator =
  require('../../src/components/game/StaminaIndicator').default;

function walkFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, acc);
    } else if (/\.(js|jsx)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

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

describe('Prompt 13 Wave 4 Visual Fixes — Typography, Semantic Tokens & Badge Radii', () => {
  test('VIS-014: tokens.js preserves legacy tokens while exposing extended semantic UI/HUD/ability colors', () => {
    expect(FONT_WEIGHTS.bold).toBe('700');
    expect(TYPOGRAPHY.sizes.xxs).toBe(11.2);
    expect(TYPOGRAPHY.sizes.xs).toBe(12);
    expect(COLORS.dangerLight).toBe('#F87171');
    expect(COLORS.playerSubtleBg).toBeTruthy();
    expect(COLORS.cyanSubtleBg).toBeTruthy();
    expect(COLORS.hudPanelBg).toBeTruthy();
    expect(COLORS.hudSurfaceDark).toBeTruthy();
    expect(COLORS.shardViolet).toBe('#A855F7');
    expect(COLORS.tealBright).toBe('#2DD4BF');
  });

  test('VIS-009 & VIS-010 & VIS-016: UI components and screens contain zero fontWeight/FONT_WEIGHTS, zero xxs tokens, and no accidental tiny UI typography or non-circular RADII.full', () => {
    const rootDir = path.join(__dirname, '../..');
    const uiFiles = [
      ...walkFiles(path.join(rootDir, 'src/components')),
      ...walkFiles(path.join(rootDir, 'src/screens')),
    ];
    expect(uiFiles.length).toBeGreaterThan(20);

    const allowedHudTinyFontFiles = new Set([
      'src/components/game/CollectiblesHudOverlay.jsx',
      'src/components/game/FlashlightIndicator.jsx',
      'src/components/game/Minimap3D.jsx',
      'src/components/game/StaminaIndicator.jsx',
      'src/screens/GameplayScreen.jsx',
    ]);
    const allowedCircularRadiiFullFiles = new Set([
      'src/components/auth/AccountStatusBar.jsx',
      'src/components/auth/AuthModal.jsx',
      'src/components/game/CenterCrosshair.jsx',
      'src/components/game/PauseScreen.jsx',
      'src/components/sandbox/SandboxCategorySection.jsx',
      'src/components/settings/SettingsView.jsx',
    ]);

    for (const fullPath of uiFiles) {
      const rel = path.relative(rootDir, fullPath).replace(/\\/g, '/');
      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split('\n');

      lines.forEach((line, idx) => {
        if (/fontWeight|FONT_WEIGHTS/.test(line)) {
          throw new Error(`Unexpected fontWeight/FONT_WEIGHTS in ${rel}:${idx + 1}`);
        }
        if (/TYPOGRAPHY\.sizes\.xxs/.test(line)) {
          throw new Error(`Unexpected TYPOGRAPHY.sizes.xxs in ${rel}:${idx + 1}`);
        }
        const fontSizeMatch = line.match(/fontSize:\s*([0-9]+(?:\.[0-9]+)?)/);
        if (fontSizeMatch && parseFloat(fontSizeMatch[1]) < 12) {
          expect(allowedHudTinyFontFiles.has(rel)).toBe(true);
        }
        if (/RADII\.full|9999/.test(line)) {
          expect(allowedCircularRadiiFullFiles.has(rel)).toBe(true);
        }
      });
    }
  });

  test('VIS-016 & VIS-010: AuthModal badge and SandboxCategorySection switch adopt industrial radii and >=12dp labels while preserving circular dots/radios', () => {
    const authWrapperTree = renderWithHooks(AuthModal, {
      isOpen: true,
      initialMode: 'profile',
    });
    const authTree =
      typeof authWrapperTree?.type === 'function'
        ? renderWithHooks(authWrapperTree.type, authWrapperTree.props)
        : authWrapperTree;
    const statusBadge = findElements(
      authTree,
      (n) => n.props?.testID === 'auth-profile-status-badge'
    )[0];
    expect(statusBadge).toBeTruthy();
    const badgeStyle = StyleSheet.flatten(statusBadge.props.style);
    expect(badgeStyle.borderRadius).toBe(RADII.xs);
    const badgeTexts = findElements(
      statusBadge,
      (n) => n.type === 'Text' || n.type?.displayName === 'Text'
    );
    expect(badgeTexts.length).toBeGreaterThan(0);
    expect(StyleSheet.flatten(badgeTexts[0].props.style).fontSize).toBeGreaterThanOrEqual(12);
    const badgeDots = findElements(
      statusBadge,
      (n) => n.type === 'View' || n.type?.displayName === 'View'
    );
    const dotNode = badgeDots.find((v) => v !== statusBadge);
    expect(dotNode).toBeTruthy();
    expect(StyleSheet.flatten(dotNode.props.style).borderRadius).toBe(RADII.full);

    const switchTree = renderWithHooks(SandboxSwitchIndicator, { checked: true });
    const trackStyle = StyleSheet.flatten(switchTree.props.style);
    expect(trackStyle.width).toBe(72);
    expect(trackStyle.height).toBe(32);
    expect(trackStyle.borderRadius).toBe(RADII.sm);

    const switchTexts = findElements(
      switchTree,
      (n) => n.type === 'Text' || n.type?.displayName === 'Text'
    );
    expect(switchTexts.length).toBe(1);
    expect(StyleSheet.flatten(switchTexts[0].props.style).fontSize).toBeGreaterThanOrEqual(12);

    const switchViews = findElements(
      switchTree.props.children,
      (n) => n.type === 'View' || n.type?.displayName === 'View'
    );
    expect(switchViews.length).toBe(1);
    const thumbStyle = StyleSheet.flatten(switchViews[0].props.style);
    expect(thumbStyle.borderRadius).toBe(RADII.xs);
    expect(thumbStyle.width).toBe(20);
    expect(thumbStyle.height).toBe(22);

    const sandboxTree = renderWithHooks(SandboxCategorySection, {
      categoryId: 'hazards',
    });
    expect(sandboxTree).toBeTruthy();
  });

  test('VIS-010: ToastOverlay, LevelCompleteModal, AudioSubtitlesOverlay, and compact HUD indicators render legible text scales', () => {
    const toastTree = renderWithHooks(ToastOverlay, {
      toasts: [{ id: 't-1', tone: 'info', message: 'Keycard acquired' }],
      topOffset: 80,
    });
    const toastText = findElements(
      toastTree,
      (n) => n.type === 'Text' || n.type?.displayName === 'Text'
    )[0];
    expect(StyleSheet.flatten(toastText.props.style).fontSize).toBeGreaterThanOrEqual(12);

    const completeTree = renderWithHooks(LevelCompleteModal, {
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
    const modalTexts = findElements(
      completeTree,
      (n) => n.type === 'Text' || n.type?.displayName === 'Text'
    );
    for (const node of modalTexts) {
      const flat = StyleSheet.flatten(node.props.style);
      if (flat?.fontSize !== undefined) {
        expect(flat.fontSize).toBeGreaterThanOrEqual(12);
      }
    }

    const flashlightTree = renderWithHooks(FlashlightIndicator, {
      visible: true,
      battery: 80,
    });
    const flashTexts = findElements(
      flashlightTree,
      (n) => n.type === 'Text' || n.type?.displayName === 'Text'
    );
    expect(flashTexts.length).toBeGreaterThan(0);
    for (const node of flashTexts) {
      expect(node.props.numberOfLines).toBe(1);
      const flat = StyleSheet.flatten(node.props.style);
      if (flat?.fontSize !== undefined) {
        expect(flat.fontSize).toBeGreaterThanOrEqual(10.5);
      }
    }

    const staminaTree = renderWithHooks(StaminaIndicator, {
      visible: true,
      stamina: 90,
    });
    const staminaTexts = findElements(
      staminaTree,
      (n) => n.type === 'Text' || n.type?.displayName === 'Text'
    );
    expect(staminaTexts.length).toBeGreaterThan(0);
    for (const node of staminaTexts) {
      expect(node.props.numberOfLines).toBe(1);
      const flat = StyleSheet.flatten(node.props.style);
      if (flat?.fontSize !== undefined) {
        expect(flat.fontSize).toBeGreaterThanOrEqual(10);
      }
    }

    const subtitlesSrc = fs.readFileSync(
      path.join(__dirname, '../../src/components/game/AudioSubtitlesOverlay.jsx'),
      'utf8'
    );
    expect(subtitlesSrc).toMatch(/itemText:\s*\{[^}]*fontSize:\s*12/);
    expect(typeof AudioSubtitlesOverlay).toBe('function');
  });
});
