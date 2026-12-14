/**
 * Procedural Collectible & Objective SFX Controller for THE ABYSS (Android / Expo).
 *
 * Zero external binary assets: generates crisp mono 16-bit PCM WAV buffers at
 * 22.05 kHz encoded as data URIs for native `expo-audio`, and plays low-latency
 * Web Audio synthesis directly when running in web previews.
 *
 * Cues implemented per `COLLECTIBLES_VISUAL_REFERENCE.md`:
 * - `keycard`: crystalline ascending harmonic chime
 * - `gate_unlock`: resonant dual-tone gate unlock chord
 * - `soul_shards`: soft high shimmer
 * - `health_capsule` / `energy_cell`: gentle restorative chime
 * - `flare_ammo`: metallic brass-like shell load click/thud
 * - `echo_reveal`: ascending sonar reveal
 * - `echo_pulse`: deep resonant sonar wave
 * - `ability`: ethereal ability activation sweep
 * - `warding_charm`: warm protective shield resonance
 * - `rejected`: low muted thud
 */

import { Platform } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AUDIO_DEFAULTS } from '../../theme/tokens';

const SAMPLE_RATE = 22050;
const MIN_AUDIBLE_GAIN = 0.0005;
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
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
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

function synthesizeNoteWave(durationSec, renderFn) {
  const length = Math.max(1, Math.floor(durationSec * SAMPLE_RATE));
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const t = i / SAMPLE_RATE;
    samples[i] = renderFn(t, durationSec);
  }
  return encodeMonoWavDataUri(samples);
}

function expEnv(t, attack, decay) {
  if (t < 0) return 0;
  const a = attack > 0 ? Math.min(1, t / attack) : 1;
  return a * Math.exp(-Math.max(0, t - attack) * decay);
}

const CUE_SPECS = Object.freeze({
  soul_shards: {
    duration: 0.24,
    subtitle: '[Soul Shard shimmer]',
    render: (t) =>
      (Math.sin(2 * Math.PI * 1046.5 * t) * 0.42 +
        Math.sin(2 * Math.PI * 1567.98 * t) * 0.28) *
      expEnv(t, 0.008, 12),
  },
  health_capsule: {
    duration: 0.28,
    subtitle: '[Health Capsule chime]',
    render: (t) => {
      const f = t < 0.1 ? 523.25 : 659.25;
      return (
        Math.sin(2 * Math.PI * f * t) * 0.48 * expEnv(t, 0.01, 9) +
        Math.sin(2 * Math.PI * f * 2 * t) * 0.14 * expEnv(t, 0.01, 14)
      );
    },
  },
  energy_cell: {
    duration: 0.26,
    subtitle: '[Energy Cell recharge]',
    render: (t) => {
      const sweep = 440 + t * 1400;
      return (
        (Math.sin(2 * Math.PI * sweep * t) * 0.4 +
          Math.sin(2 * Math.PI * 880 * t) * 0.22) *
        expEnv(t, 0.008, 10)
      );
    },
  },
  flare_ammo: {
    duration: 0.18,
    subtitle: '[Flare canister metallic click]',
    render: (t) => {
      const click =
        Math.sin(2 * Math.PI * (340 - t * 900) * t) * 0.45 * expEnv(t, 0.003, 24);
      const clink =
        t > 0.055
          ? Math.sin(2 * Math.PI * 1820 * (t - 0.055)) *
            0.25 *
            expEnv(t - 0.055, 0.002, 28)
          : 0;
      return click + clink;
    },
  },
  keycard: {
    duration: 0.42,
    subtitle: '[Resonance Keycard chime]',
    render: (t) => {
      const n1 = Math.sin(2 * Math.PI * 587.33 * t) * expEnv(t, 0.008, 10);
      const n2 =
        t > 0.09
          ? Math.sin(2 * Math.PI * 880 * (t - 0.09)) *
            expEnv(t - 0.09, 0.008, 9)
          : 0;
      const n3 =
        t > 0.18
          ? Math.sin(2 * Math.PI * 1174.66 * (t - 0.18)) *
            expEnv(t - 0.18, 0.008, 8)
          : 0;
      return (n1 + n2 + n3) * 0.35;
    },
  },
  gate_unlock: {
    duration: 0.56,
    subtitle: '[Resonance Exit Gate unlocked]',
    render: (t) => {
      const bass = Math.sin(2 * Math.PI * 146.83 * t) * 0.42 * expEnv(t, 0.02, 4.5);
      const chord =
        (Math.sin(2 * Math.PI * 440 * t) * 0.24 +
          Math.sin(2 * Math.PI * 554.37 * t) * 0.22 +
          Math.sin(2 * Math.PI * 659.25 * t) * 0.22) *
        expEnv(t, 0.03, 5.2);
      return bass + chord;
    },
  },
  echo_reveal: {
    duration: 0.38,
    subtitle: '[Echo Reveal sonar chime]',
    render: (t) =>
      (Math.sin(2 * Math.PI * 659.25 * t) * 0.3 +
        Math.sin(2 * Math.PI * 987.77 * t) * 0.28) *
      expEnv(t, 0.015, 7.2),
  },
  echo_pulse: {
    duration: 0.44,
    subtitle: '[Echo Pulse wave]',
    render: (t) => {
      const sub = Math.sin(2 * Math.PI * (240 - t * 180) * t) * 0.44;
      const ping = Math.sin(2 * Math.PI * 740 * t) * 0.24;
      return (sub + ping) * expEnv(t, 0.012, 6.2);
    },
  },
  warding_charm: {
    duration: 0.36,
    subtitle: '[Warding Charm resonance]',
    render: (t) =>
      (Math.sin(2 * Math.PI * 493.88 * t) * 0.35 +
        Math.sin(2 * Math.PI * 739.99 * t) * 0.25) *
      expEnv(t, 0.015, 7.5),
  },
  ability: {
    duration: 0.34,
    subtitle: '[Ability activated]',
    render: (t) => {
      const freq = 480 + t * 520;
      return (
        (Math.sin(2 * Math.PI * freq * t) * 0.36 +
          Math.sin(2 * Math.PI * (freq * 1.5) * t) * 0.18) *
        expEnv(t, 0.012, 8.0)
      );
    },
  },
  rejected: {
    duration: 0.2,
    subtitle: '[Action blocked]',
    render: (t) =>
      Math.sin(2 * Math.PI * (145 - t * 180) * t) * 0.45 * expEnv(t, 0.005, 16),
  },
});

