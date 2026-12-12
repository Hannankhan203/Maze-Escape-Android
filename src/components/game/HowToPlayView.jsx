import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import SubPageShell from '../common/SubPageShell';
import InfoSectionCard, {
  InfoParagraph,
  InfoStatusNote,
  InfoStrong,
} from './InfoSectionCard';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

/**
 * Reusable native Android How to Play body covering all eight canonical
 * survival sections in their original order, with transparent distinctions
 * between active Android features and gameplay/touch controls that await
 * mounting of the native Android 3D gameplay engine.
 */
export function HowToPlayContent({ compact = false }) {
  return (
    <View
      style={[styles.contentStack, compact && styles.contentStackCompact]}
      testID="how-to-play-content"
    >
      <View style={styles.scopeBanner} testID="how-to-play-android-notice">
        <Text style={styles.scopeBannerTitle}>Android Build Scope</Text>
        <Text style={styles.scopeBannerBody}>
          The native Android 3D maze renderer and live touch gameplay controls
          are not mounted yet. The sections below explain how each survival
          system works and clearly distinguish touch controls that are still
          pending from Start Screen, Cloud Save, and Settings features that are
          active today.
        </Text>
      </View>

      <InfoSectionCard
        title="Movement, Sprinting & Camera"
        statusLabel="Touch Controls Pending"
        statusTone="pending"
        compact={compact}
        testID="how-to-play-section-movement"
      >
        <InfoParagraph compact={compact}>
          Navigate facility corridors on foot and sprint through dangerous
          sectors while managing your stamina bar—exhaustion temporarily slows
          movement. Look smoothly in 360° to scan dark intersections, switch
          between <InfoStrong>First-Person</InfoStrong> and{' '}
          <InfoStrong>Third-Person</InfoStrong> perspective, and cycle
          Third-Person camera distance (<InfoStrong>Close</InfoStrong>,{' '}
          <InfoStrong>Medium</InfoStrong>, <InfoStrong>Far</InfoStrong>).
        </InfoParagraph>
        <InfoStatusNote>
          Live on-screen touch controls for movement, sprinting, camera look,
          and perspective switching are not implemented in this Android build
          yet. You can pre-configure{' '}
          <InfoStrong>Touch Controls Overlay</InfoStrong> (Auto, Always On,
          Hidden), <InfoStrong>Touch Look Sensitivity</InfoStrong>,{' '}
          <InfoStrong>Invert Y-Axis</InfoStrong>,{' '}
          <InfoStrong>Touch Haptics</InfoStrong>,{' '}
          <InfoStrong>Vertical FOV</InfoStrong>,{' '}
          <InfoStrong>Camera Shake &amp; Sway</InfoStrong>, and{' '}
          <InfoStrong>Third-Person Camera Mode</InfoStrong> (Character Follow /
          Free Look) in <InfoStrong>Settings</InfoStrong>.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Flare Gun Equipment, Aiming, Firing & Reloading"
        statusLabel="Touch Controls Pending"
        statusTone="pending"
        compact={compact}
        testID="how-to-play-section-flare-gun"
      >
        <InfoParagraph compact={compact}>
          Switch between <InfoStrong>Empty Hands</InfoStrong> and the{' '}
          <InfoStrong>Flare Gun</InfoStrong> as situations demand—the Flare Gun
          also auto-holsters when entering hiding spots or interacting with
          hazards. You can aim down sights before firing or fire directly from
          the hip.
        </InfoParagraph>
        <InfoParagraph compact={compact}>
          The Flare Gun uses a single-shot break-action chamber with a maximum
          capacity of <InfoStrong>3 rounds</InfoStrong> (
          <InfoStrong>1 chambered + 2 reserve</InfoStrong>). After firing,
          reload manually from reserve (<InfoStrong>1.65s</InfoStrong>).
          Ammunition automatically replenishes to{' '}
          <InfoStrong>3 rounds</InfoStrong> at the start of every new level and
          when restarting or retrying a level (never exceeding 3 rounds); scarce
          Flare Ammo crates (+2 rounds, up to the 3-round cap) also appear in
          deeper sectors. Direct flare hits temporarily incapacitate hostile
          entities (<InfoStrong>Wraith</InfoStrong>,{' '}
          <InfoStrong>Phantom</InfoStrong>, <InfoStrong>Revenant</InfoStrong>)
          and cast bright corridor illumination.
        </InfoParagraph>
        <InfoStatusNote>
          Live Android touch controls for equipping, aiming, firing, and
          reloading the Flare Gun are not implemented in this build yet. The
          3-round ammo cap and chamber state are already tracked in the Android
          cloud save schema.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Flashlight & Wayfinder Navigation"
        statusLabel="Touch Controls Pending"
        statusTone="pending"
        compact={compact}
        testID="how-to-play-section-flashlight"
      >
        <InfoParagraph compact={compact}>
          Toggle your <InfoStrong>Flashlight</InfoStrong> on or off as you
          explore. The beam drains battery while active—conserve charge in safe
          corridors, recharge with <InfoStrong>Energy Cells</InfoStrong> (+30%
          battery), and switch it off while hiding. Trigger the{' '}
          <InfoStrong>Wayfinder</InfoStrong> breadcrumb pulse to highlight the
          path toward the nearest uncollected keycard or the unlocked extraction
          gate.
        </InfoParagraph>
        <InfoStatusNote>
          Live Android touch toggles for the Flashlight and Wayfinder pulse are
          not implemented in this build yet. You can enable or disable the{' '}
          <InfoStrong>Wayfinder Objective Compass</InfoStrong> preference now
          under <InfoStrong>Settings → Gameplay</InfoStrong>.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Stored Abilities & Tactical Shortcuts"
        statusLabel="HUD & Controls Pending"
        statusTone="pending"
        compact={compact}
        testID="how-to-play-section-abilities"
      >
        <InfoParagraph compact={compact}>
          Tactical relics are stored in your HUD inventory upon pickup and
          activated on demand: <InfoStrong>Phantom Veil</InfoStrong> grants 4s
          of stealth concealment from enemy detection;{' '}
          <InfoStrong>Time Fragment</InfoStrong> slows enemies within 8 tiles by
          50% for 5s; <InfoStrong>Watcher&apos;s Eye</InfoStrong> reveals
          enemies within 10 tiles through walls and on the minimap for 6s; and{' '}
          <InfoStrong>Echo Pulse</InfoStrong> emits a shockwave that stuns
          enemies within 6 tiles for 2s.
        </InfoParagraph>
        <InfoStatusNote>
          On-screen Android HUD inventory slots and touch activation controls
          for these four relics are not implemented in this build yet. All four
          relic types are already recognized by the Android cloud save schema.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Keycards, Soul Shards & Automatic Pickups"
        statusLabel="Gameplay Pending"
        statusTone="pending"
        compact={compact}
        testID="how-to-play-section-pickups"
      >
        <InfoParagraph compact={compact}>
          Collect all required <InfoStrong>Resonance Keycards</InfoStrong> to
          unlock the extraction elevator gate. Gather{' '}
          <InfoStrong>Soul Shards</InfoStrong> (+125 score each) and immediate
          survival pickups: <InfoStrong>Health Capsules</InfoStrong> (+25%
          health), <InfoStrong>Energy Cells</InfoStrong> (+30% battery),{' '}
          <InfoStrong>Warding Charms</InfoStrong> (passively absorbs one enemy
          hit), <InfoStrong>Spectral Compass</InfoStrong> (attracts nearby Soul
          Shards for 6s), <InfoStrong>Spirit Lantern</InfoStrong> (illuminates
          surroundings and reveals paths within 8 tiles for 8s), and{' '}
          <InfoStrong>Echo Reveal</InfoStrong> (highlights the shortest path to
          the exit for 4.5s).
        </InfoParagraph>
        <InfoStatusNote>
          Active pickup collection and extraction gate progression require the
          upcoming Android 3D gameplay engine. Keycard progress, score, health,
          battery, and pickup inventory fields are already supported in the
          Android cloud save schema.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Hiding Spots & Stealth Evasion"
        statusLabel="Touch Controls Pending"
        statusTone="pending"
        compact={compact}
        testID="how-to-play-section-hiding"
      >
        <InfoParagraph compact={compact}>
          Relentless entities (<InfoStrong>Wraith</InfoStrong>,{' '}
          <InfoStrong>Phantom</InfoStrong>, <InfoStrong>Revenant</InfoStrong>)
          patrol the maze. Break line-of-sight around corners before approaching
          industrial cover, then conceal yourself inside{' '}
          <InfoStrong>Metal Lockers</InfoStrong>,{' '}
          <InfoStrong>Elevated Platforms</InfoStrong>,{' '}
          <InfoStrong>Pipe Crawlspaces</InfoStrong>,{' '}
          <InfoStrong>Compressor Machinery</InfoStrong>,{' '}
          <InfoStrong>Wall Alcoves</InfoStrong>,{' '}
          <InfoStrong>Heavy Curtains</InfoStrong>,{' '}
          <InfoStrong>Floor Hatches</InfoStrong>, or{' '}
          <InfoStrong>Storage Racks</InfoStrong>. Keep your flashlight off while
          concealed, and exit cover before the concealment timer expires.
        </InfoParagraph>
        <InfoStatusNote>
          Live Android touch interaction controls for entering and exiting
          hiding spots are not implemented in this build yet.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Environmental Hazards & Interactions"
        statusLabel="Touch Controls Pending"
        statusTone="pending"
        compact={compact}
        testID="how-to-play-section-hazards"
      >
        <InfoParagraph compact={compact}>
          Navigate around or neutralize industrial hazards including steam
          pipes, electrical wires, ceiling collapses, rotten furniture, falling
          pipes, and floor grates. With <InfoStrong>Empty Hands</InfoStrong>,
          interact directly to apply repair tape to bursting steam pipes, shut
          off valves, insulate live wiring, pick up rubble, grip heavy
          obstacles, activate mechanisms, and place carried items or release
          grips.
        </InfoParagraph>
        <InfoStatusNote>
          Live Android touch interaction controls for hazards, mechanisms, and
          carryable objects are not implemented in this build yet.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Pause, Cloud Saves & Custom Controls"
        statusLabel="Partially Available"
        statusTone="partial"
        compact={compact}
        testID="how-to-play-section-pause-saves"
      >
        <InfoParagraph compact={compact}>
          From the Start Screen, open <InfoStrong>Load Game</InfoStrong> to
          inspect, validate, and manage Cloud Saves stored in Cloud Firestore (1
          read-only <InfoStrong>Autosave</InfoStrong> slot plus 5 manual slots,{' '}
          <InfoStrong>Slot 1–Slot 5</InfoStrong>, for signed-in Email/Password
          and Firebase Guest accounts). Open <InfoStrong>Settings</InfoStrong> to
          adjust live audio controls (<InfoStrong>Master Volume</InfoStrong>,{' '}
          <InfoStrong>Ambience &amp; Drones</InfoStrong>,{' '}
          <InfoStrong>Mute All Audio</InfoStrong>),{' '}
          <InfoStrong>Cloud Autosave</InfoStrong>,{' '}
          <InfoStrong>Reduced Motion</InfoStrong>, and touch, graphics, and
          gameplay preferences synced to your account. Use the on-screen{' '}
          <InfoStrong>Back</InfoStrong> button or the Android hardware Back
          button to return from sub-pages.
        </InfoParagraph>
        <InfoStatusNote>
          Active in-game pause controls, resuming validated cloud saves directly
          into a live 3D maze, writing manual saves from an active run, and an
          in-game Abilities catalog are not mounted yet (a native Pause Menu
          layout for Resume, Save/Load, Settings, Restart Level, and Return to
          Main Menu is prepared for the upcoming gameplay engine). Preserved
          desktop keyboard bindings are viewable read-only in{' '}
          <InfoStrong>Settings → Controls</InfoStrong> for cross-platform
          account sync rather than editable as Android touch bindings.
        </InfoStatusNote>
      </InfoSectionCard>
    </View>
  );
}

/**
 * Full-screen native Android How to Play sub-page built on SubPageShell.
 */
export default function HowToPlayView({ visible = false, onClose = null }) {
  const { stableHeight } = useKeyboardMetrics();

  if (!visible) {
    return null;
  }

  const isCompactHeight = stableHeight > 0 && stableHeight < 460;

  return (
    <SubPageShell
      visible
      title="HOW TO PLAY"
      subtitle="Surviving the Abandoned Underground Facility"
      onBack={onClose}
      backLabel="Back"
      maxContentWidth={1040}
      scrollable
      testID="how-to-play-page"
      backTestID="how-to-play-back-btn"
      scrollTestID="how-to-play-scroll"
      accessibilityLabel="How to Play"
    >
      <HowToPlayContent compact={isCompactHeight} />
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
  scopeBanner: {
    width: '100%',
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.infoBg,
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
    gap: 5,
  },
  scopeBannerTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  scopeBannerBody: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontWeight: FONT_WEIGHTS.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
});
