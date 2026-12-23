/**
 * Procedural Hazard SFX & Subtitle Controller for THE ABYSS (Android / Expo).
 *
 * Faithful offline PCM WAV realization of Web `HorrorAudioEngine.js` +
 * `audioSynthesis.js` hazard cues:
 * - State-transition cues (`warning` & `active`) for all 10 `HAZARD_TYPES`
 * - Aftermath interaction cues (`seal_steam_pipe`, `insulate_wiring`,
 *   `secure_floor_opening`, `clear_duct`, `clear_pipe`, `clear_tank`,
 *   `clear_machinery`, `clear_rubble` / fallback)
 * - Duct clearing stage cues (`brace`, `scrape_primary`, `scrape_sweep`) with
 *   immediate/fade cancellation via `stopDuctClearingCues`
 * - 2D spatial distance + maze wall-occlusion attenuation & multi-band biquad
 *   low-pass muffling
 * - Prioritized hazard subtitles with 900 ms deduplication and spatial audibility
 *   gating
 */

import { Platform } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AUDIO_DEFAULTS } from '../../theme/tokens';
import { HAZARD_TYPES } from '../generation/hazardTypes';
import {
  OCCLUSION_MUFFLE_BANDS,
  applyOcclusionMuffleToSamples,
  computeSpatialWallAttenuation,
  encodeMonoWavDataUri,
  nowMonotonicMs,
} from './EnemySfxController';

const SAMPLE_RATE = 22050;
const MAX_CACHED_PLAYERS = 18;
const MAX_ACTIVE_VOICES = 8;
const MIN_AUDIBLE_GAIN = 0.002;

export const HAZARD_AUDIO_MAX_DISTANCE = 18.0;
export const HAZARD_INTERACTION_MAX_DISTANCE = 14.0;
export const DUCT_CLEARING_MAX_DISTANCE = 12.0;
export const HAZARD_REF_DISTANCE = 1.8;
export const HAZARD_ROLLOFF = 1.45;
export const HAZARD_WALL_ATT_BASE = 0.45;
export const HAZARD_MIN_OCCLUSION_GAIN = 0.08;
export const SPATIAL_AUDIBILITY_GAIN_THRESHOLD = 0.005;
export const SUBTITLE_DEDUP_WINDOW_MS = 900;

function clampUnit(value, fallback = 0) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

// Deterministic 2.0-second pink-tinted noise buffer matching Web `createNoiseBuffer`
let CACHED_PINK_NOISE = null;
function getDeterministicPinkNoiseBuffer() {
  if (CACHED_PINK_NOISE) return CACHED_PINK_NOISE;
  const length = Math.floor(SAMPLE_RATE * 2.0);
  const data = new Float32Array(length);
  let state = 0x9e3779b9 | 0;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;

  const nextWhite = () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return ((state >>> 0) / 4294967295) * 2 - 1;
  };

  for (let i = 0; i < length; i += 1) {
    const white = nextWhite();
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    data[i] = clamp((b0 + b1 + b2 + white * 0.18) * 0.7, -1, 1);
  }
  CACHED_PINK_NOISE = data;
  return data;
}

function oscSample(type, phase) {
  const frac = (phase / (2 * Math.PI)) % 1;
  const pos = frac < 0 ? frac + 1 : frac;
  switch (type) {
    case 'sawtooth':
      return pos * 2 - 1;
    case 'square':
      return pos < 0.5 ? 1 : -1;
    case 'triangle':
      return 1 - 4 * Math.abs(Math.round(pos - 0.25) - (pos - 0.25));
    case 'sine':
    default:
      return Math.sin(phase);
  }
}

function sweepFreqAt(fStart, fEnd, tNorm) {
  const a = Math.max(20, fStart);
  const b = Math.max(20, fEnd);
  if (Math.abs(b - a) < 1e-4) return a;
  return a * Math.pow(b / a, clamp(tNorm, 0, 1));
}

function createBiquadState() {
  return { x1: 0, x2: 0, y1: 0, y2: 0 };
}

function stepBiquadSample(state, x0, filterType, freqHz, q = 1.0) {
  if (!filterType) return x0;
  const nyquist = SAMPLE_RATE * 0.45;
  const freq = clamp(freqHz, 40, nyquist);
  const safeQ = Math.max(0.25, q);
  const w0 = (2 * Math.PI * freq) / SAMPLE_RATE;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * safeQ);

  let b0;
  let b1;
  let b2;
  if (filterType === 'highpass') {
    b0 = (1 + cosW0) * 0.5;
    b1 = -(1 + cosW0);
    b2 = (1 + cosW0) * 0.5;
  } else if (filterType === 'bandpass') {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  } else {
    // lowpass
    b0 = (1 - cosW0) * 0.5;
    b1 = 1 - cosW0;
    b2 = (1 - cosW0) * 0.5;
  }

  const a0 = 1 + alpha;
  const a1 = -2 * cosW0;
  const a2 = 1 - alpha;

  const y0 =
    (b0 / a0) * x0 +
    (b1 / a0) * state.x1 +
    (b2 / a0) * state.x2 -
    (a1 / a0) * state.y1 -
    (a2 / a0) * state.y2;

  state.x2 = state.x1;
  state.x1 = x0;
  state.y2 = state.y1;
  state.y1 = y0;
  return y0;
}

function renderToneBurst(
  outSamples,
  {
    type = 'sine',
    freqStart = 120,
    freqEnd = 80,
    duration = 0.25,
    attack = 0.01,
    gain = 0.3,
    filterType = null,
    filterFreq = 1800,
    filterFreqEnd = null,
    filterQ = 1.0,
    delay = 0,
  } = {}
) {
  const safeDur = Math.max(0.03, Number.isFinite(duration) ? duration : 0.25);
  const startIdx = Math.max(0, Math.floor(Math.max(0, delay) * SAMPLE_RATE));
  const len = Math.max(1, Math.floor(safeDur * SAMPLE_RATE));
  const endIdx = Math.min(outSamples.length, startIdx + len);
  const attackTime = Math.max(0.001, Math.min(attack, safeDur * 0.4));
  const targetGain = Math.max(0.001, gain);
  const fStart = Math.max(20, freqStart);
  const fEnd = Math.max(20, freqEnd);
  const filtStart = Math.max(40, filterFreq);
  const filtEnd =
    filterFreqEnd && filterFreqEnd !== filterFreq ? Math.max(40, filterFreqEnd) : filtStart;
  const biquad = filterType ? createBiquadState() : null;

  let phase = 0;
  const dt = 1 / SAMPLE_RATE;

  for (let i = startIdx; i < endIdx; i += 1) {
    const t = (i - startIdx) * dt;
    const tNorm = t / safeDur;
    const instFreq = sweepFreqAt(fStart, fEnd, tNorm);
    phase += 2 * Math.PI * instFreq * dt;

    let env;
    if (t <= attackTime) {
      env = 0.0001 + (targetGain - 0.0001) * (t / attackTime);
    } else {
      const remDur = Math.max(0.002, safeDur - attackTime);
      const decayNorm = (t - attackTime) / remDur;
      env = targetGain * Math.pow(0.0001 / targetGain, clamp(decayNorm, 0, 1));
    }

    let sample = oscSample(type, phase) * env;
    if (biquad) {
      const instFilt = sweepFreqAt(filtStart, filtEnd, tNorm);
      sample = stepBiquadSample(biquad, sample, filterType, instFilt, filterQ);
    }
    outSamples[i] += sample;
  }
}

