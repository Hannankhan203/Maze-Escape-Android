/**
 * Procedural HorrorDirector Audio Controller for THE ABYSS (Android / Expo).
 *
 * Realizes all 6 Web HorrorDirector audio cue families inside the single
 * Android AudioEngineProvider without creating a second audio engine or
 * introducing external sound packs:
 * - `environmental_sound` (3 variants, positional, wall-occluded & muffled, ambience bus)
 * - `distant_silhouette` (positional, wall-occluded & muffled, cancels prior silhouette, effects bus)
 * - `light_flicker` (non-positional relay + ballast buzz, cancels prior light cue, effects bus)
 * - `blackout` (non-positional heavy relay drop + dying ballast buzz, cancels prior light cue, effects bus)
 * - `presence_warning` (strictly non-positional, tension-scaled, never leaks enemy coordinates, effects bus)
 * - `scripted_scare` (beats 1, 2, 3, non-positional, effects bus)
 *
 * Uses offline-synthesized 22.05 kHz mono 16-bit PCM WAV data URIs with
 * multi-band biquad low-pass muffling (matching EnemySfxController) played via
 * bounded LRU `expo-audio` players (plus Web Audio BiquadFilterNode fallback on
 * web preview), prioritized HorrorDirector subtitles, and strict lifecycle
 * pause/cancel/reset/background/dispose cleanup.
 */

import { Platform } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AUDIO_DEFAULTS } from '../../theme/tokens';
import {
  OCCLUSION_MUFFLE_BANDS,
  applyBiquadLowpass,
  applyOcclusionMuffleToSamples,
  computeSpatialWallAttenuation,
  encodeMonoWavDataUri,
} from './EnemySfxController';

const SAMPLE_RATE = 22050;
const MIN_AUDIBLE_GAIN = 0.002;
const SPATIAL_AUDIBILITY_GAIN_THRESHOLD = 0.005;
const MAX_CACHED_PLAYERS = 20;

export const HORROR_DIRECTOR_CUE_TYPES = Object.freeze({
  ENVIRONMENTAL_SOUND: 'environmental_sound',
  DISTANT_SILHOUETTE: 'distant_silhouette',
  LIGHT_FLICKER: 'light_flicker',
  BLACKOUT: 'blackout',
  PRESENCE_WARNING: 'presence_warning',
  SCRIPTED_SCARE: 'scripted_scare',
});

