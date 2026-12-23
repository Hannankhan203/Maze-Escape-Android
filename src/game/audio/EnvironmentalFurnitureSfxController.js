/**
 * Procedural Environmental Furniture SFX Controller for THE ABYSS (Android / Expo).
 *
 * Zero external binary audio assets: synthesizes subtle, low-level industrial
 * furniture cues on demand as mono 16-bit PCM WAV data URIs at 22.05 kHz for
 * native `expo-audio`, with a low-latency Web Audio fallback for web previews.
 *
 * Strictly distance-attenuated (`<= 12m`) and rate-limited (`>= 2.4s` ambient
 * cooldown; `>= 0.8s` discrete impact cooldown) so ambient creaks and rattles
 * remain unsettling and atmospheric without ever cluttering gameplay audio.
 */

import { Platform } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AUDIO_DEFAULTS } from '../../theme/tokens';

const SAMPLE_RATE = 22050;
const MIN_AUDIBLE_GAIN = 0.001;
const MAX_AUDIBLE_DISTANCE = 12.0;
const AMBIENT_COOLDOWN_MS = 2400;
const IMPACT_COOLDOWN_MS = 800;
const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function clampUnit(value, fallback = 0) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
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

function deterministicNoise(index, salt = 17) {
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

function synthesizeCueSamples(spec) {
  const length = Math.max(1, Math.floor(spec.duration * SAMPLE_RATE));
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    samples[i] = spec.render(i / SAMPLE_RATE, i, spec.duration);
  }
  return samples;
}

const DISCRETE_IMPACT_CUES = new Set([
  'chair_tip_full',
  'chair_overturned_settle',
  'desk_joint_snap',
  'cabinet_drawer_settle',
]);

