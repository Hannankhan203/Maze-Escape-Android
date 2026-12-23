/**
 * Procedural Hiding-Spot SFX Controller for THE ABYSS (Android / Expo).
 *
 * Synthesizes mono 16-bit PCM WAV data URIs at 22.05 kHz on demand for
 * `expo-audio` (with Web Audio fallback for web preview), following the same
 * zero-external-asset architecture used by `EnvironmentalFurnitureSfxController`.
 *
 * P03–P06 Scope:
 * - Procedural mechanical cues for `metal_cupboard`, `elevated_platform`,
 *   `pipe_crawlspace` (vinyl/canvas curtain rustle, track ring clink, pressurized
 *   steam hiss), `machinery_hiding` (cam-latch click, armored door swing/slam,
 *   compressor steam vent & turbine knock), `wall_alcove` (acoustic brush,
 *   concrete foot scrape), `heavy_industrial_curtains` (heavy PVC strip
 *   rustle, brass grommet ring slide, overhead track rail clatter),
 *   `floor_hatch` (wheel unlatch, ladder clanks, iron lid slam/groan), and
 *   `storage_shelves` (tarpaulin brush, crate knock, racking clatter), plus
 *   `hide_denied` and subtitle helpers.
 */

import { Platform } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { HIDING_SPOT_CONFIG, HIDING_SPOT_TYPES } from '../mechanics/hidingConfig';
import { AUDIO_DEFAULTS } from '../../theme/tokens';

const SAMPLE_RATE = 22050;
const MIN_AUDIBLE_GAIN = 0.001;
const MIN_CUE_COOLDOWN_MS = 140;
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

function deterministicNoise(index, salt = 31) {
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

function metallicPing(t, baseFreq = 220, harmonicRatio = 2.6, decay = 14) {
  if (t < 0) return 0;
  return (
    (Math.sin(2 * Math.PI * baseFreq * t) * 0.68 +
      Math.sin(2 * Math.PI * baseFreq * harmonicRatio * t) * 0.32) *
    expEnv(t, 0.0025, decay)
  );
}

function synthesizeCueSamples(spec) {
  const length = Math.max(1, Math.floor(spec.duration * SAMPLE_RATE));
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    samples[i] = spec.render(i / SAMPLE_RATE, i, spec.duration);
  }
  return samples;
}

