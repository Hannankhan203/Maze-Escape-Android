import {
  RENDER_QUALITY_PRESETS,
  resolveRenderConfig,
} from '../../src/game/three/renderConfig';

const mockState = {
  devicePixelRatio: 2,
  platformOS: 'android',
  rendererInstance: null,
  renderTargetShouldThrow: false,
  renderTargetSetSizeShouldThrow: false,
  setRenderTargetShouldThrow: false,
  createdRenderTargets: [],
  webgl2Supported: true,
};

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockState.platformOS;
    },
  },
  PixelRatio: {
    get: () => mockState.devicePixelRatio,
  },
}));

jest.mock('three', () => {
  class MockBufferAttribute {
    constructor(array, itemSize) {
      this.array = array;
      this.itemSize = itemSize;
    }
  }

  class MockBufferGeometry {
    constructor() {
      this.attributes = {};
      this.disposed = false;
    }
    setAttribute(name, attr) {
      this.attributes[name] = attr;
    }
    dispose() {
      this.disposed = true;
    }
  }

  class MockMeshBasicMaterial {
    constructor(options = {}) {
      Object.assign(this, options);
      this.needsUpdate = false;
      this.disposed = false;
    }
    dispose() {
      this.disposed = true;
    }
  }

  class MockMesh {
    constructor(geometry, material) {
      this.geometry = geometry;
      this.material = material;
      this.name = '';
      this.frustumCulled = true;
      this.matrixAutoUpdate = true;
      this.updateMatrix = jest.fn();
    }
  }

  class MockOrthographicCamera {
    constructor() {
      this.matrixAutoUpdate = true;
      this.updateProjectionMatrix = jest.fn();
      this.updateMatrixWorld = jest.fn();
    }
  }

  class MockColor {
    constructor(hex) {
      this.hex = hex;
    }
  }

  class MockScene {
    constructor() {
      this.background = null;
      this.fog = null;
      this.matrixWorldAutoUpdate = true;
      this.children = [];
    }
    add(obj) {
      this.children.push(obj);
    }
    remove(obj) {
      this.children = this.children.filter((c) => c !== obj);
    }
  }

  class MockWebGLRenderTarget {
    constructor(width, height, options = {}) {
      if (mockState.renderTargetShouldThrow) {
        throw new Error('HalfFloat render target allocation failed');
      }
      this.width = width;
      this.height = height;
      this.options = options;
      this.texture = { name: '' };
      this.disposed = false;
      this.setSize = jest.fn((nextWidth, nextHeight) => {
        if (mockState.renderTargetSetSizeShouldThrow) {
          throw new Error('Render target resize failed');
        }
        this.width = nextWidth;
        this.height = nextHeight;
      });
      this.dispose = jest.fn(() => {
        this.disposed = true;
      });
      mockState.createdRenderTargets.push(this);
    }
  }

  class MockWebGLRenderer {
    constructor() {
      this.outputColorSpace = null;
      this.toneMapping = null;
      this.toneMappingExposure = 1;
      this.shadowMap = { enabled: false, type: null, autoUpdate: true };
      this.autoClear = true;
      this.autoClearColor = true;
      this.autoClearDepth = true;
      this.capabilities = { isWebGL2: true };
      this.extensions = {
        has: jest.fn(() => mockState.webgl2Supported),
      };
      this.renderLists = { dispose: jest.fn() };
      this.setClearColor = jest.fn();
      this.clear = jest.fn();
      this.setPixelRatio = jest.fn();
      this.setSize = jest.fn();
      this.setViewport = jest.fn();
      this.setScissorTest = jest.fn();
      this.compile = jest.fn();
      this.render = jest.fn();
      this.dispose = jest.fn();
      this.setRenderTarget = jest.fn((target) => {
        if (target && mockState.setRenderTargetShouldThrow) {
          throw new Error('setRenderTarget driver failure');
        }
      });
      mockState.rendererInstance = this;
    }
  }

  return {
    ACESFilmicToneMapping: 4,
    SRGBColorSpace: 'srgb',
    PCFShadowMap: 1,
    LinearFilter: 1006,
    RGBAFormat: 1023,
    UnsignedByteType: 1009,
    HalfFloatType: 1016,
    DoubleSide: 2,
    NoBlending: 0,
    MathUtils: {
      degToRad: (deg) => (deg * Math.PI) / 180,
      radToDeg: (rad) => (rad * 180) / Math.PI,
    },
    BufferAttribute: MockBufferAttribute,
    BufferGeometry: MockBufferGeometry,
    MeshBasicMaterial: MockMeshBasicMaterial,
    Mesh: MockMesh,
    OrthographicCamera: MockOrthographicCamera,
    Color: MockColor,
    Scene: MockScene,
    WebGLRenderer: MockWebGLRenderer,
    WebGLRenderTarget: MockWebGLRenderTarget,
  };
});

