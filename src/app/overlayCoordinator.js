/**
 * Pure overlay/modal coordination helpers for root launch orchestration.
 * Centralizes mutual-exclusion defaults and tab/mode normalization without
 * duplicating reset state across StartLaunchCoordinator handlers.
 */
export const INITIAL_SAVE_LOAD_STATE = Object.freeze({
  open: false,
  mode: 'load',
});

export const INITIAL_AUTH_MODAL_STATE = Object.freeze({
  open: false,
  initialMode: 'sign_in',
  isLaunchGate: false,
});

export function normalizeSettingsTab(requestedTab = 'audio') {
  return typeof requestedTab === 'string' && requestedTab.trim()
    ? requestedTab.trim()
    : 'audio';
}

export function normalizeSaveLoadMode(mode = 'load') {
  return mode === 'save' ? 'save' : 'load';
}

export function isAnyExternalGameplayOverlayOpen({
  isSettingsOpen = false,
  isSaveLoadOpen = false,
  isHowToPlayOpen = false,
  isAboutOpen = false,
} = {}) {
  return Boolean(
    isSettingsOpen || isSaveLoadOpen || isHowToPlayOpen || isAboutOpen
  );
}

export function shouldShowLaunchAuthModal({
  isTransitioning = false,
  authModalOpen = false,
  isPendingStartLaunch = false,
  isAuthLoading = false,
  hasActiveSession = false,
} = {}) {
  return Boolean(
    !isTransitioning &&
      (authModalOpen ||
        (isPendingStartLaunch && !isAuthLoading && !hasActiveSession))
  );
}

/**
 * Computes mutually exclusive overlay flags when activating a single target
 * overlay (or clearing all overlays when `targetOverlay` is `'none'`).
 */
export function resolveExclusiveOverlayState(targetOverlay = 'none', options = {}) {
  const next = {
    isSettingsOpen: false,
    isSandboxConfigOpen: false,
    saveLoadState: { ...INITIAL_SAVE_LOAD_STATE },
    isHowToPlayOpen: false,
    isAboutOpen: false,
    authModalState: { ...INITIAL_AUTH_MODAL_STATE },
  };

  switch (targetOverlay) {
    case 'settings':
      next.isSettingsOpen = true;
      next.settingsInitialTab = normalizeSettingsTab(options.initialTab);
      break;
    case 'sandbox':
      next.isSandboxConfigOpen = true;
      break;
    case 'save_load':
      next.saveLoadState = {
        open: true,
        mode: normalizeSaveLoadMode(options.mode),
      };
      break;
    case 'how_to_play':
      next.isHowToPlayOpen = true;
      break;
    case 'about':
      next.isAboutOpen = true;
      break;
    case 'auth':
      next.authModalState = {
        open: true,
        initialMode: options.initialMode || 'sign_in',
        isLaunchGate: Boolean(options.isLaunchGate),
      };
      break;
    default:
      break;
  }

  return next;
}
