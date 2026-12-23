/**
 * Adaptive Chase & Tension Music Controller for THE ABYSS (Android / Expo).
 *
 * Ports the original Web `startAdaptiveMusicLayer` & `HorrorAudioEngine` music
 * mood state machine (`reference/web-enemies/audio/audioSynthesis.js:4625-4741`
 * and `HorrorAudioEngine.js:207-212, 4179-4183, 4653-4665`) into Android's
 * single `AudioEngineProvider` using `expo-audio` (with Web Audio live
 * oscillator + BiquadFilterNode parity on `Platform.OS === 'web'`).
 *
 * Behavioral alignment with Web reference:
 * - Four moods: `silent`, `ambient` (explicitly silent during calm exploration
 *   and routine enemy patrols — zero continuous background drone/buzz),
 *   `tension` (active enemy `investigate` / `search` or brief post-chase
 *   de-escalation tail), and `chase` (active enemy `chase` / `attack`).
 * - Clean D2 (73.42 Hz) sine pad + D3 (146.83 Hz) triangle rhythmic pulse
 *   through a low-pass filter (zero minor-second sawtooth buzz):
 *   - `tension`: slow breathing pulse (2.1 rad/s), LP 260–380 Hz.
 *   - `chase`: urgent rhythmic pulse (5.8 rad/s), LP 260–620 Hz.
 * - Dynamic intensity within `tension` and `chase` responds smoothly to nearest
 *   active threat proximity, multi-enemy escalation, and P06 HorrorDirector
 *   `tensionLevel` without restarting looping players or oscillating rapidly
 *   around state/distance thresholds.
 * - Routed exclusively to the `music` bus (`muted ? 0 : master * music`).
 */

import { Platform } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AUDIO_DEFAULTS } from '../../theme/tokens';
import {
  encodeMonoWavDataUri,
  nowMonotonicMs,
} from './EnemySfxController';

const SAMPLE_RATE = 22050;
const TWO_PI = Math.PI * 2;
const MIN_AUDIBLE_GAIN = 0.001;

// Hysteresis & recovery hold windows prevent rapid mood toggling around thresholds
const CHASE_EXIT_HOLD_SEC = 0.75;
const TENSION_EXIT_HOLD_SEC = 0.65;
const CHASE_RECOVERY_TENSION_SEC = 1.15;

// Throttled volume push cadence to native expo-audio players (~20 Hz)
const VOLUME_SYNC_INTERVAL_MS = 50;
const VOLUME_SYNC_EPSILON = 0.003;

// Proximity window for modulating intensity within active tension / chase
const PROXIMITY_FAR_METERS = 22.0;
const PROXIMITY_NEAR_METERS = 3.0;

// Clean harmonic targets matching Web `startAdaptiveMusicLayer`
const BASE_PAD_FREQ_HZ = 73.42; // D2
const PULSE_OCTAVE_FREQ_HZ = 146.83; // D3

export const MUSIC_MOODS = Object.freeze({
  SILENT: 'silent',
  AMBIENT: 'ambient',
  TENSION: 'tension',
  CHASE: 'chase',
});

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function clampUnit(value, fallback = 0) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function triOsc(phase) {
  const frac = (phase / TWO_PI) % 1;
  const pos = frac < 0 ? frac + 1 : frac;
  return 1 - 4 * Math.abs(Math.round(pos - 0.25) - (pos - 0.25));
}

/**
 * Offline-renders a seamless, phase-locked looping mono 22.05 kHz WAV buffer
 * for either the `'tension'` or `'chase'` music layer.
 *
 * Loop duration is snapped to an exact integer number of LFO pulse cycles, and
 * oscillator frequencies are quantized by <0.15 Hz so both the D2 sine, D3
 * triangle, and filter-sweep LFO wrap with zero discontinuity at the seam.
 */