function clampUnit(value, fallback = 0) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function deterministicNoise(index, salt = 83) {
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

function normalizePeak(samples, maxPeak = 0.9) {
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
 * Resolves Web-aligned HorrorDirector subtitles and priority levels
 * (matching reference HorrorAudioEngine._resolveHorrorDirectorSubtitle).
 */
export function resolveHorrorDirectorSubtitle(eventType, meta = {}) {
  switch (eventType) {
    case HORROR_DIRECTOR_CUE_TYPES.DISTANT_SILHOUETTE:
      return { text: 'Distant figure whispering', priority: 11 };
    case HORROR_DIRECTOR_CUE_TYPES.ENVIRONMENTAL_SOUND:
      return { text: 'Distant metallic disturbance', priority: 7 };
    case HORROR_DIRECTOR_CUE_TYPES.LIGHT_FLICKER:
      return { text: 'Overhead lights flickering', priority: 8 };
    case HORROR_DIRECTOR_CUE_TYPES.BLACKOUT:
      return { text: 'Power failure', priority: 13 };
    case HORROR_DIRECTOR_CUE_TYPES.PRESENCE_WARNING:
      return { text: 'Ominous presence nearby', priority: 10 };
    case HORROR_DIRECTOR_CUE_TYPES.SCRIPTED_SCARE: {
      const beat = Number(meta?.beat ?? 1);
      if (beat === 1) {
        return { text: 'Sudden power drop and metallic shriek', priority: 14 };
      }
      if (beat === 2) {
        return { text: 'Sharp metallic scrape echoing nearby', priority: 14 };
      }
      if (beat === 3) {
        return { text: 'Power relay humming back online', priority: 10 };
      }
      return null;
    }
    default:
      return null;
  }
}

/**
 * Procedural synthesis recipes aligned with Web `reference/web-enemies/audio/audioSynthesis.js`
 * (`triggerEnvironmentalDisturbanceCue`, `triggerDistantSilhouetteCue`,
 * `triggerLightFailureCue`, `triggerPresenceWarningCue`, `triggerScriptedScareCue`).
 */
function synthesizeHorrorCueSamples(recipeKey) {
  if (recipeKey === 'environmental_sound:0') {
    // Mode 0: Metallic pipe / grate clatter + darkened corridor reflections
    const dur = 0.85;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const hit1 =
        (Math.sin(sweepPhase(960, 410, t, 0.24)) * 0.34 +
          triOsc(sweepPhase(1420, 680, t, 0.2)) * 0.22 +
          deterministicNoise(i, 307) * 0.38) *
        expEnv(t, 0.002, 13.5);
      const t2 = Math.max(0, t - 0.14);
      const hit2 =
        t > 0.14
          ? (Math.sin(sweepPhase(780, 320, t2, 0.22)) * 0.24 +
              deterministicNoise(i, 311) * 0.26) *
            expEnv(t2, 0.003, 12.0)
          : 0;
      const tEcho = Math.max(0, t - 0.28);
      const echo =
        t > 0.28
          ? deterministicNoise(i, 313) * 0.14 * expEnv(tEcho, 0.018, 5.2)
          : 0;
      samples[i] = hit1 + hit2 + echo;
    }
    applyBiquadLowpass(samples, 2800);
    normalizePeak(samples, 0.88);
    return samples;
  }

  if (recipeKey === 'environmental_sound:1') {
    // Mode 1: Distant locker/door bang + metallic hinge squeak + low thud + reflections
    const dur = 0.92;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const squeak =
        sawOsc(sweepPhase(760, 520, t, 0.14)) * 0.2 * expEnv(t, 0.008, 14.0);
      const tBang = Math.max(0, t - 0.11);
      const bang =
        t > 0.11
          ? (Math.sin(sweepPhase(96, 38, tBang, 0.26)) * 0.62 +
              deterministicNoise(i, 317) * 0.36) *
            expEnv(tBang, 0.003, 8.8)
          : 0;
      const tTail = Math.max(0, t - 0.32);
      const tail =
        t > 0.32
          ? deterministicNoise(i, 331) * 0.12 * expEnv(tTail, 0.022, 4.6)
          : 0;
      samples[i] = squeak + bang + tail;
    }
    applyBiquadLowpass(samples, 2100);
    normalizePeak(samples, 0.9);
    return samples;
  }

  if (recipeKey === 'environmental_sound:2') {
    // Mode 2: Overhead vent scrape / breath whisper + low sawtooth duct groan + shaft tail
    const dur = 0.95;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const scrape =
        deterministicNoise(i, 337) * 0.34 * expEnv(t, 0.006, 12.0);
      const whisper =
        deterministicNoise(i, 347) * 0.26 * expEnv(t, 0.08, 3.6);
      const groan =
        sawOsc(sweepPhase(120, 78, t, 0.48)) * 0.28 * expEnv(t, 0.04, 4.4);
      const tEcho = Math.max(0, t - 0.24);
      const echo =
        t > 0.24
          ? deterministicNoise(i, 349) * 0.12 * expEnv(tEcho, 0.02, 4.8)
          : 0;
      samples[i] = scrape + whisper + groan + echo;
    }
    applyBiquadLowpass(samples, 1150);
    normalizePeak(samples, 0.85);
    return samples;
  }

  if (recipeKey === 'distant_silhouette') {
    // Eerie low sawtooth formant moan + dissonant minor-second shimmer + corridor breath tail
    const dur = 1.6;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const moan =
        sawOsc(sweepPhase(128, 94, t, 1.35)) * 0.34 * expEnv(t, 0.14, 2.2);
      const shimmerA =
        Math.sin(sweepPhase(590, 510, t, 1.15)) * 0.18 * expEnv(t, 0.12, 2.5);
      const shimmerB =
        Math.sin(sweepPhase(625, 540, t, 1.15)) * 0.16 * expEnv(t, 0.16, 2.6);
      const tBreath = Math.max(0, t - 0.08);
      const breath =
        t > 0.08
          ? deterministicNoise(i, 353) * 0.26 * expEnv(tBreath, 0.1, 2.4)
          : 0;
      samples[i] = moan + shimmerA + shimmerB + breath;
    }
    applyBiquadLowpass(samples, 1550);
    normalizePeak(samples, 0.86);
    return samples;
  }

  if (recipeKey === 'light_flicker') {
    // Crisp relay switch snap + 118 Hz fluorescent ballast buzz + corridor reflection
    const dur = 0.65;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const snap =
        (deterministicNoise(i, 359) * 0.55 +
          Math.sin(sweepPhase(1850, 740, t, 0.07)) * 0.28) *
        expEnv(t, 0.002, 28.0);
      const tBuzz = Math.max(0, t - 0.03);
      const buzz =
        t > 0.03
          ? (sawOsc(sweepPhase(118, 92, tBuzz, 0.38)) * 0.3 +
              Math.sin(2 * Math.PI * 236 * tBuzz) * 0.12) *
            expEnv(tBuzz, 0.008, 6.2) *
            (0.65 + 0.35 * Math.sin(2 * Math.PI * 26 * tBuzz))
          : 0;
      const tRefl = Math.max(0, t - 0.14);
      const refl =
        t > 0.14
          ? deterministicNoise(i, 367) * 0.1 * expEnv(tRefl, 0.014, 7.5)
          : 0;
      samples[i] = snap + buzz + refl;
    }
    applyBiquadLowpass(samples, 2600);
    normalizePeak(samples, 0.86);
    return samples;
  }

  if (recipeKey === 'blackout') {
    // Heavy breaker relay drop + dying low ballast buzz + dark room decay
    const dur = 1.05;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const breaker =
        (Math.sin(sweepPhase(280, 68, t, 0.14)) * 0.52 +
          deterministicNoise(i, 373) * 0.46) *
        expEnv(t, 0.002, 16.0);
      const tBuzz = Math.max(0, t - 0.04);
      const dyingBuzz =
        t > 0.04
          ? (sawOsc(sweepPhase(118, 52, tBuzz, 0.82)) * 0.34 +
              triOsc(sweepPhase(78, 38, tBuzz, 0.85)) * 0.28) *
            expEnv(tBuzz, 0.012, 3.2)
          : 0;
      const tDark = Math.max(0, t - 0.22);
      const darkTail =
        t > 0.22
          ? deterministicNoise(i, 379) * 0.11 * expEnv(tDark, 0.025, 4.0)
          : 0;
      samples[i] = breaker + dyingBuzz + darkTail;
    }
    applyBiquadLowpass(samples, 1400);
    normalizePeak(samples, 0.9);
    return samples;
  }

  if (recipeKey === 'presence_warning') {
    // Non-directional low ominous swell + double sub-thump (never leaks enemy position)
    const dur = 1.5;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const swell =
        sawOsc(sweepPhase(72, 48, t, 1.4)) * 0.34 * expEnv(t, 0.22, 2.2);
      const thump1 =
        Math.sin(sweepPhase(62, 32, t, 0.34)) * 0.46 * expEnv(t, 0.012, 6.2);
      const t2 = Math.max(0, t - 0.5);
      const thump2 =
        t > 0.5
          ? Math.sin(sweepPhase(58, 30, t2, 0.36)) * 0.42 * expEnv(t2, 0.012, 5.8)
          : 0;
      const pressure =
        deterministicNoise(i, 383) * 0.14 * expEnv(t, 0.18, 2.4);
      samples[i] = swell + thump1 + thump2 + pressure;
    }
    applyBiquadLowpass(samples, 380);
    normalizePeak(samples, 0.9);
    return samples;
  }

  if (recipeKey === 'scripted_scare:1') {
    // Beat 1: Deep vault power-down drop + sharp metallic shriek + enclosure echo
    const dur = 1.15;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const powerDrop =
        (sawOsc(sweepPhase(110, 36, t, 1.0)) * 0.46 +
          Math.sin(sweepPhase(82, 28, t, 0.95)) * 0.38) *
        expEnv(t, 0.01, 2.8);
      const tShriek = Math.max(0, t - 0.06);
      const shriek =
        t > 0.06
          ? (sawOsc(sweepPhase(1480, 620, tShriek, 0.52)) * 0.34 +
              Math.sin(sweepPhase(1540, 660, tShriek, 0.48)) * 0.22 +
              deterministicNoise(i, 389) * 0.28) *
            expEnv(tShriek, 0.005, 5.8)
          : 0;
      const tEcho = Math.max(0, t - 0.3);
      const echo =
        t > 0.3
          ? deterministicNoise(i, 397) * 0.12 * expEnv(tEcho, 0.02, 4.2)
          : 0;
      samples[i] = powerDrop + shriek + echo;
    }
    applyBiquadLowpass(samples, 2900);
    normalizePeak(samples, 0.92);
    return samples;
  }

  if (recipeKey === 'scripted_scare:2') {
    // Beat 2: Sharp metallic corridor scrape + dissonant shimmer + hallway reflections
    const dur = 0.85;
    const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const scrape =
        (sawOsc(sweepPhase(980, 410, t, 0.36)) * 0.36 +
          Math.sin(sweepPhase(1035, 445, t, 0.34)) * 0.24 +
          deterministicNoise(i, 401) * 0.42) *
        expEnv(t, 0.003, 7.6);
      const tEcho1 = Math.max(0, t - 0.15);
      const echo1 =
        t > 0.15
          ? deterministicNoise(i, 409) * 0.16 * expEnv(tEcho1, 0.014, 6.2)
          : 0;
      const tEcho2 = Math.max(0, t - 0.32);
      const echo2 =
        t > 0.32
          ? deterministicNoise(i, 419) * 0.09 * expEnv(tEcho2, 0.022, 4.8)
          : 0;
      samples[i] = scrape + echo1 + echo2;
    }
    applyOnePoleHighpass(samples, 180);
    applyBiquadLowpass(samples, 2400);
    normalizePeak(samples, 0.9);
    return samples;
  }

  // scripted_scare:3 — Relay restoration hum + darkened enclosure tail
  const dur = 0.72;
  const samples = new Float32Array(Math.floor(dur * SAMPLE_RATE));
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const hum =
      (triOsc(sweepPhase(62, 110, t, 0.48)) * 0.52 +
        Math.sin(sweepPhase(124, 220, t, 0.46)) * 0.24) *
      expEnv(t, 0.04, 3.8);
    const tTail = Math.max(0, t - 0.18);
    const tail =
      t > 0.18
        ? deterministicNoise(i, 421) * 0.12 * expEnv(tTail, 0.018, 5.4)
        : 0;
    samples[i] = hum + tail;
  }
  applyBiquadLowpass(samples, 620);
  normalizePeak(samples, 0.85);
  return samples;
}

