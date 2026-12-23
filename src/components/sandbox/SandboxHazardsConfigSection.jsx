import React from 'react';
import SandboxCategorySection from './SandboxCategorySection';
import { SANDBOX_CATEGORY_IDS } from '../../game/sandbox/sandboxConfig';

/**
 * Compatibility wrapper delegating Hazards configuration to the unified
 * `SandboxCategorySection` renderer.
 */
export default function SandboxHazardsConfigSection({
  sandboxConfig,
  onChangeConfig,
  disabled = false,
  loading = false,
  mazeDimensions = null,
  compact,
  testID = 'sandbox-hazards-config-section',
}) {
  return (
    <SandboxCategorySection
      categoryId={SANDBOX_CATEGORY_IDS.HAZARDS}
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
