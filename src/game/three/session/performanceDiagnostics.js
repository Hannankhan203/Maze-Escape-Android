export const PERF_SAMPLE_CAPACITY = 120;

export const INIT_STAGE_ORDER = Object.freeze([
  'glMountToContext',
  'rendererAndTargetInit',
  'proceduralTexturesAndAssets',
  'mazeGeometryConstruction',
  'environmentAndPropsConstruction',
  'actorsAndHazardsConstruction',
  'texturePreupload',
  'sceneAndControllerSetup',
  'shaderAndMaterialPrewarm',
  'firstValidRenderedFrame',
  'totalViewportInit',
]);

export const INIT_STAGE_LABELS = Object.freeze({
  glMountToContext: 'GLView mount -> GL context create',
  rendererAndTargetInit: 'Renderer & render-target init',
  proceduralTexturesAndAssets: 'Procedural textures & asset generation',
  mazeGeometryConstruction: 'Maze geometry construction',
  environmentAndPropsConstruction: 'Environment / ceiling / props / deterioration',
  actorsAndHazardsConstruction: 'Enemies / collectibles / hiding / hazards / player',
  texturePreupload: 'Texture pre-upload slices',
  sceneAndControllerSetup: 'Scene & controller setup',
  shaderAndMaterialPrewarm: 'Shader / material prewarm',
  firstValidRenderedFrame: 'First valid rendered frame',
  totalViewportInit: 'Total viewport initialization',
});

const TIMING_SEMANTICS_NOTE =
  'Frame, simulation, sceneRenderMs, presentPassMs, and presentFrameMs reflect JS/CPU wall-clock and WebGL/EXGL command-submission durations on Hermes. OpenGL ES hardware GPU execution is asynchronous and is not directly timed without GL timer queries.';

export function isDevDiagnosticsRuntime() {
  if (typeof globalThis !== 'undefined' && typeof globalThis.__DEV__ === 'boolean') {
    return globalThis.__DEV__;
  }
  if (typeof __DEV__ !== 'undefined') {
    return Boolean(__DEV__);
  }
  return false;
}

export function safePerfNow() {
  try {
    const perf =
      typeof globalThis !== 'undefined'
        ? globalThis.performance
        : typeof performance !== 'undefined'
          ? performance
          : null;
    if (perf && typeof perf.now === 'function') {
      const value = perf.now();
      if (typeof value === 'number' && Number.isFinite(value)) {
        return value;
      }
    }
  } catch {
    // Fallback cleanly if host performance.now() throws or is unavailable.
  }
  return Date.now();
}

/**
 * Computes exact descriptive statistics (avg, median, p95, min, max) over a
 * ring buffer without allocating per-frame arrays.
 */
export function computeSeriesStats(valuesRing, count, scratchSorted = null) {
  const n = Math.min(
    Math.max(0, Math.floor(Number(count) || 0)),
    valuesRing ? valuesRing.length : 0
  );
  if (n <= 0) {
    return {
      count: 0,
      avg: 0,
      median: 0,
      p95: 0,
      min: 0,
      max: 0,
    };
  }

  const sorted =
    scratchSorted && scratchSorted.length >= n
      ? scratchSorted
      : new Float64Array(n);

  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const v = valuesRing[i];
    sorted[i] = v;
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }

  // Insertion sort on <=120 floats is fast, deterministic, zero-allocation, and
  // avoids JS Array.from() conversion overhead on Float64Array slices.
  for (let i = 1; i < n; i += 1) {
    const key = sorted[i];
    let j = i - 1;
    while (j >= 0 && sorted[j] > key) {
      sorted[j + 1] = sorted[j];
      j -= 1;
    }
    sorted[j + 1] = key;
  }

  const avg = sum / n;
  const median =
    n % 2 === 1
      ? sorted[(n - 1) >> 1]
      : (sorted[(n >> 1) - 1] + sorted[n >> 1]) * 0.5;
  const p95Index = Math.min(n - 1, Math.max(0, Math.ceil(0.95 * n) - 1));
  const p95 = sorted[p95Index];

  return {
    count: n,
    avg,
    median,
    p95,
    min,
    max,
  };
}

function createRingSeries(capacity = PERF_SAMPLE_CAPACITY) {
  return {
    values: new Float64Array(capacity),
    head: 0,
    count: 0,
    capacity,
  };
}

function pushRingSample(series, value) {
  if (!series || typeof value !== 'number' || !Number.isFinite(value)) {
    return;
  }
  const safeVal = value < 0 ? 0 : value;
  series.values[series.head] = safeVal;
  series.head = (series.head + 1) % series.capacity;
  if (series.count < series.capacity) {
    series.count += 1;
  }
}

function resetRingSeries(series) {
  if (!series) return;
  series.head = 0;
  series.count = 0;
  series.values.fill(0);
}

function createEmptyInitStages() {
  const stages = {};
  for (let i = 0; i < INIT_STAGE_ORDER.length; i += 1) {
    const key = INIT_STAGE_ORDER[i];
    stages[key] = {
      key,
      label: INIT_STAGE_LABELS[key] || key,
      status: 'pending',
      startMs: null,
      endMs: null,
      durationMs: null,
      activeCpuMs: null,
      detail: null,
    };
  }
  return stages;
}