export class HorrorDirectorAudioController {
  constructor(initialSettings = {}, callbacks = {}) {
    this._disposed = false;
    this._backgrounded = false;
    this._paused = false;
    this._audioModeConfigured = false;
    this._masterVolume = clampUnit(
      initialSettings?.master,
      AUDIO_DEFAULTS.master
    );
    this._ambienceVolume = clampUnit(
      initialSettings?.ambience,
      AUDIO_DEFAULTS.ambience
    );
    this._effectsVolume = clampUnit(
      initialSettings?.effects,
      AUDIO_DEFAULTS.effects
    );
    this._muted =
      typeof initialSettings?.muted === 'boolean'
        ? initialSettings.muted
        : AUDIO_DEFAULTS.muted;
    this._subtitlesEnabled =
      typeof initialSettings?.subtitles === 'boolean'
        ? initialSettings.subtitles
        : Boolean(AUDIO_DEFAULTS.subtitles ?? true);
    this._onSubtitle =
      typeof callbacks?.onSubtitle === 'function' ? callbacks.onSubtitle : null;

    this._rawSamplesCache = Object.create(null);
    this._dataUris = Object.create(null);
    this._playerPool = new Map();
    this._playTokens = Object.create(null);
    // Maps eventType -> { cueKey, expiresAtMs, webStop }
    this._activeByEventType = new Map();
    this._spatialScratch = {
      gain: 0,
      distance: 0,
      wallCount: 0,
      muffleBand: OCCLUSION_MUFFLE_BANDS.CLEAR,
      lowpassCutoff: 18000,
    };
    this._subtitleCooldowns = Object.create(null);
    this._webCtx = null;
  }

