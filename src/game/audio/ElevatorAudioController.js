/**
 * Procedural Elevator & Player Landing Vocal SFX Controller for THE ABYSS (Android / Expo).
 *
 * Offline-renders deterministic 22.05 kHz mono 16-bit PCM WAV data URIs matching
 * the web reference synthesis & formant vocal parameters (`audioSynthesis.js` and
 * `playerVocalSystem.js`) so native Android gameplay plays rich, layered elevator
 * acoustics via `expo-audio` with zero runtime CPU/WebGL contention.
 *
 * Cues:
 * - `start_elevator_descent`   (Starting Lift hydraulic rumble + airflow)
 * - `start_elevator_impact`    (Heavy cast-iron thud + damped shaft concrete echoes)
 * - `player_elevator_landing`  (Adult male mid-low chest-resonant landing vocal grunt)
 * - `extraction_doors_close`   (Pneumatic bi-parting steel door close + latch/lock)
 * - `extraction_lock_pause`    (Heavy crossbar mechanical lock engagement)
 * - `extraction_depart`        (Brake release + rising traction winch + departure chime)
 */

import { Platform } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AUDIO_DEFAULTS } from '../../theme/tokens';

const SAMPLE_RATE = 22050;
const TWO_PI = Math.PI * 2;
const MIN_AUDIBLE_GAIN = 0.0005;
const IMPACT_VOCAL_DELAY_MS = 60;
const PENDING_IMPACT_MAX_AGE_MS = 10000;
const CUE_COOLDOWN_MS = 180;
const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export const ELEVATOR_AUDIO_CUES = Object.freeze({
  START_ELEVATOR_DESCENT: 'start_elevator_descent',
  START_ELEVATOR_IMPACT: 'start_elevator_impact',
  PLAYER_ELEVATOR_LANDING: 'player_elevator_landing',
  EXTRACTION_DOORS_CLOSE: 'extraction_doors_close',
  EXTRACTION_LOCK_PAUSE: 'extraction_lock_pause',
  EXTRACTION_DEPART: 'extraction_depart',
});

export const ELEVATOR_SUBTITLE_MAP = Object.freeze({
  [ELEVATOR_AUDIO_CUES.START_ELEVATOR_IMPACT]: Object.freeze({
    id: 'elevator:impact',
    text: 'Elevator impacted',
    category: 'elevator',
    priority: 15,
  }),
  [ELEVATOR_AUDIO_CUES.PLAYER_ELEVATOR_LANDING]: Object.freeze({
    id: 'elevator:landing_vocal',
    text: 'Elevator landed',
    category: 'elevator',
    priority: 15,
  }),
  [ELEVATOR_AUDIO_CUES.EXTRACTION_DOORS_CLOSE]: Object.freeze({
    id: 'elevator:extraction_doors',
    text: 'Extraction doors closing',
    category: 'elevator',
    priority: 15,
  }),
  [ELEVATOR_AUDIO_CUES.EXTRACTION_LOCK_PAUSE]: Object.freeze({
    id: 'elevator:extraction_lock',
    text: 'Extraction lock engaged',
    category: 'elevator',
    priority: 15,
  }),
  [ELEVATOR_AUDIO_CUES.EXTRACTION_DEPART]: Object.freeze({
    id: 'elevator:extraction_depart',
    text: 'Extraction departing',
    category: 'elevator',
    priority: 15,
  }),
});

function clampUnit(value, fallback = 0) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function clampRange(value, min, max) {
  return value < min ? min : value > max ? max : value;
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
    const clamped = clampRange(samples[i], -1, 1);
    view.setInt16(offset, Math.round(clamped * 32767), true);
    offset += 2;
  }

  return `data:audio/wav;base64,${uint8ToBase64(new Uint8Array(buffer))}`;
}

function createNoiseTable(length, seedInit = 0x9e3779b9) {
  const out = new Float32Array(length);
  let state = seedInit >>> 0 || 1;
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = (state / 0xffffffff) * 2 - 1;
  }
  return out;
}

