import React from 'react';
import SandboxCategorySection from './SandboxCategorySection';
import { SANDBOX_CATEGORY_IDS } from '../../game/sandbox/sandboxConfig';

/**
 * Compatibility wrapper delegating Environmental Objects & Interactive Elements
 * configuration to the unified `SandboxCategorySection` renderer.
 */
export default function SandboxEnvironmentalObjectsSection({
  sandboxConfig,
  onChangeConfig,
  disabled = false,
  loading = false,
  mazeDimensions = null,
  compact,
  testID = 'sandbox-environmental-config-section',
}) {
  return (
    <SandboxCategorySection
      categoryId={SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS}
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