export const HIDING_CUE_SPECS = Object.freeze({
  cupboard_door_open: {
    duration: 0.34,
    gainScale: 0.44,
    render: (t, i) => {
      const latch =
        (Math.sin(2 * Math.PI * 860 * t) * 0.28 +
          deterministicNoise(i, 11) * 0.24) *
        expEnv(t, 0.002, 34);
      const hingeT = t - 0.04;
      const freq = 480 + Math.sin(hingeT * 16) * 55 - hingeT * 120;
      const hinge =
        hingeT > 0
          ? (Math.sin(2 * Math.PI * freq * hingeT) * 0.28 +
              Math.sin(2 * Math.PI * (freq * 1.46) * hingeT) * 0.14) *
            expEnv(hingeT, 0.025, 8.2)
          : 0;
      return latch + hinge;
    },
  },
  cupboard_door_close: {
    duration: 0.26,
    gainScale: 0.52,
    render: (t, i) => {
      const thump =
        Math.sin(2 * Math.PI * (150 - t * 180) * t) *
        0.52 *
        expEnv(t, 0.003, 18);
      const metallicRing =
        (Math.sin(2 * Math.PI * 390 * t) * 0.22 +
          Math.sin(2 * Math.PI * 740 * t) * 0.16) *
        expEnv(t, 0.002, 16);
      const clickT = t - 0.03;
      const latchClick =
        clickT > 0
          ? (Math.sin(2 * Math.PI * 1120 * clickT) * 0.25 +
              deterministicNoise(i, 19) * 0.2) *
            expEnv(clickT, 0.001, 42)
          : 0;
      return thump + metallicRing + latchClick;
    },
  },
  cupboard_enter: {
    duration: 0.36,
    gainScale: 0.54,
    render: (t, i) => {
      const rub =
        deterministicNoise(i, 23) *
        0.16 *
        expEnv(t, 0.015, 11) *
        Math.sin(2 * Math.PI * 190 * t);
      const closeT = t - 0.1;
      const shut =
        closeT > 0
          ? (Math.sin(2 * Math.PI * (165 - closeT * 170) * closeT) * 0.5 +
              Math.sin(2 * Math.PI * 520 * closeT) * 0.2 +
              deterministicNoise(i, 29) * 0.18) *
            expEnv(closeT, 0.004, 15)
          : 0;
      return rub + shut;
    },
  },
  cupboard_exit: {
    duration: 0.34,
    gainScale: 0.48,
    render: (t, i) => {
      const unlatch =
        (Math.sin(2 * Math.PI * 920 * t) * 0.24 +
          deterministicNoise(i, 37) * 0.2) *
        expEnv(t, 0.002, 30);
      const creakT = t - 0.035;
      const f = 430 + Math.sin(creakT * 19) * 48;
      const creak =
        creakT > 0
          ? (Math.sin(2 * Math.PI * f * creakT) * 0.3 +
              Math.sin(2 * Math.PI * (f * 1.52) * creakT) * 0.14) *
            expEnv(creakT, 0.02, 8.5)
          : 0;
      return unlatch + creak;
    },
  },
  cupboard_forced_exit: {
    duration: 0.42,
    gainScale: 0.68,
    render: (t, i) => {
      const slam =
        (Math.sin(2 * Math.PI * (210 - t * 260) * t) * 0.65 +
          Math.sin(2 * Math.PI * 460 * t) * 0.28 +
          deterministicNoise(i, 41) * 0.45) *
        expEnv(t, 0.002, 13);
      const rattleT = t - 0.12;
      const rattle =
        rattleT > 0
          ? (Math.sin(2 * Math.PI * 330 * rattleT) * 0.22 +
              deterministicNoise(i, 47) * 0.22) *
            expEnv(rattleT, 0.005, 14)
          : 0;
      return slam + rattle;
    },
  },
  cupboard_warning: {
    duration: 0.28,
    gainScale: 0.34,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * 118 * t) * 0.32 +
        Math.sin(2 * Math.PI * 246 * t) * 0.16 +
        deterministicNoise(i, 53) * 0.12) *
      expEnv(t, 0.02, 10),
  },
  platform_mount: {
    duration: 0.38,
    gainScale: 0.56,
    render: (t, i) => {
      const grabBar =
        (Math.sin(2 * Math.PI * 620 * t) * 0.26 +
          Math.sin(2 * Math.PI * 1080 * t) * 0.14 +
          deterministicNoise(i, 61) * 0.18) *
        expEnv(t, 0.003, 22);
      const deckT = t - 0.14;
      const deckStep =
        deckT > 0
          ? (Math.sin(2 * Math.PI * (124 - deckT * 110) * deckT) * 0.52 +
              Math.sin(2 * Math.PI * 310 * deckT) * 0.2 +
              deterministicNoise(i, 67) * 0.2) *
            expEnv(deckT, 0.005, 14)
          : 0;
      return grabBar + deckStep;
    },
  },
  platform_dismount: {
    duration: 0.34,
    gainScale: 0.56,
    render: (t, i) => {
      const scrape =
        (Math.sin(2 * Math.PI * 410 * t) * 0.18 +
          deterministicNoise(i, 71) * 0.16) *
        expEnv(t, 0.006, 18);
      const landT = t - 0.13;
      const landThud =
        landT > 0
          ? (Math.sin(2 * Math.PI * (92 - landT * 120) * landT) * 0.65 +
              deterministicNoise(i, 79) * 0.28) *
            expEnv(landT, 0.003, 16)
          : 0;
      return scrape + landThud;
    },
  },
  platform_forced_exit: {
    duration: 0.44,
    gainScale: 0.66,
    render: (t, i) => {
      const slip =
        (Math.sin(2 * Math.PI * (540 - t * 320) * t) * 0.34 +
          deterministicNoise(i, 83) * 0.28) *
        expEnv(t, 0.004, 15);
      const dropT = t - 0.16;
      const impact =
        dropT > 0
          ? (Math.sin(2 * Math.PI * (86 - dropT * 95) * dropT) * 0.72 +
              deterministicNoise(i, 89) * 0.38) *
            expEnv(dropT, 0.002, 13)
          : 0;
      return slip + impact;
    },
  },
  platform_warning: {
    duration: 0.32,
    gainScale: 0.38,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * (104 + Math.sin(t * 20) * 12) * t) * 0.42 +
        Math.sin(2 * Math.PI * 268 * t) * 0.18 +
        deterministicNoise(i, 97) * 0.1) *
      expEnv(t, 0.025, 8.5),
  },
  crawlspace_enter: {
    duration: 0.34,
    gainScale: 0.5,
    render: (t, i) => {
      const vinylRustle =
        deterministicNoise(i, 111) *
        (0.28 + 0.14 * Math.sin(2 * Math.PI * 18 * t)) *
        expEnv(t, 0.02, 7.5);
      const trackRing =
        (Math.sin(2 * Math.PI * 1240 * t) * 0.12 +
          Math.sin(2 * Math.PI * 1860 * t) * 0.08) *
        expEnv(t, 0.002, 26);
      const padT = t - 0.12;
      const matDrop =
        padT > 0
          ? (Math.sin(2 * Math.PI * (108 - padT * 120) * padT) * 0.38 +
              deterministicNoise(i, 117) * 0.16) *
            expEnv(padT, 0.005, 16)
          : 0;
      return vinylRustle + trackRing + matDrop;
    },
  },
  crawlspace_exit: {
    duration: 0.32,
    gainScale: 0.48,
    render: (t, i) => {
      const stripSweep =
        deterministicNoise(i, 127) *
        (0.26 + 0.16 * Math.sin(2 * Math.PI * 22 * t)) *
        expEnv(t, 0.015, 8.2);
      const ringClink =
        (Math.sin(2 * Math.PI * 1420 * t) * 0.15 +
          Math.sin(2 * Math.PI * 2140 * t) * 0.1) *
        expEnv(t, 0.002, 22);
      const stepT = t - 0.14;
      const footStep =
        stepT > 0
          ? Math.sin(2 * Math.PI * (125 - stepT * 140) * stepT) *
            0.34 *
            expEnv(stepT, 0.003, 18)
          : 0;
      return stripSweep + ringClink + footStep;
    },
  },
  crawlspace_forced_exit: {
    duration: 0.42,
    gainScale: 0.66,
    render: (t, i) => {
      const steamHiss =
        deterministicNoise(i, 131) * 0.46 * expEnv(t, 0.004, 6.2);
      const valvePing =
        (Math.sin(2 * Math.PI * 1680 * t) * 0.24 +
          Math.sin(2 * Math.PI * 2380 * t) * 0.14) *
        expEnv(t, 0.002, 18);
      const pipeThump =
        Math.sin(2 * Math.PI * (190 - t * 210) * t) *
        0.5 *
        expEnv(t, 0.003, 12);
      return steamHiss + valvePing + pipeThump;
    },
  },
  crawlspace_warning: {
    duration: 0.3,
    gainScale: 0.36,
    render: (t, i) =>
      (deterministicNoise(i, 139) * 0.26 +
        Math.sin(2 * Math.PI * 142 * t) * 0.22 +
        Math.sin(2 * Math.PI * 680 * t) * 0.1) *
      expEnv(t, 0.025, 8.0),
  },
  machinery_latch_open: {
    duration: 0.18,
    gainScale: 0.44,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * 1040 * t) * 0.3 +
        Math.sin(2 * Math.PI * 1580 * t) * 0.16 +
        deterministicNoise(i, 149) * 0.24) *
      expEnv(t, 0.002, 30),
  },
  machinery_latch_close: {
    duration: 0.16,
    gainScale: 0.46,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * 820 * t) * 0.32 +
        Math.sin(2 * Math.PI * 1340 * t) * 0.18 +
        deterministicNoise(i, 151) * 0.24) *
      expEnv(t, 0.002, 34),
  },
  machinery_door_open: {
    duration: 0.34,
    gainScale: 0.48,
    render: (t, i) => {
      const cam =
        (Math.sin(2 * Math.PI * 960 * t) * 0.26 +
          deterministicNoise(i, 157) * 0.2) *
        expEnv(t, 0.002, 32);
      const swingT = t - 0.035;
      const f = 340 + Math.sin(swingT * 14) * 38 - swingT * 90;
      const hinge =
        swingT > 0
          ? (Math.sin(2 * Math.PI * f * swingT) * 0.3 +
              Math.sin(2 * Math.PI * (f * 1.54) * swingT) * 0.14) *
            expEnv(swingT, 0.02, 7.8)
          : 0;
      return cam + hinge;
    },
  },
  machinery_door_close: {
    duration: 0.28,
    gainScale: 0.56,
    render: (t, i) => {
      const plateSlam =
        Math.sin(2 * Math.PI * (135 - t * 155) * t) *
        0.56 *
        expEnv(t, 0.003, 17);
      const shellRing =
        (Math.sin(2 * Math.PI * 310 * t) * 0.24 +
          Math.sin(2 * Math.PI * 620 * t) * 0.15) *
        expEnv(t, 0.002, 15);
      const latchT = t - 0.045;
      const latchSnap =
        latchT > 0
          ? (Math.sin(2 * Math.PI * 1080 * latchT) * 0.24 +
              deterministicNoise(i, 163) * 0.2) *
            expEnv(latchT, 0.001, 38)
          : 0;
      return plateSlam + shellRing + latchSnap;
    },
  },
  machinery_enter: {
    duration: 0.38,
    gainScale: 0.56,
    render: (t, i) => {
      const skidStep =
        (Math.sin(2 * Math.PI * 175 * t) * 0.26 +
          deterministicNoise(i, 167) * 0.18) *
        expEnv(t, 0.006, 14);
      const shutT = t - 0.11;
      const doorShut =
        shutT > 0
          ? (Math.sin(2 * Math.PI * (142 - shutT * 145) * shutT) * 0.54 +
              Math.sin(2 * Math.PI * 410 * shutT) * 0.22 +
              deterministicNoise(i, 173) * 0.2) *
            expEnv(shutT, 0.003, 14)
          : 0;
      const latchT = t - 0.18;
      const latchLock =
        latchT > 0
          ? Math.sin(2 * Math.PI * 1140 * latchT) *
            0.22 *
            expEnv(latchT, 0.001, 40)
          : 0;
      return skidStep + doorShut + latchLock;
    },
  },
  machinery_exit: {
    duration: 0.36,
    gainScale: 0.52,
    render: (t, i) => {
      const unlatch =
        (Math.sin(2 * Math.PI * 990 * t) * 0.26 +
          deterministicNoise(i, 179) * 0.2) *
        expEnv(t, 0.002, 28);
      const hingeT = t - 0.04;
      const f = 320 + Math.sin(hingeT * 17) * 34;
      const groan =
        hingeT > 0
          ? (Math.sin(2 * Math.PI * f * hingeT) * 0.32 +
              Math.sin(2 * Math.PI * (f * 1.48) * hingeT) * 0.16) *
            expEnv(hingeT, 0.02, 8.2)
          : 0;
      return unlatch + groan;
    },
  },
  machinery_forced_exit: {
    duration: 0.44,
    gainScale: 0.68,
    render: (t, i) => {
      const steamBurst =
        deterministicNoise(i, 181) * 0.48 * expEnv(t, 0.003, 7.2);
      const doorSlam =
        (Math.sin(2 * Math.PI * (195 - t * 230) * t) * 0.64 +
          Math.sin(2 * Math.PI * 420 * t) * 0.26) *
        expEnv(t, 0.002, 12);
      const rattleT = t - 0.14;
      const turbineRattle =
        rattleT > 0
          ? (Math.sin(2 * Math.PI * 265 * rattleT) * 0.22 +
              deterministicNoise(i, 191) * 0.2) *
            expEnv(rattleT, 0.005, 13)
          : 0;
      return steamBurst + doorSlam + turbineRattle;
    },
  },
  machinery_warning: {
    duration: 0.32,
    gainScale: 0.38,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * 132 * t) * 0.34 +
        Math.sin(2 * Math.PI * 284 * t) * 0.18 +
        deterministicNoise(i, 197) * 0.16) *
      expEnv(t, 0.02, 9.2),
  },
  alcove_enter: {
    duration: 0.3,
    gainScale: 0.44,
    render: (t, i) => {
      const clothBrush =
        deterministicNoise(i, 211) *
        (0.2 + 0.1 * Math.sin(2 * Math.PI * 14 * t)) *
        expEnv(t, 0.018, 9.5);
      const stepT = t - 0.08;
      const concreteStep =
        stepT > 0
          ? (Math.sin(2 * Math.PI * (128 - stepT * 140) * stepT) * 0.34 +
              deterministicNoise(i, 223) * 0.16) *
            expEnv(stepT, 0.004, 17)
          : 0;
      return clothBrush + concreteStep;
    },
  },
  alcove_exit: {
    duration: 0.28,
    gainScale: 0.44,
    render: (t, i) => {
      const scuff =
        deterministicNoise(i, 227) * 0.2 * expEnv(t, 0.01, 12) +
        Math.sin(2 * Math.PI * (142 - t * 150) * t) *
          0.3 *
          expEnv(t, 0.004, 18);
      const railTapT = t - 0.06;
      const railTap =
        railTapT > 0
          ? Math.sin(2 * Math.PI * 520 * railTapT) *
            0.12 *
            expEnv(railTapT, 0.002, 24)
          : 0;
      return scuff + railTap;
    },
  },
  alcove_forced_exit: {
    duration: 0.38,
    gainScale: 0.62,
    render: (t, i) => {
      const concreteScrape =
        (deterministicNoise(i, 233) * 0.42 +
          Math.sin(2 * Math.PI * (175 - t * 210) * t) * 0.52) *
        expEnv(t, 0.003, 12);
      const grabClankT = t - 0.07;
      const grabClank =
        grabClankT > 0
          ? (Math.sin(2 * Math.PI * 640 * grabClankT) * 0.22 +
              Math.sin(2 * Math.PI * 1020 * grabClankT) * 0.12) *
            expEnv(grabClankT, 0.002, 19)
          : 0;
      return concreteScrape + grabClank;
    },
  },
  alcove_warning: {
    duration: 0.28,
    gainScale: 0.34,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * 114 * t) * 0.3 +
        Math.sin(2 * Math.PI * 228 * t) * 0.14 +
        deterministicNoise(i, 239) * 0.14) *
      expEnv(t, 0.02, 9.5),
  },
  curtains_enter: {
    duration: 0.34,
    gainScale: 0.48,
    render: (t, i) => {
      const pvcRustle =
        deterministicNoise(i, 241) *
        (0.28 + 0.16 * Math.sin(2 * Math.PI * 19 * t)) *
        expEnv(t, 0.018, 7.2);
      const ringSlide =
        (Math.sin(2 * Math.PI * 1180 * t) * 0.14 +
          Math.sin(2 * Math.PI * 1740 * t) * 0.09) *
        expEnv(t, 0.002, 24);
      const stepT = t - 0.11;
      const step =
        stepT > 0
          ? Math.sin(2 * Math.PI * (116 - stepT * 120) * stepT) *
            0.3 *
            expEnv(stepT, 0.004, 17)
          : 0;
      return pvcRustle + ringSlide + step;
    },
  },
  curtains_exit: {
    duration: 0.32,
    gainScale: 0.48,
    render: (t, i) => {
      const stripPart =
        deterministicNoise(i, 251) *
        (0.28 + 0.18 * Math.sin(2 * Math.PI * 23 * t)) *
        expEnv(t, 0.014, 7.8);
      const ringClink =
        (Math.sin(2 * Math.PI * 1340 * t) * 0.16 +
          Math.sin(2 * Math.PI * 1980 * t) * 0.11) *
        expEnv(t, 0.002, 21);
      const stepT = t - 0.12;
      const footStep =
        stepT > 0
          ? Math.sin(2 * Math.PI * (130 - stepT * 135) * stepT) *
            0.32 *
            expEnv(stepT, 0.003, 18)
          : 0;
      return stripPart + ringClink + footStep;
    },
  },
  curtains_forced_exit: {
    duration: 0.4,
    gainScale: 0.64,
    render: (t, i) => {
      const stripThrash =
        deterministicNoise(i, 257) * 0.46 * expEnv(t, 0.004, 7.0);
      const railClatter =
        (Math.sin(2 * Math.PI * 1480 * t) * 0.24 +
          Math.sin(2 * Math.PI * 2210 * t) * 0.16 +
          Math.sin(2 * Math.PI * 760 * t) * 0.2) *
        expEnv(t, 0.002, 16);
      const thudT = t - 0.09;
      const thud =
        thudT > 0
          ? Math.sin(2 * Math.PI * (155 - thudT * 190) * thudT) *
            0.48 *
            expEnv(thudT, 0.003, 14)
          : 0;
      return stripThrash + railClatter + thud;
    },
  },
  curtains_warning: {
    duration: 0.3,
    gainScale: 0.34,
    render: (t, i) =>
      (deterministicNoise(i, 263) *
        (0.22 + 0.1 * Math.sin(2 * Math.PI * 12 * t)) +
        Math.sin(2 * Math.PI * 136 * t) * 0.22) *
      expEnv(t, 0.024, 8.2),
  },
  hatch_enter: {
    duration: 0.42,
    gainScale: 0.62,
    render: (t, i) => {
      const n = deterministicNoise(i, 107);
      const wheelTurn =
        Math.sin(2 * Math.PI * (340 - t * 90) * t) * expEnv(t, 0.005, 18) * 0.22;
      const ladderClank =
        metallicPing(t - 0.08, 220, 4.2, 16) * 0.34 +
        metallicPing(t - 0.21, 185, 3.8, 15) * 0.28;
      const lidDrop =
        Math.sin(2 * Math.PI * 94 * t) * expEnv(t - 0.29, 0.004, 14) * 0.42 +
        n * 0.16 * expEnv(t - 0.29, 0.003, 18);
      return wheelTurn + ladderClank + lidDrop;
    },
  },
  hatch_exit: {
    duration: 0.36,
    gainScale: 0.56,
    render: (t, i) => {
      const n = deterministicNoise(i, 109);
      const unlatch =
        metallicPing(t, 410, 2.4, 24) * 0.26 +
        Math.sin(2 * Math.PI * (165 + t * 240) * t) * expEnv(t, 0.014, 10.5) * 0.3;
      const bootStep =
        Math.sin(2 * Math.PI * 106 * t) * expEnv(t - 0.18, 0.005, 16) * 0.32 +
        n * 0.14 * expEnv(t - 0.05, 0.01, 14);
      return unlatch + bootStep;
    },
  },
  hatch_forced_exit: {
    duration: 0.54,
    gainScale: 0.84,
    render: (t, i) => {
      const n = deterministicNoise(i, 113);
      const lidBlow =
        metallicPing(t, 128, 3.6, 8.5) * 0.54 +
        Math.sin(2 * Math.PI * (115 - t * 65) * t) * expEnv(t, 0.003, 7.5) * 0.48;
      const collarClang =
        metallicPing(t - 0.12, 245, 2.9, 10) * 0.36 +
        n * 0.42 * expEnv(t, 0.004, 11);
      return lidBlow + collarClang;
    },
  },
  hatch_warning: {
    duration: 0.46,
    gainScale: 0.44,
    render: (t, i) => {
      const n = deterministicNoise(i, 127);
      const pitGroan =
        (Math.sin(2 * Math.PI * (68 + 6 * Math.sin(2 * Math.PI * 5 * t)) * t) * 0.36 +
          Math.sin(2 * Math.PI * 112 * t) * 0.18) *
        expEnv(t, 0.032, 6.2);
      const draftHiss = n * 0.18 * expEnv(t, 0.04, 7.5);
      return pitGroan + draftHiss;
    },
  },
  shelves_enter: {
    duration: 0.34,
    gainScale: 0.46,
    render: (t, i) => {
      const n = deterministicNoise(i, 131);
      const tarpBrush =
        n * (0.28 + 0.12 * Math.sin(2 * Math.PI * 15 * t)) * expEnv(t, 0.018, 9.5);
      const crateKnock =
        Math.sin(2 * Math.PI * 145 * t) * expEnv(t - 0.1, 0.004, 20) * 0.24 +
        Math.sin(2 * Math.PI * 98 * t) * expEnv(t - 0.18, 0.005, 18) * 0.2;
      return tarpBrush + crateKnock;
    },
  },
  shelves_exit: {
    duration: 0.3,
    gainScale: 0.46,
    render: (t, i) => {
      const n = deterministicNoise(i, 137);
      const tarpFlip =
        n * 0.26 * expEnv(t, 0.012, 11) +
        metallicPing(t - 0.08, 290, 2.1, 22) * 0.16;
      const stepOut = Math.sin(2 * Math.PI * 112 * t) * expEnv(t - 0.14, 0.004, 18) * 0.26;
      return tarpFlip + stepOut;
    },
  },
  shelves_forced_exit: {
    duration: 0.5,
    gainScale: 0.8,
    render: (t, i) => {
      const n = deterministicNoise(i, 139);
      const rackClatter =
        metallicPing(t, 260, 2.8, 9.5) * 0.42 +
        metallicPing(t - 0.11, 340, 2.4, 11) * 0.3;
      const crateImpact =
        Math.sin(2 * Math.PI * (120 - t * 65) * t) * expEnv(t, 0.004, 9) * 0.42 +
        n * 0.44 * expEnv(t, 0.005, 10.5);
      return rackClatter + crateImpact;
    },
  },
  shelves_warning: {
    duration: 0.36,
    gainScale: 0.42,
    render: (t, i) => {
      const n = deterministicNoise(i, 149);
      const woodCreak =
        Math.sin(2 * Math.PI * (128 + 18 * Math.sin(2 * Math.PI * 11 * t)) * t) *
        expEnv(t, 0.022, 8.8) *
        0.3;
      const tarpRustle = n * 0.16 * expEnv(t, 0.02, 10);
      return woodCreak + tarpRustle;
    },
  },
  hide_denied: {
    duration: 0.2,
    gainScale: 0.46,
    render: (t, i) =>
      (Math.sin(2 * Math.PI * (140 - t * 240) * t) * 0.5 +
        deterministicNoise(i, 103) * 0.24) *
      expEnv(t, 0.003, 24),
  },
});

