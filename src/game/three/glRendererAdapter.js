import { PixelRatio, Platform } from 'react-native';
import * as THREE from 'three';
import {
  clampMobilePixelRatio,
  normalizeQualityPreset,
  resolveBoundedFallbackRenderScale,
} from './renderConfig';
import { safePerfNow } from './session/performanceDiagnostics';

function formatToneMappingLabel(toneMapping) {
  switch (toneMapping) {
    case THREE.NoToneMapping:
      return 'NoToneMapping';
    case THREE.LinearToneMapping:
      return 'LinearToneMapping';
    case THREE.ReinhardToneMapping:
      return 'ReinhardToneMapping';
    case THREE.CineonToneMapping:
      return 'CineonToneMapping';
    case THREE.ACESFilmicToneMapping:
      return 'ACESFilmicToneMapping';
    case THREE.AgXToneMapping:
      return 'AgXToneMapping';
    case THREE.NeutralToneMapping:
      return 'NeutralToneMapping';
    default:
      return toneMapping !== undefined && toneMapping !== null
        ? `ToneMapping(${String(toneMapping)})`
        : 'unknown';
  }
}

function formatTextureTypeLabel(textureType) {
  if (textureType === THREE.HalfFloatType) return 'HalfFloatType';
  if (textureType === THREE.UnsignedByteType) return 'UnsignedByteType';
  if (textureType === THREE.FloatType) return 'FloatType';
  if (textureType === THREE.UnsignedShort4444Type) return 'UnsignedShort4444Type';
  if (textureType === THREE.UnsignedShort5551Type) return 'UnsignedShort5551Type';
  return textureType !== undefined && textureType !== null
    ? String(textureType)
    : null;
}

/**
 * Creates a lightweight Three.js-compatible canvas facade for native expo-gl
 * contexts where no browser HTMLCanvasElement exists.
 */
function createNativeCanvasShim(initialWidth, initialHeight) {
  const listeners = new Map();
  let width = Math.max(1, Math.floor(initialWidth || 1));
  let height = Math.max(1, Math.floor(initialHeight || 1));

  const style = {};

  return {
    get width() {
      return width;
    },
    set width(value) {
      if (Number.isFinite(value) && value > 0) {
        width = Math.floor(value);
      }
    },
    get height() {
      return height;
    },
    set height(value) {
      if (Number.isFinite(value) && value > 0) {
        height = Math.floor(value);
      }
    },
    get clientWidth() {
      return width;
    },
    get clientHeight() {
      return height;
    },
    style,
    addEventListener(type, listener) {
      if (!type || typeof listener !== 'function') return;
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      const set = listeners.get(type);
      if (set) {
        set.delete(listener);
      }
    },
    dispatchEvent(event) {
      if (!event || !event.type) return true;
      const set = listeners.get(event.type);
      if (!set) return true;
      set.forEach((listener) => {
        try {
          listener(event);
        } catch {
          // Listener errors are isolated from lifecycle teardown.
        }
      });
      return true;
    },
  };
}

function isWebCanvasElement(candidate) {
  return Boolean(
    candidate &&
      typeof candidate === 'object' &&
      typeof candidate.addEventListener === 'function' &&
      typeof candidate.removeEventListener === 'function' &&
      typeof candidate.getContext === 'function'
  );
}

const REQUIRED_WEBGL2_METHODS = [
  'createVertexArray',
  'bindVertexArray',
  'deleteVertexArray',
  'texImage3D',
  'texStorage2D',
  'drawElementsInstanced',
  'getUniformBlockIndex',
  'uniformBlockBinding',
  'blitFramebuffer',
  'renderbufferStorageMultisample',
];

function safeReadGlStringParameter(gl, enumKey) {
  if (!gl || typeof gl.getParameter !== 'function') return null;
  const pname = gl[enumKey];
  if (typeof pname !== 'number') return null;
  try {
    const value = gl.getParameter(pname);
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
  } catch {
    return null;
  }
}

function isWebGL2VersionString(versionString) {
  if (typeof versionString !== 'string') return false;
  return (
    /\bOpenGL ES\s+([3-9])\./i.test(versionString) ||
    /\bWebGL\s+([2-9])\./i.test(versionString)
  );
}

function isWebGL1OnlyVersionString(versionString) {
  if (typeof versionString !== 'string') return false;
  if (isWebGL2VersionString(versionString)) return false;
  return (
    /\bOpenGL ES\s+[12]\./i.test(versionString) ||
    /\bWebGL\s+1\./i.test(versionString)
  );
}

function isWebGL2ShadingLanguageString(glslString) {
  if (typeof glslString !== 'string') return false;
  return /\bGLSL\s+ES\s+([3-9])\./i.test(glslString);
}

/**
 * Inspects actual runtime WebGL 2 / OpenGL ES 3.0 capabilities from the supplied
 * Expo GL context without assuming or fabricating capability support.
 */
export function inspectGlContextCapabilities(gl) {
  const hasWebGL1Ctor = typeof WebGLRenderingContext === 'function';
  const hasWebGL2Ctor = typeof WebGL2RenderingContext === 'function';
  const isInstanceOfWebGL1 = hasWebGL1Ctor && gl instanceof WebGLRenderingContext;
  const isInstanceOfWebGL2 = hasWebGL2Ctor && gl instanceof WebGL2RenderingContext;

  const supportsWebGL2Flag =
    typeof gl?.supportsWebGL2 === 'boolean' ? gl.supportsWebGL2 : null;
  const version = safeReadGlStringParameter(gl, 'VERSION');
  const shadingLanguageVersion = safeReadGlStringParameter(
    gl,
    'SHADING_LANGUAGE_VERSION'
  );

  const missingWebGL2Methods = REQUIRED_WEBGL2_METHODS.filter(
    (methodName) => typeof gl?.[methodName] !== 'function'
  );
  const hasRequiredWebGL2Methods = missingWebGL2Methods.length === 0;

  const versionConfirmsWebGL2 = isWebGL2VersionString(version);
  const versionExplicitlyWebGL1 = isWebGL1OnlyVersionString(version);
  const glslConfirmsWebGL2 = isWebGL2ShadingLanguageString(shadingLanguageVersion);

  const hasPrototypeInheritanceBug = Boolean(
    hasWebGL1Ctor &&
      hasWebGL2Ctor &&
      WebGL2RenderingContext.prototype &&
      WebGLRenderingContext.prototype &&
      WebGL2RenderingContext.prototype instanceof WebGLRenderingContext
  );

  const isVerifiedWebGL2 = Boolean(
    isInstanceOfWebGL2 &&
      hasRequiredWebGL2Methods &&
      supportsWebGL2Flag !== false &&
      !versionExplicitlyWebGL1 &&
      (supportsWebGL2Flag === true || versionConfirmsWebGL2 || glslConfirmsWebGL2)
  );

  return {
    isInstanceOfWebGL1,
    isInstanceOfWebGL2,
    supportsWebGL2Flag,
    version,
    shadingLanguageVersion,
    hasRequiredWebGL2Methods,
    missingWebGL2Methods,
    hasPrototypeInheritanceBug,
    isVerifiedWebGL2,
  };
}