function triangleWave(phase) {
  const frac = phase - Math.floor(phase);
  return frac < 0.25
    ? frac * 4
    : frac < 0.75
      ? 2 - frac * 4
      : frac * 4 - 4;
}

function sawtoothWave(phase) {
  const frac = phase - Math.floor(phase);
  return 2 * frac - 1;
}

function squareWave(phase) {
  const frac = phase - Math.floor(phase);
  return frac < 0.5 ? 1 : -1;
}

function rampEnv(localT, totalDur, attackSec, releaseSec) {
  if (localT < 0 || localT >= totalDur) return 0;
  let env = 1;
  if (attackSec > 0 && localT < attackSec) {
    env = localT / attackSec;
  }
  if (releaseSec > 0 && localT > totalDur - releaseSec) {
    const rem = Math.max(0, totalDur - localT);
    env = Math.min(env, rem / releaseSec);
  }
  return clampRange(env, 0, 1);
}

/**
 * First-order lowpass smoothing helper over a Float32Array buffer.
 */
function applyOnePoleLowpass(buf, cutoffHz) {
  const rc = 1 / (TWO_PI * Math.max(20, cutoffHz));
  const dt = 1 / SAMPLE_RATE;
  const alpha = dt / (rc + dt);
  let prev = 0;
  for (let i = 0; i < buf.length; i += 1) {
    prev += alpha * (buf[i] - prev);
    buf[i] = prev;
  }
  return buf;
}

/**
 * Simple biquad bandpass filter in-place for crisp formant/shaft filtering.
 */
function applyBandpass(buf, centerHz, q = 1.5) {
  const w0 = (TWO_PI * clampRange(centerHz, 40, SAMPLE_RATE * 0.45)) / SAMPLE_RATE;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(0.25, q));
  const b0 = alpha;
  const b1 = 0;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW0;
  const a2 = 1 - alpha;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < buf.length; i += 1) {
    const x0 = buf[i];
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    buf[i] = y0;
  }
  return buf;
}

function addShaftDelayReflections(samples, echoes) {
  const sourceCopy = new Float32Array(samples);
  for (let e = 0; e < echoes.length; e += 1) {
    const { delaySec, gain, dampCutoffHz } = echoes[e];
    const offsetSamples = Math.round(delaySec * SAMPLE_RATE);
    if (offsetSamples <= 0 || offsetSamples >= samples.length) continue;
    let lp = 0;
    const rc = 1 / (TWO_PI * Math.max(80, dampCutoffHz || 1400));
    const dt = 1 / SAMPLE_RATE;
    const alpha = dt / (rc + dt);
    for (let i = 0; i + offsetSamples < samples.length; i += 1) {
      lp += alpha * (sourceCopy[i] - lp);
      samples[i + offsetSamples] += lp * gain;
    }
  }
}

function normalizeAndSoftClip(samples, ceiling = 0.9) {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.tanh(samples[i] * 1.15);
    samples[i] = v;
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
  }
  if (peak > ceiling && peak > 1e-5) {
    const scale = ceiling / peak;
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] *= scale;
    }
  }
  return samples;
}

function renderStartElevatorDescentPcm() {
  const dur = 1.45;
  const len = Math.floor(dur * SAMPLE_RATE);
  const samples = new Float32Array(len);
  const noise = createNoiseTable(len, 0x13572468);
  const bandNoise = new Float32Array(noise);
  applyBandpass(bandNoise, 290, 1.5);
  const lowNoise = new Float32Array(noise);
  applyOnePoleLowpass(lowNoise, 320);

  let triPhase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const frac = t / dur;
    const freq = 78 + (52 - 78) * frac;
    triPhase += freq / SAMPLE_RATE;
    const env = rampEnv(t, dur, 0.08, 0.14);
    const tri = triangleWave(triPhase) * 0.24;
    const air = bandNoise[i] * 0.22 + lowNoise[i] * 0.18;
    const initialClunk =
      t >= 0.14 && t < 0.42
        ? Math.sin(TWO_PI * 95 * (t - 0.14)) *
          Math.exp(-(t - 0.14) * 14) *
          0.16
        : 0;
    samples[i] = (tri + air) * env + initialClunk;
  }
  return normalizeAndSoftClip(samples, 0.82);
}