function synthesizeSeamlessMusicLayer(layerKind) {
  const isChase = layerKind === MUSIC_MOODS.CHASE;
  const lfoRate = isChase ? 5.8 : 2.1; // rad/s (Web parity)
  const lfoCycles = isChase ? 4 : 2;
  const exactDurSec = (lfoCycles * TWO_PI) / lfoRate;
  const frameCount = Math.max(2048, Math.round(exactDurSec * SAMPLE_RATE));
  const actualDurSec = frameCount / SAMPLE_RATE;

  // Snap oscillator frequencies to integer cycle counts over actualDurSec for clickless looping
  const padCycles = Math.max(1, Math.round(BASE_PAD_FREQ_HZ * actualDurSec));
  const pulseCycles = padCycles * 2; // Exact octave (D3 = 2 * D2)
  const padFreq = padCycles / actualDurSec;
  const pulseFreq = pulseCycles / actualDurSec;

  const samples = new Float32Array(frameCount);

  // Sample-accurate 2nd-order Butterworth lowpass state (warmed up over 1 cycle for seamless wrap)
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const q = 0.70710678;

  const runSample = (i) => {
    const t = i / SAMPLE_RATE;
    const normT = i / frameCount;
    const lfoPhase = normT * lfoCycles * TWO_PI;
    const pulse = 0.5 + 0.5 * Math.sin(lfoPhase);

    const padSample = Math.sin(TWO_PI * padFreq * t);
    const triSample = triOsc(TWO_PI * pulseFreq * t);

    const padGain = isChase ? 0.56 : 0.62;
    const triGain = isChase ? 0.22 + pulse * 0.44 : 0.2 + pulse * 0.3;
    const raw = padSample * padGain + triSample * triGain;

    const cutoffHz = isChase ? 260 + pulse * 360 : 260 + pulse * 120;
    const w0 = (TWO_PI * cutoffHz) / SAMPLE_RATE;
    const cosW0 = Math.cos(w0);
    const sinW0 = Math.sin(w0);
    const alpha = sinW0 / (2 * q);
    const a0 = 1 + alpha;
    const nb0 = ((1 - cosW0) * 0.5) / a0;
    const nb1 = (1 - cosW0) / a0;
    const nb2 = nb0;
    const na1 = (-2 * cosW0) / a0;
    const na2 = (1 - alpha) / a0;

    const y0 = nb0 * raw + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1;
    x1 = raw;
    y2 = y1;
    y1 = y0;
    return y0;
  };

  // Pre-roll 1024 tail samples so filter state matches exact loop seam at i=0
  const preRoll = Math.min(1024, frameCount);
  for (let i = frameCount - preRoll; i < frameCount; i += 1) {
    runSample(i);
  }

  let peak = 0;
  for (let i = 0; i < frameCount; i += 1) {
    const out = Math.tanh(runSample(i) * 1.05);
    samples[i] = out;
    const abs = Math.abs(out);
    if (abs > peak) peak = abs;
  }

  // Normalize to clean headroom so runtime gain scaling matches Web music levels without clipping
  if (peak > 1e-5) {
    const targetPeak = isChase ? 0.86 : 0.72;
    const scale = targetPeak / peak;
    for (let i = 0; i < frameCount; i += 1) {
      samples[i] *= scale;
    }
  }

  return samples;
}

/**
 * Pure zero-allocation evaluator extracting multi-enemy pursuit/investigation
 * telemetry from the simulation frame into `out`.
 */
export function evaluateAdaptiveMusicFrame(frame = {}, out = null) {
  const target = out || {
    anyChaseOrAttack: false,
    anyInvestigateOrSearch: false,
    chasingCount: 0,
    alertCount: 0,
    nearestThreatDist: Infinity,
    horrorTension: 0,
  };

  target.anyChaseOrAttack = false;
  target.anyInvestigateOrSearch = false;
  target.chasingCount = 0;
  target.alertCount = 0;
  target.nearestThreatDist = Infinity;
  target.horrorTension = clampUnit(
    Number(frame?.horrorTensionLevel ?? frame?.tensionLevel ?? 0),
    0
  );

  const enemies = frame?.enemies;
  const listenerPos = frame?.listenerPos;
  const lx = Number(listenerPos?.x);
  const lz = Number(listenerPos?.z);
  const hasListener = Number.isFinite(lx) && Number.isFinite(lz);

  if (Array.isArray(enemies) && enemies.length > 0) {
    for (let i = 0; i < enemies.length; i += 1) {
      const enemy = enemies[i];
      if (!enemy || enemy.isDisposed) continue;
      const st = enemy.state;
      if (st === 'incapacitated') continue;

      const isChase = st === 'chase' || st === 'attack';
      const isInvestigate = st === 'investigate' || st === 'search';
      if (!isChase && !isInvestigate) continue;

      if (isChase) {
        target.anyChaseOrAttack = true;
        target.chasingCount += 1;
      } else {
        target.anyInvestigateOrSearch = true;
        target.alertCount += 1;
      }

      if (hasListener && enemy.worldPos) {
        const ex = Number(enemy.worldPos.x);
        const ez = Number(enemy.worldPos.z);
        if (Number.isFinite(ex) && Number.isFinite(ez)) {
          const dist = Math.hypot(ex - lx, ez - lz);
          if (dist < target.nearestThreatDist) {
            target.nearestThreatDist = dist;
          }
        }
      }
    }
  }

  return target;
}

