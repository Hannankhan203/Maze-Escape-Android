/**
 * Centralized native design tokens for THE ABYSS (Android).
 *
 * Translated directly from the verified web reference tokens and stylesheets:
 *   - reference/web-start-screen/src/styles/tokens.css
 *   - reference/web-start-screen/src/styles/components.css
 *   - reference/web-start-screen/src/styles/maze.css
 *   - reference/web-start-screen/src/styles/auth.css
 *   - reference/web-start-screen/src/game/three/threeConfig.js
 *   - reference/web-start-screen/src/game/three/StartScreenAmbienceController.js
 *   - reference/web-start-screen/src/game/engine/levelArrivalSequence.js
 *   - reference/web-start-screen/src/utils/persistence.js
 */

export const COLORS = Object.freeze({
  // 1. Surface & Wall Colors
  bgMain: '#090D14',
  bgDeep: '#090D14',
  bgTransition: '#030508',
  bgVoid: '#0C121C',
  bgChamber: '#182334',
  bgElevated: '#1F2D40',
  bgElevatedHover: '#26374D',
  bgRecessed: '#0E131D',

  wallBody: '#2A394F',
  wallBevel: '#3E5270',
  wallShadow: '#080D14',

  borderStone: '#2C3B52',
  borderActive: '#4A6285',
  backdrop: 'rgba(9, 13, 20, 0.8)',
  modalBackdrop: 'rgba(4, 7, 12, 0.75)',
  ghostHover: 'rgba(30, 43, 62, 0.65)',
  hairline: 'rgba(255, 255, 255, 0.03)',

  // 2. Typography Colors
  textPrimary: '#F1F5F9',
  textSecondary: '#94A3B8',
  textMuted: '#90A3B5',
  textInverse: '#090D14',
  textPlaceholder: '#64748B',

  // 3. Semantic & Entity Accents
  primaryAmber: '#F59E0B',
  player: '#F59E0B',
  playerHover: '#FBBF24',
  playerGlow: '#FDE68A',
  playerLip: '#B45309',
  playerBorder: 'rgba(245, 158, 11, 0.42)',

  exit: '#10B981',
  exitGlow: '#6EE7B7',
  exitLip: '#047857',
  success: '#34D399',

  cyan: '#38BDF8',
  shard: '#38BDF8',
  start: '#818CF8',

  danger: '#F43F5E',
  dangerHover: '#FB7185',
  dangerLip: '#9F1239',
  dangerText: '#FFF1F2',
  dangerVignetteBg: 'rgba(159, 18, 57, 0.34)',
  dangerVignetteBorder: 'rgba(244, 63, 94, 0.42)',

  // 4. Bevels & Top Inner Highlights
  bevelStone: 'rgba(241, 245, 249, 0.08)',
  bevelAmber: '#FDE68A',
  bevelDanger: 'rgba(255, 228, 230, 0.35)',

  // 5. Overlays, Scrims & Surface Accents
  startBaseRadialInner: 'rgba(15, 23, 42, 0.88)',
  startBaseRadialOuter: 'rgba(5, 7, 11, 0.98)',
  startScrimTop: 'rgba(5, 7, 11, 0.76)',
  startScrimBottom: 'rgba(5, 7, 11, 0.90)',
  startBackdropGlow: 'rgba(30, 41, 59, 0.35)',

  transitionScrimTop: 'rgba(5, 7, 11, 0.75)',
  transitionScrimBottom: 'rgba(5, 7, 11, 0.95)',
  transitionCabinBg: 'rgba(15, 23, 42, 0.85)',
  transitionCabinBorder: 'rgba(56, 189, 248, 0.2)',
  transitionCabinInnerGlow: 'rgba(56, 189, 248, 0.1)',
  transitionShaftGlow: 'rgba(56, 189, 248, 0.3)',
  transitionFlicker: 'rgba(56, 189, 248, 0.02)',
  transitionScanline: 'rgba(0, 0, 0, 0.25)',
  transitionCrtRed: 'rgba(255, 0, 0, 0.03)',
  transitionCrtGreen: 'rgba(0, 255, 0, 0.01)',
  transitionCrtBlue: 'rgba(0, 0, 255, 0.03)',

  accountBarBg: 'rgba(10, 15, 24, 0.82)',
  accountBarBorder: 'rgba(44, 59, 82, 0.78)',

  // 5b. Pause Screen Atmospheric Overlay & Surface Tokens (from web-pause-screen)
  pauseBaseBg: '#06080D',
  pauseScrimTop: 'rgba(5, 7, 11, 0.76)',
  pauseScrimBottom: 'rgba(5, 7, 11, 0.90)',
  pauseGlowCrimson: 'rgba(225, 29, 72, 0.14)',
  pauseGlowCrimsonSoft: 'rgba(225, 29, 72, 0.06)',
  pauseGlowEmerald: 'rgba(16, 185, 129, 0.05)',
  pauseGlowEmeraldSoft: 'rgba(16, 185, 129, 0.025)',
  pausePanelBg: 'rgba(12, 16, 24, 0.88)',
  pausePanelBorder: '#2E3D57',
  pauseButtonBg: 'rgba(17, 23, 34, 0.88)',
  pauseButtonHoverBg: 'rgba(24, 34, 50, 0.94)',
  pauseButtonLip: '#0B1018',
  pauseTitleGlow: 'rgba(225, 29, 72, 0.30)',
  pauseCrimsonAccent: '#E11D48',
  pauseCrimsonSoft: 'rgba(225, 29, 72, 0.16)',
  pauseCrimsonBorder: 'rgba(225, 29, 72, 0.42)',

  // 6. Status & Alert Callouts (from auth.css)
  errorBg: 'rgba(244, 63, 94, 0.12)',
  errorBorder: 'rgba(244, 63, 94, 0.38)',
  errorText: '#FECDD3',

  successBg: 'rgba(16, 185, 129, 0.12)',
  successBorder: 'rgba(16, 185, 129, 0.38)',
  successText: '#6EE7B7',

  infoBg: 'rgba(56, 189, 248, 0.08)',
  infoBorder: 'rgba(56, 189, 248, 0.28)',
  infoText: '#BAE6FD',

  warningBg: 'rgba(245, 158, 11, 0.1)',
  warningBorder: 'rgba(245, 158, 11, 0.38)',
  warningText: '#FDE68A',

  inputFocusRing: 'rgba(245, 158, 11, 0.22)',

  // 6b. Extended Semantic UI, HUD, Ability & Surface Tokens (VIS-014)
  dangerLight: '#F87171',
  dangerRed: '#EF4444',
  dangerSoft: '#FECACA',
  dangerSubtleBg: 'rgba(239, 68, 68, 0.14)',
  dangerSubtleBorder: 'rgba(239, 68, 68, 0.48)',
  dangerDeepBg: 'rgba(220, 38, 38, 0.48)',

  playerSoft: '#FEF3C7',
  playerSubtleBg: 'rgba(245, 158, 11, 0.16)',
  playerGlowSoft: 'rgba(245, 158, 11, 0.18)',
  playerGlowMedium: 'rgba(245, 158, 11, 0.2)',
  playerSubtleBgStrong: 'rgba(245, 158, 11, 0.22)',
  playerBorderStrong: 'rgba(245, 158, 11, 0.45)',
  playerBorderHover: 'rgba(251, 191, 36, 0.6)',

  shardViolet: '#A855F7',
  shardVioletGlow: '#E9D5FF',
  shardVioletSoft: '#C4B5FD',
  shardVioletSubtleBg: 'rgba(168, 85, 247, 0.14)',
  shardVioletBorder: 'rgba(168, 85, 247, 0.36)',
  shardVioletBorderStrong: 'rgba(168, 85, 247, 0.45)',

  cyanBright: '#22D3EE',
  cyanIce: '#67E8F9',
  cyanSubtleBg: 'rgba(56, 189, 248, 0.14)',
  cyanSubtleBorder: 'rgba(56, 189, 248, 0.28)',
  cyanGlowClear: 'rgba(56, 189, 248, 0)',

  tealBright: '#2DD4BF',
  tealSoft: '#99F6E4',
  tealBg: 'rgba(13, 45, 42, 0.88)',

  exitSoft: '#D1FAE5',
  exitSubtleBg: 'rgba(16, 185, 129, 0.12)',
  exitSubtleBorder: 'rgba(16, 185, 129, 0.45)',

  shadowDeep: '#06090E',
  slate900: '#1E293B',
  slate700: '#334155',
  subPageRootBg: 'rgba(6, 9, 15, 0.90)',
  subPageHeaderBg: 'rgba(9, 13, 20, 0.72)',
  scrimClear: 'rgba(5, 7, 11, 0)',
  hairlinePressed: 'rgba(255, 255, 255, 0.06)',

  hudPanelBg: 'rgba(12, 18, 28, 0.8)',
  hudPanelDarkBg: 'rgba(11, 16, 26, 0.84)',
  hudPanelDenseBg: 'rgba(11, 16, 26, 0.92)',
  hudSurfaceDark: 'rgba(12, 17, 26, 0.92)',
  hudSurfaceCard: 'rgba(13, 19, 30, 0.9)',
  hudButtonBg: 'rgba(13, 18, 28, 0.78)',
  hudButtonPressedBg: 'rgba(26, 35, 50, 0.94)',
  hudDangerBg: 'rgba(28, 12, 18, 0.88)',
  hudDangerCardBg: 'rgba(28, 12, 18, 0.84)',
  hudWarningBg: 'rgba(30, 22, 10, 0.88)',
  hudInfoBg: 'rgba(8, 28, 36, 0.86)',
  hudSuccessBg: 'rgba(8, 28, 22, 0.86)',
  hudTrackBg: 'rgba(241, 245, 249, 0.1)',
  hudTrackSubtleBg: 'rgba(241, 245, 249, 0.14)',
  hudDivider: 'rgba(74, 98, 133, 0.5)',
  hudMutedTrackBg: 'rgba(148, 163, 184, 0.12)',
  hudMutedBorder: 'rgba(148, 163, 184, 0.22)',
  successSubtleBg: 'rgba(139, 195, 74, 0.14)',
  successSubtleBorder: 'rgba(139, 195, 74, 0.45)',
  warningSelectedBg: 'rgba(229, 169, 60, 0.16)',

  // 7. High-Contrast Mode Overrides
  highContrast: Object.freeze({
    bgChamber: '#05070B',
    wallBody: '#334155',
    wallBevel: '#94A3B8',
    borderStone: '#475569',
    borderActive: '#94A3B8',
  }),
});