  _computeBusGain(bus = 'effects') {
    if (this._muted) return 0;
    const channel =
      bus === 'ambience' ? this._ambienceVolume : this._effectsVolume;
    return clampUnit(this._masterVolume * channel, 0);
  }

  setVolumeSettings({ master, ambience, effects, muted, subtitles } = {}) {
    if (typeof master === 'number' && Number.isFinite(master)) {
      this._masterVolume = clampUnit(master, this._masterVolume);
    }
    if (typeof ambience === 'number' && Number.isFinite(ambience)) {
      this._ambienceVolume = clampUnit(ambience, this._ambienceVolume);
    }
    if (typeof effects === 'number' && Number.isFinite(effects)) {
      this._effectsVolume = clampUnit(effects, this._effectsVolume);
    }
    if (typeof muted === 'boolean') {
      this._muted = muted;
    }
    if (typeof subtitles === 'boolean') {
      this._subtitlesEnabled = subtitles;
      if (!subtitles) {
        this.clearRecentSubtitles();
      }
    }

    if (
      this._muted ||
      (this._computeBusGain('effects') <= MIN_AUDIBLE_GAIN &&
        this._computeBusGain('ambience') <= MIN_AUDIBLE_GAIN)
    ) {
      this.stopAll({ immediate: true });
    }
  }

