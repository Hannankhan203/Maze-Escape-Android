# Excerpt 03: Perception Pipeline — Vision Cones, Sound Events & Hiding Compromise

Verbatim excerpts covering visual FOV (including Phantom swept head yaw), prop/wall occlusion checks, sprint/walk/soundEvent hearing, hiding-spot noise damping, elevated sightlines, flashlight discovery, and mid-entry spotting denial.

## Patrol Lane Offsets & Perception Helpers in EnemyAgent
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L2632-L2875`
- **Notes**: Vertical reach checks, hiding spot elevated sightlines, and prop-LOS toggles.

```javascript
L2632:   /**
L2633:    * Notifies the agent that the player exited a nearby hiding spot so aware or nearby
L2634:    * enemies cleanly retain/reacquire pursuit instead of stalling on stale spot state.
L2635:    */
L2636:   onPlayerExitedHiding(playerWorldPos, playerGridCell = null, options = {}) {
L2637:     if (this.isDisposed || !this.maze || !playerWorldPos || this.isIncapacitated()) return false
L2638:     const dx = playerWorldPos.x - this.worldPos.x
L2639:     const dz = playerWorldPos.z - this.worldPos.z
L2640:     const dist = Math.hypot(dx, dz)
L2641:     const maxSenseRange = Math.max(this.config.visionRange || 10.5, this.config.hearingSprintRange || 8.5)
L2642:     const wasTracking =
L2643:       this.state === ENEMY_STATES.CHASE ||
L2644:       this.state === ENEMY_STATES.ATTACK ||
L2645:       this.state === ENEMY_STATES.INVESTIGATE ||
L2646:       this.state === ENEMY_STATES.SEARCH ||
L2647:       this.awareness >= 0.35 ||
L2648:       this.loseSightTimer > 0
L2649: 
L2650:     if (!wasTracking && !options?.forced && dist > maxSenseRange) {
L2651:       return false
L2652:     }
L2653:     // Even on forced exits (e.g. hiding timeout or mid-entry cancel), Phantom only reacts
L2654:     // within its own perception envelope unless it was already actively tracking the player.
L2655:     if (
L2656:       this.type === ENEMY_TYPES.PHANTOM &&
L2657:       !wasTracking &&
L2658:       dist > maxSenseRange
L2659:     ) {
L2660:       return false
L2661:     }
L2662: 
L2663:     const isWithinVertical =
L2664:       this.type !== ENEMY_TYPES.REVENANT || this._isWithinVerticalAwareness(playerWorldPos)
L2665:     const hasLOS =
L2666:       isWithinVertical &&
L2667:       checkLineOfSight(this.worldPos, playerWorldPos, this.maze) &&
L2668:       ((this.type !== ENEMY_TYPES.PHANTOM && this.type !== ENEMY_TYPES.REVENANT) ||
L2669:         !this.maze?.propColliders ||
L2670:         hasUnobstructedPropVisionLineOfSight(
L2671:           this.worldPos.x,
L2672:           this.worldPos.z,
L2673:           playerWorldPos.x,
L2674:           playerWorldPos.z,
L2675:           this.maze.propColliders,
L2676:           options?.spot?.id
L2677:             ? { ignoreOwnerId: options.spot.id, includeEnemyOnly: true }
L2678:             : { includeEnemyOnly: true }
L2679:         ))
L2680:     const closeExitRange =
L2681:       this.type === ENEMY_TYPES.REVENANT
L2682:         ? (this.config.closeProximityRange || 1.5)
L2683:         : (this.config.closeProximityRange || 2.0)
L2684: 
L2685:     let isVisualSpot = false
L2686:     if (hasLOS && dist <= (this.config.visionRange || 10.5)) {
L2687:       if (dist <= closeExitRange) {
L2688:         isVisualSpot = true
L2689:       } else {
L2690:         const lookYaw = this._getPerceptionLookYaw()
L2691:         const forwardX = -Math.sin(lookYaw)
L2692:         const forwardZ = -Math.cos(lookYaw)
L2693:         const dot = (forwardX * dx + forwardZ * dz) / Math.max(1e-5, dist)
L2694:         isVisualSpot = dot >= Math.cos((this.config.visionFov || Math.PI * 0.65) / 2)
L2695:       }
L2696:     }
L2697: 
L2698:     const phantomHeardExit = Boolean(
L2699:       this.type === ENEMY_TYPES.PHANTOM &&
L2700:         dist <= (this.config.hearingWalkRange || 9.0)
L2701:     )
L2702: 
L2703:     if (!wasTracking && !options?.forced && !isVisualSpot && !phantomHeardExit) {
L2704:       return false
L2705:     }
L2706: 
L2707:     const targetCell =
L2708:       playerGridCell ||
L2709:       worldToGrid(playerWorldPos.x, playerWorldPos.z, this.maze) ||
L2710:       this.getGridCell()
L2711: 
L2712:     this._stuckTimer = 0
L2713:     this._stuckRecoveryTimer = 0
L2714:     this._chaseStuckCount = 0
L2715:     this._avoidanceSide = 0
L2716:     this._avoidanceSideTimer = 0
L2717:     this.currentPathWaypoints = []
L2718:     this.currentPathIndex = 0
L2719: 
L2720:     if (hasLOS && (wasTracking || isVisualSpot || options?.forced)) {
L2721:       this._postExitThreatTimer = Math.max(this._postExitThreatTimer, 3.0)
L2722:       this.awareness = 1.0
L2723:       this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration)
L2724:       this.lastKnownPlayerPos = { x: playerWorldPos.x, y: playerWorldPos.y || 0, z: playerWorldPos.z }
L2725:       if (targetCell) {
L2726:         this.lastKnownPlayerCell = { ...targetCell }
L2727:         this.investigateTarget = { ...targetCell }
L2728:       }
L2729:       if (!this.isStunned && this.stunTimer <= 0 && this.state !== ENEMY_STATES.ATTACK) {
L2730:         this.state = ENEMY_STATES.CHASE
L2731:         this.repathCooldown = 0
L2732:         this._needsImmediateRepath = true
L2733:       }
L2734:       return true
L2735:     }
L2736: 
L2737:     if (wasTracking || options?.forced || phantomHeardExit) {
L2738:       this._postExitThreatTimer = Math.max(this._postExitThreatTimer, 2.2)
L2739:       this._lastHeardWorldPos = { x: playerWorldPos.x, y: 0, z: playerWorldPos.z }
L2740:       if (targetCell) {
L2741:         this.lastKnownPlayerCell = { ...targetCell }
L2742:         this.investigateTarget = { ...targetCell }
L2743:       }
L2744:       if (
L2745:         !this.isStunned &&
L2746:         this.stunTimer <= 0 &&
L2747:         this.state !== ENEMY_STATES.ATTACK &&
L2748:         this.state !== ENEMY_STATES.CHASE
L2749:       ) {
L2750:         this.state = ENEMY_STATES.INVESTIGATE
L2751:         this.repathCooldown = 0
L2752:         this._needsImmediateRepath = true
L2753:         if (targetCell) {
L2754:           this._navigateToCell(targetCell, null, this._lastHeardWorldPos)
L2755:         }
L2756:       }
L2757:       return true
L2758:     }
L2759: 
L2760:     return false
L2761:   }
L2762: 
L2763:   _usesCollisionAwareNavigation() {
L2764:     return this.type === ENEMY_TYPES.REVENANT || this.type === ENEMY_TYPES.PHANTOM
L2765:   }
L2766: 
L2767:   _getHeardSoundKey(playerContext, perception) {
L2768:     if (!perception?.canHear) return null
L2769:     const se = playerContext?.soundEvent
L2770:     if (se?.position) {
L2771:       const sDist = Math.hypot(se.position.x - this.worldPos.x, se.position.z - this.worldPos.z)
L2772:       const baseRange = Number.isFinite(se.range) ? se.range : this.config.hearingWalkRange
L2773:       if (sDist <= baseRange * 1.05) {
L2774:         if (se.id !== undefined && se.id !== null) {
L2775:           return `evt:id:${se.id}`
L2776:         }
L2777:         if (Number.isFinite(se.timestamp)) {
L2778:           return `evt:ts:${se.timestamp}:${Math.round(se.position.x * 4)},${Math.round(se.position.z * 4)}`
L2779:         }
L2780:         return `evt:pos:${Math.round(se.position.x * 4)},${Math.round(se.position.z * 4)}:${Math.round(baseRange * 2)}`
L2781:       }
L2782:     }
L2783:     const cell = perception.heardCell
L2784:     if (cell) {
L2785:       const isSprint = Boolean(playerContext?.playerMotion?.isSprinting)
L2786:       return `motion:${isSprint ? 'sprint' : 'walk'}:${cell.row},${cell.col}`
L2787:     }
L2788:     return null
L2789:   }
L2790: 
L2791:   _isFreshHeardSound(playerContext, perception) {
L2792:     if (!perception?.canHear || !perception?.heardCell) return false
L2793:     const se = playerContext?.soundEvent
L2794:     const key = this._getHeardSoundKey(playerContext, perception)
L2795:     if (!key) return false
L2796:     if (se && se === this._lastInvestigatedSoundEvent && key === this._lastInvestigatedSoundKey) {
L2797:       return false
L2798:     }
L2799:     if (key.startsWith('evt:') && key === this._lastInvestigatedSoundKey) {
L2800:       return false
L2801:     }
L2802:     if (key.startsWith('motion:')) {
L2803:       // Live player movement is fresh if it is in a different cell or noticeably moved from our search point
L2804:       const pPos = playerContext?.playerWorldPos
L2805:       const curCell = this.getGridCell()
L2806:       const sameAsSelfCell =
L2807:         curCell &&
L2808:         curCell.row === perception.heardCell.row &&
L2809:         curCell.col === perception.heardCell.col
L2810:       if (sameAsSelfCell && pPos && Math.hypot(pPos.x - this.worldPos.x, pPos.z - this.worldPos.z) < 0.75) {
L2811:         return false
L2812:       }
L2813:       return true
L2814:     }
L2815:     return true
L2816:   }
L2817: 
L2818:   _recordInvestigatedSound(playerContext, perception) {
L2819:     const key = this._getHeardSoundKey(playerContext, perception)
L2820:     this._lastInvestigatedSoundKey = key
L2821:     this._lastInvestigatedSoundEvent = playerContext?.soundEvent || null
L2822:   }
L2823: 
L2824:   _isWithinVerticalAwareness(targetWorldPos, threshold = VERTICAL_AWARENESS_THRESHOLD) {
L2825:     if (!targetWorldPos) return true
L2826:     const targetY = Number.isFinite(targetWorldPos.y) ? targetWorldPos.y : 0
L2827:     const selfY = Number.isFinite(this.worldPos?.y) ? this.worldPos.y : 0
L2828:     return Math.abs(targetY - selfY) < threshold
L2829:   }
L2830: 
L2831:   _hasClearRevenantVisionLOS(targetWorldPos, ignoreOwnerId = null) {
L2832:     if (!this.maze || !targetWorldPos) return false
L2833:     if (!checkLineOfSight(this.worldPos, targetWorldPos, this.maze)) return false
L2834:     if (!this.maze.propColliders) return true
L2835:     return hasUnobstructedPropVisionLineOfSight(
L2836:       this.worldPos.x,
L2837:       this.worldPos.z,
L2838:       targetWorldPos.x,
L2839:       targetWorldPos.z,
L2840:       this.maze.propColliders,
L2841:       ignoreOwnerId
L2842:         ? { ignoreOwnerId, includeEnemyOnly: true }
L2843:         : { includeEnemyOnly: true }
L2844:     )
L2845:   }
L2846: 
L2847:   _canRevenantCloseSense(playerContext, dist = null, isHidden = false) {
L2848:     if (this.type !== ENEMY_TYPES.REVENANT || isHidden) return false
L2849:     const targetPos = playerContext?.playerWorldPos
L2850:     if (!targetPos) return false
L2851:     const maxRange = Number.isFinite(this.config?.closeProximityRange)
L2852:       ? Math.max(0, this.config.closeProximityRange)
L2853:       : 1.5
L2854:     const measuredDist = Number.isFinite(dist)
L2855:       ? dist
L2856:       : Math.hypot(targetPos.x - this.worldPos.x, targetPos.z - this.worldPos.z)
L2857:     if (measuredDist > maxRange) return false
L2858:     const ey = Number.isFinite(this.worldPos?.y) ? this.worldPos.y : 0
L2859:     const py = Number.isFinite(targetPos.y) ? targetPos.y : 0
L2860:     if (Math.abs(py - ey) >= VERTICAL_AWARENESS_THRESHOLD) return false
L2861:     const hidingSpot = playerContext?.hidingSpot
L2862:     if (
L2863:       Boolean(hidingSpot?.active) &&
L2864:       Number.isFinite(hidingSpot?.verticalElevation) &&
L2865:       Math.abs(hidingSpot.verticalElevation - ey) >= VERTICAL_AWARENESS_THRESHOLD
L2866:     ) {
L2867:       return false
L2868:     }
L2869:     const ignoreOwnerId =
L2870:       hidingSpot?.active && hidingSpot?.compromised && hidingSpot?.spotId
L2871:         ? hidingSpot.spotId
L2872:         : null
L2873:     return this._hasClearRevenantVisionLOS(targetPos, ignoreOwnerId)
L2874:   }
L2875: 
```

## _getPerceptionLookYaw & _checkPerception Complete Pipeline
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L3814-L4050`
- **Notes**: Full vision, proximity, hearing, Phantom Veil invisibility, and hiding spot compromise logic.