function renderStartElevatorImpactPcm() {
  const dur = 2.45;
  const len = Math.floor(dur * SAMPLE_RATE);
  const samples = new Float32Array(len);
  const noise = createNoiseTable(len, 0x771234af);
  const crunchNoise = new Float32Array(noise);
  applyBandpass(crunchNoise, 720, 1.1);
  const airNoise = new Float32Array(noise);
  applyOnePoleLowpass(airNoise, 380);

  let phaseSub = 0;
  let phaseBody = 0;
  let phaseMetal = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const subFreq = 68 * Math.exp(-t * 5.2) + 28;
    const bodyFreq = 138 * Math.exp(-t * 8.5) + 46;
    const metalFreq = 320 * Math.exp(-t * 10.0) + 145;
    phaseSub += subFreq / SAMPLE_RATE;
    phaseBody += bodyFreq / SAMPLE_RATE;
    phaseMetal += metalFreq / SAMPLE_RATE;

    const sub = Math.sin(TWO_PI * phaseSub) * Math.exp(-t * 3.8) * 0.62;
    const body = triangleWave(phaseBody) * Math.exp(-t * 5.6) * 0.45;
    const metal =
      (Math.sin(TWO_PI * phaseMetal) * 0.26 +
        Math.sin(TWO_PI * phaseMetal * 1.62) * 0.16) *
      Math.exp(-t * 11.5);
    const shock =
      (crunchNoise[i] * 0.55 + airNoise[i] * 0.35) * Math.exp(-t * 9.5);
    const fadeTail = t > 2.0 ? Math.max(0, (dur - t) / 0.45) : 1;
    samples[i] = (sub + body + metal + shock) * fadeTail;
  }

  addShaftDelayReflections(samples, [
    { delaySec: 0.048, gain: 0.36, dampCutoffHz: 1450 },
    { delaySec: 0.114, gain: 0.28, dampCutoffHz: 1120 },
    { delaySec: 0.196, gain: 0.21, dampCutoffHz: 940 },
    { delaySec: 0.285, gain: 0.18, dampCutoffHz: 820 },
    { delaySec: 0.445, gain: 0.12, dampCutoffHz: 680 },
    { delaySec: 0.73, gain: 0.075, dampCutoffHz: 540 },
  ]);

  return normalizeAndSoftClip(samples, 0.92);
}

/**
 * Adult male chest-resonant landing vocal grunt (`elevatorLanding` recipe):
 * F0 124 -> 130 -> 106 Hz glottal pulse train shaped by F1 (535 Hz) & F2 (1085 Hz)
 * bandpass formants plus subtle aspiration airflow noise.
 */
function renderPlayerElevatorLandingVocalPcm() {
  const dur = 0.38;
  const len = Math.floor(dur * SAMPLE_RATE);
  const glottal = new Float32Array(len);
  const breath = createNoiseTable(len, 0x51a3c9e1);
  applyBandpass(breath, 920, 1.3);

  let f0Phase = 0;
  const peakAt = 0.16;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const normT = t / dur;
    const f0 =
      normT < peakAt
        ? 124 + (130 - 124) * (normT / peakAt)
        : 130 + (106 - 130) * ((normT - peakAt) / (1 - peakAt));
    f0Phase += f0 / SAMPLE_RATE;

    const chest =
      Math.sin(TWO_PI * f0Phase) * 0.87 +
      Math.sin(TWO_PI * f0Phase * 2) * 0.77 +
      Math.sin(TWO_PI * f0Phase * 3) * 0.54 +
      Math.sin(TWO_PI * f0Phase * 4) * 0.22;
    const env = rampEnv(t, dur, 0.026, 0.11);
    glottal[i] = (chest * 0.34 + breath[i] * 0.075) * env;
  }

  const f1 = new Float32Array(glottal);
  applyBandpass(f1, 535, 1.85);
  const f2 = new Float32Array(glottal);
  applyBandpass(f2, 1085, 1.9);

  const combined = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    combined[i] = f1[i] * 0.72 + f2[i] * 0.38 + glottal[i] * 0.22;
  }
  applyOnePoleLowpass(combined, 1900);
  return normalizeAndSoftClip(combined, 0.82);
}

