jest.mock('three', () => ({
  NoToneMapping: 0,
  LinearToneMapping: 1,
  ReinhardToneMapping: 2,
  CineonToneMapping: 3,
  ACESFilmicToneMapping: 4,
  SRGBColorSpace: 'srgb',
  LinearSRGBColorSpace: 'linear-srgb',
  PCFSoftShadowMap: 2,
  PCFShadowMap: 1,
  BasicShadowMap: 0,
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('../../src/game/three/buildEnemy', () => ({
  buildEnemy: jest.fn(() => ({
    name: 'mock-enemy',
    visible: true,
    position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    rotation: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    scale: { x: 1, y: 1, z: 1, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    userData: { rig: {} },
    traverse: () => {},
  })),
  disposeEnemy: jest.fn(),
  resetRevenantVortexGeometry: jest.fn(),
  setEnemyQualityPreset: jest.fn(),
  setEnemySensorLightEnabled: jest.fn(),
  setEnemyWatchersEyeReveal: jest.fn(),
  updateEnemyVisualState: jest.fn(),
  updateRevenantVortexGeometry: jest.fn(),
}));

jest.mock('../../src/game/three/highContrastOutlines', () => ({
  syncEnemyHighContrast: jest.fn(),
}));

const mockFindCollisionAwarePath = jest.fn();
const mockFindShortestPath = jest.fn();

jest.mock('../../src/game/generation/pathfinder.js', () => {
  const actual = jest.requireActual('../../src/game/generation/pathfinder.js');
  return {
    ...actual,
    findCollisionAwarePath: (...args) => mockFindCollisionAwarePath(...args),
    findShortestPath: (...args) => mockFindShortestPath(...args),
  };
});

const { findCollisionAwarePath: realFindCollisionAwarePath } =
  jest.requireActual('../../src/game/generation/pathfinder.js');
const { CELL_TYPES } = require('../../src/game/generation/mazeConfig');
const { gridToWorld } = require('../../src/game/world/worldCoords');
const { EnemyAgent, ENEMY_STATES } = require('../../src/game/three/EnemyAgent');

function createOpenMaze(rows = 11, cols = 11) {
  const grid = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) =>
      r === 0 || c === 0 || r === rows - 1 || c === cols - 1
        ? CELL_TYPES.WALL
        : CELL_TYPES.PATH
    )
  );
  return {
    seed: 9001,
    level: 1,
    rows,
    cols,
    grid,
    start: { row: 1, col: 1 },
    exit: { row: rows - 2, col: cols - 2 },
    environmentalProps: [],
    propColliders: [],
  };
}

function createAgent(preset, maze = createOpenMaze()) {
  const agent = new EnemyAgent({
    id: `enemy-${preset}`,
    type: 'revenant',
    maze,
    spawnCell: { row: 1, col: 1 },
    qualityPreset: preset,
  });
  return agent;
}

describe('Preset-Scoped Enemy Pathfinding & Stuck Recovery Behavior', () => {
  beforeEach(() => {
    mockFindCollisionAwarePath.mockReset();
    mockFindShortestPath.mockReset();
    mockFindCollisionAwarePath.mockReturnValue({
      found: false,
      waypoints: [],
      expandedCount: 0,
      usedFullSearch: false,
    });
    mockFindShortestPath.mockReturnValue({
      found: false,
      path: [],
    });
  });

  test('pathfinder restores original 15000/35000 defaults and honors explicit caller overrides', () => {
    const maze = createOpenMaze(11, 11);
    const start = gridToWorld(1, 1, maze);
    const end = gridToWorld(9, 9, maze);

    const defaultRes = realFindCollisionAwarePath(maze, start, end, {
      clearanceRadius: 0.5,
      physicalRadius: 0.45,
    });
    expect(defaultRes.found).toBe(true);
    expect(defaultRes.waypoints.length).toBeGreaterThan(0);

    // Explicit caller overrides remain honored (both allowFullFallback: false and scoped cap)
    const scopedOnly = realFindCollisionAwarePath(maze, start, end, {
      clearanceRadius: 0.5,
      physicalRadius: 0.45,
      corridorCells: [{ row: 1, col: 1 }],
      allowFullFallback: false,
      maxExpansionsScoped: 500,
    });
    expect(scopedOnly.found).toBe(false);
    expect(scopedOnly.usedFullSearch).toBe(false);
    expect(scopedOnly.expandedCount).toBeLessThanOrEqual(500);

    // With default allowFullFallback (true), disconnected corridor falls back to full search and succeeds
    const fallbackRes = realFindCollisionAwarePath(maze, start, end, {
      clearanceRadius: 0.5,
      physicalRadius: 0.45,
      corridorCells: [{ row: 1, col: 1 }],
    });
    expect(fallbackRes.found).toBe(true);
    expect(fallbackRes.usedFullSearch).toBe(true);
  });

  test('_buildPropDetourSegment applies bounded limits and forbids full fallback on LOW only', () => {
    const maze = createOpenMaze();
    const from = gridToWorld(1, 1, maze);
    const to = gridToWorld(1, 5, maze);
    const corridor = [
      { row: 1, col: 1 },
      { row: 1, col: 2 },
      { row: 1, col: 3 },
      { row: 1, col: 4 },
      { row: 1, col: 5 },
    ];

    const low = createAgent('performance', maze);
    low._buildPropDetourSegment(from, to, 0.64, corridor);
    const lowOptsWithCorridor = mockFindCollisionAwarePath.mock.calls[0][3];
    expect(lowOptsWithCorridor.maxExpansionsScoped).toBe(2500);
    expect(lowOptsWithCorridor.maxExpansionsFull).toBe(4500);
    expect(lowOptsWithCorridor.allowFullFallback).toBe(false);

    mockFindCollisionAwarePath.mockClear();
    low._buildPropDetourSegment(from, to, 0.64, null);
    const lowOptsNoCorridor = mockFindCollisionAwarePath.mock.calls[0][3];
    expect(lowOptsNoCorridor.maxExpansionsScoped).toBe(2500);
    expect(lowOptsNoCorridor.maxExpansionsFull).toBe(4500);
    expect(lowOptsNoCorridor.allowFullFallback).toBe(true);

    for (const preset of ['balanced', 'high']) {
      mockFindCollisionAwarePath.mockClear();
      const agent = createAgent(preset, maze);
      agent._buildPropDetourSegment(from, to, 0.64, corridor);
      const opts = mockFindCollisionAwarePath.mock.calls[0][3];
      expect(opts.maxExpansionsScoped).toBeUndefined();
      expect(opts.maxExpansionsFull).toBeUndefined();
      expect(opts.allowFullFallback).toBeUndefined();
    }
  });

  test('smoothing loop caps detour searches at 2 on LOW and leaves BALANCED/HIGH uncapped', () => {
    const maze = createOpenMaze(13, 13);
    // Block row 2..10 col 2..10? Better: create an obstacle line along the corridor so LOS fails per step.
    const blockedPath = [
      { row: 1, col: 1 },
      { row: 1, col: 2 },
      { row: 1, col: 3 },
      { row: 1, col: 4 },
      { row: 1, col: 5 },
      { row: 1, col: 6 },
      { row: 1, col: 7 },
    ];
    // Place narrow wall pillars between nodes on row 1 so shapedChainClear fails and every smoothing jump needs a detour
    maze.grid[1][2] = CELL_TYPES.WALL;
    maze.grid[1][4] = CELL_TYPES.WALL;
    maze.grid[1][6] = CELL_TYPES.WALL;

    mockFindShortestPath.mockReturnValue({ found: true, path: blockedPath });

    // LOW: 1 call for !shapedChainClear (bounded 3500/7000, allowFullFallback: false) + at most 2 detour calls
    const low = createAgent('performance', maze);
    low._navigateToCell({ row: 1, col: 7 }, { row: 1, col: 1 });
    const lowCalls = mockFindCollisionAwarePath.mock.calls;
    expect(lowCalls.length).toBeLessThanOrEqual(3); // 1 global + max 2 detours
    expect(lowCalls[0][3].maxExpansionsScoped).toBe(3500);
    expect(lowCalls[0][3].maxExpansionsFull).toBe(7000);
    expect(lowCalls[0][3].allowFullFallback).toBe(false);
    for (let i = 1; i < lowCalls.length; i += 1) {
      expect(lowCalls[i][3].maxExpansionsScoped).toBe(2500);
      expect(lowCalls[i][3].maxExpansionsFull).toBe(4500);
      expect(lowCalls[i][3].allowFullFallback).toBe(false);
    }
    expect(lowCalls.length).toBeGreaterThanOrEqual(2);

    // BALANCED & HIGH: no expansion caps passed, and more than 2 detour searches allowed
    for (const preset of ['balanced', 'high']) {
      mockFindCollisionAwarePath.mockClear();
      const agent = createAgent(preset, maze);
      agent._navigateToCell({ row: 1, col: 7 }, { row: 1, col: 1 });
      const calls = mockFindCollisionAwarePath.mock.calls;
      expect(calls.length).toBeGreaterThan(3); // 1 global + >2 detours (uncapped)
      for (let i = 0; i < calls.length; i += 1) {
        expect(calls[i][3].maxExpansionsScoped).toBeUndefined();
        expect(calls[i][3].maxExpansionsFull).toBeUndefined();
        expect(calls[i][3].allowFullFallback).toBeUndefined();
      }
    }
  });

  test('stuck recovery applies threshold-crossing backoff on LOW and preserves original continuous resets on BALANCED/HIGH', () => {
    const setupStuckAgent = (preset, state = ENEMY_STATES.INVESTIGATE) => {
      const maze = createOpenMaze();
      // Wall off adjacent cells so update() movement stays pinned (disp ~ 0)
      maze.grid[1][2] = CELL_TYPES.WALL;
      maze.grid[2][1] = CELL_TYPES.WALL;
      const agent = createAgent(preset, maze);
      agent.state = state;
      agent.investigateTarget = { row: 5, col: 5 };
      agent.currentPathWaypoints = [{ x: 20, z: 20 }];
      agent.currentPathIndex = 0;
      agent.repathCooldown = 5;
      agent._needsImmediateRepath = false;
      agent._stuckTimer = 0.6; // Already past 0.5s threshold, below 1.0s
      agent._lastWorldPos = { x: agent.worldPos.x, z: agent.worldPos.z };
      return agent;
    };

    const playerCtx = {
      position: { x: 100, y: 0, z: 100 },
      isHidden: false,
      hidingSpot: null,
    };

    // Inside (0.5, 1.0): LOW does NOT re-trigger _needsImmediateRepath or reset repathCooldown to 0
    const lowMid = setupStuckAgent('performance');
    lowMid.update(0.05, playerCtx);
    expect(lowMid._needsImmediateRepath).toBe(false);
    expect(lowMid.repathCooldown).toBeGreaterThan(0);

    // Inside (0.5, 1.0): BALANCED and HIGH preserve original continuous repath reset
    for (const preset of ['balanced', 'high']) {
      const agent = setupStuckAgent(preset);
      agent.update(0.05, playerCtx);
      // Note: update() may immediately consume _needsImmediateRepath via repath,
      // so verify repathCooldown was reset below the initial 5s sentinel.
      expect(agent.repathCooldown).toBeLessThan(4);
    }

    // Crossing 0.5s threshold on LOW DOES trigger recovery with bounded cooldown (<= 0.15)
    const lowCross = setupStuckAgent('performance');
    lowCross._stuckTimer = 0.48;
    lowCross.repathCooldown = 0.8;
    lowCross.update(0.05, playerCtx);
    expect(lowCross.repathCooldown).toBeLessThanOrEqual(0.15);

    // Crossing 1.8s threshold triggers state recovery across ALL presets (INVESTIGATE -> SEARCH)
    for (const preset of ['performance', 'balanced', 'high']) {
      const agent = setupStuckAgent(preset, ENEMY_STATES.INVESTIGATE);
      agent._stuckTimer = 1.78;
      agent.update(0.05, playerCtx);
      expect(agent.state).toBe(ENEMY_STATES.SEARCH);
      expect(agent._stuckTimer).toBe(0);
    }
  });
});
