import fs from 'fs';
import path from 'path';
import { CELL_TYPES } from '../../src/game/generation/mazeConfig';

// Track raster build invocations directly through module spy
const mockBuildMinimapTerrainRaster = jest.fn();
const mockCreateTerrainRasterScratch = jest.fn();

jest.mock('../../src/game/mechanics/minimapTerrainRaster', () => {
  const actual = jest.requireActual(
    '../../src/game/mechanics/minimapTerrainRaster'
  );
  mockBuildMinimapTerrainRaster.mockImplementation((...args) =>
    actual.buildMinimapTerrainRaster(...args)
  );
  mockCreateTerrainRasterScratch.mockImplementation(() =>
    actual.createTerrainRasterScratch()
  );
  return {
    ...actual,
    buildMinimapTerrainRaster: (...args) =>
      mockBuildMinimapTerrainRaster(...args),
    createTerrainRasterScratch: () => mockCreateTerrainRasterScratch(),
  };
});

jest.mock('react-native', () => {
  const React = require('react');
  class MockAnimatedValue {
    constructor(v) {
      this._value = v;
    }
    setValue(v) {
      this._value = v;
    }
    interpolate() {
      return '0deg';
    }
  }
  const createHostComponent = (name) => {
    const Comp = (props) => React.createElement(name, props, props.children);
    Comp.displayName = name;
    return Comp;
  };
  const Image = createHostComponent('Image');
  const View = createHostComponent('View');
  const Text = createHostComponent('Text');
  const AnimatedView = createHostComponent('Animated.View');

  return {
    Animated: {
      Value: MockAnimatedValue,
      View: AnimatedView,
    },
    Image,
    PixelRatio: { get: () => 2 },
    StyleSheet: {
      create: (styles) => styles,
      absoluteFill: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
      },
    },
    Text,
    View,
    useWindowDimensions: () => ({ width: 844, height: 390 }),
  };
});

// Minimal deterministic React hook runtime to mount Minimap3D & TerrainLayer
// without adding react-test-renderer or @testing-library/react-native.
function createHookHarness(Component) {
  const React = require('react');
  const internals =
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const states = [];
  const refs = [];
  const memos = [];
  const callbacks = [];
  const effects = [];
  let pendingCleanups = [];
  let hookCursor = 0;
  let stateCursor = 0;
  let refCursor = 0;
  let memoCursor = 0;
  let cbCursor = 0;
  let effectCursor = 0;
  let renderCount = 0;
  let dirty = false;
  let lastTree = null;
  let lastProps = null;
  let imperativeRef = { current: null };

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
      const setState = (next) => {
        const value = typeof next === 'function' ? next(states[idx]) : next;
        if (!Object.is(states[idx], value)) {
          states[idx] = value;
          dirty = true;
        }
      };
      return [states[idx], setState];
    },
    useMemo(factory, deps) {
      const idx = memoCursor++;
      const entry = memos[idx];
      if (!entry || depsChanged(entry.deps, deps)) {
        memos[idx] = { deps, value: factory() };
      }
      return memos[idx].value;
    },
    useCallback(fn, deps) {
      const idx = cbCursor++;
      const entry = callbacks[idx];
      if (!entry || depsChanged(entry.deps, deps)) {
        callbacks[idx] = { deps, value: fn };
      }
      return callbacks[idx].value;
    },
    useEffect(create, deps) {
      const idx = effectCursor++;
      const prev = effects[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        effects[idx] = { deps, create, cleanup: prev?.cleanup || null, pending: true };
      }
      hookCursor += 1;
    },
    useImperativeHandle(ref, create, deps) {
      const idx = effectCursor++;
      const prev = effects[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        effects[idx] = {
          deps,
          create: () => {
            if (ref && typeof ref === 'object') {
              ref.current = create();
            }
            return () => {
              if (ref && typeof ref === 'object') {
                ref.current = null;
              }
            };
          },
          cleanup: prev?.cleanup || null,
          pending: true,
        };
      }
    },
  };

  function renderOnce(props) {
    lastProps = props;
    hookCursor = 0;
    stateCursor = 0;
    refCursor = 0;
    memoCursor = 0;
    cbCursor = 0;
    effectCursor = 0;
    dirty = false;

    const prevDispatcher = internals.H;
    internals.H = dispatcher;
    try {
      const renderFn =
        Component.$$typeof === Symbol.for('react.memo')
          ? Component.type
          : Component;
      const innerFn =
        renderFn.$$typeof === Symbol.for('react.forward_ref')
          ? renderFn.render
          : renderFn;
      lastTree = innerFn(props, imperativeRef);
      renderCount += 1;
    } finally {
      internals.H = prevDispatcher;
    }
  }

  function flushEffects() {
    for (let i = 0; i < effects.length; i += 1) {
      const e = effects[i];
      if (e && e.pending) {
        e.pending = false;
        if (typeof e.cleanup === 'function') {
          e.cleanup();
        }
        const cleanup = e.create();
        e.cleanup = typeof cleanup === 'function' ? cleanup : null;
      }
    }
    pendingCleanups = effects.map((e) => e?.cleanup).filter(Boolean);
  }

  function render(props = lastProps) {
    renderOnce(props);
    flushEffects();
    let guard = 0;
    while (dirty && guard < 10) {
      renderOnce(props);
      flushEffects();
      guard += 1;
    }
    return lastTree;
  }

  function flushUpdates() {
    let guard = 0;
    while (dirty && guard < 10) {
      renderOnce(lastProps);
      flushEffects();
      guard += 1;
    }
    return lastTree;
  }

  function unmount() {
    for (const cleanup of pendingCleanups) {
      cleanup();
    }
    pendingCleanups = [];
  }

  return {
    render,
    flushUpdates,
    unmount,
    getTree: () => lastTree,
    getRef: () => imperativeRef.current,
    getRenderCount: () => renderCount,
  };
}