```javascript
L3814:   /**
L3815:    * Resolves the enemy's actual visual look yaw.
L3816:    * For Phantom, incorporates the animated headPivot.rotation.y scan offset once
L3817:    * (clamped to physical neck limits) so patrol scanning and rapid SEARCH sweeps
L3818:    * genuinely shift its visual cone without altering Wraith or Revenant behavior.
L3819:    */
L3820:   _getPerceptionLookYaw() {
L3821:     if (this.type !== ENEMY_TYPES.PHANTOM) {
L3822:       return this.yaw
L3823:     }
L3824:     const rawHeadYaw = this.mesh?.userData?.rig?.headPivot?.rotation?.y
L3825:     if (!Number.isFinite(rawHeadYaw)) {
L3826:       return this.yaw
L3827:     }
L3828:     const clampedHeadYaw = Math.max(-1.05, Math.min(1.05, rawHeadYaw))
L3829:     return this.yaw + clampedHeadYaw
L3830:   }
L3831: 
L3832:   /**
L3833:    * Evaluates vision and hearing perception against the player.
L3834:    */
L3835:   _checkPerception(playerContext) {
L3836:     if (!playerContext?.playerWorldPos || !this.maze) {
L3837:       return {
L3838:         canSee: false,
L3839:         canHear: false,
L3840:         heardCell: null,
L3841:         isHidden: false,
L3842:         isHidingSpotConcealed: false,
L3843:         spotCompromised: false,
L3844:         dist: Infinity,
L3845:       }
L3846:     }
L3847: 
L3848:     const isPhantomVeil = Boolean(
L3849:       playerContext.phantomVeilActive ||
L3850:         (playerContext.activeEffects?.phantomVeilRemainingMs || 0) > 0
L3851:     )
L3852:     const hidingSpot = playerContext.hidingSpot
L3853:     const px = playerContext.playerWorldPos.x
L3854:     const py = Number.isFinite(playerContext.playerWorldPos.y)
L3855:       ? playerContext.playerWorldPos.y
L3856:       : 0
L3857:     const pz = playerContext.playerWorldPos.z
L3858:     const ex = this.worldPos.x
L3859:     const ey = Number.isFinite(this.worldPos.y) ? this.worldPos.y : 0
L3860:     const ez = this.worldPos.z
L3861: 
L3862:     const dx = px - ex
L3863:     const dz = pz - ez
L3864:     const dist = Math.hypot(dx, dz)
L3865:     const verticalDelta = py - ey
L3866:     const spotVerticalElevation = Math.max(
L3867:       py,
L3868:       Boolean(hidingSpot?.active) && Number.isFinite(hidingSpot?.verticalElevation)
L3869:         ? hidingSpot.verticalElevation
L3870:         : 0
L3871:     )
L3872:     const effectiveVerticalSeparation = spotVerticalElevation - ey
L3873:     // Vertical concealment from an elevated platform only applies when the player is
L3874:     // actively concealed on the platform and the enemy is positioned significantly below it.
L3875:     const isElevatedAboveEnemy =
L3876:       Boolean(hidingSpot?.active) && effectiveVerticalSeparation >= 1.15
L3877: 
L3878:     const hasClearVisionLOS = (ignoreHidingSpotId = null) => {
L3879:       if (!checkLineOfSight(this.worldPos, playerContext.playerWorldPos, this.maze)) {
L3880:         return false
L3881:       }
L3882:       if (
L3883:         (this.type === ENEMY_TYPES.PHANTOM || this.type === ENEMY_TYPES.REVENANT) &&
L3884:         this.maze?.propColliders
L3885:       ) {
L3886:         return hasUnobstructedPropVisionLineOfSight(
L3887:           ex,
L3888:           ez,
L3889:           px,
L3890:           pz,
L3891:           this.maze.propColliders,
L3892:           ignoreHidingSpotId
L3893:             ? { ignoreOwnerId: ignoreHidingSpotId, includeEnemyOnly: true }
L3894:             : { includeEnemyOnly: true }
L3895:         )
L3896:       }
L3897:       return true
L3898:     }
L3899: 
L3900:     const lookYaw = this._getPerceptionLookYaw()
L3901:     const isInVisionConeAndLOS = (ignoreHidingSpotId = null) => {
L3902:       if (dist > this.config.visionRange) return false
L3903:       if (dist <= 1e-5) {
L3904:         return hasClearVisionLOS(ignoreHidingSpotId)
L3905:       }
L3906:       const forwardX = -Math.sin(lookYaw)
L3907:       const forwardZ = -Math.cos(lookYaw)
L3908:       const toPx = dx / dist
L3909:       const toPz = dz / dist
L3910:       const dot = forwardX * toPx + forwardZ * toPz
L3911:       const minDot = Math.cos(this.config.visionFov / 2)
L3912:       return dot >= minDot && hasClearVisionLOS(ignoreHidingSpotId)
L3913:     }
L3914: 
L3915:     const noiseDamping =
L3916:       !isPhantomVeil &&
L3917:       hidingSpot?.active &&
L3918:       Number.isFinite(hidingSpot.noiseDamping)
L3919:         ? Math.max(0.1, hidingSpot.noiseDamping)
L3920:         : 1.0
L3921: 
L3922:     // Check hearing first (enemies can still hear relevant sounds while player is hidden,
L3923:     // attenuated by hiding spot enclosure damping)
L3924:     let canHear = false
L3925:     let heardCell = null
L3926: 
L3927:     if (playerContext.soundEvent?.position) {
L3928:       const sPos = playerContext.soundEvent.position
L3929:       const sDist = Math.hypot(sPos.x - ex, sPos.z - ez)
L3930:       const baseRange = Number.isFinite(playerContext.soundEvent.range)
L3931:         ? playerContext.soundEvent.range
L3932:         : this.config.hearingWalkRange
L3933:       const sRange = baseRange * noiseDamping
L3934:       if (sDist <= sRange) {
L3935:         canHear = true
L3936:         heardCell =
L3937:           playerContext.soundEvent.cell ||
L3938:           worldToGrid(sPos.x, sPos.z, this.maze)
L3939:       }
L3940:     }
L3941: 
L3942:     const isSprinting = Boolean(playerContext.playerMotion?.isSprinting)
L3943:     const isMoving = Boolean(playerContext.playerMotion?.moved)
L3944: 
L3945:     if (!canHear) {
L3946:       if (isSprinting && dist <= this.config.hearingSprintRange * noiseDamping) {
L3947:         canHear = true
L3948:         heardCell =
L3949:           playerContext.playerGridCell ||
L3950:           worldToGrid(px, pz, this.maze)
L3951:       } else if (isMoving && dist <= this.config.hearingWalkRange * noiseDamping) {
L3952:         canHear = true
L3953:         heardCell =
L3954:           playerContext.playerGridCell ||
L3955:           worldToGrid(px, pz, this.maze)
L3956:       }
L3957:     }
L3958: 
L3959:     // Evaluate hiding spot concealment & compromise states
L3960:     let spotCompromised = false
L3961:     if (!isPhantomVeil && hidingSpot?.active) {
L3962:       const spottedOrTimedOut = Boolean(
L3963:         hidingSpot.compromised ||
L3964:           hidingSpot.spottedEntering ||
L3965:           (hidingSpot.exposure ?? 0) >= 1.0
L3966:       )
L3967:       const hidingSpotId = hidingSpot.spotId || null
L3968:       const flashlightDetected = Boolean(
L3969:         hidingSpot.flashlightExposed &&
L3970:           dist <= (hidingSpot.flashlightDetectRange ?? 8.0) &&
L3971:           hasClearVisionLOS(hidingSpotId)
L3972:       )
L3973:       // Ground-level enemies standing below a high elevated platform (y = 1.88m) cannot
L3974:       // discover the crouched player through the solid steel deck via ground proximity alone.
L3975:       const closeDiscoveryDetected = Boolean(
L3976:         !isElevatedAboveEnemy &&
L3977:           (hidingSpot.closeDiscoveryRadius || 0) > 0 &&
L3978:           dist <= hidingSpot.closeDiscoveryRadius &&
L3979:           hasClearVisionLOS(hidingSpotId)
L3980:       )
L3981:       // If an enemy is elevated to where the open-top platform no longer provides vertical
L3982:       // separation (effectiveVerticalSeparation < 1.15m), a direct vision-cone sightline
L3983:       // detects the player on the platform deck.
L3984:       const elevatedSightlineDetected = Boolean(
L3985:         !isElevatedAboveEnemy &&
L3986:           (hidingSpot.verticalElevation || 0) >= 1.45 &&
L3987:           isInVisionConeAndLOS()
L3988:       )
L3989:       spotCompromised =
L3990:         spottedOrTimedOut ||
L3991:         flashlightDetected ||
L3992:         closeDiscoveryDetected ||
L3993:         elevatedSightlineDetected
L3994:     }
L3995: 
L3996:     const isHidden = Boolean(
L3997:       isPhantomVeil ||
L3998:         playerContext.playerHidden ||
L3999:         playerContext.isHidden ||
L4000:         (hidingSpot?.active && !spotCompromised)
L4001:     )
L4002:     const isHidingSpotConcealed = Boolean(
L4003:       !isPhantomVeil && hidingSpot?.active && !spotCompromised && isHidden
L4004:     )
L4005: 
L4006:     // Check vision (blocked when player is concealed by Phantom Veil, protected sequence, or intact hiding spot)
L4007:     let canSee = false
L4008:     if (!isHidden) {
L4009:       const ignoreCompromisedSpotId =
L4010:         spotCompromised && hidingSpot?.active && hidingSpot?.spotId
L4011:           ? hidingSpot.spotId
L4012:           : null
L4013:       // Ground-level close-proximity omnidirectional sense does not pierce a 1.88m overhead deck
L4014:       // or a sub-floor (-1.24m) hatch when uncompromised.
L4015:       const withinVerticalEnvelope =
L4016:         this.type === ENEMY_TYPES.REVENANT
L4017:           ? Math.abs(verticalDelta) < VERTICAL_AWARENESS_THRESHOLD && !isElevatedAboveEnemy
L4018:           : verticalDelta < VERTICAL_AWARENESS_THRESHOLD
L4019:       const isBlockedByVerticalDeckOrFloor =
L4020:         this.type === ENEMY_TYPES.REVENANT &&
L4021:         !spotCompromised &&
L4022:         (verticalDelta <= -VERTICAL_AWARENESS_THRESHOLD ||
L4023:           (verticalDelta >= VERTICAL_AWARENESS_THRESHOLD &&
L4024:             (isElevatedAboveEnemy || dist <= 2.4)))
L4025:       const canOmniSenseClose =
L4026:         (dist <= this.config.closeProximityRange && withinVerticalEnvelope) ||
L4027:         spotCompromised
L4028:       if (canOmniSenseClose) {
L4029:         canSee = hasClearVisionLOS(ignoreCompromisedSpotId)
L4030:       } else if (
L4031:         !isBlockedByVerticalDeckOrFloor &&
L4032:         isInVisionConeAndLOS(ignoreCompromisedSpotId)
L4033:       ) {
L4034:         canSee = true
L4035:       }
L4036:     }
L4037: 
L4038:     return {
L4039:       canSee,
L4040:       canHear,
L4041:       heardCell,
L4042:       isHidden,
L4043:       isHidingSpotConcealed,
L4044:       spotCompromised,
L4045:       isElevatedAboveEnemy,
L4046:       verticalDelta,
L4047:       dist,
L4048:     }
L4049:   }
L4050: 
```