import {
  createExpoWebGLRenderer,
  validateScaledFramebufferStatus,
} from '../../src/game/three/glRendererAdapter';

const GL_CONSTANTS = {
  FRAMEBUFFER: 36160,
  FRAMEBUFFER_COMPLETE: 36053,
  FRAMEBUFFER_INCOMPLETE_ATTACHMENT: 36054,
  FRAMEBUFFER_INCOMPLETE_MISSING_ATTACHMENT: 36055,
  FRAMEBUFFER_INCOMPLETE_DIMENSIONS: 36057,
  FRAMEBUFFER_UNSUPPORTED: 36061,
  RGBA: 6408,
  UNSIGNED_BYTE: 5121,
  UNPACK_FLIP_Y_WEBGL: 37440,
  UNPACK_ALIGNMENT: 3317,
};

function createMockGl(overrides = {}) {
  return {
    ...GL_CONSTANTS,
    drawingBufferWidth: 1600,
    drawingBufferHeight: 720,
    isContextLost: jest.fn(() => false),
    getContextAttributes: jest.fn(() => ({ alpha: false })),
    checkFramebufferStatus: jest.fn(() => GL_CONSTANTS.FRAMEBUFFER_COMPLETE),
    readPixels: jest.fn((_x, _y, _w, _h, _fmt, _type, buf) => {
      // Simulate a legitimate pure black horror-scene center pixel.
      buf[0] = 0;
      buf[1] = 0;
      buf[2] = 0;
      buf[3] = 255;
    }),
    endFrameEXP: jest.fn(),
    ...overrides,
  };
}

function resetMocks() {
  mockState.devicePixelRatio = 2;
  mockState.platformOS = 'android';
  mockState.rendererInstance = null;
  mockState.renderTargetShouldThrow = false;
  mockState.renderTargetSetSizeShouldThrow = false;
  mockState.setRenderTargetShouldThrow = false;
  mockState.createdRenderTargets = [];
  mockState.webgl2Supported = true;
}