function renderNoiseBurst(
  outSamples,
  {
    duration = 0.25,
    attack = 0.01,
    gain = 0.25,
    filterType = 'bandpass',
    filterFreq = 1200,
    filterFreqEnd = null,
    filterQ = 1.4,
    delay = 0,
    noiseOffset = 0,
  } = {}
) {
  const noiseBuf = getDeterministicPinkNoiseBuffer();
  const safeDur = Math.max(0.02, Number.isFinite(duration) ? duration : 0.25);
  const startIdx = Math.max(0, Math.floor(Math.max(0, delay) * SAMPLE_RATE));
  const len = Math.max(1, Math.floor(safeDur * SAMPLE_RATE));
  const endIdx = Math.min(outSamples.length, startIdx + len);
  const attackTime = Math.max(0.001, Math.min(attack, safeDur * 0.4));
  const targetGain = Math.max(0.001, gain);
  const filtStart = Math.max(40, filterFreq);
  const filtEnd =
    filterFreqEnd && filterFreqEnd !== filterFreq ? Math.max(40, filterFreqEnd) : filtStart;
  const biquad = filterType ? createBiquadState() : null;
  const dt = 1 / SAMPLE_RATE;

  for (let i = startIdx; i < endIdx; i += 1) {
    const localIdx = i - startIdx;
    const t = localIdx * dt;
    const tNorm = t / safeDur;

    let env;
    if (t <= attackTime) {
      env = 0.0001 + (targetGain - 0.0001) * (t / attackTime);
    } else {
      const remDur = Math.max(0.002, safeDur - attackTime);
      const decayNorm = (t - attackTime) / remDur;
      env = targetGain * Math.pow(0.0001 / targetGain, clamp(decayNorm, 0, 1));
    }

    const noiseVal = noiseBuf[(localIdx + noiseOffset) % noiseBuf.length];
    let sample = noiseVal * env;
    if (biquad) {
      const instFilt = sweepFreqAt(filtStart, filtEnd, tNorm);
      sample = stepBiquadSample(biquad, sample, filterType, instFilt, filterQ);
    }
    outSamples[i] += sample;
  }
}

function finalizeSamples(samples, maxPeak = 0.9) {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  if (peak > maxPeak && peak > 1e-6) {
    const scale = maxPeak / peak;
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] *= scale;
    }
  }
  // Short head/tail de-click fade (3 ms)
  const fadeSamples = Math.min(Math.floor(SAMPLE_RATE * 0.003), Math.floor(samples.length / 4));
  for (let i = 0; i < fadeSamples; i += 1) {
    const w = (i + 1) / (fadeSamples + 1);
    samples[i] *= w;
    samples[samples.length - 1 - i] *= w;
  }
  return samples;
}

/**
 * Resolves Web-aligned hazard state-transition subtitles and priorities
 * matching `HorrorAudioEngine._resolveHazardSubtitle`.
 */
export function resolveHazardSubtitle(hazardType, state) {
  if (state !== 'warning' && state !== 'active') return null;
  const isWarning = state === 'warning';
  switch (hazardType) {
    case HAZARD_TYPES.CEILING_COLLAPSE:
      return {
        text: isWarning ? 'Ceiling cracking and dropping dust' : 'Ceiling collapse impact',
        priority: isWarning ? 10 : 15,
      };
    case HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE:
      return {
        text: isWarning
          ? 'Wooden furniture creaking and shaking'
          : 'Furniture collapse and splintering',
        priority: isWarning ? 9 : 14,
      };
    case HAZARD_TYPES.FALLING_PIPES_FIXTURES:
      return {
        text: isWarning
          ? 'Metallic rattling and overhead pipe creaking'
          : 'Heavy metal pipe fixture falling and crashing',
        priority: isWarning ? 9 : 14,
      };
    case HAZARD_TYPES.STEAM_PIPE_BURST:
      return {
        text: isWarning ? 'Steam pipe hissing and pressurizing' : 'High-pressure steam burst',
        priority: isWarning ? 9 : 14,
      };
    case HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING:
      return {
        text: isWarning
          ? 'Exposed wiring buzzing and sparking'
          : 'Electrical discharge crackling',
        priority: isWarning ? 10 : 14,
      };
    case HAZARD_TYPES.COLLAPSING_FLOOR_GRATE:
      return {
        text: isWarning ? 'Floor grate creaking and bending' : 'Metal grate collapsing',
        priority: isWarning ? 10 : 14,
      };
    case HAZARD_TYPES.WALL_COLLAPSE:
      return {
        text: isWarning
          ? 'Structural wall cracking and groaning'
          : 'Wall collapsing with falling rubble',
        priority: isWarning ? 10 : 15,
      };
    case HAZARD_TYPES.FALLING_WATER_TANK:
      return {
        text: isWarning
          ? 'Water tank creaking and leaking'
          : 'Tank rupturing with rushing water',
        priority: isWarning ? 10 : 15,
      };
    case HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY:
      return {
        text: isWarning
          ? 'Suspended machinery creaking and swaying'
          : 'Heavy machinery crashing down',
        priority: isWarning ? 10 : 15,
      };
    case HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE:
      return {
        text: isWarning
          ? 'Ventilation duct rattling and sagging'
          : 'Ventilation duct crashing down',
        priority: isWarning ? 10 : 15,
      };
    default:
      return null;
  }
}

/**
 * Resolves Web-aligned hazard aftermath interaction subtitles and priorities
 * matching `HorrorAudioEngine._resolveHazardInteractionSubtitle`.
 */
export function resolveHazardInteractionSubtitle(action, hazardType = null) {
  switch (action) {
    case 'seal_steam_pipe':
      return { text: 'Steam pipe sealed', priority: 11 };
    case 'insulate_wiring':
      return { text: 'Exposed wiring insulated', priority: 11 };
    case 'secure_floor_opening':
      return { text: 'Floor opening secured', priority: 11 };
    case 'clear_pipe':
      return { text: 'Fallen pipe moved aside', priority: 10 };
    case 'clear_furniture':
      return { text: 'Fallen furniture cleared', priority: 10 };
    case 'clear_tank':
      return { text: 'Fallen tank moved aside', priority: 10 };
    case 'clear_machinery':
      return { text: 'Fallen machinery moved aside', priority: 10 };
    case 'clear_duct':
      return { text: 'Fallen duct moved aside', priority: 10 };
    case 'clear_rubble':
      return {
        text:
          hazardType === HAZARD_TYPES.WALL_COLLAPSE
            ? 'Fallen masonry cleared'
            : 'Ceiling rubble cleared',
        priority: 10,
      };
    default:
      return { text: 'Hazard aftermath cleared', priority: 9 };
  }
}

/**
 * Offline deterministic synthesis matching Web `audioSynthesis.js` `triggerHazardCue`
 * for all 10 hazard types across `'warning'` and `'active'` states.
 */