function renderExtractionDoorsClosePcm() {
  const dur = 1.08;
  const len = Math.floor(dur * SAMPLE_RATE);
  const samples = new Float32Array(len);
  const noise = createNoiseTable(len, 0x2468ace0);
  const slideNoise = new Float32Array(noise);
  applyBandpass(slideNoise, 320, 1.4);
  const hissNoise = new Float32Array(noise);
  applyBandpass(hissNoise, 760, 1.6);

  let latchPhase = 0;
  let lockPhase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    let out = 0;

    // Pneumatic door slide (0.0 -> 0.48s)
    if (t < 0.48) {
      out += slideNoise[i] * rampEnv(t, 0.48, 0.025, 0.08) * 0.42;
    }

    // Steel door latch thud (0.42 -> 0.70s)
    if (t >= 0.42 && t < 0.7) {
      const lt = t - 0.42;
      const lf = 128 + (46 - 128) * (lt / 0.28);
      latchPhase += lf / SAMPLE_RATE;
      out +=
        triangleWave(latchPhase) * rampEnv(lt, 0.28, 0.008, 0.16) * 0.65 +
        hissNoise[i] * Math.exp(-lt * 24) * 0.34;
    }

    // Magnetic crossbar click (0.56 -> 0.66s)
    if (t >= 0.56 && t < 0.66) {
      const kt = t - 0.56;
      const kf = 540 + (290 - 540) * (kt / 0.1);
      lockPhase += kf / SAMPLE_RATE;
      out += squareWave(lockPhase) * rampEnv(kt, 0.1, 0.004, 0.06) * 0.24;
    }

    samples[i] = out;
  }

  addShaftDelayReflections(samples, [
    { delaySec: 0.18, gain: 0.2, dampCutoffHz: 460 },
    { delaySec: 0.36, gain: 0.1, dampCutoffHz: 280 },
  ]);

  return normalizeAndSoftClip(samples, 0.86);
}

function renderExtractionLockPausePcm() {
  const dur = 0.65;
  const len = Math.floor(dur * SAMPLE_RATE);
  const samples = new Float32Array(len);
  const noise = createNoiseTable(len, 0x99887766);
  applyBandpass(noise, 340, 1.6);

  let clickPhase = 0;
  let humPhase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    let out = 0;

    if (t < 0.12) {
      const cf = 360 + (145 - 360) * (t / 0.12);
      clickPhase += cf / SAMPLE_RATE;
      out += squareWave(clickPhase) * rampEnv(t, 0.12, 0.002, 0.07) * 0.42;
    }

    if (t >= 0.06 && t < 0.44) {
      const ht = t - 0.06;
      const hf = 96 + (164 - 96) * (ht / 0.38);
      humPhase += hf / SAMPLE_RATE;
      out += Math.sin(TWO_PI * humPhase) * rampEnv(ht, 0.38, 0.04, 0.14) * 0.36;
    }

    if (t >= 0.04 && t < 0.3) {
      out += noise[i] * rampEnv(t - 0.04, 0.26, 0.015, 0.12) * 0.25;
    }

    samples[i] = out;
  }

  return normalizeAndSoftClip(samples, 0.84);
}