function createEmptyTransitionOverlayState() {
  return {
    isOpen: false,
    openCount: 0,
    readyCount: 0,
    completeCount: 0,
    timedOutCount: 0,
    lastOpenAtMs: null,
    lastReadyAtMs: null,
    lastCompleteAtMs: null,
    lastReadyDelayMs: null,
    lastTotalVisibleMs: null,
    lastTimedOut: false,
    lastReducedMotion: false,
  };
}

function createEmptyMinimapAndUiState(startNowMs = null) {
  return {
    trackingStartedAtMs: startNowMs,
    sessionMinimapPublishCount: 0,
    minimapSyncCallCount: 0,
    minimapSnapshotPublishCount: 0,
    minimapEnemyMarkerRefreshCount: 0,
    minimapTerrainRasterRebuildCount: 0,
    minimapTerrainRasterLastMs: 0,
    minimapTerrainRasterMaxMs: 0,
    minimapTerrainRasterTotalMs: 0,
    minimapTerrainBase64LastMs: 0,
    minimapTerrainBase64MaxMs: 0,
    minimapTerrainBase64TotalMs: 0,
    hudPublishCounts: {
      stamina: 0,
      flashlight: 0,
      weapon: 0,
      specialCamera: 0,
      total: 0,
    },
    reactHudUpdateCounts: {
      stamina: 0,
      flashlight: 0,
      weapon: 0,
      specialCamera: 0,
      minimapFrame: 0,
      total: 0,
    },
  };
}

function createNoopCollector() {
  const noop = () => {};
  return {
    enabled: false,
    setSessionMeta: noop,
    reset: noop,
    resetFrameIntervalBaseline: noop,
    beginInitCycle: () => 0,
    markInitStageSpan: noop,
    beginInitStage: noop,
    endInitStage: noop,
    addInitStageActiveCpu: noop,
    recordInitStageSlice: noop,
    recordGlMountToContext: noop,
    recordFrameSample: noop,
    recordRendererStats: noop,
    recordSessionHudPublish: noop,
    recordSessionMinimapPublish: noop,
    recordMinimapEvent: noop,
    recordUiHudEvent: noop,
    recordOverlayEvent: noop,
    attachAsActive: noop,
    detachIfActive: noop,
    getReport: () => null,
    logReport: () => null,
  };
}

// Active collector reference strictly gated on __DEV__ at runtime.
let activeDevCollector = null;
let preSessionOverlayState = null;

function syncGlobalDevPerfHandle() {
  if (typeof globalThis === 'undefined') return;
  if (!isDevDiagnosticsRuntime()) {
    if (globalThis.__ABYSS_PERF__) {
      try {
        delete globalThis.__ABYSS_PERF__;
      } catch {
        globalThis.__ABYSS_PERF__ = undefined;
      }
    }
    return;
  }

  if (!activeDevCollector) {
    if (globalThis.__ABYSS_PERF__) {
      try {
        delete globalThis.__ABYSS_PERF__;
      } catch {
        globalThis.__ABYSS_PERF__ = undefined;
      }
    }
    return;
  }

  globalThis.__ABYSS_PERF__ = {
    isEnabled: () => Boolean(activeDevCollector && activeDevCollector.enabled),
    getReport: () => (activeDevCollector ? activeDevCollector.getReport() : null),
    logReport: (label) =>
      activeDevCollector ? activeDevCollector.logReport(label) : null,
    reset: () => {
      if (activeDevCollector) {
        activeDevCollector.reset();
      }
    },
  };
}

export function getActivePerformanceDiagnostics() {
  if (!isDevDiagnosticsRuntime()) return null;
  if (activeDevCollector && activeDevCollector.enabled) {
    return activeDevCollector;
  }
  return null;
}

export function recordDevOverlayEvent(eventType, payload = null) {
  if (!isDevDiagnosticsRuntime()) return;
  if (activeDevCollector && activeDevCollector.enabled) {
    activeDevCollector.recordOverlayEvent(eventType, payload);
    return;
  }
  if (eventType === 'reset') {
    preSessionOverlayState = null;
    return;
  }
  if (!preSessionOverlayState) {
    preSessionOverlayState = createEmptyTransitionOverlayState();
  }
  applyOverlayEvent(preSessionOverlayState, eventType, payload, safePerfNow());
}

export function recordDevMinimapEvent(eventType, payload = null) {
  if (!isDevDiagnosticsRuntime()) return;
  if (activeDevCollector && activeDevCollector.enabled) {
    activeDevCollector.recordMinimapEvent(eventType, payload);
  }
}

export function recordDevUiHudEvent(eventType, payload = null) {
  if (!isDevDiagnosticsRuntime()) return;
  if (activeDevCollector && activeDevCollector.enabled) {
    activeDevCollector.recordUiHudEvent(eventType, payload);
  }
}

