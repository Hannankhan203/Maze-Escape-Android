/**
 * Native Pause Menu Ambience Controller for THE ABYSS (Android / Expo).
 *
 * Reproduces reference/web-pause-screen/source/src/game/three/PauseMenuAmbienceController.js
 * using the existing `expo-audio` architecture and bundled `.m4a` assets from
 * `assets/audio/start-screen/` with zero duplicate audio engines.
 *
 * Behavioral parity with web reference:
 * - Instant start (`startImmediate()`): no 1.6s Start-Screen fade-in.
 * - Instant stop (`stopImmediate()`): synchronous timer clearing + immediate
 *   silence and player release, resilient to rapid Pause/Resume toggling.
 * - Effective gain = `muted ? 0 : clamp(master, 0, 1) * clamp(ambience, 0, 1) * 0.80`.
 * - 3 continuous looping beds (industrial drone, ventilation pipes, dissonant tonal).
 * - 2 independent scheduled event channels:
 *   - Industrial (`metallic_knock`, `metal_scrape`, `pipe_resonance`, `structural_groan`):
 *     first delay 2200–4800 ms, next delay 6500–15000 ms.
 *   - Psychological (`breath_whisper`, `reversed_swell`, `dissonant_shimmer`):
 *     first delay 4500–9000 ms, next delay 9500–19000 ms.
 * - Concurrency caps: max 2 active events total, max 1 active event per channel.
 * - Live volume & mute synchronization from SettingsContext.
 * - Safe Android AppState background pause and foreground resume.
 */

import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AUDIO_DEFAULTS } from '../../theme/tokens';
import {
  INDUSTRIAL_EVENT_ASSETS,
  PSYCH_EVENT_ASSETS,
  START_AMBIENCE_BEDS,
} from './audioAssets';

export const BASE_PAUSE_AMBIENCE_GAIN = AUDIO_DEFAULTS.basePauseAmbienceGain;

const PAUSE_INDUSTRIAL_EVENT_IDS = Object.freeze([
  'metallic_knock',
  'metal_scrape',
  'pipe_resonance',
  'structural_groan',
]);

const PAUSE_PSYCH_EVENT_IDS = Object.freeze([
  'breath_whisper',
  'reversed_swell',
  'dissonant_shimmer',
]);

const PAUSE_INDUSTRIAL_EVENTS = Object.freeze(
  INDUSTRIAL_EVENT_ASSETS.filter((entry) =>
    PAUSE_INDUSTRIAL_EVENT_IDS.includes(entry.id)
  )
);

const PAUSE_PSYCH_EVENTS = Object.freeze(
  PSYCH_EVENT_ASSETS.filter((entry) =>
    PAUSE_PSYCH_EVENT_IDS.includes(entry.id)
  )
);

const INDUSTRIAL_FIRST_DELAY_RANGE_MS = Object.freeze([
  AUDIO_DEFAULTS.pauseIndustrialFirstDelayMs.min,
  AUDIO_DEFAULTS.pauseIndustrialFirstDelayMs.max,
]);
const INDUSTRIAL_NEXT_DELAY_RANGE_MS = Object.freeze([
  AUDIO_DEFAULTS.pauseIndustrialNextDelayMs.min,
  AUDIO_DEFAULTS.pauseIndustrialNextDelayMs.max,
]);
const PSYCH_FIRST_DELAY_RANGE_MS = Object.freeze([
  AUDIO_DEFAULTS.pausePsychFirstDelayMs.min,
  AUDIO_DEFAULTS.pausePsychFirstDelayMs.max,
]);
const PSYCH_NEXT_DELAY_RANGE_MS = Object.freeze([
  AUDIO_DEFAULTS.pausePsychNextDelayMs.min,
  AUDIO_DEFAULTS.pausePsychNextDelayMs.max,
]);

const MAX_CONCURRENT_EVENTS = AUDIO_DEFAULTS.maxConcurrentEventsTotal;
const EVENT_CLEANUP_BUFFER_MS = 900;
const MIN_AUDIBLE_GAIN = 0.0005;

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