export function synthesizeHazardCueSamples(hazardType, state) {
  if (state === 'warning') {
    if (hazardType === HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING) {
      const samples = new Float32Array(Math.floor(0.52 * SAMPLE_RATE));
      renderToneBurst(samples, {
        type: 'sawtooth',
        freqStart: 118,
        freqEnd: 136,
        duration: 0.48,
        attack: 0.03,
        gain: 0.18,
        filterType: 'bandpass',
        filterFreq: 380,
        filterQ: 2.8,
      });
      renderNoiseBurst(samples, {
        duration: 0.14,
        gain: 0.24,
        filterType: 'highpass',
        filterFreq: 2100,
        filterFreqEnd: 3400,
        filterQ: 2.2,
        noiseOffset: 101,
      });
      renderNoiseBurst(samples, {
        duration: 0.09,
        gain: 0.18,
        filterType: 'bandpass',
        filterFreq: 3100,
        filterQ: 4.5,
        noiseOffset: 733,
      });
      return finalizeSamples(samples, 0.9);
    }

    if (hazardType === HAZARD_TYPES.COLLAPSING_FLOOR_GRATE) {
      const samples = new Float32Array(Math.floor(0.56 * SAMPLE_RATE));
      renderToneBurst(samples, {
        type: 'sawtooth',
        freqStart: 98,
        freqEnd: 62,
        duration: 0.54,
        attack: 0.04,
        gain: 0.22,
        filterType: 'bandpass',
        filterFreq: 290,
        filterQ: 4.2,
      });
      renderToneBurst(samples, {
        type: 'triangle',
        freqStart: 420,
        freqEnd: 245,
        duration: 0.18,
        attack: 0.01,
        gain: 0.16,
        filterType: 'bandpass',
        filterFreq: 960,
        filterQ: 3.4,
      });
      renderNoiseBurst(samples, {
        duration: 0.22,
        gain: 0.15,
        filterType: 'bandpass',
        filterFreq: 1850,
        filterFreqEnd: 1100,
        filterQ: 2.2,
        noiseOffset: 1291,
      });
      return finalizeSamples(samples, 0.9);
    }

    if (hazardType === HAZARD_TYPES.WALL_COLLAPSE) {
      const samples = new Float32Array(Math.floor(0.68 * SAMPLE_RATE));
      renderToneBurst(samples, {
        type: 'sawtooth',
        freqStart: 64,
        freqEnd: 42,
        duration: 0.65,
        attack: 0.06,
        gain: 0.24,
        filterType: 'lowpass',
        filterFreq: 220,
      });
      renderToneBurst(samples, {
        type: 'square',
        freqStart: 360,
        freqEnd: 150,
        duration: 0.14,
        attack: 0.005,
        gain: 0.18,
        filterType: 'bandpass',
        filterFreq: 820,
        filterQ: 3.0,
      });
      renderNoiseBurst(samples, {
        duration: 0.28,
        gain: 0.16,
        filterType: 'bandpass',
        filterFreq: 1750,
        filterFreqEnd: 950,
        filterQ: 1.8,
        noiseOffset: 2089,
      });
      return finalizeSamples(samples, 0.9);
    }

    if (hazardType === HAZARD_TYPES.FALLING_WATER_TANK) {
      const samples = new Float32Array(Math.floor(0.58 * SAMPLE_RATE));
      renderToneBurst(samples, {
        type: 'sawtooth',
        freqStart: 155,
        freqEnd: 92,
        duration: 0.56,
        attack: 0.05,
        gain: 0.22,
        filterType: 'lowpass',
        filterFreq: 420,
      });
      renderToneBurst(samples, {
        type: 'triangle',
        freqStart: 420,
        freqEnd: 260,
        duration: 0.16,
        attack: 0.008,
        gain: 0.17,
        filterType: 'bandpass',
        filterFreq: 760,
        filterQ: 2.8,
      });
      renderNoiseBurst(samples, {
        duration: 0.34,
        gain: 0.2,
        filterType: 'bandpass',
        filterFreq: 2200,
        filterFreqEnd: 1400,
        filterQ: 1.9,
        noiseOffset: 2903,
      });
      return finalizeSamples(samples, 0.9);
    }

    if (hazardType === HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY) {
      const samples = new Float32Array(Math.floor(0.64 * SAMPLE_RATE));
      renderToneBurst(samples, {
        type: 'sawtooth',
        freqStart: 96,
        freqEnd: 58,
        duration: 0.62,
        attack: 0.06,
        gain: 0.24,
        filterType: 'lowpass',
        filterFreq: 340,
      });
      renderToneBurst(samples, {
        type: 'triangle',
        freqStart: 540,
        freqEnd: 340,
        duration: 0.22,
        attack: 0.01,
        gain: 0.18,
        filterType: 'bandpass',
        filterFreq: 980,
        filterQ: 3.4,
      });
      renderNoiseBurst(samples, {
        duration: 0.26,
        gain: 0.18,
        filterType: 'bandpass',
        filterFreq: 2600,
        filterFreqEnd: 1700,
        filterQ: 2.2,
        noiseOffset: 3761,
      });
      return finalizeSamples(samples, 0.9);
    }

    if (hazardType === HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE) {
      const samples = new Float32Array(Math.floor(0.56 * SAMPLE_RATE));
      renderToneBurst(samples, {
        type: 'sawtooth',
        freqStart: 148,
        freqEnd: 112,
        duration: 0.54,
        attack: 0.04,
        gain: 0.22,
        filterType: 'bandpass',
        filterFreq: 380,
        filterQ: 3.2,
      });
      renderToneBurst(samples, {
        type: 'triangle',
        freqStart: 620,
        freqEnd: 390,
        duration: 0.2,
        attack: 0.008,
        gain: 0.17,
        filterType: 'bandpass',
        filterFreq: 1150,
        filterQ: 3.5,
      });
      renderNoiseBurst(samples, {
        duration: 0.3,
        gain: 0.19,
        filterType: 'bandpass',
        filterFreq: 3100,
        filterFreqEnd: 1900,
        filterQ: 2.0,
        noiseOffset: 4481,
      });
      return finalizeSamples(samples, 0.9);
    }

    if (hazardType === HAZARD_TYPES.CEILING_COLLAPSE) {
      const samples = new Float32Array(Math.floor(0.58 * SAMPLE_RATE));
      renderToneBurst(samples, {
        type: 'sawtooth',
        freqStart: 92,
        freqEnd: 54,
        duration: 0.56,
        attack: 0.04,
        gain: 0.22,
        filterType: 'lowpass',
        filterFreq: 260,
      });
      renderNoiseBurst(samples, {
        duration: 0.34,
        gain: 0.2,
        filterType: 'bandpass',
        filterFreq: 1950,
        filterFreqEnd: 1100,
        filterQ: 1.8,
        noiseOffset: 5119,
      });
      renderToneBurst(samples, {
        type: 'triangle',
        freqStart: 280,
        freqEnd: 135,
        duration: 0.14,
        attack: 0.006,
        gain: 0.16,
        filterType: 'bandpass',
        filterFreq: 680,
      });
      return finalizeSamples(samples, 0.9);
    }

    if (hazardType === HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE) {
      const samples = new Float32Array(Math.floor(0.46 * SAMPLE_RATE));
      renderToneBurst(samples, {
        type: 'sawtooth',
        freqStart: 225,
        freqEnd: 148,
        duration: 0.44,
        attack: 0.03,
        gain: 0.21,
        filterType: 'bandpass',
        filterFreq: 540,
        filterQ: 4.4,
      });
      renderNoiseBurst(samples, {
        duration: 0.12,
        gain: 0.24,
        filterType: 'bandpass',
        filterFreq: 1650,
        filterFreqEnd: 920,
        filterQ: 2.6,
        noiseOffset: 5801,
      });
      renderToneBurst(samples, {
        type: 'square',
        freqStart: 520,
        freqEnd: 290,
        duration: 0.07,
        attack: 0.003,
        gain: 0.15,
        filterType: 'bandpass',
        filterFreq: 1180,
      });
      return finalizeSamples(samples, 0.9);
    }

    if (hazardType === HAZARD_TYPES.FALLING_PIPES_FIXTURES) {
      const samples = new Float32Array(Math.floor(0.48 * SAMPLE_RATE));
      renderToneBurst(samples, {
        type: 'triangle',
        freqStart: 460,
        freqEnd: 310,
        duration: 0.28,
        attack: 0.012,
        gain: 0.2,
        filterType: 'bandpass',
        filterFreq: 1120,
        filterQ: 4.8,
      });
      renderToneBurst(samples, {
        type: 'sawtooth',
        freqStart: 135,
        freqEnd: 88,
        duration: 0.46,
        attack: 0.03,
        gain: 0.18,
        filterType: 'bandpass',
        filterFreq: 390,
        filterQ: 3.4,
      });
      renderNoiseBurst(samples, {
        duration: 0.22,
        gain: 0.18,
        filterType: 'bandpass',
        filterFreq: 2450,
        filterFreqEnd: 1500,
        filterQ: 2.4,
        noiseOffset: 6421,
      });
      return finalizeSamples(samples, 0.9);
    }

    // steam_pipe_burst warning (or generic pressurized hiss fallback)
    const samples = new Float32Array(Math.floor(0.58 * SAMPLE_RATE));
    renderNoiseBurst(samples, {
      duration: 0.56,
      gain: 0.26,
      filterType: 'highpass',
      filterFreq: 2400,
      filterFreqEnd: 4200,
      filterQ: 1.6,
      noiseOffset: 7109,
    });
    renderToneBurst(samples, {
      type: 'sine',
      freqStart: 1450,
      freqEnd: 2150,
      duration: 0.42,
      attack: 0.05,
      gain: 0.12,
      filterType: 'bandpass',
      filterFreq: 2100,
      filterQ: 5.0,
    });
    renderToneBurst(samples, {
      type: 'square',
      freqStart: 320,
      freqEnd: 210,
      duration: 0.12,
      attack: 0.008,
      gain: 0.12,
      filterType: 'bandpass',
      filterFreq: 860,
    });
    return finalizeSamples(samples, 0.9);
  }

  // Active state recipes
  if (hazardType === HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING) {
    const samples = new Float32Array(Math.floor(0.48 * SAMPLE_RATE));
    renderNoiseBurst(samples, {
      duration: 0.46,
      gain: 0.38,
      filterType: 'highpass',
      filterFreq: 1800,
      filterFreqEnd: 3500,
      filterQ: 2.0,
      noiseOffset: 8009,
    });
    renderToneBurst(samples, {
      type: 'sawtooth',
      freqStart: 124,
      freqEnd: 82,
      duration: 0.44,
      attack: 0.008,
      gain: 0.28,
      filterType: 'bandpass',
      filterFreq: 520,
      filterQ: 2.4,
    });
    renderToneBurst(samples, {
      type: 'square',
      freqStart: 940,
      freqEnd: 190,
      duration: 0.08,
      attack: 0.002,
      gain: 0.22,
      filterType: 'bandpass',
      filterFreq: 1700,
    });
    return finalizeSamples(samples, 0.92);
  }

  if (hazardType === HAZARD_TYPES.COLLAPSING_FLOOR_GRATE) {
    const samples = new Float32Array(Math.floor(0.48 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'sawtooth',
      freqStart: 210,
      freqEnd: 44,
      duration: 0.42,
      attack: 0.006,
      gain: 0.34,
      filterType: 'lowpass',
      filterFreq: 680,
    });
    renderNoiseBurst(samples, {
      duration: 0.46,
      gain: 0.36,
      filterType: 'bandpass',
      filterFreq: 1250,
      filterFreqEnd: 480,
      filterQ: 1.6,
      noiseOffset: 8741,
    });
    renderToneBurst(samples, {
      type: 'square',
      freqStart: 780,
      freqEnd: 310,
      duration: 0.12,
      attack: 0.002,
      gain: 0.22,
      filterType: 'bandpass',
      filterFreq: 1600,
      filterQ: 3.0,
    });
    return finalizeSamples(samples, 0.92);
  }

  if (hazardType === HAZARD_TYPES.WALL_COLLAPSE) {
    const samples = new Float32Array(Math.floor(0.64 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'triangle',
      freqStart: 115,
      freqEnd: 34,
      duration: 0.58,
      attack: 0.01,
      gain: 0.38,
      filterType: 'lowpass',
      filterFreq: 280,
    });
    renderNoiseBurst(samples, {
      duration: 0.62,
      gain: 0.38,
      filterType: 'bandpass',
      filterFreq: 720,
      filterFreqEnd: 260,
      filterQ: 1.1,
      noiseOffset: 9413,
    });
    renderNoiseBurst(samples, {
      duration: 0.18,
      gain: 0.24,
      filterType: 'highpass',
      filterFreq: 1600,
      noiseOffset: 9973,
    });
    return finalizeSamples(samples, 0.92);
  }

  if (hazardType === HAZARD_TYPES.FALLING_WATER_TANK) {
    const samples = new Float32Array(Math.floor(0.74 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'triangle',
      freqStart: 125,
      freqEnd: 36,
      duration: 0.44,
      attack: 0.008,
      gain: 0.36,
      filterType: 'lowpass',
      filterFreq: 320,
    });
    renderToneBurst(samples, {
      type: 'square',
      freqStart: 480,
      freqEnd: 180,
      duration: 0.18,
      attack: 0.003,
      gain: 0.22,
      filterType: 'bandpass',
      filterFreq: 1150,
      filterQ: 2.6,
    });
    renderNoiseBurst(samples, {
      duration: 0.72,
      gain: 0.4,
      filterType: 'bandpass',
      filterFreq: 920,
      filterFreqEnd: 340,
      filterQ: 0.9,
      noiseOffset: 10597,
    });
    renderNoiseBurst(samples, {
      duration: 0.45,
      gain: 0.26,
      filterType: 'highpass',
      filterFreq: 2100,
      noiseOffset: 11213,
    });
    return finalizeSamples(samples, 0.92);
  }

  if (hazardType === HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY) {
    const samples = new Float32Array(Math.floor(0.62 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'square',
      freqStart: 920,
      freqEnd: 240,
      duration: 0.14,
      attack: 0.002,
      gain: 0.24,
      filterType: 'bandpass',
      filterFreq: 1650,
      filterQ: 2.8,
    });
    renderToneBurst(samples, {
      type: 'triangle',
      freqStart: 98,
      freqEnd: 28,
      duration: 0.56,
      attack: 0.008,
      gain: 0.4,
      filterType: 'lowpass',
      filterFreq: 260,
    });
    renderNoiseBurst(samples, {
      duration: 0.58,
      gain: 0.38,
      filterType: 'bandpass',
      filterFreq: 1100,
      filterFreqEnd: 320,
      filterQ: 1.4,
      noiseOffset: 11909,
    });
    renderNoiseBurst(samples, {
      duration: 0.28,
      gain: 0.24,
      filterType: 'highpass',
      filterFreq: 2400,
      noiseOffset: 12611,
    });
    return finalizeSamples(samples, 0.92);
  }

  if (hazardType === HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE) {
    const samples = new Float32Array(Math.floor(0.58 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'square',
      freqStart: 880,
      freqEnd: 260,
      duration: 0.12,
      attack: 0.002,
      gain: 0.22,
      filterType: 'bandpass',
      filterFreq: 1700,
      filterQ: 2.8,
    });
    renderToneBurst(samples, {
      type: 'triangle',
      freqStart: 118,
      freqEnd: 38,
      duration: 0.48,
      attack: 0.006,
      gain: 0.36,
      filterType: 'lowpass',
      filterFreq: 320,
    });
    renderNoiseBurst(samples, {
      duration: 0.56,
      gain: 0.36,
      filterType: 'bandpass',
      filterFreq: 1500,
      filterFreqEnd: 440,
      filterQ: 1.5,
      noiseOffset: 13241,
    });
    renderNoiseBurst(samples, {
      duration: 0.32,
      gain: 0.24,
      filterType: 'highpass',
      filterFreq: 2200,
      noiseOffset: 13903,
    });
    return finalizeSamples(samples, 0.92);
  }

  if (hazardType === HAZARD_TYPES.CEILING_COLLAPSE) {
    const samples = new Float32Array(Math.floor(0.64 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'triangle',
      freqStart: 112,
      freqEnd: 32,
      duration: 0.56,
      attack: 0.006,
      gain: 0.4,
      filterType: 'lowpass',
      filterFreq: 260,
    });
    renderNoiseBurst(samples, {
      duration: 0.62,
      gain: 0.38,
      filterType: 'lowpass',
      filterFreq: 1050,
      filterFreqEnd: 290,
      noiseOffset: 14533,
    });
    renderNoiseBurst(samples, {
      duration: 0.34,
      gain: 0.24,
      filterType: 'bandpass',
      filterFreq: 1750,
      filterFreqEnd: 740,
      filterQ: 1.5,
      noiseOffset: 15107,
    });
    return finalizeSamples(samples, 0.92);
  }

  if (hazardType === HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE) {
    const samples = new Float32Array(Math.floor(0.42 * SAMPLE_RATE));
    renderNoiseBurst(samples, {
      duration: 0.26,
      gain: 0.36,
      filterType: 'bandpass',
      filterFreq: 1850,
      filterFreqEnd: 680,
      filterQ: 1.8,
      noiseOffset: 15817,
    });
    renderToneBurst(samples, {
      type: 'sawtooth',
      freqStart: 195,
      freqEnd: 58,
      duration: 0.38,
      attack: 0.006,
      gain: 0.32,
      filterType: 'lowpass',
      filterFreq: 520,
    });
    renderToneBurst(samples, {
      type: 'square',
      freqStart: 620,
      freqEnd: 165,
      duration: 0.14,
      attack: 0.003,
      gain: 0.2,
      filterType: 'bandpass',
      filterFreq: 1240,
    });
    return finalizeSamples(samples, 0.92);
  }

  if (hazardType === HAZARD_TYPES.FALLING_PIPES_FIXTURES) {
    const samples = new Float32Array(Math.floor(0.48 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'triangle',
      freqStart: 390,
      freqEnd: 118,
      duration: 0.46,
      attack: 0.005,
      gain: 0.36,
      filterType: 'bandpass',
      filterFreq: 980,
      filterQ: 2.8,
    });
    renderToneBurst(samples, {
      type: 'sawtooth',
      freqStart: 158,
      freqEnd: 46,
      duration: 0.42,
      attack: 0.006,
      gain: 0.32,
      filterType: 'lowpass',
      filterFreq: 480,
    });
    renderNoiseBurst(samples, {
      duration: 0.44,
      gain: 0.34,
      filterType: 'bandpass',
      filterFreq: 1680,
      filterFreqEnd: 560,
      filterQ: 1.9,
      noiseOffset: 16493,
    });
    return finalizeSamples(samples, 0.92);
  }

  // steam_pipe_burst active
  const samples = new Float32Array(Math.floor(0.74 * SAMPLE_RATE));
  renderNoiseBurst(samples, {
    duration: 0.72,
    gain: 0.42,
    filterType: 'highpass',
    filterFreq: 1650,
    filterFreqEnd: 920,
    filterQ: 1.1,
    noiseOffset: 17189,
  });
  renderNoiseBurst(samples, {
    duration: 0.58,
    gain: 0.3,
    filterType: 'bandpass',
    filterFreq: 3400,
    filterFreqEnd: 1950,
    filterQ: 1.4,
    noiseOffset: 17863,
  });
  renderToneBurst(samples, {
    type: 'sawtooth',
    freqStart: 148,
    freqEnd: 62,
    duration: 0.38,
    attack: 0.008,
    gain: 0.24,
    filterType: 'lowpass',
    filterFreq: 320,
  });
  return finalizeSamples(samples, 0.92);
}

