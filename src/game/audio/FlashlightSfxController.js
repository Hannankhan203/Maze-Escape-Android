/**
 * Native Flashlight Toggle SFX Controller for THE ABYSS (Android / Expo).
 *
 * Reproduces the procedural Web Audio click cues from
 * `reference/web-pause-screen/source/src/game/three/audioSynthesis.js`
 * (`triggerFlashlightCue`) using bundled pre-synthesized 44.1 kHz PCM WAV
 * assets via `expo-audio`.
 *
 * Behavioral parity:
 * - Separate ON (850 -> 320 Hz thunk + 2200 Hz highpass snap) and OFF
 *   (620 -> 410 Hz thunk + 2200 Hz highpass snap) tactile cues.
 * - Routes through `effects` volume scaled by `master` and `muted`.
 * - Respects pause/background lifecycle cleanly and releases native players
 *   on dispose without ever blocking gameplay on audio errors.
 */

import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AUDIO_DEFAULTS } from '../../theme/tokens';
import { FLASHLIGHT_AUDIO_ASSETS } from './audioAssets';

const MIN_AUDIBLE_GAIN = 0.0005;

function clampUnit(value, fallback = 0) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function safeSetPlayerAudioState(player, volume, muted) {
  if (!player) return;
  try {
    player.muted = Boolean(muted);
  } catch {
    // Ignore disposed player mute errors.
  }
  try {
    player.volume = clampUnit(volume, 0);
  } catch {
    // Ignore disposed player volume errors.
  }
}

function safeReleasePlayer(player) {
  if (!player) return;
  try {
    player.volume = 0;
  } catch {
    // Ignore teardown errors.
  }
  try {
    if (typeof player.pause === 'function') {
      player.pause();
    }
  } catch {
    // Ignore teardown errors.
  }
  try {
    if (typeof player.remove === 'function') {
      player.remove();
    } else if (typeof player.release === 'function') {
      player.release();
    }
  } catch {
    // Ignore teardown errors.
  }
}

export class FlashlightSfxController {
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

    this._players = {
      on: null,
      off: null,
    };
    this._playTokens = {
      on: 0,
      off: 0,
    };
  }

  _computeEffectiveGain() {
    if (this._muted) return 0;
    return clampUnit(this._masterVolume * this._effectsVolume, 0);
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
      ).catch(() => {
        // Proceed safely if audio mode customization is unsupported.
      });
    } catch {
      // Ignore synchronous audio mode setup errors.
    }
  }

  _getOrCreatePlayer(key) {
    if (this._disposed || typeof createAudioPlayer !== 'function') {
      return null;
    }
    if (this._players[key]) {
      return this._players[key];
    }
    const assetDef = FLASHLIGHT_AUDIO_ASSETS[key];
    if (!assetDef?.source) {
      return null;
    }
    try {
      const player = createAudioPlayer(assetDef.source);
      if (!player) return null;
      player.loop = false;
      safeSetPlayerAudioState(
        player,
        this._computeEffectiveGain(),
        this._muted
      );
      this._players[key] = player;
      return player;
    } catch {
      return null;
    }
  }

  _syncPlayerVolumes() {
    const gain = this._computeEffectiveGain();
    const muted = Boolean(this._muted);
    safeSetPlayerAudioState(this._players.on, gain, muted);
    safeSetPlayerAudioState(this._players.off, gain, muted);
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
    this._syncPlayerVolumes();
  }

  playToggleCue(active, options = {}) {
    if (this._disposed || this._backgrounded) {
      return false;
    }
    if (options?.paused) {
      return false;
    }
    const gain = this._computeEffectiveGain();
    if (gain <= MIN_AUDIBLE_GAIN) {
      return false;
    }
    if (typeof createAudioPlayer !== 'function') {
      return false;
    }

    this._ensureAudioModeConfigured();

    const key = active ? 'on' : 'off';
    const player = this._getOrCreatePlayer(key);
    if (!player) {
      return false;
    }

    safeSetPlayerAudioState(player, gain, this._muted);
    const token = (this._playTokens[key] += 1);

    const startPlayback = () => {
      if (
        this._disposed ||
        this._backgrounded ||
        this._playTokens[key] !== token
      ) {
        return;
      }
      try {
        safeSetPlayerAudioState(
          player,
          this._computeEffectiveGain(),
          this._muted
        );
        player.play?.();
      } catch {
        // Never allow SFX errors to disrupt gameplay.
      }
    };

    try {
      if (typeof player.pause === 'function') {
        player.pause();
      }
    } catch {
      // Ignore pause errors before rewind.
    }

    try {
      if (typeof player.seekTo === 'function') {
        const seekResult = player.seekTo(0);
        if (seekResult && typeof seekResult.then === 'function') {
          seekResult.then(startPlayback).catch(startPlayback);
          return true;
        }
      }
    } catch {
      // Fall through to immediate playback if seekTo throws.
    }

    startPlayback();
    return true;
  }

  handleAppBackground() {
    this._backgrounded = true;
    this._playTokens.on += 1;
    this._playTokens.off += 1;
    safeReleasePlayer(this._players.on);
    safeReleasePlayer(this._players.off);
    this._players.on = null;
    this._players.off = null;
  }

  handleAppForeground() {
    this._backgrounded = false;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._playTokens.on += 1;
    this._playTokens.off += 1;
    safeReleasePlayer(this._players.on);
    safeReleasePlayer(this._players.off);
    this._players.on = null;
    this._players.off = null;
  }
}

export default FlashlightSfxController;