export function getCollectibleSfxCueForItem(type) {
  switch (type) {
    case 'soul_shards':
      return 'soul_shards';
    case 'health_capsule':
      return 'health_capsule';
    case 'energy_cell':
      return 'energy_cell';
    case 'flare_ammo':
      return 'flare_ammo';
    case 'resonance_keycard':
    case 'keycard':
      return 'keycard';
    case 'gate_unlocked':
    case 'gate_unlock':
      return 'gate_unlock';
    case 'echo_reveal':
      return 'echo_reveal';
    case 'echo_pulse':
      return 'echo_pulse';
    case 'warding_charm':
    case 'warding_absorb':
      return 'warding_charm';
    case 'rejected':
    case 'locked_exit':
      return 'rejected';
    default:
      return 'ability';
  }
}

export function getCollectibleSfxSubtitle(cueKey) {
  return CUE_SPECS[cueKey]?.subtitle || null;
}

export class CollectibleSfxController {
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
    this._players = {};
    this._playTokens = {};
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
      // Ignore audio mode errors.
    }
  }

  _getDataUri(cueKey) {
    if (this._dataUris[cueKey]) {
      return this._dataUris[cueKey];
    }
    const spec = CUE_SPECS[cueKey] || CUE_SPECS.ability;
    const uri = synthesizeNoteWave(spec.duration, spec.render);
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
      const spec = CUE_SPECS[cueKey] || CUE_SPECS.ability;
      const length = Math.max(1, Math.floor(spec.duration * SAMPLE_RATE));
      const audioBuffer = ctx.createBuffer(1, length, SAMPLE_RATE);
      const data = audioBuffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = spec.render(i / SAMPLE_RATE, spec.duration);
      }
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      const gainNode = ctx.createGain();
      gainNode.gain.value = clampUnit(gain * 0.75, 0);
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
      const uri = this._getDataUri(cueKey);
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

  playCue(itemOrCueKey, options = {}) {
    if (this._disposed || this._backgrounded || options?.paused) {
      return false;
    }
    const gain = this._computeEffectiveGain();
    if (gain <= MIN_AUDIBLE_GAIN) {
      return false;
    }
    const cueKey = CUE_SPECS[itemOrCueKey]
      ? itemOrCueKey
      : getCollectibleSfxCueForItem(itemOrCueKey);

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
        this._playTokens[cueKey] !== token
      ) {
        return;
      }
      try {
        player.muted = Boolean(this._muted);
        player.volume = this._computeEffectiveGain();
        player.play?.();
      } catch {
        // Never allow SFX errors to disrupt gameplay.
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

export default CollectibleSfxController;