export const FONT_FAMILIES = Object.freeze({
  display: Object.freeze({
    medium: 'SpaceGrotesk_500Medium',
    semiBold: 'SpaceGrotesk_600SemiBold',
    bold: 'SpaceGrotesk_700Bold',
  }),
  body: Object.freeze({
    regular: 'Inter_400Regular',
    italic: 'Inter_400Regular_Italic',
    medium: 'Inter_500Medium',
    semiBold: 'Inter_600SemiBold',
    bold: 'Inter_700Bold',
  }),
  mono: Object.freeze({
    regular: 'JetBrainsMono_400Regular',
    semiBold: 'JetBrainsMono_600SemiBold',
    bold: 'JetBrainsMono_700Bold',
  }),
});

export const FONT_WEIGHTS = Object.freeze({
  regular: '400',
  medium: '500',
  semiBold: '600',
  bold: '700',
  extraBold: '800',
});

export const TYPOGRAPHY = Object.freeze({
  sizes: Object.freeze({
    xxs: 11.2, // 0.7rem
    xs: 12, // 0.75rem
    sm: 14, // 0.875rem
    base: 16, // 1rem
    lg: 18, // 1.125rem
    xl: 22, // 1.375rem
    xxl: 28,
    displayMin: 32, // 2rem
    displayMax: 52, // 3.25rem
    startTitleMin: 36, // 2.25rem
    startTitleMax: 56, // 3.5rem
    startTitleCompactMin: 26.4, // 1.65rem
    startTitleCompactMax: 36, // 2.25rem
    transitionLevel: 20, // 1.25rem
    transitionTitleMin: 20, // 1.25rem
    transitionTitleMax: 28, // 1.75rem
  }),
  lineHeights: Object.freeze({
    tight: 1.15,
    snug: 1.35,
    normal: 1.55,
  }),
  letterSpacing: Object.freeze({
    tightEm: -0.025,
    normalEm: 0,
    buttonEm: 0.01,
    wideEm: 0.08,
    transitionTitleEm: 0.15,
    startTitleEm: 0.18,
    transitionLevelEm: 0.2,
    button: 0.16,
    subtitle: 1.28,
    startTitle: 7.2,
    startTitleCompact: 5.4,
  }),
});

