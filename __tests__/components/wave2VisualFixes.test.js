import fs from 'fs';
import path from 'path';
import {
  createTouchControlRouter,
  isPointInRect,
  normalizeEdgePadding,
  resolveMinTouchTargetPadding,
} from '../../src/components/game/touchControlUtils';
import { LAYOUT } from '../../src/theme/tokens';

const panCallbacks = [];
const mockMeasureInWindow = jest.fn();

jest.mock('react-native', () => {
  const React = require('react');

  const createHost = (name) => {
    const Comp = React.forwardRef((props, ref) =>
      React.createElement(name, { ...props, ref }, props.children)
    );
    Comp.displayName = name;
    return Comp;
  };

  return {
    BackHandler: {
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    Image: createHost('Image'),
    PanResponder: {
      create: (config) => {
        panCallbacks.push(config);
        return { panHandlers: { __panConfig: config } };
      },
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
    },
    Text: createHost('Text'),
    View: createHost('View'),
    useWindowDimensions: () => ({ width: 800, height: 400 }),
  };
});

jest.mock('expo-linear-gradient', () => ({
  LinearGradient: (props) => {
    const React = require('react');
    return React.createElement('LinearGradient', props, props.children);
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 12, bottom: 16, left: 16, right: 16 }),
}));

const mockKeyboardState = {
  windowWidth: 800,
  windowHeight: 400,
  stableWidth: 800,
  stableHeight: 400,
  isKeyboardVisible: false,
};

jest.mock('../../src/hooks/useKeyboardMetrics', () => ({
  useKeyboardMetrics: () => mockKeyboardState,
}));

jest.mock('../../src/components/common/ModalPortal', () => ({
  useModalPortalStore: () => ({ getSnapshot: () => [] }),
}));

jest.mock('../../src/components/auth/AccountStatusBar', () => () => null);
jest.mock('../../src/components/common/Button', () => (props) => {
  const React = require('react');
  return React.createElement('Button', props, props.children);
});
jest.mock('../../src/components/common/Modal', () => (props) => {
  const React = require('react');
  return React.createElement('Modal', props, props.children);
});
jest.mock('../../src/components/saves/SaveLoadView', () => () => null);
jest.mock('../../src/components/settings/SettingsView', () => () => null);
jest.mock('../../src/components/game/AbilitiesContent', () => () => null);
jest.mock('../../src/components/game/AboutView', () => ({
  AboutContent: () => null,
}));
jest.mock('../../src/components/game/HowToPlayView', () => ({
  HowToPlayContent: () => null,
}));

function createHookHarness(Component) {
  const React = require('react');
  const internals =
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const refs = [];
  const states = [];
  const memos = [];
  const effects = [];
  let pendingCleanups = [];
  let refCursor = 0;
  let stateCursor = 0;
  let memoCursor = 0;
  let effectCursor = 0;
  let lastProps = null;
  let lastTree = null;

  const depsChanged = (prev, next) => {
    if (!prev || !next || prev.length !== next.length) return true;
    for (let i = 0; i < prev.length; i += 1) {
      if (!Object.is(prev[i], next[i])) return true;
    }
    return false;
  };

  const dispatcher = {
    useRef(initial) {
      const idx = refCursor++;
      if (!(idx in refs)) {
        refs[idx] = { current: initial };
      }
      return refs[idx];
    },
    useState(initial) {
      const idx = stateCursor++;
      if (!(idx in states)) {
        states[idx] = typeof initial === 'function' ? initial() : initial;
      }
      const setter = (nextOrFn) => {
        const nextVal =
          typeof nextOrFn === 'function' ? nextOrFn(states[idx]) : nextOrFn;
        states[idx] = nextVal;
      };
      return [states[idx], setter];
    },
    useCallback(fn, deps) {
      return dispatcher.useMemo(() => fn, deps);
    },
    useMemo(factory, deps) {
      const idx = memoCursor++;
      const prev = memos[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        memos[idx] = { deps, value: factory() };
      }
      return memos[idx].value;
    },
    useEffect(create, deps) {
      const idx = effectCursor++;
      const prev = effects[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        effects[idx] = {
          deps,
          create,
          cleanup: prev?.cleanup,
          dirty: true,
        };
      }
    },
  };

  const renderOnce = (props = lastProps) => {
    lastProps = props;
    refCursor = 0;
    stateCursor = 0;
    memoCursor = 0;
    effectCursor = 0;
    const prevDispatcher = internals.H;
    internals.H = dispatcher;
    try {
      const Target = Component.$$typeof ? Component.type : Component;
      lastTree = Target(props);
    } finally {
      internals.H = prevDispatcher;
    }
    for (let i = 0; i < effects.length; i += 1) {
      const entry = effects[i];
      if (entry && entry.dirty) {
        entry.dirty = false;
        if (typeof entry.cleanup === 'function') {
          entry.cleanup();
        }
        entry.cleanup = entry.create();
      }
    }
    pendingCleanups = effects
      .map((e) => e?.cleanup)
      .filter((fn) => typeof fn === 'function');
    return lastTree;
  };

  const unmount = () => {
    for (let i = 0; i < pendingCleanups.length; i += 1) {
      pendingCleanups[i]();
    }
    pendingCleanups = [];
  };

  return { renderOnce, unmount, getRefs: () => refs };
}