function resolveInteractionRecipeKey(action = 'hazard_interact', hazardType = null) {
  if (action === 'seal_steam_pipe' || hazardType === HAZARD_TYPES.STEAM_PIPE_BURST) {
    return 'interact:seal_steam_pipe';
  }
  if (action === 'insulate_wiring' || hazardType === HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING) {
    return 'interact:insulate_wiring';
  }
  if (action === 'secure_floor_opening' || hazardType === HAZARD_TYPES.COLLAPSING_FLOOR_GRATE) {
    return 'interact:secure_floor_opening';
  }
  if (action === 'clear_duct') {
    return 'interact:clear_duct';
  }
  if (
    action === 'clear_pipe' ||
    action === 'clear_tank' ||
    action === 'clear_machinery'
  ) {
    return 'interact:clear_heavy_metal';
  }
  return 'interact:clear_rubble';
}

/**
 * Offline deterministic synthesis matching Web `audioSynthesis.js`
 * `triggerHazardInteractionCue`.
 */
export function synthesizeHazardInteractionSamples(
  action = 'hazard_interact',
  hazardType = null
) {
  const recipeKey = resolveInteractionRecipeKey(action, hazardType);

  if (recipeKey === 'interact:seal_steam_pipe') {
    const samples = new Float32Array(Math.floor(0.28 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'triangle',
      freqStart: 420,
      freqEnd: 190,
      duration: 0.16,
      attack: 0.005,
      gain: 0.22,
      filterType: 'bandpass',
      filterFreq: 760,
      filterQ: 2.2,
    });
    renderNoiseBurst(samples, {
      duration: 0.24,
      attack: 0.005,
      gain: 0.2,
      filterType: 'highpass',
      filterFreq: 1850,
      filterFreqEnd: 720,
      filterQ: 1.4,
      noiseOffset: 18503,
    });
    return finalizeSamples(samples, 0.88);
  }

  if (recipeKey === 'interact:insulate_wiring') {
    const samples = new Float32Array(Math.floor(0.18 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'square',
      freqStart: 320,
      freqEnd: 110,
      duration: 0.11,
      attack: 0.003,
      gain: 0.2,
      filterType: 'bandpass',
      filterFreq: 980,
      filterQ: 2.0,
    });
    renderNoiseBurst(samples, {
      duration: 0.14,
      attack: 0.004,
      gain: 0.16,
      filterType: 'bandpass',
      filterFreq: 2100,
      filterFreqEnd: 900,
      filterQ: 1.8,
      noiseOffset: 19181,
    });
    return finalizeSamples(samples, 0.88);
  }

  if (recipeKey === 'interact:secure_floor_opening') {
    const samples = new Float32Array(Math.floor(0.26 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'triangle',
      freqStart: 196,
      freqEnd: 74,
      duration: 0.22,
      attack: 0.004,
      gain: 0.28,
      filterType: 'lowpass',
      filterFreq: 460,
    });
    renderNoiseBurst(samples, {
      duration: 0.18,
      attack: 0.004,
      gain: 0.2,
      filterType: 'bandpass',
      filterFreq: 1240,
      filterFreqEnd: 480,
      filterQ: 2.4,
      noiseOffset: 19841,
    });
    return finalizeSamples(samples, 0.9);
  }

  if (recipeKey === 'interact:clear_duct') {
    const samples = new Float32Array(Math.floor(0.28 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'triangle',
      freqStart: 164,
      freqEnd: 62,
      duration: 0.25,
      attack: 0.006,
      gain: 0.24,
      filterType: 'lowpass',
      filterFreq: 520,
    });
    renderToneBurst(samples, {
      type: 'sine',
      freqStart: 312,
      freqEnd: 248,
      duration: 0.18,
      attack: 0.008,
      gain: 0.11,
      filterType: 'bandpass',
      filterFreq: 340,
      filterQ: 4.5,
    });
    renderNoiseBurst(samples, {
      duration: 0.22,
      attack: 0.008,
      gain: 0.2,
      filterType: 'bandpass',
      filterFreq: 1680,
      filterFreqEnd: 620,
      filterQ: 2.3,
      noiseOffset: 20507,
    });
    return finalizeSamples(samples, 0.88);
  }

  if (recipeKey === 'interact:clear_heavy_metal') {
    const samples = new Float32Array(Math.floor(0.32 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'sawtooth',
      freqStart: 142,
      freqEnd: 58,
      duration: 0.28,
      attack: 0.008,
      gain: 0.24,
      filterType: 'lowpass',
      filterFreq: 420,
    });
    renderNoiseBurst(samples, {
      duration: 0.26,
      attack: 0.01,
      gain: 0.22,
      filterType: 'bandpass',
      filterFreq: 1420,
      filterFreqEnd: 540,
      filterQ: 2.1,
      noiseOffset: 21163,
    });
    return finalizeSamples(samples, 0.9);
  }

  // Rubble / masonry / splintered furniture heave & settle
  const samples = new Float32Array(Math.floor(0.32 * SAMPLE_RATE));
  renderToneBurst(samples, {
    type: 'triangle',
    freqStart: 126,
    freqEnd: 48,
    duration: 0.24,
    attack: 0.008,
    gain: 0.24,
    filterType: 'lowpass',
    filterFreq: 340,
  });
  renderNoiseBurst(samples, {
    duration: 0.28,
    attack: 0.01,
    gain: 0.24,
    filterType: 'bandpass',
    filterFreq: 960,
    filterFreqEnd: 380,
    filterQ: 1.5,
    noiseOffset: 21803,
  });
  return finalizeSamples(samples, 0.9);
}

