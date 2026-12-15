# Hiding Spot State Transitions

## 1. Hiding Spot Logical Occupancy & Exposure State Machine (`HidingSpotAgent` + `HidingSpotManager`)

```mermaid
stateDiagram-v2
    [*] --> Idle : Spot Constructed

    Idle --> Denied : interact() & _getSpottedDenialInfo() rejects
    Denied --> Idle : Threat clears / Toast expires (2.6s)

    Idle --> Entering : Controller.tryStartEnter(spot) allowed
    Entering --> Idle : Aborted mid-entry (Revenant/Phantom attack or threat)
    Entering --> Occupied_Safe : agent.enter({ spottedEntering })

    state Occupied {
        Occupied_Safe --> Warning_Timer : timeHiddenSec / maxDurationSec >= warningRatio
        Occupied_Safe --> Warning_Flashlight : flashlightActive == true
        Warning_Flashlight --> Occupied_Safe : flashlight OFF & exposure cools (-0.25/s)
        Warning_Flashlight --> Compromised : exposure >= 1.0
        Warning_Timer --> Compromised : spottedEntering || exposure >= 1.0
    }

    Occupied --> VoluntaryExit : Right-Click -> controller.tryStartExit()
    Occupied --> ForcedEject : timeHiddenSec >= maxDurationSec

    VoluntaryExit --> Cooldown : exit({ forced:false, cooldownSec: 0.35..0.4 })
    ForcedEject --> Cooldown : exit({ forced:true, cooldownSec: 1.1 })
    Cooldown --> Idle : reenterCooldownSec == 0 (compromisedCooldownSec: 2.5s / 3.5s)
```

## 2. Dynamic OBB Collider Mode Transitions (`HidingSpotAgent.getColliderSpecs()` + `propCollision.js`)

| Archetype Group | Empty / Idle | Mid-Entry Transition | Concealed (Occupied) | Exiting | LOS Blocking (`propCollision.js`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Solid Ground (`metal_cupboard`, `machinery_hiding`, `storage_shelves`)** | `enabled: true`<br/>`enemyOnly: false` (blocks player + enemy) | `enabled: true`<br/>`enemyOnly: true` (player passes in, enemy still blocked) | `enabled: true`<br/>`enemyOnly: true` | `enabled: true`<br/>`enemyOnly: true` -> restored `false` | Blocks tall enemy vision LOS (`isOpenOrLowVisionProp = false`) |
| **Low Pipe Crawlspace (`pipe_crawlspace`)** | `enabled: true`<br/>`enemyOnly: false` | `enabled: true`<br/>`enemyOnly: true` | `enabled: true`<br/>`enemyOnly: true` | `enabled: true`<br/>`enemyOnly: true` -> `false` | Excluded from tall LOS block (`OPEN_OR_LOW_VISION_PROP_TYPES`) |
| **Elevated Platform (`elevated_platform`)** | `enabled: true`<br/>`enemyOnly: false` | `enabled: false` (collider suppressed) | `enabled: false` | `enabled: false` -> `true` | Excluded from tall LOS block (`OPEN_OR_LOW_VISION_PROP_TYPES`) |
| **Open / Flush (`wall_alcove`, `heavy_industrial_curtains`, `floor_hatch`)** | No OBB registered (`blocksWhenEmpty: false`) | No OBB registered | No OBB registered | No OBB registered | Does not block enemy LOS (`hasLineOfSightInMaze` checks maze walls) |

## 3. Dedicated Controller Animation Phases (All 8 Archetypes)

```text
[1] MetalCupboardHidingController (metal_cupboard)
    IDLE -> ENTERING_OPEN (unlatch/pull handle) -> ENTERING_STEP_IN (twist & crouch)
         -> ENTERING_CLOSE (pull door shut inside) -> CONCEALED
         -> EXITING_OPEN / EJECT_SHOVE -> EXITING_STEP_OUT -> EXITING_CLOSE -> IDLE

[2] ElevatedPlatformHidingController (elevated_platform)
    IDLE -> ENTERING_APPROACH -> ENTERING_JUMP_GRAB (2-link IK hand lock onto y=1.86m bar)
         -> ENTERING_PULL_UP -> ENTERING_MANTLE (y=1.88m deck) -> CONCEALED
         -> EXITING_DROP / EJECT_DROP -> EXITING_LAND (y=0.0m) -> IDLE

[3] PipeCrawlspaceHidingController (pipe_crawlspace)
    IDLE -> ENTERING_APPROACH -> ENTERING_PART_CURTAIN (right-arm sweep)
         -> ENTERING_CRAWL (low pipe clearance z=-0.175m) -> CONCEALED (curtain drops to 0)
         -> EXITING_PART / EXITING_CRAWL -> EXITING_STAND -> IDLE

[4] MachineryHidingController (machinery_hiding)
    IDLE -> ENTERING_APPROACH -> ENTERING_UNLATCH (cam-latch rotate + door swing)
         -> ENTERING_STEP_IN (duck below 1.58m lintel, offset x=+0.38m)
         -> ENTERING_CLOSE (interior D-handle) -> CONCEALED
         -> EXITING_OPEN / EJECT_VENT -> EXITING_STEP_OUT -> EXITING_CLOSE -> IDLE

[5] WallAlcoveHidingController (wall_alcove)
    IDLE -> ENTERING_STEP_IN -> ENTERING_TURN_PRESS (face outward, shallow press crouch) -> CONCEALED
         -> EXITING_STEP_OUT -> IDLE

[6] HeavyCurtainsHidingController (heavy_industrial_curtains)
    IDLE -> ENTERING_APPROACH -> ENTERING_PART (bilateral left+right drape sweep)
         -> ENTERING_STEP_IN -> ENTERING_SETTLE (curtain swing damping) -> CONCEALED
         -> EXITING_PART -> EXITING_STEP_OUT -> IDLE

[7] FloorHatchHidingController (floor_hatch)
    IDLE -> ENTERING_APPROACH -> ENTERING_OPEN_LID -> ENTERING_CLIMB_DOWN (5-rung ladder to y=-1.24m)
         -> ENTERING_CLOSE_LID (1P peep slit 0.18 / 3P cutaway lid 0.28 opacity) -> CONCEALED
         -> EXITING_OPEN_LID / EJECT_SLAM -> EXITING_CLIMB_UP -> EXITING_CLOSE_LID -> IDLE

[8] StorageShelvesHidingController (storage_shelves)
    IDLE -> ENTERING_APPROACH -> ENTERING_LIFT_TARP -> ENTERING_SLIP_IN (shoulder angle under 1.355m deck)
         -> ENTERING_SETTLE (tarp drops behind player) -> CONCEALED
         -> EXITING_PART_TARP -> EXITING_STEP_OUT -> IDLE
```