function findElements(node, predicate, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) {
      findElements(child, predicate, out);
    }
    return out;
  }
  if (predicate(node)) {
    out.push(node);
  }
  if (node.props?.children) {
    findElements(node.props.children, predicate, out);
  }
  return out;
}

function makeTestMaze(rows = 21, cols = 21, id = 'test-maze', seed = 101) {
  const grid = [];
  for (let r = 0; r < rows; r += 1) {
    const row = [];
    for (let c = 0; c < cols; c += 1) {
      const isBorder = r === 0 || c === 0 || r === rows - 1 || c === cols - 1;
      const isWall = isBorder || (r % 2 === 0 && c % 2 === 0);
      row.push(isWall ? CELL_TYPES.WALL : CELL_TYPES.PATH);
    }
    grid.push(row);
  }
  grid[1][1] = CELL_TYPES.PATH;
  grid[1][2] = CELL_TYPES.PATH;
  grid[rows - 2][cols - 2] = CELL_TYPES.PATH;
  return {
    id,
    seed,
    level: 1,
    rows,
    cols,
    grid,
    start: { row: 1, col: 1 },
    exit: { row: rows - 2, col: cols - 2 },
  };
}

describe('Minimap3D performance & visibility gating (Prompt 07)', () => {
  beforeEach(() => {
    mockBuildMinimapTerrainRaster.mockClear();
    mockCreateTerrainRasterScratch.mockClear();
  });

  test('TerrainLayer renders null safely and always emits exactly 1 Image element for any terrain raster', () => {
    const { TerrainLayer } = require('../../src/components/game/Minimap3D');
    const renderTerrain = TerrainLayer.type;

    expect(
      renderTerrain({ terrainRaster: null, cellSize: 4, offsetX: 0, offsetY: 0 })
    ).toBeNull();

    const fakeRaster = {
      uri: 'data:image/png;base64,AAAA',
      source: { uri: 'data:image/png;base64,AAAA' },
      rows: 51,
      cols: 51,
      cellPx: 2,
      width: 102,
      height: 102,
    };

    expect(
      renderTerrain({
        terrainRaster: fakeRaster,
        cellSize: 0,
        offsetX: 2,
        offsetY: 3,
      })
    ).toBeNull();

    const el = renderTerrain({
      terrainRaster: fakeRaster,
      cellSize: 2.5,
      offsetX: 4,
      offsetY: 6,
    });
    expect(el).not.toBeNull();
    expect(el.type.displayName).toBe('Image');
    expect(el.props.testID).toBe('minimap-terrain-raster');
    expect(el.props.source).toBe(fakeRaster.source);
    expect(el.props.fadeDuration).toBe(0);
    expect(el.props.resizeMode).toBe('stretch');
    expect(el.props.resizeMethod).toBe('scale');
    expect(el.props.style).toEqual({
      position: 'absolute',
      left: 4,
      top: 6,
      width: 51 * 2.5,
      height: 51 * 2.5,
    });
  });

  test('reuses terrainRaster reference on movement inside discovered cells, rebuilds only on new discovery, and keeps O(1) TerrainLayer node count', () => {
    const Minimap3D = require('../../src/components/game/Minimap3D').default;
    const harness = createHookHarness(Minimap3D);
    const maze = makeTestMaze(51, 51, 'm51', 7);

    const baseProps = {
      maze,
      runId: 1,
      currentLevel: 1,
      playerCell: { row: 1, col: 1 },
      items: [{ id: 'it-1', type: 'battery', row: 1, col: 2 }],
      keycards: [{ id: 'kc-1', row: 1, col: 2 }],
      objectivesEnabled: true,
      isExitLocked: true,
      visible: true,
    };

    harness.render(baseProps);
    expect(mockBuildMinimapTerrainRaster).toHaveBeenCalledTimes(1);

    const terrainNodes1 = findElements(
      harness.getTree(),
      (n) => n.props?.terrainRaster !== undefined
    );
    expect(terrainNodes1).toHaveLength(1);
    const raster1 = terrainNodes1[0].props.terrainRaster;
    const source1 = raster1.source;

    // Move inside already-revealed area & rotate yaw — terrain raster must NOT rebuild
    harness.getRef().syncFrame({
      maze,
      playerGridCell: { row: 1, col: 1 },
      yaw: 1.25,
      force: true,
    });
    harness.flushUpdates();
    expect(mockBuildMinimapTerrainRaster).toHaveBeenCalledTimes(1);

    const terrainNodesAfterMove = findElements(
      harness.getTree(),
      (n) => n.props?.terrainRaster !== undefined
    );
    expect(terrainNodesAfterMove[0].props.terrainRaster).toBe(raster1);
    expect(terrainNodesAfterMove[0].props.terrainRaster.source).toBe(source1);

    // Move far into undiscovered corridor — raster updates once
    harness.getRef().syncFrame({
      maze,
      playerGridCell: { row: 9, col: 9 },
      yaw: 0.4,
      force: true,
    });
    harness.flushUpdates();
    expect(mockBuildMinimapTerrainRaster).toHaveBeenCalledTimes(2);

    const terrainNodesAfterExplore = findElements(
      harness.getTree(),
      (n) => n.props?.terrainRaster !== undefined
    );
    expect(terrainNodesAfterExplore).toHaveLength(1);
    expect(terrainNodesAfterExplore[0].props.terrainRaster).not.toBe(raster1);
    expect(terrainNodesAfterExplore[0].props.terrainRaster.uri).not.toBe(
      raster1.uri
    );

    // Verify rendered TerrainLayer outputs exactly 1 Image element even after extensive exploration
    const { TerrainLayer } = require('../../src/components/game/Minimap3D');
    const renderedTerrain = TerrainLayer.type(terrainNodesAfterExplore[0].props);
    expect(renderedTerrain.type.displayName).toBe('Image');
    expect(renderedTerrain.props.source).toBe(
      terrainNodesAfterExplore[0].props.terrainRaster.source
    );

    // Markers & snapshot remain intact
    const snap = harness.getRef().getSnapshot();
    expect(snap).not.toBeNull();
    expect(snap.player).toBeDefined();
    expect(snap.player.row).toBe(9);
    expect(snap.player.col).toBe(9);
    expect(harness.getRef().getWayfinderState().wayfinderEnabled).toBe(true);

    // Same runKey but replaced maze object MUST invalidate terrain cache
    const replacementMaze = makeTestMaze(51, 51, 'm51', 7);
    harness.render({ ...baseProps, maze: replacementMaze });
    expect(mockBuildMinimapTerrainRaster).toHaveBeenCalledTimes(3);

    // New runId MUST invalidate terrain cache and reset scratch
    harness.render({ ...baseProps, maze: replacementMaze, runId: 2 });
    expect(mockBuildMinimapTerrainRaster).toHaveBeenCalledTimes(4);

    harness.unmount();
  });

  test('skips raster encoding and snapshot updates while visible=false and immediately syncs when visible returns true', () => {
    const Minimap3D = require('../../src/components/game/Minimap3D').default;
    const harness = createHookHarness(Minimap3D);
    const maze = makeTestMaze(21, 21, 'm21-vis', 99);

    const props = {
      maze,
      runId: 1,
      currentLevel: 1,
      playerCell: { row: 1, col: 1 },
      visible: false,
    };

    // Mounting hidden skips raster encoding
    harness.render(props);
    expect(mockBuildMinimapTerrainRaster).toHaveBeenCalledTimes(0);

    // syncFrame while hidden keeps exploration/motion live without encoding PNG
    harness.getRef().syncFrame({
      maze,
      playerGridCell: { row: 5, col: 5 },
      yaw: 0.75,
      force: true,
    });
    harness.flushUpdates();
    expect(mockBuildMinimapTerrainRaster).toHaveBeenCalledTimes(0);

    // Layout change while hidden also defers sync
    const surfaceNodes = findElements(
      harness.getTree(),
      (n) => n.props?.testID === 'minimap-canvas-surface'
    );
    expect(surfaceNodes).toHaveLength(1);
    surfaceNodes[0].props.onLayout({
      nativeEvent: { layout: { width: 150, height: 120 } },
    });
    harness.flushUpdates();
    expect(mockBuildMinimapTerrainRaster).toHaveBeenCalledTimes(0);

    // Live snapshot still reflects updated pose while hidden
    const hiddenSnap = harness.getRef().getSnapshot();
    expect(hiddenSnap.player.row).toBe(5);
    expect(hiddenSnap.player.col).toBe(5);

    // Transitioning visible false -> true flushes immediate sync
    harness.render({ ...props, visible: true });
    expect(mockBuildMinimapTerrainRaster).toHaveBeenCalledTimes(1);

    const terrainNodes = findElements(
      harness.getTree(),
      (n) => n.props?.terrainRaster !== undefined
    );
    expect(terrainNodes[0].props.terrainRaster).not.toBeNull();

    // Hiding again suppresses further builds
    harness.render({ ...props, visible: false });
    harness.getRef().syncFrame({
      maze,
      playerGridCell: { row: 11, col: 11 },
      yaw: -0.5,
      force: true,
    });
    harness.flushUpdates();
    expect(mockBuildMinimapTerrainRaster).toHaveBeenCalledTimes(1);

    // Showing again immediately rebuilds with newly explored cells
    harness.render({ ...props, visible: true });
    expect(mockBuildMinimapTerrainRaster).toHaveBeenCalledTimes(2);

    harness.unmount();
  });

  test('GameplayScreen passes visible={isMinimapVisible} to Minimap3D', () => {
    const gameplaySource = fs.readFileSync(
      path.join(__dirname, '../../src/screens/GameplayScreen.jsx'),
      'utf8'
    );
    expect(gameplaySource).toMatch(
      /<Minimap3D[\s\S]*?visible=\{isMinimapVisible\}[\s\S]*?\/>/
    );
  });
});