## Hiding Spot Noise Damping & Compromise Metadata
- **Original Source**: `src/game/mechanics/hidingConfig.js`
- **Reference Copy**: `reference/web-enemies/integration/hidingConfig.js`
- **Line Span**: `L1-L555`
- **Notes**: All 8 hiding spot definitions including noiseDamping, closeDiscoveryRadius, flashlightDetectRange, and Revenant overhead/hatch interaction parameters.

```javascript
L1: /**
L2:  * Configuration, constants, camera framing, and stealth rules for all 8
L3:  * procedural industrial hiding spot types.
L4:  */
L5: 
L6: export const HIDING_SPOT_TYPES = Object.freeze({
L7:   METAL_CUPBOARD: 'metal_cupboard',
L8:   ELEVATED_PLATFORM: 'elevated_platform',
L9:   PIPE_CRAWLSPACE: 'pipe_crawlspace',
L10:   MACHINERY_HIDING: 'machinery_hiding',
L11:   WALL_ALCOVE: 'wall_alcove',
L12:   HEAVY_INDUSTRIAL_CURTAINS: 'heavy_industrial_curtains',
L13:   FLOOR_HATCH: 'floor_hatch',
L14:   STORAGE_SHELVES: 'storage_shelves',
L15: })
L16: 
L17: export const ALL_HIDING_SPOT_TYPES = Object.freeze([
L18:   HIDING_SPOT_TYPES.METAL_CUPBOARD,
L19:   HIDING_SPOT_TYPES.ELEVATED_PLATFORM,
L20:   HIDING_SPOT_TYPES.PIPE_CRAWLSPACE,
L21:   HIDING_SPOT_TYPES.MACHINERY_HIDING,
L22:   HIDING_SPOT_TYPES.WALL_ALCOVE,
L23:   HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS,
L24:   HIDING_SPOT_TYPES.FLOOR_HATCH,
L25:   HIDING_SPOT_TYPES.STORAGE_SHELVES,
L26: ])
L27: 
L28: export const HIDING_SPOT_SELECTION_COUNT = 4
L29: export const MIN_HIDING_SPOT_INSTANCES_PER_TYPE = 2
L30: export const DEFAULT_HIDING_INTERACT_RANGE = 2.35
L31: 
L32: /**
L33:  * Balanced stealth, geometry, camera, audio, and placement specs per hiding type.
L34:  * All local offsets use local -Z facing the backing wall and +Z facing into
L35:  * the open corridor.
L36:  */
L37: export const HIDING_SPOT_CONFIG = Object.freeze({
L38:   [HIDING_SPOT_TYPES.METAL_CUPBOARD]: {
L39:     type: HIDING_SPOT_TYPES.METAL_CUPBOARD,
L40:     label: 'Metal Cupboard',
L41:     shortLabel: 'Locker',
L42:     interactPrompt: 'Hide in Metal Locker',
L43:     exitPrompt: 'Exit Metal Locker',
L44:     enclosure: 'enclosed',
L45:     hidePlayerMesh: false,
L46:     concealment: 1.0,
L47:     maxDurationSec: 22,
L48:     warningRatio: 0.72,
L49:     entrySoundRange: 4.2,
L50:     exitSoundRange: 4.6,
L51:     ejectSoundRange: 8.5,
L52:     noiseDamping: 0.75,
L53:     closeDiscoveryRadius: 0,
L54:     flashlightExposureRate: 0.45,
L55:     flashlightDetectRange: 7.5,
L56:     triggerRadius: 2.35,
L57:     subtitles: {
L58:       enter: '[Locker door shuts]',
L59:       exit: '[Locker door creaks open]',
L60:       warning: '[Stale air inside locker]',
L61:       eject: '[Locker door bursts open]',
L62:     },
L63:     cameraPose: {
L64:       eyeHeight: 1.34,
L65:       playerOffsetY: 0.08,
L66:       tpFollowDistance: 1.52,
L67:       tpFollowHeight: 1.32,
L68:       freeLookTargetHeight: 0.88,
L69:       yawHalfArc: Math.PI * 0.38,
L70:       minPitch: -0.45,
L71:       maxPitch: 0.38,
L72:       tpInteriorFrontView: true,
L73:       tpViewDistance: 1.52,
L74:       tpViewHeight: 1.32,
L75:       tpViewSideOffset: 0.36,
L76:       tpViewTargetHeight: 0.88,
L77:     },
L78:     placement: {
L79:       requiresWall: true,
L80:       preferredTopologies: ['straight', 'corner', 'dead_end'],
L81:       halfWidth: 0.64,
L82:       halfDepthBack: 0.34,
L83:       halfDepthFront: 0.34,
L84:       wallGap: 0.04,
L85:       interiorLocal: { x: 0.08, y: 0.08, z: 0.006 },
L86:       entryLocal: { x: 0, z: 0.85 },
L87:       colliderSpec: {
L88:         kind: 'obb',
L89:         localX: 0,
L90:         localZ: -0.02,
L91:         halfW: 0.62,
L92:         halfD: 0.32,
L93:         blocksWhenEmpty: true,
L94:       },
L95:     },
L96:   },
L97: 
L98:   [HIDING_SPOT_TYPES.ELEVATED_PLATFORM]: {
L99:     type: HIDING_SPOT_TYPES.ELEVATED_PLATFORM,
L100:     label: 'Elevated Platform',
L101:     shortLabel: 'Platform',
L102:     interactPrompt: 'Climb Elevated Platform',
L103:     exitPrompt: 'Climb Down Platform',
L104:     enclosure: 'elevated',
L105:     hidePlayerMesh: false,
L106:     concealment: 0.94,
L107:     maxDurationSec: 25,
L108:     warningRatio: 0.75,
L109:     entrySoundRange: 4.8,
L110:     exitSoundRange: 4.8,
L111:     ejectSoundRange: 8.0,
L112:     noiseDamping: 0.85,
L113:     closeDiscoveryRadius: 0,
L114:     verticalElevation: 1.88,
L115:     ledgeGrabHeight: 1.86,
L116:     flashlightExposureRate: 0.52,
L117:     flashlightDetectRange: 9.5,
L118:     triggerRadius: 2.45,
L119:     subtitles: {
L120:       enter: '[Hauling up onto elevated platform]',
L121:       exit: '[Dropping down from steel platform]',
L122:       warning: '[Platform grating groans underfoot]',
L123:       eject: '[Losing grip on elevated platform!]',
L124:     },
L125:     cameraPose: {
L126:       eyeHeight: 0.76,
L127:       playerOffsetY: 1.88,
L128:       tpFollowDistance: 1.85,
L129:       tpFollowHeight: 0.72,
L130:       freeLookTargetHeight: 0.56,
L131:       yawHalfArc: null,
L132:       minPitch: -0.95,
L133:       maxPitch: 0.42,
L134:     },
L135:     placement: {
L136:       requiresWall: true,
L137:       preferredTopologies: ['straight', 't_junction', 'corner'],
L138:       halfWidth: 0.82,
L139:       halfDepthBack: 0.52,
L140:       halfDepthFront: 0.52,
L141:       wallGap: 0.04,
L142:       interiorLocal: { x: 0, y: 1.88, z: -0.06 },
L143:       climbEdgeLocal: { x: 0, y: 1.86, z: 0.76 },
L144:       grabEdgeLocal: { x: 0, y: 1.86, z: 0.505 },
L145:       entryLocal: { x: 0, z: 0.98 },
L146:       colliderSpec: {
L147:         kind: 'obb',
L148:         localX: 0,
L149:         localZ: -0.02,
L150:         halfW: 0.78,
L151:         halfD: 0.48,
L152:         blocksWhenEmpty: true,
L153:       },
L154:     },
L155:   },
L156: 
L157:   [HIDING_SPOT_TYPES.PIPE_CRAWLSPACE]: {
L158:     type: HIDING_SPOT_TYPES.PIPE_CRAWLSPACE,
L159:     label: 'Pipe Crawlspace',
L160:     shortLabel: 'Crawl',
L161:     interactPrompt: 'Crawl Under Pipes',
L162:     exitPrompt: 'Exit Pipe Crawlspace',
L163:     enclosure: 'crouched',
L164:     hidePlayerMesh: false,
L165:     concealment: 0.96,
L166:     maxDurationSec: 20,
L167:     warningRatio: 0.72,
L168:     entrySoundRange: 2.9,
L169:     exitSoundRange: 3.3,
L170:     ejectSoundRange: 7.5,
L171:     noiseDamping: 0.65,
L172:     closeDiscoveryRadius: 0,
L173:     flashlightExposureRate: 0.42,
L174:     flashlightDetectRange: 7.2,
L175:     triggerRadius: 2.35,
L176:     subtitles: {
L177:       enter: '[Crouching beneath pipes behind curtain]',
L178:       exit: '[Parting curtain and crawling clear]',
L179:       warning: '[Steam pressure rising in pipes]',
L180:       eject: '[Pipe valve hisses sharply]',
L181:     },
L182:     cameraPose: {
L183:       eyeHeight: 0.72,
L184:       playerOffsetY: 0,
L185:       tpFollowDistance: 1.5,
L186:       tpFollowHeight: 0.98,
L187:       freeLookTargetHeight: 0.54,
L188:       yawHalfArc: Math.PI * 0.52,
L189:       minPitch: -0.35,
L190:       maxPitch: 0.34,
L191:       tpCrawlspaceFrontView: true,
L192:       tpViewDistance: 1.56,
L193:       tpViewHeight: 0.96,
L194:       tpViewSideOffset: 0.44,
L195:       tpViewTargetHeight: 0.54,
L196:       tpFreeLookOrbitArc: Math.PI * 0.34,
L197:       tpFreeLookMinFloorY: 0.42,
L198:       tpFreeLookMinOutwardZ: 0.62,
L199:     },
L200:     placement: {
L201:       requiresWall: true,
L202:       preferredTopologies: ['straight', 'corner', 'dead_end'],
L203:       halfWidth: 0.84,
L204:       halfDepthBack: 0.42,
L205:       halfDepthFront: 0.42,
L206:       wallGap: 0.04,
L207:       interiorLocal: { x: 0, y: 0, z: -0.175 },
L208:       entryLocal: { x: 0, z: 0.95 },
L209:       colliderSpec: {
L210:         kind: 'obb',
L211:         localX: 0,
L212:         localZ: 0,
L213:         halfW: 0.8,
L214:         halfD: 0.38,
L215:         blocksWhenEmpty: true,
L216:       },
L217:     },
L218:   },
L219: 
L220:   [HIDING_SPOT_TYPES.MACHINERY_HIDING]: {
L221:     type: HIDING_SPOT_TYPES.MACHINERY_HIDING,
L222:     label: 'Compressor Housing',
L223:     shortLabel: 'Machinery',
L224:     interactPrompt: 'Hide Inside Machinery Bay',
L225:     exitPrompt: 'Exit Machinery Bay',
L226:     enclosure: 'enclosed',
L227:     hidePlayerMesh: true,
L228:     concealment: 0.98,
L229:     maxDurationSec: 18,
L230:     warningRatio: 0.7,
L231:     entrySoundRange: 2.8,
L232:     exitSoundRange: 3.4,
L233:     ejectSoundRange: 8.8,
L234:     noiseDamping: 0.52,
L235:     closeDiscoveryRadius: 0,
L236:     flashlightExposureRate: 0.46,
L237:     flashlightDetectRange: 8.0,
L238:     triggerRadius: 2.45,
L239:     subtitles: {
L240:       enter: '[Slipping into compressor bay]',
L241:       exit: '[Stepping clear of turbine]',
L242:       warning: '[Turbine housing overheating]',
L243:       eject: '[Compressor vents hot steam!]',
L244:     },
L245:     cameraPose: {
L246:       eyeHeight: 1.145,
L247:       playerOffsetY: 0.12,
L248:       tpFollowDistance: 1.64,
L249:       tpFollowHeight: 1.1,
L250:       freeLookTargetHeight: 0.68,
L251:       yawHalfArc: Math.PI * 0.4,
L252:       minPitch: -0.38,
L253:       maxPitch: 0.32,
L254:       tpMachineryFrontView: true,
L255:       tpViewDistance: 1.64,
L256:       tpViewHeight: 1.1,
L257:       tpViewSideOffset: -0.28,
L258:       tpViewTargetHeight: 0.68,
L259:       tpFreeLookOrbitArc: Math.PI * 0.36,
L260:       tpFreeLookMinFloorY: 0.42,
L261:       tpFreeLookMinOutwardZ: 0.66,
L262:     },
L263:     placement: {
L264:       requiresWall: true,
L265:       preferredTopologies: ['straight', 't_junction', 'corner'],
L266:       halfWidth: 0.8,
L267:       halfDepthBack: 0.48,
L268:       halfDepthFront: 0.48,
L269:       wallGap: 0.04,
L270:       interiorLocal: { x: 0.38, y: 0.12, z: -0.09 },
L271:       entryLocal: { x: -0.04, z: 0.92 },
L272:       latchLocal: { x: 0.12, y: 0.93, z: 0.405 },
L273:       hingeLocal: { x: 0.7, y: 0.87, z: 0.38 },
L274:       colliderSpec: {
L275:         kind: 'obb',
L276:         localX: 0,
L277:         localZ: 0,
L278:         halfW: 0.76,
L279:         halfD: 0.44,
L280:         blocksWhenEmpty: true,
L281:       },
L282:     },
L283:   },
L284: 
L285:   [HIDING_SPOT_TYPES.WALL_ALCOVE]: {
L286:     type: HIDING_SPOT_TYPES.WALL_ALCOVE,
L287:     label: 'Wall Alcove',
L288:     shortLabel: 'Alcove',
L289:     interactPrompt: 'Hide in Wall Alcove',
L290:     exitPrompt: 'Leave Wall Alcove',
L291:     enclosure: 'recessed',
L292:     hidePlayerMesh: false,
L293:     concealment: 0.89,
L294:     maxDurationSec: 26,
L295:     warningRatio: 0.78,
L296:     entrySoundRange: 1.8,
L297:     exitSoundRange: 2.0,
L298:     ejectSoundRange: 6.2,
L299:     noiseDamping: 0.88,
L300:     closeDiscoveryRadius: 2.15,
L301:     flashlightExposureRate: 0.56,
L302:     flashlightDetectRange: 9.8,
L303:     triggerRadius: 2.25,
L304:     subtitles: {
L305:       enter: '[Pressing into dark wall alcove]',
L306:       exit: '[Stepping out of wall alcove]',
L307:       warning: '[Shallow alcove offers thin cover]',
L308:       eject: '[Foot scrapes concrete alcove]',
L309:     },
L310:     cameraPose: {
L311:       eyeHeight: 1.24,
L312:       fpForwardOffset: 0.11,
L313:       playerOffsetY: 0,
L314:       tpFollowDistance: 1.6,
L315:       tpFollowHeight: 1.5,
L316:       freeLookTargetHeight: 0.96,
L317:       yawHalfArc: Math.PI * 0.34,
L318:       minPitch: -0.55,
L319:       maxPitch: 0.48,
L320:       tpInteriorFrontView: true,
L321:       tpViewDistance: 1.6,
L322:       tpViewHeight: 1.44,
L323:       tpViewSideOffset: 0.34,
L324:       tpViewTargetHeight: 0.96,
L325:       tpFreeLookOrbitArc: Math.PI * 0.38,
L326:       tpFreeLookMinFloorY: 0.42,
L327:       tpFreeLookMinOutwardZ: 0.58,
L328:     },
L329:     placement: {
L330:       requiresWall: true,
L331:       preferredTopologies: ['straight', 'corner', 't_junction'],
L332:       halfWidth: 0.72,
L333:       halfDepthBack: 0.38,
L334:       halfDepthFront: 0.38,
L335:       wallGap: 0.02,
L336:       interiorLocal: { x: 0, y: 0, z: -0.12 },
L337:       entryLocal: { x: 0, z: 0.92 },
L338:       colliderSpec: {
L339:         kind: 'obb',
L340:         localX: 0,
L341:         localZ: -0.12,
L342:         halfW: 0.68,
L343:         halfD: 0.24,
L344:         blocksWhenEmpty: false,
L345:       },
L346:     },
L347:   },
L348: 
L349:   [HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS]: {
L350:     type: HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS,
L351:     label: 'Heavy Curtains',
L352:     shortLabel: 'Curtains',
L353:     interactPrompt: 'Slip Behind Curtains',
L354:     exitPrompt: 'Part Curtains & Exit',
L355:     enclosure: 'semi_enclosed',
L356:     hidePlayerMesh: false,
L357:     concealment: 0.9,
L358:     maxDurationSec: 24,
L359:     warningRatio: 0.76,
L360:     entrySoundRange: 1.6,
L361:     exitSoundRange: 1.9,
L362:     ejectSoundRange: 5.5,
L363:     noiseDamping: 0.72,
L364:     closeDiscoveryRadius: 1.85,
L365:     flashlightExposureRate: 0.54,
L366:     flashlightDetectRange: 9.2,
L367:     triggerRadius: 2.35,
L368:     subtitles: {
L369:       enter: '[Heavy vinyl curtains rustle]',
L370:       exit: '[Parting heavy curtains]',
L371:       warning: '[Curtains sway in draft]',
L372:       eject: '[Curtain rail clatters]',
L373:     },
L374:     cameraPose: {
L375:       eyeHeight: 1.32,
L376:       playerOffsetY: 0,
L377:       tpFollowDistance: 1.65,
L378:       tpFollowHeight: 1.58,
L379:       freeLookTargetHeight: 1.0,
L380:       yawHalfArc: Math.PI * 0.36,
L381:       minPitch: -0.65,
L382:       maxPitch: 0.5,
L383:       tpInteriorFrontView: true,
L384:       tpViewDistance: 1.65,
L385:       tpViewHeight: 1.52,
L386:       tpViewSideOffset: 0.36,
L387:       tpViewTargetHeight: 1.0,
L388:       tpFreeLookOrbitArc: Math.PI * 0.38,
L389:       tpFreeLookMinFloorY: 0.42,
L390:       tpFreeLookMinOutwardZ: 0.58,
L391:     },
L392:     placement: {
L393:       requiresWall: true,
L394:       preferredTopologies: ['straight', 'corner', 't_junction'],
L395:       halfWidth: 0.94,
L396:       halfDepthBack: 0.52,
L397:       halfDepthFront: 0.52,
L398:       wallGap: 0.04,
L399:       interiorLocal: { x: 0, y: 0, z: -0.16 },
L400:       entryLocal: { x: 0, z: 0.98 },
L401:       colliderSpec: {
L402:         kind: 'obb',
L403:         localX: 0,
L404:         localZ: -0.16,
L405:         halfW: 0.88,
L406:         halfD: 0.36,
L407:         blocksWhenEmpty: false,
L408:       },
L409:     },
L410:   },
L411: 
L412:   [HIDING_SPOT_TYPES.FLOOR_HATCH]: {
L413:     type: HIDING_SPOT_TYPES.FLOOR_HATCH,
L414:     label: 'Floor Hatch Pit',
L415:     shortLabel: 'Hatch',
L416:     interactPrompt: 'Descend Floor Hatch',
L417:     exitPrompt: 'Climb Out of Hatch',
L418:     enclosure: 'enclosed',
L419:     hidePlayerMesh: false,
L420:     concealment: 1.0,
L421:     maxDurationSec: 21,
L422:     warningRatio: 0.72,
L423:     entrySoundRange: 4.5,
L424:     exitSoundRange: 4.8,
L425:     ejectSoundRange: 8.6,
L426:     noiseDamping: 0.65,
L427:     closeDiscoveryRadius: 0,
L428:     flashlightExposureRate: 0.42,
L429:     flashlightDetectRange: 6.5,
L430:     triggerRadius: 2.4,
L431:     subtitles: {
L432:       enter: '[Heavy floor hatch clanks shut]',
L433:       exit: '[Lifting floor hatch lid]',
L434:       warning: '[Damp fumes filling maintenance pit]',
L435:       eject: '[Hatch lid slams upward]',
L436:     },
L437:     cameraPose: {
L438:       eyeHeight: 1.14,
L439:       fpEyeHeight: 1.39,
L440:       fpForwardOffset: 0.08,
L441:       playerOffsetY: -1.24,
L442:       tpFollowDistance: 1.28,
L443:       tpFollowHeight: 1.98,
L444:       freeLookTargetHeight: 0.72,
L445:       yawHalfArc: null,
L446:       minPitch: -0.35,
L447:       maxPitch: 0.85,
L448:     },
L449:     placement: {
L450:       requiresWall: true,
L451:       preferredTopologies: ['straight', 'dead_end', 'corner'],
L452:       halfWidth: 0.64,
L453:       halfDepthBack: 0.64,
L454:       halfDepthFront: 0.64,
L455:       wallGap: 0.22,
L456:       pitHalfW: 0.56,
L457:       pitHalfD: 0.56,
L458:       interiorLocal: { x: 0, y: -1.24, z: -0.08 },
L459:       entryLocal: { x: 0, z: 1.05 },
L460:       colliderSpec: {
L461:         kind: 'obb',
L462:         localX: 0,
L463:         localZ: 0,
L464:         halfW: 0.6,
L465:         halfD: 0.6,
L466:         blocksWhenEmpty: false,
L467:       },
L468:     },
L469:   },
L470: 
L471:   [HIDING_SPOT_TYPES.STORAGE_SHELVES]: {
L472:     type: HIDING_SPOT_TYPES.STORAGE_SHELVES,
L473:     label: 'Storage Racks',
L474:     shortLabel: 'Shelves',
L475:     interactPrompt: 'Duck Behind Storage Racks',
L476:     exitPrompt: 'Step Out From Racks',
L477:     enclosure: 'crouched',
L478:     hidePlayerMesh: false,
L479:     concealment: 0.91,
L480:     maxDurationSec: 24,
L481:     warningRatio: 0.75,
L482:     entrySoundRange: 2.5,
L483:     exitSoundRange: 2.8,
L484:     ejectSoundRange: 6.8,
L485:     noiseDamping: 0.8,
L486:     closeDiscoveryRadius: 1.95,
L487:     flashlightExposureRate: 0.5,
L488:     flashlightDetectRange: 8.8,
L489:     triggerRadius: 2.35,
L490:     subtitles: {
L491:       enter: '[Slipping behind storage crates]',
L492:       exit: '[Emerging from storage racks]',
L493:       warning: '[Loose crate shifts on rack]',
L494:       eject: '[Metal shelf rattles loudly]',
L495:     },
L496:     cameraPose: {
L497:       eyeHeight: 0.88,
L498:       playerOffsetY: 0,
L499:       tpFollowDistance: 1.58,
L500:       tpFollowHeight: 1.12,
L501:       freeLookTargetHeight: 0.64,
L502:       yawHalfArc: Math.PI * 0.56,
L503:       minPitch: -0.38,
L504:       maxPitch: 0.38,
L505:       tpStorageShelvesFrontView: true,
L506:       tpViewDistance: 1.66,
L507:       tpViewHeight: 1.14,
L508:       tpViewSideOffset: 0.40,
L509:       tpViewTargetHeight: 0.64,
L510:       tpFreeLookOrbitArc: Math.PI * 0.36,
L511:       tpFreeLookMinFloorY: 0.42,
L512:       tpFreeLookMinOutwardZ: 0.62,
L513:     },
L514:     placement: {
L515:       requiresWall: true,
L516:       preferredTopologies: ['straight', 'corner', 'dead_end'],
L517:       halfWidth: 0.84,
L518:       halfDepthBack: 0.4,
L519:       halfDepthFront: 0.4,
L520:       wallGap: 0.04,
L521:       interiorLocal: { x: -0.02, y: 0, z: -0.06 },
L522:       entryLocal: { x: 0, z: 0.94 },
L523:       colliderSpec: {
L524:         kind: 'obb',
L525:         localX: 0,
L526:         localZ: -0.04,
L527:         halfW: 0.8,
L528:         halfD: 0.34,
L529:         blocksWhenEmpty: true,
L530:       },
L531:     },
L532:   },
L533: })
L534: 
L535: export function isValidHidingSpotType(type) {
L536:   return Boolean(type && Object.prototype.hasOwnProperty.call(HIDING_SPOT_CONFIG, type))
L537: }
L538: 
L539: export function getHidingSpotConfig(type) {
L540:   return isValidHidingSpotType(type) ? HIDING_SPOT_CONFIG[type] : null
L541: }
L542: 
L543: /**
L544:  * Converts local `(lx, lz)` coordinates relative to a hiding spot center/yaw
L545:  * into world-space `{ x, z }`.
L546:  */
L547: export function localToWorldSpotOffset(centerX, centerZ, yaw, lx = 0, lz = 0) {
L548:   const cos = Math.cos(yaw || 0)
L549:   const sin = Math.sin(yaw || 0)
L550:   return {
L551:     x: centerX + lx * cos + lz * sin,
L552:     z: centerZ - lx * sin + lz * cos,
L553:   }
L554: }
L555: 
```

