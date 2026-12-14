/**
 * Static bundled audio asset registry for THE ABYSS start-screen ambience.
 *
 * Every asset is referenced via a literal static require() so Metro bundles
 * all 12 native audio files cleanly for offline Android playback.
 */

export const START_AMBIENCE_BEDS = Object.freeze([
  Object.freeze({
    id: 'industrial_drone',
    label: 'Sub-Bass Drone & Transformer Hum',
    source: require('../../../assets/audio/start-screen/bed_industrial_drone.m4a'),
    durationSec: 24.0,
    mixGain: 0.9,
  }),
  Object.freeze({
    id: 'ventilation_pipes',
    label: 'Underground Ventilation & Hollow Pipe Resonance',
    source: require('../../../assets/audio/start-screen/bed_ventilation_pipes.m4a'),
    durationSec: 20.0,
    mixGain: 0.62,
  }),
  Object.freeze({
    id: 'dissonant_tonal',
    label: 'Unsettling Dissonant Tonal Bed',
    source: require('../../../assets/audio/start-screen/bed_dissonant_tonal.m4a'),
    durationSec: 24.0,
    mixGain: 0.36,
  }),
]);

export const INDUSTRIAL_EVENT_ASSETS = Object.freeze([
  Object.freeze({
    id: 'metallic_knock',
    channel: 'industrial',
    label: 'Distant Metallic Knock',
    source: require('../../../assets/audio/start-screen/event_industrial_metallic_knock.m4a'),
    durationSec: 3.8,
    mixGain: 0.72,
  }),
  Object.freeze({
    id: 'metal_scrape',
    channel: 'industrial',
    label: 'Rusty Structural Metal Scrape',
    source: require('../../../assets/audio/start-screen/event_industrial_metal_scrape.m4a'),
    durationSec: 5.6,
    mixGain: 0.64,
  }),
  Object.freeze({
    id: 'machinery_cycle',
    channel: 'industrial',
    label: 'Distant Machinery Strain Cycle',
    source: require('../../../assets/audio/start-screen/event_industrial_machinery_cycle.m4a'),
    durationSec: 7.4,
    mixGain: 0.62,
  }),
  Object.freeze({
    id: 'pipe_resonance',
    channel: 'industrial',
    label: 'Hollow Pipe Pressure Surge',
    source: require('../../../assets/audio/start-screen/event_industrial_pipe_resonance.m4a'),
    durationSec: 6.0,
    mixGain: 0.66,
  }),
  Object.freeze({
    id: 'structural_groan',
    channel: 'industrial',
    label: 'Subterranean Structural Groan',
    source: require('../../../assets/audio/start-screen/event_industrial_structural_groan.m4a'),
    durationSec: 8.2,
    mixGain: 0.64,
  }),
]);

export const PSYCH_EVENT_ASSETS = Object.freeze([
  Object.freeze({
    id: 'reversed_swell',
    channel: 'psych',
    label: 'Reversed Atmospheric Swell',
    source: require('../../../assets/audio/start-screen/event_psych_reversed_swell.m4a'),
    durationSec: 5.25,
    mixGain: 0.62,
  }),
  Object.freeze({
    id: 'breath_whisper',
    channel: 'psych',
    label: 'Nonverbal Distant Formant Exhale',
    source: require('../../../assets/audio/start-screen/event_psych_breath_whisper.m4a'),
    durationSec: 4.05,
    mixGain: 0.64,
  }),
  Object.freeze({
    id: 'dissonant_shimmer',
    channel: 'psych',
    label: 'Dissonant Bowed Steel Shimmer',
    source: require('../../../assets/audio/start-screen/event_psych_dissonant_shimmer.m4a'),
    durationSec: 8.3,
    mixGain: 0.52,
  }),
  Object.freeze({
    id: 'eerie_glint',
    channel: 'psych',
    label: 'Descending Harmonic Sigh',
    source: require('../../../assets/audio/start-screen/event_psych_eerie_glint.m4a'),
    durationSec: 4.1,
    mixGain: 0.5,
  }),
]);

export const FLASHLIGHT_AUDIO_ASSETS = Object.freeze({
  on: Object.freeze({
    id: 'flashlight_on',
    label: 'Flashlight Switch On',
    source: require('../../../assets/audio/sfx/flashlight_on.wav'),
    durationSec: 0.12,
    mixGain: 1.0,
  }),
  off: Object.freeze({
    id: 'flashlight_off',
    label: 'Flashlight Switch Off',
    source: require('../../../assets/audio/sfx/flashlight_off.wav'),
    durationSec: 0.12,
    mixGain: 1.0,
  }),
});

export const START_SCREEN_AUDIO_ASSETS = Object.freeze({
  beds: START_AMBIENCE_BEDS,
  industrialEvents: INDUSTRIAL_EVENT_ASSETS,
  psychEvents: PSYCH_EVENT_ASSETS,
  flashlight: FLASHLIGHT_AUDIO_ASSETS,
});

export default START_SCREEN_AUDIO_ASSETS;
