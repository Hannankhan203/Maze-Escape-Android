/**
 * Centralized Player Character Horror Vocal & Transition-Sigh Controller
 * for THE ABYSS (Android / Expo).
 *
 * Ports `reference/web-enemies/audio/playerVocalSystem.js` and its integration
 * in `HorrorAudioEngine.js` (`playPlayerDamageVocal`, `playPlayerDeathVocal`,
 * `updatePlayerBreathing`, `stopPlayerVoice`) into Android's single
 * `AudioEngineProvider`.
 *
 * Exact Web-aligned guarantees:
 * - Strict monophonic playback (at most 1 active player vocal/sigh at any time)
 *   with deterministic priority preemption:
 *   `DEATH (5) > DAMAGE (4) > ELEVATOR_LANDING (3) > EXERTION_BREATH (2) > BREATH (1)`.
 * - Voiced adult male mid-low chest-resonant synthesis (F0 95–142 Hz, F1 498–562 Hz,
 *   F2 1015–1138 Hz) for:
 *   - Light damage (< 28 dmg, 3 deterministic rotating variants)
 *   - Heavy damage (>= 28 dmg, 3 deterministic rotating variants)
 *   - Lethal death collapse (highest priority, preserved across `onGameOver`)
 * - Pure non-voiced organic airflow sighs (dual bandpass pink noise, zero
 *   tonal oscillators, zero continuous breathing loops), triggered ONLY on
 *   meaningful transitions separated by generous silence (`>= 10s`):
 *   1. `strained_recovery`: single strained gasp after non-lethal damage vocal/hold.
 *   2. `exhaustion_onset`: single tired exhale upon stamina exhaustion (latched until >= 35%).
 *   3. `exertion_relief`: single settling sigh when returning to resting after
 *      sustained exertion/danger (`>= 1.6s`).
 * - Routed strictly through the `effects` bus (`muted ? 0 : master * effects`),
 *   emitting Web-aligned `'player'` subtitles.
 * - Zero invented standalone continuous heartbeat or panic-scream loops (not
 *   present in the original Web player vocal system).
 */

import { Platform } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { AUDIO_DEFAULTS } from '../../theme/tokens';
import { encodeMonoWavDataUri } from './EnemySfxController';

const SAMPLE_RATE = 22050;
const MIN_AUDIBLE_GAIN = 0.0015;
const MAX_CACHED_PLAYERS = 12;

export const PLAYER_VOCAL_PRIORITIES = Object.freeze({
  IDLE: 0,
  BREATH: 1,
  EXERTION_BREATH: 2,
  ELEVATOR_LANDING: 3,
  DAMAGE: 4,
  DEATH: 5,
});

export const PLAYER_VOCAL_RECIPE_IDS = Object.freeze({
  ELEVATOR_LANDING: 'elevator_landing',
  DAMAGE_LIGHT: 'damage_light',
  DAMAGE_HEAVY: 'damage_heavy',
  DEATH: 'death',
});

export const PLAYER_BREATHING_STATES = Object.freeze({
  RESTING: 'resting',
  WALKING: 'walking',
  RUNNING: 'running',
  DANGER: 'danger',
  LOW_STAMINA: 'low_stamina',
  EXHAUSTED: 'exhausted',
  STRAINED: 'strained',
});

export const HEAVY_DAMAGE_THRESHOLD = 28;
export const STRAINED_BREATHING_DURATION_SEC = 2.5;
export const EXHAUSTED_STAMINA_THRESHOLD = 5;
export const LOW_STAMINA_RATIO_THRESHOLD = 0.35;
export const DANGER_ENEMY_DISTANCE_THRESHOLD = 8.5;
export const MIN_SIGH_COOLDOWN_SEC = 10.0;
export const EXERTION_RELIEF_THRESHOLD_SEC = 1.6;

const DAMAGE_LIGHT_VARIANTS = Object.freeze([
  Object.freeze({
    id: 'damage_light_0',
    recipeType: PLAYER_VOCAL_RECIPE_IDS.DAMAGE_LIGHT,
    voiced: true,
    variantIndex: 0,
    priority: PLAYER_VOCAL_PRIORITIES.DAMAGE,
    durationSec: 0.28,
    attackSec: 0.021,
    releaseSec: 0.084,
    f0StartHz: 132,
    f0PeakHz: 139,
    f0EndHz: 114,
    f0PeakAt: 0.15,
    chestFundamentalWeight: 0.85,
    secondHarmonicWeight: 0.79,
    thirdHarmonicWeight: 0.56,
    upperGlottalWeight: 0.24,
    aspirationGain: 0.076,
    f1Hz: 554,
    f1Q: 1.88,
    f2Hz: 1122,
    f2Q: 1.92,
    warmLowpassHz: 1980,
    gain: 0.62,
    postVocalBreathHoldSec: 0.38,
  }),
  Object.freeze({
    id: 'damage_light_1',
    recipeType: PLAYER_VOCAL_RECIPE_IDS.DAMAGE_LIGHT,
    voiced: true,
    variantIndex: 1,
    priority: PLAYER_VOCAL_PRIORITIES.DAMAGE,
    durationSec: 0.3,
    attackSec: 0.023,
    releaseSec: 0.09,
    f0StartHz: 129,
    f0PeakHz: 136,
    f0EndHz: 111,
    f0PeakAt: 0.17,
    chestFundamentalWeight: 0.86,
    secondHarmonicWeight: 0.78,
    thirdHarmonicWeight: 0.55,
    upperGlottalWeight: 0.23,
    aspirationGain: 0.08,
    f1Hz: 546,
    f1Q: 1.85,
    f2Hz: 1106,
    f2Q: 1.9,
    warmLowpassHz: 1960,
    gain: 0.62,
    postVocalBreathHoldSec: 0.38,
  }),
  Object.freeze({
    id: 'damage_light_2',
    recipeType: PLAYER_VOCAL_RECIPE_IDS.DAMAGE_LIGHT,
    voiced: true,
    variantIndex: 2,
    priority: PLAYER_VOCAL_PRIORITIES.DAMAGE,
    durationSec: 0.27,
    attackSec: 0.02,
    releaseSec: 0.08,
    f0StartHz: 135,
    f0PeakHz: 142,
    f0EndHz: 117,
    f0PeakAt: 0.14,
    chestFundamentalWeight: 0.84,
    secondHarmonicWeight: 0.8,
    thirdHarmonicWeight: 0.57,
    upperGlottalWeight: 0.25,
    aspirationGain: 0.074,
    f1Hz: 562,
    f1Q: 1.9,
    f2Hz: 1138,
    f2Q: 1.94,
    warmLowpassHz: 2010,
    gain: 0.62,
    postVocalBreathHoldSec: 0.38,
  }),
]);