/**
 * Offline deterministic synthesis matching Web `audioSynthesis.js`
 * `triggerDuctClearingStageCue` (`brace`, `scrape_primary`, `scrape_sweep`).
 */
export function synthesizeDuctClearingStageSamples(stage = 'brace') {
  if (stage === 'brace') {
    const samples = new Float32Array(Math.floor(0.16 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'triangle',
      freqStart: 215,
      freqEnd: 118,
      duration: 0.14,
      attack: 0.004,
      gain: 0.16,
      filterType: 'lowpass',
      filterFreq: 620,
    });
    renderNoiseBurst(samples, {
      duration: 0.11,
      attack: 0.005,
      gain: 0.11,
      filterType: 'bandpass',
      filterFreq: 1150,
      filterFreqEnd: 720,
      filterQ: 2.0,
      noiseOffset: 22447,
    });
    return finalizeSamples(samples, 0.84);
  }

  if (stage === 'scrape_primary') {
    const samples = new Float32Array(Math.floor(0.45 * SAMPLE_RATE));
    renderToneBurst(samples, {
      type: 'triangle',
      freqStart: 238,
      freqEnd: 152,
      duration: 0.11,
      attack: 0.006,
      gain: 0.1,
      filterType: 'bandpass',
      filterFreq: 480,
      filterQ: 4.2,
    });
    renderToneBurst(samples, {
      type: 'sawtooth',
      freqStart: 132,
      freqEnd: 88,
      duration: 0.38,
      attack: 0.035,
      gain: 0.14,
      filterType: 'bandpass',
      filterFreq: 380,
      filterQ: 3.4,
    });
    renderNoiseBurst(samples, {
      duration: 0.42,
      attack: 0.035,
      gain: 0.16,
      filterType: 'bandpass',
      filterFreq: 1850,
      filterFreqEnd: 880,
      filterQ: 2.6,
      noiseOffset: 23117,
    });
    return finalizeSamples(samples, 0.86);
  }

  // 'scrape_sweep'
  const samples = new Float32Array(Math.floor(0.4 * SAMPLE_RATE));
  renderToneBurst(samples, {
    type: 'sawtooth',
    freqStart: 118,
    freqEnd: 74,
    duration: 0.34,
    attack: 0.02,
    gain: 0.15,
    filterType: 'bandpass',
    filterFreq: 340,
    filterQ: 3.0,
  });
  renderNoiseBurst(samples, {
    duration: 0.38,
    attack: 0.02,
    gain: 0.18,
    filterType: 'bandpass',
    filterFreq: 1620,
    filterFreqEnd: 740,
    filterQ: 2.4,
    noiseOffset: 23761,
  });
  return finalizeSamples(samples, 0.86);
}