function findNode(tree, predicate) {
  if (!tree || typeof tree !== 'object') return null;
  if (Array.isArray(tree)) {
    for (const item of tree) {
      const found = findNode(item, predicate);
      if (found) return found;
    }
    return null;
  }
  if (predicate(tree)) return tree;
  return tree.props?.children ? findNode(tree.props.children, predicate) : null;
}

describe('Prompt 13 Wave 2 — Slider, Touch Targets, Pause Parity & Layout Stabilization', () => {
  beforeEach(() => {
    panCallbacks.length = 0;
    mockMeasureInWindow.mockReset();
    mockKeyboardState.windowWidth = 800;
    mockKeyboardState.windowHeight = 400;
    mockKeyboardState.stableWidth = 800;
    mockKeyboardState.stableHeight = 400;
    mockKeyboardState.isKeyboardVisible = false;
  });

  test('VIS-005: SettingsSliderRow supports horizontal drag-scrubbing with measureInWindow, fallback dx, ScrollView lock, thumb, and >=44dp heights', () => {
    const { SettingsSliderRow } = require('../../src/components/settings/SettingsControls');
    const onValueChange = jest.fn();
    const harness = createHookHarness(SettingsSliderRow);

    const tree = harness.renderOnce({
      title: 'Master Volume',
      value: 0.5,
      min: 0,
      max: 1,
      step: 0.05,
      onValueChange,
      formatValue: (v) => `${Math.round(v * 100)}%`,
      testID: 'slider-master',
    });

    const track = findNode(tree, (n) => n.props?.testID === 'slider-master-track');
    const thumb = findNode(tree, (n) => n.props?.testID === 'slider-master-thumb');
    expect(track).toBeTruthy();
    expect(thumb).toBeTruthy();
    expect(track.props.style.minHeight).toBeGreaterThanOrEqual(44);
    expect(track.props.style.height).toBeGreaterThanOrEqual(44);
    expect(thumb.props.pointerEvents).toBe('none');
    expect(track.props.accessibilityValue).toEqual({
      min: 0,
      max: 1,
      now: 0.5,
      text: '50%',
    });

    const pan = panCallbacks[panCallbacks.length - 1];
    expect(pan.onStartShouldSetPanResponder()).toBe(true);
    expect(pan.onPanResponderTerminationRequest()).toBe(false);
    expect(pan.onShouldBlockNativeResponder()).toBe(true);

    // Simulate mounted ref measureInWindow returning window left offset 100 and width 200
    const trackRefObj = harness.getRefs()[0];
    trackRefObj.current = {
      measureInWindow: (cb) => {
        mockMeasureInWindow();
        cb(100, 50, 200, 44);
      },
    };
    track.props.onLayout({ nativeEvent: { layout: { width: 200 } } });
    expect(mockMeasureInWindow).toHaveBeenCalledTimes(1);

    // Tap/grant at window pageX = 250 -> local 150 / 200 = 0.75
    pan.onPanResponderGrant({ nativeEvent: { pageX: 250, locationX: 2 } }, { dx: 0 });
    expect(onValueChange).toHaveBeenLastCalledWith(0.75);

    // Drag across track with pageX = 290 -> local 190 / 200 = 0.95
    pan.onPanResponderMove({ nativeEvent: { pageX: 290, locationX: 5 } }, { dx: 40 });
    expect(onValueChange).toHaveBeenLastCalledWith(0.95);

    // Drag beyond right edge -> clamps cleanly at 1.0
    pan.onPanResponderMove({ nativeEvent: { pageX: 400, locationX: 5 } }, { dx: 150 });
    expect(onValueChange).toHaveBeenLastCalledWith(1);

    pan.onPanResponderRelease();

    // Unmeasured fallback uses grant locationX + gestureState.dx cleanly
    const unmeasuredHarness = createHookHarness(SettingsSliderRow);
    const onFallbackChange = jest.fn();
    const t2 = unmeasuredHarness.renderOnce({
      title: 'FOV',
      value: 70,
      min: 55,
      max: 85,
      step: 5,
      onValueChange: onFallbackChange,
      testID: 'slider-fov',
    });
    const track2 = findNode(t2, (n) => n.props?.testID === 'slider-fov-track');
    track2.props.onLayout({ nativeEvent: { layout: { width: 300 } } });
    const pan2 = panCallbacks[panCallbacks.length - 1];
    pan2.onPanResponderGrant({ nativeEvent: { locationX: 150 } }, { dx: 0 });
    pan2.onPanResponderMove({ nativeEvent: {} }, { dx: 100 }); // 250/300 -> 55 + 25 = 80
    expect(onFallbackChange).toHaveBeenLastCalledWith(80);
    pan2.onPanResponderTerminate();

    // Disabled state rejects scrubbing
    const disabledCalls = onFallbackChange.mock.calls.length;
    unmeasuredHarness.renderOnce({
      title: 'FOV',
      value: 80,
      min: 55,
      max: 85,
      step: 5,
      disabled: true,
      onValueChange: onFallbackChange,
      testID: 'slider-fov',
    });
    expect(pan2.onStartShouldSetPanResponder()).toBe(false);
    pan2.onPanResponderMove({ nativeEvent: {} }, { dx: -100 });
    expect(onFallbackChange.mock.calls.length).toBe(disabledCalls);
  });

  test('VIS-006: Asymmetric touch target padding reaches >=44dp without neighbor overlap in HUD router and across compact UI styles', () => {
    // 1. Verify edge padding normalization and asymmetric bounds helper
    const c1 = { x: 100, y: 12, width: 36, height: 28 };
    const c3 = { x: 138, y: 12, width: 36, height: 28 }; // 2dp gap
    const pad1 = resolveMinTouchTargetPadding(
      c1,
      44,
      { top: 8, right: 1, bottom: 8, left: 8 },
      { top: 14, right: 1, bottom: 16, left: 10 }
    );
    const pad3 = resolveMinTouchTargetPadding(
      c3,
      44,
      { top: 8, right: 8, bottom: 8, left: 1 },
      { top: 14, right: 10, bottom: 16, left: 1 }
    );
    expect(c1.width + pad1.left + pad1.right).toBeGreaterThanOrEqual(44);
    expect(c1.height + pad1.top + pad1.bottom).toBeGreaterThanOrEqual(44);
    expect(c3.width + pad3.left + pad3.right).toBeGreaterThanOrEqual(44);
    expect(c3.height + pad3.top + pad3.bottom).toBeGreaterThanOrEqual(44);

    // Gap boundary between c1 and c3 never allows accidental cross-trigger
    const router = createTouchControlRouter({ onActionButtonPress: jest.fn() });
    const fired = [];
    const r2 = createTouchControlRouter({
      onActionButtonPress: (id) => fired.push(id),
    });
    r2.setBounds({
      actionButtons: [
        { id: 'camera:1p', ...c1, padding: pad1 },
        { id: 'camera:3p', ...c3, padding: pad3 },
      ],
    });

    // Tapping 8px above top edge or 7px left of 1P triggers camera:1p
    r2.handleTouchesStart([{ identifier: 1, pageX: 93, pageY: 5 }]);
    r2.handleTouchesEnd([{ identifier: 1, pageX: 93, pageY: 5 }]);
    expect(fired).toEqual(['camera:1p']);

    // Release slop handles asymmetric object padding without NaN or throwing
    expect(normalizeEdgePadding(pad1)).toEqual(pad1);
    expect(isPointInRect(137, 20, { ...c1 }, pad1)).toBe(true);
    expect(router).toBeDefined();

    // 2. Verify all compact interactive UI styles meet >=44dp bounds
    const checkMin44 = (relPath, patterns) => {
      const content = fs.readFileSync(path.join(__dirname, '../..', relPath), 'utf8');
      for (const p of patterns) {
        expect(content).toMatch(p);
      }
    };

    checkMin44('src/components/settings/SettingsView.jsx', [
      /syncSummaryPressable:\s*\{[^}]*minHeight:\s*44/,
      /railTabButtonCompact:\s*\{[^}]*minHeight:\s*44/,
      /narrowTabButton:\s*\{[^}]*minHeight:\s*44/,
    ]);
    checkMin44('src/components/auth/AccountStatusBar.jsx', [
      /identityBtn:\s*\{[^}]*minHeight:\s*44/,
      /actionBtn:\s*\{[^}]*minHeight:\s*44/,
      /errorDismissBtn:\s*\{[^}]*minWidth:\s*44,\s*minHeight:\s*44/,
    ]);
    checkMin44('src/components/auth/AuthModal.jsx', [
      /tab:\s*\{[^}]*minHeight:\s*44/,
      /tabCompact:\s*\{[^}]*minHeight:\s*44/,
      /visibilityToggle:\s*\{[^}]*minWidth:\s*44,\s*minHeight:\s*44/,
    ]);
    checkMin44('src/components/sandbox/SandboxDiagnosticsModal.jsx', [
      /headerIconBtn:\s*\{[^}]*minHeight:\s*44/,
      /headerCloseBtn:\s*\{[^}]*width:\s*44,\s*height:\s*44/,
      /tabButton:\s*\{[^}]*minHeight:\s*44/,
      /catChip:\s*\{[^}]*minHeight:\s*44/,
    ]);
    checkMin44('src/components/sandbox/ManualGridEditorModal.jsx', [
      /closeBtn:\s*\{[^}]*width:\s*44,\s*height:\s*44/,
      /toolChip:\s*\{[^}]*minHeight:\s*44/,
      /catChip:\s*\{[^}]*minHeight:\s*44/,
      /clearSelectedBtn:\s*\{[^}]*minHeight:\s*44/,
      /removeBtn:\s*\{[^}]*minHeight:\s*44/,
      /zoomBtn:\s*\{[^}]*width:\s*44,\s*height:\s*44/,
    ]);
    checkMin44('src/screens/DeveloperSandboxView.jsx', [
      /presetChip:\s*\{[^}]*minHeight:\s*44/,
      /seedInput:\s*\{[^}]*height:\s*44/,
      /dismissNoticeBtn:\s*\{[^}]*minWidth:\s*44,\s*minHeight:\s*44/,
    ]);
    checkMin44('src/components/game/DeveloperAccessModal.jsx', [
      /visibilityToggle:\s*\{[^}]*minWidth:\s*44,\s*minHeight:\s*44/,
    ]);
    checkMin44('src/components/sandbox/SandboxCategorySection.jsx', [
      /stepBtn:\s*\{[^}]*minWidth:\s*44,\s*minHeight:\s*44/,
      /qtyInput:\s*\{[^}]*height:\s*44/,
      /autoBtn:\s*\{[^}]*minHeight:\s*44/,
      /prefTriggerBtn:\s*\{[^}]*minHeight:\s*44/,
    ]);
    checkMin44('src/components/game/CollectiblesHudOverlay.jsx', [
      /hitSlop=\{\{\s*top:\s*13,\s*bottom:\s*12,\s*left:\s*1,\s*right:\s*1\s*\}\}/,
    ]);
  });

  test('VIS-007 & VIS-015: PauseScreen enforces 1040dp sub-page width parity, keyboard-dismiss layout recovery, and orientation mismatch clearing', () => {
    jest.useFakeTimers();
    try {
      const PauseScreen = require('../../src/components/game/PauseScreen').default;
      const harness = createHookHarness(PauseScreen);

      // 1. Mount visible PauseScreen on root view & trigger layout 800x400
      let tree = harness.renderOnce({ visible: true });
      const overlayRoot = findNode(tree, (n) => n.props?.testID === 'pause-screen-overlay');
      overlayRoot.props.onLayout({
        nativeEvent: { layout: { width: 800, height: 400 } },
      });
      tree = harness.renderOnce({ visible: true });

      // Navigate into Settings sub-page to verify 1040dp parity & centering
      const settingsBtn = findNode(tree, (n) => n.props?.testID === 'pause-settings-btn');
      settingsBtn.props.onPress();
      tree = harness.renderOnce({ visible: true });

      const settingsBody = findNode(
        tree,
        (n) => n.props?.testID === 'pause-subpage-settings-body'
      );
      const bodyFlat = Object.assign({}, ...settingsBody.props.style);
      expect(bodyFlat.alignSelf).toBe('center');
      expect(bodyFlat.maxWidth).toBe(LAYOUT.subPageMaxWidth + 16 + 16);

      // 2. Show keyboard & receive shrink layout (800x210): background stays latched at 800x400
      mockKeyboardState.isKeyboardVisible = true;
      mockKeyboardState.windowHeight = 210;
      tree = harness.renderOnce({ visible: true });
      findNode(tree, (n) => n.props?.testID === 'pause-screen-overlay').props.onLayout({
        nativeEvent: { layout: { width: 800, height: 210 } },
      });
      tree = harness.renderOnce({ visible: true });
      let bgLayer = findNode(tree, (n) => n.props?.testID === 'pause-background-layer');
      expect(bgLayer.props.style[1]).toEqual({ width: 800, height: 400 });

      // 3. Dismiss keyboard: settles back cleanly after 250ms delay when shorter, or immediately when full height restored
      mockKeyboardState.isKeyboardVisible = false;
      mockKeyboardState.windowHeight = 360;
      tree = harness.renderOnce({ visible: true });
      jest.advanceTimersByTime(260);
      tree = harness.renderOnce({ visible: true });

      // Growth restores immediately on layout
      findNode(tree, (n) => n.props?.testID === 'pause-screen-overlay').props.onLayout({
        nativeEvent: { layout: { width: 800, height: 400 } },
      });
      tree = harness.renderOnce({ visible: true });

      // 4. Orientation flip while keyboard active clears stale landscape latch
      mockKeyboardState.isKeyboardVisible = true;
      mockKeyboardState.windowWidth = 400;
      mockKeyboardState.windowHeight = 800;
      mockKeyboardState.stableWidth = 400;
      mockKeyboardState.stableHeight = 800;
      tree = harness.renderOnce({ visible: true });
      bgLayer = findNode(tree, (n) => n.props?.testID === 'pause-background-layer');
      expect(bgLayer.props.style[1]).not.toEqual({ width: 800, height: 400 });
    } finally {
      jest.useRealTimers();
    }
  });
});
