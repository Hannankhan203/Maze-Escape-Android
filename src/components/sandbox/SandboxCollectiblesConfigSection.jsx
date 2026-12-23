import React from 'react';
import SandboxCategorySection from './SandboxCategorySection';
import { SANDBOX_CATEGORY_IDS } from '../../game/sandbox/sandboxConfig';

/**
 * Compatibility wrapper delegating Collectibles configuration to the unified
 * `SandboxCategorySection` renderer.
 */
export default function SandboxCollectiblesConfigSection({
  sandboxConfig,
  onChangeConfig,
  disabled = false,
  loading = false,
  mazeDimensions = null,
  compact,
  testID = 'sandbox-collectibles-config-section',
}) {
  return (
    <SandboxCategorySection
      categoryId={SANDBOX_CATEGORY_IDS.COLLECTIBLES}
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
