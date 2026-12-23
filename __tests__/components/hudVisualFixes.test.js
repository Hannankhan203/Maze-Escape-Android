import fs from 'fs';
import path from 'path';
import {
  computeBannerStackOffsets,
  computeRightActionStackLayout,
  computeTopHudLayout,
} from '../../src/components/game/hudLayoutUtils';

const animSpy = {
  timingCalls: [],
  sequenceCalls: [],
  stopCalls: 0,
  startCalls: 0,
  lastValue: null,
};

jest.mock('react-native', () => {
  const React = require('react');

  class MockAnimatedValue {
    constructor(v) {
      this._value = v;
      animSpy.lastValue = this;
    }
    setValue(v) {
      this._value = v;
    }
  }

  const createAnimHandle = (config = {}) => {
    let doneCb = null;
    const handle = {
      _stopped: false,
      _config: config,
      start(cb) {
        animSpy.startCalls += 1;
        doneCb = cb;
      },
      stop() {
        handle._stopped = true;
        animSpy.stopCalls += 1;
        if (typeof doneCb === 'function') {
          const cb = doneCb;
          doneCb = null;
          cb({ finished: false });
        }
      },
    };
    return handle;
  };

  const createHost = (name) => {
    const Comp = (props) => React.createElement(name, props, props.children);
    Comp.displayName = name;
    return Comp;
  };

  return {
    Animated: {
      Value: MockAnimatedValue,
      View: createHost('Animated.View'),
      timing: (value, config) => {
        animSpy.timingCalls.push({ value, config });
        return createAnimHandle(config);
      },
      sequence: (items) => {
        const handle = createAnimHandle({ items });
        animSpy.sequenceCalls.push({ items, handle });
        return handle;
      },
    },
    Easing: {
      out: (fn) => fn,
      inOut: (fn) => fn,
      quad: (t) => t,
    },
    StyleSheet: {
      create: (styles) => styles,
      absoluteFillObject: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
      },
    },
    View: createHost('View'),
  };
});

