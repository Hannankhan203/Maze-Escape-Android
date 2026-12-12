import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AUDIO_DEFAULTS, TIMING } from '../../theme/tokens';
import {
  INDUSTRIAL_EVENT_ASSETS,
  PSYCH_EVENT_ASSETS,
  START_AMBIENCE_BEDS,
} from './audioAssets';

const RAMP_STEP_MS = 40;
const SETTINGS_RAMP_MS = 140;
const FOREGROUND_RESUME_FADE_MS = 650;
const EVENT_CLEANUP_BUFFER_MS = 650;
const MIN_AUDIBLE_GAIN = 0.0001;

function clampUnit(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, num));
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function pickNonRepeating(items, lastId) {
  if (!Array.isArray(items) || items.length === 0) return null;
  if (items.length === 1) return items[0];
  const candidates = items.filter((item) => item.id !== lastId);
  const pool = candidates.length > 0 ? candidates : items;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function normalizeAudioSettings(settings = {}) {
  return {
    master: clampUnit(settings?.master, AUDIO_DEFAULTS.master),
    ambience: clampUnit(settings?.ambience, AUDIO_DEFAULTS.ambience),
    muted: Boolean(settings?.muted ?? AUDIO_DEFAULTS.muted),
  };
}

export function computeEffectiveAmbienceGain(settings) {
  if (!settings || settings.muted) return 0;
  const master = clampUnit(settings.master, AUDIO_DEFAULTS.master);
  const ambience = clampUnit(settings.ambience, AUDIO_DEFAULTS.ambience);
  return Math.max(
    0,
    Math.min(1, master * ambience * AUDIO_DEFAULTS.baseStartAmbienceGain)
  );
}

/**
 * Computes the two-segment fade-out progress curve matching the original web
 * `lvBgFadeOut` transition curve: 0% -> 1.0, 75% -> 0.25, 100% -> 0.0.
 */
function evaluateTransitionFadeOutMultiplier(progress, startMultiplier, reducedMotion) {
  const t = Math.max(0, Math.min(1, progress));
  if (reducedMotion) {
    return startMultiplier * (1 - t);
  }
  if (t <= 0.75) {
    const seg = t / 0.75;
    return startMultiplier * (1 - 0.75 * seg);
  }
  const seg = (t - 0.75) / 0.25;
  return startMultiplier * (0.25 * (1 - seg));
}

function safeReleasePlayer(player, statusSub = null) {
  if (statusSub && typeof statusSub.remove === 'function') {
    try {
      statusSub.remove();
    } catch {
      // Ignore already-removed listener
    }
  }
  if (!player) return;
  try {
    player.volume = 0;
  } catch {
    // Ignore native property errors during teardown
  }
  try {
    if (typeof player.pause === 'function') {
      player.pause();
    }
  } catch {
    // Ignore pause errors during teardown
  }
  try {
    if (typeof player.remove === 'function') {
      player.remove();
    }
  } catch {
    // Ignore already-released player errors
  }
}

/**
 * Native Android Start-Screen Ambience Audio Controller built on expo-audio.
 *
 * Manages:
 *  - 3 independent looping continuous ambience bed players
 *  - 2 irregular one-shot atmospheric event channels (Industrial & Psychological)
 *  - Strict concurrency caps (max 1 per channel, max 2 concurrent total)
 *  - Smooth fade-in, normal/reduced-motion transition fade-out, and live volume ramps
 *  - Foreground-only Android AppState pause/resume lifecycle
 *  - Explicit native resource release via player.remove()
 */
export class StartScreenAmbienceController {
  constructor(initialSettings = {}, { onStateChange = null } = {}) {
    this._audioSettings = normalizeAudioSettings(initialSettings);
    this._onStateChange = typeof onStateChange === 'function' ? onStateChange : null;

    this._state = 'idle'; // 'idle' | 'starting' | 'running' | 'fading_out' | 'paused' | 'stopped' | 'disposed'
    this._isAvailable = true;
    this._audioModeConfigured = false;
    this._wantActive = false;
    this._isBackgrounded = false;
    this._lifecycleEpoch = 0;

    // Separate gain multipliers so live settings updates never break transition fades
    this._fadeMultiplier = 0;
    this._settingsGain = computeEffectiveAmbienceGain(this._audioSettings);

    // Bounded native player collections
    this._bedEntries = []; // Always 0 or 3 persistent looping players
    this._activeEvents = new Map(); // channel ('industrial' | 'psych') -> active event entry

    // Non-repeating event history
    this._lastIndustrialId = null;
    this._lastPsychId = null;

    // Timers & ramp state (intervals run ONLY while actively fading/ramping)
    this._industrialTimerId = null;
    this._psychTimerId = null;
    this._rampIntervalId = null;
    this._fadeAnim = null;
    this._settingsAnim = null;
    this._fadeOutResolvers = [];
  }

  getState() {
    return {
      state: this._state,
      isAvailable: this._isAvailable,
      isPlaying: this._state === 'running' || this._state === 'starting',
      isBackgrounded: this._isBackgrounded,
      wantActive: this._wantActive,
      activeBedCount: this._bedEntries.length,
      activeEventCount: this._activeEvents.size,
      audioSettings: { ...this._audioSettings },
    };
  }

  /**
   * Activates start-screen ambience and smoothly fades in over ~1.6s.
   * Safe to call repeatedly; if already active/starting and not backgrounded,
   * this is a no-op so opening/closing modals never interrupts playback.
   */
  async activate({ fadeInMs = TIMING.ambienceFadeInMs } = {}) {
    if (this._state === 'disposed') return false;

    this._wantActive = true;

    if (this._isBackgrounded) {
      if (this._state === 'idle' || this._state === 'stopped') {
        this._setState('paused');
      }
      return false;
    }

    if (this._state === 'running' || this._state === 'starting') {
      return this._isAvailable;
    }

    // If a fade-out was in progress, cancel it and fade back up smoothly
    if (this._state === 'fading_out' && this._bedEntries.length > 0) {
      this._resolveFadeOutWaiters(false);
      this._fadeAnim = null;
      this._setState('running');
      this._startFadeAnimation({
        to: 1,
        durationMs: Math.max(120, Number(fadeInMs) || TIMING.ambienceFadeInMs),
        mode: 'linear',
      });
      this._scheduleAllEventChannels(true);
      return true;
    }

    const epoch = ++this._lifecycleEpoch;
    this._setState('starting');

    const ready = await this._ensureAudioModeConfigured();
    if (
      !ready ||
      epoch !== this._lifecycleEpoch ||
      this._state === 'disposed' ||
      !this._wantActive
    ) {
      if (this._state === 'starting') {
        this._setState(this._isBackgrounded ? 'paused' : 'stopped');
      }
      return false;
    }

    if (this._isBackgrounded) {
      this._setState('paused');
      return false;
    }

    const bedsReady = this._ensureBedPlayers();
    if (!bedsReady) {
      this._setState('stopped');
      return false;
    }

    this._settingsGain = computeEffectiveAmbienceGain(this._audioSettings);
    this._fadeMultiplier = 0;
    this._applyVolumesToAllPlayers();

    const started = this._playAllBeds();
    if (!started) {
      this._releaseAllPlayers();
      this._setState('stopped');
      return false;
    }

    this._setState('running');
    this._startFadeAnimation({
      to: 1,
      durationMs: Math.max(120, Number(fadeInMs) || TIMING.ambienceFadeInMs),
      mode: 'linear',
    });
    this._scheduleAllEventChannels(true);
    return true;
  }

  /**
   * Smoothly fades out all beds and active one-shot events before game entry.
   * Prepared for Prompt 6 integration; safe to call repeatedly without
   * overlapping fade timers or leaving leaked native players behind.
   */
  fadeOutForGameTransition({ reducedMotion = false, durationMs } = {}) {
    if (this._state === 'disposed') {
      return Promise.resolve(true);
    }

    this._wantActive = false;
    this._clearEventTimers();

    if (this._state === 'fading_out') {
      return new Promise((resolve) => {
        this._fadeOutResolvers.push(resolve);
      });
    }

    if (
      this._state === 'idle' ||
      this._state === 'stopped' ||
      this._state === 'paused' ||
      (this._bedEntries.length === 0 && this._activeEvents.size === 0)
    ) {
      this.stopImmediate();
      return Promise.resolve(true);
    }

    const fallbackDuration = reducedMotion
      ? TIMING.reducedMotionAmbienceFadeOutMs
      : TIMING.ambienceFadeOutMs;
    const resolvedDurationMs =
      Number.isFinite(Number(durationMs)) && Number(durationMs) > 0
        ? Number(durationMs)
        : fallbackDuration;

    this._setState('fading_out');

    return new Promise((resolve) => {
      this._fadeOutResolvers.push(resolve);

      if (this._fadeMultiplier <= MIN_AUDIBLE_GAIN || this._settingsGain <= MIN_AUDIBLE_GAIN) {
        this._completeFadeOutCleanup();
        return;
      }

      this._startFadeAnimation({
        to: 0,
        durationMs: resolvedDurationMs,
        mode: reducedMotion ? 'linear' : 'transition_out',
        onComplete: () => {
          this._completeFadeOutCleanup();
        },
      });
    });
  }

  /**
   * Immediately silences, stops, and releases all native audio players.
   */
  stopImmediate({ preserveActiveFadeOut = false } = {}) {
    if (this._state === 'disposed') return;
    if (preserveActiveFadeOut && this._state === 'fading_out') {
      this._wantActive = false;
      return;
    }

    this._lifecycleEpoch += 1;
    this._wantActive = false;
    this._clearEventTimers();
    this._stopRampLoop();
    this._fadeAnim = null;
    this._settingsAnim = null;
    this._fadeMultiplier = 0;

    this._releaseAllPlayers();
    this._resolveFadeOutWaiters(true);
    this._setState('stopped');
  }

  /**
   * Pauses ambience safely when Android moves the app to background or inactive.
   * Preserves `_wantActive` so foreground return resumes only if StartScreen is active.
   */
  pauseForBackground() {
    if (this._state === 'disposed') return;

    this._isBackgrounded = true;
    this._clearEventTimers();

    if (this._state === 'fading_out') {
      this._completeFadeOutCleanup();
      return;
    }

    if (this._state !== 'running' && this._state !== 'starting') {
      return;
    }

    this._lifecycleEpoch += 1;
    this._stopRampLoop();
    this._fadeAnim = null;
    this._fadeMultiplier = 0;

    // Release active one-shot event players cleanly so they never hang in background
    this._releaseAllEventPlayers();

    // Silence and pause looping bed players
    for (let i = 0; i < this._bedEntries.length; i += 1) {
      const entry = this._bedEntries[i];
      try {
        entry.player.volume = 0;
        entry.player.pause();
      } catch {
        // Ignore native pause failure
      }
    }

    this._setState('paused');
  }

  /**
   * Resumes ambience when Android returns to foreground ONLY if StartScreen
   * is still active and playback was not stopped or transitioned out.
   */
  async resumeFromForeground() {
    if (this._state === 'disposed') return false;

    this._isBackgrounded = false;

    if (!this._wantActive || this._state !== 'paused') {
      return false;
    }

    if (this._bedEntries.length === 0) {
      return this.activate({ fadeInMs: FOREGROUND_RESUME_FADE_MS });
    }

    const ready = await this._ensureAudioModeConfigured();
    if (!ready || this._isBackgrounded || !this._wantActive || this._state !== 'paused') {
      return false;
    }

    this._settingsGain = computeEffectiveAmbienceGain(this._audioSettings);
    this._fadeMultiplier = 0;
    this._applyVolumesToAllPlayers();

    const started = this._playAllBeds();
    if (!started) {
      this._releaseAllPlayers();
      this._setState('stopped');
      return false;
    }

    this._setState('running');
    this._startFadeAnimation({
      to: 1,
      durationMs: FOREGROUND_RESUME_FADE_MS,
      mode: 'linear',
    });
    this._scheduleAllEventChannels(true);
    return true;
  }

  /**
   * Updates audio settings live (master, ambience, muted) with smooth ramping.
   * Never overrides or restarts an active fade-in or fade-out curve.
   */
  updateAudioSettings(nextSettings = {}) {
    if (this._state === 'disposed') return { ...this._audioSettings };

    const merged = normalizeAudioSettings({
      ...this._audioSettings,
      ...(nextSettings || {}),
    });
    const prevAudible = computeEffectiveAmbienceGain(this._audioSettings) > MIN_AUDIBLE_GAIN;
    const nextTargetGain = computeEffectiveAmbienceGain(merged);
    const nextAudible = nextTargetGain > MIN_AUDIBLE_GAIN;

    this._audioSettings = merged;
    this._applyMutedFlagToAllPlayers(merged.muted);

    if (
      this._state === 'running' ||
      this._state === 'fading_out' ||
      this._state === 'starting'
    ) {
      if (merged.muted || nextTargetGain <= MIN_AUDIBLE_GAIN) {
        this._settingsAnim = null;
        this._settingsGain = 0;
        this._applyVolumesToAllPlayers();
      } else {
        this._startSettingsRamp(nextTargetGain, SETTINGS_RAMP_MS);
      }

      if (this._state === 'running') {
        if (!nextAudible) {
          this._clearEventTimers();
        } else if (!prevAudible) {
          this._scheduleAllEventChannels(true);
        }
      }
    } else {
      this._settingsGain = nextTargetGain;
    }

    this._emitStateChange();
    return { ...this._audioSettings };
  }

  /**
   * Releases all timers, intervals, listeners, and native expo-audio players.
   */
  dispose() {
    if (this._state === 'disposed') return;

    this._lifecycleEpoch += 1;
    this._wantActive = false;
    this._isBackgrounded = false;
    this._clearEventTimers();
    this._stopRampLoop();
    this._fadeAnim = null;
    this._settingsAnim = null;
    this._fadeMultiplier = 0;

    this._releaseAllPlayers();
    this._resolveFadeOutWaiters(true);
    this._state = 'disposed';
    this._onStateChange = null;
  }

  // ---------------------------------------------------------------------------
  // Internal Audio Setup & Player Management
  // ---------------------------------------------------------------------------

  async _ensureAudioModeConfigured() {
    if (this._audioModeConfigured) {
      return this._isAvailable;
    }
    if (typeof setAudioModeAsync !== 'function' || typeof createAudioPlayer !== 'function') {
      this._isAvailable = false;
      this._emitStateChange();
      return false;
    }

    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        interruptionMode: 'duckOthers',
        allowsRecording: false,
        shouldPlayInBackground: false,
        shouldRouteThroughEarpiece: false,
      });
      this._audioModeConfigured = true;
      this._isAvailable = true;
      return true;
    } catch {
      // Some environments (e.g. non-native fallback) may reject setAudioModeAsync
      // while still allowing createAudioPlayer; attempt playback safely.
      this._audioModeConfigured = true;
      return true;
    }
  }

  _ensureBedPlayers() {
    if (this._bedEntries.length === START_AMBIENCE_BEDS.length) {
      return true;
    }

    this._releaseBedPlayers();

    const created = [];
    try {
      for (let i = 0; i < START_AMBIENCE_BEDS.length; i += 1) {
        const bed = START_AMBIENCE_BEDS[i];
        const player = createAudioPlayer(bed.source);
        player.loop = true;
        player.volume = 0;
        player.muted = Boolean(this._audioSettings.muted);
        created.push({
          id: bed.id,
          mixGain: bed.mixGain,
          player,
        });
      }
      this._bedEntries = created;
      this._isAvailable = true;
      return true;
    } catch {
      for (let i = 0; i < created.length; i += 1) {
        safeReleasePlayer(created[i].player);
      }
      this._bedEntries = [];
      this._isAvailable = false;
      this._emitStateChange();
      return false;
    }
  }

  _playAllBeds() {
    if (this._bedEntries.length === 0) return false;
    let startedAny = false;
    for (let i = 0; i < this._bedEntries.length; i += 1) {
      const entry = this._bedEntries[i];
      try {
        entry.player.loop = true;
        entry.player.muted = Boolean(this._audioSettings.muted);
        entry.player.play();
        startedAny = true;
      } catch {
        // Continue attempting remaining bed layers gracefully
      }
    }
    if (!startedAny) {
      this._isAvailable = false;
      this._emitStateChange();
    }
    return startedAny;
  }

  _applyMutedFlagToAllPlayers(muted) {
    const flag = Boolean(muted);
    for (let i = 0; i < this._bedEntries.length; i += 1) {
      try {
        this._bedEntries[i].player.muted = flag;
      } catch {
        // Ignore native player errors
      }
    }
    for (const eventEntry of this._activeEvents.values()) {
      try {
        eventEntry.player.muted = flag;
      } catch {
        // Ignore native player errors
      }
    }
  }

  _applyVolumesToAllPlayers() {
    const masterMultiplier = Math.max(0, Math.min(1, this._settingsGain * this._fadeMultiplier));

    for (let i = 0; i < this._bedEntries.length; i += 1) {
      const entry = this._bedEntries[i];
      const nextVol = Math.max(0, Math.min(1, masterMultiplier * entry.mixGain));
      try {
        entry.player.volume = nextVol;
      } catch {
        // Ignore native volume update errors
      }
    }

    for (const eventEntry of this._activeEvents.values()) {
      const nextVol = Math.max(
        0,
        Math.min(1, masterMultiplier * eventEntry.mixGain * eventEntry.intensity)
      );
      try {
        eventEntry.player.volume = nextVol;
      } catch {
        // Ignore native volume update errors
      }
    }
  }

  _releaseBedPlayers() {
    const entries = this._bedEntries;
    this._bedEntries = [];
    for (let i = 0; i < entries.length; i += 1) {
      safeReleasePlayer(entries[i].player);
    }
  }

  _releaseEventEntry(channel) {
    const entry = this._activeEvents.get(channel);
    if (!entry) return;
    this._activeEvents.delete(channel);
    if (entry.fallbackTimerId !== null) {
      clearTimeout(entry.fallbackTimerId);
      entry.fallbackTimerId = null;
    }
    safeReleasePlayer(entry.player, entry.statusSub);
  }

  _releaseAllEventPlayers() {
    const channels = Array.from(this._activeEvents.keys());
    for (let i = 0; i < channels.length; i += 1) {
      this._releaseEventEntry(channels[i]);
    }
  }

  _releaseAllPlayers() {
    this._releaseAllEventPlayers();
    this._releaseBedPlayers();
  }

  // ---------------------------------------------------------------------------
  // Smooth Volume Ramping (Runs ONLY While Actively Fading/Ramping)
  // ---------------------------------------------------------------------------

  _startFadeAnimation({ to, durationMs, mode = 'linear', onComplete = null }) {
    const safeDuration = Math.max(40, Number(durationMs) || 40);
    this._fadeAnim = {
      from: this._fadeMultiplier,
      to: clampUnit(to, 0),
      startTime: Date.now(),
      durationMs: safeDuration,
      mode,
      onComplete,
    };
    this._ensureRampLoopRunning();
  }

  _startSettingsRamp(targetGain, durationMs = SETTINGS_RAMP_MS) {
    const safeTarget = clampUnit(targetGain, 0);
    if (Math.abs(safeTarget - this._settingsGain) <= 0.002) {
      this._settingsAnim = null;
      this._settingsGain = safeTarget;
      this._applyVolumesToAllPlayers();
      return;
    }
    this._settingsAnim = {
      from: this._settingsGain,
      to: safeTarget,
      startTime: Date.now(),
      durationMs: Math.max(40, durationMs),
    };
    this._ensureRampLoopRunning();
  }

  _ensureRampLoopRunning() {
    if (this._rampIntervalId !== null) return;
    this._rampIntervalId = setInterval(() => {
      this._tickRamps();
    }, RAMP_STEP_MS);
  }

  _stopRampLoop() {
    if (this._rampIntervalId !== null) {
      clearInterval(this._rampIntervalId);
      this._rampIntervalId = null;
    }
  }

  _tickRamps() {
    if (this._state === 'disposed') {
      this._stopRampLoop();
      return;
    }

    const now = Date.now();
    let fadeCompleteCb = null;

    if (this._fadeAnim) {
      const anim = this._fadeAnim;
      const progress = Math.min(1, (now - anim.startTime) / anim.durationMs);
      if (anim.mode === 'transition_out') {
        this._fadeMultiplier = evaluateTransitionFadeOutMultiplier(
          progress,
          anim.from,
          false
        );
      } else {
        this._fadeMultiplier = anim.from + (anim.to - anim.from) * progress;
      }

      if (progress >= 1) {
        this._fadeMultiplier = anim.to;
        fadeCompleteCb = anim.onComplete;
        this._fadeAnim = null;
      }
    }

    if (this._settingsAnim) {
      const anim = this._settingsAnim;
      const progress = Math.min(1, (now - anim.startTime) / anim.durationMs);
      this._settingsGain = anim.from + (anim.to - anim.from) * progress;
      if (progress >= 1) {
        this._settingsGain = anim.to;
        this._settingsAnim = null;
      }
    }

    this._applyVolumesToAllPlayers();

    if (!this._fadeAnim && !this._settingsAnim) {
      this._stopRampLoop();
    }

    if (typeof fadeCompleteCb === 'function') {
      fadeCompleteCb();
    }
  }

  _completeFadeOutCleanup() {
    this._stopRampLoop();
    this._fadeAnim = null;
    this._settingsAnim = null;
    this._fadeMultiplier = 0;
    this._clearEventTimers();
    this._releaseAllPlayers();
    this._setState('stopped');
    this._resolveFadeOutWaiters(true);
  }

  _resolveFadeOutWaiters(completed) {
    if (this._fadeOutResolvers.length === 0) return;
    const waiters = this._fadeOutResolvers.splice(0, this._fadeOutResolvers.length);
    for (let i = 0; i < waiters.length; i += 1) {
      try {
        waiters[i](completed);
      } catch {
        // Ignore waiter errors
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Irregular Event Channels (Channel A: Industrial, Channel B: Psychological)
  // ---------------------------------------------------------------------------

  _canScheduleEvents() {
    return Boolean(
      this._state === 'running' &&
        this._wantActive &&
        !this._isBackgrounded &&
        this._isAvailable &&
        this._bedEntries.length > 0 &&
        computeEffectiveAmbienceGain(this._audioSettings) > MIN_AUDIBLE_GAIN
    );
  }

  _scheduleAllEventChannels(isInitial = false) {
    this._scheduleNextIndustrialEvent(isInitial);
    this._scheduleNextPsychEvent(isInitial);
  }

  _clearEventTimers() {
    if (this._industrialTimerId !== null) {
      clearTimeout(this._industrialTimerId);
      this._industrialTimerId = null;
    }
    if (this._psychTimerId !== null) {
      clearTimeout(this._psychTimerId);
      this._psychTimerId = null;
    }
  }

  _scheduleNextIndustrialEvent(isInitial = false) {
    if (this._industrialTimerId !== null) {
      clearTimeout(this._industrialTimerId);
      this._industrialTimerId = null;
    }
    if (!this._canScheduleEvents()) return;

    const range = isInitial
      ? AUDIO_DEFAULTS.industrialFirstDelayMs
      : AUDIO_DEFAULTS.industrialNextDelayMs;
    const delayMs = Math.round(randomBetween(range.min, range.max));

    this._industrialTimerId = setTimeout(() => {
      this._industrialTimerId = null;
      this._triggerChannelEvent('industrial');
      this._scheduleNextIndustrialEvent(false);
    }, delayMs);
  }

  _scheduleNextPsychEvent(isInitial = false) {
    if (this._psychTimerId !== null) {
      clearTimeout(this._psychTimerId);
      this._psychTimerId = null;
    }
    if (!this._canScheduleEvents()) return;

    const range = isInitial
      ? AUDIO_DEFAULTS.psychFirstDelayMs
      : AUDIO_DEFAULTS.psychNextDelayMs;
    const delayMs = Math.round(randomBetween(range.min, range.max));

    this._psychTimerId = setTimeout(() => {
      this._psychTimerId = null;
      this._triggerChannelEvent('psych');
      this._scheduleNextPsychEvent(false);
    }, delayMs);
  }

  _triggerChannelEvent(channel) {
    if (!this._canScheduleEvents()) return null;

    // Enforce bounded concurrency: max 1 active event per channel, max 2 total
    if (
      this._activeEvents.size >= AUDIO_DEFAULTS.maxConcurrentEventsTotal ||
      this._activeEvents.has(channel)
    ) {
      return null;
    }

    const pool =
      channel === 'industrial' ? INDUSTRIAL_EVENT_ASSETS : PSYCH_EVENT_ASSETS;
    const lastId =
      channel === 'industrial' ? this._lastIndustrialId : this._lastPsychId;
    const selected = pickNonRepeating(pool, lastId);
    if (!selected) return null;

    if (channel === 'industrial') {
      this._lastIndustrialId = selected.id;
    } else {
      this._lastPsychId = selected.id;
    }

    const intensity =
      channel === 'industrial'
        ? randomBetween(0.58, 1.0)
        : randomBetween(0.6, 1.0);

    let player = null;
    let statusSub = null;
    try {
      player = createAudioPlayer(selected.source);
      player.loop = false;
      player.muted = Boolean(this._audioSettings.muted);
      const initialVolume = Math.max(
        0,
        Math.min(
          1,
          this._settingsGain * this._fadeMultiplier * selected.mixGain * intensity
        )
      );
      player.volume = initialVolume;

      const entry = {
        id: selected.id,
        channel,
        mixGain: selected.mixGain,
        intensity,
        player,
        statusSub: null,
        fallbackTimerId: null,
      };

      const releaseIfCurrent = () => {
        if (this._activeEvents.get(channel) === entry) {
          this._releaseEventEntry(channel);
        }
      };

      if (typeof player.addListener === 'function') {
        statusSub = player.addListener('playbackStatusUpdate', (status) => {
          if (status?.didJustFinish || status?.error) {
            releaseIfCurrent();
          }
        });
        entry.statusSub = statusSub;
      }

      // Watchdog ensures native player is always released even if didJustFinish is missed
      const watchdogMs = Math.ceil(selected.durationSec * 1000) + EVENT_CLEANUP_BUFFER_MS;
      entry.fallbackTimerId = setTimeout(releaseIfCurrent, watchdogMs);

      this._activeEvents.set(channel, entry);
      player.play();
      return selected.id;
    } catch {
      safeReleasePlayer(player, statusSub);
      this._activeEvents.delete(channel);
      return null;
    }
  }

  _setState(nextState) {
    if (this._state === nextState) return;
    this._state = nextState;
    this._emitStateChange();
  }

  _emitStateChange() {
    if (typeof this._onStateChange === 'function') {
      try {
        this._onStateChange(this.getState());
      } catch {
        // Never allow observer errors to disrupt audio lifecycle
      }
    }
  }
}

export default StartScreenAmbienceController;