## Hiding Spot Entry Spotting & Revenant Mid-Entry Threat Cancellation
- **Original Source**: `src/game/three/MazeSceneEngine.js`
- **Reference Copy**: `reference/web-enemies/integration/MazeSceneEngine.js`
- **Line Span**: `L3250-L3635`
- **Notes**: Hiding spot perception snapshot builder, Revenant elevated denial & mid-entry abort.

```javascript
L3250: 
L3251:   _getSpottedDenialInfo(
L3252:     targetSpot = null,
L3253:     { revenantOnly = false, midEntry = false, allowArchetypes = null } = {}
L3254:   ) {
L3255:     if (!this.enemyManager || !this._currentMaze || !this._playerWorldPos) {
L3256:       return null
L3257:     }
L3258:     if ((this._activeEffects?.phantomVeilRemainingMs || 0) > 0) {
L3259:       return null
L3260:     }
L3261:     const isEnteringSpot = Boolean(
L3262:       midEntry ||
L3263:         this.metalCupboardController?.isEntering?.() ||
L3264:         this.elevatedPlatformController?.isEntering?.() ||
L3265:         this.pipeCrawlspaceController?.isEntering?.() ||
L3266:         this.machineryController?.isEntering?.() ||
L3267:         this.wallAlcoveController?.isEntering?.() ||
L3268:         this.heavyCurtainsController?.isEntering?.() ||
L3269:         this.floorHatchController?.isEntering?.() ||
L3270:         this.storageShelvesController?.isEntering?.()
L3271:     )
L3272:     const allowedSet = Array.isArray(allowArchetypes) && allowArchetypes.length > 0
L3273:       ? new Set(allowArchetypes.map((t) => String(t).toLowerCase()))
L3274:       : null
L3275:     const enemies = this.enemyManager.getEnemies?.() || []
L3276:     for (let i = 0; i < enemies.length; i += 1) {
L3277:       const enemy = enemies[i]
L3278:       if (!enemy || enemy.isDisposed) continue
L3279:       if (
L3280:         enemy.isStunned ||
L3281:         (enemy.stunTimer || 0) > 0 ||
L3282:         enemy.state === ENEMY_STATES.INCAPACITATED ||
L3283:         enemy.isIncapacitated?.()
L3284:       ) {
L3285:         continue
L3286:       }
L3287:       const enemyType = enemy.getType?.() || enemy.type
L3288:       const isRevenant = enemyType === ENEMY_TYPES.REVENANT || enemyType === 'revenant'
L3289:       const isPhantom = enemyType === ENEMY_TYPES.PHANTOM || enemyType === 'phantom'
L3290:       const isWraith = enemyType === ENEMY_TYPES.WRAITH || enemyType === 'wraith'
L3291: 
L3292:       if (allowedSet) {
L3293:         if (!allowedSet.has(String(enemyType).toLowerCase())) continue
L3294:       } else if (revenantOnly) {
L3295:         if (!isRevenant) continue
L3296:       } else if (midEntry) {
L3297:         if (!isRevenant && !isPhantom) continue
L3298:       } else if (!isRevenant && !isPhantom && !isWraith) {
L3299:         continue
L3300:       }
L3301: 
L3302:       const dist = Math.hypot(
L3303:         enemy.worldPos.x - this._playerWorldPos.x,
L3304:         enemy.worldPos.z - this._playerWorldPos.z
L3305:       )
L3306:       const visionRange = enemy.config?.visionRange || 9
L3307:       const closeProxRange = isRevenant
L3308:         ? (enemy.config?.closeProximityRange ?? 1.5)
L3309:         : isPhantom
L3310:           ? Math.max(enemy.config?.closeProximityRange || 2.0, (enemy.config?.attackRange || 1.95) + 0.45)
L3311:           : (enemy.config?.closeProximityRange || 1.65)
L3312:       const isActiveCombatThreat =
L3313:         enemy.state === 'chase' || enemy.state === 'attack'
L3314:       const isInvestigateOrSearch =
L3315:         enemy.state === 'investigate' || enemy.state === 'search'
L3316: 
L3317:       // Archetype-specific denial envelopes:
L3318:       // - Revenant: oppressive long-range pursuit lock (18m in combat, visionRange when alerted)
L3319:       // - Phantom: fast close-range hunter denial (~6.8m in active chase/attack, ~4.6m close alerted)
L3320:       //   so distant sound investigations never lock out hiding spots
L3321:       // - Wraith: classic close-proximity / active pursuit denial (~3.55m)
L3322:       const phantomAlertThreshold = Math.max(4.2, closeProxRange * 1.9)
L3323:       const phantomCombatThreshold = Math.max(6.5, closeProxRange * 2.85)
L3324:       const spotThreshold = isRevenant
L3325:         ? isActiveCombatThreat
L3326:           ? Math.max(18.0, visionRange * 1.75)
L3327:           : Math.max(7.5, visionRange)
L3328:         : isPhantom
L3329:           ? isActiveCombatThreat
L3330:             ? phantomCombatThreshold
L3331:             : phantomAlertThreshold
L3332:           : Math.max(3.5, closeProxRange * 2.15)
L3333: 
L3334:       const entryAnchor = targetSpot?.entryAnchor || null
L3335:       const distToEntryAnchor = entryAnchor
L3336:         ? Math.hypot(enemy.worldPos.x - entryAnchor.x, enemy.worldPos.z - entryAnchor.z)
L3337:         : dist
L3338:       const effectiveDist = isEnteringSpot ? Math.min(dist, distToEntryAnchor) : dist
L3339: 
L3340:       const propVisionOpts = targetSpot?.id
L3341:         ? { ignoreOwnerId: targetSpot.id, includeEnemyOnly: true }
L3342:         : { includeEnemyOnly: true }
L3343:       const hasPlayerLOS =
L3344:         dist <= spotThreshold &&
L3345:         hasLineOfSightInMaze(
L3346:           enemy.worldPos.x,
L3347:           enemy.worldPos.z,
L3348:           this._playerWorldPos.x,
L3349:           this._playerWorldPos.z,
L3350:           this._currentMaze
L3351:         ) &&
L3352:         (!(isPhantom || isRevenant) ||
L3353:           !this._currentMaze?.propColliders ||
L3354:           hasUnobstructedPropVisionLineOfSight(
L3355:             enemy.worldPos.x,
L3356:             enemy.worldPos.z,
L3357:             this._playerWorldPos.x,
L3358:             this._playerWorldPos.z,
L3359:             this._currentMaze.propColliders,
L3360:             propVisionOpts
L3361:           ))
L3362:       const hasEntryAnchorLOS = Boolean(
L3363:         isEnteringSpot &&
L3364:           entryAnchor &&
L3365:           distToEntryAnchor <= spotThreshold &&
L3366:           hasLineOfSightInMaze(
L3367:             enemy.worldPos.x,
L3368:             enemy.worldPos.z,
L3369:             entryAnchor.x,
L3370:             entryAnchor.z,
L3371:             this._currentMaze
L3372:           ) &&
L3373:           (!(isPhantom || isRevenant) ||
L3374:             !this._currentMaze?.propColliders ||
L3375:             hasUnobstructedPropVisionLineOfSight(
L3376:               enemy.worldPos.x,
L3377:               enemy.worldPos.z,
L3378:               entryAnchor.x,
L3379:               entryAnchor.z,
L3380:               this._currentMaze.propColliders,
L3381:               propVisionOpts
L3382:             ))
L3383:       )
L3384:       const hasLOS = hasPlayerLOS || hasEntryAnchorLOS
L3385: 
L3386:       const hasRevenantRecentThreatMemory =
L3387:         isRevenant &&
L3388:         ((enemy.awareness || 0) >= 0.45 ||
L3389:           (enemy.loseSightTimer || 0) > 0 ||
L3390:           (enemy._postAttackThreatTimer || 0) > 0 ||
L3391:           (enemy._postExitThreatTimer || 0) > 0)
L3392: 
L3393:       const isRevenantAlertedThreat =
L3394:         isRevenant &&
L3395:         (isInvestigateOrSearch || hasRevenantRecentThreatMemory)
L3396: 
L3397:       const hasPhantomRecentThreatMemory =
L3398:         isPhantom &&
L3399:         ((enemy.awareness || 0) >= 0.5 ||
L3400:           (enemy.loseSightTimer || 0) > 0 ||
L3401:           (enemy._postAttackThreatTimer || 0) > 0 ||
L3402:           (enemy._postExitThreatTimer || 0) > 0)
L3403: 
L3404:       const isPhantomAlertedCloseThreat = Boolean(
L3405:         isPhantom &&
L3406:           effectiveDist <= phantomAlertThreshold &&
L3407:           (hasPhantomRecentThreatMemory ||
L3408:             (isInvestigateOrSearch && effectiveDist <= closeProxRange * 1.35))
L3409:       )
L3410: 
L3411:       const sightTargetPos =
L3412:         !hasPlayerLOS && hasEntryAnchorLOS && entryAnchor
L3413:           ? entryAnchor
L3414:           : this._playerWorldPos
L3415: 
L3416:       const visualPerception =
L3417:         (isRevenant || isPhantom) && hasLOS
L3418:           ? enemy._checkPerception?.({
L3419:               playerWorldPos: sightTargetPos,
L3420:               activeEffects: this._activeEffects,
L3421:               maze: this._currentMaze,
L3422:             })
L3423:           : null
L3424: 
L3425:       const isRevenantClosePlayerMatch = Boolean(
L3426:         hasPlayerLOS &&
L3427:           dist <= closeProxRange &&
L3428:           (!isRevenant ||
L3429:             Math.abs((this._playerWorldPos?.y || 0) - (enemy.worldPos?.y || 0)) < 1.15)
L3430:       )
L3431:       const isRevenantCloseEntryMatch = Boolean(
L3432:         isEnteringSpot &&
L3433:           hasEntryAnchorLOS &&
L3434:           entryAnchor &&
L3435:           distToEntryAnchor <= closeProxRange &&
L3436:           (!isRevenant ||
L3437:             Math.abs((entryAnchor.y || 0) - (enemy.worldPos?.y || 0)) < 1.15)
L3438:       )
L3439:       const isRevenantCloseProximityMatch =
L3440:         isRevenantClosePlayerMatch || isRevenantCloseEntryMatch
L3441: 
L3442:       const isRevenantActiveVisualSpot = Boolean(
L3443:         isRevenant &&
L3444:           hasLOS &&
L3445:           (isRevenantCloseProximityMatch ||
L3446:             ((enemy._hasLiveUpdate || (enemy.awareness || 0) > 0) &&
L3447:               visualPerception?.canSee))
L3448:       )
L3449: 
L3450:       const isPhantomActiveVisualSpot = Boolean(
L3451:         isPhantom &&
L3452:           hasLOS &&
L3453:           (effectiveDist <= closeProxRange ||
L3454:             (effectiveDist <= phantomAlertThreshold &&
L3455:               (enemy._hasLiveUpdate || (enemy.awareness || 0) >= 0.45) &&
L3456:               visualPerception?.canSee))
L3457:       )
L3458: 
L3459:       const isCompromisedSpotThreat = Boolean(
L3460:         (isRevenant || isPhantom || isWraith) &&
L3461:           targetSpot &&
L3462:           ((targetSpot.compromisedCooldownSec || 0) > 0 || targetSpot.compromised) &&
L3463:           hasLOS
L3464:       )
L3465: 
L3466:       const buildDenial = () => {
L3467:         if (isRevenant) {
L3468:           return {
L3469:             reason: 'revenant_spotted',
L3470:             message: REVENANT_HIDING_DENIAL_MESSAGE,
L3471:           }
L3472:         }
L3473:         if (isPhantom) {
L3474:           return {
L3475:             reason: 'phantom_spotted',
L3476:             message: PHANTOM_HIDING_DENIAL_MESSAGE,
L3477:           }
L3478:         }
L3479:         return {
L3480:           reason: 'wraith_spotted',
L3481:           message: WRAITH_HIDING_DENIAL_MESSAGE,
L3482:         }
L3483:       }
L3484: 
L3485:       if (
L3486:         hasLOS &&
L3487:         (isActiveCombatThreat ||
L3488:           isRevenantAlertedThreat ||
L3489:           isRevenantActiveVisualSpot ||
L3490:           isPhantomAlertedCloseThreat ||
L3491:           isPhantomActiveVisualSpot ||
L3492:           isCompromisedSpotThreat)
L3493:       ) {
L3494:         return buildDenial()
L3495:       }
L3496: 
L3497:       if (
L3498:         isEnteringSpot &&
L3499:         ((isRevenant
L3500:           ? isRevenantCloseProximityMatch
L3501:           : isPhantom && hasLOS && effectiveDist <= closeProxRange) ||
L3502:           (hasLOS &&
L3503:             enemy._checkPerception?.({
L3504:               playerWorldPos: sightTargetPos,
L3505:               activeEffects: this._activeEffects,
L3506:               maze: this._currentMaze,
L3507:             })?.canSee))
L3508:       ) {
L3509:         return buildDenial()
L3510:       }
L3511:     }
L3512:     return null
L3513:   }
L3514: 
L3515:   _tryHandleHidingDenial(targetSpot = null, options = {}) {
L3516:     const resolvedSpot =
L3517:       targetSpot && typeof targetSpot === 'object'
L3518:         ? targetSpot.entryAnchor
L3519:           ? targetSpot
L3520:           : this.hidingSpotManager?.getHidingSpot?.(targetSpot.id) || targetSpot
L3521:         : typeof targetSpot === 'string'
L3522:           ? this.hidingSpotManager?.getHidingSpot?.(targetSpot) || null
L3523:           : null
L3524:     const denialInfo = this._getSpottedDenialInfo(resolvedSpot, options)
L3525:     if (!denialInfo) return null
L3526:     const denialResult = {
L3527:       handled: true,
L3528:       action: 'hide_denied',
L3529:       reason: denialInfo.reason,
L3530:       message: denialInfo.message,
L3531:     }
L3532:     const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
L3533:     if (now - this._lastHidingDenialNoticeTime > 1200) {
L3534:       this._lastHidingDenialNoticeTime = now
L3535:       this.audioEngine?.onHidingDenied?.(
L3536:         denialInfo.reason,
L3537:         resolvedSpot?.worldPos || this._playerWorldPos
L3538:       )
L3539:       this._onHidingDenied?.(denialResult)
L3540:     }
L3541:     return denialResult
L3542:   }
L3543: 
L3544:   _notifyEnemiesOnHidingExit(spot = null, { forced = false, exitWorldPos = null } = {}) {
L3545:     if (this.isDisposed || !this.enemyManager || !this._currentMaze) return
L3546:     if ((this._activeEffects?.phantomVeilRemainingMs || 0) > 0) return
L3547:     const pos = exitWorldPos || this._playerWorldPos
L3548:     if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return
L3549:     const exitCell = worldToGrid(pos.x, pos.z, this._currentMaze)
L3550:     const enemies = this.enemyManager.getEnemies?.() || []
L3551:     for (let i = 0; i < enemies.length; i += 1) {
L3552:       const enemy = enemies[i]
L3553:       if (!enemy || enemy.isDisposed) continue
L3554:       const enemyType = enemy.getType?.() || enemy.type
L3555:       const isRevenant = enemyType === ENEMY_TYPES.REVENANT || enemyType === 'revenant'
L3556:       const isPhantom = enemyType === ENEMY_TYPES.PHANTOM || enemyType === 'phantom'
L3557:       if (!isRevenant && !isPhantom) continue
L3558:       if (typeof enemy.onPlayerExitedHiding === 'function') {
L3559:         enemy.onPlayerExitedHiding(pos, exitCell, {
L3560:           forced: Boolean(forced),
L3561:           spot: spot || null,
L3562:         })
L3563:       }
L3564:     }
L3565:   }
L3566: 
L3567:   _getAllHidingControllers() {
L3568:     return [
L3569:       this.metalCupboardController,
L3570:       this.elevatedPlatformController,
L3571:       this.pipeCrawlspaceController,
L3572:       this.machineryController,
L3573:       this.wallAlcoveController,
L3574:       this.heavyCurtainsController,
L3575:       this.floorHatchController,
L3576:       this.storageShelvesController,
L3577:     ]
L3578:   }
L3579: 
L3580:   _abortAnyEnteringHidingController(reason = 'revenant_spotted_mid_entry') {
L3581:     const controllers = this._getAllHidingControllers()
L3582:     let aborted = false
L3583:     for (let i = 0; i < controllers.length; i += 1) {
L3584:       const ctrl = controllers[i]
L3585:       if (ctrl?.isEntering?.()) {
L3586:         ctrl.cancel({
L3587:           immediate: true,
L3588:           reason,
L3589:           placeAtEntry: true,
L3590:         })
L3591:         aborted = true
L3592:       }
L3593:     }
L3594:     if (aborted) {
L3595:       this._syncHidingSpotColliders()
L3596:       this._notifyStealthChange(true)
L3597:     }
L3598:     return aborted
L3599:   }
L3600: 
L3601:   _enforceMidEntryRevenantThreatCancellation() {
L3602:     if (this.isDisposed || this.isGameOver || this.hasWon) return false
L3603:     const controllers = this._getAllHidingControllers()
L3604:     for (let i = 0; i < controllers.length; i += 1) {
L3605:       const ctrl = controllers[i]
L3606:       if (!ctrl?.isEntering?.()) continue
L3607:       const spot = ctrl.activeSpot || ctrl.getActiveSpot?.() || null
L3608:       const denial = this._tryHandleHidingDenial(spot, { midEntry: true })
L3609:       if (denial) {
L3610:         const cancelReason =
L3611:           denial.reason === 'phantom_spotted'
L3612:             ? 'phantom_spotted_mid_entry'
L3613:             : 'revenant_spotted_mid_entry'
L3614:         ctrl.cancel({
L3615:           immediate: true,
L3616:           reason: cancelReason,
L3617:           placeAtEntry: true,
L3618:         })
L3619:         this._syncHidingSpotColliders()
L3620:         this._notifyEnemiesOnHidingExit(spot, {
L3621:           forced: true,
L3622:           exitWorldPos: this._playerWorldPos,
L3623:         })
L3624:         this._notifyStealthChange(true)
L3625:         return true
L3626:       }
L3627:     }
L3628:     return false
L3629:   }
L3630: 
L3631:   isPlayerInActiveHidingController() {
L3632:     return Boolean(
L3633:       this.metalCupboardController?.isActive?.() ||
L3634:         this.elevatedPlatformController?.isActive?.() ||
L3635:         this.pipeCrawlspaceController?.isActive?.() ||
```

