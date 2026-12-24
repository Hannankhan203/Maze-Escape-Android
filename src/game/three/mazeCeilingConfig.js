/**
 * Pure leaf configuration for architectural underground ceiling dimensions.
 * Extracted from `buildMazeCeiling.js` to break the mutual import cycle with
 * `buildSurfaceImperfections.js` while keeping all public exports intact.
 */
export const MAZE_CEILING_CONFIG = Object.freeze({
  soffitY: 3.6,
  slabThickness: 0.82,
  parapetHeight: 0.24,
  eaveOverhang: 1.15,
  spandrelBottomY: 2.94,
  beamBottomY: 3.04,
  beamWidth: 0.78,
  ribBottomY: 3.38,
  ribWidth: 0.42,
  pilasterPlinthHeight: 0.22,
  pilasterShaftTopY: 2.79,
  pilasterCapitalTopY: 3.05,
  pilasterProtrusion: 0.04,
});