describe('validateScaledFramebufferStatus', () => {
  beforeEach(resetMocks);

  it('reports complete when checkFramebufferStatus returns FRAMEBUFFER_COMPLETE', () => {
    const gl = createMockGl();
    expect(validateScaledFramebufferStatus(gl)).toEqual({
      state: 'complete',
      status: GL_CONSTANTS.FRAMEBUFFER_COMPLETE,
      reason: null,
    });
    expect(gl.checkFramebufferStatus).toHaveBeenCalledTimes(1);
    expect(gl.checkFramebufferStatus).toHaveBeenCalledWith(GL_CONSTANTS.FRAMEBUFFER);
  });

  it('reports incomplete for verified non-zero non-complete framebuffer statuses', () => {
    const incompleteStatuses = [
      GL_CONSTANTS.FRAMEBUFFER_INCOMPLETE_ATTACHMENT,
      GL_CONSTANTS.FRAMEBUFFER_INCOMPLETE_MISSING_ATTACHMENT,
      GL_CONSTANTS.FRAMEBUFFER_INCOMPLETE_DIMENSIONS,
      GL_CONSTANTS.FRAMEBUFFER_UNSUPPORTED,
    ];

    for (const status of incompleteStatuses) {
      const gl = createMockGl({
        checkFramebufferStatus: jest.fn(() => status),
      });
      expect(validateScaledFramebufferStatus(gl)).toEqual({
        state: 'incomplete',
        status,
        reason: 'framebuffer_incomplete',
      });
    }
  });

  it('reports inconclusive when GL context is missing or validation API/constants are unsupported', () => {
    expect(validateScaledFramebufferStatus(null)).toEqual({
      state: 'inconclusive',
      status: null,
      reason: 'unsupported_api',
    });
    expect(
      validateScaledFramebufferStatus(createMockGl({ checkFramebufferStatus: undefined }))
    ).toEqual({
      state: 'inconclusive',
      status: null,
      reason: 'unsupported_api',
    });
    expect(
      validateScaledFramebufferStatus(createMockGl({ FRAMEBUFFER: undefined }))
    ).toEqual({
      state: 'inconclusive',
      status: null,
      reason: 'unsupported_api',
    });
    expect(
      validateScaledFramebufferStatus(createMockGl({ FRAMEBUFFER_COMPLETE: undefined }))
    ).toEqual({
      state: 'inconclusive',
      status: null,
      reason: 'unsupported_api',
    });
  });

  it('reports inconclusive without treating driver exceptions or status 0 as incomplete', () => {
    const throwingGl = createMockGl({
      checkFramebufferStatus: jest.fn(() => {
        throw new Error('driver query unsupported');
      }),
    });
    expect(validateScaledFramebufferStatus(throwingGl)).toEqual({
      state: 'inconclusive',
      status: null,
      reason: 'exception',
    });

    const zeroGl = createMockGl({
      checkFramebufferStatus: jest.fn(() => 0),
    });
    expect(validateScaledFramebufferStatus(zeroGl)).toEqual({
      state: 'inconclusive',
      status: 0,
      reason: 'gl_error_status',
    });

    const nanGl = createMockGl({
      checkFramebufferStatus: jest.fn(() => NaN),
    });
    expect(validateScaledFramebufferStatus(nanGl)).toEqual({
      state: 'inconclusive',
      status: null,
      reason: 'gl_error_status',
    });
  });

  it('reports context_lost when isContextLost is true before or during validation', () => {
    const lostBeforeGl = createMockGl({
      isContextLost: jest.fn(() => true),
    });
    expect(validateScaledFramebufferStatus(lostBeforeGl)).toEqual({
      state: 'inconclusive',
      status: null,
      reason: 'context_lost',
    });
    expect(lostBeforeGl.checkFramebufferStatus).not.toHaveBeenCalled();

    let lost = false;
    const lostDuringThrowGl = createMockGl({
      isContextLost: jest.fn(() => lost),
      checkFramebufferStatus: jest.fn(() => {
        lost = true;
        throw new Error('context lost');
      }),
    });
    expect(validateScaledFramebufferStatus(lostDuringThrowGl)).toEqual({
      state: 'inconclusive',
      status: null,
      reason: 'context_lost',
    });

    const lostCheckThrowsGl = createMockGl({
      isContextLost: jest.fn(() => {
        throw new Error('query failed');
      }),
    });
    expect(validateScaledFramebufferStatus(lostCheckThrowsGl)).toEqual({
      state: 'inconclusive',
      status: null,
      reason: 'context_lost',
    });
  });
});