## _wasPlayerSpottedEnteringHiding Check in MazeSceneEngine
- **Original Source**: `src/game/three/MazeSceneEngine.js`
- **Reference Copy**: `reference/web-enemies/integration/MazeSceneEngine.js`
- **Line Span**: `L4249-L4323`
- **Notes**: Evaluates whether any active enemy witnesses player hiding entry.

```javascript
L4249: 
L4250:   _wasPlayerSpottedEnteringHiding(targetSpot = null) {
L4251:     if ((this._activeEffects?.phantomVeilRemainingMs || 0) > 0) {
L4252:       return false
L4253:     }
L4254:     if (this._getSpottedDenialInfo(targetSpot)) {
L4255:       return true
L4256:     }
L4257:     if (!this.enemyManager || !this._currentMaze || !this._playerWorldPos) {
L4258:       return false
L4259:     }
L4260:     const propVisionOpts = targetSpot?.id
L4261:       ? { ignoreOwnerId: targetSpot.id, includeEnemyOnly: true }
L4262:       : { includeEnemyOnly: true }
L4263:     const enemies = this.enemyManager.getEnemies?.() || []
L4264:     for (let i = 0; i < enemies.length; i += 1) {
L4265:       const enemy = enemies[i]
L4266:       if (!enemy || enemy.isDisposed) continue
L4267:       if (
L4268:         enemy.isStunned ||
L4269:         (enemy.stunTimer || 0) > 0 ||
L4270:         enemy.state === ENEMY_STATES.INCAPACITATED ||
L4271:         enemy.isIncapacitated?.()
L4272:       ) {
L4273:         continue
L4274:       }
L4275:       const enemyType = enemy.getType?.() || enemy.type
L4276:       const isRevenant = enemyType === ENEMY_TYPES.REVENANT || enemyType === 'revenant'
L4277:       const isPhantom = enemyType === ENEMY_TYPES.PHANTOM || enemyType === 'phantom'
L4278:       if (enemy.state === 'chase' || enemy.state === 'attack') {
L4279:         const dist = Math.hypot(
L4280:           enemy.worldPos.x - this._playerWorldPos.x,
L4281:           enemy.worldPos.z - this._playerWorldPos.z
L4282:         )
L4283:         const visionRange = enemy.config?.visionRange || 9
L4284:         const withinVertical =
L4285:           !isRevenant ||
L4286:           Math.abs((this._playerWorldPos.y || 0) - (enemy.worldPos?.y || 0)) < 1.15
L4287:         if (
L4288:           withinVertical &&
L4289:           dist <= visionRange &&
L4290:           hasLineOfSightInMaze(
L4291:             enemy.worldPos.x,
L4292:             enemy.worldPos.z,
L4293:             this._playerWorldPos.x,
L4294:             this._playerWorldPos.z,
L4295:             this._currentMaze
L4296:           ) &&
L4297:           (!(isPhantom || isRevenant) ||
L4298:             !this._currentMaze?.propColliders ||
L4299:             hasUnobstructedPropVisionLineOfSight(
L4300:               enemy.worldPos.x,
L4301:               enemy.worldPos.z,
L4302:               this._playerWorldPos.x,
L4303:               this._playerWorldPos.z,
L4304:               this._currentMaze.propColliders,
L4305:               propVisionOpts
L4306:             ))
L4307:         ) {
L4308:           return true
L4309:         }
L4310:       }
L4311:       if (
L4312:         enemy._checkPerception?.({
L4313:           playerWorldPos: this._playerWorldPos,
L4314:           activeEffects: this._activeEffects,
L4315:           maze: this._currentMaze,
L4316:         })?.canSee
L4317:       ) {
L4318:         return true
L4319:       }
L4320:     }
L4321:     return false
L4322:   }
L4323: 
```