export class AdaptiveChaseMusicController {
  constructor(initialSettings = {}) {
    this._disposed = false;
    this._paused = false;
    this._backgrounded = false;
    this._terminalSilenced = false;
    this._audioModeConfigured = false;

    this._masterVolume = clampUnit(
      initialSettings?.master,
      AUDIO_DEFAULTS.master
    );
    this._musicVolume = clampUnit(
      initialSettings?.music,
      AUDIO_DEFAULTS.music
    );
    this._muted =
      typeof initialSettings?.muted === 'boolean'
        ? initialSettings.muted
        : AUDIO_DEFAULTS.muted;

    this._mood = MUSIC_MOODS.AMBIENT;
    this._chaseHoldRemainingSec = 0;
    this._tensionHoldRemainingSec = 0;
    this._recoveryTensionRemainingSec = 0;

    // Smoothed per-layer normalized levels [0..1]
    this._tensionLevel = 0;
    this._chaseLevel = 0;
    this._dynamicIntensity = 0;

    // Lazy WAV URIs + persistent looping native players (at most 2 total)
    this._dataUris = Object.create(null);
    this._players = {
      tension: null,
      chase: null,
    };
    this._playerPlaying = {
      tension: false,
      chase: false,
    };
    this._lastAppliedVol = {
      tension: -1,
      chase: -1,
    };
    this._lastVolumeSyncMs = 0;

    // Web preview oscillator graph (Web Audio parity)
    this._webGraph = null;
    this._webPulsePhase = 0;

    // Zero-allocation frame scratch
    this._evalScratch = {
      anyChaseOrAttack: false,
      anyInvestigateOrSearch: false,
      chasingCount: 0,
      alertCount: 0,
      nearestThreatDist: Infinity,
      horrorTension: 0,
    };
  }

  _computeBusGain() {
    if (this._muted || this._disposed || this._backgrounded) return 0;
    return clampUnit(this._masterVolume * this._musicVolume, 0);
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

  _getLayerDataUri(layerKind) {
    if (this._dataUris[layerKind]) {
      return this._dataUris[layerKind];
    }
    const samples = synthesizeSeamlessMusicLayer(layerKind);
    const uri = encodeMonoWavDataUri(samples);
    this._dataUris[layerKind] = uri;
    return uri;
  }

  _getOrCreateNativePlayer(layerKind) {
    if (
      this._disposed ||
      this._backgrounded ||
      typeof createAudioPlayer !== 'function'
    ) {
      return null;
    }
    if (this._players[layerKind]) {
      return this._players[layerKind];
    }
    try {
      this._ensureAudioModeConfigured();
      const uri = this._getLayerDataUri(layerKind);
      if (!uri) return null;
      const player = createAudioPlayer({ uri });
      if (!player) return null;
      player.loop = true;
      player.muted = Boolean(this._muted);
      player.volume = 0;
      this._players[layerKind] = player;
      this._playerPlaying[layerKind] = false;
      this._lastAppliedVol[layerKind] = 0;
      return player;
    } catch {
      return null;
    }
  }

  _releaseNativePlayer(layerKind) {
    const player = this._players[layerKind];
    this._players[layerKind] = null;
    this._playerPlaying[layerKind] = false;
    this._lastAppliedVol[layerKind] = -1;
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
      // Ignore native teardown errors.
    }
  }

