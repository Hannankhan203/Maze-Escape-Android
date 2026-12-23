/**
 * Procedural Enemy Audio Controller for THE ABYSS (Android / Expo).
 *
 * Implements archetype-distinct procedural audio for all 3 enemies
 * (`wraith`, `phantom`, `revenant`) covering:
 * - State-transition alerts (`investigate`, `chase`)
 * - Movement-driven, speed-scaled footsteps (`patrol`, `investigate`, `chase`)
 * - Attack windups & melee impact hits
 * - Context-aware vocals & breathing with cooldown suppression
 * - Echo Pulse stun & stun recovery
 * - Flare gun incapacitation & awakening recovery
 * - Archetype-specific hiding denial stings (`wraith_spotted`,
 *   `phantom_spotted`, `revenant_spotted`)
 *
 * Uses offline-synthesized 22.05 kHz mono 16-bit PCM WAV data URIs cached
 * lazily per cue key with bounded `expo-audio` players (plus Web Audio
 * fallback in web preview), 2D distance + maze wall-occlusion attenuation,
 * bucketed concurrency limits, priority eviction, and prioritized subtitles.
 */

import { Platform } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AUDIO_DEFAULTS } from '../../theme/tokens';
import { countOccludingWallsInMaze } from '../world/gridCollision';

const SAMPLE_RATE = 22050;
const MIN_AUDIBLE_GAIN = 0.002;
const MAX_CACHED_PLAYERS = 32;
const MAX_ACTIVE_VOICES = 6;
const OCCLUSION_UPDATE_INTERVAL_MS = 110;
const OCCLUSION_MOVE_THRESHOLD_SQ = 0.04; // 0.20 m
const OCCLUSION_SMOOTH_RATE = 6.5; // ~150 ms exponential response
const OCCLUSION_MAX_EVAL_DIST_SQ = 30 * 30;
const MUFFLE_BAND_CUTOFFS_HZ = Object.freeze([18000, 1650, 680]);

export function nowMonotonicMs() {
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.performance &&
    typeof globalThis.performance.now === 'function'
  ) {
    return globalThis.performance.now();
  }
  return Date.now();
}

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export const OCCLUSION_MUFFLE_BANDS = Object.freeze({
  CLEAR: 0,
  MUFFLED: 1,
  DEEP_MUFFLED: 2,
});

export const ENEMY_AUDIO_CATEGORIES = Object.freeze({
  FOOTSTEP: 'footstep',
  ALERT_INVESTIGATE: 'alert_investigate',
  ALERT_CHASE: 'alert_chase',
  ATTACK_WINDUP: 'attack_windup',
  ATTACK_HIT: 'attack_hit',
  VOCAL: 'vocal',
  BREATH: 'breath',
  STUN: 'stun',
  STUN_RECOVERY: 'stun_recovery',
  INCAPACITATED: 'incapacitated',
  INCAP_RECOVERY: 'incap_recovery',
  HIDING_DENIED: 'hiding_denied',
});

export const ENEMY_AUDIO_LIMITS = Object.freeze({
  maxActiveCues: MAX_ACTIVE_VOICES,
  footsteps: 3,
  alerts: 2,
  attacks: 2,
  vocals: 1,
  breaths: 2,
  stuns: 3,
  chaseAlertCooldownMs: 2000,
  investigateAlertCooldownMs: 2400,
  attackWindupCooldownMs: 400,
  stunCooldownMs: 250,
  vocalCooldownMs: 5500,
  breathCooldownMs: 3500,
  denialCooldownMs: 1200,
});

const CATEGORY_META = Object.freeze({
  [ENEMY_AUDIO_CATEGORIES.FOOTSTEP]: {
    bucket: 'footsteps',
    bucketLimit: ENEMY_AUDIO_LIMITS.footsteps,
    priority: 1,
  },
  [ENEMY_AUDIO_CATEGORIES.BREATH]: {
    bucket: 'breaths',
    bucketLimit: ENEMY_AUDIO_LIMITS.breaths,
    priority: 1,
  },
  [ENEMY_AUDIO_CATEGORIES.ALERT_INVESTIGATE]: {
    bucket: 'alerts',
    bucketLimit: ENEMY_AUDIO_LIMITS.alerts,
    priority: 2,
  },
  [ENEMY_AUDIO_CATEGORIES.ALERT_CHASE]: {
    bucket: 'alerts',
    bucketLimit: ENEMY_AUDIO_LIMITS.alerts,
    priority: 2,
  },
  [ENEMY_AUDIO_CATEGORIES.VOCAL]: {
    bucket: 'vocals',
    bucketLimit: ENEMY_AUDIO_LIMITS.vocals,
    priority: 3,
  },
  [ENEMY_AUDIO_CATEGORIES.STUN_RECOVERY]: {
    bucket: 'stuns',
    bucketLimit: ENEMY_AUDIO_LIMITS.stuns,
    priority: 3,
  },
  [ENEMY_AUDIO_CATEGORIES.STUN]: {
    bucket: 'stuns',
    bucketLimit: ENEMY_AUDIO_LIMITS.stuns,
    priority: 4,
  },
  [ENEMY_AUDIO_CATEGORIES.INCAP_RECOVERY]: {
    bucket: 'alerts',
    bucketLimit: ENEMY_AUDIO_LIMITS.alerts,
    priority: 4,
  },
  [ENEMY_AUDIO_CATEGORIES.ATTACK_WINDUP]: {
    bucket: 'attacks',
    bucketLimit: ENEMY_AUDIO_LIMITS.attacks,
    priority: 4,
  },
  [ENEMY_AUDIO_CATEGORIES.INCAPACITATED]: {
    bucket: 'alerts',
    bucketLimit: ENEMY_AUDIO_LIMITS.alerts,
    priority: 5,
  },
  [ENEMY_AUDIO_CATEGORIES.ATTACK_HIT]: {
    bucket: 'attacks',
    bucketLimit: ENEMY_AUDIO_LIMITS.attacks,
    priority: 5,
  },
  [ENEMY_AUDIO_CATEGORIES.HIDING_DENIED]: {
    bucket: 'alerts',
    bucketLimit: ENEMY_AUDIO_LIMITS.alerts,
    priority: 5,
  },
});

const STEP_PERIODS = Object.freeze({
  revenant: Object.freeze({ chase: 0.42, investigate: 0.62, patrol: 0.78 }),
  phantom: Object.freeze({ chase: 0.22, investigate: 0.3, patrol: 0.42 }),
  wraith: Object.freeze({ chase: 0.28, investigate: 0.42, patrol: 0.56 }),
});

function clampUnit(value, fallback = 0) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function normalizeArchetype(rawType) {
  const s = typeof rawType === 'string' ? rawType.trim().toLowerCase() : '';
  if (s === 'phantom' || s === 'revenant' || s === 'wraith') {
    return s;
  }
  return 'wraith';
}

function formatArchetypeLabel(archetype) {
  if (archetype === 'revenant') return 'Revenant';
  if (archetype === 'phantom') return 'Phantom';
  return 'Wraith';
}

function uint8ToBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triple >> 18) & 0x3f];
    out += BASE64_CHARS[(triple >> 12) & 0x3f];
    out += has1 ? BASE64_CHARS[(triple >> 6) & 0x3f] : '=';
    out += has2 ? BASE64_CHARS[triple & 0x3f] : '=';
  }
  return out;
}

export function encodeMonoWavDataUri(samples) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, Math.round(clamped * 32767), true);
    offset += 2;
  }

  return `data:audio/wav;base64,${uint8ToBase64(new Uint8Array(buffer))}`;
}

function deterministicNoise(index, salt = 47) {
  let h = (index * 374761393 + salt * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

function expEnv(t, attack, decay) {
  if (t < 0) return 0;
  const a = attack > 0 ? Math.min(1, t / attack) : 1;
  return a * Math.exp(-Math.max(0, t - attack) * decay);
}

function sweepPhase(fStart, fEnd, t, dur) {
  const safeDur = Math.max(0.01, dur);
  const clampedT = Math.max(0, Math.min(t, safeDur));
  const fInstant = fStart + (fEnd - fStart) * (clampedT / safeDur);
  const avgF = (fStart + fInstant) * 0.5;
  return 2 * Math.PI * avgF * clampedT;
}

function sawOsc(phase) {
  const frac = (phase / (2 * Math.PI)) % 1;
  const pos = frac < 0 ? frac + 1 : frac;
  return pos * 2 - 1;
}

function triOsc(phase) {
  const frac = (phase / (2 * Math.PI)) % 1;
  const pos = frac < 0 ? frac + 1 : frac;
  return 1 - 4 * Math.abs(Math.round(pos - 0.25) - (pos - 0.25));
}

function applyOnePoleLowpass(samples, cutoffHz) {
  const rc = 1 / (2 * Math.PI * Math.max(40, cutoffHz));
  const dt = 1 / SAMPLE_RATE;
  const alpha = dt / (rc + dt);
  let y = 0;
  for (let i = 0; i < samples.length; i += 1) {
    y += alpha * (samples[i] - y);
    samples[i] = y;
  }
}

function applyOnePoleHighpass(samples, cutoffHz) {
  const rc = 1 / (2 * Math.PI * Math.max(40, cutoffHz));
  const dt = 1 / SAMPLE_RATE;
  const alpha = rc / (rc + dt);
  let prevX = 0;
  let y = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i];
    y = alpha * (y + x - prevX);
    prevX = x;
    samples[i] = y;
  }
}

/**
 * In-place 2nd-order Butterworth (biquad) low-pass filter used for offline
 * Android-compatible wall-occlusion muffling (12 dB/oct per pass).
 */