const FURNITURE_CUE_SPECS = Object.freeze({
  chair_tip_full: {
    duration: 0.44,
    gainScale: 0.58,
    render: (t, i) => {
      const scrape =
        deterministicNoise(i, 11) * 0.22 * expEnv(t, 0.02, 10) * Math.sin(2 * Math.PI * 240 * t);
      const thudT = t - 0.14;
      const thud =
        thudT > 0
          ? (Math.sin(2 * Math.PI * (96 - thudT * 110) * thudT) * 0.65 +
              deterministicNoise(i, 23) * 0.32) *
            expEnv(thudT, 0.004, 15)
          : 0;
      const clatterT = t - 0.25;
      const clatter =
        clatterT > 0
          ? (Math.sin(2 * Math.PI * 190 * clatterT) * 0.28 +
              deterministicNoise(i, 37) * 0.16) *
            expEnv(clatterT, 0.003, 22)
          : 0;
      return scrape + thud + clatter;
    },
  },
  chair_wobble: {
    duration: 0.24,
    gainScale: 0.34,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * (168 + Math.sin(t * 24) * 18) * t) * 0.36 +
        deterministicNoise(i, 41) * 0.12) *
      expEnv(t, 0.02, 11),
  },
  chair_overturned_settle: {
    duration: 0.28,
    gainScale: 0.42,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * (128 - t * 80) * t) * 0.44 +
        deterministicNoise(i, 53) * 0.26) *
      expEnv(t, 0.008, 14),
  },
  chair_overturned_creak: {
    duration: 0.26,
    gainScale: 0.32,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * (152 + t * 55) * t) * 0.34 +
        deterministicNoise(i, 61) * 0.1) *
      expEnv(t, 0.025, 10),
  },
  desk_joint_snap: {
    duration: 0.22,
    gainScale: 0.48,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * (240 - t * 420) * t) * 0.45 +
        deterministicNoise(i, 71) * 0.42) *
      expEnv(t, 0.002, 24),
  },
  desk_creak: {
    duration: 0.32,
    gainScale: 0.32,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * (135 + Math.sin(t * 16) * 22) * t) * 0.38 +
        deterministicNoise(i, 79) * 0.11) *
      expEnv(t, 0.03, 8.5),
  },
  desk_paper_flutter: {
    duration: 0.22,
    gainScale: 0.26,
    render: (t, i) =>
      deterministicNoise(i, 89) *
      (0.32 * Math.sin(2 * Math.PI * 18 * t) + 0.32) *
      expEnv(t, 0.015, 12),
  },
  cabinet_drawer_rail: {
    duration: 0.34,
    gainScale: 0.36,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * (410 + t * 90) * t) * 0.22 +
        Math.sin(2 * Math.PI * 825 * t) * 0.14 +
        deterministicNoise(i, 97) * 0.18) *
      expEnv(t, 0.02, 8.5),
  },
  cabinet_panel_vibrate: {
    duration: 0.3,
    gainScale: 0.32,
    render: (t) =>
      (Math.sin(2 * Math.PI * 112 * t) * 0.36 +
        Math.sin(2 * Math.PI * 228 * t) * 0.22) *
      (0.65 + 0.35 * Math.sin(2 * Math.PI * 26 * t)) *
      expEnv(t, 0.02, 9),
  },
  cabinet_drawer_settle: {
    duration: 0.26,
    gainScale: 0.42,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * (185 - t * 140) * t) * 0.4 +
        Math.sin(2 * Math.PI * 640 * t) * 0.18 +
        deterministicNoise(i, 107) * 0.22) *
      expEnv(t, 0.006, 15),
  },
  locker_hinge_creak: {
    duration: 0.36,
    gainScale: 0.34,
    render: (t) => {
      const f = 520 + Math.sin(t * 14) * 65 - t * 90;
      return (
        (Math.sin(2 * Math.PI * f * t) * 0.3 +
          Math.sin(2 * Math.PI * (f * 1.48) * t) * 0.16) *
        expEnv(t, 0.03, 7.2)
      );
    },
  },
  locker_door_settle: {
    duration: 0.26,
    gainScale: 0.38,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * 210 * t) * 0.32 +
        Math.sin(2 * Math.PI * 465 * t) * 0.24 +
        deterministicNoise(i, 127) * 0.16) *
      expEnv(t, 0.005, 14),
  },
  shelf_metal_resonance: {
    duration: 0.3,
    gainScale: 0.34,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * 310 * t) * 0.26 +
        Math.sin(2 * Math.PI * 690 * t) * 0.18 +
        deterministicNoise(i, 137) * 0.14) *
      expEnv(t, 0.01, 10),
  },
  barrel_metal_creak: {
    duration: 0.32,
    gainScale: 0.38,
    render: (t) =>
      (Math.sin(2 * Math.PI * (92 + Math.sin(t * 18) * 14) * t) * 0.48 +
        Math.sin(2 * Math.PI * 276 * t) * 0.16) *
      expEnv(t, 0.012, 9.5),
  },
  barrel_drip: {
    duration: 0.16,
    gainScale: 0.3,
    render: (t) => {
      const f = 680 + t * 2400;
      return Math.sin(2 * Math.PI * f * t) * 0.42 * expEnv(t, 0.004, 24);
    },
  },
});

export const MAX_CACHED_PLAYERS = 6;

export class EnvironmentalFurnitureSfxController {
  constructor(initialSettings = {}) {
    this._disposed = false;
    this._backgrounded = false;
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
    this._dataUris = {};
    this._players = new Map();
    this._activeUntilByCue = new Map();
    this._playTokens = {};
    this._webCtx = null;
    this._lastAmbientPlayMs = 0;
    this._lastImpactPlayMs = 0;
  }