const DAMAGE_HEAVY_VARIANTS = Object.freeze([
  Object.freeze({
    id: 'damage_heavy_0',
    recipeType: PLAYER_VOCAL_RECIPE_IDS.DAMAGE_HEAVY,
    voiced: true,
    variantIndex: 0,
    priority: PLAYER_VOCAL_PRIORITIES.DAMAGE,
    durationSec: 0.5,
    attackSec: 0.03,
    releaseSec: 0.165,
    f0StartHz: 119,
    f0PeakHz: 126,
    f0EndHz: 100,
    f0PeakAt: 0.21,
    chestFundamentalWeight: 0.89,
    secondHarmonicWeight: 0.77,
    thirdHarmonicWeight: 0.53,
    upperGlottalWeight: 0.21,
    aspirationGain: 0.09,
    f1Hz: 518,
    f1Q: 1.82,
    f2Hz: 1054,
    f2Q: 1.88,
    warmLowpassHz: 1840,
    gain: 0.72,
    postVocalBreathHoldSec: 0.48,
  }),
  Object.freeze({
    id: 'damage_heavy_1',
    recipeType: PLAYER_VOCAL_RECIPE_IDS.DAMAGE_HEAVY,
    voiced: true,
    variantIndex: 1,
    priority: PLAYER_VOCAL_PRIORITIES.DAMAGE,
    durationSec: 0.53,
    attackSec: 0.032,
    releaseSec: 0.175,
    f0StartHz: 117,
    f0PeakHz: 123,
    f0EndHz: 98,
    f0PeakAt: 0.23,
    chestFundamentalWeight: 0.9,
    secondHarmonicWeight: 0.76,
    thirdHarmonicWeight: 0.52,
    upperGlottalWeight: 0.2,
    aspirationGain: 0.094,
    f1Hz: 510,
    f1Q: 1.8,
    f2Hz: 1040,
    f2Q: 1.85,
    warmLowpassHz: 1820,
    gain: 0.72,
    postVocalBreathHoldSec: 0.48,
  }),
  Object.freeze({
    id: 'damage_heavy_2',
    recipeType: PLAYER_VOCAL_RECIPE_IDS.DAMAGE_HEAVY,
    voiced: true,
    variantIndex: 2,
    priority: PLAYER_VOCAL_PRIORITIES.DAMAGE,
    durationSec: 0.48,
    attackSec: 0.028,
    releaseSec: 0.155,
    f0StartHz: 121,
    f0PeakHz: 128,
    f0EndHz: 102,
    f0PeakAt: 0.2,
    chestFundamentalWeight: 0.88,
    secondHarmonicWeight: 0.78,
    thirdHarmonicWeight: 0.54,
    upperGlottalWeight: 0.22,
    aspirationGain: 0.088,
    f1Hz: 526,
    f1Q: 1.85,
    f2Hz: 1068,
    f2Q: 1.9,
    warmLowpassHz: 1865,
    gain: 0.72,
    postVocalBreathHoldSec: 0.48,
  }),
]);

const DEATH_RECIPE = Object.freeze({
  id: 'death_collapse',
  recipeType: PLAYER_VOCAL_RECIPE_IDS.DEATH,
  voiced: true,
  variantIndex: 0,
  priority: PLAYER_VOCAL_PRIORITIES.DEATH,
  durationSec: 0.86,
  attackSec: 0.036,
  releaseSec: 0.38,
  f0StartHz: 118,
  f0PeakHz: 122,
  f0EndHz: 95,
  f0PeakAt: 0.14,
  chestFundamentalWeight: 0.9,
  secondHarmonicWeight: 0.74,
  thirdHarmonicWeight: 0.5,
  upperGlottalWeight: 0.19,
  aspirationGain: 0.11,
  f1Hz: 498,
  f1Q: 1.78,
  f2Hz: 1015,
  f2Q: 1.84,
  warmLowpassHz: 1760,
  gain: 0.78,
  postVocalBreathHoldSec: 1.5,
});