export function applyBiquadLowpass(samples, cutoffHz, q = 0.70710678, sampleRate = SAMPLE_RATE) {
  if (!samples || samples.length === 0) return samples;
  const nyquist = sampleRate * 0.45;
  const freq = clamp(cutoffHz, 60, nyquist);
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(0.25, q));

  const b0 = (1 - cosW0) * 0.5;
  const b1 = 1 - cosW0;
  const b2 = (1 - cosW0) * 0.5;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW0;
  const a2 = 1 - alpha;

  const nb0 = b0 / a0;
  const nb1 = b1 / a0;
  const nb2 = b2 / a0;
  const na1 = a1 / a0;
  const na2 = a2 / a0;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const x0 = samples[i];
    const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    samples[i] = y0;
  }
  return samples;
}

/**
 * Applies multi-band offline low-pass muffling matching Web's wall-occlusion
 * frequency profile (Band 0: clear, Band 1: ~1650 Hz 1-wall, Band 2: ~680 Hz
 * 24 dB/oct 2+ walls).
 */
export function applyOcclusionMuffleToSamples(samples, muffleBand = 0, sampleRate = SAMPLE_RATE) {
  if (!samples || muffleBand <= OCCLUSION_MUFFLE_BANDS.CLEAR) {
    return samples;
  }
  const filtered = new Float32Array(samples.length);
  filtered.set(samples);
  if (muffleBand === OCCLUSION_MUFFLE_BANDS.MUFFLED) {
    applyBiquadLowpass(filtered, MUFFLE_BAND_CUTOFFS_HZ[1], 0.70710678, sampleRate);
    // Subtle high-end air damping so occluded transients feel behind concrete
    for (let i = 0; i < filtered.length; i += 1) {
      filtered[i] *= 0.94;
    }
    return filtered;
  }
  // Deep muffle (2+ walls): cascaded 24 dB/oct low-pass at 680 Hz
  applyBiquadLowpass(filtered, MUFFLE_BAND_CUTOFFS_HZ[2], 0.70710678, sampleRate);
  applyBiquadLowpass(filtered, MUFFLE_BAND_CUTOFFS_HZ[2] * 1.08, 0.70710678, sampleRate);
  return filtered;
}

/**
 * Hysteresis-stabilized muffle band selector driven by smoothed wall count.
 * Prevents abrupt audio band toggling at doorways, intersections, and wall corners.
 */
export function resolveMuffleBandWithHysteresis(smoothedWallCount, currentBand = 0) {
  const w = Number.isFinite(smoothedWallCount) ? Math.max(0, smoothedWallCount) : 0;
  if (currentBand <= OCCLUSION_MUFFLE_BANDS.CLEAR) {
    if (w >= 1.62) return OCCLUSION_MUFFLE_BANDS.DEEP_MUFFLED;
    if (w >= 0.58) return OCCLUSION_MUFFLE_BANDS.MUFFLED;
    return OCCLUSION_MUFFLE_BANDS.CLEAR;
  }
  if (currentBand === OCCLUSION_MUFFLE_BANDS.MUFFLED) {
    if (w >= 1.62) return OCCLUSION_MUFFLE_BANDS.DEEP_MUFFLED;
    if (w <= 0.32) return OCCLUSION_MUFFLE_BANDS.CLEAR;
    return OCCLUSION_MUFFLE_BANDS.MUFFLED;
  }
  // DEEP_MUFFLED
  if (w <= 0.32) return OCCLUSION_MUFFLE_BANDS.CLEAR;
  if (w <= 1.32) return OCCLUSION_MUFFLE_BANDS.MUFFLED;
  return OCCLUSION_MUFFLE_BANDS.DEEP_MUFFLED;
}

export function resolveLowpassCutoffForWalls(smoothedWallCount) {
  const w = Number.isFinite(smoothedWallCount) ? Math.max(0, smoothedWallCount) : 0;
  if (w <= 0.05) return 18000;
  if (w < 1) {
    // Smooth log-like transition from 18000 Hz down to 1800 Hz across [0.05..1.0]
    const t = (w - 0.05) / 0.95;
    return 18000 * Math.pow(1800 / 18000, t);
  }
  return clamp(1800 / Math.pow(1.75, w - 1), 500, 1800);
}

function normalizePeak(samples, maxPeak = 0.92) {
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
}

/**
 * Procedural archetype synthesis matching reference `audioSynthesis.js`
 * timbres without live Web Audio node graphs.
 */