export function resolveHidingCueKey(event = {}) {
  const action = event?.action;
  const spotType = event?.spotType;

  if (action === 'hide_denied') {
    return 'hide_denied';
  }

  if (spotType === HIDING_SPOT_TYPES.METAL_CUPBOARD) {
    if (action === 'door_open') return 'cupboard_door_open';
    if (action === 'door_close') return 'cupboard_door_close';
    if (action === 'enter') return 'cupboard_enter';
    if (action === 'exit') return 'cupboard_exit';
    if (action === 'forced_exit') return 'cupboard_forced_exit';
    if (action === 'warning') return 'cupboard_warning';
  }

  if (spotType === HIDING_SPOT_TYPES.ELEVATED_PLATFORM) {
    if (action === 'enter') return 'platform_mount';
    if (action === 'exit') return 'platform_dismount';
    if (action === 'forced_exit') return 'platform_forced_exit';
    if (action === 'warning') return 'platform_warning';
  }

  if (spotType === HIDING_SPOT_TYPES.PIPE_CRAWLSPACE) {
    if (action === 'enter') return 'crawlspace_enter';
    if (action === 'exit') return 'crawlspace_exit';
    if (action === 'forced_exit') return 'crawlspace_forced_exit';
    if (action === 'warning') return 'crawlspace_warning';
  }

  if (spotType === HIDING_SPOT_TYPES.MACHINERY_HIDING) {
    if (action === 'latch_open') return 'machinery_latch_open';
    if (action === 'latch_close') return 'machinery_latch_close';
    if (action === 'door_open') return 'machinery_door_open';
    if (action === 'door_close') return 'machinery_door_close';
    if (action === 'enter') return 'machinery_enter';
    if (action === 'exit') return 'machinery_exit';
    if (action === 'forced_exit') return 'machinery_forced_exit';
    if (action === 'warning') return 'machinery_warning';
  }

  if (spotType === HIDING_SPOT_TYPES.WALL_ALCOVE) {
    if (action === 'enter') return 'alcove_enter';
    if (action === 'exit') return 'alcove_exit';
    if (action === 'forced_exit') return 'alcove_forced_exit';
    if (action === 'warning') return 'alcove_warning';
  }

  if (spotType === HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS) {
    if (action === 'enter') return 'curtains_enter';
    if (action === 'exit') return 'curtains_exit';
    if (action === 'forced_exit') return 'curtains_forced_exit';
    if (action === 'warning') return 'curtains_warning';
  }

  if (spotType === HIDING_SPOT_TYPES.FLOOR_HATCH) {
    if (action === 'enter') return 'hatch_enter';
    if (action === 'exit') return 'hatch_exit';
    if (action === 'forced_exit') return 'hatch_forced_exit';
    if (action === 'warning') return 'hatch_warning';
  }

  if (spotType === HIDING_SPOT_TYPES.STORAGE_SHELVES) {
    if (action === 'enter') return 'shelves_enter';
    if (action === 'exit') return 'shelves_exit';
    if (action === 'forced_exit') return 'shelves_forced_exit';
    if (action === 'warning') return 'shelves_warning';
  }

  return null;
}