/**
 * Reconciles the native expo-gl 56.0.5–58.0.3 prototype-chain regression
 * (fixed in expo-gl 58.0.4, PR #51572) when running inside an Expo Go binary
 * built with an earlier native libexpo-gl binary.
 *
 * Per the Khronos WebGL 2.0 IDL specification, WebGL2RenderingContext does NOT
 * inherit from WebGLRenderingContext. Three.js r163+ relies on
 * `context instanceof WebGLRenderingContext` to reject WebGL 1 contexts.
 *
 * This helper ONLY decouples WebGL2RenderingContext.prototype when the supplied
 * context is verified to be a genuine WebGL 2 / OpenGL ES 3.0 context AND the
 * prototype-chain regression is present. Genuine WebGL 1 contexts are never
 * modified or promoted.
 */
export function reconcileExpoWebGL2Prototype(gl, capabilities = null) {
  const info = capabilities || inspectGlContextCapabilities(gl);

  if (
    !info.isVerifiedWebGL2 ||
    !info.isInstanceOfWebGL1 ||
    !info.hasPrototypeInheritanceBug
  ) {
    return { reconciled: false, capabilities: info };
  }

  const webgl1Proto = WebGLRenderingContext.prototype;
  const webgl2Proto = WebGL2RenderingContext.prototype;

  // Mirror expo-gl 58.0.4 (EXWebGLRenderer.cpp): copy WebGL 1 constants and
  // methods directly onto WebGL2RenderingContext.prototype before detaching
  // from WebGLRenderingContext.prototype so no WebGL 1 APIs are lost.
  const ownKeys = Object.getOwnPropertyNames(webgl1Proto);
  for (let i = 0; i < ownKeys.length; i += 1) {
    const key = ownKeys[i];
    if (key === 'constructor') continue;
    if (Object.prototype.hasOwnProperty.call(webgl2Proto, key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(webgl1Proto, key);
    if (descriptor) {
      Object.defineProperty(webgl2Proto, key, descriptor);
    }
  }

  const baseProto = Object.getPrototypeOf(webgl1Proto) || Object.prototype;
  Object.setPrototypeOf(webgl2Proto, baseProto);

  return {
    reconciled: !(gl instanceof WebGLRenderingContext),
    capabilities: inspectGlContextCapabilities(gl),
  };
}

function formatUnsupportedWebGL1Message(capabilities) {
  const details = [];
  if (capabilities.version) {
    details.push(`GL_VERSION="${capabilities.version}"`);
  }
  if (capabilities.shadingLanguageVersion) {
    details.push(`GLSL="${capabilities.shadingLanguageVersion}"`);
  }
  if (capabilities.supportsWebGL2Flag !== null) {
    details.push(`supportsWebGL2=${String(capabilities.supportsWebGL2Flag)}`);
  }
  const detailSuffix = details.length > 0 ? ` (${details.join(', ')})` : '';
  return `Three.js requires WebGL 2 / OpenGL ES 3.0, but this device only provided a WebGL 1 context${detailSuffix}.`;
}

/**
 * Ensures the Expo GL context satisfies Three.js 0.187.0 WebGLRenderer
 * expectations without mutating unrelated WebGL behavior or falsifying
 * WebGL 2 support on genuine WebGL 1 hardware.
 */
function ensureGlContextCompatibility(gl, renderConfig, hasWebCanvas, canvas) {
  if (!gl || typeof gl !== 'object') {
    throw new Error('Expo GL context is unavailable.');
  }

  if (typeof gl.isContextLost === 'function' && gl.isContextLost()) {
    throw new Error('Expo GL context was already lost before renderer initialization.');
  }

  if (!hasWebCanvas) {
    let glCapabilities = inspectGlContextCapabilities(gl);

    if (glCapabilities.isInstanceOfWebGL1) {
      if (glCapabilities.isVerifiedWebGL2 && glCapabilities.hasPrototypeInheritanceBug) {
        const result = reconcileExpoWebGL2Prototype(gl, glCapabilities);
        glCapabilities = result.capabilities;
      }

      if (!glCapabilities.isVerifiedWebGL2) {
        throw new Error(formatUnsupportedWebGL1Message(glCapabilities));
      }
    }
  }

  // Three.js 0.187.0 accesses context.getContextAttributes().alpha in WebGLRenderer.
  const existingAttrs =
    typeof gl.getContextAttributes === 'function' ? gl.getContextAttributes() : null;
  if (!existingAttrs || typeof existingAttrs !== 'object') {
    const fallbackAttributes = {
      alpha: Boolean(renderConfig.renderer.alpha),
      antialias: Boolean(renderConfig.renderer.antialias),
      depth: Boolean(renderConfig.renderer.depth),
      stencil: Boolean(renderConfig.renderer.stencil),
      premultipliedAlpha: true,
      preserveDrawingBuffer: Boolean(renderConfig.renderer.preserveDrawingBuffer),
      powerPreference: renderConfig.renderer.powerPreference,
      failIfMajorPerformanceCaveat: false,
    };
    gl.getContextAttributes = () => fallbackAttributes;
  }

  // Guard getShaderPrecisionFormat against null returns on lost or constrained drivers.
  if (typeof gl.getShaderPrecisionFormat === 'function' && !gl.__abyssPrecisionGuarded) {
    const nativeGetShaderPrecisionFormat = gl.getShaderPrecisionFormat.bind(gl);
    gl.getShaderPrecisionFormat = (shaderType, precisionType) => {
      const result = nativeGetShaderPrecisionFormat(shaderType, precisionType);
      return result || { rangeMin: 0, rangeMax: 0, precision: 0 };
    };
    gl.__abyssPrecisionGuarded = true;
  }

  let attachedCanvasToGl = false;
  if (!hasWebCanvas) {
    // Three.js 0.187.0 reads gl.canvas.width/height inside WebGLState.reset()
    // and texture helpers; native EXGL contexts do not define gl.canvas.
    if (!gl.canvas && canvas) {
      gl.canvas = canvas;
      attachedCanvasToGl = true;
    }

    // Native expo-gl EXGL only supports UNPACK_FLIP_Y_WEBGL and UNPACK_ALIGNMENT
    // in pixelStorei and logs a warning for every other WebGL parameter. Filter
    // unsupported pnames cleanly while preserving all supported calls.
    if (typeof gl.pixelStorei === 'function' && !gl.__abyssPixelStoreGuarded) {
      const nativePixelStorei = gl.pixelStorei.bind(gl);
      const supportedFlipY = gl.UNPACK_FLIP_Y_WEBGL;
      const supportedAlignment = gl.UNPACK_ALIGNMENT;
      gl.pixelStorei = (pname, param) => {
        if (pname === supportedFlipY || pname === supportedAlignment) {
          return nativePixelStorei(pname, param);
        }
        return undefined;
      };
      gl.__abyssPixelStoreGuarded = true;
    }
  }

  return { attachedCanvasToGl };
}

/**
 * Validates the currently bound framebuffer using standard WebGL / OpenGL ES
 * completeness status when genuinely supported by the runtime context.
 *
 * Returns:
 * - { state: 'complete', status, reason: null } when FRAMEBUFFER_COMPLETE.
 * - { state: 'incomplete', status, reason: 'framebuffer_incomplete' } for a
 *   verified non-zero, non-complete GL framebuffer status.
 * - { state: 'inconclusive', status, reason } when the context is lost, the
 *   validation API/constants are unavailable, the driver throws, or status is
 *   0 / non-finite. Inconclusive results must never permanently disable scaled
 *   rendering.
 */
export function validateScaledFramebufferStatus(gl) {
  if (!gl || typeof gl !== 'object') {
    return { state: 'inconclusive', status: null, reason: 'unsupported_api' };
  }

  if (typeof gl.isContextLost === 'function') {
    try {
      if (gl.isContextLost()) {
        return { state: 'inconclusive', status: null, reason: 'context_lost' };
      }
    } catch {
      return { state: 'inconclusive', status: null, reason: 'context_lost' };
    }
  }

  if (
    typeof gl.checkFramebufferStatus !== 'function' ||
    typeof gl.FRAMEBUFFER !== 'number' ||
    typeof gl.FRAMEBUFFER_COMPLETE !== 'number'
  ) {
    return { state: 'inconclusive', status: null, reason: 'unsupported_api' };
  }

  let status;
  try {
    status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  } catch {
    if (typeof gl.isContextLost === 'function') {
      try {
        if (gl.isContextLost()) {
          return { state: 'inconclusive', status: null, reason: 'context_lost' };
        }
      } catch {
        return { state: 'inconclusive', status: null, reason: 'context_lost' };
      }
    }
    return { state: 'inconclusive', status: null, reason: 'exception' };
  }

  if (typeof status !== 'number' || !Number.isFinite(status) || status === 0) {
    if (typeof gl.isContextLost === 'function') {
      try {
        if (gl.isContextLost()) {
          return { state: 'inconclusive', status: status === 0 ? 0 : null, reason: 'context_lost' };
        }
      } catch {
        return { state: 'inconclusive', status: status === 0 ? 0 : null, reason: 'context_lost' };
      }
    }
    return {
      state: 'inconclusive',
      status: status === 0 ? 0 : null,
      reason: 'gl_error_status',
    };
  }

  if (status === gl.FRAMEBUFFER_COMPLETE) {
    return { state: 'complete', status, reason: null };
  }

  return { state: 'incomplete', status, reason: 'framebuffer_incomplete' };
}

export function readSurfaceDimensions({
  gl,
  layoutWidth,
  layoutHeight,
  devicePixelRatio = 1,
}) {
  const bufferWidth =
    Number.isFinite(gl?.drawingBufferWidth) && gl.drawingBufferWidth > 0
      ? Math.floor(gl.drawingBufferWidth)
      : 0;
  const bufferHeight =
    Number.isFinite(gl?.drawingBufferHeight) && gl.drawingBufferHeight > 0
      ? Math.floor(gl.drawingBufferHeight)
      : 0;

  const safeDpr =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
      ? devicePixelRatio
      : 1;
  const safeLayoutWidth =
    Number.isFinite(layoutWidth) && layoutWidth > 0 ? layoutWidth : 0;
  const safeLayoutHeight =
    Number.isFinite(layoutHeight) && layoutHeight > 0 ? layoutHeight : 0;

  return {
    bufferWidth: bufferWidth || Math.max(1, Math.round(safeLayoutWidth * safeDpr)) || 1,
    bufferHeight: bufferHeight || Math.max(1, Math.round(safeLayoutHeight * safeDpr)) || 1,
    layoutWidth:
      safeLayoutWidth || (bufferWidth > 0 ? bufferWidth / safeDpr : 1),
    layoutHeight:
      safeLayoutHeight || (bufferHeight > 0 ? bufferHeight / safeDpr : 1),
  };
}

/**
 * Instantiates and configures a Three.js WebGLRenderer directly against the
 * Expo GLView context (native EXGL on Android/iOS or WebGL2 canvas on web).
 */
export function createExpoWebGLRenderer({
  gl,
  renderConfig,
  layoutWidth = 0,
  layoutHeight = 0,
  diagnostics = null,
}) {

  const hasWebCanvas = Platform.OS === 'web' && isWebCanvasElement(gl?.canvas);
  const initialDpr =
    Platform.OS === 'web' && typeof window !== 'undefined' && window.devicePixelRatio
      ? window.devicePixelRatio
      : PixelRatio.get();
  const initialDims = readSurfaceDimensions({
    gl,
    layoutWidth,
    layoutHeight,
    devicePixelRatio: hasWebCanvas ? 1 : initialDpr,
  });
  const canvas = hasWebCanvas
    ? gl.canvas
    : createNativeCanvasShim(initialDims.bufferWidth, initialDims.bufferHeight);

  const { attachedCanvasToGl } = ensureGlContextCompatibility(
    gl,
    renderConfig,
    hasWebCanvas,
    canvas
  );

  const renderer = new THREE.WebGLRenderer({
    context: gl,
    canvas,
    antialias: Boolean(renderConfig.renderer.antialias),
    alpha: Boolean(renderConfig.renderer.alpha),
    depth: Boolean(renderConfig.renderer.depth),
    stencil: Boolean(renderConfig.renderer.stencil),
    preserveDrawingBuffer: Boolean(renderConfig.renderer.preserveDrawingBuffer),
    powerPreference: renderConfig.renderer.powerPreference,
    precision: renderConfig.renderer.precision,
  });

  renderer.outputColorSpace = renderConfig.renderer.outputColorSpace;
  renderer.toneMapping = renderConfig.renderer.toneMapping;
  renderer.toneMappingExposure = renderConfig.renderer.toneMappingExposure;
  renderer.shadowMap.enabled = Boolean(renderConfig.renderer.shadowsEnabled);
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(
    renderConfig.renderer.backgroundColorHex,
    renderConfig.renderer.clearAlpha
  );
  renderer.setRenderTarget(null);
  renderer.clear(true, true, false);

  let activeRenderConfig = renderConfig;
  let activePixelRatioCap = renderConfig.pixelRatioCap;
  let scaledRenderTarget = null;
  let scaledTargetWidth = 0;
  let scaledTargetHeight = 0;
  let scaledTargetType = null;
  let scaledTargetVerified = false;
  let scaledTargetFailed = false;
  let halfFloatTargetFailed = false;
  let fallbackReason = null;
  let useScaledTarget = false;
  let presentSceneCompiled = false;

  let presentScene = null;
  let presentCamera = null;
  let presentGeometry = null;
  let presentMaterial = null;
  let presentMesh = null;

  let hasExplicitLayout = false;
  let lastMetrics = {
    bufferWidth: 0,
    bufferHeight: 0,
    renderWidth: 0,
    renderHeight: 0,
    renderScale: 1,
    usesScaledRenderTarget: false,
    logicalWidth: 0,
    logicalHeight: 0,
    pixelRatio: 1,
    aspect: 16 / 9,
  };

  let diagnosticsEnabled = Boolean(diagnostics?.enabled);
  const nowFn =
    typeof diagnostics?.perfNow === 'function' ? diagnostics.perfNow : safePerfNow;
  let lastDevicePixelRatio =
    Number.isFinite(initialDpr) && initialDpr > 0 ? initialDpr : 1;
  let isDisposed = false;
  const lastRenderTiming = {
    sceneRenderMs: 0,
    presentPassMs: 0,
    totalRenderMs: 0,
    presentFrameMs: 0,
  };
  const lastRendererInfo = {
    scene: { calls: 0, triangles: 0, points: 0, lines: 0 },
    presentPass: { calls: 0, triangles: 0 },
    combinedFrame: { calls: 0, triangles: 0 },
    memory: { geometries: 0, textures: 0 },
    programsCount: 0,
  };

  function captureRendererRenderCounts(targetObj) {
    try {
      const renderInfo = renderer?.info?.render;
      targetObj.calls = Number.isFinite(renderInfo?.calls) ? renderInfo.calls : 0;
      targetObj.triangles = Number.isFinite(renderInfo?.triangles)
        ? renderInfo.triangles
        : 0;
      if ('points' in targetObj) {
        targetObj.points = Number.isFinite(renderInfo?.points)
          ? renderInfo.points
          : 0;
      }
      if ('lines' in targetObj) {
        targetObj.lines = Number.isFinite(renderInfo?.lines)
          ? renderInfo.lines
          : 0;
      }
    } catch {
      targetObj.calls = 0;
      targetObj.triangles = 0;
      if ('points' in targetObj) targetObj.points = 0;
      if ('lines' in targetObj) targetObj.lines = 0;
    }
  }

  function captureRendererMemoryAndPrograms() {
    try {
      const mem = renderer?.info?.memory;
      lastRendererInfo.memory.geometries = Number.isFinite(mem?.geometries)
        ? mem.geometries
        : 0;
      lastRendererInfo.memory.textures = Number.isFinite(mem?.textures)
        ? mem.textures
        : 0;
      const programs = renderer?.info?.programs;
      lastRendererInfo.programsCount = Array.isArray(programs)
        ? programs.length
        : 0;
    } catch {
      lastRendererInfo.memory.geometries = 0;
      lastRendererInfo.memory.textures = 0;
      lastRendererInfo.programsCount = 0;
    }
  }

  function getDiagnosticsSnapshot() {
    const rtType =
      useScaledTarget && scaledRenderTarget?.texture
        ? scaledRenderTarget.texture.type
        : null;
    const targetIsHalfFloat = Boolean(
      useScaledTarget && rtType === THREE.HalfFloatType
    );
    const presentationPassActive = Boolean(
      !hasWebCanvas &&
        useScaledTarget &&
        scaledRenderTarget &&
        !scaledTargetFailed &&
        presentScene &&
        presentCamera
    );
    let precision = activeRenderConfig?.renderer?.precision || 'highp';
    try {
      if (typeof renderer?.getContextAttributes === 'function') {
        // Prefer Three.js capability precision when exposed.
      }
      if (renderer?.capabilities?.precision) {
        precision = renderer.capabilities.precision;
      }
    } catch {
      // Keep config fallback cleanly.
    }

    return {
      qualityPreset: activeRenderConfig?.presetId || null,
      devicePixelRatio: lastDevicePixelRatio,
      pixelRatioCap: activePixelRatioCap,
      logicalWidth: lastMetrics.logicalWidth,
      logicalHeight: lastMetrics.logicalHeight,
      bufferWidth: lastMetrics.bufferWidth,
      bufferHeight: lastMetrics.bufferHeight,
      renderWidth: lastMetrics.renderWidth,
      renderHeight: lastMetrics.renderHeight,
      renderScale: lastMetrics.renderScale,
      offscreenRenderTargetActive: Boolean(lastMetrics.usesScaledRenderTarget),
      renderTargetType: formatTextureTypeLabel(rtType),
      usesHalfFloatType: targetIsHalfFloat,
      scaledTargetFailed: Boolean(scaledTargetFailed),
      halfFloatTargetFailed: Boolean(halfFloatTargetFailed),
      fallbackReason,
      presentationPassActive,
      precision,
      toneMapping: formatToneMappingLabel(renderer?.toneMapping),
      toneMappingExposure: Number.isFinite(renderer?.toneMappingExposure)
        ? renderer.toneMappingExposure
        : null,
      outputColorSpace: renderer?.outputColorSpace ?? null,
      antialias: Boolean(activeRenderConfig?.renderer?.antialias),
      shadowsEnabled: Boolean(renderer?.shadowMap?.enabled),
      isContextLost: isContextLost(),
      isDisposed,
      rendererInfo: {
        scene: { ...lastRendererInfo.scene },
        presentPass: { ...lastRendererInfo.presentPass },
        combinedFrame: { ...lastRendererInfo.combinedFrame },
        memory: { ...lastRendererInfo.memory },
        programsCount: lastRendererInfo.programsCount,
      },
      lastRenderTiming: { ...lastRenderTiming },
    };
  }

  function supportsHalfFloatColorTarget() {
    if (scaledTargetFailed) return false;
    try {
      if (!renderer.capabilities?.isWebGL2) {
        return false;
      }
      return Boolean(
        renderer.extensions.has('EXT_color_buffer_float') ||
          renderer.extensions.has('EXT_color_buffer_half_float')
      );
    } catch {
      return false;
    }
  }

  function ensurePresentResources(texture) {
    if (!presentGeometry) {
      presentGeometry = new THREE.BufferGeometry();
      // Single screen-covering clip-space triangle avoids diagonal quad seam
      // and requires zero extra fragment invocations outside the viewport.
      presentGeometry.setAttribute(
        'position',
        new THREE.BufferAttribute(
          new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]),
          3
        )
      );
      presentGeometry.setAttribute(
        'uv',
        new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2)
      );
    }

    if (!presentMaterial) {
      presentMaterial = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        map: texture || null,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
        transparent: false,
        blending: THREE.NoBlending,
        fog: false,
        toneMapped: true,
      });
    } else if (presentMaterial.map !== (texture || null)) {
      presentMaterial.map = texture || null;
      presentMaterial.needsUpdate = true;
    }

    if (!presentMesh) {
      presentMesh = new THREE.Mesh(presentGeometry, presentMaterial);
      presentMesh.name = 'native-scaled-present-triangle';
      presentMesh.frustumCulled = false;
      presentMesh.matrixAutoUpdate = false;
      presentMesh.updateMatrix();
    }

    if (!presentCamera) {
      // Near=-1, far=1 keeps z=0 geometry centered at z_ndc=0.0 instead of the
      // z_ndc=-1.0 near clip boundary where mobile vertex float precision clips.
      presentCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
      presentCamera.matrixAutoUpdate = false;
      presentCamera.updateProjectionMatrix();
      presentCamera.updateMatrixWorld(true);
    }

    if (!presentScene) {
      presentScene = new THREE.Scene();
      presentScene.background = new THREE.Color(
        activeRenderConfig.renderer.backgroundColorHex
      );
      presentScene.fog = null;
      presentScene.matrixWorldAutoUpdate = false;
      presentScene.add(presentMesh);
    }
  }

  function disposeScaledTargetOnly() {
    if (presentMaterial) {
      presentMaterial.map = null;
    }
    if (scaledRenderTarget) {
      try {
        scaledRenderTarget.dispose();
      } catch {
        // Guard against teardown on an already-lost GL context.
      }
      scaledRenderTarget = null;
    }
    scaledTargetWidth = 0;
    scaledTargetHeight = 0;
    scaledTargetType = null;
    scaledTargetVerified = false;
  }

  function disposePresentResources() {
    disposeScaledTargetOnly();
    if (presentScene && presentMesh) {
      presentScene.remove(presentMesh);
    }
    if (presentGeometry) {
      try {
        presentGeometry.dispose();
      } catch {
        // Ignore teardown errors on lost context.
      }
      presentGeometry = null;
    }
    if (presentMaterial) {
      try {
        presentMaterial.dispose();
      } catch {
        // Ignore teardown errors on lost context.
      }
      presentMaterial = null;
    }
    presentMesh = null;
    presentCamera = null;
    presentScene = null;
    presentSceneCompiled = false;
  }

  const UNSIGNED_BYTE_TYPE = THREE.UnsignedByteType ?? 1009;

  function canUseDirectPerformancePath() {
    const presetId = normalizeQualityPreset(activeRenderConfig?.presetId);
    if (presetId !== 'performance') {
      return false;
    }
    if (activeRenderConfig?.renderer?.preferDirectPath === false) {
      return false;
    }
    // Verify renderer preserves ACESFilmicToneMapping + sRGB output natively
    // on the default framebuffer before bypassing the RT + present pass.
    const expectedToneMapping = activeRenderConfig?.renderer?.toneMapping;
    const expectedColorSpace = activeRenderConfig?.renderer?.outputColorSpace;
    if (
      expectedToneMapping !== undefined &&
      renderer.toneMapping !== expectedToneMapping
    ) {
      return false;
    }
    if (
      expectedColorSpace !== undefined &&
      renderer.outputColorSpace !== expectedColorSpace
    ) {
      return false;
    }
    return true;
  }

  function createScaledRenderTarget(width, height, targetType = THREE.HalfFloatType) {
    const target = new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: targetType,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
      samples: 0,
    });
    target.texture.name =
      targetType === THREE.HalfFloatType
        ? 'native-scaled-scene-color'
        : 'native-scaled-scene-color-ldr';
    if (target.texture.type === undefined) {
      target.texture.type = targetType;
    }
    return target;
  }

  function computeBoundedFallbackDimensions() {
    const presetId = normalizeQualityPreset(activeRenderConfig?.presetId);
    const boundedScale = resolveBoundedFallbackRenderScale({
      presetId,
      devicePixelRatio: lastDevicePixelRatio,
      pixelRatioCap: activePixelRatioCap,
    });
    const bufferWidth = Math.max(1, lastMetrics.bufferWidth || 1);
    const bufferHeight = Math.max(1, lastMetrics.bufferHeight || 1);
    return {
      boundedScale,
      renderWidth: Math.max(1, Math.round(bufferWidth * boundedScale)),
      renderHeight: Math.max(1, Math.round(bufferHeight * boundedScale)),
    };
  }

  function disableScaledTargetFallback(reason = 'render_target_unavailable') {
    scaledTargetFailed = true;
    useScaledTarget = false;
    fallbackReason = reason;
    try {
      renderer.setRenderTarget(null);
    } catch {
      // Ignore render-target reset errors on lost context.
    }
    disposeScaledTargetOnly();

    if (hasWebCanvas && lastMetrics.logicalWidth > 0 && lastMetrics.logicalHeight > 0) {
      const boundedScale = resolveBoundedFallbackRenderScale({
        presetId: activeRenderConfig?.presetId,
        devicePixelRatio: lastDevicePixelRatio,
        pixelRatioCap: activePixelRatioCap,
      });
      const fallbackPixelRatio = clampMobilePixelRatio(
        lastDevicePixelRatio * boundedScale,
        activePixelRatioCap
      );
      renderer.setPixelRatio(fallbackPixelRatio);
      renderer.setSize(lastMetrics.logicalWidth, lastMetrics.logicalHeight, false);
      const bufferWidth = Math.max(
        1,
        Math.floor(lastMetrics.logicalWidth * fallbackPixelRatio)
      );
      const bufferHeight = Math.max(
        1,
        Math.floor(lastMetrics.logicalHeight * fallbackPixelRatio)
      );
      lastMetrics = {
        ...lastMetrics,
        bufferWidth,
        bufferHeight,
        renderWidth: bufferWidth,
        renderHeight: bufferHeight,
        renderScale: boundedScale,
        pixelRatio: fallbackPixelRatio,
        usesScaledRenderTarget: false,
      };
      return;
    }

    // Native GLView owns the physical EGL drawingBufferWidth x drawingBufferHeight;
    // when all offscreen FBOs fail, viewport must span the full surface so the
    // image is never cropped to a corner of the screen.
    lastMetrics = {
      ...lastMetrics,
      renderWidth: lastMetrics.bufferWidth,
      renderHeight: lastMetrics.bufferHeight,
      renderScale: 1,
      usesScaledRenderTarget: false,
    };
    if (lastMetrics.bufferWidth > 0 && lastMetrics.bufferHeight > 0) {
      renderer.setViewport(0, 0, lastMetrics.bufferWidth, lastMetrics.bufferHeight);
      renderer.setScissorTest(false);
    }
  }

  function ensureScaledRenderTarget(width, height, targetType = THREE.HalfFloatType) {
    if (hasWebCanvas || scaledTargetFailed) {
      return null;
    }
    if (
      targetType === THREE.HalfFloatType &&
      (halfFloatTargetFailed || !supportsHalfFloatColorTarget())
    ) {
      return null;
    }
    const safeWidth = Math.max(1, Math.floor(Number(width) || 1));
    const safeHeight = Math.max(1, Math.floor(Number(height) || 1));

    if (scaledRenderTarget && scaledTargetType !== targetType) {
      disposeScaledTargetOnly();
    }

    if (!scaledRenderTarget) {
      try {
        scaledRenderTarget = createScaledRenderTarget(safeWidth, safeHeight, targetType);
      } catch {
        return null;
      }
      scaledTargetWidth = safeWidth;
      scaledTargetHeight = safeHeight;
      scaledTargetType = targetType;
      scaledTargetVerified = false;
      ensurePresentResources(scaledRenderTarget.texture);
      return scaledRenderTarget;
    }

    if (scaledTargetWidth !== safeWidth || scaledTargetHeight !== safeHeight) {
      try {
        scaledRenderTarget.setSize(safeWidth, safeHeight);
      } catch {
        return null;
      }
      scaledTargetWidth = safeWidth;
      scaledTargetHeight = safeHeight;
      scaledTargetVerified = false;
    }
    ensurePresentResources(scaledRenderTarget.texture);
    return scaledRenderTarget;
  }

  function promoteToUnsignedByteScaledFallback(reason) {
    halfFloatTargetFailed = true;
    fallbackReason = reason;
    disposeScaledTargetOnly();

    const { boundedScale, renderWidth, renderHeight } =
      computeBoundedFallbackDimensions();
    if (
      renderWidth >= lastMetrics.bufferWidth &&
      renderHeight >= lastMetrics.bufferHeight
    ) {
      disableScaledTargetFallback(reason);
      return null;
    }

    const fallbackTarget = ensureScaledRenderTarget(
      renderWidth,
      renderHeight,
      UNSIGNED_BYTE_TYPE
    );
    if (!fallbackTarget) {
      disableScaledTargetFallback(reason);
      return null;
    }

    useScaledTarget = true;
    lastMetrics = {
      ...lastMetrics,
      renderWidth,
      renderHeight,
      renderScale: boundedScale,
      usesScaledRenderTarget: true,
    };
    return fallbackTarget;
  }

  function bindVerifiedScaledTarget() {
    if (!useScaledTarget || hasWebCanvas || scaledTargetFailed) {
      return null;
    }

    const preferredType =
      !halfFloatTargetFailed && supportsHalfFloatColorTarget()
        ? THREE.HalfFloatType
        : UNSIGNED_BYTE_TYPE;

    let target = ensureScaledRenderTarget(
      lastMetrics.renderWidth,
      lastMetrics.renderHeight,
      preferredType
    );

    if (!target && preferredType === THREE.HalfFloatType) {
      target = promoteToUnsignedByteScaledFallback('halffloat_target_alloc_failed');
    }

    if (!target) {
      disableScaledTargetFallback('render_target_alloc_failed');
      return null;
    }

    try {
      renderer.setRenderTarget(target);
    } catch {
      if (isContextLost()) {
        return null;
      }
      if (scaledTargetType === THREE.HalfFloatType) {
        target = promoteToUnsignedByteScaledFallback('halffloat_bind_failed');
        if (!target) {
          return null;
        }
        try {
          renderer.setRenderTarget(target);
        } catch {
          if (isContextLost()) {
            return null;
          }
          disableScaledTargetFallback('render_target_bind_failed');
          return null;
        }
      } else {
        disableScaledTargetFallback('render_target_bind_failed');
        return null;
      }
    }

    if (!scaledTargetVerified) {
      let validation = validateScaledFramebufferStatus(gl);
      if (
        validation.state === 'incomplete' &&
        scaledTargetType === THREE.HalfFloatType
      ) {
        target = promoteToUnsignedByteScaledFallback('halffloat_framebuffer_incomplete');
        if (!target) {
          return null;
        }
        try {
          renderer.setRenderTarget(target);
        } catch {
          if (isContextLost()) {
            return null;
          }
          disableScaledTargetFallback('render_target_bind_failed');
          return null;
        }
        validation = validateScaledFramebufferStatus(gl);
      }

      if (validation.state === 'incomplete') {
        disableScaledTargetFallback('framebuffer_incomplete');
        return null;
      }
      if (validation.reason === 'context_lost') {
        return null;
      }
      // Mark checked for both complete and non-context-loss inconclusive results
      // so we never issue blocking checkFramebufferStatus calls every frame or
      // permanently disable scaled rendering on unsupported/inconclusive drivers.
      scaledTargetVerified = true;
    }

    return target;
  }

  function syncSize(nextLayoutWidth, nextLayoutHeight, nextPixelRatioCap = activePixelRatioCap) {
    activePixelRatioCap = nextPixelRatioCap;

    const deviceDpr =
      Platform.OS === 'web' && typeof window !== 'undefined' && window.devicePixelRatio
        ? window.devicePixelRatio
        : PixelRatio.get();
    const cappedPixelRatio = clampMobilePixelRatio(deviceDpr, activePixelRatioCap);
    const safeDeviceDpr =
      Number.isFinite(deviceDpr) && deviceDpr > 0 ? deviceDpr : 1;
    lastDevicePixelRatio = safeDeviceDpr;

    const dims = readSurfaceDimensions({
      gl,
      layoutWidth: nextLayoutWidth,
      layoutHeight: nextLayoutHeight,
      devicePixelRatio: hasWebCanvas ? 1 : safeDeviceDpr,
    });

    if (hasWebCanvas) {
      // On web, resizing the real canvas backing store with capped pixelRatio
      // scales fill-rate cleanly while CSS fills the container.
      const logicalWidth = Math.max(1, dims.layoutWidth);
      const logicalHeight = Math.max(1, dims.layoutHeight);
      const rawScale =
        safeDeviceDpr > 0 ? Math.min(1, cappedPixelRatio / safeDeviceDpr) : 1;
      const effectiveScale = scaledTargetFailed
        ? resolveBoundedFallbackRenderScale({
            presetId: activeRenderConfig?.presetId,
            devicePixelRatio: safeDeviceDpr,
            pixelRatioCap: activePixelRatioCap,
          })
        : rawScale;
      const effectivePixelRatio = scaledTargetFailed
        ? clampMobilePixelRatio(safeDeviceDpr * effectiveScale, activePixelRatioCap)
        : cappedPixelRatio;
      renderer.setPixelRatio(effectivePixelRatio);
      renderer.setSize(logicalWidth, logicalHeight, false);

      const bufferWidth = Math.max(1, Math.floor(logicalWidth * effectivePixelRatio));
      const bufferHeight = Math.max(1, Math.floor(logicalHeight * effectivePixelRatio));

      useScaledTarget = false;
      lastMetrics = {
        bufferWidth,
        bufferHeight,
        renderWidth: bufferWidth,
        renderHeight: bufferHeight,
        renderScale: effectiveScale,
        usesScaledRenderTarget: false,
        logicalWidth,
        logicalHeight,
        pixelRatio: effectivePixelRatio,
        aspect: logicalWidth / logicalHeight,
      };
      return lastMetrics;
    }

    // On native Android/iOS expo-gl, GLView owns the EGL/EXGL display surface
    // at full physical drawingBufferWidth x drawingBufferHeight.
    const rawBufferWidth =
      Number.isFinite(gl?.drawingBufferWidth) && gl.drawingBufferWidth > 0
        ? Math.floor(gl.drawingBufferWidth)
        : 0;
    const rawBufferHeight =
      Number.isFinite(gl?.drawingBufferHeight) && gl.drawingBufferHeight > 0
        ? Math.floor(gl.drawingBufferHeight)
        : 0;
    const hasValidBuffer = rawBufferWidth > 0 && rawBufferHeight > 0;

    const hasValidLayout =
      Number.isFinite(nextLayoutWidth) &&
      Number.isFinite(nextLayoutHeight) &&
      nextLayoutWidth > 0 &&
      nextLayoutHeight > 0;
    hasExplicitLayout = hasValidLayout;

    const fallbackPhysicalWidth = hasValidLayout
      ? Math.max(1, Math.round(nextLayoutWidth * safeDeviceDpr))
      : Math.max(1, dims.bufferWidth);
    const fallbackPhysicalHeight = hasValidLayout
      ? Math.max(1, Math.round(nextLayoutHeight * safeDeviceDpr))
      : Math.max(1, dims.bufferHeight);

    const targetBufferWidth = hasValidBuffer
      ? rawBufferWidth
      : fallbackPhysicalWidth;
    const targetBufferHeight = hasValidBuffer
      ? rawBufferHeight
      : fallbackPhysicalHeight;

    renderer.setPixelRatio(1);
    renderer.setSize(targetBufferWidth, targetBufferHeight, false);

    const logicalWidth = hasValidLayout
      ? Math.max(1, nextLayoutWidth)
      : Math.max(1, targetBufferWidth / safeDeviceDpr);
    const logicalHeight = hasValidLayout
      ? Math.max(1, nextLayoutHeight)
      : Math.max(1, targetBufferHeight / safeDeviceDpr);

    // LOW (performance) bypasses offscreen HalfFloat targets and the
    // fullscreen presentation pass whenever the renderer natively preserves
    // ACESFilmicToneMapping + sRGB output on the default framebuffer.
    if (canUseDirectPerformancePath()) {
      disposePresentResources();
      useScaledTarget = false;
      lastMetrics = {
        bufferWidth: targetBufferWidth,
        bufferHeight: targetBufferHeight,
        renderWidth: targetBufferWidth,
        renderHeight: targetBufferHeight,
        renderScale: 1,
        usesScaledRenderTarget: false,
        logicalWidth,
        logicalHeight,
        pixelRatio: cappedPixelRatio,
        aspect: logicalWidth / logicalHeight,
      };
      return lastMetrics;
    }

    const rawScale =
      safeDeviceDpr > 0 ? Math.min(1, Math.max(0.25, cappedPixelRatio / safeDeviceDpr)) : 1;
    const halfFloatAvailable = !halfFloatTargetFailed && supportsHalfFloatColorTarget();
    const desiredScale = halfFloatAvailable
      ? rawScale
      : resolveBoundedFallbackRenderScale({
          presetId: activeRenderConfig?.presetId,
          devicePixelRatio: safeDeviceDpr,
          pixelRatioCap: activePixelRatioCap,
        });
    const desiredType = halfFloatAvailable ? THREE.HalfFloatType : UNSIGNED_BYTE_TYPE;

    const candidateRenderWidth = Math.max(1, Math.round(targetBufferWidth * desiredScale));
    const candidateRenderHeight = Math.max(1, Math.round(targetBufferHeight * desiredScale));
    const shouldScale =
      !scaledTargetFailed &&
      (candidateRenderWidth < targetBufferWidth ||
        candidateRenderHeight < targetBufferHeight);

    let activeScaled = shouldScale;
    let activeScale = desiredScale;
    let renderWidth = shouldScale ? candidateRenderWidth : targetBufferWidth;
    let renderHeight = shouldScale ? candidateRenderHeight : targetBufferHeight;

    if (shouldScale) {
      let target = ensureScaledRenderTarget(renderWidth, renderHeight, desiredType);
      if (!target && desiredType === THREE.HalfFloatType) {
        halfFloatTargetFailed = true;
        fallbackReason = fallbackReason || 'halffloat_target_alloc_failed';
        const fallbackScale = resolveBoundedFallbackRenderScale({
          presetId: activeRenderConfig?.presetId,
          devicePixelRatio: safeDeviceDpr,
          pixelRatioCap: activePixelRatioCap,
        });
        const fbWidth = Math.max(1, Math.round(targetBufferWidth * fallbackScale));
        const fbHeight = Math.max(1, Math.round(targetBufferHeight * fallbackScale));
        if (fbWidth < targetBufferWidth || fbHeight < targetBufferHeight) {
          target = ensureScaledRenderTarget(fbWidth, fbHeight, UNSIGNED_BYTE_TYPE);
          if (target) {
            activeScale = fallbackScale;
            renderWidth = fbWidth;
            renderHeight = fbHeight;
          }
        }
      }
      if (!target || scaledTargetFailed) {
        scaledTargetFailed = true;
        fallbackReason = fallbackReason || 'render_target_alloc_failed';
        disposeScaledTargetOnly();
        activeScaled = false;
        activeScale = 1;
        renderWidth = targetBufferWidth;
        renderHeight = targetBufferHeight;
      }
    } else if (scaledRenderTarget) {
      disposeScaledTargetOnly();
    }
    useScaledTarget = activeScaled;
    if (!halfFloatAvailable && activeScaled && !fallbackReason) {
      fallbackReason = 'halffloat_unsupported';
    }

    lastMetrics = {
      bufferWidth: targetBufferWidth,
      bufferHeight: targetBufferHeight,
      renderWidth,
      renderHeight,
      renderScale: activeScaled ? activeScale : 1,
      usesScaledRenderTarget: activeScaled,
      logicalWidth,
      logicalHeight,
      pixelRatio: cappedPixelRatio,
      aspect: logicalWidth / logicalHeight,
    };
    return lastMetrics;
  }

  function updateRenderConfig(nextConfig) {
    if (!nextConfig || typeof nextConfig !== 'object' || isDisposed) {
      return lastMetrics;
    }
    activeRenderConfig = nextConfig;
    if (nextConfig.renderer) {
      if (renderer.shadowMap) {
        renderer.shadowMap.enabled = Boolean(nextConfig.renderer.shadowsEnabled);
      }
      if (nextConfig.renderer.outputColorSpace !== undefined) {
        renderer.outputColorSpace = nextConfig.renderer.outputColorSpace;
      }
      if (nextConfig.renderer.toneMapping !== undefined) {
        renderer.toneMapping = nextConfig.renderer.toneMapping;
      }
      if (Number.isFinite(nextConfig.renderer.toneMappingExposure)) {
        renderer.toneMappingExposure = nextConfig.renderer.toneMappingExposure;
      }
    }
    if (presentScene?.background?.isColor && nextConfig.renderer?.backgroundColorHex !== undefined) {
      presentScene.background.setHex(nextConfig.renderer.backgroundColorHex);
    }
    const nextCap = Number.isFinite(nextConfig.pixelRatioCap)
      ? nextConfig.pixelRatioCap
      : activePixelRatioCap;
    return syncSize(
      hasExplicitLayout ? lastMetrics.logicalWidth : 0,
      hasExplicitLayout ? lastMetrics.logicalHeight : 0,
      nextCap
    );
  }

  function syncSurfaceIfChanged() {
    if (
      hasWebCanvas ||
      !Number.isFinite(gl?.drawingBufferWidth) ||
      gl.drawingBufferWidth <= 0 ||
      !Number.isFinite(gl?.drawingBufferHeight) ||
      gl.drawingBufferHeight <= 0
    ) {
      return null;
    }
    const dbWidth = Math.floor(gl.drawingBufferWidth);
    const dbHeight = Math.floor(gl.drawingBufferHeight);
    if (dbWidth === lastMetrics.bufferWidth && dbHeight === lastMetrics.bufferHeight) {
      return null;
    }
    return syncSize(
      hasExplicitLayout ? lastMetrics.logicalWidth : 0,
      hasExplicitLayout ? lastMetrics.logicalHeight : 0,
      activePixelRatioCap
    );
  }

  function compileScene(scene, camera) {
    if (!scene || !camera || typeof renderer.compile !== 'function') {
      return;
    }
    const target = bindVerifiedScaledTarget();
    if (target) {
      try {
        renderer.compile(scene, camera);
      } finally {
        renderer.setRenderTarget(null);
      }
      if (!presentSceneCompiled && presentScene && presentCamera) {
        renderer.compile(presentScene, presentCamera);
        presentSceneCompiled = true;
      }
      return;
    }
    renderer.setRenderTarget(null);
    renderer.compile(scene, camera);
  }

  function preuploadTexture(texture) {
    if (
      !texture ||
      !texture.isTexture ||
      texture.isRenderTargetTexture ||
      texture.userData?.isDisposed ||
      typeof renderer.initTexture !== 'function'
    ) {
      return false;
    }
    try {
      renderer.initTexture(texture);
      return true;
    } catch {
      return false;
    }
  }

  function renderScene(
    scene,
    camera,
    { skipPresent = false, skipSurfaceSync = false } = {}
  ) {
    if (!scene || !camera || typeof renderer.render !== 'function') {
      return;
    }

    if (!skipSurfaceSync) {
      syncSurfaceIfChanged();
    }

    const target = bindVerifiedScaledTarget();
    if (!target) {
      renderer.setRenderTarget(null);
      if (lastMetrics.bufferWidth > 0 && lastMetrics.bufferHeight > 0) {
        renderer.setViewport(0, 0, lastMetrics.bufferWidth, lastMetrics.bufferHeight);
        renderer.setScissorTest(false);
      }
      if (!diagnosticsEnabled) {
        renderer.render(scene, camera);
        return;
      }
      const sceneStartMs = nowFn();
      renderer.render(scene, camera);
      const sceneMs = Math.max(0, nowFn() - sceneStartMs);
      lastRenderTiming.sceneRenderMs = sceneMs;
      lastRenderTiming.presentPassMs = 0;
      lastRenderTiming.totalRenderMs = sceneMs;
      captureRendererRenderCounts(lastRendererInfo.scene);
      lastRendererInfo.presentPass.calls = 0;
      lastRendererInfo.presentPass.triangles = 0;
      lastRendererInfo.combinedFrame.calls = lastRendererInfo.scene.calls;
      lastRendererInfo.combinedFrame.triangles = lastRendererInfo.scene.triangles;
      captureRendererMemoryAndPrograms();
      return;
    }

    const prevAutoClear = renderer.autoClear;
    const prevAutoClearColor = renderer.autoClearColor;
    const prevAutoClearDepth = renderer.autoClearDepth;
    const prevShadowAutoUpdate = renderer.shadowMap
      ? renderer.shadowMap.autoUpdate
      : true;
    try {
      if (!diagnosticsEnabled) {
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        if (lastMetrics.bufferWidth > 0 && lastMetrics.bufferHeight > 0) {
          renderer.setViewport(0, 0, lastMetrics.bufferWidth, lastMetrics.bufferHeight);
          renderer.setScissorTest(false);
        }
        if (!skipPresent && presentScene && presentCamera) {
          renderer.autoClear = true;
          renderer.autoClearColor = true;
          renderer.autoClearDepth = true;
          if (renderer.shadowMap) {
            renderer.shadowMap.autoUpdate = false;
          }
          renderer.render(presentScene, presentCamera);
        }
      } else {
        const sceneStartMs = nowFn();
        renderer.render(scene, camera);
        const sceneMs = Math.max(0, nowFn() - sceneStartMs);
        // Capture scene draw calls/triangles BEFORE presentScene overwrites
        // Three.js renderer.info.render (autoReset defaults to true).
        captureRendererRenderCounts(lastRendererInfo.scene);

        renderer.setRenderTarget(null);
        if (lastMetrics.bufferWidth > 0 && lastMetrics.bufferHeight > 0) {
          renderer.setViewport(0, 0, lastMetrics.bufferWidth, lastMetrics.bufferHeight);
          renderer.setScissorTest(false);
        }
        let presentMs = 0;
        lastRendererInfo.presentPass.calls = 0;
        lastRendererInfo.presentPass.triangles = 0;
        if (!skipPresent && presentScene && presentCamera) {
          renderer.autoClear = true;
          renderer.autoClearColor = true;
          renderer.autoClearDepth = true;
          if (renderer.shadowMap) {
            renderer.shadowMap.autoUpdate = false;
          }
          const presentStartMs = nowFn();
          renderer.render(presentScene, presentCamera);
          presentMs = Math.max(0, nowFn() - presentStartMs);
          captureRendererRenderCounts(lastRendererInfo.presentPass);
        }
        lastRenderTiming.sceneRenderMs = sceneMs;
        lastRenderTiming.presentPassMs = presentMs;
        lastRenderTiming.totalRenderMs = sceneMs + presentMs;
        lastRendererInfo.combinedFrame.calls =
          lastRendererInfo.scene.calls + lastRendererInfo.presentPass.calls;
        lastRendererInfo.combinedFrame.triangles =
          lastRendererInfo.scene.triangles + lastRendererInfo.presentPass.triangles;
        captureRendererMemoryAndPrograms();
      }
    } finally {
      renderer.setRenderTarget(null);
      renderer.autoClear = prevAutoClear;
      renderer.autoClearColor = prevAutoClearColor;
      renderer.autoClearDepth = prevAutoClearDepth;
      if (renderer.shadowMap) {
        renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
      }
    }
  }

  function presentFrame() {
    if (typeof gl.endFrameEXP === 'function') {
      if (!diagnosticsEnabled) {
        gl.endFrameEXP();
      } else {
        const startMs = nowFn();
        gl.endFrameEXP();
        lastRenderTiming.presentFrameMs = Math.max(0, nowFn() - startMs);
      }
    } else if (diagnosticsEnabled) {
      lastRenderTiming.presentFrameMs = 0;
    }
  }

  function isContextLost() {
    if (typeof gl.isContextLost === 'function') {
      try {
        return Boolean(gl.isContextLost());
      } catch {
        return true;
      }
    }
    return false;
  }

  function dispatchContextLost() {
    scaledTargetVerified = false;
    presentSceneCompiled = false;
    if (!hasWebCanvas && typeof canvas.dispatchEvent === 'function') {
      canvas.dispatchEvent({
        type: 'webglcontextlost',
        preventDefault() {},
      });
    }
  }

  function dispose() {
    isDisposed = true;
    try {
      renderer.setRenderTarget(null);
    } catch {
      // Guard against native context teardown occurring before JS dispose.
    }
    disposePresentResources();
    try {
      renderer.renderLists?.dispose?.();
    } catch {
      // Best-effort render-list cleanup.
    }
    try {
      renderer.dispose();
    } catch {
      // Guard against native context teardown occurring before JS dispose.
    }
    if (attachedCanvasToGl && gl.canvas === canvas) {
      try {
        gl.canvas = undefined;
      } catch {
        // Ignore non-configurable context properties during teardown.
      }
    }
  }

  const initialMetrics = syncSize(layoutWidth, layoutHeight, renderConfig.pixelRatioCap);

  return {
    renderer,
    canvas,
    gl,
    isNativeContext: !hasWebCanvas,
    getMetrics: () => lastMetrics,
    initialMetrics,
    syncSize,
    updateRenderConfig,
    syncSurfaceIfChanged,
    compileScene,
    preuploadTexture,
    renderScene,
    presentFrame,
    isContextLost,
    dispatchContextLost,
    setDiagnosticsEnabled: (nextEnabled) => {
      diagnosticsEnabled = Boolean(nextEnabled);
    },
    getLastRenderTimings: () => lastRenderTiming,
    getDiagnosticsSnapshot,
    dispose,
  };
}