export const SPACING = Object.freeze({
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
});

export const RADII = Object.freeze({
  xs: 3,
  sm: 6,
  md: 8,
  lg: 12,
  full: 9999,
});

export const BUTTON_DIMENSIONS = Object.freeze({
  sm: Object.freeze({
    minHeight: 38,
    paddingVertical: 7,
    paddingHorizontal: 14,
    fontSize: 14,
    borderRadius: RADII.sm,
    lipHeight: 3,
    pressedLipHeight: 1,
    pressOffsetY: 2,
  }),
  md: Object.freeze({
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 19,
    fontSize: 14,
    borderRadius: RADII.sm,
    lipHeight: 3,
    pressedLipHeight: 1,
    pressOffsetY: 2,
  }),
  lg: Object.freeze({
    minHeight: 50,
    paddingVertical: 12,
    paddingHorizontal: 24,
    fontSize: 16,
    borderRadius: RADII.sm,
    lipHeight: 3,
    pressedLipHeight: 1,
    pressOffsetY: 2,
  }),
  disabledOpacity: 0.45,
  iconGap: SPACING[2],
  borderWidth: 1,
  topHighlightHeight: 1,
});

export const MODAL_DIMENSIONS = Object.freeze({
  maxWidth: Object.freeze({
    sm: 352, // 22rem
    md: 448, // 28rem
    lg: 608, // 38rem
  }),
  padding: SPACING[6],
  compactPadding: SPACING[4],
  backdropPadding: SPACING[4],
  borderRadius: RADII.lg,
  borderWidth: 1,
  closeButtonSize: 40,
});