  _ensureWebGraph() {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || this._disposed) {
      return null;
    }
    if (this._webGraph) {
      if (this._webGraph.ctx?.state === 'suspended') {
        this._webGraph.ctx.resume?.().catch?.(() => {});
      }
      return this._webGraph;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      const ctx = new AudioCtx();
      const now = ctx.currentTime || 0;
      const musicOut = ctx.createGain();
      musicOut.gain.setValueAtTime(0.0001, now);

      const filter =
        typeof ctx.createBiquadFilter === 'function'
          ? ctx.createBiquadFilter()
          : null;
      if (filter) {
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(260, now);
        filter.connect(musicOut);
      }
      musicOut.connect(ctx.destination);
      const innerDest = filter || musicOut;

      const padOsc = ctx.createOscillator();
      padOsc.type = 'sine';
      padOsc.frequency.setValueAtTime(BASE_PAD_FREQ_HZ, now);
      const padGain = ctx.createGain();
      padGain.gain.setValueAtTime(0, now);
      padOsc.connect(padGain);
      padGain.connect(innerDest);
      padOsc.start(now);

      const tensionOsc = ctx.createOscillator();
      tensionOsc.type = 'triangle';
      tensionOsc.frequency.setValueAtTime(PULSE_OCTAVE_FREQ_HZ, now);
      const tensionGain = ctx.createGain();
      tensionGain.gain.setValueAtTime(0, now);
      tensionOsc.connect(tensionGain);
      tensionGain.connect(innerDest);
      tensionOsc.start(now);

      this._webGraph = {
        ctx,
        musicOut,
        filter,
        padOsc,
        padGain,
        tensionOsc,
        tensionGain,
      };
      return this._webGraph;
    } catch {
      return null;
    }
  }

  _disposeWebGraph() {
    const g = this._webGraph;
    this._webGraph = null;
    if (!g) return;
    try {
      const t = g.ctx?.currentTime || 0;
      g.padOsc?.stop?.(t + 0.02);
      g.tensionOsc?.stop?.(t + 0.02);
    } catch {
      // Ignore stop errors.
    }
    try {
      g.padOsc?.disconnect?.();
      g.tensionOsc?.disconnect?.();
      g.padGain?.disconnect?.();
      g.tensionGain?.disconnect?.();
      g.filter?.disconnect?.();
      g.musicOut?.disconnect?.();
      g.ctx?.close?.();
    } catch {
      // Ignore Web Audio teardown errors.
    }
  }

  _syncWebGraph(dt, busGain) {
    const active =
      !this._paused &&
      !this._terminalSilenced &&
      !this._backgrounded &&
      busGain > MIN_AUDIBLE_GAIN &&
      (this._tensionLevel > MIN_AUDIBLE_GAIN ||
        this._chaseLevel > MIN_AUDIBLE_GAIN);

    if (!active && !this._webGraph) {
      return;
    }

    const g = active ? this._ensureWebGraph() : this._webGraph;
    if (!g) return;
    const t = g.ctx.currentTime || 0;

    if (!active) {
      g.musicOut.gain.setTargetAtTime(0.0001, t, 0.06);
      g.padGain.gain.setTargetAtTime(0, t, 0.06);
      g.tensionGain.gain.setTargetAtTime(0, t, 0.06);
      return;
    }

    const chaseWeight = this._chaseLevel;
    const tensionWeight = this._tensionLevel;
    const totalWeight = clampUnit(Math.max(chaseWeight, tensionWeight), 0);
    const chaseMix =
      chaseWeight + tensionWeight > 1e-4
        ? chaseWeight / (chaseWeight + tensionWeight)
        : 0;

    const rate = 2.1 + chaseMix * (5.8 - 2.1);
    this._webPulsePhase = (this._webPulsePhase + dt * rate) % TWO_PI;
    const pulse = 0.5 + 0.5 * Math.sin(this._webPulsePhase);

    const intensityScale = 0.85 + this._dynamicIntensity * 0.25;
    // Web gain targets: tension ~0.095, chase ~0.24
    const targetOut =
      (tensionWeight * 0.14 + chaseWeight * 0.34) * busGain * intensityScale;
    const targetPad = 0.12 + chaseMix * 0.08;
    const targetPulseGain =
      (0.04 + pulse * 0.06) * (1 - chaseMix) +
      (0.08 + pulse * 0.16) * chaseMix;
    const targetCutoff =
      260 + pulse * (120 * (1 - chaseMix) + 360 * chaseMix);

    g.musicOut.gain.setTargetAtTime(
      Math.max(0.0001, clampUnit(targetOut, 0) * Math.max(0.1, totalWeight)),
      t,
      0.06
    );
    g.padGain.gain.setTargetAtTime(targetPad, t, 0.08);
    g.tensionGain.gain.setTargetAtTime(targetPulseGain, t, 0.05);
    if (g.filter?.frequency) {
      g.filter.frequency.setTargetAtTime(targetCutoff, t, 0.05);
    }
  }

  _syncNativeLayer(layerKind, targetVol, force = false) {
    const safeVol = clampUnit(targetVol, 0);
    const isAudible =
      !this._paused &&
      !this._terminalSilenced &&
      !this._backgrounded &&
      !this._muted &&
      safeVol > MIN_AUDIBLE_GAIN;

    const existing = this._players[layerKind];
    if (!isAudible) {
      if (existing && (this._playerPlaying[layerKind] || force)) {
        try {
          existing.volume = 0;
          existing.pause?.();
        } catch {
          // Ignore pause errors.
        }
        this._playerPlaying[layerKind] = false;
        this._lastAppliedVol[layerKind] = 0;
      }
      return;
    }

    const player = existing || this._getOrCreateNativePlayer(layerKind);
    if (!player) return;

    const prevVol = this._lastAppliedVol[layerKind];
    if (force || Math.abs(safeVol - prevVol) >= VOLUME_SYNC_EPSILON) {
      try {
        player.muted = Boolean(this._muted);
        player.volume = safeVol;
      } catch {
        // Ignore native volume update errors.
      }
      this._lastAppliedVol[layerKind] = safeVol;
    }

    if (!this._playerPlaying[layerKind]) {
      try {
        player.loop = true;
        player.play?.();
        this._playerPlaying[layerKind] = true;
      } catch {
        // Isolate native playback errors from simulation loop.
      }
    }
  }

  _syncAllNativeLayers(force = false) {
    const busGain = this._computeBusGain();
    const intensityScale = 0.85 + this._dynamicIntensity * 0.25;
    // Calibrated to Web musicOut headroom (tension ~0.16, chase ~0.34 max before bus scaling)
    const tensionVol = clampUnit(
      this._tensionLevel * 0.18 * busGain * intensityScale,
      0
    );
    const chaseVol = clampUnit(
      this._chaseLevel * 0.36 * busGain * intensityScale,
      0
    );
    this._syncNativeLayer(MUSIC_MOODS.TENSION, tensionVol, force);
    this._syncNativeLayer(MUSIC_MOODS.CHASE, chaseVol, force);
  }

  setVolumeSettings({ master, music, muted } = {}) {
    if (typeof master === 'number' && Number.isFinite(master)) {
      this._masterVolume = clampUnit(master, this._masterVolume);
    }
    if (typeof music === 'number' && Number.isFinite(music)) {
      this._musicVolume = clampUnit(music, this._musicVolume);
    }
    if (typeof muted === 'boolean') {
      this._muted = muted;
    }

    if (Platform.OS === 'web') {
      this._syncWebGraph(0, this._computeBusGain());
    } else {
      this._syncAllNativeLayers(true);
    }
  }

  /**
   * Per-frame zero-allocation adaptive music evaluation and smooth layer crossfading.
   */
  stepFrame(frame = {}) {
    if (this._disposed || this._paused || this._backgrounded || this._terminalSilenced) {
      return this._mood;
    }

    const dt = clamp(Number(frame?.dt) || 0.016, 0, 0.15);
    const nowMs = Number.isFinite(frame?.nowMs) ? frame.nowMs : nowMonotonicMs();
    const evalState = evaluateAdaptiveMusicFrame(frame, this._evalScratch);

    // 1. Determine target mood with hysteresis & smooth post-chase recovery tail
    let nextMood = MUSIC_MOODS.AMBIENT;
    if (evalState.anyChaseOrAttack) {
      nextMood = MUSIC_MOODS.CHASE;
      this._chaseHoldRemainingSec = CHASE_EXIT_HOLD_SEC;
      this._recoveryTensionRemainingSec = CHASE_RECOVERY_TENSION_SEC;
      this._tensionHoldRemainingSec = TENSION_EXIT_HOLD_SEC;
    } else if (this._mood === MUSIC_MOODS.CHASE && this._chaseHoldRemainingSec > 0) {
      this._chaseHoldRemainingSec = Math.max(0, this._chaseHoldRemainingSec - dt);
      nextMood = MUSIC_MOODS.CHASE;
    } else if (evalState.anyInvestigateOrSearch) {
      nextMood = MUSIC_MOODS.TENSION;
      this._tensionHoldRemainingSec = TENSION_EXIT_HOLD_SEC;
      this._recoveryTensionRemainingSec = 0;
    } else if (this._recoveryTensionRemainingSec > 0) {
      // Smooth step-down from CHASE -> TENSION recovery tail before returning to AMBIENT
      this._recoveryTensionRemainingSec = Math.max(
        0,
        this._recoveryTensionRemainingSec - dt
      );
      nextMood = MUSIC_MOODS.TENSION;
    } else if (
      this._mood === MUSIC_MOODS.TENSION &&
      this._tensionHoldRemainingSec > 0
    ) {
      this._tensionHoldRemainingSec = Math.max(
        0,
        this._tensionHoldRemainingSec - dt
      );
      nextMood = MUSIC_MOODS.TENSION;
    } else {
      nextMood = MUSIC_MOODS.AMBIENT;
    }

    this._mood = nextMood;

    // 2. Compute smooth dynamic intensity (proximity + multi-enemy + P06 HorrorDirector tension)
    let proximityFactor = 0;
    if (Number.isFinite(evalState.nearestThreatDist)) {
      proximityFactor = clampUnit(
        1 -
          (evalState.nearestThreatDist - PROXIMITY_NEAR_METERS) /
            (PROXIMITY_FAR_METERS - PROXIMITY_NEAR_METERS),
        0
      );
    }
    const multiEnemyBoost =
      evalState.chasingCount > 1
        ? 0.16
        : evalState.chasingCount + evalState.alertCount > 1
          ? 0.08
          : 0;
    const targetIntensity =
      nextMood === MUSIC_MOODS.CHASE
        ? clampUnit(
            0.45 +
              proximityFactor * 0.35 +
              evalState.horrorTension * 0.2 +
              multiEnemyBoost,
            0.45
          )
        : nextMood === MUSIC_MOODS.TENSION
          ? clampUnit(
              0.2 +
                proximityFactor * 0.35 +
                evalState.horrorTension * 0.25 +
                multiEnemyBoost,
              0.2
            )
          : 0;

    const intTau = targetIntensity > this._dynamicIntensity ? 0.25 : 0.6;
    const intAlpha = dt > 0 ? 1 - Math.exp(-dt / intTau) : 1;
    this._dynamicIntensity += (targetIntensity - this._dynamicIntensity) * intAlpha;

    // 3. Crossfade tension & chase layer levels smoothly (Web time constants: chase 0.12s, tension 0.28s, fadeout 0.35s)
    const targetChase = nextMood === MUSIC_MOODS.CHASE ? 1 : 0;
    const targetTension =
      nextMood === MUSIC_MOODS.TENSION
        ? 1
        : nextMood === MUSIC_MOODS.CHASE
          ? 0.18 // subtle harmonic foundation under chase pulse
          : 0;

    const chaseTau = targetChase > this._chaseLevel ? 0.14 : 0.36;
    const tensionTau = targetTension > this._tensionLevel ? 0.28 : 0.42;
    const chaseAlpha = dt > 0 ? 1 - Math.exp(-dt / chaseTau) : 1;
    const tensionAlpha = dt > 0 ? 1 - Math.exp(-dt / tensionTau) : 1;

    this._chaseLevel += (targetChase - this._chaseLevel) * chaseAlpha;
    this._tensionLevel += (targetTension - this._tensionLevel) * tensionAlpha;

    if (this._chaseLevel < 0.0008 && targetChase === 0) this._chaseLevel = 0;
    if (this._tensionLevel < 0.0008 && targetTension === 0) this._tensionLevel = 0;

    // 4. Push audio state to platform playback engine
    const busGain = this._computeBusGain();
    if (Platform.OS === 'web') {
      this._syncWebGraph(dt, busGain);
    } else if (nowMs - this._lastVolumeSyncMs >= VOLUME_SYNC_INTERVAL_MS) {
      this._lastVolumeSyncMs = nowMs;
      this._syncAllNativeLayers(false);
    }

    return this._mood;
  }

  _silenceLayersNow() {
    if (Platform.OS === 'web') {
      this._syncWebGraph(0, 0);
    } else {
      this._syncNativeLayer(MUSIC_MOODS.TENSION, 0, true);
      this._syncNativeLayer(MUSIC_MOODS.CHASE, 0, true);
    }
  }

  pause() {
    this._paused = true;
    this._silenceLayersNow();
  }

  resume() {
    this._paused = false;
    if (!this._terminalSilenced && !this._backgrounded) {
      if (Platform.OS === 'web') {
        this._syncWebGraph(0, this._computeBusGain());
      } else {
        this._syncAllNativeLayers(true);
      }
    }
  }

  onGameOver() {
    this._terminalSilenced = true;
    this._mood = MUSIC_MOODS.SILENT;
    this._chaseLevel = 0;
    this._tensionLevel = 0;
    this._dynamicIntensity = 0;
    this._chaseHoldRemainingSec = 0;
    this._tensionHoldRemainingSec = 0;
    this._recoveryTensionRemainingSec = 0;
    this._silenceLayersNow();
  }

  onVictory() {
    this.onGameOver();
  }

  stopAll({ immediate = true } = {}) {
    this._terminalSilenced = false;
    this._mood = MUSIC_MOODS.SILENT;
    this._chaseLevel = 0;
    this._tensionLevel = 0;
    this._dynamicIntensity = 0;
    this._chaseHoldRemainingSec = 0;
    this._tensionHoldRemainingSec = 0;
    this._recoveryTensionRemainingSec = 0;
    if (immediate) {
      this._silenceLayersNow();
    }
  }

  resetForMaze() {
    this._terminalSilenced = false;
    this._mood = MUSIC_MOODS.AMBIENT;
    this._chaseLevel = 0;
    this._tensionLevel = 0;
    this._dynamicIntensity = 0;
    this._chaseHoldRemainingSec = 0;
    this._tensionHoldRemainingSec = 0;
    this._recoveryTensionRemainingSec = 0;
    this._lastVolumeSyncMs = 0;
    this._silenceLayersNow();
  }

  handleAppBackground() {
    this._backgrounded = true;
    this._releaseNativePlayer(MUSIC_MOODS.TENSION);
    this._releaseNativePlayer(MUSIC_MOODS.CHASE);
    if (Platform.OS === 'web') {
      this._syncWebGraph(0, 0);
    }
  }

  handleAppForeground() {
    this._backgrounded = false;
    if (!this._paused && !this._terminalSilenced) {
      if (Platform.OS === 'web') {
        this._syncWebGraph(0, this._computeBusGain());
      } else {
        this._syncAllNativeLayers(true);
      }
    }
  }

  getState() {
    return {
      mood: this._mood,
      tensionLevel: this._tensionLevel,
      chaseLevel: this._chaseLevel,
      dynamicIntensity: this._dynamicIntensity,
      paused: this._paused,
      terminalSilenced: this._terminalSilenced,
    };
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._releaseNativePlayer(MUSIC_MOODS.TENSION);
    this._releaseNativePlayer(MUSIC_MOODS.CHASE);
    this._disposeWebGraph();
    this._dataUris = Object.create(null);
  }
}

export default AdaptiveChaseMusicController;