function applyOverlayEvent(target, eventType, payload, fallbackNowMs) {
  if (!target) return;
  const nowMs =
    Number.isFinite(payload?.nowMs) ? payload.nowMs : fallbackNowMs;
  if (eventType === 'open') {
    target.isOpen = true;
    target.openCount += 1;
    target.lastOpenAtMs = nowMs;
    target.lastReadyAtMs = null;
    target.lastCompleteAtMs = null;
    target.lastReadyDelayMs = null;
    target.lastTotalVisibleMs = null;
    target.lastTimedOut = false;
    target.lastReducedMotion = Boolean(payload?.reducedMotion);
  } else if (eventType === 'ready') {
    target.readyCount += 1;
    target.lastReadyAtMs = nowMs;
    if (Number.isFinite(target.lastOpenAtMs)) {
      target.lastReadyDelayMs = Math.max(0, nowMs - target.lastOpenAtMs);
    }
  } else if (eventType === 'complete') {
    target.isOpen = false;
    target.completeCount += 1;
    target.lastCompleteAtMs = nowMs;
    target.lastTimedOut = Boolean(payload?.timedOut);
    if (target.lastTimedOut) {
      target.timedOutCount += 1;
    }
    target.lastReducedMotion = Boolean(payload?.reducedMotion);
    if (Number.isFinite(target.lastOpenAtMs)) {
      target.lastTotalVisibleMs = Math.max(0, nowMs - target.lastOpenAtMs);
    }
  } else if (eventType === 'reset') {
    const fresh = createEmptyTransitionOverlayState();
    Object.assign(target, fresh);
  }
}

function roundStatValue(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Number(val.toFixed(3));
}

function formatSummaryLine(label, stats) {
  if (!stats || stats.count <= 0) {
    return `${label}: no samples`;
  }
  return `${label} (n=${stats.count}): avg=${roundStatValue(stats.avg)}ms med=${roundStatValue(stats.median)}ms p95=${roundStatValue(stats.p95)}ms max=${roundStatValue(stats.max)}ms`;
}

/**
 * Creates a development-only, non-persistent performance diagnostics collector
 * scoped cleanly to a single NativeSceneSession (with generation tokens across
 * restarts / level advances).
 */
