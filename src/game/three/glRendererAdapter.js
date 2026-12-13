import { PixelRatio, Platform } from 'react-native';
import * as THREE from 'three';
import { clampMobilePixelRatio } from './renderConfig';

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
  renderer.setClearColor(
    renderConfig.renderer.backgroundColorHex,
    renderConfig.renderer.clearAlpha
  );

  let activePixelRatioCap = renderConfig.pixelRatioCap;
  let lastMetrics = {
    bufferWidth: 0,
    bufferHeight: 0,
    logicalWidth: 0,
    logicalHeight: 0,
    pixelRatio: 1,
    aspect: 16 / 9,
  };

  function syncSize(nextLayoutWidth, nextLayoutHeight, nextPixelRatioCap = activePixelRatioCap) {
    activePixelRatioCap = nextPixelRatioCap;

    const deviceDpr =
      Platform.OS === 'web' && typeof window !== 'undefined' && window.devicePixelRatio
        ? window.devicePixelRatio
        : PixelRatio.get();
    const cappedPixelRatio = clampMobilePixelRatio(deviceDpr, activePixelRatioCap);
    const safeDeviceDpr =
      Number.isFinite(deviceDpr) && deviceDpr > 0 ? deviceDpr : 1;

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
      renderer.setPixelRatio(cappedPixelRatio);
      renderer.setSize(logicalWidth, logicalHeight, false);

      const bufferWidth = Math.max(1, Math.floor(logicalWidth * cappedPixelRatio));
      const bufferHeight = Math.max(1, Math.floor(logicalHeight * cappedPixelRatio));

      lastMetrics = {
        bufferWidth,
        bufferHeight,
        logicalWidth,
        logicalHeight,
        pixelRatio: cappedPixelRatio,
        aspect: logicalWidth / logicalHeight,
      };
      return lastMetrics;
    }

    // On native Android/iOS expo-gl, GLView allocates the EGL surface at device
    // density. gl.drawingBufferWidth/Height reflect the initial viewport, while
    // subsequent layout changes (split-screen, system bars, orientation settle)
    // resize the surface to layout * deviceDpr. Prefer exact drawingBuffer dims
    // when within rounding tolerance (4px) to avoid fractional DPR drift, and
    // adapt to resized layout physical dimensions otherwise.
    const rawBufferWidth =
      Number.isFinite(gl?.drawingBufferWidth) && gl.drawingBufferWidth > 0
        ? Math.floor(gl.drawingBufferWidth)
        : 0;
    const rawBufferHeight =
      Number.isFinite(gl?.drawingBufferHeight) && gl.drawingBufferHeight > 0
        ? Math.floor(gl.drawingBufferHeight)
        : 0;

    let targetBufferWidth = Math.max(1, dims.bufferWidth);
    let targetBufferHeight = Math.max(1, dims.bufferHeight);

    if (
      Number.isFinite(nextLayoutWidth) &&
      Number.isFinite(nextLayoutHeight) &&
      nextLayoutWidth > 0 &&
      nextLayoutHeight > 0
    ) {
      const expectedPhysicalWidth = Math.max(
        1,
        Math.round(nextLayoutWidth * safeDeviceDpr)
      );
      const expectedPhysicalHeight = Math.max(
        1,
        Math.round(nextLayoutHeight * safeDeviceDpr)
      );
      const matchesInitialBuffer =
        rawBufferWidth > 0 &&
        rawBufferHeight > 0 &&
        Math.abs(rawBufferWidth - expectedPhysicalWidth) <= 4 &&
        Math.abs(rawBufferHeight - expectedPhysicalHeight) <= 4;

      if (matchesInitialBuffer) {
        targetBufferWidth = rawBufferWidth;
        targetBufferHeight = rawBufferHeight;
      } else {
        targetBufferWidth = expectedPhysicalWidth;
        targetBufferHeight = expectedPhysicalHeight;
      }
    }

    renderer.setPixelRatio(1);
    renderer.setSize(targetBufferWidth, targetBufferHeight, false);

    lastMetrics = {
      bufferWidth: targetBufferWidth,
      bufferHeight: targetBufferHeight,
      logicalWidth: Math.max(1, dims.layoutWidth),
      logicalHeight: Math.max(1, dims.layoutHeight),
      pixelRatio: cappedPixelRatio,
      aspect: targetBufferWidth / targetBufferHeight,
    };
    return lastMetrics;
  }

  function presentFrame() {
    if (typeof gl.endFrameEXP === 'function') {
      gl.endFrameEXP();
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
    if (!hasWebCanvas && typeof canvas.dispatchEvent === 'function') {
      canvas.dispatchEvent({
        type: 'webglcontextlost',
        preventDefault() {},
      });
    }
  }

  function dispose() {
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
    presentFrame,
    isContextLost,
    dispatchContextLost,
    dispose,
  };
}