  clearRecentSubtitles() {
    this._subtitleCooldowns = Object.create(null);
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

  _getRawSamples(recipeKey) {
    if (this._rawSamplesCache[recipeKey]) {
      return this._rawSamplesCache[recipeKey];
    }
    const samples = synthesizeHorrorCueSamples(recipeKey);
    this._rawSamplesCache[recipeKey] = samples;
    return samples;
  }

  _getDataUri(recipeKey, muffleBand = OCCLUSION_MUFFLE_BANDS.CLEAR) {
    const band =
      muffleBand === OCCLUSION_MUFFLE_BANDS.DEEP_MUFFLED
        ? OCCLUSION_MUFFLE_BANDS.DEEP_MUFFLED
        : muffleBand === OCCLUSION_MUFFLE_BANDS.MUFFLED
          ? OCCLUSION_MUFFLE_BANDS.MUFFLED
          : OCCLUSION_MUFFLE_BANDS.CLEAR;
    const key = `${recipeKey}:b${band}`;
    if (this._dataUris[key]) {
      return this._dataUris[key];
    }
    const base = this._getRawSamples(recipeKey);
    const filtered = applyOcclusionMuffleToSamples(base, band, SAMPLE_RATE);
    const uri = encodeMonoWavDataUri(filtered);
    this._dataUris[key] = uri;
    return uri;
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

  _getOrCreatePlayer(cueKey, recipeKey, muffleBand) {
    if (this._disposed || typeof createAudioPlayer !== 'function') {
      return null;
    }
    const existing = this._playerPool.get(cueKey);
    if (existing) {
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
      const uri = this._getDataUri(recipeKey, muffleBand);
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

  _playWebSynth(recipeKey, gain, lowpassCutoff = 18000) {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return null;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      if (!this._webCtx) {
        this._webCtx = new AudioCtx();
      }
      const ctx = this._webCtx;
      if (ctx.state === 'suspended') {
        ctx.resume?.().catch?.(() => {});
      }
      const samples = this._getRawSamples(recipeKey);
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
      return () => {
        try {
          gainNode.gain.value = 0;
          source.stop?.();
          source.disconnect?.();
        } catch {
          // Ignore already-stopped web source errors.
        }
      };
    } catch {
      return null;
    }
  }

  _emitSubtitle(id, text, priority, nowMs, cooldownMs = 1800) {
    if (!this._subtitlesEnabled || !this._onSubtitle || !text) return;
    const lastMs = this._subtitleCooldowns[id] || -Infinity;
    if (nowMs - lastMs < cooldownMs) return;
    this._subtitleCooldowns[id] = nowMs;
    try {
      this._onSubtitle({
        id,
        text,
        category: 'horror',
        priority,
      });
    } catch {
      // Isolate subtitle consumer errors from audio pipeline.
    }
  }

  _stopEntry(entry) {
    if (!entry) return;
    if (typeof entry.webStop === 'function') {
      entry.webStop();
      entry.webStop = null;
    }
    const cueKey = entry.cueKey;
    if (cueKey) {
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

  /**
   * Stops active HorrorDirector audio for a specific `eventType` (or all if null).
   */
  stopActive({ eventType = null, immediate = true } = {}) {
    if (eventType) {
      const existing = this._activeByEventType.get(eventType);
      if (existing) {
        this._activeByEventType.delete(eventType);
        this._stopEntry(existing);
      }
      return;
    }
    this.stopAll({ immediate });
  }

  /**
   * Plays a HorrorDirector audio cue matching Web `HorrorAudioEngine.playHorrorDirectorCue`.
   *
   * Accepts either:
   * - `playCue({ type, worldPos, meta, listenerPos, maze })`
   * - `playHorrorDirectorCue(eventType, worldPos, meta, context)`
   */
  playCue(payload = {}) {
    if (
      this._disposed ||
      this._backgrounded ||
      this._paused ||
      !payload ||
      typeof payload !== 'object'
    ) {
      return false;
    }

    const eventType = payload.type || payload.eventType;
    if (!eventType || typeof eventType !== 'string') {
      return false;
    }

    const meta = payload.meta && typeof payload.meta === 'object' ? payload.meta : {};
    const worldPos = payload.worldPos || null;
    const listenerPos = payload.listenerPos || null;
    const maze = payload.maze || null;
    const nowMs = Date.now();

    let recipeKey = null;
    let bus = 'effects';
    let isPositional = false;
    let maxDistance = 24;
    let gainScale = 0.72;
    let durationMs = 900;

    if (eventType === HORROR_DIRECTOR_CUE_TYPES.ENVIRONMENTAL_SOUND) {
      const variant = Math.abs(Math.floor(Number(meta.variant ?? 0))) % 3;
      recipeKey = `environmental_sound:${variant}`;
      bus = 'ambience';
      isPositional = Boolean(worldPos);
      maxDistance = 24;
      gainScale = 0.78;
      durationMs = 950;
    } else if (eventType === HORROR_DIRECTOR_CUE_TYPES.DISTANT_SILHOUETTE) {
      // Cancel any prior silhouette cue before starting a new one (Web parity)
      this.stopActive({
        eventType: HORROR_DIRECTOR_CUE_TYPES.DISTANT_SILHOUETTE,
        immediate: true,
      });
      recipeKey = 'distant_silhouette';
      bus = 'effects';
      isPositional = Boolean(worldPos);
      maxDistance = 24;
      gainScale = 0.74;
      durationMs = 1600;
    } else if (eventType === HORROR_DIRECTOR_CUE_TYPES.LIGHT_FLICKER) {
      this.stopActive({
        eventType: HORROR_DIRECTOR_CUE_TYPES.LIGHT_FLICKER,
        immediate: true,
      });
      this.stopActive({
        eventType: HORROR_DIRECTOR_CUE_TYPES.BLACKOUT,
        immediate: true,
      });
      recipeKey = 'light_flicker';
      bus = 'effects';
      isPositional = false;
      gainScale = 0.66;
      durationMs = 650;
    } else if (eventType === HORROR_DIRECTOR_CUE_TYPES.BLACKOUT) {
      this.stopActive({
        eventType: HORROR_DIRECTOR_CUE_TYPES.LIGHT_FLICKER,
        immediate: true,
      });
      this.stopActive({
        eventType: HORROR_DIRECTOR_CUE_TYPES.BLACKOUT,
        immediate: true,
      });
      recipeKey = 'blackout';
      bus = 'effects';
      isPositional = false;
      gainScale = 0.76;
      durationMs = 1050;
    } else if (eventType === HORROR_DIRECTOR_CUE_TYPES.PRESENCE_WARNING) {
      // Deliberately non-positional: never leaks enemy world coordinates
      this.stopActive({
        eventType: HORROR_DIRECTOR_CUE_TYPES.PRESENCE_WARNING,
        immediate: true,
      });
      const tension = clampUnit(Number(meta.tension ?? 0.6), 0.6);
      recipeKey = 'presence_warning';
      bus = 'effects';
      isPositional = false;
      gainScale = 0.52 + tension * 0.34;
      durationMs = 1500;
    } else if (eventType === HORROR_DIRECTOR_CUE_TYPES.SCRIPTED_SCARE) {
      const rawBeat = Math.floor(Number(meta.beat ?? 1));
      const beat = rawBeat === 2 ? 2 : rawBeat === 3 ? 3 : 1;
      recipeKey = `scripted_scare:${beat}`;
      bus = 'effects';
      isPositional = false;
      gainScale = beat === 1 ? 0.84 : beat === 2 ? 0.8 : 0.68;
      durationMs = beat === 1 ? 1150 : beat === 2 ? 850 : 720;
    } else {
      return false;
    }

    let spatialGain = 1;
    let spatialDistance = 0;
    let muffleBand = OCCLUSION_MUFFLE_BANDS.CLEAR;
    let lowpassCutoff = 18000;

    if (isPositional && listenerPos && worldPos) {
      const spatial = computeSpatialWallAttenuation(listenerPos, worldPos, {
        maxDistance,
        refDistance: 2.2,
        rolloff: 1.25,
        wallAttBase: 0.48,
        minOcclusionGain: 0.08,
        maze,
        out: this._spatialScratch,
      });
      spatialGain = spatial.gain;
      spatialDistance = spatial.distance;
      muffleBand = spatial.muffleBand;
      lowpassCutoff = spatial.lowpassCutoff;
    }

    const isSpatiallyAudible =
      !isPositional ||
      (Number.isFinite(spatialGain) &&
        spatialGain > SPATIAL_AUDIBILITY_GAIN_THRESHOLD &&
        spatialDistance < maxDistance);

    const subtitle = resolveHorrorDirectorSubtitle(eventType, meta);
    if (subtitle && isSpatiallyAudible) {
      const subId =
        eventType === HORROR_DIRECTOR_CUE_TYPES.SCRIPTED_SCARE
          ? `horror:${eventType}:${Number(meta.beat ?? 1)}`
          : `horror:${eventType}`;
      this._emitSubtitle(subId, subtitle.text, subtitle.priority, nowMs, 1800);
    }

    if (isPositional && !isSpatiallyAudible) {
      return false;
    }

    const busGain = this._computeBusGain(bus);
    if (busGain <= MIN_AUDIBLE_GAIN) {
      return false;
    }

    const finalGain = clampUnit(busGain * spatialGain * gainScale, 0);
    if (finalGain <= MIN_AUDIBLE_GAIN) {
      return false;
    }

    const cueKey = `${recipeKey}:b${muffleBand}`;

    if (Platform.OS === 'web') {
      const webStop = this._playWebSynth(recipeKey, finalGain, lowpassCutoff);
      if (webStop) {
        this._activeByEventType.set(eventType, {
          cueKey,
          expiresAtMs: nowMs + durationMs,
          webStop,
        });
        return true;
      }
    }

    if (typeof createAudioPlayer !== 'function') {
      return false;
    }

    this._ensureAudioModeConfigured();
    const player = this._getOrCreatePlayer(cueKey, recipeKey, muffleBand);
    if (!player) return false;

    const token = (this._playTokens[cueKey] = (this._playTokens[cueKey] || 0) + 1);
    this._activeByEventType.set(eventType, {
      cueKey,
      expiresAtMs: nowMs + durationMs,
      webStop: null,
    });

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
        // Isolate native playback errors from gameplay simulation.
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

  /**
   * Direct HorrorDirector.setAudioEngine() compatible adapter method.
   */
  playHorrorDirectorCue(eventType, worldPos = null, meta = {}, context = null) {
    return this.playCue({
      type: eventType,
      worldPos,
      meta,
      listenerPos: context?.listenerPos || null,
      maze: context?.maze || null,
    });
  }

  _silenceActivePlayers() {
    for (const entry of this._activeByEventType.values()) {
      this._stopEntry(entry);
    }
    this._activeByEventType.clear();
    const keys = Object.keys(this._playTokens);
    for (let i = 0; i < keys.length; i += 1) {
      this._playTokens[keys[i]] = (this._playTokens[keys[i]] || 0) + 1;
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
      for (const entry of this._activeByEventType.values()) {
        this._stopEntry(entry);
      }
      this._activeByEventType.clear();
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

export default HorrorDirectorAudioController;