function renderExtractionDepartPcm() {
  const dur = 2.25;
  const len = Math.floor(dur * SAMPLE_RATE);
  const samples = new Float32Array(len);
  const noise = createNoiseTable(len, 0x31415926);
  const brakeNoise = new Float32Array(noise);
  applyBandpass(brakeNoise, 680, 1.8);
  const winchNoise = new Float32Array(noise);
  applyBandpass(winchNoise, 370, 1.7);

  let winchPhase = 0;
  let chimePhase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    let out = 0;

    // Brake release transient
    if (t < 0.08) {
      out += brakeNoise[i] * rampEnv(t, 0.08, 0.002, 0.05) * 0.48;
    }

    // Rising traction winch sawtooth + filtered air rush
    const winchFreq = 56 + (118 - 56) * (t / dur);
    winchPhase += winchFreq / SAMPLE_RATE;
    const winchEnv = rampEnv(t, dur * 0.94, 0.1, 0.35);
    out += (sawtoothWave(winchPhase) * 0.32 + winchNoise[i] * 0.24) * winchEnv;

    // Departure confirmation chime at 0.24s
    if (t >= 0.24 && t < 0.62) {
      const ct = t - 0.24;
      const cf = 587.33 + (783.99 - 587.33) * (ct / 0.38);
      chimePhase += cf / SAMPLE_RATE;
      out += Math.sin(TWO_PI * chimePhase) * rampEnv(ct, 0.38, 0.01, 0.22) * 0.34;
    }

    samples[i] = out;
  }

  applyOnePoleLowpass(samples, 1100);
  addShaftDelayReflections(samples, [
    { delaySec: 0.16, gain: 0.22, dampCutoffHz: 420 },
    { delaySec: 0.38, gain: 0.12, dampCutoffHz: 260 },
  ]);

  return normalizeAndSoftClip(samples, 0.88);
}

const CUE_RENDERERS = Object.freeze({
  [ELEVATOR_AUDIO_CUES.START_ELEVATOR_DESCENT]: renderStartElevatorDescentPcm,
  [ELEVATOR_AUDIO_CUES.START_ELEVATOR_IMPACT]: renderStartElevatorImpactPcm,
  [ELEVATOR_AUDIO_CUES.PLAYER_ELEVATOR_LANDING]:
    renderPlayerElevatorLandingVocalPcm,
  [ELEVATOR_AUDIO_CUES.EXTRACTION_DOORS_CLOSE]: renderExtractionDoorsClosePcm,
  [ELEVATOR_AUDIO_CUES.EXTRACTION_LOCK_PAUSE]: renderExtractionLockPausePcm,
  [ELEVATOR_AUDIO_CUES.EXTRACTION_DEPART]: renderExtractionDepartPcm,
});

export function getElevatorCueSubtitle(cueKey) {
  return ELEVATOR_SUBTITLE_MAP[cueKey] || null;
}

export class ElevatorAudioController {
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
    this._onClearSubtitles =
      typeof callbacks?.onClearSubtitles === 'function'
        ? callbacks.onClearSubtitles
        : null;