describe('createExpoWebGLRenderer scaled render-target health detection', () => {
  beforeEach(resetMocks);

  it('never calls gl.readPixels and keeps scaled rendering active across dark/black frames on balanced', () => {
    const gl = createMockGl();
    const renderConfig = resolveRenderConfig({ qualityPreset: 'balanced' });
    const adapter = createExpoWebGLRenderer({
      gl,
      renderConfig,
      layoutWidth: 800,
      layoutHeight: 360,
    });
    const scene = {};
    const camera = {};

    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(true);

    // Render well beyond the old 2-frame readback trigger threshold.
    for (let i = 0; i < 6; i += 1) {
      adapter.renderScene(scene, camera);
    }

    expect(gl.readPixels).not.toHaveBeenCalled();
    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(true);
    expect(adapter.getMetrics().renderWidth).toBe(1000);
    expect(adapter.getMetrics().renderHeight).toBe(450);
    // checkFramebufferStatus must run once, not per frame.
    expect(gl.checkFramebufferStatus).toHaveBeenCalledTimes(1);
    // Each frame renders scene into scaled target + presents fullscreen triangle.
    expect(mockState.rendererInstance.render).toHaveBeenCalledTimes(12);
    expect(mockState.createdRenderTargets[0].disposed).toBe(false);
  });

  it('activates fallback on verified incomplete framebuffer status and stops retrying scaled target', () => {
    const gl = createMockGl({
      checkFramebufferStatus: jest.fn(
        () => GL_CONSTANTS.FRAMEBUFFER_INCOMPLETE_ATTACHMENT
      ),
    });
    const renderConfig = resolveRenderConfig({ qualityPreset: 'balanced' });
    const adapter = createExpoWebGLRenderer({
      gl,
      renderConfig,
      layoutWidth: 800,
      layoutHeight: 360,
    });
    const scene = {};
    const camera = {};

    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(true);

    adapter.renderScene(scene, camera);
    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(false);
    expect(adapter.getMetrics().renderScale).toBe(1);
    expect(adapter.getMetrics().renderWidth).toBe(1600);
    expect(adapter.getMetrics().renderHeight).toBe(720);
    expect(mockState.createdRenderTargets[0].disposed).toBe(true);
    expect(mockState.rendererInstance.setViewport).toHaveBeenCalledWith(0, 0, 1600, 720);
    expect(mockState.rendererInstance.render).toHaveBeenCalledTimes(1);
    expect(mockState.rendererInstance.render).toHaveBeenCalledWith(scene, camera);

    const checksAfterFallback = gl.checkFramebufferStatus.mock.calls.length;
    // Subsequent frames remain on direct default-framebuffer fallback with no re-check.
    adapter.renderScene(scene, camera);
    expect(gl.checkFramebufferStatus).toHaveBeenCalledTimes(checksAfterFallback);
    expect(mockState.rendererInstance.render).toHaveBeenCalledTimes(2);
    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(false);
  });

  it('activates fallback cleanly on genuine render-target creation and resize failures', () => {
    mockState.renderTargetShouldThrow = true;
    const glCreateFail = createMockGl();
    const config = resolveRenderConfig({ qualityPreset: 'balanced' });
    const adapterCreateFail = createExpoWebGLRenderer({
      gl: glCreateFail,
      renderConfig: config,
      layoutWidth: 800,
      layoutHeight: 360,
    });
    expect(adapterCreateFail.getMetrics().usesScaledRenderTarget).toBe(false);
    expect(adapterCreateFail.getMetrics().renderScale).toBe(1);
    adapterCreateFail.renderScene({}, {});
    expect(mockState.rendererInstance.render).toHaveBeenCalledTimes(1);

    resetMocks();
    const glResizeFail = createMockGl();
    const adapterResizeFail = createExpoWebGLRenderer({
      gl: glResizeFail,
      renderConfig: config,
      layoutWidth: 800,
      layoutHeight: 360,
    });
    expect(adapterResizeFail.getMetrics().usesScaledRenderTarget).toBe(true);

    mockState.renderTargetSetSizeShouldThrow = true;
    glResizeFail.drawingBufferWidth = 2000;
    glResizeFail.drawingBufferHeight = 900;
    adapterResizeFail.syncSize(1000, 450, config.pixelRatioCap);
    // HalfFloat resize failure promotes cleanly to bounded UnsignedByteType RT;
    // if new RT allocation also fails, it drops to full-surface default framebuffer.
    expect(mockState.createdRenderTargets[0].disposed).toBe(true);
    expect(adapterResizeFail.getDiagnosticsSnapshot().halfFloatTargetFailed).toBe(true);
    expect(adapterResizeFail.getDiagnosticsSnapshot().usesHalfFloatType).toBe(false);
    expect(adapterResizeFail.getMetrics().usesScaledRenderTarget).toBe(true);
    expect(adapterResizeFail.getMetrics().renderScale).toBeCloseTo(0.625, 6);
    expect(adapterResizeFail.getMetrics().renderWidth).toBe(1250);
    expect(adapterResizeFail.getMetrics().renderHeight).toBe(563);

    mockState.renderTargetShouldThrow = true;
    glResizeFail.drawingBufferWidth = 2400;
    glResizeFail.drawingBufferHeight = 1080;
    adapterResizeFail.syncSize(1200, 540, config.pixelRatioCap);
    expect(adapterResizeFail.getMetrics().usesScaledRenderTarget).toBe(false);
    expect(adapterResizeFail.getMetrics().renderWidth).toBe(2400);
    expect(adapterResizeFail.getMetrics().renderHeight).toBe(1080);
  });

  it('does not permanently disable scaled rendering on inconclusive checks and avoids repeated blocking calls', () => {
    const cases = [
      createMockGl({ checkFramebufferStatus: undefined }),
      createMockGl({
        checkFramebufferStatus: jest.fn(() => {
          throw new Error('driver exception');
        }),
      }),
      createMockGl({
        checkFramebufferStatus: jest.fn(() => 0),
      }),
    ];

    for (const gl of cases) {
      resetMocks();
      const adapter = createExpoWebGLRenderer({
        gl,
        renderConfig: resolveRenderConfig({ qualityPreset: 'balanced' }),
        layoutWidth: 800,
        layoutHeight: 360,
      });

      adapter.renderScene({}, {});
      adapter.renderScene({}, {});
      adapter.renderScene({}, {});

      expect(adapter.getMetrics().usesScaledRenderTarget).toBe(true);
      if (typeof gl.checkFramebufferStatus === 'function') {
        expect(gl.checkFramebufferStatus).toHaveBeenCalledTimes(1);
      }
      expect(mockState.createdRenderTargets[0].disposed).toBe(false);
    }
  });

  it('distinguishes context-lost bind/validation events from permanent failure and re-verifies after dispatchContextLost', () => {
    let lost = false;
    const gl = createMockGl({
      isContextLost: jest.fn(() => lost),
    });
    const adapter = createExpoWebGLRenderer({
      gl,
      renderConfig: resolveRenderConfig({ qualityPreset: 'balanced' }),
      layoutWidth: 800,
      layoutHeight: 360,
    });

    // Simulate context loss occurring after initialization.
    lost = true;

    // While context is lost, render falls back for this frame without permanently disabling scaled mode.
    adapter.renderScene({}, {});
    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(true);
    expect(mockState.createdRenderTargets[0].disposed).toBe(false);
    expect(gl.checkFramebufferStatus).not.toHaveBeenCalled();

    // Also test setRenderTarget throwing while context is lost.
    mockState.setRenderTargetShouldThrow = true;
    adapter.renderScene({}, {});
    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(true);
    expect(mockState.createdRenderTargets[0].disposed).toBe(false);

    // Once context recovers, verification runs once and stays cached until next context loss.
    mockState.setRenderTargetShouldThrow = false;
    lost = false;
    adapter.renderScene({}, {});
    adapter.renderScene({}, {});
    expect(gl.checkFramebufferStatus).toHaveBeenCalledTimes(1);

    adapter.dispatchContextLost();
    adapter.renderScene({}, {});
    expect(gl.checkFramebufferStatus).toHaveBeenCalledTimes(2);
    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(true);
  });

  it('activates fallback when setRenderTarget throws on an alive context', () => {
    const gl = createMockGl();
    const adapter = createExpoWebGLRenderer({
      gl,
      renderConfig: resolveRenderConfig({ qualityPreset: 'high' }),
      layoutWidth: 800,
      layoutHeight: 360,
    });

    mockState.setRenderTargetShouldThrow = true;
    adapter.renderScene({}, {});

    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(false);
    expect(adapter.getMetrics().renderScale).toBe(1);
    expect(mockState.createdRenderTargets[0].disposed).toBe(true);
  });

  it('preserves Performance direct path and Balanced/High scaled HalfFloat targets with tone-mapping policy', () => {
    const expected = [
      {
        preset: 'performance',
        cap: RENDER_QUALITY_PRESETS.performance.pixelRatioCap,
        usesScaledRT: false,
        scale: 1,
        w: 1600,
        h: 720,
      },
      {
        preset: 'balanced',
        cap: RENDER_QUALITY_PRESETS.balanced.pixelRatioCap,
        usesScaledRT: true,
        scale: 0.625,
        w: 1000,
        h: 450,
      },
      {
        preset: 'high',
        cap: RENDER_QUALITY_PRESETS.high.pixelRatioCap,
        usesScaledRT: true,
        scale: 0.675,
        w: 1080,
        h: 486,
      },
    ];

    for (const item of expected) {
      resetMocks();
      const config = resolveRenderConfig({ qualityPreset: item.preset });
      const gl = createMockGl();
      const adapter = createExpoWebGLRenderer({
        gl,
        renderConfig: config,
        layoutWidth: 800,
        layoutHeight: 360,
      });

      const metrics = adapter.getMetrics();
      const snap = adapter.getDiagnosticsSnapshot();
      expect(config.pixelRatioCap).toBe(item.cap);
      expect(metrics.usesScaledRenderTarget).toBe(item.usesScaledRT);
      expect(metrics.renderScale).toBeCloseTo(item.scale, 6);
      expect(metrics.renderWidth).toBe(item.w);
      expect(metrics.renderHeight).toBe(item.h);
      expect(metrics.bufferWidth).toBe(1600);
      expect(metrics.bufferHeight).toBe(720);
      expect(snap.usesHalfFloatType).toBe(item.usesScaledRT);
      expect(snap.presentationPassActive).toBe(item.usesScaledRT);
      expect(mockState.rendererInstance.outputColorSpace).toBe(
        config.renderer.outputColorSpace
      );
      expect(mockState.rendererInstance.toneMapping).toBe(config.renderer.toneMapping);
      expect(mockState.rendererInstance.toneMappingExposure).toBe(
        config.renderer.toneMappingExposure
      );
    }
  });
});