export const LAYOUT = Object.freeze({
  startContainerMaxWidth: 420,
  pauseActionsMaxWidth: 460,
  pausePageMaxWidth: 960,
  subPageMaxWidth: 1040,
  transitionCabinMaxWidth: 480,
  zIndex: Object.freeze({
    base: 1,
    board: 10,
    hud: 20,
    pause: 35,
    backdrop: 40,
    modal: 50,
    toast: 60,
    transitionOverlay: 1000,
  }),
});

export const SHADOWS = Object.freeze({
  slab: Object.freeze({
    shadowColor: '#06090E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.55,
    shadowRadius: 8,
    elevation: 4,
  }),
  slabPressed: Object.freeze({
    shadowColor: '#06090E',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.35,
    shadowRadius: 2,
    elevation: 1,
  }),
  elevated: Object.freeze({
    shadowColor: '#06090E',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.75,
    shadowRadius: 24,
    elevation: 14,
  }),
  glowPlayer: Object.freeze({
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 6,
  }),
  glowDanger: Object.freeze({
    shadowColor: '#F43F5E',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  }),
  glowShard: Object.freeze({
    shadowColor: '#38BDF8',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 6,
  }),
  titleTextGlow: Object.freeze({
    textShadowColor: 'rgba(56, 189, 248, 0.3)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 18,
  }),
  transitionLevelTextGlow: Object.freeze({
    textShadowColor: 'rgba(56, 189, 248, 0.5)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 10,
  }),
  transitionTitleTextGlow: Object.freeze({
    textShadowColor: 'rgba(255, 255, 255, 0.3)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 14,
  }),
});