export function resolveHidingCueSubtitle(event = {}) {
  if (typeof event?.subtitle === 'string' && event.subtitle.length > 0) {
    return event.subtitle;
  }
  const cfg = event?.spotType ? HIDING_SPOT_CONFIG[event.spotType] : null;
  if (!cfg?.subtitles) return null;
  if (event.action === 'enter') return cfg.subtitles.enter || null;
  if (event.action === 'exit') return cfg.subtitles.exit || null;
  if (event.action === 'forced_exit') return cfg.subtitles.eject || null;
  if (event.action === 'warning') return cfg.subtitles.warning || null;
  return null;
}

export const MAX_CACHED_PLAYERS = 10;

export class HidingSpotSfxController {
  constructor(initialSettings = {}, callbacks = {}) {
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
    this._onSubtitle =
      typeof callbacks?.onSubtitle === 'function' ? callbacks.onSubtitle : null;
    this._dataUris = {};
    this._players = new Map();
    this._activeUntilByCue = new Map();
    this._playTokens = {};
    this._lastPlayByCue = {};
    this._webCtx = null;
  }

  _computeGain() {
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
    const spec = HIDING_CUE_SPECS[cueKey];
    if (!spec) return null;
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
    const spec = HIDING_CUE_SPECS[cueKey];
    if (!spec) return false;
    try {
      if (!this._webCtx) {
        this._webCtx = new AudioCtx();
      }
      const ctx = this._webCtx;
      if (ctx.state === 'suspended') {
        ctx.resume?.().catch?.(() => {});
      }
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
      if (!uri) return null;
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

  playHidingEvent(event = {}) {
    if (this._disposed || this._backgrounded || event?.paused) {
      return false;
    }
    const cueKey = event?.cueKey || resolveHidingCueKey(event);
    const spec = cueKey ? HIDING_CUE_SPECS[cueKey] : null;
    if (!spec) return false;

    const now = Date.now();
    const lastMs = this._lastPlayByCue[cueKey] || 0;
    if (now - lastMs < MIN_CUE_COOLDOWN_MS) {
      return false;
    }
    this._lastPlayByCue[cueKey] = now;

    const subtitle = resolveHidingCueSubtitle(event);
    if (subtitle && this._onSubtitle) {
      const numericPriority =
        event.action === 'forced_exit'
          ? 12
          : event.action === 'warning'
            ? 10
            : 7;
      try {
        this._onSubtitle({
          text: subtitle,
          category: 'sfx',
          priority: numericPriority,
          source: 'hiding_spot',
          spotType: event.spotType || null,
        });
      } catch {
        // Isolate subtitle dispatch errors.
      }
    }

    const baseGain = this._computeGain();
    if (baseGain <= MIN_AUDIBLE_GAIN) {
      return false;
    }

    const finalGain = clampUnit(baseGain * spec.gainScale, 0);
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
        // Isolate playback errors from gameplay.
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
    this._onSubtitle = null;
    try {
      this._webCtx?.close?.();
    } catch {
      // Ignore Web Audio close errors.
    }
    this._webCtx = null;
  }
}

export default HidingSpotSfxController;