function synthesizeEnemyCueSamples(archetype, cueKind) {
  const type = normalizeArchetype(archetype);

  if (cueKind === 'footstep_patrol' || cueKind === 'footstep_chase') {
    const isChase = cueKind === 'footstep_chase';
    if (type === 'revenant') {
      const dur = 0.22;
      const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
      const f0 = isChase ? 66 : 54;
      const f1 = isChase ? 26 : 22;
      for (let i = 0; i < samples.length; i += 1) {
        const t = i / SAMPLE_RATE;
        const body =
          Math.sin(sweepPhase(f0, f1, t, 0.16)) * 0.72 * expEnv(t, 0.004, 16);
        const sub =
          Math.sin(sweepPhase(f0 * 0.55, f1 * 0.7, t, 0.19)) *
          0.35 *
          expEnv(t, 0.006, 13);
        const grit = deterministicNoise(i, 101) * 0.24 * expEnv(t, 0.002, 26);
        samples[i] = body + sub + grit;
      }
      applyOnePoleLowpass(samples, isChase ? 420 : 320);
      normalizePeak(samples, 0.88);
      return samples;
    }

    if (type === 'phantom') {
      const dur = 0.12;
      const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
      const f0 = isChase ? 185 : 145;
      const f1 = isChase ? 68 : 55;
      for (let i = 0; i < samples.length; i += 1) {
        const t = i / SAMPLE_RATE;
        const tap =
          triOsc(sweepPhase(f0, f1, t, 0.08)) * 0.42 * expEnv(t, 0.0015, 34);
        const metallic =
          Math.sin(2 * Math.PI * (isChase ? 1420 : 1180) * t) *
          0.22 *
          expEnv(t, 0.001, 48);
        const hiss = deterministicNoise(i, 107) * 0.34 * expEnv(t, 0.001, 38);
        samples[i] = tap + metallic + hiss;
      }
      applyOnePoleHighpass(samples, 160);
      normalizePeak(samples, 0.82);
      return samples;
    }

    // Wraith
    const dur = 0.17;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    const f0 = isChase ? 98 : 80;
    const f1 = isChase ? 36 : 30;
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const step =
        Math.sin(sweepPhase(f0, f1, t, 0.12)) * 0.56 * expEnv(t, 0.003, 21);
      const ring =
        Math.sin(2 * Math.PI * (isChase ? 540 : 440) * t) *
        0.16 *
        expEnv(t, 0.002, 32);
      const grit = deterministicNoise(i, 113) * 0.28 * expEnv(t, 0.002, 29);
      samples[i] = step + ring + grit;
    }
    applyOnePoleLowpass(samples, 1450);
    normalizePeak(samples, 0.84);
    return samples;
  }

  if (cueKind === 'alert_investigate') {
    const dur = type === 'phantom' ? 0.24 : 0.3;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      if (type === 'revenant') {
        const horn =
          sawOsc(sweepPhase(185, 142, t, dur)) * 0.42 * expEnv(t, 0.015, 9.5);
        const sub =
          Math.sin(sweepPhase(96, 72, t, dur)) * 0.48 * expEnv(t, 0.015, 8.5);
        samples[i] = horn + sub;
      } else if (type === 'phantom') {
        const f = t < 0.08 ? 1280 + t * 1625 : 1410 - (t - 0.08) * 1450;
        const ping = Math.sin(2 * Math.PI * f * t) * 0.44 * expEnv(t, 0.004, 15);
        const hiss = deterministicNoise(i, 131) * 0.16 * expEnv(t, 0.004, 18);
        samples[i] = ping + hiss;
      } else {
        const wisp =
          triOsc(sweepPhase(780, 690, t, dur)) * 0.32 * expEnv(t, 0.01, 10.5);
        const air = deterministicNoise(i, 137) * 0.22 * expEnv(t, 0.012, 11);
        samples[i] = wisp + air;
      }
    }
    if (type === 'revenant') applyOnePoleLowpass(samples, 620);
    normalizePeak(samples, 0.85);
    return samples;
  }

  if (cueKind === 'alert_chase') {
    const dur = type === 'phantom' ? 0.34 : 0.44;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      if (type === 'revenant') {
        const a =
          sawOsc(sweepPhase(215, 96, t, dur)) * 0.45 * expEnv(t, 0.012, 6.2);
        const b =
          Math.sin(sweepPhase(124, 62, t, dur)) * 0.55 * expEnv(t, 0.01, 5.8);
        const clang =
          Math.sin(2 * Math.PI * 320 * t) * 0.28 * expEnv(t, 0.003, 12);
        samples[i] = a + b + clang;
      } else if (type === 'phantom') {
        const t1 = Math.max(0, t - 0.12);
        const p1 =
          Math.sin(sweepPhase(980, 1180, t, 0.14)) *
          0.42 *
          expEnv(t, 0.003, 18);
        const p2 =
          t > 0.12
            ? Math.sin(sweepPhase(1480, 1240, t1, 0.2)) *
              0.46 *
              expEnv(t1, 0.003, 13)
            : 0;
        const rasp = deterministicNoise(i, 149) * 0.2 * expEnv(t, 0.005, 11);
        samples[i] = p1 + p2 + rasp;
      } else {
        const chime =
          (Math.sin(2 * Math.PI * 587 * t) * 0.34 +
            Math.sin(2 * Math.PI * 1245 * t) * 0.22 +
            triOsc(2 * Math.PI * 294 * t) * 0.32) *
          expEnv(t, 0.006, 7.2);
        const shriek = deterministicNoise(i, 151) * 0.2 * expEnv(t, 0.008, 9.5);
        samples[i] = chime + shriek;
      }
    }
    if (type === 'revenant') applyOnePoleLowpass(samples, 950);
    normalizePeak(samples, 0.9);
    return samples;
  }

  if (cueKind === 'attack_windup') {
    const dur = type === 'phantom' ? 0.24 : type === 'revenant' ? 0.36 : 0.3;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const swell = Math.min(1, t / (dur * 0.72)) * expEnv(t, 0.015, 3.8);
      if (type === 'revenant') {
        samples[i] =
          (sawOsc(sweepPhase(85, 128, t, dur)) * 0.56 +
            deterministicNoise(i, 163) * 0.34) *
          swell;
      } else if (type === 'phantom') {
        samples[i] =
          (Math.sin(sweepPhase(640, 1420, t, dur)) * 0.42 +
            deterministicNoise(i, 167) * 0.44) *
          swell;
      } else {
        samples[i] =
          (sawOsc(sweepPhase(140, 260, t, dur)) * 0.46 +
            deterministicNoise(i, 173) * 0.36) *
          swell;
      }
    }
    normalizePeak(samples, 0.88);
    return samples;
  }

  if (cueKind === 'attack_hit') {
    const dur = type === 'phantom' ? 0.26 : 0.36;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      if (type === 'revenant') {
        const slam =
          Math.sin(sweepPhase(110, 26, t, 0.26)) * 0.78 * expEnv(t, 0.002, 11);
        const crunch = deterministicNoise(i, 179) * 0.52 * expEnv(t, 0.002, 16);
        samples[i] = slam + crunch;
      } else if (type === 'phantom') {
        const t2 = Math.max(0, t - 0.075);
        const s1 =
          (Math.sin(sweepPhase(860, 290, t, 0.09)) * 0.48 +
            deterministicNoise(i, 181) * 0.45) *
          expEnv(t, 0.001, 22);
        const s2 =
          t > 0.075
            ? (Math.sin(sweepPhase(940, 220, t2, 0.12)) * 0.44 +
                deterministicNoise(i, 191) * 0.4) *
              expEnv(t2, 0.001, 18)
            : 0;
        samples[i] = s1 + s2;
      } else {
        const thud =
          sawOsc(sweepPhase(190, 52, t, 0.24)) * 0.58 * expEnv(t, 0.002, 12);
        const slash = deterministicNoise(i, 193) * 0.48 * expEnv(t, 0.002, 15);
        samples[i] = thud + slash;
      }
    }
    if (type === 'revenant') applyOnePoleLowpass(samples, 1100);
    normalizePeak(samples, 0.92);
    return samples;
  }

  if (cueKind === 'vocal') {
    const dur = type === 'phantom' ? 0.38 : type === 'revenant' ? 0.56 : 0.46;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const env = expEnv(t, 0.04, 4.6);
      const vib = 1 + Math.sin(2 * Math.PI * (type === 'phantom' ? 19 : 9) * t) * 0.08;
      if (type === 'revenant') {
        samples[i] =
          (sawOsc(sweepPhase(68, 52, t, dur) * vib) * 0.55 +
            Math.sin(2 * Math.PI * 108 * t) * 0.25 +
            deterministicNoise(i, 211) * 0.26) *
          env;
      } else if (type === 'phantom') {
        samples[i] =
          (sawOsc(sweepPhase(240, 175, t, dur) * vib) * 0.38 +
            Math.sin(2 * Math.PI * 1350 * t) * 0.2 +
            deterministicNoise(i, 223) * 0.34) *
          env;
      } else {
        samples[i] =
          (triOsc(sweepPhase(125, 98, t, dur) * vib) * 0.4 +
            Math.sin(2 * Math.PI * 420 * t) * 0.16 +
            deterministicNoise(i, 227) * 0.3) *
          env;
      }
    }
    if (type === 'revenant') applyOnePoleLowpass(samples, 480);
    normalizePeak(samples, 0.82);
    return samples;
  }

  if (cueKind === 'breath') {
    const dur = type === 'phantom' ? 0.36 : type === 'revenant' ? 0.6 : 0.5;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const env = Math.sin(Math.PI * Math.min(1, t / dur)) * 0.72;
      if (type === 'revenant') {
        samples[i] =
          (Math.sin(sweepPhase(64, 52, t, dur)) * 0.32 +
            deterministicNoise(i, 233) * 0.42) *
          env;
      } else if (type === 'phantom') {
        samples[i] =
          (Math.sin(sweepPhase(120, 105, t, dur)) * 0.18 +
            deterministicNoise(i, 239) * 0.46) *
          env;
      } else {
        samples[i] =
          (Math.sin(sweepPhase(95, 82, t, dur)) * 0.22 +
            deterministicNoise(i, 241) * 0.4) *
          env;
      }
    }
    applyOnePoleLowpass(samples, type === 'phantom' ? 1600 : 750);
    normalizePeak(samples, 0.7);
    return samples;
  }

  if (cueKind === 'stun' || cueKind === 'stun_recovery') {
    const isStun = cueKind === 'stun';
    const dur = isStun
      ? type === 'revenant'
        ? 0.54
        : type === 'phantom'
          ? 0.36
          : 0.44
      : type === 'revenant'
        ? 0.56
        : type === 'phantom'
          ? 0.32
          : 0.4;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      if (isStun) {
        if (type === 'revenant') {
          // sub_bass_guttural_concussion stun (Web ENEMY_STUN_SPECS.revenant.stun)
          const sub = Math.sin(sweepPhase(112, 24, t, 0.5)) * 0.52 * expEnv(t, 0.005, 5.2);
          const growl = sawOsc(sweepPhase(86, 40, t, 0.46)) * 0.3 * expEnv(t, 0.015, 5.8);
          const rumble = deterministicNoise(i, 251) * 0.32 * expEnv(t, 0.006, 8.2);
          samples[i] = sub + growl + rumble;
        } else if (type === 'phantom') {
          // acoustic_sonar_disruption stun (Web ENEMY_STUN_SPECS.phantom.stun)
          const t2 = Math.max(0, t - 0.03);
          const disrupt = sawOsc(sweepPhase(1120, 290, t, 0.34)) * 0.34 * expEnv(t, 0.004, 9.2);
          const subSonar =
            t > 0.03
              ? triOsc(sweepPhase(680, 220, t2, 0.28)) * 0.26 * expEnv(t2, 0.006, 9.5)
              : 0;
          const hiss = deterministicNoise(i, 251) * 0.3 * expEnv(t, 0.003, 12.0);
          samples[i] = disrupt + subSonar + hiss;
        } else {
          // spectral_phase_destabilize stun (Web ENEMY_STUN_SPECS.wraith.stun)
          const phaseA = Math.sin(sweepPhase(420, 140, t, 0.42)) * 0.42 * expEnv(t, 0.006, 6.8);
          const phaseB = triOsc(sweepPhase(640, 230, t, 0.36)) * 0.26 * expEnv(t, 0.008, 7.6);
          const shimmer =
            deterministicNoise(i, 251) *
            0.28 *
            expEnv(t, 0.004, 9.4) *
            (0.68 + 0.32 * Math.sin(2 * Math.PI * 24 * t));
          samples[i] = phaseA + phaseB + shimmer;
        }
      } else if (type === 'revenant') {
        // sub_bass_guttural_concussion recovery (Web ENEMY_STUN_SPECS.revenant.recovery)
        const t2 = Math.max(0, t - 0.04);
        const subRise = Math.sin(sweepPhase(34, 76, t, 0.54)) * 0.46 * expEnv(t, 0.04, 4.4);
        const sawRise =
          t > 0.04
            ? sawOsc(sweepPhase(62, 98, t2, 0.48)) * 0.32 * expEnv(t2, 0.05, 5.2)
            : 0;
        const rumble = deterministicNoise(i, 257) * 0.28 * expEnv(t, 0.03, 6.4);
        samples[i] = subRise + sawRise + rumble;
      } else if (type === 'phantom') {
        // acoustic_sonar_disruption recovery (Web ENEMY_STUN_SPECS.phantom.recovery)
        const t2 = Math.max(0, t - 0.07);
        const sonarA = triOsc(sweepPhase(540, 1180, t, 0.28)) * 0.38 * expEnv(t, 0.015, 7.8);
        const sonarB =
          t > 0.07
            ? Math.sin(sweepPhase(920, 1360, t2, 0.2)) * 0.3 * expEnv(t2, 0.01, 10.2)
            : 0;
        const airy = deterministicNoise(i, 257) * 0.22 * expEnv(t, 0.012, 11.5);
        samples[i] = sonarA + sonarB + airy;
      } else {
        // spectral_phase_destabilize recovery (Web ENEMY_STUN_SPECS.wraith.recovery)
        const t2 = Math.max(0, t - 0.04);
        const toneA = Math.sin(sweepPhase(185, 390, t, 0.38)) * 0.42 * expEnv(t, 0.03, 6.2);
        const toneB =
          t > 0.04
            ? triOsc(sweepPhase(310, 540, t2, 0.3)) * 0.26 * expEnv(t2, 0.025, 7.4)
            : 0;
        const veil = deterministicNoise(i, 257) * 0.22 * expEnv(t, 0.02, 8.6);
        samples[i] = toneA + toneB + veil;
      }
    }
    if (type === 'revenant') {
      applyBiquadLowpass(samples, isStun ? 390 : 440);
    } else if (type === 'phantom' && !isStun) {
      applyOnePoleHighpass(samples, 420);
    } else if (type === 'wraith') {
      applyBiquadLowpass(samples, isStun ? 1450 : 1650);
    }
    normalizePeak(samples, 0.88);
    return samples;
  }

  if (cueKind === 'incapacitated') {
    const dur = 0.8;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const sear =
        (Math.sin(sweepPhase(1420, 320, t, 0.28)) * 0.36 +
          deterministicNoise(i, 263) * 0.38) *
        expEnv(t, 0.004, 9.5);
      const tDrop = Math.max(0, t - 0.14);
      if (type === 'revenant') {
        const heavy = sawOsc(sweepPhase(165, 46, t, 0.62)) * 0.48 * expEnv(t, 0.012, 4.2);
        const thud =
          t > 0.18
            ? triOsc(sweepPhase(88, 34, Math.max(0, t - 0.18), 0.36)) *
              0.52 *
              expEnv(Math.max(0, t - 0.18), 0.01, 5.4)
            : 0;
        samples[i] = sear * 0.65 + heavy + thud;
      } else if (type === 'phantom') {
        const screech = sawOsc(sweepPhase(690, 175, t, 0.44)) * 0.44 * expEnv(t, 0.008, 6.2);
        const drop =
          t > 0.14
            ? triOsc(sweepPhase(150, 52, tDrop, 0.28)) * 0.44 * expEnv(tDrop, 0.01, 7.2)
            : 0;
        samples[i] = sear * 0.75 + screech + drop;
      } else {
        const wail = Math.sin(sweepPhase(540, 145, t, 0.48)) * 0.42 * expEnv(t, 0.01, 5.4);
        const shimmer = triOsc(sweepPhase(860, 290, t, 0.34)) * 0.3 * expEnv(t, 0.006, 7.6);
        const collapse =
          t > 0.14
            ? Math.sin(sweepPhase(165, 34, tDrop, 0.44)) * 0.42 * expEnv(tDrop, 0.01, 5.2)
            : 0;
        samples[i] = sear * 0.7 + wail + shimmer + collapse;
      }
    }
    if (type === 'revenant') applyBiquadLowpass(samples, 540);
    normalizePeak(samples, 0.92);
    return samples;
  }

  if (cueKind === 'incap_recovery') {
    const dur = 0.65;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const stirEnv = expEnv(t, 0.045, 4.4);
      const breathStir = deterministicNoise(i, 269) * 0.24 * expEnv(t, 0.04, 5.6);
      if (type === 'revenant') {
        // Deep mechanical & guttural awakening stir (Web triggerEnemyIncapacitatedCue recovery)
        const growl = sawOsc(sweepPhase(58, 148, t, 0.48)) * 0.52 * stirEnv;
        const sub = Math.sin(sweepPhase(42, 88, t, 0.54)) * 0.42 * expEnv(t, 0.05, 4.0);
        samples[i] = growl + sub + breathStir;
      } else if (type === 'phantom') {
        // Sharp sonar-vocal awakening stir
        const chirp = triOsc(sweepPhase(210, 520, t, 0.44)) * 0.44 * stirEnv;
        const formant = Math.sin(sweepPhase(460, 890, t, 0.4)) * 0.28 * expEnv(t, 0.06, 5.2);
        samples[i] = chirp + formant + breathStir * 1.1;
      } else {
        // Wraith hollow phase awakening stir
        const rise = triOsc(sweepPhase(175, 420, t, 0.46)) * 0.46 * stirEnv;
        const harmonic = Math.sin(sweepPhase(265, 510, t, 0.42)) * 0.26 * expEnv(t, 0.05, 5.0);
        samples[i] = rise + harmonic + breathStir;
      }
    }
    if (type === 'revenant') {
      applyBiquadLowpass(samples, 460);
    } else if (type === 'wraith') {
      applyBiquadLowpass(samples, 1350);
    }
    normalizePeak(samples, 0.9);
    return samples;
  }

  // hiding_denied (archetype spotter sting)
  const dur = 0.44;
  const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    if (type === 'revenant') {
      const horn =
        (sawOsc(sweepPhase(175, 78, t, dur)) * 0.54 +
          Math.sin(sweepPhase(95, 42, t, dur)) * 0.52 +
          deterministicNoise(i, 271) * 0.28) *
        expEnv(t, 0.004, 6.2);
      samples[i] = horn;
    } else if (type === 'phantom') {
      const lock =
        (Math.sin(sweepPhase(1460, 920, t, 0.2)) * 0.44 +
          sawOsc(sweepPhase(420, 240, t, dur)) * 0.32 +
          deterministicNoise(i, 277) * 0.34) *
        expEnv(t, 0.002, 8.2);
      samples[i] = lock;
    } else {
      const sting =
        (Math.sin(2 * Math.PI * 622 * t) * 0.36 +
          Math.sin(2 * Math.PI * 932 * t) * 0.28 +
          sawOsc(sweepPhase(240, 110, t, dur)) * 0.34 +
          deterministicNoise(i, 281) * 0.26) *
        expEnv(t, 0.003, 7.0);
      samples[i] = sting;
    }
  }
  normalizePeak(samples, 0.9);
  return samples;
}