/**
 * Manages spatialized procedural hazard audio cues, duct clearing stage cues,
 * pooled `expo-audio` playback, Web Audio fallback, and 900 ms deduplicated
 * hazard subtitles for THE ABYSS Android.
 */
export class HazardSfxController {
  constructor(initialSettings = {}, callbacks = {}) {
    this._master = clampUnit(initialSettings?.master, AUDIO_DEFAULTS.master);
    this._effects = clampUnit(initialSettings?.effects, AUDIO_DEFAULTS.effects);
    this._muted = Boolean(initialSettings?.muted ?? AUDIO_DEFAULTS.muted);
    this._spatialAudio =
      typeof initialSettings?.spatialAudio === 'boolean'
        ? initialSettings.spatialAudio
        : true;
    this._subtitlesEnabled =
      typeof initialSettings?.subtitles === 'boolean'
        ? initialSettings.subtitles
        : true;

    this._onSubtitle =
      typeof callbacks?.onSubtitle === 'function' ? callbacks.onSubtitle : null;

    this._disposed = false;
    this._backgrounded = false;
    this._paused = false;
    this._audioModeConfigured = false;
    this._webCtx = null;

    this._rawSamplesCache = Object.create(null);
    this._dataUris = Object.create(null);
    this._playerPool = new Map();
    this._playTokens = Object.create(null);
    this._activeVoices = Array.from({ length: MAX_ACTIVE_VOICES }, () => ({
      active: false,
      cueKey: null,
      isDuctClearing: false,
      priority: 0,
      gain: 0,
      expiresAtMs: 0,
    }));
    this._activeDuctWebHandles = new Set();

    // Per-hazard state map so only genuine post-seed transitions emit cues
    this._hazardStateMap = new Map();
    this._activeHazardIdsScratch = new Set();
    // Web SUBTITLE_DEDUP_WINDOW_MS (900ms) exact-text map
    this._recentSubtitles = new Map();
    this._lastListenerPos = { x: 0, y: 0, z: 0 };
    this._hasListenerPos = false;
    this._lastMaze = null;
    this._spatialScratch = {
      gain: 0,
      distance: 0,
      wallCount: 0,
      muffleBand: OCCLUSION_MUFFLE_BANDS.CLEAR,
      lowpassCutoff: 18000,
    };
  }

  _computeMasterGain() {
    if (this._muted) return 0;
    return clampUnit(this._master * this._effects, 0);
  }

  _ensureAudioModeConfigured() {
    if (this._audioModeConfigured || Platform.OS === 'web') return;
    if (typeof setAudioModeAsync !== 'function') return;
    this._audioModeConfigured = true;
    try {
      setAudioModeAsync({
        playsInSilentMode: true,
        interruptionMode: 'mixWithOthers',
        shouldPlayInBackground: false,
      }).catch(() => {});
    } catch {
      // Ignore audio mode configuration errors on unsupported platforms.
    }
  }

  setVolumeSettings({ master, effects, muted, spatialAudio, subtitles } = {}) {
    if (typeof master === 'number' && Number.isFinite(master)) {
      this._master = clampUnit(master, this._master);
    }
    if (typeof effects === 'number' && Number.isFinite(effects)) {
      this._effects = clampUnit(effects, this._effects);
    }
    if (typeof muted === 'boolean') {
      this._muted = muted;
    }
    if (typeof spatialAudio === 'boolean') {
      this._spatialAudio = spatialAudio;
    }
    if (typeof subtitles === 'boolean') {
      const prev = this._subtitlesEnabled;
      this._subtitlesEnabled = subtitles;
      if (prev && !subtitles) {
        this._recentSubtitles.clear();
      }
    }

    const masterGain = this._computeMasterGain();
    for (const player of this._playerPool.values()) {
      if (!player) continue;
      try {
        player.muted = Boolean(this._muted);
        if (this._muted || masterGain <= MIN_AUDIBLE_GAIN) {
          player.volume = 0;
        }
      } catch {
        // Ignore player volume sync errors.
      }
    }
  }

  clearRecentSubtitles() {
    this._recentSubtitles.clear();
  }

  _getRawSamples(baseKey, builderFn) {
    if (!this._rawSamplesCache[baseKey]) {
      this._rawSamplesCache[baseKey] = builderFn();
    }
    return this._rawSamplesCache[baseKey];
  }

  _getDataUri(baseKey, muffleBand, builderFn) {
    const band =
      muffleBand === OCCLUSION_MUFFLE_BANDS.DEEP_MUFFLED
        ? OCCLUSION_MUFFLE_BANDS.DEEP_MUFFLED
        : muffleBand === OCCLUSION_MUFFLE_BANDS.MUFFLED
          ? OCCLUSION_MUFFLE_BANDS.MUFFLED
          : OCCLUSION_MUFFLE_BANDS.CLEAR;
    const cacheKey = `${baseKey}:b${band}`;
    if (!this._dataUris[cacheKey]) {
      const baseSamples = this._getRawSamples(baseKey, builderFn);
      const muffled = applyOcclusionMuffleToSamples(baseSamples, band, SAMPLE_RATE);
      this._dataUris[cacheKey] = encodeMonoWavDataUri(muffled);
    }
    return this._dataUris[cacheKey];
  }

  _ensureWebAudioContext() {
    if (Platform.OS !== 'web') return null;
    if (this._webCtx && this._webCtx.state !== 'closed') {
      if (this._webCtx.state === 'suspended') {
        this._webCtx.resume?.().catch(() => {});
      }
      return this._webCtx;
    }
    const AudioCtx =
      typeof globalThis !== 'undefined'
        ? globalThis.AudioContext || globalThis.webkitAudioContext
        : null;
    if (typeof AudioCtx !== 'function') return null;
    try {
      this._webCtx = new AudioCtx();
      return this._webCtx;
    } catch {
      return null;
    }
  }

  _playWebSamples(baseKey, builderFn, finalGain, lowpassCutoff, isDuctClearing = false) {
    const ctx = this._ensureWebAudioContext();
    if (!ctx) return false;
    try {
      const samples = this._getRawSamples(baseKey, builderFn);
      const buffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
      buffer.getChannelData(0).set(samples);

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const gainNode = ctx.createGain();
      gainNode.gain.value = clampUnit(finalGain, 0);

      if (lowpassCutoff < 16000 && typeof ctx.createBiquadFilter === 'function') {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = lowpassCutoff;
        source.connect(filter);
        filter.connect(gainNode);
      } else {
        source.connect(gainNode);
      }
      gainNode.connect(ctx.destination);

      let handle = null;
      if (isDuctClearing) {
        handle = { source, gainNode, ctx };
        this._activeDuctWebHandles.add(handle);
        source.onended = () => {
          this._activeDuctWebHandles.delete(handle);
          try {
            source.disconnect();
            gainNode.disconnect();
          } catch {
            // Ignore cleanup errors.
          }
        };
      }
      source.start();
      return true;
    } catch {
      return false;
    }
  }

  _releasePlayer(player) {
    if (!player) return;
    try {
      player.volume = 0;
      player.pause?.();
      if (typeof player.remove === 'function') {
        player.remove();
      } else if (typeof player.release === 'function') {
        player.release();
      }
    } catch {
      // Ignore already-released native players.
    }
  }

