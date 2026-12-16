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
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE } from '../world/worldCoords';

const SAMPLE_RATE = 22050;
const MIN_AUDIBLE_GAIN = 0.002;
const MAX_CACHED_PLAYERS = 24;
const MAX_ACTIVE_VOICES = 6;
const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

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

function encodeMonoWavDataUri(samples) {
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
    const dur = isStun ? 0.44 : 0.36;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      if (isStun) {
        const shatter =
          (Math.sin(2 * Math.PI * (type === 'phantom' ? 1640 : 920) * t) *
            0.34 +
            sawOsc(sweepPhase(type === 'revenant' ? 180 : 360, 75, t, dur)) *
              0.42 +
            deterministicNoise(i, 251) * 0.38) *
          expEnv(t, 0.003, 7.8) *
          (0.65 + 0.35 * Math.sin(2 * Math.PI * 28 * t));
        samples[i] = shatter;
      } else {
        const rise =
          sawOsc(
            sweepPhase(
              type === 'revenant' ? 58 : 140,
              type === 'phantom' ? 460 : 230,
              t,
              dur
            )
          ) *
          0.45 *
          expEnv(t, 0.03, 6.2);
        const grit = deterministicNoise(i, 257) * 0.22 * expEnv(t, 0.02, 8);
        samples[i] = rise + grit;
      }
    }
    normalizePeak(samples, 0.88);
    return samples;
  }

  if (cueKind === 'incapacitated') {
    const dur = 0.72;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const sear =
        (Math.sin(sweepPhase(1420, 320, t, 0.28)) * 0.4 +
          deterministicNoise(i, 263) * 0.42) *
        expEnv(t, 0.003, 11);
      const tDrop = Math.max(0, t - 0.14);
      const collapse =
        t > 0.14
          ? (Math.sin(
              sweepPhase(type === 'revenant' ? 92 : 165, 28, tDrop, 0.46)
            ) *
              0.68 +
              sawOsc(
                sweepPhase(type === 'phantom' ? 320 : 120, 44, tDrop, 0.5)
              ) *
                0.35) *
            expEnv(tDrop, 0.01, 4.5)
          : 0;
      samples[i] = sear + collapse;
    }
    normalizePeak(samples, 0.92);
    return samples;
  }

  if (cueKind === 'incap_recovery') {
    const dur = 0.68;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const surge =
        (sawOsc(
          sweepPhase(
            type === 'revenant' ? 54 : 110,
            type === 'phantom' ? 520 : 210,
            t,
            dur
          )
        ) *
          0.52 +
          Math.sin(sweepPhase(85, 195, t, dur)) * 0.34 +
          deterministicNoise(i, 269) * 0.26) *
        expEnv(t, 0.08, 3.8);
      samples[i] = surge;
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
 * Counts 2D wall cells crossed between listener (lx, lz) and sound source (sx, sz)
 * using uniform DDA grid sampling along the horizontal segment.
 */
function countOccludingWalls(lx, lz, sx, sz, maze) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0) return 0;
  const dx = sx - lx;
  const dz = sz - lz;
  const dist = Math.hypot(dx, dz);
  if (dist <= CELL_SIZE * 0.5) return 0;

  const halfW = ((maze.cols || grid[0]?.length || 0) * CELL_SIZE) * 0.5;
  const halfH = ((maze.rows || grid.length) * CELL_SIZE) * 0.5;
  const steps = Math.min(28, Math.max(2, Math.ceil(dist / (CELL_SIZE * 0.45))));

  let lastRow = -1;
  let lastCol = -1;
  let wallCount = 0;

  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const wx = lx + dx * t;
    const wz = lz + dz * t;
    const col = Math.floor((wx + halfW) / CELL_SIZE);
    const row = Math.floor((wz + halfH) / CELL_SIZE);
    if (row === lastRow && col === lastCol) continue;
    lastRow = row;
    lastCol = col;
    if (
      row >= 0 &&
      row < grid.length &&
      col >= 0 &&
      col < (grid[row]?.length || 0) &&
      grid[row][col] === CELL_TYPES.WALL
    ) {
      wallCount += 1;
      if (wallCount >= 4) break;
    }
  }
  return wallCount;
}