/**
 * Computes source-aligned distance + wall-occlusion attenuation using Web's
 * inverse-distance rolloff, wall attenuation base, and minimum occlusion floor.
 * Reuses precomputed smoothed wall count when supplied (zero extra traversal).
 */
export function computeSpatialWallAttenuation(
  listenerPos,
  sourcePos,
  {
    maxDistance = 20,
    refDistance = 2.0,
    rolloff = 1.3,
    wallAttBase = 0.45,
    minOcclusionGain = 0.08,
    maze = null,
    smoothedWallCount = null,
    muffleBand = null,
    out = null,
  } = {}
) {
  const result = out || {
    gain: 0.6,
    distance: 0,
    wallCount: 0,
    muffleBand: OCCLUSION_MUFFLE_BANDS.CLEAR,
    lowpassCutoff: 18000,
  };

  if (!listenerPos || !sourcePos) {
    result.gain = 0.6;
    result.distance = 0;
    result.wallCount = 0;
    result.muffleBand = OCCLUSION_MUFFLE_BANDS.CLEAR;
    result.lowpassCutoff = 18000;
    return result;
  }

  const dx = (Number(sourcePos.x) || 0) - (Number(listenerPos.x) || 0);
  const dy = (Number(sourcePos.y) || 0) - (Number(listenerPos.y) || 0);
  const dz = (Number(sourcePos.z) || 0) - (Number(listenerPos.z) || 0);
  const dist = Math.hypot(dx, dy * 0.65, dz);
  result.distance = dist;

  if (dist > maxDistance) {
    result.gain = 0;
    result.wallCount = 0;
    result.muffleBand = OCCLUSION_MUFFLE_BANDS.CLEAR;
    result.lowpassCutoff = 18000;
    return result;
  }

  const rawAtten =
    dist <= refDistance
      ? 1
      : 1 / (1 + (rolloff * (dist - refDistance)) / refDistance);
  const tailFade =
    dist > maxDistance * 0.72
      ? clampUnit(1 - (dist - maxDistance * 0.72) / (maxDistance * 0.28), 0)
      : 1;

  const effectiveWalls =
    Number.isFinite(smoothedWallCount) && smoothedWallCount >= 0
      ? smoothedWallCount
      : countOccludingWallsInMaze(
          listenerPos.x || 0,
          listenerPos.z || 0,
          sourcePos.x || 0,
          sourcePos.z || 0,
          maze
        );

  const occlusionScale =
    effectiveWalls > 0.01
      ? Math.max(minOcclusionGain, Math.pow(wallAttBase, effectiveWalls))
      : 1;

  result.gain = clampUnit(rawAtten * tailFade * occlusionScale, 0);
  result.wallCount = effectiveWalls;
  result.muffleBand =
    Number.isInteger(muffleBand)
      ? muffleBand
      : effectiveWalls >= 1.62
        ? OCCLUSION_MUFFLE_BANDS.DEEP_MUFFLED
        : effectiveWalls >= 0.58
          ? OCCLUSION_MUFFLE_BANDS.MUFFLED
          : OCCLUSION_MUFFLE_BANDS.CLEAR;
  result.lowpassCutoff = resolveLowpassCutoffForWalls(effectiveWalls);
  return result;
}

function findEnemyById(enemies, id) {
  if (!enemies || !id) return null;
  for (let i = 0; i < enemies.length; i += 1) {
    const enemy = enemies[i];
    if (enemy && enemy.id === id) {
      return enemy;
    }
  }
  return null;
}

function createEnemyTracker(
  initialState = 'patrol',
  stunEventId = 0,
  isStunned = false,
  isIncap = false
) {
  return {
    lastState: initialState,
    wasStunned: Boolean(isStunned),
    lastStunEventId: stunEventId || 0,
    wasIncapacitated: Boolean(isIncap),
    stepTimer: 0,
    lastChaseAlertMs: -Infinity,
    lastInvestigateAlertMs: -Infinity,
    lastAttackWindupMs: -Infinity,
    lastStunMs: -Infinity,
    lastStunRecoveryMs: -Infinity,
    lastIncapMs: -Infinity,
    lastIncapRecoveryMs: -Infinity,
    lastVocalMs: -Infinity,
    lastBreathMs: -Infinity,
    // Per-enemy cached & temporally smoothed wall-occlusion state
    cachedWallCount: 0,
    smoothedWallCount: 0,
    muffleBand: OCCLUSION_MUFFLE_BANDS.CLEAR,
    occInitialized: false,
    lastOccUpdateMs: -Infinity,
    lastOccLx: NaN,
    lastOccLz: NaN,
    lastOccEx: NaN,
    lastOccEz: NaN,
    lastOccMaze: null,
  };
}