export function createPerformanceDiagnostics(options = {}) {
  const enabled =
    typeof options.enabled === 'boolean'
      ? options.enabled
      : isDevDiagnosticsRuntime();

  if (!enabled) {
    return createNoopCollector();
  }

  const nowFn =
    typeof options.perfNow === 'function' ? options.perfNow : safePerfNow;
  const capacity =
    Number.isInteger(options.capacity) && options.capacity > 0
      ? options.capacity
      : PERF_SAMPLE_CAPACITY;

  const series = {
    frameIntervalMs: createRingSeries(capacity),
    frameTotalMs: createRingSeries(capacity),
    simulationTotalMs: createRingSeries(capacity),
    playerAndPhysicsMs: createRingSeries(capacity),
    mazeControllerMs: createRingSeries(capacity),
    hazardControllerMs: createRingSeries(capacity),
    enemyManagerMs: createRingSeries(capacity),
    minimapHudPublishMs: createRingSeries(capacity),
    renderTotalMs: createRingSeries(capacity),
    sceneRenderMs: createRingSeries(capacity),
    presentPassMs: createRingSeries(capacity),
    presentFrameMs: createRingSeries(capacity),
  };

  const sortScratch = new Float64Array(capacity);

  let sessionMeta = {
    sessionId: options.sessionId ?? 1,
    runId: options.runId ?? 0,
    presetId: options.presetId || 'performance',
    pixelRatioCap: options.pixelRatioCap ?? null,
    initCycleMode: 'cold_start',
    initCycleId: 0,
    glMountCount: 0,
  };

  let initGenerationToken = 0;
  let initCycleStartedAtMs = nowFn();
  let initStages = createEmptyInitStages();
  let rendererState = null;
  let rendererCountersMax = {
    sceneCalls: 0,
    sceneTriangles: 0,
    combinedCalls: 0,
    combinedTriangles: 0,
    geometries: 0,
    textures: 0,
    programs: 0,
  };
  let lastLoopFrameStartMs = null;
  let transitionOverlay = createEmptyTransitionOverlayState();
  if (preSessionOverlayState && preSessionOverlayState.openCount > 0) {
    transitionOverlay = { ...preSessionOverlayState };
    preSessionOverlayState = null;
  }
  let minimapAndUi = createEmptyMinimapAndUiState(nowFn());

  function setSessionMeta(partial = {}) {
    if (!partial || typeof partial !== 'object') return;
    if (partial.sessionId !== undefined) sessionMeta.sessionId = partial.sessionId;
    if (partial.runId !== undefined) sessionMeta.runId = partial.runId;
    if (partial.presetId !== undefined) sessionMeta.presetId = partial.presetId;
    if (partial.pixelRatioCap !== undefined) {
      sessionMeta.pixelRatioCap = partial.pixelRatioCap;
    }
    if (partial.glMountCount !== undefined) {
      sessionMeta.glMountCount = partial.glMountCount;
    }
  }

  function resetFrameStats() {
    lastLoopFrameStartMs = null;
    const keys = Object.keys(series);
    for (let i = 0; i < keys.length; i += 1) {
      resetRingSeries(series[keys[i]]);
    }
    rendererCountersMax = {
      sceneCalls: 0,
      sceneTriangles: 0,
      combinedCalls: 0,
      combinedTriangles: 0,
      geometries: 0,
      textures: 0,
      programs: 0,
    };
  }

  function reset({ keepInitStages = false } = {}) {
    resetFrameStats();
    minimapAndUi = createEmptyMinimapAndUiState(nowFn());
    if (!keepInitStages) {
      initGenerationToken += 1;
      initCycleStartedAtMs = nowFn();
      initStages = createEmptyInitStages();
    }
  }

  function resetFrameIntervalBaseline() {
    lastLoopFrameStartMs = null;
  }

  function beginInitCycle(mode = 'cold_start', meta = null) {
    initGenerationToken += 1;
    initCycleStartedAtMs = nowFn();
    initStages = createEmptyInitStages();
    sessionMeta.initCycleMode = mode || 'cold_start';
    sessionMeta.initCycleId = initGenerationToken;
    if (meta && typeof meta === 'object') {
      setSessionMeta(meta);
    }
    if (mode === 'maze_swap') {
      // Isolate frame and UI/minimap baselines across maze rebuilds so prior
      // run samples or timers never bleed into the rebuilt level diagnostics.
      resetFrameStats();
      minimapAndUi = createEmptyMinimapAndUiState(nowFn());
    }
    return initGenerationToken;
  }

  function isValidToken(token) {
    return token === undefined || token === null || token === initGenerationToken;
  }

  function beginInitStage(stageKey, token = null, startMsOverride = null) {
    if (!isValidToken(token)) return;
    const stage = initStages[stageKey];
    if (!stage) return;
    const startMs =
      typeof startMsOverride === 'number' && Number.isFinite(startMsOverride)
        ? startMsOverride
        : nowFn();
    stage.status = 'in_progress';
    stage.startMs = startMs;
    stage.endMs = null;
    stage.durationMs = null;
  }

  function endInitStage(
    stageKey,
    token = null,
    { status = 'completed', endMsOverride = null, detail = null } = {}
  ) {
    if (!isValidToken(token)) return;
    const stage = initStages[stageKey];
    if (!stage) return;
    const endMs =
      typeof endMsOverride === 'number' && Number.isFinite(endMsOverride)
        ? endMsOverride
        : nowFn();
    stage.status = status;
    stage.endMs = endMs;
    if (typeof stage.startMs === 'number' && Number.isFinite(stage.startMs)) {
      stage.durationMs = Math.max(0, endMs - stage.startMs);
    } else if (stage.activeCpuMs !== null) {
      stage.durationMs = stage.activeCpuMs;
    }
    if (detail !== undefined && detail !== null) {
      stage.detail = detail;
    }
  }

  function markInitStageSpan(
    stageKey,
    startMs,
    endMs,
    { token = null, status = 'completed', activeCpuMs = null, detail = null } = {}
  ) {
    if (!isValidToken(token)) return;
    const stage = initStages[stageKey];
    if (!stage) return;
    const validStart =
      typeof startMs === 'number' && Number.isFinite(startMs) ? startMs : null;
    const validEnd =
      typeof endMs === 'number' && Number.isFinite(endMs) ? endMs : nowFn();
    stage.status = status;
    stage.startMs = validStart;
    stage.endMs = validEnd;
    stage.durationMs =
      validStart !== null ? Math.max(0, validEnd - validStart) : null;
    if (typeof activeCpuMs === 'number' && Number.isFinite(activeCpuMs)) {
      stage.activeCpuMs = Math.max(0, activeCpuMs);
    }
    if (detail !== undefined && detail !== null) {
      stage.detail = detail;
    }
  }

  function addInitStageActiveCpu(stageKey, durationMs, token = null, detail = null) {
    if (!isValidToken(token)) return;
    const stage = initStages[stageKey];
    if (!stage) return;
    if (typeof durationMs === 'number' && Number.isFinite(durationMs)) {
      const safe = Math.max(0, durationMs);
      stage.activeCpuMs = (stage.activeCpuMs || 0) + safe;
      if (stage.status === 'pending') {
        stage.status = 'completed';
      }
      if (stage.durationMs === null) {
        stage.durationMs = stage.activeCpuMs;
      }
    }
    if (detail !== undefined && detail !== null) {
      stage.detail = detail;
    }
  }

  function recordInitStageSlice(
    stageKey,
    startMs,
    endMs,
    token = null,
    detail = null
  ) {
    if (!isValidToken(token)) return;
    const stage = initStages[stageKey];
    if (!stage) return;
    const hasStart = typeof startMs === 'number' && Number.isFinite(startMs);
    const hasEnd = typeof endMs === 'number' && Number.isFinite(endMs);
    if (hasStart) {
      stage.startMs =
        typeof stage.startMs === 'number' && Number.isFinite(stage.startMs)
          ? Math.min(stage.startMs, startMs)
          : startMs;
    }
    if (hasEnd) {
      stage.endMs =
        typeof stage.endMs === 'number' && Number.isFinite(stage.endMs)
          ? Math.max(stage.endMs, endMs)
          : endMs;
    }
    if (hasStart && hasEnd) {
      const sliceDuration = Math.max(0, endMs - startMs);
      stage.activeCpuMs = (stage.activeCpuMs || 0) + sliceDuration;
    }
    if (
      typeof stage.startMs === 'number' &&
      Number.isFinite(stage.startMs) &&
      typeof stage.endMs === 'number' &&
      Number.isFinite(stage.endMs)
    ) {
      stage.durationMs = Math.max(0, stage.endMs - stage.startMs);
    } else if (stage.activeCpuMs !== null) {
      stage.durationMs = stage.activeCpuMs;
    }
    if (stage.status === 'pending') {
      stage.status = 'completed';
    }
    if (detail !== undefined && detail !== null) {
      stage.detail = detail;
    }
  }

  function recordGlMountToContext(mountStartMs, contextCreatedMs, detail = null) {
    if (
      typeof mountStartMs !== 'number' ||
      !Number.isFinite(mountStartMs) ||
      typeof contextCreatedMs !== 'number' ||
      !Number.isFinite(contextCreatedMs)
    ) {
      return;
    }
    markInitStageSpan('glMountToContext', mountStartMs, contextCreatedMs, {
      token: initGenerationToken,
      status: 'completed',
      detail,
    });
  }

  function recordRendererStats(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    rendererState = snapshot;
    const info = snapshot.rendererInfo;
    if (info) {
      const sceneCalls = Number(info.scene?.calls) || 0;
      const sceneTris = Number(info.scene?.triangles) || 0;
      const combinedCalls = Number(info.combinedFrame?.calls) || sceneCalls;
      const combinedTris =
        Number(info.combinedFrame?.triangles) || sceneTris;
      const geos = Number(info.memory?.geometries) || 0;
      const texs = Number(info.memory?.textures) || 0;
      const progs = Number(info.programsCount) || 0;

      if (sceneCalls > rendererCountersMax.sceneCalls) {
        rendererCountersMax.sceneCalls = sceneCalls;
      }
      if (sceneTris > rendererCountersMax.sceneTriangles) {
        rendererCountersMax.sceneTriangles = sceneTris;
      }
      if (combinedCalls > rendererCountersMax.combinedCalls) {
        rendererCountersMax.combinedCalls = combinedCalls;
      }
      if (combinedTris > rendererCountersMax.combinedTriangles) {
        rendererCountersMax.combinedTriangles = combinedTris;
      }
      if (geos > rendererCountersMax.geometries) {
        rendererCountersMax.geometries = geos;
      }
      if (texs > rendererCountersMax.textures) {
        rendererCountersMax.textures = texs;
      }
      if (progs > rendererCountersMax.programs) {
        rendererCountersMax.programs = progs;
      }
    }
  }

  function recordFrameSample(sample) {
    if (!sample || typeof sample !== 'object') return;
    const frameStartMs = sample.frameStartMs;
    if (
      sample.isLoopFrame &&
      typeof frameStartMs === 'number' &&
      Number.isFinite(frameStartMs)
    ) {
      if (
        lastLoopFrameStartMs !== null &&
        frameStartMs >= lastLoopFrameStartMs
      ) {
        const interval = frameStartMs - lastLoopFrameStartMs;
        // Ignore implausibly tiny duplicate callbacks (<0.1ms) only? Keep all real >=0ms intervals!
        pushRingSample(series.frameIntervalMs, interval);
      }
      lastLoopFrameStartMs = frameStartMs;
    }

    pushRingSample(series.frameTotalMs, sample.frameTotalMs);
    pushRingSample(series.simulationTotalMs, sample.simulationTotalMs);
    pushRingSample(series.playerAndPhysicsMs, sample.playerAndPhysicsMs);
    pushRingSample(series.mazeControllerMs, sample.mazeControllerMs);
    pushRingSample(series.hazardControllerMs, sample.hazardControllerMs);
    pushRingSample(series.enemyManagerMs, sample.enemyManagerMs);
    pushRingSample(series.minimapHudPublishMs, sample.minimapHudPublishMs);
    pushRingSample(series.renderTotalMs, sample.renderTotalMs);
    pushRingSample(series.sceneRenderMs, sample.sceneRenderMs);
    pushRingSample(series.presentPassMs, sample.presentPassMs);
    pushRingSample(series.presentFrameMs, sample.presentFrameMs);
  }

  function recordSessionHudPublish(channel) {
    if (!minimapAndUi?.hudPublishCounts) return;
    if (
      channel === 'stamina' ||
      channel === 'flashlight' ||
      channel === 'weapon' ||
      channel === 'specialCamera'
    ) {
      minimapAndUi.hudPublishCounts[channel] += 1;
      minimapAndUi.hudPublishCounts.total += 1;
    }
  }

  function recordSessionMinimapPublish() {
    if (!minimapAndUi) return;
    minimapAndUi.sessionMinimapPublishCount += 1;
  }

  function recordMinimapEvent(eventType, payload = null) {
    if (!minimapAndUi) return;
    if (eventType === 'syncCall') {
      minimapAndUi.minimapSyncCallCount += 1;
    } else if (eventType === 'snapshotPublish') {
      minimapAndUi.minimapSnapshotPublishCount += 1;
    } else if (eventType === 'enemyMarkerRefresh') {
      minimapAndUi.minimapEnemyMarkerRefreshCount += 1;
    } else if (eventType === 'terrainRasterRebuild') {
      minimapAndUi.minimapTerrainRasterRebuildCount += 1;
      const totalMs = Number(payload?.rasterMs);
      const base64Ms = Number(payload?.base64Ms);
      if (Number.isFinite(totalMs) && totalMs >= 0) {
        minimapAndUi.minimapTerrainRasterLastMs = totalMs;
        minimapAndUi.minimapTerrainRasterTotalMs += totalMs;
        if (totalMs > minimapAndUi.minimapTerrainRasterMaxMs) {
          minimapAndUi.minimapTerrainRasterMaxMs = totalMs;
        }
      }
      if (Number.isFinite(base64Ms) && base64Ms >= 0) {
        minimapAndUi.minimapTerrainBase64LastMs = base64Ms;
        minimapAndUi.minimapTerrainBase64TotalMs += base64Ms;
        if (base64Ms > minimapAndUi.minimapTerrainBase64MaxMs) {
          minimapAndUi.minimapTerrainBase64MaxMs = base64Ms;
        }
      }
    }
  }

  function recordUiHudEvent(eventType) {
    if (!minimapAndUi?.reactHudUpdateCounts) return;
    if (
      eventType === 'stamina' ||
      eventType === 'flashlight' ||
      eventType === 'weapon' ||
      eventType === 'specialCamera' ||
      eventType === 'minimapFrame'
    ) {
      minimapAndUi.reactHudUpdateCounts[eventType] += 1;
      if (eventType !== 'minimapFrame') {
        minimapAndUi.reactHudUpdateCounts.total += 1;
      }
    }
  }

  function recordOverlayEvent(eventType, payload = null) {
    applyOverlayEvent(transitionOverlay, eventType, payload, nowFn());
  }

  function getReport(liveRendererSnapshot = null) {
    const activeRenderer = liveRendererSnapshot || rendererState || null;
    if (liveRendererSnapshot) {
      recordRendererStats(liveRendererSnapshot);
    }

    const frameStats = {
      sampleCapacity: capacity,
      frameIntervalMs: computeSeriesStats(
        series.frameIntervalMs.values,
        series.frameIntervalMs.count,
        sortScratch
      ),
      frameTotalMs: computeSeriesStats(
        series.frameTotalMs.values,
        series.frameTotalMs.count,
        sortScratch
      ),
      simulationTotalMs: computeSeriesStats(
        series.simulationTotalMs.values,
        series.simulationTotalMs.count,
        sortScratch
      ),
      renderTotalMs: computeSeriesStats(
        series.renderTotalMs.values,
        series.renderTotalMs.count,
        sortScratch
      ),
      sceneRenderMs: computeSeriesStats(
        series.sceneRenderMs.values,
        series.sceneRenderMs.count,
        sortScratch
      ),
      presentPassMs: computeSeriesStats(
        series.presentPassMs.values,
        series.presentPassMs.count,
        sortScratch
      ),
      presentFrameMs: computeSeriesStats(
        series.presentFrameMs.values,
        series.presentFrameMs.count,
        sortScratch
      ),
      breakdownMs: {
        playerAndPhysicsMs: computeSeriesStats(
          series.playerAndPhysicsMs.values,
          series.playerAndPhysicsMs.count,
          sortScratch
        ),
        mazeControllerMs: computeSeriesStats(
          series.mazeControllerMs.values,
          series.mazeControllerMs.count,
          sortScratch
        ),
        hazardControllerMs: computeSeriesStats(
          series.hazardControllerMs.values,
          series.hazardControllerMs.count,
          sortScratch
        ),
        enemyManagerMs: computeSeriesStats(
          series.enemyManagerMs.values,
          series.enemyManagerMs.count,
          sortScratch
        ),
        minimapHudPublishMs: computeSeriesStats(
          series.minimapHudPublishMs.values,
          series.minimapHudPublishMs.count,
          sortScratch
        ),
      },
      estimatedFps: 0,
      jsBudgetFpsCeiling: 0,
    };

    if (
      frameStats.frameIntervalMs.count > 0 &&
      frameStats.frameIntervalMs.avg > 0
    ) {
      frameStats.estimatedFps = 1000 / frameStats.frameIntervalMs.avg;
    }
    if (frameStats.frameTotalMs.count > 0 && frameStats.frameTotalMs.avg > 0) {
      frameStats.jsBudgetFpsCeiling = 1000 / frameStats.frameTotalMs.avg;
    }

    const stagesReport = {};
    for (let i = 0; i < INIT_STAGE_ORDER.length; i += 1) {
      const k = INIT_STAGE_ORDER[i];
      const s = initStages[k];
      stagesReport[k] = { ...s };
    }

    const nowMs = nowFn();
    const trackingWindowMs =
      typeof minimapAndUi.trackingStartedAtMs === 'number' &&
      Number.isFinite(minimapAndUi.trackingStartedAtMs)
        ? Math.max(0, nowMs - minimapAndUi.trackingStartedAtMs)
        : 0;
    const trackingSec = trackingWindowMs > 0 ? trackingWindowMs / 1000 : 0;
    const rateOf = (count) => (trackingSec > 0 ? count / trackingSec : 0);

    const rasterCount = minimapAndUi.minimapTerrainRasterRebuildCount;
    const minimapAndUiReport = {
      trackingWindowMs,
      trackingWindowSec: trackingSec,
      sessionMinimapPublishCount: minimapAndUi.sessionMinimapPublishCount,
      sessionMinimapPublishHz: rateOf(minimapAndUi.sessionMinimapPublishCount),
      minimapSyncCallCount: minimapAndUi.minimapSyncCallCount,
      minimapSyncCallHz: rateOf(minimapAndUi.minimapSyncCallCount),
      minimapSnapshotPublishCount: minimapAndUi.minimapSnapshotPublishCount,
      minimapSnapshotPublishHz: rateOf(minimapAndUi.minimapSnapshotPublishCount),
      minimapEnemyMarkerRefreshCount: minimapAndUi.minimapEnemyMarkerRefreshCount,
      minimapEnemyMarkerRefreshHz: rateOf(
        minimapAndUi.minimapEnemyMarkerRefreshCount
      ),
      minimapTerrainRasterRebuildCount: rasterCount,
      minimapTerrainRasterLastMs: minimapAndUi.minimapTerrainRasterLastMs,
      minimapTerrainRasterAvgMs:
        rasterCount > 0 ? minimapAndUi.minimapTerrainRasterTotalMs / rasterCount : 0,
      minimapTerrainRasterMaxMs: minimapAndUi.minimapTerrainRasterMaxMs,
      minimapTerrainBase64LastMs: minimapAndUi.minimapTerrainBase64LastMs,
      minimapTerrainBase64AvgMs:
        rasterCount > 0 ? minimapAndUi.minimapTerrainBase64TotalMs / rasterCount : 0,
      minimapTerrainBase64MaxMs: minimapAndUi.minimapTerrainBase64MaxMs,
      hudPublishCounts: { ...minimapAndUi.hudPublishCounts },
      hudPublishHz: {
        stamina: rateOf(minimapAndUi.hudPublishCounts.stamina),
        flashlight: rateOf(minimapAndUi.hudPublishCounts.flashlight),
        weapon: rateOf(minimapAndUi.hudPublishCounts.weapon),
        specialCamera: rateOf(minimapAndUi.hudPublishCounts.specialCamera),
        total: rateOf(minimapAndUi.hudPublishCounts.total),
      },
      reactHudUpdateCounts: { ...minimapAndUi.reactHudUpdateCounts },
      reactHudUpdateHz: {
        stamina: rateOf(minimapAndUi.reactHudUpdateCounts.stamina),
        flashlight: rateOf(minimapAndUi.reactHudUpdateCounts.flashlight),
        weapon: rateOf(minimapAndUi.reactHudUpdateCounts.weapon),
        specialCamera: rateOf(minimapAndUi.reactHudUpdateCounts.specialCamera),
        minimapFrame: rateOf(minimapAndUi.reactHudUpdateCounts.minimapFrame),
        total: rateOf(minimapAndUi.reactHudUpdateCounts.total),
      },
    };

    return {
      enabled: true,
      session: { ...sessionMeta },
      timingSemanticsNote: TIMING_SEMANTICS_NOTE,
      renderer: activeRenderer
        ? {
            ...activeRenderer,
            peakRendererCounters: { ...rendererCountersMax },
          }
        : null,
      frames: frameStats,
      initStages: {
        cycleMode: sessionMeta.initCycleMode,
        cycleId: sessionMeta.initCycleId,
        cycleStartedAtMs: initCycleStartedAtMs,
        stages: stagesReport,
      },
      transitionOverlay: { ...transitionOverlay },
      minimapAndUi: minimapAndUiReport,
      limitations: [
        TIMING_SEMANTICS_NOTE,
        'Async scene initialization cooperative yields (~8ms checkpoints) mean stage wall-clock spans include cooperative JS event-loop yield gaps; see activeCpuMs for cumulative JS construction time.',
        'Diagnostics remain purely in-memory in __DEV__ and are never persisted or transmitted.',
      ],
    };
  }

  function logReport(label = 'BASELINE') {
    const report = getReport();
    if (!report) return null;
    const r = report.renderer;
    const f = report.frames;
    const m = report.minimapAndUi;
    const lines = [
      `=== THE ABYSS PERF [${label}] preset=${report.session.presetId} runId=${report.session.runId} ===`,
      r
        ? `Renderer: dpr=${roundStatValue(r.devicePixelRatio)} cap=${roundStatValue(r.pixelRatioCap)} logical=${r.logicalWidth}x${r.logicalHeight} buffer=${r.bufferWidth}x${r.bufferHeight} render=${r.renderWidth}x${r.renderHeight} scale=${roundStatValue(r.renderScale)} scaledRT=${r.offscreenRenderTargetActive} rtType=${r.renderTargetType || 'none'} halfFloat=${r.usesHalfFloatType} failed=${r.scaledTargetFailed} presentPass=${r.presentationPassActive} precision=${r.precision} toneMapping=${r.toneMapping} antialias=${r.antialias} shadows=${r.shadowsEnabled}`
        : 'Renderer: unavailable',
      r?.rendererInfo
        ? `Draw/Mem: sceneCalls=${r.rendererInfo.scene.calls} sceneTris=${r.rendererInfo.scene.triangles} presentCalls=${r.rendererInfo.presentPass.calls} presentTris=${r.rendererInfo.presentPass.triangles} geos=${r.rendererInfo.memory.geometries} texs=${r.rendererInfo.memory.textures} progs=${r.rendererInfo.programsCount}`
        : 'Draw/Mem: unavailable',
      `Frames: estFPS=${roundStatValue(f.estimatedFps)} jsCeilingFPS=${roundStatValue(f.jsBudgetFpsCeiling)} | ${formatSummaryLine('interval', f.frameIntervalMs)}`,
      `Totals: ${formatSummaryLine('frameJS', f.frameTotalMs)} | ${formatSummaryLine('simJS', f.simulationTotalMs)} | ${formatSummaryLine('renderJS', f.renderTotalMs)}`,
      `Render Sub: ${formatSummaryLine('sceneRender', f.sceneRenderMs)} | ${formatSummaryLine('presentPass', f.presentPassMs)} | ${formatSummaryLine('endFrameEXP', f.presentFrameMs)}`,
      `Sim Sub: ${formatSummaryLine('player/phys', f.breakdownMs.playerAndPhysicsMs)} | ${formatSummaryLine('mazeCtrl', f.breakdownMs.mazeControllerMs)} | ${formatSummaryLine('hazards', f.breakdownMs.hazardControllerMs)} | ${formatSummaryLine('enemies', f.breakdownMs.enemyManagerMs)} | ${formatSummaryLine('hud/minimap', f.breakdownMs.minimapHudPublishMs)}`,
      `Minimap/UI (${roundStatValue(m.trackingWindowSec)}s): sessionMinimap=${m.sessionMinimapPublishCount} (${roundStatValue(m.sessionMinimapPublishHz)}/s) sync=${m.minimapSyncCallCount} snaps=${m.minimapSnapshotPublishCount} (${roundStatValue(m.minimapSnapshotPublishHz)}/s) enemyRefresh=${m.minimapEnemyMarkerRefreshCount} rasterRebuilds=${m.minimapTerrainRasterRebuildCount} (last=${roundStatValue(m.minimapTerrainRasterLastMs)}ms b64Last=${roundStatValue(m.minimapTerrainBase64LastMs)}ms) reactHud=${m.reactHudUpdateCounts.total} (${roundStatValue(m.reactHudUpdateHz.total)}/s)`,
      'Init Stages:',
    ];
    for (let i = 0; i < INIT_STAGE_ORDER.length; i += 1) {
      const s = report.initStages.stages[INIT_STAGE_ORDER[i]];
      lines.push(
        `  - ${s.key}: status=${s.status} span=${s.durationMs !== null ? `${roundStatValue(s.durationMs)}ms` : 'n/a'}${s.activeCpuMs !== null ? ` cpu=${roundStatValue(s.activeCpuMs)}ms` : ''}${s.detail ? ` (${s.detail})` : ''}`
      );
    }
    if (report.transitionOverlay.openCount > 0) {
      lines.push(
        `TransitionOverlay: open=${report.transitionOverlay.openCount} readyDelay=${report.transitionOverlay.lastReadyDelayMs !== null ? `${roundStatValue(report.transitionOverlay.lastReadyDelayMs)}ms` : 'n/a'} visible=${report.transitionOverlay.lastTotalVisibleMs !== null ? `${roundStatValue(report.transitionOverlay.lastTotalVisibleMs)}ms` : 'n/a'} timedOut=${report.transitionOverlay.lastTimedOut}`
      );
    }
    console.info(lines.join('\n'));
    return report;
  }

  const collector = {
    enabled: true,
    setSessionMeta,
    reset,
    resetFrameIntervalBaseline,
    beginInitCycle,
    beginInitStage,
    endInitStage,
    markInitStageSpan,
    addInitStageActiveCpu,
    recordInitStageSlice,
    recordGlMountToContext,
    recordRendererStats,
    recordFrameSample,
    recordSessionHudPublish,
    recordSessionMinimapPublish,
    recordMinimapEvent,
    recordUiHudEvent,
    recordOverlayEvent,
    getReport,
    logReport,
    attachAsActive() {
      if (!isDevDiagnosticsRuntime()) {
        syncGlobalDevPerfHandle();
        return;
      }
      activeDevCollector = collector;
      if (preSessionOverlayState) {
        if (transitionOverlay.openCount === 0 && transitionOverlay.readyCount === 0) {
          Object.assign(transitionOverlay, preSessionOverlayState);
        }
        preSessionOverlayState = null;
      }
      syncGlobalDevPerfHandle();
    },
    detachIfActive() {
      if (activeDevCollector === collector) {
        activeDevCollector = null;
        preSessionOverlayState = null;
      }
      syncGlobalDevPerfHandle();
    },
  };

  return collector;
}