export const PLAYER_BREATHING_PROFILES = Object.freeze({
  [PLAYER_BREATHING_STATES.RESTING]: Object.freeze({
    id: 'breath_resting',
    state: PLAYER_BREATHING_STATES.RESTING,
    priority: PLAYER_VOCAL_PRIORITIES.BREATH,
    cooldownSec: 12.0,
    intensity: 0.18,
    durationSec: 0.72,
    attackSec: 0.18,
    releaseSec: 0.38,
    aspirationGain: 0.24,
    f1Hz: 420,
    f1Q: 0.95,
    f2Hz: 860,
    f2Q: 0.9,
    warmLowpassHz: 920,
    gain: 0.22,
  }),
  [PLAYER_BREATHING_STATES.WALKING]: Object.freeze({
    id: 'breath_walking',
    state: PLAYER_BREATHING_STATES.WALKING,
    priority: PLAYER_VOCAL_PRIORITIES.BREATH,
    cooldownSec: 12.0,
    intensity: 0.24,
    durationSec: 0.66,
    attackSec: 0.16,
    releaseSec: 0.34,
    aspirationGain: 0.26,
    f1Hz: 440,
    f1Q: 0.95,
    f2Hz: 900,
    f2Q: 0.9,
    warmLowpassHz: 980,
    gain: 0.24,
  }),
  [PLAYER_BREATHING_STATES.RUNNING]: Object.freeze({
    id: 'breath_running',
    state: PLAYER_BREATHING_STATES.RUNNING,
    priority: PLAYER_VOCAL_PRIORITIES.BREATH,
    cooldownSec: 12.0,
    intensity: 0.42,
    durationSec: 0.6,
    attackSec: 0.13,
    releaseSec: 0.31,
    aspirationGain: 0.3,
    f1Hz: 465,
    f1Q: 1.0,
    f2Hz: 960,
    f2Q: 0.95,
    warmLowpassHz: 1080,
    gain: 0.28,
  }),
  [PLAYER_BREATHING_STATES.DANGER]: Object.freeze({
    id: 'breath_danger',
    state: PLAYER_BREATHING_STATES.DANGER,
    priority: PLAYER_VOCAL_PRIORITIES.BREATH,
    cooldownSec: 12.0,
    intensity: 0.48,
    durationSec: 0.58,
    attackSec: 0.12,
    releaseSec: 0.3,
    aspirationGain: 0.31,
    f1Hz: 475,
    f1Q: 1.0,
    f2Hz: 980,
    f2Q: 0.95,
    warmLowpassHz: 1120,
    gain: 0.3,
  }),
  [PLAYER_BREATHING_STATES.LOW_STAMINA]: Object.freeze({
    id: 'breath_low_stamina',
    state: PLAYER_BREATHING_STATES.LOW_STAMINA,
    priority: PLAYER_VOCAL_PRIORITIES.EXERTION_BREATH,
    cooldownSec: 12.0,
    intensity: 0.62,
    durationSec: 0.64,
    attackSec: 0.13,
    releaseSec: 0.34,
    aspirationGain: 0.32,
    f1Hz: 480,
    f1Q: 1.0,
    f2Hz: 990,
    f2Q: 0.95,
    warmLowpassHz: 1140,
    gain: 0.32,
  }),
  [PLAYER_BREATHING_STATES.EXHAUSTED]: Object.freeze({
    id: 'breath_exhausted',
    state: PLAYER_BREATHING_STATES.EXHAUSTED,
    priority: PLAYER_VOCAL_PRIORITIES.EXERTION_BREATH,
    cooldownSec: 14.0,
    intensity: 0.82,
    durationSec: 0.76,
    attackSec: 0.14,
    releaseSec: 0.42,
    aspirationGain: 0.35,
    f1Hz: 490,
    f1Q: 1.0,
    f2Hz: 1020,
    f2Q: 0.95,
    warmLowpassHz: 1180,
    gain: 0.36,
  }),
  [PLAYER_BREATHING_STATES.STRAINED]: Object.freeze({
    id: 'breath_strained',
    state: PLAYER_BREATHING_STATES.STRAINED,
    priority: PLAYER_VOCAL_PRIORITIES.EXERTION_BREATH,
    cooldownSec: 10.0,
    intensity: 0.74,
    durationSec: 0.7,
    attackSec: 0.12,
    releaseSec: 0.38,
    aspirationGain: 0.33,
    f1Hz: 470,
    f1Q: 0.98,
    f2Hz: 960,
    f2Q: 0.92,
    warmLowpassHz: 1120,
    gain: 0.34,
  }),
});