export class EnemySfxController {
  constructor(initialSettings = {}, callbacks = {}) {
    this._disposed = false;
    this._backgrounded = false;
    this._paused = false;
    this._audioModeConfigured = false;
    this._masterVolume = clampUnit(
      initialSettings?.master,
      AUDIO_DEFAULTS.master
    );
    this._effectsVolume = clampUnit(
      initialSettings?.effects,
      AUDIO_DEFAULTS.effects
    );
    this._muted =
      typeof initialSettings?.muted === 'boolean'
        ? initialSettings.muted
        : AUDIO_DEFAULTS.muted;
    this._spatialAudio =
      typeof initialSettings?.spatialAudio === 'boolean'
        ? initialSettings.spatialAudio
        : true;
    this._onSubtitle =
      typeof callbacks?.onSubtitle === 'function' ? callbacks.onSubtitle : null;

    this._dataUris = Object.create(null);
    this._rawSamplesCache = Object.create(null);
    this._playerPool = new Map();
    this._playTokens = Object.create(null);
    this._enemyTrackers = new Map();
    this._activeEnemyIdsScratch = new Set();
    this._sortedEnemiesScratch = [];
    this._sortedDistSqScratch = [];
    this._spatialScratch = {
      gain: 0,
      distance: 0,
      wallCount: 0,
      muffleBand: OCCLUSION_MUFFLE_BANDS.CLEAR,
      lowpassCutoff: 18000,
    };
    this._lastDenialMs = -Infinity;
    this._subtitleCooldowns = Object.create(null);
    this._webCtx = null;

    // Pre-allocated active-voice slots to enforce concurrency caps without allocations
    this._activeVoices = [];
    for (let i = 0; i < MAX_ACTIVE_VOICES; i += 1) {
      this._activeVoices.push({
        active: false,
        enemyId: null,
        cueKey: '',
        category: '',
        bucket: '',
        priority: 0,
        gain: 0,
        expiresAtMs: 0,
      });
    }
  }

  _computeMasterGain() {
    if (this._muted) return 0;
    return clampUnit(this._masterVolume * this._effectsVolume, 0);
  }

  setVolumeSettings({ master, effects, muted, spatialAudio } = {}) {
    if (typeof master === 'number' && Number.isFinite(master)) {
      this._masterVolume = clampUnit(master, this._masterVolume);
    }
    if (typeof effects === 'number' && Number.isFinite(effects)) {
      this._effectsVolume = clampUnit(effects, this._effectsVolume);
    }
    if (typeof muted === 'boolean') {
      this._muted = muted;
    }
    if (typeof spatialAudio === 'boolean') {
      this._spatialAudio = spatialAudio;
    }

    if (this._muted || this._computeMasterGain() <= MIN_AUDIBLE_GAIN) {
      this.stopAll({ immediate: true });
    }
  }

  _ensureAudioModeConfigured() {
    if (this._audioModeConfigured || typeof setAudioModeAsync !== 'function') {
      return;
    }
    this._audioModeConfigured = true;
    try {
      Promise.resolve(
        setAudioModeAsync({
          playsInSilentMode: true,
          interruptionMode: 'duckOthers',
          allowsRecording: false,
          shouldPlayInBackground: false,
          shouldRouteThroughEarpiece: false,
        })
      ).catch(() => {});
    } catch {
      // Ignore audio mode configuration errors.
    }
  }

  _getRawSamples(archetype, cueKind) {
    const baseKey = `${archetype}:${cueKind}`;
    if (this._rawSamplesCache[baseKey]) {
      return this._rawSamplesCache[baseKey];
    }
    const samples = synthesizeEnemyCueSamples(archetype, cueKind);
    this._rawSamplesCache[baseKey] = samples;
    return samples;
  }

  _getDataUri(archetype, cueKind, muffleBand = OCCLUSION_MUFFLE_BANDS.CLEAR) {
    const band =
      muffleBand === OCCLUSION_MUFFLE_BANDS.DEEP_MUFFLED
        ? OCCLUSION_MUFFLE_BANDS.DEEP_MUFFLED
        : muffleBand === OCCLUSION_MUFFLE_BANDS.MUFFLED
          ? OCCLUSION_MUFFLE_BANDS.MUFFLED
          : OCCLUSION_MUFFLE_BANDS.CLEAR;
    const key = `${archetype}:${cueKind}:b${band}`;
    if (this._dataUris[key]) {
      return this._dataUris[key];
    }
    const baseSamples = this._getRawSamples(archetype, cueKind);
    const processed = applyOcclusionMuffleToSamples(baseSamples, band, SAMPLE_RATE);
    const uri = encodeMonoWavDataUri(processed);
    this._dataUris[key] = uri;
    return uri;
  }