  _getOrCreatePlayer(fullCueKey, baseKey, muffleBand, builderFn) {
    if (this._disposed || typeof createAudioPlayer !== 'function') {
      return null;
    }
    const existing = this._playerPool.get(fullCueKey);
    if (existing) {
      this._playerPool.delete(fullCueKey);
      this._playerPool.set(fullCueKey, existing);
      return existing;
    }

    if (this._playerPool.size >= MAX_CACHED_PLAYERS) {
      const oldestKey = this._playerPool.keys().next().value;
      if (oldestKey !== undefined) {
        const oldestPlayer = this._playerPool.get(oldestKey);
        this._playerPool.delete(oldestKey);
        this._playTokens[oldestKey] = (this._playTokens[oldestKey] || 0) + 1;
        this._releasePlayer(oldestPlayer);
      }
    }

    try {
      const uri = this._getDataUri(baseKey, muffleBand, builderFn);
      if (!uri) return null;
      const player = createAudioPlayer({ uri });
      if (!player) return null;
      player.loop = false;
      player.muted = Boolean(this._muted);
      player.volume = 0;
      this._playerPool.set(fullCueKey, player);
      return player;
    } catch {
      return null;
    }
  }

  _acquireVoiceSlot(fullCueKey, priority, gain, durationMs, nowMs, isDuctClearing = false) {
    let freeIdx = -1;
    let activeCount = 0;
    let lowestIdx = -1;
    let lowestScore = Infinity;

    for (let i = 0; i < this._activeVoices.length; i += 1) {
      const v = this._activeVoices[i];
      if (v.active && nowMs >= v.expiresAtMs) {
        v.active = false;
        v.isDuctClearing = false;
      }
      if (!v.active) {
        if (freeIdx === -1) freeIdx = i;
        continue;
      }
      activeCount += 1;
      const score = v.priority * 10 + v.gain;
      if (score < lowestScore) {
        lowestScore = score;
        lowestIdx = i;
      }
    }

    const incomingScore = priority * 10 + gain;
    let targetIdx = freeIdx;
    if (activeCount >= MAX_ACTIVE_VOICES || targetIdx === -1) {
      if (lowestIdx === -1 || incomingScore <= lowestScore) {
        return false;
      }
      targetIdx = lowestIdx;
    }

    const slot = this._activeVoices[targetIdx];
    slot.active = true;
    slot.cueKey = fullCueKey;
    slot.isDuctClearing = Boolean(isDuctClearing);
    slot.priority = priority;
    slot.gain = gain;
    slot.expiresAtMs = nowMs + Math.max(80, durationMs);
    return true;
  }

  _emitSubtitle(subtitle, nowMs) {
    if (!this._onSubtitle || !this._subtitlesEnabled || !subtitle?.text) {
      return false;
    }
    const text = subtitle.text;
    for (const [key, timestamp] of this._recentSubtitles) {
      if (nowMs - timestamp >= SUBTITLE_DEDUP_WINDOW_MS || timestamp > nowMs) {
        this._recentSubtitles.delete(key);
      }
    }
    const lastTime = this._recentSubtitles.get(text) ?? -Infinity;
    if (nowMs - lastTime < SUBTITLE_DEDUP_WINDOW_MS) {
      return false;
    }
    this._recentSubtitles.set(text, nowMs);

    try {
      this._onSubtitle({
        text,
        category: 'hazard',
        priority: Number.isFinite(subtitle.priority) ? subtitle.priority : 9,
      });
      return true;
    } catch {
      return false;
    }
  }

  _triggerSpatialCue({
    baseKey,
    builderFn,
    worldPos,
    listenerPos,
    maze,
    maxDistance,
    gainScale = 0.85,
    priority = 10,
    durationMs = 550,
    nowMs = nowMonotonicMs(),
    subtitle = null,
    isDuctClearing = false,
  }) {
    if (this._disposed || this._backgrounded || this._paused) {
      return { played: false, subtitled: false, gain: 0 };
    }

    const resolvedListener = listenerPos || (this._hasListenerPos ? this._lastListenerPos : worldPos);
    const resolvedWorld = worldPos || resolvedListener;
    const resolvedMaze = maze ?? this._lastMaze;

    const spatial = computeSpatialWallAttenuation(resolvedListener, resolvedWorld, {
      maxDistance,
      refDistance: HAZARD_REF_DISTANCE,
      rolloff: HAZARD_ROLLOFF,
      wallAttBase: HAZARD_WALL_ATT_BASE,
      minOcclusionGain: HAZARD_MIN_OCCLUSION_GAIN,
      maze: resolvedMaze,
      out: this._spatialScratch,
    });

    const isSpatiallyAudible =
      Number.isFinite(spatial.gain) &&
      spatial.gain > SPATIAL_AUDIBILITY_GAIN_THRESHOLD &&
      spatial.distance < maxDistance;

    let subtitled = false;
    if (subtitle && isSpatiallyAudible) {
      subtitled = this._emitSubtitle(subtitle, nowMs);
    }

    if (!isSpatiallyAudible) {
      return { played: false, subtitled, gain: 0 };
    }

    const masterGain = this._computeMasterGain();
    if (masterGain <= MIN_AUDIBLE_GAIN) {
      return { played: false, subtitled, gain: 0 };
    }

    const finalGain = clampUnit(masterGain * spatial.gain * gainScale, 0);
    if (finalGain <= MIN_AUDIBLE_GAIN) {
      return { played: false, subtitled, gain: 0 };
    }

    const muffleBand = spatial.muffleBand;
    const fullCueKey = `${baseKey}:b${muffleBand}`;

    if (
      !this._acquireVoiceSlot(
        fullCueKey,
        priority,
        finalGain,
        durationMs,
        nowMs,
        isDuctClearing
      )
    ) {
      return { played: false, subtitled, gain: finalGain };
    }

    if (
      Platform.OS === 'web' &&
      this._playWebSamples(baseKey, builderFn, finalGain, spatial.lowpassCutoff, isDuctClearing)
    ) {
      return { played: true, subtitled, gain: finalGain };
    }

    if (typeof createAudioPlayer !== 'function') {
      return { played: false, subtitled, gain: finalGain };
    }

    this._ensureAudioModeConfigured();
    const player = this._getOrCreatePlayer(fullCueKey, baseKey, muffleBand, builderFn);
    if (!player) {
      return { played: false, subtitled, gain: finalGain };
    }

    const token = (this._playTokens[fullCueKey] = (this._playTokens[fullCueKey] || 0) + 1);
    const startPlayback = () => {
      if (
        this._disposed ||
        this._backgrounded ||
        this._paused ||
        this._playTokens[fullCueKey] !== token
      ) {
        return;
      }
      try {
        player.muted = Boolean(this._muted);
        player.volume = finalGain;
        player.play?.();
      } catch {
        // Isolate native audio playback errors.
      }
    };

    try {
      player.pause?.();
    } catch {
      // Ignore pause errors.
    }

    try {
      if (typeof player.seekTo === 'function') {
        const seekRes = player.seekTo(0);
        if (seekRes && typeof seekRes.then === 'function') {
          seekRes.then(startPlayback).catch(startPlayback);
          return { played: true, subtitled, gain: finalGain };
        }
      }
    } catch {
      // Ignore seek errors.
    }

    startPlayback();
    return { played: true, subtitled, gain: finalGain };
  }