function computeDistanceAndOcclusionGain(listenerPos, sourcePos, maxDistance, maze) {
  if (!listenerPos || !sourcePos) {
    return { gain: 0.6, distance: 0 };
  }
  const dx = (Number(sourcePos.x) || 0) - (Number(listenerPos.x) || 0);
  const dy = (Number(sourcePos.y) || 0) - (Number(listenerPos.y) || 0);
  const dz = (Number(sourcePos.z) || 0) - (Number(listenerPos.z) || 0);
  const dist = Math.hypot(dx, dy * 0.65, dz);
  if (dist > maxDistance) {
    return { gain: 0, distance: dist };
  }

  const refDistance = 2.2;
  const rolloff = 1.25;
  const rawAtten =
    dist <= refDistance
      ? 1
      : 1 / (1 + (rolloff * (dist - refDistance)) / refDistance);
  const tailFade =
    dist > maxDistance * 0.72
      ? clampUnit(1 - (dist - maxDistance * 0.72) / (maxDistance * 0.28), 0)
      : 1;
  const wallCount = countOccludingWalls(
    listenerPos.x || 0,
    listenerPos.z || 0,
    sourcePos.x || 0,
    sourcePos.z || 0,
    maze
  );
  const occlusionScale = wallCount > 0 ? Math.pow(0.68, wallCount) : 1;

  return {
    gain: clampUnit(rawAtten * tailFade * occlusionScale, 0),
    distance: dist,
  };
}