export const TIMING = Object.freeze({
  // UI transitions (from tokens.css)
  pressMs: 60,
  fastMs: 120,
  baseMs: 200,
  slowMs: 340,

  // Developer access gesture & unlock (from StartScreen.jsx)
  devTapCountRequired: 7,
  devTapWindowMs: 3500,
  devUnlockDelayMs: 700,

  // Start Game transition overlay (from levelArrivalSequence.js & StartTransitionOverlay.jsx)
  startOverlayMinMs: 2600,
  reducedMotionStartOverlayMinMs: 320,
  startOverlaySafetyTimeoutMs: 10000,
  arrivalMaxTimeoutMs: 12000,
  transitionBgFadeMs: 2200,
  reducedMotionTransitionBgFadeMs: 250,
  transitionOverlayExitFadeMs: 320,
  reducedMotionOverlayExitFadeMs: 120,
  transitionPhaseIntervalMs: 700,
  reducedMotionPhaseIntervalMs: 90,
  cabinVibrationMs: 300,
  flickerCycleMs: 4000,
  lightBarPulseMs: 1000,

  // Start-screen ambience fades (from StartScreenAmbienceController.js)
  ambienceFadeInMs: 1600,
  ambienceFadeOutMs: 2200,
  reducedMotionAmbienceFadeOutMs: 250,
});

export const AUDIO_DEFAULTS = Object.freeze({
  // Default volume sliders (from threeConfig.js)
  master: 0.85,
  ambience: 0.55,
  effects: 0.85,
  music: 0.6,
  muted: false,

  // Start-screen ambience controller constants (from StartScreenAmbienceController.js)
  baseStartAmbienceGain: 0.78,
  basePauseAmbienceGain: 0.80,
  defaultFadeInSec: 1.6,
  defaultFadeOutSec: 2.2,
  reducedMotionFadeOutSec: 0.25,
  industrialFirstDelayMs: Object.freeze({ min: 3200, max: 7200 }),
  industrialNextDelayMs: Object.freeze({ min: 7800, max: 16800 }),
  psychFirstDelayMs: Object.freeze({ min: 6200, max: 11800 }),
  psychNextDelayMs: Object.freeze({ min: 10800, max: 21500 }),
  pauseIndustrialFirstDelayMs: Object.freeze({ min: 2200, max: 4800 }),
  pauseIndustrialNextDelayMs: Object.freeze({ min: 6500, max: 15000 }),
  pausePsychFirstDelayMs: Object.freeze({ min: 4500, max: 9000 }),
  pausePsychNextDelayMs: Object.freeze({ min: 9500, max: 19000 }),
  maxConcurrentEventsTotal: 2,
  maxConcurrentEventsPerChannel: 1,
});

export const ACCESSIBILITY_DEFAULTS = Object.freeze({
  reducedMotion: false,
  highContrast: false,
  minTouchTarget: 44,
});

/**
 * Returns the static bundled start-screen background image asset.
 * Kept as a function so Metro statically bundles the asset while keeping
 * module evaluation side-effect free.
 */
export function getStartScreenBackgroundAsset() {
  return require('../../assets/images/start_screen_background.jpg');
}

const TOKENS = Object.freeze({
  colors: COLORS,
  fontFamilies: FONT_FAMILIES,
  fontWeights: FONT_WEIGHTS,
  typography: TYPOGRAPHY,
  spacing: SPACING,
  radii: RADII,
  buttonDimensions: BUTTON_DIMENSIONS,
  modalDimensions: MODAL_DIMENSIONS,
  layout: LAYOUT,
  shadows: SHADOWS,
  timing: TIMING,
  audioDefaults: AUDIO_DEFAULTS,
  accessibilityDefaults: ACCESSIBILITY_DEFAULTS,
  getStartScreenBackgroundAsset,
});

export default TOKENS;