function pickNonRepeating(pool, lastId) {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  if (pool.length === 1) return pool[0];

  const candidates = pool.filter((item) => item.id !== lastId);
  const source = candidates.length > 0 ? candidates : pool;
  return source[Math.floor(Math.random() * source.length)];
}

function safeSetPlayerAudioState(player, volume, muted) {
  if (!player) return;
  try {
    player.muted = Boolean(muted);
  } catch {
    // Ignore disposed player mute errors.
  }
  try {
    player.volume = clamp(volume, 0, 1);
  } catch {
    // Ignore disposed player volume errors.
  }
}

function safeReleasePlayer(player, statusSub = null) {
  if (statusSub && typeof statusSub.remove === 'function') {
    try {
      statusSub.remove();
    } catch {
      // Ignore already-removed listener errors.
    }
  }
  if (!player) return;
  try {
    player.volume = 0;
  } catch {
    // Ignore errors during teardown.
  }
  try {
    if (typeof player.pause === 'function') {
      player.pause();
    }
  } catch {
    // Ignore errors during teardown.
  }
  try {
    if (typeof player.remove === 'function') {
      player.remove();
    } else if (typeof player.release === 'function') {
      player.release();
    }
  } catch {
    // Ignore errors during teardown.
  }
}

export class PauseMenuAmbienceController {
  constructor() {
    this._active = false;
    this._backgrounded = false;
    this._disposed = false;
    this._audioModeConfigured = false;
    this._lifecycleId = 0;

    this._masterVolume = AUDIO_DEFAULTS.master;
    this._ambienceVolume = AUDIO_DEFAULTS.ambience;
    this._muted = AUDIO_DEFAULTS.muted;

    this._bedPlayers = [];
    this._activeEvents = new Map(); // channel ('industrial'|'psych') -> { id, player, mixGain, intensity, statusSub, cleanupTimer }

    this._industrialTimer = null;
    this._psychTimer = null;
    this._lastIndustrialId = null;
    this._lastPsychId = null;
  }

  isRunning() {
    return this._active && !this._disposed;
  }

  _computeMasterGain() {
    if (this._muted) return 0;
    const master = clamp(this._masterVolume, 0, 1);
    const ambience = clamp(this._ambienceVolume, 0, 1);
    return clamp(master * ambience * BASE_PAUSE_AMBIENCE_GAIN, 0, 1);
  }