    this._pcmCache = {};
    this._dataUris = {};
    this._players = {};
    this._playTokens = {};
    this._lastPlayedByKeyAndToken = new Map();
    this._vocalTimerId = null;
    this._pendingImpact = null;
    this._webCtx = null;
  }

  _computeEffectiveGain() {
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

    const gain = this._computeEffectiveGain();
    const players = Object.values(this._players);
    for (let i = 0; i < players.length; i += 1) {
      const player = players[i];
      if (!player) continue;
      try {
        player.muted = Boolean(this._muted);
        player.volume = gain;
      } catch {
        // Ignore disposed players.
      }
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

  _getPcmSamples(cueKey) {
    if (this._pcmCache[cueKey]) {
      return this._pcmCache[cueKey];
    }
    const renderer = CUE_RENDERERS[cueKey];
    if (typeof renderer !== 'function') {
      return null;
    }
    const samples = renderer();
    this._pcmCache[cueKey] = samples;
    return samples;
  }

  getDataUri(cueKey) {
    if (this._dataUris[cueKey]) {
      return this._dataUris[cueKey];
    }
    const samples = this._getPcmSamples(cueKey);
    if (!samples) return null;
    const uri = encodeMonoWavDataUri(samples);
    this._dataUris[cueKey] = uri;
    return uri;
  }

  _emitSubtitleForCue(cueKey, sequenceToken = null) {
    if (this._disposed || !this._onSubtitle) return;
    const meta = ELEVATOR_SUBTITLE_MAP[cueKey];
    if (!meta) return;
    try {
      this._onSubtitle({
        id: sequenceToken ? `${meta.id}:${sequenceToken}` : meta.id,
        text: meta.text,
        category: meta.category,
        priority: meta.priority,
      });
    } catch {
      // Isolate subtitle UI callback errors.
    }
  }

  _playWebSynth(cueKey, gain) {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return false;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    try {
      const samples = this._getPcmSamples(cueKey);
      if (!samples) return false;
      if (!this._webCtx) {
        this._webCtx = new AudioCtx();
      }
      const ctx = this._webCtx;
      if (ctx.state === 'suspended') {
        ctx.resume?.().catch?.(() => {});
      }
      const audioBuffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
      audioBuffer.getChannelData(0).set(samples);
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      const gainNode = ctx.createGain();
      gainNode.gain.value = clampUnit(gain * 0.85, 0);
      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      source.start();
      return true;
    } catch {
      return false;
    }
  }

  _getOrCreatePlayer(cueKey) {
    if (this._disposed || typeof createAudioPlayer !== 'function') {
      return null;
    }
    if (this._players[cueKey]) {
      return this._players[cueKey];
    }
    try {
      const uri = this.getDataUri(cueKey);
      if (!uri) return null;
      const player = createAudioPlayer({ uri });
      if (!player) return null;
      player.loop = false;
      player.muted = Boolean(this._muted);
      player.volume = this._computeEffectiveGain();
      this._players[cueKey] = player;
      return player;
    } catch {
      return null;
    }
  }

  _playDirectCue(cueKey) {
    if (this._disposed || this._backgrounded || this._paused) {
      return false;
    }
    const gain = this._computeEffectiveGain();
    if (gain <= MIN_AUDIBLE_GAIN) {
      return false;
    }

    if (Platform.OS === 'web' && this._playWebSynth(cueKey, gain)) {
      return true;
    }

    if (typeof createAudioPlayer !== 'function') {
      return false;
    }

    this._ensureAudioModeConfigured();
    const player = this._getOrCreatePlayer(cueKey);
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
        player.volume = this._computeEffectiveGain();
        player.play?.();
      } catch {
        // Never allow elevator SFX errors to disrupt gameplay.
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

  _clearVocalTimer() {
    if (this._vocalTimerId !== null) {
      clearTimeout(this._vocalTimerId);
      this._vocalTimerId = null;
    }
  }

  _scheduleLandingVocal(sequenceToken = null) {
    this._clearVocalTimer();
    this._vocalTimerId = setTimeout(() => {
      this._vocalTimerId = null;
      if (this._disposed || this._backgrounded || this._paused) {
        return;
      }
      const played = this._playDirectCue(
        ELEVATOR_AUDIO_CUES.PLAYER_ELEVATOR_LANDING
      );
      if (played) {
        this._emitSubtitleForCue(
          ELEVATOR_AUDIO_CUES.PLAYER_ELEVATOR_LANDING,
          sequenceToken
        );
      }
    }, IMPACT_VOCAL_DELAY_MS);
  }

  playCue(cueKey, options = {}) {
    if (this._disposed || !CUE_RENDERERS[cueKey]) {
      return false;
    }

    const sequenceToken = options?.sequenceToken ?? null;
    const nowMs = Date.now();
    const dedupeKey = `${cueKey}:${sequenceToken ?? 'default'}`;
    const lastPlayed = this._lastPlayedByKeyAndToken.get(dedupeKey);
    if (
      sequenceToken !== null &&
      sequenceToken !== undefined &&
      lastPlayed !== undefined &&
      !options?.force
    ) {
      return false;
    }
    if (lastPlayed !== undefined && nowMs - lastPlayed < CUE_COOLDOWN_MS && !options?.force) {
      return false;
    }

    const isPaused = Boolean(this._paused || options?.paused);
    const isBlocked = Boolean(this._backgrounded || isPaused);

    if (
      cueKey === ELEVATOR_AUDIO_CUES.START_ELEVATOR_IMPACT &&
      isBlocked
    ) {
      this._pendingImpact = {
        queuedAt: nowMs,
        sequenceToken,
        skipPlayerVocal: Boolean(options?.skipPlayerVocal),
      };
      this._lastPlayedByKeyAndToken.set(dedupeKey, nowMs);
      return false;
    }

    if (isBlocked) {
      return false;
    }

    this._lastPlayedByKeyAndToken.set(dedupeKey, nowMs);
    if (this._lastPlayedByKeyAndToken.size > 32) {
      const oldestKey = this._lastPlayedByKeyAndToken.keys().next().value;
      if (oldestKey !== undefined) {
        this._lastPlayedByKeyAndToken.delete(oldestKey);
      }
    }

    const played = this._playDirectCue(cueKey);
    if (played) {
      this._emitSubtitleForCue(cueKey, sequenceToken);
    }

    if (
      cueKey === ELEVATOR_AUDIO_CUES.START_ELEVATOR_IMPACT &&
      !options?.skipPlayerVocal
    ) {
      this._scheduleLandingVocal(sequenceToken);
    }

    return played;
  }

  flushPendingImpact() {
    if (
      this._disposed ||
      this._backgrounded ||
      this._paused ||
      !this._pendingImpact
    ) {
      return false;
    }
    const pending = this._pendingImpact;
    this._pendingImpact = null;
    if (Date.now() - pending.queuedAt > PENDING_IMPACT_MAX_AGE_MS) {
      return false;
    }
    const played = this._playDirectCue(
      ELEVATOR_AUDIO_CUES.START_ELEVATOR_IMPACT
    );
    if (played) {
      this._emitSubtitleForCue(
        ELEVATOR_AUDIO_CUES.START_ELEVATOR_IMPACT,
        pending.sequenceToken
      );
    }
    if (!pending.skipPlayerVocal) {
      this._scheduleLandingVocal(pending.sequenceToken);
    }
    return played;
  }

  stopAll({ clearPending = true } = {}) {
    this._clearVocalTimer();
    if (clearPending) {
      this._pendingImpact = null;
    }
    const keys = Object.keys(this._players);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      this._playTokens[k] = (this._playTokens[k] || 0) + 1;
      const player = this._players[k];
      if (!player) continue;
      try {
        player.pause?.();
        player.seekTo?.(0);
      } catch {
        // Ignore stop errors.
      }
    }
    if (this._onClearSubtitles) {
      try {
        this._onClearSubtitles();
      } catch {
        // Ignore subtitle clear errors.
      }
    }
  }

  clearPending() {
    this._clearVocalTimer();
    this._pendingImpact = null;
    this._lastPlayedByKeyAndToken.clear();
  }

  pause() {
    this._paused = true;
    this.stopAll({ clearPending: false });
  }

  resume() {
    this._paused = false;
    if (!this._backgrounded) {
      this.flushPendingImpact();
    }
  }

  _releaseAllPlayers() {
    this._clearVocalTimer();
    const keys = Object.keys(this._players);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      const player = this._players[k];
      this._players[k] = null;
      this._playTokens[k] = (this._playTokens[k] || 0) + 1;
      if (!player) continue;
      try {
        player.volume = 0;
        player.pause?.();
        if (typeof player.remove === 'function') {
          player.remove();
        } else if (typeof player.release === 'function') {
          player.release();
        }
      } catch {
        // Ignore teardown errors.
      }
    }
  }

  handleAppBackground() {
    this._backgrounded = true;
    this._releaseAllPlayers();
  }

  handleAppForeground() {
    this._backgrounded = false;
    if (!this._paused) {
      this.flushPendingImpact();
    }
  }

  getState() {
    return {
      disposed: this._disposed,
      paused: this._paused,
      backgrounded: this._backgrounded,
      hasPendingImpact: Boolean(this._pendingImpact),
      cachedCues: Object.keys(this._dataUris),
      muted: this._muted,
      effectiveGain: this._computeEffectiveGain(),
    };
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._pendingImpact = null;
    this._lastPlayedByKeyAndToken.clear();
    this._releaseAllPlayers();
    this._dataUris = {};
    this._pcmCache = {};
    try {
      this._webCtx?.close?.();
    } catch {
      // Ignore Web Audio close errors.
    }
    this._webCtx = null;
  }
}

export default ElevatorAudioController;
