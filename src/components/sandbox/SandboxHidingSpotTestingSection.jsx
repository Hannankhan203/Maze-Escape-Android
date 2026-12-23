import React from 'react';
import SandboxCategorySection from './SandboxCategorySection';
import { SANDBOX_CATEGORY_IDS } from '../../game/sandbox/sandboxConfig';

/**
 * Compatibility wrapper delegating Hiding Spots configuration to the unified
 * `SandboxCategorySection` renderer (replacing the legacy individual-spot
 * testing workbench and its broken summary property references).
 */
export default function SandboxHidingSpotTestingSection({
  sandboxConfig,
  onChangeConfig,
  disabled = false,
  loading = false,
  mazeDimensions = null,
  compact,
  testID = 'sandbox-hiding-spot-testing-section',
}) {
  return (
    <SandboxCategorySection
      categoryId={SANDBOX_CATEGORY_IDS.HIDING_SPOTS}
      sandboxConfig={sandboxConfig}
      onChangeConfig={onChangeConfig}
      disabled={disabled}
      loading={loading}
      mazeDimensions={mazeDimensions}
      compact={compact}
      testID={testID}
    />
  );
}
