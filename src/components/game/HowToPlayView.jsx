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
 * survival sections in their original order, accurately reflecting mounted
 * native 3D gameplay, touch controls, Pause Screen, Cloud Saves, and Settings
 * alongside systems still pending full gameplay wiring.
 */
export function HowToPlayContent({ compact = false }) {
  return (
    <View
      style={[styles.contentStack, compact && styles.contentStackCompact]}
      testID="how-to-play-content"
    >
      <View style={styles.scopeBanner} testID="how-to-play-android-notice">
        <Text style={styles.scopeBannerTitle}>Android Touch &amp; 3D Status</Text>
        <Text style={styles.scopeBannerBody}>
          Native Android 3D maze exploration, touch movement, sprinting, camera
          look, First/Third-Person switching, Flare Gun combat actions,
          Collectibles, Keycards, Flare Ammo, the Ability Hotbar, Pause Screen
          sub-views, Cloud Saves, and live Settings are active. Enemy AI,
          hiding triggers, and environmental hazard encounters will connect in
          upcoming gameplay phases.
        </Text>
      </View>

      <InfoSectionCard
        title="Movement, Sprinting & Camera"
        statusLabel="Active on Android"
        statusTone="available"
        compact={compact}
        testID="how-to-play-section-movement"
      >
        <InfoParagraph compact={compact}>
          Use the left-side <InfoStrong>Virtual Joystick</InfoStrong> to move
          through facility corridors and hold <InfoStrong>SPRINT</InfoStrong> to
          run while managing your stamina bar—exhaustion temporarily slows
          movement. Drag across the right side of the viewport to look smoothly
          in 360°, tap the <InfoStrong>1P / 3P</InfoStrong> camera toggle to
          switch between <InfoStrong>First-Person</InfoStrong> and{' '}
          <InfoStrong>Third-Person</InfoStrong> perspective, and cycle
          Third-Person camera distance (<InfoStrong>Close</InfoStrong>,{' '}
          <InfoStrong>Medium</InfoStrong>, <InfoStrong>Far</InfoStrong>).
        </InfoParagraph>
        <InfoStatusNote>
          Customize <InfoStrong>Touch Controls Overlay</InfoStrong> (Auto,
          Always On, Hidden), <InfoStrong>Touch Look Sensitivity</InfoStrong>,{' '}
          <InfoStrong>Invert Y-Axis</InfoStrong>,{' '}
          <InfoStrong>Touch Haptics</InfoStrong>,{' '}
          <InfoStrong>Vertical FOV</InfoStrong>, and{' '}
          <InfoStrong>Third-Person Camera Mode</InfoStrong> (Character Follow /
          Free Look) live in <InfoStrong>Settings</InfoStrong>.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Flare Gun Equipment, Aiming, Firing & Reloading"
        statusLabel="Active on Android"
        statusTone="available"
        compact={compact}
        testID="how-to-play-section-flare-gun"
      >
        <InfoParagraph compact={compact}>
          Use the right-side weapon controls to toggle between{' '}
          <InfoStrong>Empty Hands</InfoStrong> and the{' '}
          <InfoStrong>Flare Gun</InfoStrong>, hold <InfoStrong>AIM</InfoStrong>{' '}
          to aim down sights, tap <InfoStrong>FIRE</InfoStrong> to launch a
          luminous flare projectile, and tap <InfoStrong>RELOAD</InfoStrong>{' '}
          after firing. The Flare Gun also auto-holsters when entering hiding
          spots or interacting with hazards.
        </InfoParagraph>
        <InfoParagraph compact={compact}>
          The Flare Gun uses a single-shot break-action chamber with a maximum
          capacity of <InfoStrong>3 rounds</InfoStrong> (
          <InfoStrong>1 chambered + 2 reserve</InfoStrong>) and a{' '}
          <InfoStrong>1.65s</InfoStrong> manual reload. Ammunition replenishes
          to <InfoStrong>3 rounds</InfoStrong> at level start and on restart,
          while scarce Flare Ammo crates (+2 rounds, capped at 3) appear in
          deeper sectors. Direct flare hits cast bright corridor illumination
          and will temporarily incapacitate hostile entities (
          <InfoStrong>Wraith</InfoStrong>, <InfoStrong>Phantom</InfoStrong>,{' '}
          <InfoStrong>Revenant</InfoStrong>).
        </InfoParagraph>
      </InfoSectionCard>

      <InfoSectionCard
        title="Minimap, Flashlight & Wayfinder Navigation"
        statusLabel="Minimap & Torch Live"
        statusTone="live"
        compact={compact}
        testID="how-to-play-section-flashlight"
      >
        <InfoParagraph compact={compact}>
          The bottom-left <InfoStrong>Minimap</InfoStrong> tracks explored
          corridors with progressive fog-of-war, north-up orientation, and live
          heading. Toggle your <InfoStrong>Flashlight</InfoStrong> via the
          on-screen <InfoStrong>TORCH</InfoStrong> control or{' '}
          <InfoStrong>L</InfoStrong> keybind; its beam drains at 4%/sec,
          recharges at 12%/sec when off, flickers below 25%, and leaks cover
          while hiding. The <InfoStrong>Wayfinder</InfoStrong> compass ring
          points toward your active objective (or trigger a 5s banner via{' '}
          <InfoStrong>H</InfoStrong> on hardware keyboards).
        </InfoParagraph>
        <InfoStatusNote>
          Live Minimap fog-of-war, Character Torch, Energy Cell battery
          pickups (+30%), and Wayfinder compass are active now; hostile entity
          spawners arrive in upcoming gameplay phases. Configure{' '}
          <InfoStrong>Wayfinder Objective Compass</InfoStrong> under{' '}
          <InfoStrong>Settings → Gameplay</InfoStrong>.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Stored Abilities & Tactical Shortcuts"
        statusLabel="Hotbar Active"
        statusTone="available"
        compact={compact}
        testID="how-to-play-section-abilities"
      >
        <InfoParagraph compact={compact}>
          Tactical relics are stored in your inventory upon pickup and activated
          on demand from the bottom-center Ability Hotbar (or keys{' '}
          <InfoStrong>Q / T / F / E</InfoStrong>):{' '}
          <InfoStrong>Phantom Veil</InfoStrong> grants 4s of stealth
          concealment; <InfoStrong>Time Fragment</InfoStrong> slows nearby
          entities within 8 tiles by 50% for 5s;{' '}
          <InfoStrong>Watcher&apos;s Eye</InfoStrong> senses entities within 10
          tiles for 6s; and <InfoStrong>Echo Pulse</InfoStrong> emits a 6-tile
          sonic shockwave that stuns nearby entities for 2s.
        </InfoParagraph>
        <InfoStatusNote>
          Touch hotbar activation, active timers, audio/haptics, and 3D Echo
          Pulse waves are live; enemy-facing slow, stun, stealth, and outline
          targets automatically engage once Enemy AI spawners are mounted. Open{' '}
          <InfoStrong>Abilities</InfoStrong> inside the Pause Screen at any time
          to inspect all 12 items and held counts.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Keycards, Soul Shards & Automatic Pickups"
        statusLabel="Active on Android"
        statusTone="available"
        compact={compact}
        testID="how-to-play-section-pickups"
      >
        <InfoParagraph compact={compact}>
          Collect all required <InfoStrong>Resonance Keycards</InfoStrong> (+300
          score each) to unlock the extraction elevator gate. Gather{' '}
          <InfoStrong>Soul Shards</InfoStrong> (+125 score each) and survival
          pickups (+100 score each): <InfoStrong>Health Capsules</InfoStrong>{' '}
          (+25% health), <InfoStrong>Energy Cells</InfoStrong> (+30% battery),{' '}
          <InfoStrong>Flare Ammo</InfoStrong> (+2 rounds from Level 3+, max 3),{' '}
          <InfoStrong>Warding Charms</InfoStrong> (passively absorbs one hit),{' '}
          <InfoStrong>Spectral Compass</InfoStrong> (magnetizes unobstructed
          Soul Shards and reveals items/keycards within 6 tiles on the Minimap
          for 6s), <InfoStrong>Spirit Lantern</InfoStrong> (warm illumination
          aura for 8s), and <InfoStrong>Echo Reveal</InfoStrong> (highlights the
          shortest path to the exit for 4.5s).
        </InfoParagraph>
        <InfoStatusNote>
          3D world spawning, pickup bursts, Keycard gate unlocking, live HUD
          scoring, Ability catalog tracking, and Cloud Save restoration are
          active on Android.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Hiding Spots & Stealth Evasion"
        statusLabel="Triggers Pending"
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
          First-Person and Third-Person concealment camera safeguards are wired
          into the native renderer; live hiding spot triggers arrive alongside
          enemy AI.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Environmental Hazards & Interactions"
        statusLabel="Triggers Pending"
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
          Live Android touch prompts for hazard repairs, mechanisms, and
          carryable objects will activate in the upcoming hazards phase.
        </InfoStatusNote>
      </InfoSectionCard>

      <InfoSectionCard
        title="Pause, Cloud Saves & Live Settings"
        statusLabel="Active on Android"
        statusTone="available"
        compact={compact}
        testID="how-to-play-section-pause-saves"
      >
        <InfoParagraph compact={compact}>
          Tap the top-left <InfoStrong>PAUSE</InfoStrong> HUD button or press
          the Android hardware <InfoStrong>Back</InfoStrong> button during
          gameplay to freeze the simulation and open the Pause Screen. From
          there you can <InfoStrong>Resume</InfoStrong>, manage Cloud Saves (1
          read-only <InfoStrong>Autosave</InfoStrong> slot plus 5 manual slots,{' '}
          <InfoStrong>Slot 1–Slot 5</InfoStrong>, synced to Cloud Firestore for
          Email/Password and Firebase Guest accounts), browse{' '}
          <InfoStrong>Abilities</InfoStrong>, adjust{' '}
          <InfoStrong>Settings</InfoStrong> with live audio and viewport
          updates, <InfoStrong>Restart</InfoStrong> the current sector, or
          return to the <InfoStrong>Main Menu</InfoStrong>.
        </InfoParagraph>
        <InfoStatusNote>
          Pressing the Android hardware <InfoStrong>Back</InfoStrong> button
          inside any Pause sub-view returns to the Pause Menu first, then
          resumes gameplay on a second press. Preserved desktop keyboard
          bindings remain viewable read-only in{' '}
          <InfoStrong>Settings → Controls</InfoStrong> for cross-platform
          account sync.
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