function createEnemyTracker(initialState = 'patrol', stunEventId = 0, isStunned = false, isIncap = false) {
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
    lastVocalMs: -Infinity,
    lastBreathMs: -Infinity,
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
    this._onSubtitle =
      typeof callbacks?.onSubtitle === 'function' ? callbacks.onSubtitle : null;

    this._dataUris = Object.create(null);
    this._playerPool = new Map();
    this._playTokens = Object.create(null);
    this._enemyTrackers = new Map();
    this._activeEnemyIdsScratch = new Set();
    this._lastDenialMs = -Infinity;
    this._subtitleCooldowns = Object.create(null);
    this._webCtx = null;

    // Pre-allocated active-voice slots to enforce concurrency caps without allocations
    this._activeVoices = [];
    for (let i = 0; i < MAX_ACTIVE_VOICES; i += 1) {
      this._activeVoices.push({
        active: false,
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

  setVolumeSettings({ master, effects, muted } = {}) {
    if (typeof master === 'number' && Number.isFinite(master)) {
      this._masterVolume = clampUnit(master, this._masterVolume);
    }
    if (typeof effects === 'number' && Number.isFinite(effects)) {
      this._effectsVolume = clampUnit(effects, this._effectsVolume);
    }
    if (typeof muted === 'boolean') {
      this._muted = muted;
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

  _getDataUri(archetype, cueKind) {
    const key = `${archetype}:${cueKind}`;
    if (this._dataUris[key]) {
      return this._dataUris[key];
    }
    const samples = synthesizeEnemyCueSamples(archetype, cueKind);
    const uri = encodeMonoWavDataUri(samples);
    this._dataUris[key] = uri;
    return uri;
  }

  _playWebSynth(archetype, cueKind, gain) {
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
      const samples = synthesizeEnemyCueSamples(archetype, cueKind);
      const audioBuffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
      audioBuffer.getChannelData(0).set(samples);
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      const gainNode = ctx.createGain();
      gainNode.gain.value = clampUnit(gain, 0);
      source.connect(gainNode);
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

  _getOrCreatePlayer(cueKey, archetype, cueKind) {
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
      const uri = this._getDataUri(archetype, cueKind);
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

  _acquireVoiceSlot(category, cueKey, gain, durationMs, nowMs) {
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
    archetype,
    cueKind,
    worldPos,
    listenerPos,
    maze,
    maxDistance = 20,
    gainScale = 1,
    durationMs = 360,
    nowMs = Date.now(),
    subtitleId = null,
    subtitleText = null,
    subtitlePriority = 5,
    subtitleCooldownMs = 2400,
    allowSubtitleWithoutSound = false,
  }) {
    if (this._disposed || this._backgrounded || this._paused) {
      return false;
    }

    const { gain: spatialGain } = computeDistanceAndOcclusionGain(
      listenerPos,
      worldPos,
      maxDistance,
      maze
    );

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

    const cueKey = `${archetype}:${cueKind}`;
    if (!this._acquireVoiceSlot(category, cueKey, finalGain, durationMs, nowMs)) {
      return false;
    }

    if (Platform.OS === 'web' && this._playWebSynth(archetype, cueKind, finalGain)) {
      return true;
    }

    if (typeof createAudioPlayer !== 'function') {
      return false;
    }

    this._ensureAudioModeConfigured();
    const player = this._getOrCreatePlayer(cueKey, archetype, cueKind);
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

  _stepFootstepsForEnemy(enemy, tracker, dt, listenerPos, maze, nowMs) {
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
    const { distance } = computeDistanceAndOcclusionGain(
      listenerPos,
      enemy.worldPos,
      maxDist,
      maze
    );

    this._triggerSpatialCue({
      category: ENEMY_AUDIO_CATEGORIES.FOOTSTEP,
      archetype: type,
      cueKind: isChasing ? 'footstep_chase' : 'footstep_patrol',
      worldPos: enemy.worldPos,
      listenerPos,
      maze,
      maxDistance: maxDist,
      gainScale: isChasing ? 0.56 : 0.42,
      durationMs: type === 'revenant' ? 240 : type === 'phantom' ? 140 : 190,
      nowMs,
      subtitleId: distance <= 9.5 ? `enemy:${type}:footstep` : null,
      subtitleText:
        distance <= 9.5
          ? `${formatArchetypeLabel(type)} footsteps nearby`
          : null,
      subtitlePriority: 3,
      subtitleCooldownMs: 4200,
    });
  }

  _stepAmbientVocalsAndBreath(enemy, tracker, dt, listenerPos, maze, nowMs) {
    const type = normalizeArchetype(enemy.type);
    const state = enemy.state;
    const isCombat = state === 'chase' || state === 'attack';

    const vocalMult = isCombat ? 0.55 : 1.1;
    const vocalElapsed = nowMs - tracker.lastVocalMs;
    if (vocalElapsed >= ENEMY_AUDIO_LIMITS.vocalCooldownMs * vocalMult) {
      const vocalProb =
        (isCombat ? 0.05 : 0.025) * clamp(dt * 60, 0.2, 2.5);
      if (Math.random() < vocalProb) {
        const triggered = this._triggerSpatialCue({
          category: ENEMY_AUDIO_CATEGORIES.VOCAL,
          archetype: type,
          cueKind: 'vocal',
          worldPos: enemy.worldPos,
          listenerPos,
          maze,
          maxDistance: 20,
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

    const breathMult = state === 'chase' ? 0.65 : 1.35;
    if (
      nowMs - tracker.lastVocalMs >= 2000 &&
      nowMs - tracker.lastBreathMs >=
        ENEMY_AUDIO_LIMITS.breathCooldownMs * breathMult
    ) {
      const played = this._triggerSpatialCue({
        category: ENEMY_AUDIO_CATEGORIES.BREATH,
        archetype: type,
        cueKind: 'breath',
        worldPos: enemy.worldPos,
        listenerPos,
        maze,
        maxDistance: 16,
        gainScale: isCombat ? 0.34 : 0.24,
        durationMs: 560,
        nowMs,
      });
      if (played) {
        tracker.lastBreathMs = nowMs;
      }
    }
  }

  /**
   * Advances enemy audio state tracking, footsteps, alerts, vocals, stuns,
   * attack impacts, and awakening recoveries for the current simulation step.
   */
  stepEnemiesFrame(frame = {}) {
    if (this._disposed || this._backgrounded || this._paused) {
      return;
    }

    const dt = Number.isFinite(frame.dt) && frame.dt > 0 ? Math.min(frame.dt, 0.1) : 0;
    const nowMs = Number.isFinite(frame.nowMs) ? frame.nowMs : Date.now();
    const listenerPos = frame.listenerPos || null;
    const maze = frame.maze || null;
    const enemies = Array.isArray(frame.enemies) ? frame.enemies : null;
    const attackHits = Array.isArray(frame.attackHits) ? frame.attackHits : null;
    const recoveredEnemies = Array.isArray(frame.recoveredEnemies)
      ? frame.recoveredEnemies
      : null;

    if (!enemies || enemies.length === 0) {
      if (this._enemyTrackers.size > 0) {
        this._enemyTrackers.clear();
      }
      return;
    }

    const activeIds = this._activeEnemyIdsScratch;
    activeIds.clear();

    for (let i = 0; i < enemies.length; i += 1) {
      const enemy = enemies[i];
      if (!enemy || enemy.isDisposed || !enemy.id) continue;
      activeIds.add(enemy.id);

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
        this._enemyTrackers.set(enemy.id, tracker);
        continue;
      }

      // 1. Stun start & re-stun (monotonic _lastStunEventId) and recovery
      const stunTriggered =
        (isStunned && !tracker.wasStunned) ||
        (stunEventId > 0 && stunEventId !== tracker.lastStunEventId);
      if (stunTriggered) {
        tracker.lastStunEventId = stunEventId;
        if (nowMs - tracker.lastStunMs >= ENEMY_AUDIO_LIMITS.stunCooldownMs) {
          tracker.lastStunMs = nowMs;
          this._triggerSpatialCue({
            category: ENEMY_AUDIO_CATEGORIES.STUN,
            archetype: type,
            cueKind: 'stun',
            worldPos: enemy.worldPos,
            listenerPos,
            maze,
            maxDistance: 28,
            gainScale: 0.72,
            durationMs: 440,
            nowMs,
            subtitleId: `enemy:${type}:stun`,
            subtitleText: `${label} stunned by Echo Pulse!`,
            subtitlePriority: 9,
            subtitleCooldownMs: 900,
            allowSubtitleWithoutSound: true,
          });
        }
      } else if (!isStunned && tracker.wasStunned && !isIncap) {
        this._triggerSpatialCue({
          category: ENEMY_AUDIO_CATEGORIES.STUN_RECOVERY,
          archetype: type,
          cueKind: 'stun_recovery',
          worldPos: enemy.worldPos,
          listenerPos,
          maze,
          maxDistance: 24,
          gainScale: 0.56,
          durationMs: 380,
          nowMs,
          subtitleId: `enemy:${type}:stun_recovery`,
          subtitleText: `${label} recovers from stun`,
          subtitlePriority: 6,
          subtitleCooldownMs: 1800,
        });
      }
      tracker.wasStunned = isStunned;

      if (isIncap) {
        tracker.wasIncapacitated = true;
        tracker.lastState = enemy.state;
        tracker.stepTimer = 0;
        continue;
      }

      if (tracker.wasIncapacitated && !isIncap) {
        tracker.wasIncapacitated = false;
      }

      if (isStunned) {
        tracker.lastState = enemy.state;
        tracker.stepTimer = 0;
        continue;
      }

      // 2. State transitions (Patrol/Idle -> Investigate, -> Chase, -> Attack)
      if (enemy.state !== tracker.lastState) {
        if (
          enemy.state === 'chase' &&
          tracker.lastState !== 'attack' &&
          nowMs - tracker.lastChaseAlertMs >= ENEMY_AUDIO_LIMITS.chaseAlertCooldownMs
        ) {
          tracker.lastChaseAlertMs = nowMs;
          this._triggerSpatialCue({
            category: ENEMY_AUDIO_CATEGORIES.ALERT_CHASE,
            archetype: type,
            cueKind: 'alert_chase',
            worldPos: enemy.worldPos,
            listenerPos,
            maze,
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
            archetype: type,
            cueKind: 'alert_investigate',
            worldPos: enemy.worldPos,
            listenerPos,
            maze,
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
            archetype: type,
            cueKind: 'attack_windup',
            worldPos: enemy.worldPos,
            listenerPos,
            maze,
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

      // 3. Speed-scaled locomotion footsteps & ambient vocals/breath
      this._stepFootstepsForEnemy(enemy, tracker, dt, listenerPos, maze, nowMs);
      this._stepAmbientVocalsAndBreath(
        enemy,
        tracker,
        dt,
        listenerPos,
        maze,
        nowMs
      );
    }

    // Prune stale enemy trackers if an enemy was removed
    for (const id of this._enemyTrackers.keys()) {
      if (!activeIds.has(id)) {
        this._enemyTrackers.delete(id);
      }
    }

    // 4. Discrete melee attack hits
    if (attackHits && attackHits.length > 0) {
      for (let i = 0; i < attackHits.length; i += 1) {
        const hit = attackHits[i];
        if (!hit) continue;
        const type = normalizeArchetype(hit.enemyType);
        const label = formatArchetypeLabel(type);
        const targetEnemy =
          enemies.find((e) => e && e.id === hit.enemyId) || null;
        this._triggerSpatialCue({
          category: ENEMY_AUDIO_CATEGORIES.ATTACK_HIT,
          archetype: type,
          cueKind: 'attack_hit',
          worldPos: targetEnemy?.worldPos || listenerPos,
          listenerPos,
          maze,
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

    // 5. Discrete incapacitation awakening recovery cues
    if (recoveredEnemies && recoveredEnemies.length > 0) {
      for (let i = 0; i < recoveredEnemies.length; i += 1) {
        const rec = recoveredEnemies[i];
        if (!rec) continue;
        const type = normalizeArchetype(rec.enemyType ?? rec.type);
        const label = formatArchetypeLabel(type);
        const id = rec.enemyId ?? rec.id ?? null;
        const targetEnemy = enemies.find((e) => e && e.id === id) || null;
        this._triggerSpatialCue({
          category: ENEMY_AUDIO_CATEGORIES.INCAP_RECOVERY,
          archetype: type,
          cueKind: 'incap_recovery',
          worldPos: targetEnemy?.worldPos || listenerPos,
          listenerPos,
          maze,
          maxDistance: 28,
          gainScale: 0.78,
          durationMs: 680,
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

    const nowMs = Date.now();
    if (action === 'incapacitated') {
      const type = normalizeArchetype(event.enemyType);
      const label = formatArchetypeLabel(type);
      return this._triggerSpatialCue({
        category: ENEMY_AUDIO_CATEGORIES.INCAPACITATED,
        archetype: type,
        cueKind: 'incapacitated',
        worldPos: event.worldPos || event.listenerPos,
        listenerPos: event.listenerPos || event.worldPos,
        maze: event.maze || null,
        maxDistance: 28,
        gainScale: 0.88,
        durationMs: 720,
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
    this._dataUris = Object.create(null);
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