function clampNumber(value, min, max, fallback = min) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function clampUnit(value, fallback = 0) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function createBiquadBandpassCoeffs(sampleRate, centerHz, q = 2.0) {
  const f0 = clampNumber(centerHz, 60, sampleRate * 0.42, 500);
  const safeQ = clampNumber(q, 0.5, 4.0, 2.0);
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * safeQ);
  const a0 = 1 + alpha;
  return {
    b0: alpha / a0,
    b1: 0,
    b2: -alpha / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function createBiquadLowpassCoeffs(sampleRate, cutoffHz, q = 0.72) {
  const f0 = clampNumber(cutoffHz, 120, sampleRate * 0.45, 1950);
  const safeQ = clampNumber(q, 0.5, 2.5, 0.72);
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * safeQ);
  const oneMinusCos = 1 - cosW0;
  const a0 = 1 + alpha;
  return {
    b0: (oneMinusCos * 0.5) / a0,
    b1: oneMinusCos / a0,
    b2: (oneMinusCos * 0.5) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function stepBiquad(sample, coeffs, state) {
  const y =
    coeffs.b0 * sample +
    coeffs.b1 * state.x1 +
    coeffs.b2 * state.x2 -
    coeffs.a1 * state.y1 -
    coeffs.a2 * state.y2;
  state.x2 = state.x1;
  state.x1 = sample;
  state.y2 = state.y1;
  state.y1 = y;
  return y;
}

function evaluateSmoothContour(normT, startVal, peakVal, endVal, peakAt = 0.2) {
  const t = clampNumber(normT, 0, 1, 0);
  const split = clampNumber(peakAt, 0.05, 0.85, 0.2);
  if (t <= split) {
    const local = t / split;
    const smooth = 0.5 - 0.5 * Math.cos(Math.PI * local);
    return startVal + (peakVal - startVal) * smooth;
  }
  const local = (t - split) / Math.max(1e-5, 1 - split);
  const smooth = 0.5 - 0.5 * Math.cos(Math.PI * local);
  return peakVal + (endVal - peakVal) * smooth;
}

function evaluateContinuousEnvelope(timeSec, durationSec, attackSec, releaseSec) {
  const dur = Math.max(0.06, durationSec);
  const t = clampNumber(timeSec, 0, dur, 0);
  const att = clampNumber(attackSec, 0.018, dur * 0.45, 0.028);
  const rel = clampNumber(releaseSec, 0.035, dur * 0.65, 0.09);
  const releaseStart = Math.max(att, dur - rel);

  let env = 1.0;
  if (t < att) {
    const u = t / Math.max(1e-5, att);
    env = 0.5 - 0.5 * Math.cos(Math.PI * u);
  } else if (t > releaseStart) {
    const u = (t - releaseStart) / Math.max(1e-5, dur - releaseStart);
    env = 0.5 + 0.5 * Math.cos(Math.PI * clampNumber(u, 0, 1, 1));
  }

  const normT = t / dur;
  const bodyContour = 1.0 - 0.22 * (0.5 - 0.5 * Math.cos(Math.PI * normT));
  return env * bodyContour;
}

/**
 * Offline-renders a Web-identical mono 22.05 kHz waveform for either:
 * - A voiced adult male mid-low vocalization (`spec.voiced === true`), or
 * - A purely non-voiced, unpitched airflow sigh (`spec.voiced === false`).
 */
export function renderPlayerVocalSamples(spec) {
  const dur = clampNumber(spec.durationSec, 0.08, 2.5, 0.42);
  const frameCount = Math.max(64, Math.floor(SAMPLE_RATE * dur));
  const samples = new Float32Array(frameCount);

  const isVoiced = spec.voiced !== false;
  const f1Coeffs = createBiquadBandpassCoeffs(SAMPLE_RATE, spec.f1Hz, spec.f1Q);
  const f2Coeffs = createBiquadBandpassCoeffs(SAMPLE_RATE, spec.f2Hz, spec.f2Q);
  const breathCoeffs = createBiquadBandpassCoeffs(
    SAMPLE_RATE,
    isVoiced ? Math.min(1150, spec.f1Hz * 1.45) : spec.f1Hz,
    isVoiced ? 1.45 : 0.85
  );
  const warmLpCoeffs = createBiquadLowpassCoeffs(
    SAMPLE_RATE,
    spec.warmLowpassHz,
    0.72
  );

  const f1State = { x1: 0, x2: 0, y1: 0, y2: 0 };
  const f2State = { x1: 0, x2: 0, y1: 0, y2: 0 };
  const breathState = { x1: 0, x2: 0, y1: 0, y2: 0 };
  const warmState = { x1: 0, x2: 0, y1: 0, y2: 0 };

  let phase = 0;
  let pink0 = 0;
  let pink1 = 0;
  let pink2 = 0;
  let peakAbs = 0;
  const seedOffset = ((spec.variantIndex || 0) + 1) * 19.17;

  for (let i = 0; i < frameCount; i += 1) {
    const timeSec = i / SAMPLE_RATE;
    const normT = i / Math.max(1, frameCount - 1);
    const env = evaluateContinuousEnvelope(
      timeSec,
      dur,
      spec.attackSec,
      spec.releaseSec
    );

    const deterministicSeed =
      Math.sin((i + seedOffset) * 12.9898 + 78.233) * 43758.5453;
    const white = (deterministicSeed - Math.floor(deterministicSeed)) * 2 - 1;
    pink0 = 0.997 * pink0 + white * 0.029;
    pink1 = 0.985 * pink1 + white * 0.032;
    pink2 = 0.95 * pink2 + white * 0.048;
    const rawNoise = (pink0 + pink1 + pink2 + white * 0.16) * 0.7;

    let combined;
    if (isVoiced) {
      const baseF0 = evaluateSmoothContour(
        normT,
        spec.f0StartHz,
        spec.f0PeakHz,
        spec.f0EndHz,
        spec.f0PeakAt
      );
      const lowRateDrift = 1 + 0.0025 * Math.sin(2 * Math.PI * 3.1 * timeSec);
      const instF0 = clampNumber(baseF0 * lowRateDrift, 85, 168, baseF0);

      phase += (2 * Math.PI * instF0) / SAMPLE_RATE;
      if (phase > Math.PI * 2) phase -= Math.PI * 2;

      const h1 = Math.sin(phase) * spec.chestFundamentalWeight;
      const h2 = Math.sin(2 * phase + 0.28) * spec.secondHarmonicWeight;
      const h3 = Math.sin(3 * phase + 0.55) * spec.thirdHarmonicWeight;
      const h4 = Math.sin(4 * phase + 0.82) * (spec.upperGlottalWeight * 0.62);
      const h5 = Math.sin(5 * phase + 1.08) * (spec.upperGlottalWeight * 0.32);

      const rawGlottal = Math.tanh((h1 + h2 + h3 + h4 + h5) * 0.7);
      const f1Out = stepBiquad(rawGlottal, f1Coeffs, f1State);
      const f2Out = stepBiquad(rawGlottal, f2Coeffs, f2State);
      const voicedBody =
        h1 * 0.36 + h2 * 0.36 + h3 * 0.18 + f1Out * 0.64 + f2Out * 0.32;
      const aspiration =
        stepBiquad(rawNoise, breathCoeffs, breathState) * spec.aspirationGain;
      combined = (voicedBody + aspiration) * env;
    } else {
      const warmAir = stepBiquad(rawNoise, breathCoeffs, breathState);
      const softAir = stepBiquad(rawNoise, f2Coeffs, f2State);
      const sighExhaleContour = 1.0 - 0.18 * normT;
      combined =
        (warmAir * 0.72 + softAir * 0.42) *
        Math.max(0.1, spec.aspirationGain) *
        env *
        sighExhaleContour;
    }

    const warmFiltered = stepBiquad(combined, warmLpCoeffs, warmState);
    const outSample = Math.tanh(warmFiltered * 0.88);
    samples[i] = outSample;
    const absVal = Math.abs(outSample);
    if (absVal > peakAbs) peakAbs = absVal;
  }

  // Normalize waveform to clean full-scale headroom; playback volume handles mix scaling
  if (peakAbs > 1e-5) {
    const scale = (isVoiced ? 0.9 : 0.72) / peakAbs;
    for (let i = 0; i < frameCount; i += 1) {
      samples[i] *= scale;
    }
  }

  return samples;
}

/**
 * Pure zero-allocation breathing state resolver matching Web's strict 7-level hierarchy:
 * 1. STRAINED (~2.5s after non-lethal damage)
 * 2. EXHAUSTED (isExhausted or stamina <= 5)
 * 3. LOW_STAMINA (stamina / maxStamina < 0.35)
 * 4. DANGER (anyChaseOrAttack || nearestEnemyDist < 8.5)
 * 5. RUNNING (moving && sprinting)
 * 6. WALKING (moving)
 * 7. RESTING
 */
export function resolvePlayerBreathingStateInto(
  frame = {},
  strainedRemainingSec = 0,
  out = null
) {
  const target = out || {
    state: PLAYER_BREATHING_STATES.RESTING,
    staminaRatio: 1,
    anyChaseOrAttack: false,
    nearestEnemyDist: Infinity,
    isDangerActive: false,
  };

  const maxStamina = Math.max(
    1,
    Number.isFinite(Number(frame?.maxStamina)) ? Number(frame.maxStamina) : 100
  );
  const stamina = clampNumber(
    frame?.stamina !== undefined ? frame.stamina : maxStamina,
    0,
    maxStamina,
    maxStamina
  );
  const staminaRatio = stamina / maxStamina;
  const isExhausted =
    Boolean(frame?.isExhausted) || stamina <= EXHAUSTED_STAMINA_THRESHOLD;
  const isLowStamina =
    !isExhausted && staminaRatio < LOW_STAMINA_RATIO_THRESHOLD;
  const isStrained = strainedRemainingSec > 0;

  let anyChaseOrAttack = false;
  let nearestEnemyDist = Infinity;
  const enemies = frame?.enemies;
  const listenerPos = frame?.listenerPos;
  const lx = Number(listenerPos?.x);
  const lz = Number(listenerPos?.z);
  const hasListener = Number.isFinite(lx) && Number.isFinite(lz);

  if (Array.isArray(enemies) && enemies.length > 0) {
    for (let i = 0; i < enemies.length; i += 1) {
      const enemy = enemies[i];
      if (!enemy || enemy.isDisposed || enemy.state === 'incapacitated') continue;
      if (enemy.state === 'chase' || enemy.state === 'attack') {
        anyChaseOrAttack = true;
      }
      if (hasListener && enemy.worldPos) {
        const ex = Number(enemy.worldPos.x);
        const ez = Number(enemy.worldPos.z);
        if (Number.isFinite(ex) && Number.isFinite(ez)) {
          const dist = Math.hypot(ex - lx, ez - lz);
          if (dist < nearestEnemyDist) nearestEnemyDist = dist;
        }
      }
    }
  }

  const isDangerActive =
    anyChaseOrAttack || nearestEnemyDist < DANGER_ENEMY_DISTANCE_THRESHOLD;
  const isMoving = Boolean(frame?.playerMoved);
  const isSprinting = Boolean(frame?.isSprinting);

  let state = PLAYER_BREATHING_STATES.RESTING;
  if (isStrained) {
    state = PLAYER_BREATHING_STATES.STRAINED;
  } else if (isExhausted) {
    state = PLAYER_BREATHING_STATES.EXHAUSTED;
  } else if (isLowStamina) {
    state = PLAYER_BREATHING_STATES.LOW_STAMINA;
  } else if (isDangerActive) {
    state = PLAYER_BREATHING_STATES.DANGER;
  } else if (isMoving && isSprinting) {
    state = PLAYER_BREATHING_STATES.RUNNING;
  } else if (isMoving) {
    state = PLAYER_BREATHING_STATES.WALKING;
  }

  target.state = state;
  target.staminaRatio = staminaRatio;
  target.anyChaseOrAttack = anyChaseOrAttack;
  target.nearestEnemyDist = nearestEnemyDist;
  target.isDangerActive = isDangerActive;
  return target;
}

function resolveBreathSubtitleText(state) {
  switch (state) {
    case PLAYER_BREATHING_STATES.STRAINED:
      return 'Strained gasp';
    case PLAYER_BREATHING_STATES.EXHAUSTED:
      return 'Exhausted heavy breathing';
    case PLAYER_BREATHING_STATES.LOW_STAMINA:
      return 'Labored breathing';
    case PLAYER_BREATHING_STATES.DANGER:
      return 'Tense breathing';
    case PLAYER_BREATHING_STATES.RUNNING:
      return 'Running panting';
    case PLAYER_BREATHING_STATES.WALKING:
      return 'Walking breath';
    default:
      return 'Soft sigh';
  }
}

export class PlayerVocalController {
  constructor(initialSettings = {}, callbacks = {}) {
    this._disposed = false;
    this._paused = false;
    this._backgrounded = false;
    this._audioModeConfigured = false;
    this._breathingEnabled = initialSettings?.breathingEnabled !== false;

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

    // Monophonic playback state
    this._activeCue = null; // { cueKey, priority, endsAtSec, webStop }
    this._clockSec = 0;
    this._breathHoldUntilSec = 0;
    this._nextSighAllowedAtSec = 0;
    this._strainedRemainingSec = 0;
    this._exertionAccumSec = 0;
    this._exhaustedSighLatched = false;
    this._strainedSighPending = false;
    this._reliefSighPending = false;
    this._deathVocalPlayed = false;

    this._currentBreathingState = PLAYER_BREATHING_STATES.RESTING;
    this._smoothedBreathIntensity =
      PLAYER_BREATHING_PROFILES[PLAYER_BREATHING_STATES.RESTING].intensity;

    // Deterministic variant rotation indices
    this._lightDamageVariantIndex = 0;
    this._heavyDamageVariantIndex = 0;
    this._breathVariantIndices = Object.create(null);

    // Bounded native player pool & offline WAV caches
    this._rawSamplesCache = Object.create(null);
    this._dataUris = Object.create(null);
    this._playerPool = new Map();
    this._playTokens = Object.create(null);
    this._webCtx = null;

    // Zero-allocation frame scratch
    this._resolveScratch = {
      state: PLAYER_BREATHING_STATES.RESTING,
      staminaRatio: 1,
      anyChaseOrAttack: false,
      nearestEnemyDist: Infinity,
      isDangerActive: false,
    };
  }

  _computeBusGain() {
    if (this._muted || this._disposed || this._backgrounded) return 0;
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

    if (this._muted || this._computeBusGain() <= MIN_AUDIBLE_GAIN) {
      this.stopActive({ immediate: true, preserveDeath: false });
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

  _getRawSamples(cueKey, spec) {
    if (this._rawSamplesCache[cueKey]) {
      return this._rawSamplesCache[cueKey];
    }
    const samples = renderPlayerVocalSamples(spec);
    this._rawSamplesCache[cueKey] = samples;
    return samples;
  }

  _getDataUri(cueKey, spec) {
    if (this._dataUris[cueKey]) {
      return this._dataUris[cueKey];
    }
    const samples = this._getRawSamples(cueKey, spec);
    const uri = encodeMonoWavDataUri(samples);
    this._dataUris[cueKey] = uri;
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
      // Ignore teardown errors.
    }
  }

  _getOrCreatePlayer(cueKey, spec) {
    if (
      this._disposed ||
      this._backgrounded ||
      typeof createAudioPlayer !== 'function'
    ) {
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
      const uri = this._getDataUri(cueKey, spec);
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

  _playWebSynth(cueKey, spec, gain) {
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
      const samples = this._getRawSamples(cueKey, spec);
      const buffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
      buffer.getChannelData(0).set(samples);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gainNode = ctx.createGain();
      gainNode.gain.value = clampUnit(gain, 0);
      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      source.start();
      return () => {
        try {
          gainNode.gain.value = 0;
          source.stop?.();
          source.disconnect?.();
        } catch {
          // Ignore already-stopped source errors.
        }
      };
    } catch {
      return null;
    }
  }

  _emitSubtitle(id, text, priority) {
    if (!this._onSubtitle || !text) return;
    try {
      this._onSubtitle({
        id,
        text,
        category: 'player',
        priority,
      });
    } catch {
      // Isolate subtitle consumer errors.
    }
  }

  _pruneExpiredCue() {
    if (!this._activeCue) return;
    if (this._clockSec >= this._activeCue.endsAtSec) {
      this._activeCue = null;
    }
  }

  _isCueActive() {
    this._pruneExpiredCue();
    return Boolean(this._activeCue);
  }

  _canTriggerBreathing() {
    if (this._disposed || this._paused || this._backgrounded) return false;
    this._pruneExpiredCue();
    if (this._clockSec < this._breathHoldUntilSec) return false;
    if (
      this._activeCue &&
      this._activeCue.priority > PLAYER_VOCAL_PRIORITIES.EXERTION_BREATH
    ) {
      return false;
    }
    return true;
  }

  _playMonophonicSpec(cueKey, spec, subtitle = null) {
    if (this._disposed || this._backgrounded) return false;
    this._pruneExpiredCue();

    const priority = spec.priority ?? PLAYER_VOCAL_PRIORITIES.BREATH;
    if (this._activeCue) {
      if (priority < this._activeCue.priority) {
        return false;
      }
      this.stopActive({ immediate: true, preserveDeath: false });
    }

    const busGain = this._computeBusGain();
    const finalGain = clampUnit(busGain * (spec.gain ?? 0.5), 0);

    if (subtitle) {
      this._emitSubtitle(subtitle.id, subtitle.text, subtitle.priority);
    }

    // Advance hold timers even when muted so state transitions stay deterministic
    const durSec = spec.durationSec ?? 0.4;
    const holdSec = spec.postVocalBreathHoldSec ?? 0;
    if (priority >= PLAYER_VOCAL_PRIORITIES.ELEVATOR_LANDING) {
      const holdUntil = this._clockSec + durSec + holdSec;
      this._breathHoldUntilSec = Math.max(this._breathHoldUntilSec, holdUntil);
      this._nextSighAllowedAtSec = Math.max(
        this._nextSighAllowedAtSec,
        holdUntil
      );
    }

    if (finalGain <= MIN_AUDIBLE_GAIN) {
      return false;
    }

    if (Platform.OS === 'web') {
      const webStop = this._playWebSynth(cueKey, spec, finalGain);
      if (webStop) {
        this._activeCue = {
          cueKey,
          priority,
          endsAtSec: this._clockSec + durSec,
          webStop,
        };
        return true;
      }
    }

    if (typeof createAudioPlayer !== 'function') {
      return false;
    }

    this._ensureAudioModeConfigured();
    const player = this._getOrCreatePlayer(cueKey, spec);
    if (!player) return false;

    const token = (this._playTokens[cueKey] =
      (this._playTokens[cueKey] || 0) + 1);
    this._activeCue = {
      cueKey,
      priority,
      endsAtSec: this._clockSec + durSec,
      webStop: null,
    };

    const startPlayback = () => {
      if (
        this._disposed ||
        this._backgrounded ||
        (this._paused && priority !== PLAYER_VOCAL_PRIORITIES.DEATH) ||
        this._playTokens[cueKey] !== token
      ) {
        return;
      }
      try {
        player.muted = Boolean(this._muted);
        player.volume = finalGain;
        player.play?.();
      } catch {
        // Isolate native playback errors.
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
   * Marks non-lethal damage so a single strained recovery sigh triggers once
   * after the damage vocal + post-vocal hold window completes.
   */
  notifyNonLethalDamage(durationSec = STRAINED_BREATHING_DURATION_SEC) {
    if (this._disposed) return 0;
    const safeDur = clampNumber(
      durationSec,
      0,
      8.0,
      STRAINED_BREATHING_DURATION_SEC
    );
    this._strainedRemainingSec = Math.max(this._strainedRemainingSec, safeDur);
    this._strainedSighPending = safeDur > 0;
    return this._strainedRemainingSec;
  }

  /**
   * Plays a light (< 28 dmg) or heavy (>= 28 dmg) player damage vocal with
   * deterministic 3-variant rotation and post-damage strained recovery latch.
   */
  playDamageVocal(options = {}) {
    if (this._disposed || this._paused || this._backgrounded) return false;

    const isHeavy =
      Boolean(options?.heavy) ||
      options?.tier === 'heavy' ||
      options?.tier === PLAYER_VOCAL_RECIPE_IDS.DAMAGE_HEAVY ||
      (Number.isFinite(Number(options?.damageAmount)) &&
        Number(options.damageAmount) >= HEAVY_DAMAGE_THRESHOLD);

    const variants = isHeavy ? DAMAGE_HEAVY_VARIANTS : DAMAGE_LIGHT_VARIANTS;
    const variantIdx = isHeavy
      ? this._heavyDamageVariantIndex % variants.length
      : this._lightDamageVariantIndex % variants.length;
    const spec = variants[variantIdx];

    if (isHeavy) {
      this._heavyDamageVariantIndex = (variantIdx + 1) % variants.length;
    } else {
      this._lightDamageVariantIndex = (variantIdx + 1) % variants.length;
    }

    const played = this._playMonophonicSpec(spec.id, spec, {
      id: `player:${spec.recipeType}`,
      text: isHeavy ? 'Player severely hurt' : 'Player hurt',
      priority: 10,
    });

    if (options?.strained !== false) {
      const strainedHold = Number.isFinite(Number(options?.strainedDurationSec))
        ? Number(options.strainedDurationSec)
        : STRAINED_BREATHING_DURATION_SEC;
      this.notifyNonLethalDamage(strainedHold + spec.durationSec);
    }

    return played;
  }

  /**
   * Plays the highest-priority collapsing death exhale/groan, preempting any
   * active player vocal. Guarded against duplicate triggers in one run.
   */
  playDeathVocal() {
    if (this._disposed || this._backgrounded || this._deathVocalPlayed) {
      return false;
    }
    this._deathVocalPlayed = true;
    this._strainedRemainingSec = 0;
    this._strainedSighPending = false;
    this._reliefSighPending = false;
    return this._playMonophonicSpec(DEATH_RECIPE.id, DEATH_RECIPE, {
      id: 'player:death',
      text: 'Player died',
      priority: 20,
    });
  }

  _playTransitionSigh(stateKey, reason) {
    const baseProfile =
      PLAYER_BREATHING_PROFILES[stateKey] ||
      PLAYER_BREATHING_PROFILES[PLAYER_BREATHING_STATES.RESTING];
    const variantIdx = (this._breathVariantIndices[stateKey] || 0) % 3;
    this._breathVariantIndices[stateKey] = (variantIdx + 1) % 3;

    const durScale = variantIdx === 1 ? 1.05 : variantIdx === 2 ? 0.95 : 1.0;
    const airDelta = variantIdx === 1 ? -22 : variantIdx === 2 ? 22 : 0;
    const cueKey = `${baseProfile.id}_v${variantIdx}`;

    const spec = {
      id: cueKey,
      voiced: false,
      variantIndex: variantIdx,
      priority: baseProfile.priority,
      durationSec: baseProfile.durationSec * durScale,
      attackSec: baseProfile.attackSec,
      releaseSec: baseProfile.releaseSec,
      aspirationGain: baseProfile.aspirationGain,
      f1Hz: baseProfile.f1Hz + airDelta,
      f1Q: baseProfile.f1Q,
      f2Hz: baseProfile.f2Hz + airDelta * 1.4,
      f2Q: baseProfile.f2Q,
      warmLowpassHz: baseProfile.warmLowpassHz,
      gain: baseProfile.gain,
      postVocalBreathHoldSec: 0,
    };

    const cooldownSec = Math.max(
      MIN_SIGH_COOLDOWN_SEC,
      baseProfile.cooldownSec || MIN_SIGH_COOLDOWN_SEC
    );
    this._nextSighAllowedAtSec = this._clockSec + cooldownSec;

    return this._playMonophonicSpec(cueKey, spec, {
      id: `player:breath:${reason || stateKey}`,
      text: resolveBreathSubtitleText(stateKey),
      priority: 2,
    });
  }

  /**
   * Zero-allocation per-frame transition-only breathing/sigh update matching
   * Web `PlayerVocalController.updateBreathing`.
   */
  stepFrame(frame = {}) {
    if (this._disposed || this._paused || this._backgrounded) return false;
    const dt = clampNumber(frame?.dt, 0, 0.15, 0.016);
    this._clockSec += dt;

    if (dt > 0 && this._strainedRemainingSec > 0) {
      this._strainedRemainingSec = Math.max(0, this._strainedRemainingSec - dt);
      if (this._strainedRemainingSec <= 0) {
        this._strainedSighPending = false;
      }
    }

    this._pruneExpiredCue();

    const resolved = resolvePlayerBreathingStateInto(
      frame,
      this._strainedRemainingSec,
      this._resolveScratch
    );
    this._currentBreathingState = resolved.state;

    const targetProfile =
      PLAYER_BREATHING_PROFILES[resolved.state] ||
      PLAYER_BREATHING_PROFILES[PLAYER_BREATHING_STATES.RESTING];
    const targetIntensity =
      resolved.state === PLAYER_BREATHING_STATES.RESTING
        ? 0.12
        : targetProfile.intensity;
    const tau =
      targetIntensity > this._smoothedBreathIntensity ? 0.32 : 0.62;
    const alpha = dt > 0 ? 1 - Math.exp(-dt / tau) : 1;
    this._smoothedBreathIntensity +=
      (targetIntensity - this._smoothedBreathIntensity) * alpha;

    // Accumulate exertion/danger duration so only sustained activity earns a settling relief sigh
    if (
      resolved.state === PLAYER_BREATHING_STATES.RUNNING ||
      resolved.state === PLAYER_BREATHING_STATES.DANGER ||
      resolved.state === PLAYER_BREATHING_STATES.LOW_STAMINA ||
      resolved.state === PLAYER_BREATHING_STATES.EXHAUSTED ||
      resolved.state === PLAYER_BREATHING_STATES.STRAINED
    ) {
      this._exertionAccumSec = Math.min(30, this._exertionAccumSec + dt);
      if (
        this._exertionAccumSec >= EXERTION_RELIEF_THRESHOLD_SEC ||
        resolved.state === PLAYER_BREATHING_STATES.EXHAUSTED ||
        resolved.state === PLAYER_BREATHING_STATES.STRAINED
      ) {
        this._reliefSighPending = true;
      }
    } else if (
      resolved.state === PLAYER_BREATHING_STATES.RESTING &&
      !this._reliefSighPending
    ) {
      this._exertionAccumSec = Math.max(0, this._exertionAccumSec - dt);
    }

    // Rearm exhaustion latch only once stamina recovers >= 35%
    if (
      resolved.staminaRatio >= LOW_STAMINA_RATIO_THRESHOLD &&
      resolved.state !== PLAYER_BREATHING_STATES.EXHAUSTED
    ) {
      this._exhaustedSighLatched = false;
    }

    const canPlaySighNow =
      this._breathingEnabled &&
      this._clockSec >= this._nextSighAllowedAtSec &&
      this._canTriggerBreathing() &&
      !this._isCueActive();

    // 1. Strained recovery (single sigh after non-lethal damage vocal/hold completes)
    if (resolved.state === PLAYER_BREATHING_STATES.STRAINED) {
      if (this._strainedSighPending && canPlaySighNow) {
        this._strainedSighPending = false;
        this._reliefSighPending = false;
        this._exertionAccumSec = 0;
        return this._playTransitionSigh(
          PLAYER_BREATHING_STATES.STRAINED,
          'strained_recovery'
        );
      }
      return false;
    }

    // 2. Exhaustion onset (single tired exhale sigh; latched until stamina recovers)
    if (resolved.state === PLAYER_BREATHING_STATES.EXHAUSTED) {
      if (!this._exhaustedSighLatched) {
        this._exhaustedSighLatched = true;
        if (canPlaySighNow) {
          this._reliefSighPending = false;
          this._exertionAccumSec = 0;
          return this._playTransitionSigh(
            PLAYER_BREATHING_STATES.EXHAUSTED,
            'exhaustion_onset'
          );
        }
      }
      return false;
    }

    // 3. Exertion / danger relief (single settling sigh when resting after sustained exertion/danger)
    if (
      resolved.state === PLAYER_BREATHING_STATES.RESTING &&
      this._reliefSighPending
    ) {
      const hadSustained =
        this._exertionAccumSec >= EXERTION_RELIEF_THRESHOLD_SEC;
      this._reliefSighPending = false;
      this._exertionAccumSec = 0;
      if (hadSustained && canPlaySighNow) {
        return this._playTransitionSigh(
          PLAYER_BREATHING_STATES.RESTING,
          'exertion_relief'
        );
      }
    }

    return false;
  }

  stopActive({ immediate = true, preserveDeath = false } = {}) {
    this._pruneExpiredCue();
    const active = this._activeCue;
    if (
      preserveDeath &&
      active &&
      active.priority === PLAYER_VOCAL_PRIORITIES.DEATH
    ) {
      return false;
    }

    if (active) {
      this._activeCue = null;
      if (typeof active.webStop === 'function') {
        active.webStop();
      }
      if (active.cueKey) {
        this._playTokens[active.cueKey] =
          (this._playTokens[active.cueKey] || 0) + 1;
        const player = this._playerPool.get(active.cueKey);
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

    if (immediate && !preserveDeath) {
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
    return Boolean(active);
  }

  pause({ preserveDeath = false } = {}) {
    this._paused = true;
    this.stopActive({ immediate: true, preserveDeath });
  }

  resume() {
    this._paused = false;
  }

  onGameOver() {
    this._strainedRemainingSec = 0;
    this._strainedSighPending = false;
    this._reliefSighPending = false;
    this.stopActive({ immediate: true, preserveDeath: true });
  }

  onVictory() {
    this._strainedRemainingSec = 0;
    this._strainedSighPending = false;
    this._reliefSighPending = false;
    this.stopActive({ immediate: true, preserveDeath: false });
  }

  resetForMaze() {
    this.stopActive({ immediate: true, preserveDeath: false });
    this._clockSec = 0;
    this._breathHoldUntilSec = 0;
    this._nextSighAllowedAtSec = 0;
    this._strainedRemainingSec = 0;
    this._exertionAccumSec = 0;
    this._exhaustedSighLatched = false;
    this._strainedSighPending = false;
    this._reliefSighPending = false;
    this._deathVocalPlayed = false;
    this._currentBreathingState = PLAYER_BREATHING_STATES.RESTING;
    this._smoothedBreathIntensity =
      PLAYER_BREATHING_PROFILES[PLAYER_BREATHING_STATES.RESTING].intensity;
  }

  handleAppBackground() {
    this._backgrounded = true;
    this.stopActive({ immediate: true, preserveDeath: false });
    for (const player of this._playerPool.values()) {
      this._releasePlayer(player);
    }
    this._playerPool.clear();
  }

  handleAppForeground() {
    this._backgrounded = false;
  }

  getState() {
    this._pruneExpiredCue();
    return {
      activeCueKey: this._activeCue ? this._activeCue.cueKey : null,
      activePriority: this._activeCue
        ? this._activeCue.priority
        : PLAYER_VOCAL_PRIORITIES.IDLE,
      breathingState: this._currentBreathingState,
      smoothedBreathIntensity: this._smoothedBreathIntensity,
      strainedRemainingSec: this._strainedRemainingSec,
      exertionAccumSec: this._exertionAccumSec,
    };
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.handleAppBackground();
    this._dataUris = Object.create(null);
    this._rawSamplesCache = Object.create(null);
    this._onSubtitle = null;
    try {
      this._webCtx?.close?.();
    } catch {
      // Ignore Web Audio close errors.
    }
    this._webCtx = null;
  }
}

export default PlayerVocalController;