function createHookHarness(Component) {
  const React = require('react');
  const internals =
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const refs = [];
  const effects = [];
  let pendingCleanups = [];
  let refCursor = 0;
  let effectCursor = 0;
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
      return [typeof initial === 'function' ? initial() : initial, jest.fn()];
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

  const renderOnce = (props) => {
    refCursor = 0;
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

  return { renderOnce, unmount };
}

describe('Prompt 13 Wave 1 — Gameplay Damage Feedback & HUD Collisions (VIS-001..VIS-004)', () => {
  beforeEach(() => {
    animSpy.timingCalls = [];
    animSpy.sequenceCalls = [];
    animSpy.stopCalls = 0;
    animSpy.startCalls = 0;
    animSpy.lastValue = null;
  });

  test('VIS-001: DamageFeedbackOverlay stays idle on init/restore (pulseKey=0), pulses on damage, restarts on repeat hits, supports reducedMotion, and cleans up on unmount', () => {
    const DamageFeedbackOverlay =
      require('../../src/components/game/DamageFeedbackOverlay').default;
    const harness = createHookHarness(DamageFeedbackOverlay);

    // 1. Initialization / health restoration -> pulseKey = 0 (no animation)
    const initTree = harness.renderOnce({
      pulseKey: 0,
      intensity: 0,
      isLethal: false,
      reducedMotion: false,
    });
    expect(initTree.props.testID).toBe('gameplay-damage-feedback-overlay');
    expect(initTree.props.pointerEvents).toBe('none');
    expect(animSpy.sequenceCalls).toHaveLength(0);
    expect(animSpy.lastValue._value).toBe(0);

    // 2. Real damage event -> starts crimson vignette attack/decay sequence
    harness.renderOnce({
      pulseKey: 1,
      intensity: 0.7,
      isLethal: false,
      reducedMotion: false,
    });
    expect(animSpy.sequenceCalls).toHaveLength(1);
    expect(animSpy.timingCalls[0].config.toValue).toBeGreaterThan(0.35);
    expect(animSpy.timingCalls[1].config.toValue).toBe(0);

    // 3. Repeated damage -> stops previous animation and starts fresh sequence
    harness.renderOnce({
      pulseKey: 2,
      intensity: 1,
      isLethal: true,
      reducedMotion: false,
    });
    expect(animSpy.stopCalls).toBeGreaterThanOrEqual(1);
    expect(animSpy.sequenceCalls).toHaveLength(2);
    expect(animSpy.timingCalls[2].config.toValue).toBeGreaterThan(0.5);

    // 4. Reduced Motion -> gentle non-zero opacity cue (slower attack, capped peak)
    harness.renderOnce({
      pulseKey: 3,
      intensity: 0.8,
      isLethal: false,
      reducedMotion: true,
    });
    const rmAttack = animSpy.timingCalls[4].config;
    expect(rmAttack.toValue).toBeGreaterThan(0.18);
    expect(rmAttack.toValue).toBeLessThanOrEqual(0.32);
    expect(rmAttack.duration).toBeGreaterThanOrEqual(140);

    // 5. Unmount / session replacement cleanup stops animations and zeros opacity
    harness.unmount();
    expect(animSpy.stopCalls).toBeGreaterThanOrEqual(2);
    expect(animSpy.lastValue._value).toBe(0);
  });

  test('VIS-001: GameplayScreen resets damage pulse on runId transitions and only pulses on non-absorbed damage', () => {
    const gameplaySrc = fs.readFileSync(
      path.join(__dirname, '../../src/screens/GameplayScreen.jsx'),
      'utf8'
    );
    expect(gameplaySrc).toContain('DamageFeedbackOverlay');
    expect(gameplaySrc).toContain('setDamageFeedbackPulse');
    expect(gameplaySrc).toContain('pulseKey={isGameplayHudVisible ? damageFeedbackPulse.key : 0}');
    // Ensure warding charm absorption branch does NOT call setDamageFeedbackPulse
    const damageBlockMatch = gameplaySrc.match(
      /const handlePlayerDamage = useCallback\(([\s\S]*?)\n  \},\n/
    );
    expect(damageBlockMatch).not.toBeNull();
    const absorbedBranch = damageBlockMatch[1].split('} else {')[0];
    expect(absorbedBranch).not.toContain('setDamageFeedbackPulse');
  });

  test('VIS-002: SandboxHudStrip and CollectiblesVitalsHud never collide across <480dp, 480-679dp, and >=680dp widths', () => {
    // < 480dp phone portrait/narrow compact
    const narrow = computeTopHudLayout({
      windowWidth: 400,
      topInset: 12,
      leftInset: 16,
      rightInset: 16,
      isSandboxHudVisible: true,
      sandboxHudHeight: 34,
      vitalsBarHeight: 26,
    });
    expect(narrow.isCompactTopHud).toBe(true);
    expect(narrow.isCompactVitalsLayout).toBe(true);
    expect(narrow.vitalsTopOffset).toBeGreaterThanOrEqual(
      narrow.sandboxHudTopOffset + 34 + 6
    );

    // 480–679dp compact landscape phone (exact prompt bug case!)
    const compactLandscape = computeTopHudLayout({
      windowWidth: 640,
      topInset: 12,
      leftInset: 20,
      rightInset: 20,
      isSandboxHudVisible: true,
      sandboxHudHeight: 32,
      vitalsBarHeight: 26,
    });
    expect(compactLandscape.isCompactTopHud).toBe(false);
    expect(compactLandscape.isCompactVitalsLayout).toBe(true);
    expect(compactLandscape.vitalsTopOffset).toBeGreaterThanOrEqual(
      compactLandscape.sandboxHudTopOffset + 32 + 6
    );

    // >= 680dp wide landscape / tablet
    const wide = computeTopHudLayout({
      windowWidth: 960,
      topInset: 16,
      leftInset: 24,
      rightInset: 24,
      isSandboxHudVisible: true,
      sandboxHudHeight: 30,
      vitalsBarHeight: 26,
    });
    expect(wide.isCompactVitalsLayout).toBe(false);
    expect(wide.vitalsTopOffset).toBe(16);
    expect(wide.centeredTopSpanWidth).toBeGreaterThanOrEqual(332);
    // Sandbox row still sits cleanly below top-left pause/camera row
    expect(wide.sandboxHudTopOffset).toBeGreaterThanOrEqual(16 + 32 + 6);
  });

  test('VIS-003: Right-side action stack avoids TopRightVitalsHud & subtitles on 360dp landscape height when all conditional actions are visible, while keeping normal heights unchanged', () => {
    // Compact 360dp landscape phone with all 3 conditional buttons + flare + subtitles
    const compactStack = computeRightActionStackLayout({
      windowHeight: 360,
      topInset: 12,
      bottomInset: 16,
      rightInset: 20,
      isTouchHudVisible: true,
      isHidingActionVisible: true,
      isHazardPrimaryVisible: true,
      isHazardSecondaryVisible: true,
      isFlareEquipped: true,
      staminaHudHeight: 74,
      subtitlesEnabled: true,
      subtitleEstimatedHeight: 46,
      weaponHudHeight: 72,
    });

    const maxBottomAllowed = compactStack.maxAllowedBottomOffset;
    expect(compactStack.usedDualColumn).toBe(true);
    expect(compactStack.hidingActionBottomOffset).toBeLessThanOrEqual(
      maxBottomAllowed
    );
    expect(compactStack.hazardPrimaryBottomOffset).toBeLessThanOrEqual(
      maxBottomAllowed
    );
    expect(compactStack.hazardSecondaryBottomOffset).toBeLessThanOrEqual(
      maxBottomAllowed
    );
    // Overflow column sits to the left without overlapping column 0 or weapon HUD
    expect(compactStack.hazardPrimaryRightOffset).toBeGreaterThanOrEqual(
      20 + 118 + 8
    );
    expect(compactStack.hazardPrimaryBottomOffset).toBeGreaterThanOrEqual(
      16 + 12 + 72 + 8
    );

    // Normal 720dp height keeps single-column standard offsets unchanged
    const tallStack = computeRightActionStackLayout({
      windowHeight: 720,
      topInset: 12,
      bottomInset: 16,
      rightInset: 20,
      isTouchHudVisible: true,
      isHidingActionVisible: true,
      isHazardPrimaryVisible: true,
      isHazardSecondaryVisible: true,
      isFlareEquipped: true,
      staminaHudHeight: 74,
      subtitlesEnabled: true,
    });
    expect(tallStack.usedDualColumn).toBe(false);
    expect(tallStack.isCompactRightStack).toBe(false);
    expect(tallStack.hidingActionRightOffset).toBe(20);
    expect(tallStack.hazardPrimaryRightOffset).toBe(20);
    expect(tallStack.hazardSecondaryRightOffset).toBe(20);
  });

  test('VIS-004: Toast stack positions cleanly below visible hiding banner and reclaims normal position once banner hides', () => {
    const toastAlone = computeBannerStackOffsets({
      belowTopHudOffset: 84,
      isHidingConcealedHudVisible: false,
      isHidingLeakAlertVisible: false,
      measuredHidingBannerHeight: 0,
    });
    expect(toastAlone.isHidingBannerVisible).toBe(false);
    expect(toastAlone.toastTopOffset).toBe(84);

    const hidingAlone = computeBannerStackOffsets({
      belowTopHudOffset: 84,
      isHidingConcealedHudVisible: true,
      isHidingLeakAlertVisible: false,
      measuredHidingBannerHeight: 40,
    });
    expect(hidingAlone.hidingLeakTopOffset).toBe(84);

    const bothVisible = computeBannerStackOffsets({
      belowTopHudOffset: 84,
      isHidingConcealedHudVisible: true,
      isHidingLeakAlertVisible: true,
      measuredHidingBannerHeight: 72,
    });
    expect(bothVisible.hidingLeakTopOffset).toBe(84);
    expect(bothVisible.toastTopOffset).toBe(84 + 72 + 6);

    // Hiding banner disappears while toast stays mounted
    const bannerDismissed = computeBannerStackOffsets({
      belowTopHudOffset: 84,
      isHidingConcealedHudVisible: false,
      isHidingLeakAlertVisible: false,
      measuredHidingBannerHeight: 72,
    });
    expect(bannerDismissed.toastTopOffset).toBe(84);
  });
});