  _playWebSynth(archetype, cueKind, gain, lowpassCutoff = 18000) {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return false;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    try {
      if (!this._webCtx) {
        this._webCtx = new AudioCtx();
      }
      const ctx = this._webCtx;
      if (ctx.state === 'suspended') {
        ctx.resume?.().catch?.(() => {});
      }
      const samples = this._getRawSamples(archetype, cueKind);
      const audioBuffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
      audioBuffer.getChannelData(0).set(samples);
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      const gainNode = ctx.createGain();
      gainNode.gain.value = clampUnit(gain, 0);
      if (
        Number.isFinite(lowpassCutoff) &&
        lowpassCutoff < 17500 &&
        typeof ctx.createBiquadFilter === 'function'
      ) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = clamp(lowpassCutoff, 450, 18000);
        filter.Q.value = 0.707;
        source.connect(filter);
        filter.connect(gainNode);
      } else {
        source.connect(gainNode);
      }
      gainNode.connect(ctx.destination);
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
      // Ignore teardown errors on already-released native players.
    }
  }

  _getOrCreatePlayer(cueKey, archetype, cueKind, muffleBand) {
    if (this._disposed || typeof createAudioPlayer !== 'function') {
      return null;
    }
    const existing = this._playerPool.get(cueKey);
    if (existing) {
      // Touch for LRU ordering
      this._playerPool.delete(cueKey);
      this._playerPool.set(cueKey, existing);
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
      const uri = this._getDataUri(archetype, cueKind, muffleBand);
      if (!uri) return null;
      const player = createAudioPlayer({ uri });
      if (!player) return null;
      player.loop = false;
      player.muted = Boolean(this._muted);
      player.volume = 0;
      this._playerPool.set(cueKey, player);
      return player;
    } catch {
      return null;
    }
  }

  /**
   * Updates per-enemy wall occlusion using spatial-change + interval throttling
   * and temporal exponential smoothing with hysteresis band selection.
   * Zero per-frame allocations.
   */
  _updateEnemyOcclusion(tracker, enemy, listenerPos, maze, dt, nowMs) {
    if (!tracker || !enemy?.worldPos || !listenerPos) {
      return;
    }
    const lx = Number(listenerPos.x) || 0;
    const lz = Number(listenerPos.z) || 0;
    const ex = Number(enemy.worldPos.x) || 0;
    const ez = Number(enemy.worldPos.z) || 0;
    const dx = ex - lx;
    const dz = ez - lz;
    const distSq = dx * dx + dz * dz;

    if (distSq <= OCCLUSION_MAX_EVAL_DIST_SQ) {
      const mazeChanged = tracker.lastOccMaze !== maze;
      const elapsedMs = nowMs - tracker.lastOccUpdateMs;
      const dLx = lx - tracker.lastOccLx;
      const dLz = lz - tracker.lastOccLz;
      const dEx = ex - tracker.lastOccEx;
      const dEz = ez - tracker.lastOccEz;
      const movedEnough =
        !tracker.occInitialized ||
        dLx * dLx + dLz * dLz >= OCCLUSION_MOVE_THRESHOLD_SQ ||
        dEx * dEx + dEz * dEz >= OCCLUSION_MOVE_THRESHOLD_SQ;

      if (
        !tracker.occInitialized ||
        mazeChanged ||
        (elapsedMs >= OCCLUSION_UPDATE_INTERVAL_MS && movedEnough)
      ) {
        const walls = countOccludingWallsInMaze(lx, lz, ex, ez, maze, 4);
        tracker.cachedWallCount = walls;
        tracker.lastOccUpdateMs = nowMs;
        tracker.lastOccLx = lx;
        tracker.lastOccLz = lz;
        tracker.lastOccEx = ex;
        tracker.lastOccEz = ez;
        tracker.lastOccMaze = maze;
        if (!tracker.occInitialized || mazeChanged) {
          tracker.occInitialized = true;
          tracker.smoothedWallCount = walls;
          tracker.muffleBand = resolveMuffleBandWithHysteresis(
            walls,
            OCCLUSION_MUFFLE_BANDS.CLEAR
          );
          return;
        }
      }
    }

    if (dt > 0) {
      const alpha = 1 - Math.exp(-dt * OCCLUSION_SMOOTH_RATE);
      tracker.smoothedWallCount +=
        (tracker.cachedWallCount - tracker.smoothedWallCount) * alpha;
      if (Math.abs(tracker.cachedWallCount - tracker.smoothedWallCount) < 0.005) {
        tracker.smoothedWallCount = tracker.cachedWallCount;
      }
    } else {
      tracker.smoothedWallCount = tracker.cachedWallCount;
    }

    tracker.muffleBand = resolveMuffleBandWithHysteresis(
      tracker.smoothedWallCount,
      tracker.muffleBand
    );
  }

  _stopVoicesForEnemy(enemyId, { excludeCategory = null } = {}) {
    if (!enemyId) return;
    for (let i = 0; i < this._activeVoices.length; i += 1) {
      const v = this._activeVoices[i];
      if (!v.active || v.enemyId !== enemyId) continue;
      if (excludeCategory && v.category === excludeCategory) continue;
      const cueKey = v.cueKey;
      v.active = false;
      v.enemyId = null;

      // Only silence the underlying pooled player if no other active voice shares cueKey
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
            // Ignore pause errors on pooled player.
          }
        }
      }
    }
  }

  _acquireVoiceSlot(category, cueKey, gain, durationMs, nowMs, enemyId = null) {
    const meta = CATEGORY_META[category];
    if (!meta) return false;

    let freeIdx = -1;
    let bucketCount = 0;
    let activeTotal = 0;
    let bucketEvictIdx = -1;
    let bucketLowestScore = Infinity;
    let globalEvictIdx = -1;
    let globalLowestScore = Infinity;

    for (let i = 0; i < this._activeVoices.length; i += 1) {
      const v = this._activeVoices[i];
      if (v.active && nowMs >= v.expiresAtMs) {
        v.active = false;
        v.enemyId = null;
      }
      if (!v.active) {
        if (freeIdx === -1) freeIdx = i;
        continue;
      }
      activeTotal += 1;
      const score = v.priority * 10 + v.gain;
      if (v.bucket === meta.bucket) {
        bucketCount += 1;
        if (score < bucketLowestScore) {
          bucketLowestScore = score;
          bucketEvictIdx = i;
        }
      }
      if (score < globalLowestScore) {
        globalLowestScore = score;
        globalEvictIdx = i;
      }
    }

    const incomingScore = meta.priority * 10 + gain;
    let targetIdx = -1;

    if (bucketCount >= meta.bucketLimit) {
      if (bucketEvictIdx === -1 || incomingScore <= bucketLowestScore) {
        return false;
      }
      targetIdx = bucketEvictIdx;
    } else if (activeTotal >= MAX_ACTIVE_VOICES) {
      if (globalEvictIdx === -1 || incomingScore <= globalLowestScore) {
        return false;
      }
      targetIdx = globalEvictIdx;
    } else {
      targetIdx = freeIdx !== -1 ? freeIdx : 0;
    }

    const slot = this._activeVoices[targetIdx];
    slot.active = true;
    slot.enemyId = enemyId;
    slot.cueKey = cueKey;
    slot.category = category;
    slot.bucket = meta.bucket;
    slot.priority = meta.priority;
    slot.gain = gain;
    slot.expiresAtMs = nowMs + durationMs;
    return true;
  }

  _emitSubtitle(id, text, priority, nowMs, cooldownMs = 2400) {
    if (!this._onSubtitle || !text) return;
    const lastMs = this._subtitleCooldowns[id] || -Infinity;
    if (nowMs - lastMs < cooldownMs) return;
    this._subtitleCooldowns[id] = nowMs;
    try {
      this._onSubtitle({
        id,
        text,
        category: 'enemy',
        priority,
      });
    } catch {
      // Isolate subtitle consumer errors from audio pipeline.
    }
  }

  _triggerSpatialCue({
    category,
    enemyId = null,
    archetype,
    cueKind,
    worldPos,
    listenerPos,
    maze,
    tracker = null,
    maxDistance = 20,
    refDistance = 2.0,
    rolloff = 1.3,
    wallAttBase = 0.45,
    minOcclusionGain = 0.08,
    gainScale = 1,
    durationMs = 360,
    nowMs = nowMonotonicMs(),
    subtitleId = null,
    subtitleText = null,
    subtitlePriority = 5,
    subtitleCooldownMs = 2400,
    allowSubtitleWithoutSound = false,
  }) {
    if (this._disposed || this._backgrounded || this._paused) {
      return false;
    }

    const resolvedTracker =
      tracker || (enemyId ? this._enemyTrackers.get(enemyId) || null : null);
    const spatial = computeSpatialWallAttenuation(listenerPos, worldPos, {
      maxDistance,
      refDistance,
      rolloff,
      wallAttBase,
      minOcclusionGain,
      maze,
      smoothedWallCount: resolvedTracker?.occInitialized
        ? resolvedTracker.smoothedWallCount
        : null,
      muffleBand: resolvedTracker?.occInitialized
        ? resolvedTracker.muffleBand
        : null,
      out: this._spatialScratch,
    });

    const spatialGain = spatial.gain;

    if (subtitleText && subtitleId && (spatialGain > 0 || allowSubtitleWithoutSound)) {
      this._emitSubtitle(
        subtitleId,
        subtitleText,
        subtitlePriority,
        nowMs,
        subtitleCooldownMs
      );
    }

    if (spatialGain <= MIN_AUDIBLE_GAIN) {
      return false;
    }

    const masterGain = this._computeMasterGain();
    if (masterGain <= MIN_AUDIBLE_GAIN) {
      return false;
    }

    const finalGain = clampUnit(masterGain * spatialGain * gainScale, 0);
    if (finalGain <= MIN_AUDIBLE_GAIN) {
      return false;
    }

    const muffleBand = spatial.muffleBand;
    const cueKey = `${archetype}:${cueKind}:b${muffleBand}`;
    if (
      !this._acquireVoiceSlot(
        category,
        cueKey,
        finalGain,
        durationMs,
        nowMs,
        enemyId
      )
    ) {
      return false;
    }

    if (
      Platform.OS === 'web' &&
      this._playWebSynth(archetype, cueKind, finalGain, spatial.lowpassCutoff)
    ) {
      return true;
    }

    if (typeof createAudioPlayer !== 'function') {
      return false;
    }

    this._ensureAudioModeConfigured();
    const player = this._getOrCreatePlayer(cueKey, archetype, cueKind, muffleBand);
    if (!player) return false;

    const token = (this._playTokens[cueKey] = (this._playTokens[cueKey] || 0) + 1);
    const startPlayback = () => {
      if (
        this._disposed ||
        this._backgrounded ||
        this._paused ||
        this._playTokens[cueKey] !== token
      ) {
        return;
      }
      try {
        player.muted = Boolean(this._muted);
        player.volume = finalGain;
        player.play?.();
      } catch {
        // Isolate native audio playback errors from simulation loop.
      }
    };

    try {
      player.pause?.();
    } catch {
      // Ignore pause errors.
    }

    try {
      if (typeof player.seekTo === 'function') {
        const res = player.seekTo(0);
        if (res && typeof res.then === 'function') {
          res.then(startPlayback).catch(startPlayback);
          return true;
        }
      }
    } catch {
      // Ignore seek errors.
    }

    startPlayback();
    return true;
  }

  _stepFootstepsForEnemy(enemy, tracker, dt, listenerPos, maze, nowMs, distToListener) {
    const type = normalizeArchetype(enemy.type);
    const state = enemy.state;
    const isMoving = Boolean(enemy.isMovingThisFrame);
    const isWalkingState =
      state === 'patrol' || state === 'investigate' || state === 'chase';

    if (
      !isMoving ||
      !isWalkingState ||
      enemy.isStunned ||
      (enemy.stunTimer || 0) > 0 ||
      state === 'incapacitated' ||
      (typeof enemy.isIncapacitated === 'function' && enemy.isIncapacitated())
    ) {
      tracker.stepTimer = 0;
      return;
    }

    const periods = STEP_PERIODS[type] || STEP_PERIODS.wraith;
    const basePeriod =
      state === 'chase'
        ? periods.chase
        : state === 'investigate'
          ? periods.investigate
          : periods.patrol;
    const speedMult = clamp(
      Number(enemy._effectiveSpeedMultiplier ?? enemy.speedMultiplier) || 1,
      0.1,
      2.0
    );
    const effectivePeriod = basePeriod / speedMult;

    tracker.stepTimer += dt;
    if (tracker.stepTimer < effectivePeriod) {
      return;
    }
    tracker.stepTimer = tracker.stepTimer % effectivePeriod;

    const isChasing = state === 'chase';
    const maxDist = isChasing ? 24 : 18;
    if (distToListener > maxDist) {
      return;
    }

    this._triggerSpatialCue({
      category: ENEMY_AUDIO_CATEGORIES.FOOTSTEP,
      enemyId: enemy.id,
      archetype: type,
      cueKind: isChasing ? 'footstep_chase' : 'footstep_patrol',
      worldPos: enemy.worldPos,
      listenerPos,
      maze,
      tracker,
      maxDistance: maxDist,
      refDistance: 1.8,
      rolloff: 1.25,
      wallAttBase: 0.62,
      minOcclusionGain: 0.16,
      gainScale: isChasing ? 0.56 : 0.42,
      durationMs: type === 'revenant' ? 240 : type === 'phantom' ? 140 : 190,
      nowMs,
      subtitleId: distToListener <= 9.5 ? `enemy:${type}:footstep` : null,
      subtitleText:
        distToListener <= 9.5
          ? `${formatArchetypeLabel(type)} footsteps nearby`
          : null,
      subtitlePriority: 3,
      subtitleCooldownMs: 4200,
    });
  }

  _stepAmbientVocalsAndBreath(enemy, tracker, dt, listenerPos, maze, nowMs, distToListener) {
    const type = normalizeArchetype(enemy.type);
    const state = enemy.state;
    const isCombat = state === 'chase' || state === 'attack';

    if (
      distToListener <= 20 &&
      (state === 'investigate' || state === 'search' || state === 'chase' || state === 'attack')
    ) {
      const vocalMult = isCombat ? 0.55 : 1.1;
      const vocalElapsed = nowMs - tracker.lastVocalMs;
      if (vocalElapsed >= ENEMY_AUDIO_LIMITS.vocalCooldownMs * vocalMult) {
        const vocalProb =
          (isCombat ? 0.05 : 0.025) *
          Math.max(0.2, 1 - distToListener / 20) *
          clamp(dt * 60, 0.2, 2.5);
        if (Math.random() < vocalProb) {
          const triggered = this._triggerSpatialCue({
            category: ENEMY_AUDIO_CATEGORIES.VOCAL,
            enemyId: enemy.id,
            archetype: type,
            cueKind: 'vocal',
            worldPos: enemy.worldPos,
            listenerPos,
            maze,
            tracker,
            maxDistance: 20,
            refDistance: 2.0,
            rolloff: 1.35,
            gainScale: isCombat ? 0.58 : 0.44,
            durationMs: 520,
            nowMs,
            subtitleId: `enemy:${type}:vocal`,
            subtitleText:
              type === 'revenant'
                ? 'Revenant guttural roar'
                : type === 'phantom'
                  ? 'Phantom raspy snarl'
                  : 'Wraith hollow whisper',
            subtitlePriority: isCombat ? 6 : 5,
            subtitleCooldownMs: 4500,
          });
          if (triggered) {
            tracker.lastVocalMs = nowMs;
            return;
          }
        }
      }
    }

    if (
      distToListener <= 16 &&
      (state === 'patrol' || state === 'investigate' || state === 'search' || state === 'chase')
    ) {
      const breathMult = state === 'chase' ? 0.65 : 1.35;
      if (
        nowMs - tracker.lastVocalMs >= 2000 &&
        nowMs - tracker.lastBreathMs >=
          ENEMY_AUDIO_LIMITS.breathCooldownMs * breathMult
      ) {
        const played = this._triggerSpatialCue({
          category: ENEMY_AUDIO_CATEGORIES.BREATH,
          enemyId: enemy.id,
          archetype: type,
          cueKind: 'breath',
          worldPos: enemy.worldPos,
          listenerPos,
          maze,
          tracker,
          maxDistance: 16,
          refDistance: 1.8,
          rolloff: 1.4,
          gainScale: isCombat ? 0.34 : 0.24,
          durationMs: 560,
          nowMs,
        });
        if (played) {
          tracker.lastBreathMs = nowMs;
        }
      }
    }
  }

  /**
   * Advances enemy audio state tracking, cached/smoothed wall occlusion,
   * footsteps, alerts, vocals, stuns, stun recovery, attack impacts, and
   * incapacitation awakening recoveries for the current simulation step.
   */
  stepEnemiesFrame(frame = {}) {
    if (this._disposed || this._backgrounded || this._paused) {
      return;
    }

    const dt = Number.isFinite(frame.dt) && frame.dt > 0 ? Math.min(frame.dt, 0.1) : 0;
    const nowMs = Number.isFinite(frame.nowMs) ? frame.nowMs : nowMonotonicMs();
    const listenerPos = frame.listenerPos || null;
    const maze = frame.maze || null;
    const enemies = Array.isArray(frame.enemies) ? frame.enemies : null;
    const attackHits = Array.isArray(frame.attackHits) ? frame.attackHits : null;
    const recoveredEnemies = Array.isArray(frame.recoveredEnemies)
      ? frame.recoveredEnemies
      : null;

    if (!enemies || enemies.length === 0) {
      if (this._enemyTrackers.size > 0) {
        for (const id of this._enemyTrackers.keys()) {
          this._stopVoicesForEnemy(id);
        }
        this._enemyTrackers.clear();
      }
      return;
    }

    const activeIds = this._activeEnemyIdsScratch;
    activeIds.clear();

    // Populate pre-allocated scratch arrays and insertion-sort nearest-to-listener first
    const sortedEnemies = this._sortedEnemiesScratch;
    const sortedDistSq = this._sortedDistSqScratch;
    sortedEnemies.length = 0;
    sortedDistSq.length = 0;

    const lx = Number(listenerPos?.x) || 0;
    const lz = Number(listenerPos?.z) || 0;

    for (let i = 0; i < enemies.length; i += 1) {
      const enemy = enemies[i];
      if (!enemy || enemy.isDisposed || !enemy.id) continue;
      activeIds.add(enemy.id);
      const ex = Number(enemy.worldPos?.x) || 0;
      const ez = Number(enemy.worldPos?.z) || 0;
      const dx = ex - lx;
      const dz = ez - lz;
      const distSq = dx * dx + dz * dz;

      let insertIdx = sortedEnemies.length;
      sortedEnemies.push(enemy);
      sortedDistSq.push(distSq);
      while (insertIdx > 0 && sortedDistSq[insertIdx - 1] > distSq) {
        sortedEnemies[insertIdx] = sortedEnemies[insertIdx - 1];
        sortedDistSq[insertIdx] = sortedDistSq[insertIdx - 1];
        insertIdx -= 1;
      }
      sortedEnemies[insertIdx] = enemy;
      sortedDistSq[insertIdx] = distSq;
    }

    // Prune stale / removed / disposed enemy trackers and silence their voices first
    for (const id of this._enemyTrackers.keys()) {
      if (!activeIds.has(id)) {
        this._stopVoicesForEnemy(id);
        this._enemyTrackers.delete(id);
      }
    }

    for (let i = 0; i < sortedEnemies.length; i += 1) {
      const enemy = sortedEnemies[i];
      const distToListener = Math.sqrt(sortedDistSq[i]);
      const type = normalizeArchetype(enemy.type);
      const label = formatArchetypeLabel(type);
      const isStunned = Boolean(enemy.isStunned || (enemy.stunTimer || 0) > 0);
      const stunEventId = Number(enemy._lastStunEventId) || 0;
      const isIncap = Boolean(
        enemy.state === 'incapacitated' ||
          (typeof enemy.isIncapacitated === 'function' && enemy.isIncapacitated())
      );

      let tracker = this._enemyTrackers.get(enemy.id);
      if (!tracker) {
        tracker = createEnemyTracker(enemy.state, stunEventId, isStunned, isIncap);
        this._updateEnemyOcclusion(tracker, enemy, listenerPos, maze, 0, nowMs);
        this._enemyTrackers.set(enemy.id, tracker);
        continue;
      }

      // Advance cached & temporally smoothed wall occlusion (throttled per enemy)
      this._updateEnemyOcclusion(tracker, enemy, listenerPos, maze, dt, nowMs);

      // 1. Incapacitation state & awakening recovery transition (deduplicated)
      if (isIncap) {
        if (!tracker.wasIncapacitated) {
          this._stopVoicesForEnemy(enemy.id, {
            excludeCategory: ENEMY_AUDIO_CATEGORIES.INCAPACITATED,
          });
        }
        tracker.wasIncapacitated = true;
        tracker.wasStunned = false;
        tracker.lastState = enemy.state;
        tracker.stepTimer = 0;
        continue;
      }

      if (tracker.wasIncapacitated && !isIncap) {
        tracker.wasIncapacitated = false;
        tracker.lastState = enemy.state;
        if (nowMs - tracker.lastIncapRecoveryMs >= 350) {
          tracker.lastIncapRecoveryMs = nowMs;
          this._triggerSpatialCue({
            category: ENEMY_AUDIO_CATEGORIES.INCAP_RECOVERY,
            enemyId: enemy.id,
            archetype: type,
            cueKind: 'incap_recovery',
            worldPos: enemy.worldPos,
            listenerPos,
            maze,
            tracker,
            maxDistance: 28,
            refDistance: 2.0,
            rolloff: 1.3,
            gainScale: 0.78,
            durationMs: 650,
            nowMs,
            subtitleId: `enemy:${type}:wake`,
            subtitleText: `${label} has awakened!`,
            subtitlePriority: 9,
            subtitleCooldownMs: 1200,
            allowSubtitleWithoutSound: true,
          });
        }
      }

      // 2. Stun start / re-stun (monotonic _lastStunEventId) and stun recovery
      const stunTriggered =
        (isStunned && !tracker.wasStunned) ||
        (stunEventId > 0 && stunEventId !== tracker.lastStunEventId);
      if (stunTriggered) {
        tracker.lastStunEventId = stunEventId;
        if (nowMs - tracker.lastStunMs >= ENEMY_AUDIO_LIMITS.stunCooldownMs) {
          tracker.lastStunMs = nowMs;
          this._stopVoicesForEnemy(enemy.id, {
            excludeCategory: ENEMY_AUDIO_CATEGORIES.STUN,
          });
          this._triggerSpatialCue({
            category: ENEMY_AUDIO_CATEGORIES.STUN,
            enemyId: enemy.id,
            archetype: type,
            cueKind: 'stun',
            worldPos: enemy.worldPos,
            listenerPos,
            maze,
            tracker,
            maxDistance: 28,
            refDistance: 2.0,
            rolloff: 1.3,
            gainScale: 0.72,
            durationMs: type === 'revenant' ? 540 : type === 'phantom' ? 360 : 440,
            nowMs,
            subtitleId: `enemy:${type}:stun`,
            subtitleText: `${label} stunned by Echo Pulse!`,
            subtitlePriority: 9,
            subtitleCooldownMs: 900,
            allowSubtitleWithoutSound: true,
          });
        }
      } else if (!isStunned && tracker.wasStunned) {
        if (
          nowMs - tracker.lastStunRecoveryMs >= ENEMY_AUDIO_LIMITS.stunCooldownMs &&
          nowMs - tracker.lastStunMs >= 120
        ) {
          tracker.lastStunRecoveryMs = nowMs;
          this._triggerSpatialCue({
            category: ENEMY_AUDIO_CATEGORIES.STUN_RECOVERY,
            enemyId: enemy.id,
            archetype: type,
            cueKind: 'stun_recovery',
            worldPos: enemy.worldPos,
            listenerPos,
            maze,
            tracker,
            maxDistance: 24,
            refDistance: 2.0,
            rolloff: 1.3,
            gainScale: 0.58,
            durationMs: type === 'revenant' ? 560 : type === 'phantom' ? 320 : 400,
            nowMs,
            subtitleId: `enemy:${type}:stun_recovery`,
            subtitleText: `${label} recovers from stun`,
            subtitlePriority: 6,
            subtitleCooldownMs: 1800,
          });
        }
        // Sync restored pre-stun state so returning from stun doesn't replay a duplicate alert
        tracker.lastState = enemy.state;
      }
      tracker.wasStunned = isStunned;

      if (isStunned) {
        tracker.lastState = enemy.state;
        tracker.stepTimer = 0;
        continue;
      }

      // 3. State transitions (Patrol/Idle -> Investigate, -> Chase, -> Attack)
      if (enemy.state !== tracker.lastState) {
        if (
          enemy.state === 'chase' &&
          tracker.lastState !== 'attack' &&
          nowMs - tracker.lastChaseAlertMs >= ENEMY_AUDIO_LIMITS.chaseAlertCooldownMs
        ) {
          tracker.lastChaseAlertMs = nowMs;
          this._triggerSpatialCue({
            category: ENEMY_AUDIO_CATEGORIES.ALERT_CHASE,
            enemyId: enemy.id,
            archetype: type,
            cueKind: 'alert_chase',
            worldPos: enemy.worldPos,
            listenerPos,
            maze,
            tracker,
            maxDistance: 24,
            gainScale: 0.78,
            durationMs: 460,
            nowMs,
            subtitleId: `enemy:${type}:chase`,
            subtitleText:
              type === 'revenant'
                ? 'Revenant charges!'
                : type === 'phantom'
                  ? 'Phantom locks onto you!'
                  : 'Wraith spots you!',
            subtitlePriority: 8,
            subtitleCooldownMs: 2200,
          });
        } else if (
          enemy.state === 'investigate' &&
          (tracker.lastState === 'patrol' || tracker.lastState === 'idle') &&
          nowMs - tracker.lastInvestigateAlertMs >=
            ENEMY_AUDIO_LIMITS.investigateAlertCooldownMs
        ) {
          tracker.lastInvestigateAlertMs = nowMs;
          this._triggerSpatialCue({
            category: ENEMY_AUDIO_CATEGORIES.ALERT_INVESTIGATE,
            enemyId: enemy.id,
            archetype: type,
            cueKind: 'alert_investigate',
            worldPos: enemy.worldPos,
            listenerPos,
            maze,
            tracker,
            maxDistance: 18,
            gainScale: 0.56,
            durationMs: 320,
            nowMs,
            subtitleId: `enemy:${type}:investigate`,
            subtitleText: `${label} investigates a disturbance`,
            subtitlePriority: 6,
            subtitleCooldownMs: 2600,
          });
        } else if (
          enemy.state === 'attack' &&
          nowMs - tracker.lastAttackWindupMs >=
            ENEMY_AUDIO_LIMITS.attackWindupCooldownMs
        ) {
          tracker.lastAttackWindupMs = nowMs;
          this._triggerSpatialCue({
            category: ENEMY_AUDIO_CATEGORIES.ATTACK_WINDUP,
            enemyId: enemy.id,
            archetype: type,
            cueKind: 'attack_windup',
            worldPos: enemy.worldPos,
            listenerPos,
            maze,
            tracker,
            maxDistance: 16,
            gainScale: 0.72,
            durationMs: 360,
            nowMs,
            subtitleId: `enemy:${type}:attack`,
            subtitleText: `${label} prepares an attack!`,
            subtitlePriority: 8,
            subtitleCooldownMs: 1200,
          });
        }
        tracker.lastState = enemy.state;
      }

      // 4. Speed-scaled locomotion footsteps & ambient vocals/breath
      this._stepFootstepsForEnemy(
        enemy,
        tracker,
        dt,
        listenerPos,
        maze,
        nowMs,
        distToListener
      );
      this._stepAmbientVocalsAndBreath(
        enemy,
        tracker,
        dt,
        listenerPos,
        maze,
        nowMs,
        distToListener
      );
    }

    sortedEnemies.length = 0;
    sortedDistSq.length = 0;

    // 5. Discrete melee attack hits
    if (attackHits && attackHits.length > 0) {
      for (let i = 0; i < attackHits.length; i += 1) {
        const hit = attackHits[i];
        if (!hit) continue;
        const type = normalizeArchetype(hit.enemyType);
        const label = formatArchetypeLabel(type);
        const targetEnemy = findEnemyById(enemies, hit.enemyId);
        const tracker = hit.enemyId ? this._enemyTrackers.get(hit.enemyId) || null : null;
        this._triggerSpatialCue({
          category: ENEMY_AUDIO_CATEGORIES.ATTACK_HIT,
          enemyId: hit.enemyId ?? null,
          archetype: type,
          cueKind: 'attack_hit',
          worldPos: targetEnemy?.worldPos || hit.position || listenerPos,
          listenerPos,
          maze,
          tracker,
          maxDistance: 16,
          gainScale: 0.88,
          durationMs: 380,
          nowMs,
          subtitleId: `enemy:${type}:hit`,
          subtitleText: `${label} strikes!`,
          subtitlePriority: 10,
          subtitleCooldownMs: 650,
          allowSubtitleWithoutSound: true,
        });
      }
    }

    // 6. Discrete incapacitation awakening recovery cues (deduplicated against state transition)
    if (recoveredEnemies && recoveredEnemies.length > 0) {
      for (let i = 0; i < recoveredEnemies.length; i += 1) {
        const rec = recoveredEnemies[i];
        if (!rec) continue;
        const type = normalizeArchetype(rec.enemyType ?? rec.type);
        const label = formatArchetypeLabel(type);
        const id = rec.enemyId ?? rec.id ?? null;
        const tracker = id ? this._enemyTrackers.get(id) || null : null;
        if (tracker && nowMs - tracker.lastIncapRecoveryMs < 350) {
          continue;
        }
        if (tracker) {
          tracker.lastIncapRecoveryMs = nowMs;
          tracker.wasIncapacitated = false;
        }
        const targetEnemy = findEnemyById(enemies, id);
        this._triggerSpatialCue({
          category: ENEMY_AUDIO_CATEGORIES.INCAP_RECOVERY,
          enemyId: id,
          archetype: type,
          cueKind: 'incap_recovery',
          worldPos: targetEnemy?.worldPos || rec.worldPos || listenerPos,
          listenerPos,
          maze,
          tracker,
          maxDistance: 28,
          refDistance: 2.0,
          rolloff: 1.3,
          gainScale: 0.78,
          durationMs: 650,
          nowMs,
          subtitleId: `enemy:${type}:wake`,
          subtitleText: `${label} has awakened!`,
          subtitlePriority: 9,
          subtitleCooldownMs: 1200,
          allowSubtitleWithoutSound: true,
        });
      }
    }
  }

  /**
   * Handles discrete enemy audio events emitted outside the step loop
   * (flare incapacitation, hiding denial spotted stings, pause/reset/stop).
   */
  handleEnemyEvent(event = {}) {
    if (this._disposed || !event || typeof event !== 'object') {
      return false;
    }

    const action = event.action;
    if (action === 'stop') {
      this.stopAll({ immediate: event.immediate !== false });
      return true;
    }
    if (action === 'reset') {
      this.resetForMaze();
      return true;
    }

    if (this._backgrounded || this._paused || event.paused) {
      return false;
    }

    const nowMs = Number.isFinite(event.nowMs) ? event.nowMs : nowMonotonicMs();
    if (action === 'incapacitated') {
      const enemyId = event.enemyId ?? null;
      const tracker = enemyId ? this._enemyTrackers.get(enemyId) || null : null;
      if (tracker && nowMs - tracker.lastIncapMs < 350) {
        return false;
      }
      if (tracker) {
        tracker.lastIncapMs = nowMs;
        tracker.wasIncapacitated = true;
        tracker.wasStunned = false;
        tracker.lastState = 'incapacitated';
        tracker.stepTimer = 0;
      }
      if (enemyId) {
        this._stopVoicesForEnemy(enemyId);
      }
      const type = normalizeArchetype(event.enemyType);
      const label = formatArchetypeLabel(type);
      return this._triggerSpatialCue({
        category: ENEMY_AUDIO_CATEGORIES.INCAPACITATED,
        enemyId,
        archetype: type,
        cueKind: 'incapacitated',
        worldPos: event.worldPos || event.listenerPos,
        listenerPos: event.listenerPos || event.worldPos,
        maze: event.maze || null,
        tracker,
        maxDistance: 28,
        refDistance: 2.0,
        rolloff: 1.3,
        gainScale: 0.88,
        durationMs: 800,
        nowMs,
        subtitleId: `enemy:${type}:incap`,
        subtitleText: `${label} incapacitated!`,
        subtitlePriority: 10,
        subtitleCooldownMs: 900,
        allowSubtitleWithoutSound: true,
      });
    }

    if (action === 'hiding_denied') {
      if (nowMs - this._lastDenialMs < ENEMY_AUDIO_LIMITS.denialCooldownMs) {
        return false;
      }
      this._lastDenialMs = nowMs;
      const reason = String(event.reason || '');
      const inferredType = reason.startsWith('phantom')
        ? 'phantom'
        : reason.startsWith('revenant')
          ? 'revenant'
          : reason.startsWith('wraith')
            ? 'wraith'
            : normalizeArchetype(event.enemyType);
      const label = formatArchetypeLabel(inferredType);
      return this._triggerSpatialCue({
        category: ENEMY_AUDIO_CATEGORIES.HIDING_DENIED,
        enemyId: event.enemyId ?? null,
        archetype: inferredType,
        cueKind: 'hiding_denied',
        worldPos: event.worldPos || event.listenerPos,
        listenerPos: event.listenerPos || event.worldPos,
        maze: event.maze || null,
        maxDistance: 28,
        gainScale: 0.82,
        durationMs: 450,
        nowMs,
        subtitleId: `enemy:${inferredType}:denied`,
        subtitleText: `${label} spotted you — cannot hide!`,
        subtitlePriority: 9,
        subtitleCooldownMs: 1100,
        allowSubtitleWithoutSound: true,
      });
    }

    return false;
  }

  _silenceActivePlayers() {
    const keys = Object.keys(this._playTokens);
    for (let i = 0; i < keys.length; i += 1) {
      this._playTokens[keys[i]] = (this._playTokens[keys[i]] || 0) + 1;
    }
    for (let i = 0; i < this._activeVoices.length; i += 1) {
      this._activeVoices[i].active = false;
      this._activeVoices[i].enemyId = null;
    }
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
      for (let i = 0; i < this._activeVoices.length; i += 1) {
        this._activeVoices[i].active = false;
        this._activeVoices[i].enemyId = null;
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
    this._enemyTrackers.clear();
    this._activeEnemyIdsScratch.clear();
    this._sortedEnemiesScratch.length = 0;
    this._sortedDistSqScratch.length = 0;
    this._lastDenialMs = -Infinity;
    this._subtitleCooldowns = Object.create(null);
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
    this._enemyTrackers.clear();
    this._activeEnemyIdsScratch.clear();
    this._sortedEnemiesScratch.length = 0;
    this._sortedDistSqScratch.length = 0;
    this._dataUris = Object.create(null);
    this._rawSamplesCache = Object.create(null);
    this._subtitleCooldowns = Object.create(null);
    this._onSubtitle = null;
    try {
      this._webCtx?.close?.();
    } catch {
      // Ignore Web Audio close errors.
    }
    this._webCtx = null;
  }
}

export default EnemySfxController;
