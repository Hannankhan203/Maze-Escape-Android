import React from 'react';
import { StyleSheet, View } from 'react-native';
import SubPageShell from '../common/SubPageShell';
import InfoSectionCard, { InfoParagraph, InfoStrong } from './InfoSectionCard';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import { SPACING } from '../../theme/tokens';

/**
 * Reusable native Android About / Credits body preserving the original two
 * sections while accurately reflecting the current Android implementation.
 */
export function AboutContent({ compact = false }) {
  return (
    <View
      style={[styles.contentStack, compact && styles.contentStackCompact]}
      testID="about-content"
    >
      <InfoSectionCard
        title="The Facility"
        compact={compact}
        testID="about-section-facility"
      >
        <InfoParagraph compact={compact}>
          Trapped deep within an abandoned underground labyrinth, you must
          navigate shifting corridors, evade relentless hostile entities, and
          escape before you are claimed by the dark.
        </InfoParagraph>
      </InfoSectionCard>

      <InfoSectionCard
        title="Technology & Audio"
        compact={compact}
        testID="about-section-technology"
      >
        <InfoParagraph compact={compact}>
          Built for Android with <InfoStrong>React Native</InfoStrong> and{' '}
          <InfoStrong>Expo</InfoStrong> (Expo SDK 58 and React 19, compatible
          with Expo Go), rendering procedural 3D underground corridors natively
          through <InfoStrong>Three.js</InfoStrong> and{' '}
          <InfoStrong>expo-gl</InfoStrong>. Survivor accounts, cloud save slots,
          and synchronized preferences are powered by{' '}
          <InfoStrong>Firebase Authentication</InfoStrong> and{' '}
          <InfoStrong>Cloud Firestore</InfoStrong>, paired with{' '}
          <InfoStrong>AsyncStorage</InfoStrong> for local persistence.
        </InfoParagraph>
        <InfoParagraph compact={compact}>
          Start Screen and Pause Menu soundscapes run on{' '}
          <InfoStrong>expo-audio</InfoStrong>, layering looping industrial,
          ventilation, and dissonant tonal ambient beds with randomized
          industrial and psychological one-shot cues, live volume mixing, and
          Android foreground/background lifecycle management.
        </InfoParagraph>
      </InfoSectionCard>
    </View>
  );
}

/**
 * Full-screen native Android About / Credits sub-page built on SubPageShell.
 */
export default function AboutView({ visible = false, onClose = null }) {
  const { stableHeight } = useKeyboardMetrics();

  if (!visible) {
    return null;
  }

  const isCompactHeight = stableHeight > 0 && stableHeight < 460;

  return (
    <SubPageShell
      visible
      title="ABOUT / CREDITS"
      subtitle="The Abyss — Abandoned Underground Facility"
      onBack={onClose}
      backLabel="Back"
      maxContentWidth={1040}
      scrollable
      testID="about-page"
      backTestID="about-back-btn"
      scrollTestID="about-scroll"
      accessibilityLabel="About and Credits"
    >
      <AboutContent compact={isCompactHeight} />
    </SubPageShell>
  );
}

const styles = StyleSheet.create({
  contentStack: {
    width: '100%',
    gap: SPACING[3],
  },
  contentStackCompact: {
    gap: SPACING[2],
  },
});