  _computeBaseGain() {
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

    for (const player of this._players.values()) {
      if (!player) continue;
      try {
        player.muted = Boolean(this._muted);
        if (this._muted) {
          player.volume = 0;
        }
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
      // Ignore audio mode errors.
    }
  }

  _getDataUri(cueKey) {
    if (this._dataUris[cueKey]) {
      return this._dataUris[cueKey];
    }
    const spec = FURNITURE_CUE_SPECS[cueKey] || FURNITURE_CUE_SPECS.desk_creak;
    const uri = encodeMonoWavDataUri(synthesizeCueSamples(spec));
    this._dataUris[cueKey] = uri;
    return uri;
  }

  _playWebSynth(cueKey, gain) {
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
      const spec = FURNITURE_CUE_SPECS[cueKey] || FURNITURE_CUE_SPECS.desk_creak;
      const samples = synthesizeCueSamples(spec);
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

  _isPlayerActive(cueKey, player, nowMs = Date.now()) {
    if (!player) return false;
    try {
      if (player.playing === true) {
        return true;
      }
    } catch {
      return false;
    }
    const activeUntilMs = this._activeUntilByCue.get(cueKey) || 0;
    return activeUntilMs > nowMs;
  }

  _evictLeastRecentlyUsedInactivePlayer(nowMs = Date.now()) {
    for (const [candidateKey, candidatePlayer] of this._players.entries()) {
      if (this._isPlayerActive(candidateKey, candidatePlayer, nowMs)) {
        continue;
      }
      this._players.delete(candidateKey);
      this._activeUntilByCue.delete(candidateKey);
      this._playTokens[candidateKey] = (this._playTokens[candidateKey] || 0) + 1;
      this._releasePlayer(candidatePlayer);
      return true;
    }
    return false;
  }

  _getOrCreatePlayer(cueKey) {
    if (this._disposed || typeof createAudioPlayer !== 'function') {
      return null;
    }
    const existing = this._players.get(cueKey);
    if (existing) {
      this._players.delete(cueKey);
      this._players.set(cueKey, existing);
      return existing;
    }
    if (this._players.size >= MAX_CACHED_PLAYERS) {
      const evicted = this._evictLeastRecentlyUsedInactivePlayer(Date.now());
      if (!evicted) {
        return null;
      }
    }
    try {
      const uri = this._getDataUri(cueKey);
      const player = createAudioPlayer({ uri });
      if (!player) return null;
      player.loop = false;
      player.muted = Boolean(this._muted);
      player.volume = 0;
      this._players.set(cueKey, player);
      return player;
    } catch {
      return null;
    }
  }

  playFurnitureCue(payload = {}) {
    if (this._disposed || this._backgrounded || payload?.paused) {
      return false;
    }
    const cueKey = payload?.cue;
    const spec = FURNITURE_CUE_SPECS[cueKey];
    if (!spec) return false;

    const baseGain = this._computeBaseGain();
    if (baseGain <= MIN_AUDIBLE_GAIN) {
      return false;
    }

    const distance = Number.isFinite(payload.distance) ? payload.distance : 5.0;
    if (distance > MAX_AUDIBLE_DISTANCE) {
      return false;
    }

    const now = Date.now();
    const isImpact = DISCRETE_IMPACT_CUES.has(cueKey);
    if (isImpact) {
      if (now - this._lastImpactPlayMs < IMPACT_COOLDOWN_MS) {
        return false;
      }
      this._lastImpactPlayMs = now;
    } else {
      if (now - this._lastAmbientPlayMs < AMBIENT_COOLDOWN_MS) {
        return false;
      }
      this._lastAmbientPlayMs = now;
    }

    const distAtten = Math.max(0, 1 - distance / MAX_AUDIBLE_DISTANCE);
    const smoothAtten = distAtten * distAtten;
    const intensity = clampUnit(payload.intensity ?? 0.5, 0.5);
    const finalGain = clampUnit(
      baseGain * spec.gainScale * smoothAtten * (0.45 + 0.55 * intensity),
      0
    );
    if (finalGain <= MIN_AUDIBLE_GAIN) {
      return false;
    }

    if (Platform.OS === 'web' && this._playWebSynth(cueKey, finalGain)) {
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
        this._playTokens[cueKey] !== token
      ) {
        return;
      }
      try {
        player.muted = Boolean(this._muted);
        player.volume = finalGain;
        const durationMs = Math.max(
          0,
          Math.ceil((Number(spec.duration) || 0.5) * 1000)
        );
        this._activeUntilByCue.set(cueKey, Date.now() + durationMs);
        player.play?.();
      } catch {
        this._activeUntilByCue.delete(cueKey);
        // Never allow ambient SFX errors to disrupt gameplay.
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

  _releaseAllPlayers() {
    for (const [k, player] of this._players.entries()) {
      this._playTokens[k] = (this._playTokens[k] || 0) + 1;
      this._releasePlayer(player);
    }
    this._players.clear();
    this._activeUntilByCue.clear();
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
    this._dataUris = {};
    try {
      this._webCtx?.close?.();
    } catch {
      // Ignore Web Audio close errors.
    }
    this._webCtx = null;
  }
}

export default EnvironmentalFurnitureSfxController;