describe('Prompt 2 — LOW graphics preset clamping, direct path, and bounded fallback regressions', () => {
  beforeEach(resetMocks);

  it('1. LOW enforces antialias=false and msaaSamples=0 even when persisted options pass antialias=true', () => {
    const lowFromPersisted = resolveRenderConfig({
      qualityPreset: 'performance',
      antialias: true,
      particlesEnabled: true,
      fogEnabled: true,
      renderer: { antialias: true },
    });

    expect(lowFromPersisted.presetId).toBe('performance');
    expect(lowFromPersisted.renderer.antialias).toBe(false);
    expect(lowFromPersisted.msaaSamples).toBe(0);
    expect(lowFromPersisted.renderer.shadowsEnabled).toBe(false);
    expect(lowFromPersisted.environment.particlesEnabled).toBe(false);
    expect(lowFromPersisted.environment.maxParticles).toBe(0);
    expect(lowFromPersisted.environment.maxDynamicLights).toBe(0);
    expect(lowFromPersisted.environment.backdropEnabled).toBe(false);
    expect(lowFromPersisted.environment.enableFillLight).toBe(false);
    expect(lowFromPersisted.environment.enableBumpMaps).toBe(false);
    expect(lowFromPersisted.environment.enableRoughnessMaps).toBe(false);
    expect(lowFromPersisted.textures.anisotropyCap).toBe(1);
    expect(lowFromPersisted.playerMaterials.anisotropyCap).toBe(1);
  });

  it('2. BALANCED and HIGH preserve user antialias/particle toggles and preset caps unchanged', () => {
    const balancedDefault = resolveRenderConfig({ qualityPreset: 'balanced' });
    expect(balancedDefault.renderer.antialias).toBe(true);
    expect(balancedDefault.msaaSamples).toBe(2);
    expect(balancedDefault.pixelRatioCap).toBe(1.25);
    expect(balancedDefault.environment.particlesEnabled).toBe(true);
    expect(balancedDefault.renderer.shadowsEnabled).toBe(true);

    const balancedNoAa = resolveRenderConfig({
      qualityPreset: 'balanced',
      antialias: false,
      particlesEnabled: false,
    });
    expect(balancedNoAa.renderer.antialias).toBe(false);
    expect(balancedNoAa.msaaSamples).toBe(0);
    expect(balancedNoAa.environment.particlesEnabled).toBe(false);

    const highDefault = resolveRenderConfig({ qualityPreset: 'high' });
    expect(highDefault.renderer.antialias).toBe(true);
    expect(highDefault.msaaSamples).toBe(4);
    expect(highDefault.pixelRatioCap).toBe(1.35);
    expect(highDefault.environment.backdropEnabled).toBe(true);
    expect(highDefault.environment.maxDynamicLights).toBe(2);
  });

  it('3. LOW does not allocate a HalfFloat target or run presentScene when direct path is supported', () => {
    const gl = createMockGl();
    const lowConfig = resolveRenderConfig({
      qualityPreset: 'performance',
      antialias: true,
    });
    const adapter = createExpoWebGLRenderer({
      gl,
      renderConfig: lowConfig,
      layoutWidth: 800,
      layoutHeight: 360,
      diagnostics: { enabled: true },
    });

    const scene = {};
    const camera = {};
    adapter.compileScene(scene, camera);
    for (let i = 0; i < 4; i += 1) {
      adapter.renderScene(scene, camera);
    }

    expect(mockState.createdRenderTargets).toHaveLength(0);
    expect(gl.readPixels).not.toHaveBeenCalled();
    expect(gl.checkFramebufferStatus).not.toHaveBeenCalled();
    expect(mockState.rendererInstance.render).toHaveBeenCalledTimes(4);

    const snap = adapter.getDiagnosticsSnapshot();
    expect(snap.qualityPreset).toBe('performance');
    expect(snap.antialias).toBe(false);
    expect(snap.offscreenRenderTargetActive).toBe(false);
    expect(snap.renderTargetType).toBeNull();
    expect(snap.usesHalfFloatType).toBe(false);
    expect(snap.presentationPassActive).toBe(false);
    expect(snap.toneMapping).toBe('ACESFilmicToneMapping');
    expect(snap.toneMappingExposure).toBe(1.05);
    expect(snap.outputColorSpace).toBe('srgb');
    expect(snap.lastRenderTiming.presentPassMs).toBe(0);
    expect(snap.rendererInfo.presentPass.calls).toBe(0);
  });

  it('4. LOW falls back cleanly to scaled target when direct path is explicitly disallowed or mismatched', () => {
    const gl = createMockGl();
    const baseConfig = resolveRenderConfig({ qualityPreset: 'performance' });
    const forcedRtConfig = {
      ...baseConfig,
      renderer: {
        ...baseConfig.renderer,
        preferDirectPath: false,
      },
    };
    const adapter = createExpoWebGLRenderer({
      gl,
      renderConfig: forcedRtConfig,
      layoutWidth: 800,
      layoutHeight: 360,
    });

    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(true);
    expect(adapter.getMetrics().renderScale).toBeCloseTo(0.5, 6);
    expect(mockState.createdRenderTargets).toHaveLength(1);
    adapter.dispose();
  });

  it('5. Render-target HalfFloat unsupported/incomplete failure falls back to bounded UnsignedByte scale instead of native 1.0', () => {
    mockState.webgl2Supported = false;
    const gl = createMockGl();
    const config = resolveRenderConfig({ qualityPreset: 'balanced' });
    const adapter = createExpoWebGLRenderer({
      gl,
      renderConfig: config,
      layoutWidth: 800,
      layoutHeight: 360,
    });

    const metrics = adapter.getMetrics();
    const snap = adapter.getDiagnosticsSnapshot();
    expect(metrics.usesScaledRenderTarget).toBe(true);
    expect(metrics.renderScale).toBeCloseTo(0.625, 6);
    expect(metrics.renderWidth).toBe(1000);
    expect(metrics.renderHeight).toBe(450);
    expect(snap.usesHalfFloatType).toBe(false);
    expect(snap.renderTargetType).toBe('UnsignedByteType');
    expect(snap.fallbackReason).toBe('halffloat_unsupported');

    // Verify HalfFloat FB incomplete status promotes to bounded UnsignedByteType RT when supported.
    resetMocks();
    const glIncompleteHalfFloat = createMockGl({
      checkFramebufferStatus: jest.fn(() => {
        const latestRt =
          mockState.createdRenderTargets[mockState.createdRenderTargets.length - 1];
        if (latestRt?.options?.type === 1016) {
          return GL_CONSTANTS.FRAMEBUFFER_INCOMPLETE_ATTACHMENT;
        }
        return GL_CONSTANTS.FRAMEBUFFER_COMPLETE;
      }),
    });
    const highAdapter = createExpoWebGLRenderer({
      gl: glIncompleteHalfFloat,
      renderConfig: resolveRenderConfig({ qualityPreset: 'high' }),
      layoutWidth: 800,
      layoutHeight: 360,
    });
    highAdapter.renderScene({}, {});
    expect(highAdapter.getMetrics().usesScaledRenderTarget).toBe(true);
    expect(highAdapter.getMetrics().renderScale).toBeCloseTo(0.675, 6);
    expect(highAdapter.getDiagnosticsSnapshot().usesHalfFloatType).toBe(false);
    expect(highAdapter.getDiagnosticsSnapshot().renderTargetType).toBe('UnsignedByteType');
  });

  it('6. Live preset switching via updateRenderConfig disposes/recreates RT resources cleanly and updates snapshots', () => {
    const gl = createMockGl();
    const balancedConfig = resolveRenderConfig({ qualityPreset: 'balanced' });
    const lowConfig = resolveRenderConfig({
      qualityPreset: 'performance',
      antialias: true,
    });

    const adapter = createExpoWebGLRenderer({
      gl,
      renderConfig: balancedConfig,
      layoutWidth: 800,
      layoutHeight: 360,
    });

    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(true);
    expect(adapter.getDiagnosticsSnapshot().qualityPreset).toBe('balanced');
    const firstRt = mockState.createdRenderTargets[0];

    adapter.updateRenderConfig(lowConfig);
    expect(firstRt.disposed).toBe(true);
    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(false);
    expect(adapter.getDiagnosticsSnapshot().qualityPreset).toBe('performance');
    expect(adapter.getDiagnosticsSnapshot().antialias).toBe(false);
    expect(adapter.getDiagnosticsSnapshot().usesHalfFloatType).toBe(false);
    expect(adapter.getDiagnosticsSnapshot().presentationPassActive).toBe(false);

    adapter.updateRenderConfig(balancedConfig);
    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(true);
    expect(adapter.getDiagnosticsSnapshot().qualityPreset).toBe('balanced');
    expect(adapter.getDiagnosticsSnapshot().usesHalfFloatType).toBe(true);
    expect(adapter.getDiagnosticsSnapshot().presentationPassActive).toBe(true);
    adapter.dispose();
  });

  it('7. High-DPR (DPR=3) HalfFloat failure stays bounded by resolveBoundedFallbackRenderScale and rejects blind bypass when output invariants mismatch', () => {
    mockState.devicePixelRatio = 3;
    mockState.webgl2Supported = false;
    const glDpr3 = createMockGl({
      drawingBufferWidth: 2400,
      drawingBufferHeight: 1080,
    });
    const baseLow = resolveRenderConfig({ qualityPreset: 'performance' });
    const forcedLow = {
      ...baseLow,
      renderer: { ...baseLow.renderer, preferDirectPath: false },
    };
    const lowAdapter = createExpoWebGLRenderer({
      gl: glDpr3,
      renderConfig: forcedLow,
      layoutWidth: 800,
      layoutHeight: 360,
    });

    expect(lowAdapter.getMetrics().usesScaledRenderTarget).toBe(true);
    expect(lowAdapter.getMetrics().renderScale).toBeCloseTo(1 / 3, 6);
    expect(lowAdapter.getMetrics().renderWidth).toBe(800);
    expect(lowAdapter.getMetrics().renderHeight).toBe(360);
    expect(lowAdapter.getDiagnosticsSnapshot().usesHalfFloatType).toBe(false);
    lowAdapter.dispose();

    // If renderer toneMapping fails to match ACESFilmicToneMapping on LOW, direct bypass refuses and uses safe RT.
    resetMocks();
    const glMismatch = createMockGl();
    const mismatchAdapter = createExpoWebGLRenderer({
      gl: glMismatch,
      renderConfig: resolveRenderConfig({ qualityPreset: 'performance' }),
      layoutWidth: 800,
      layoutHeight: 360,
    });
    mockState.rendererInstance.toneMapping = 0; // NoToneMapping mismatch
    mismatchAdapter.syncSize(800, 360, baseLow.pixelRatioCap);
    expect(mismatchAdapter.getMetrics().usesScaledRenderTarget).toBe(true);
    expect(mismatchAdapter.getMetrics().renderScale).toBeCloseTo(0.5, 6);
    mismatchAdapter.dispose();
  });

  it('8. Web canvas path scales directly via pixelRatio on LOW without allocating HalfFloat targets', () => {
    mockState.platformOS = 'web';
    const webCanvas = {
      width: 800,
      height: 360,
      clientWidth: 800,
      clientHeight: 360,
      style: {},
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      getContext: jest.fn(),
    };
    const glWeb = createMockGl({ canvas: webCanvas });
    const adapter = createExpoWebGLRenderer({
      gl: glWeb,
      renderConfig: resolveRenderConfig({ qualityPreset: 'performance', antialias: true }),
      layoutWidth: 800,
      layoutHeight: 360,
    });

    expect(mockState.createdRenderTargets).toHaveLength(0);
    expect(adapter.getMetrics().usesScaledRenderTarget).toBe(false);
    expect(adapter.getMetrics().renderScale).toBeCloseTo(0.5, 6);
    expect(adapter.getMetrics().renderWidth).toBe(800);
    expect(adapter.getMetrics().renderHeight).toBe(360);
    expect(adapter.getDiagnosticsSnapshot().antialias).toBe(false);
    expect(adapter.getDiagnosticsSnapshot().presentationPassActive).toBe(false);
    adapter.dispose();
  });
});