  /**
   * Advances per-hazard state tracking and triggers positional SFX + subtitles
   * ONLY on genuine post-seed transitions into `'warning'` or `'active'`, matching
   * Web `HorrorAudioEngine.js:4569–4620`.
   */
  stepHazardsFrame(frame = {}) {
    if (this._disposed || this._backgrounded || this._paused) {
      return 0;
    }

    const nowMs = Number.isFinite(frame.nowMs) ? frame.nowMs : nowMonotonicMs();
    if (frame.listenerPos) {
      this._lastListenerPos.x = Number(frame.listenerPos.x) || 0;
      this._lastListenerPos.y = Number(frame.listenerPos.y) || 0;
      this._lastListenerPos.z = Number(frame.listenerPos.z) || 0;
      this._hasListenerPos = true;
    }
    if (frame.maze !== undefined) {
      this._lastMaze = frame.maze || null;
    }

    const hazards = Array.isArray(frame.hazards) ? frame.hazards : null;
    if (!hazards || hazards.length === 0) {
      if (this._hazardStateMap.size > 0) {
        this._hazardStateMap.clear();
      }
      return 0;
    }

    const activeIds = this._activeHazardIdsScratch;
    activeIds.clear();
    const suppressForSpawn = Boolean(frame.isSpawnSequenceActive);
    let triggeredCount = 0;

    for (let i = 0; i < hazards.length; i += 1) {
      const hazard = hazards[i];
      if (!hazard || hazard.isDisposed || !hazard.id) continue;
      activeIds.add(hazard.id);

      const prevState = this._hazardStateMap.get(hazard.id);
      const nextState = hazard.state;

      if (
        !suppressForSpawn &&
        prevState !== undefined &&
        nextState !== prevState &&
        (nextState === 'warning' || nextState === 'active')
      ) {
        const sub = resolveHazardSubtitle(hazard.type, nextState);
        if (sub) {
          const baseKey = `hazard:${hazard.type}:${nextState}`;
          const worldPos = hazard.worldPos || hazard.dangerWorldPos || null;
          const res = this._triggerSpatialCue({
            baseKey,
            builderFn: () => synthesizeHazardCueSamples(hazard.type, nextState),
            worldPos,
            listenerPos: frame.listenerPos || null,
            maze: frame.maze || null,
            maxDistance: HAZARD_AUDIO_MAX_DISTANCE,
            gainScale: nextState === 'active' ? 0.92 : 0.76,
            priority: sub.priority,
            durationMs: nextState === 'active' ? 740 : 640,
            nowMs,
            subtitle: sub,
            isDuctClearing: false,
          });
          if (res.played || res.subtitled) {
            triggeredCount += 1;
          }
        }
      }

      if (prevState !== nextState) {
        this._hazardStateMap.set(hazard.id, nextState);
      }
    }

    if (this._hazardStateMap.size > activeIds.size) {
      for (const id of this._hazardStateMap.keys()) {
        if (!activeIds.has(id)) {
          this._hazardStateMap.delete(id);
        }
      }
    }
    activeIds.clear();

    return triggeredCount;
  }

  /**
   * Plays aftermath interaction cue + subtitle matching Web
   * `HorrorAudioEngine.onHazardInteraction`.
   */
  onHazardInteraction(action, hazardType = null, worldPos = null, context = {}) {
    if (this._disposed || this._backgrounded || this._paused || !action) {
      return { played: false, subtitled: false, gain: 0 };
    }
    const nowMs = Number.isFinite(context?.nowMs) ? context.nowMs : nowMonotonicMs();
    const recipeKey = resolveInteractionRecipeKey(action, hazardType);
    const sub = resolveHazardInteractionSubtitle(action, hazardType);

    return this._triggerSpatialCue({
      baseKey: recipeKey,
      builderFn: () => synthesizeHazardInteractionSamples(action, hazardType),
      worldPos: worldPos || context?.listenerPos || null,
      listenerPos: context?.listenerPos || null,
      maze: context?.maze ?? this._lastMaze,
      maxDistance: HAZARD_INTERACTION_MAX_DISTANCE,
      gainScale: 0.84,
      priority: sub?.priority ?? 10,
      durationMs: 360,
      nowMs,
      subtitle: sub,
      isDuctClearing: false,
    });
  }

  /**
   * Plays progressive ventilation duct clearing stage cue matching Web
   * `HorrorAudioEngine.onDuctClearingStage`.
   */
  onDuctClearingStage(stage = 'brace', worldPos = null, context = {}) {
    if (this._disposed || this._backgrounded || this._paused || !stage) {
      return { played: false, subtitled: false, gain: 0 };
    }
    const normalizedStage =
      stage === 'scrape_primary' || stage === 'scrape_sweep' ? stage : 'brace';
    const nowMs = Number.isFinite(context?.nowMs) ? context.nowMs : nowMonotonicMs();

    return this._triggerSpatialCue({
      baseKey: `duct_clear:${normalizedStage}`,
      builderFn: () => synthesizeDuctClearingStageSamples(normalizedStage),
      worldPos: worldPos || context?.listenerPos || null,
      listenerPos: context?.listenerPos || null,
      maze: context?.maze ?? this._lastMaze,
      maxDistance: DUCT_CLEARING_MAX_DISTANCE,
      gainScale: 0.78,
      priority: 11,
      durationMs: normalizedStage === 'brace' ? 200 : 480,
      nowMs,
      subtitle: null,
      isDuctClearing: true,
    });
  }

  /**
   * Immediately or cleanly cancels active duct-clearing stage cues on interrupt,
   * damage, pause, reset, or maze swap.
   */
  stopDuctClearingCues({ immediate = false } = {}) {
    let stoppedAny = false;

    for (let i = 0; i < this._activeVoices.length; i += 1) {
      const v = this._activeVoices[i];
      if (!v.active || !v.isDuctClearing) continue;
      const cueKey = v.cueKey;
      v.active = false;
      v.isDuctClearing = false;
      stoppedAny = true;

      let shared = false;
      for (let j = 0; j < this._activeVoices.length; j += 1) {
        const other = this._activeVoices[j];
        if (other.active && other.cueKey === cueKey) {
          shared = true;
          break;
        }
      }
      if (!shared && cueKey) {
        this._playTokens[cueKey] = (this._playTokens[cueKey] || 0) + 1;
        const player = this._playerPool.get(cueKey);
        if (player) {
          try {
            player.volume = 0;
            player.pause?.();
          } catch {
            // Ignore pause errors.
          }
        }
      }
    }

    if (this._activeDuctWebHandles.size > 0) {
      stoppedAny = true;
      for (const handle of Array.from(this._activeDuctWebHandles)) {
        try {
          if (!immediate && handle.gainNode?.gain && handle.ctx) {
            const now = handle.ctx.currentTime || 0;
            handle.gainNode.gain.setTargetAtTime?.(0, now, 0.025);
            handle.source?.stop?.(now + 0.07);
          } else {
            if (handle.gainNode?.gain) {
              handle.gainNode.gain.value = 0;
            }
            handle.source?.stop?.();
          }
        } catch {
          // Ignore already-stopped source errors.
        }
      }
      this._activeDuctWebHandles.clear();
    }

    return stoppedAny;
  }

  _silenceActivePlayers() {
    const keys = Object.keys(this._playTokens);
    for (let i = 0; i < keys.length; i += 1) {
      this._playTokens[keys[i]] = (this._playTokens[keys[i]] || 0) + 1;
    }
    for (let i = 0; i < this._activeVoices.length; i += 1) {
      this._activeVoices[i].active = false;
      this._activeVoices[i].isDuctClearing = false;
    }
    this.stopDuctClearingCues({ immediate: true });
    for (const player of this._playerPool.values()) {
      if (!player) continue;
      try {
        player.volume = 0;
        player.pause?.();
      } catch {
        // Ignore pause errors.
      }
    }
  }

  _releaseAllPlayers() {
    this._silenceActivePlayers();
    for (const player of this._playerPool.values()) {
      this._releasePlayer(player);
    }
    this._playerPool.clear();
  }

  stopAll({ immediate = true } = {}) {
    if (immediate) {
      this._silenceActivePlayers();
    } else {
      this.stopDuctClearingCues({ immediate: false });
      for (let i = 0; i < this._activeVoices.length; i += 1) {
        this._activeVoices[i].active = false;
        this._activeVoices[i].isDuctClearing = false;
      }
    }
  }

  pause() {
    this._paused = true;
    this._silenceActivePlayers();
  }

  resume() {
    this._paused = false;
  }

  resetForMaze() {
    this._silenceActivePlayers();
    this._hazardStateMap.clear();
    this._activeHazardIdsScratch.clear();
    this._recentSubtitles.clear();
    this._lastMaze = null;
    this._hasListenerPos = false;
  }

  handleAppBackground() {
    this._backgrounded = true;
    this._releaseAllPlayers();
  }

  handleAppForeground() {
    this._backgrounded = false;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._releaseAllPlayers();
    this._hazardStateMap.clear();
    this._activeHazardIdsScratch.clear();
    this._recentSubtitles.clear();
    this._dataUris = Object.create(null);
    this._rawSamplesCache = Object.create(null);
    this._onSubtitle = null;
    try {
      this._webCtx?.close?.();
    } catch {
      // Ignore Web Audio close errors.
    }
    this._webCtx = null;
  }
}

export default HazardSfxController;