  _canPlayAudibly() {
    return Boolean(
      this._active &&
        !this._backgrounded &&
        !this._disposed &&
        this._computeMasterGain() > MIN_AUDIBLE_GAIN
    );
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
        // Non-native or restricted environments can still proceed safely.
      });
    } catch {
      // Ignore synchronous audio mode setup failures in restricted runtimes.
    }
  }

  _applyAllVolumes() {
    const masterGain = this._computeMasterGain();
    const muted = Boolean(this._muted);

    for (let i = 0; i < this._bedPlayers.length; i += 1) {
      const entry = this._bedPlayers[i];
      if (!entry || !entry.player) continue;
      // Slightly deeper tonal balance on Pause beds matching web filter character
      const bedScale =
        entry.id === 'dissonant_tonal' ? entry.mixGain * 0.92 : entry.mixGain;
      safeSetPlayerAudioState(entry.player, masterGain * bedScale, muted);
    }

    this._activeEvents.forEach((entry) => {
      if (!entry || !entry.player) return;
      safeSetPlayerAudioState(
        entry.player,
        masterGain * entry.mixGain * entry.intensity,
        muted
      );
    });
  }

  setVolumeSettings({ master, ambience, muted } = {}) {
    const wasAudible = this._canPlayAudibly();

    if (typeof master === 'number' && Number.isFinite(master)) {
      this._masterVolume = clamp(master, 0, 1);
    }
    if (typeof ambience === 'number' && Number.isFinite(ambience)) {
      this._ambienceVolume = clamp(ambience, 0, 1);
    }
    if (typeof muted === 'boolean') {
      this._muted = muted;
    }

    if (!this._active || this._backgrounded || this._disposed) {
      return;
    }

    this._applyAllVolumes();

    const nowAudible = this._canPlayAudibly();
    if (!nowAudible) {
      this._clearTimers();
      this._releaseAllEventPlayers();
    } else if (!wasAudible) {
      const token = this._lifecycleId;
      if (this._bedPlayers.length === 0) {
        this._spawnBeds(token);
      }
      if (this._industrialTimer === null) {
        this._scheduleChannel('industrial', true, token);
      }
      if (this._psychTimer === null) {
        this._scheduleChannel('psych', true, token);
      }
    }
  }

  startImmediate() {
    if (this._disposed) return false;
    if (typeof createAudioPlayer !== 'function') return false;

    if (this._active) {
      if (!this._backgrounded) {
        this._applyAllVolumes();
      }
      return true;
    }

    this._lifecycleId += 1;
    const token = this._lifecycleId;
    this._active = true;

    if (this._backgrounded) {
      return true;
    }

    this._ensureAudioModeConfigured();
    this._spawnBeds(token);
    if (this._canPlayAudibly()) {
      this._scheduleChannel('industrial', true, token);
      this._scheduleChannel('psych', true, token);
    }
    return true;
  }

  stopImmediate() {
    if (
      !this._active &&
      this._bedPlayers.length === 0 &&
      this._activeEvents.size === 0 &&
      this._industrialTimer === null &&
      this._psychTimer === null
    ) {
      return;
    }
    this._lifecycleId += 1;
    this._active = false;
    this._clearTimers();
    this._releaseAllPlayers();
  }

  handleAppBackground() {
    if (this._backgrounded) return;
    this._backgrounded = true;
    if (!this._active) return;

    this._lifecycleId += 1;
    this._clearTimers();
    this._releaseAllPlayers();
  }

  handleAppForeground() {
    const wasBackgrounded = this._backgrounded;
    this._backgrounded = false;
    if (!wasBackgrounded || !this._active || this._disposed) return;

    this._lifecycleId += 1;
    const token = this._lifecycleId;
    this._ensureAudioModeConfigured();
    this._spawnBeds(token);
    if (this._canPlayAudibly()) {
      this._scheduleChannel('industrial', true, token);
      this._scheduleChannel('psych', true, token);
    }
  }

  dispose() {
    this._disposed = true;
    this.stopImmediate();
  }

  _spawnBeds(token) {
    if (
      !this._active ||
      this._backgrounded ||
      this._disposed ||
      token !== this._lifecycleId ||
      typeof createAudioPlayer !== 'function'
    ) {
      return;
    }

    this._releaseBedPlayers();
    const masterGain = this._computeMasterGain();
    const muted = Boolean(this._muted);

    for (let i = 0; i < START_AMBIENCE_BEDS.length; i += 1) {
      const def = START_AMBIENCE_BEDS[i];
      if (!def || !def.source) continue;

      try {
        const player = createAudioPlayer(def.source);
        if (!player) continue;
        player.loop = true;
        const bedScale =
          def.id === 'dissonant_tonal' ? def.mixGain * 0.92 : def.mixGain;
        safeSetPlayerAudioState(player, masterGain * bedScale, muted);
        player.play();

        this._bedPlayers.push({
          id: def.id,
          mixGain: def.mixGain,
          player,
        });
      } catch {
        // Never allow individual audio player failures to break gameplay or Pause UI.
      }
    }
  }

  _clearTimers() {
    if (this._industrialTimer !== null) {
      clearTimeout(this._industrialTimer);
      this._industrialTimer = null;
    }
    if (this._psychTimer !== null) {
      clearTimeout(this._psychTimer);
      this._psychTimer = null;
    }
  }

  _scheduleChannel(channel, isFirst, token) {
    if (
      !this._canPlayAudibly() ||
      token !== this._lifecycleId
    ) {
      return;
    }

    const isIndustrial = channel === 'industrial';
    if (isIndustrial && this._industrialTimer !== null) {
      clearTimeout(this._industrialTimer);
      this._industrialTimer = null;
    } else if (!isIndustrial && this._psychTimer !== null) {
      clearTimeout(this._psychTimer);
      this._psychTimer = null;
    }

    const range = isIndustrial
      ? isFirst
        ? INDUSTRIAL_FIRST_DELAY_RANGE_MS
        : INDUSTRIAL_NEXT_DELAY_RANGE_MS
      : isFirst
        ? PSYCH_FIRST_DELAY_RANGE_MS
        : PSYCH_NEXT_DELAY_RANGE_MS;

    const delayMs = Math.round(randomRange(range[0], range[1]));

    const timerId = setTimeout(() => {
      if (isIndustrial) {
        this._industrialTimer = null;
      } else {
        this._psychTimer = null;
      }

      if (!this._canPlayAudibly() || token !== this._lifecycleId) {
        return;
      }

      this._triggerChannelEvent(channel, token);
      this._scheduleChannel(channel, false, token);
    }, delayMs);

    if (isIndustrial) {
      this._industrialTimer = timerId;
    } else {
      this._psychTimer = timerId;
    }
  }

  _triggerChannelEvent(channel, token) {
    if (
      !this._canPlayAudibly() ||
      token !== this._lifecycleId ||
      typeof createAudioPlayer !== 'function'
    ) {
      return;
    }

    // Respect concurrency caps: max 1 active event per channel, max 2 total
    if (this._activeEvents.has(channel)) {
      return;
    }
    if (this._activeEvents.size >= MAX_CONCURRENT_EVENTS) {
      return;
    }

    const masterGain = this._computeMasterGain();
    if (masterGain <= MIN_AUDIBLE_GAIN) {
      return;
    }

    const isIndustrial = channel === 'industrial';
    const pool = isIndustrial ? PAUSE_INDUSTRIAL_EVENTS : PAUSE_PSYCH_EVENTS;
    const lastId = isIndustrial ? this._lastIndustrialId : this._lastPsychId;
    const chosen = pickNonRepeating(pool, lastId);
    if (!chosen || !chosen.source) {
      return;
    }

    if (isIndustrial) {
      this._lastIndustrialId = chosen.id;
    } else {
      this._lastPsychId = chosen.id;
    }

    let player = null;
    let statusSub = null;
    try {
      player = createAudioPlayer(chosen.source);
      if (!player) return;

      player.loop = false;
      const mixGain = Number(chosen.mixGain) || 0.6;
      const intensity = randomRange(0.76, 1.0);
      safeSetPlayerAudioState(
        player,
        masterGain * mixGain * intensity,
        this._muted
      );

      const entry = {
        channel,
        id: chosen.id,
        player,
        mixGain,
        intensity,
        statusSub: null,
        cleanupTimer: null,
      };

      const finishEvent = () => {
        if (entry.cleanupTimer !== null) {
          clearTimeout(entry.cleanupTimer);
          entry.cleanupTimer = null;
        }
        if (this._activeEvents.get(channel) === entry) {
          this._activeEvents.delete(channel);
        }
        safeReleasePlayer(entry.player, entry.statusSub);
        entry.statusSub = null;
      };

      if (typeof player.addListener === 'function') {
        statusSub = player.addListener('playbackStatusUpdate', (status) => {
          if (status?.didJustFinish || status?.error) {
            finishEvent();
          }
        });
        entry.statusSub = statusSub;
      }

      // Watchdog guarantees native player release even if didJustFinish is missed
      const durationMs = Math.ceil((Number(chosen.durationSec) || 6) * 1000);
      entry.cleanupTimer = setTimeout(
        finishEvent,
        Math.max(3000, durationMs + EVENT_CLEANUP_BUFFER_MS)
      );

      this._activeEvents.set(channel, entry);
      player.play();
    } catch {
      safeReleasePlayer(player, statusSub);
      this._activeEvents.delete(channel);
    }
  }

  _releaseBedPlayers() {
    const players = this._bedPlayers;
    this._bedPlayers = [];
    for (let i = 0; i < players.length; i += 1) {
      safeReleasePlayer(players[i]?.player);
    }
  }

  _releaseAllEventPlayers() {
    this._activeEvents.forEach((entry) => {
      if (entry.cleanupTimer !== null) {
        clearTimeout(entry.cleanupTimer);
        entry.cleanupTimer = null;
      }
      safeReleasePlayer(entry.player, entry.statusSub);
      entry.statusSub = null;
    });
    this._activeEvents.clear();
  }

  _releaseAllPlayers() {
    this._releaseBedPlayers();
    this._releaseAllEventPlayers();
  }
}

export default PauseMenuAmbienceController;
