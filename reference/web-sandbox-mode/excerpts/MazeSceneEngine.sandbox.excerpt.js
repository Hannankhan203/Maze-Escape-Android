// === src/game/three/MazeSceneEngine.js : lines 488-510 (Constructor sandbox mode initialization) ===
488:     this.canvasHost = canvasHost
489:     this.config = { ...DEFAULT_CONFIG, ...(config || {}) }
490:     const initialSandbox = this.config?.sandbox
491:     this.isSandboxMode = Boolean(
492:       initialSandbox?.isSandbox || initialSandbox?.enabled
493:     )
494:     this.gameMode = this.isSandboxMode ? 'sandbox' : 'standard'
495:     this.sandboxConfig = initialSandbox?.config || null
496:     this.sandboxSummary = initialSandbox?.summary || null
497:     this.isSoftwareGl =
498:       typeof this.config.isSoftwareGl === 'boolean'
499:         ? this.config.isSoftwareGl
500:         : detectSoftwareWebGL()
501:     this.isLowPerformance =
502:       typeof this.config.lowPerformance === 'boolean'
503:         ? this.config.lowPerformance
504:         : detectLowPerformanceDevice()
505:     this.graphicsConfig = normalizeGraphicsSettings(
506:       this.config.graphics || DEFAULT_GRAPHICS_SETTINGS
507:     )
508:     this.performanceProfile = resolvePerformanceProfile(
509:       this.config,
510:       this.isSoftwareGl,

// === src/game/three/MazeSceneEngine.js : lines 6865-7040 (setDevBrightnessOverride / _applyDevBrightnessState) ===
6865:   }
6866: 
6867:   setDevBrightnessOverride(enabled) {
6868:     if (this.isDisposed) return false
6869:     const allowed = Boolean(this.isSandboxMode && !isProductionEnvironment())
6870:     const nextVal = allowed ? Boolean(enabled) : false
6871:     const prevVal = Boolean(this._devBrightnessOverride)
6872:     if (!nextVal && !prevVal && !this._savedLightingState) {
6873:       return false
6874:     }
6875:     this._devBrightnessOverride = nextVal
6876:     this.horrorDirector?.setLightEffectsSuppressed?.(nextVal)
6877:     this._applyDevBrightnessState()
6878:     if (!nextVal && prevVal && (this._activeEffects?.spiritLanternRemainingMs || 0) > 0) {
6879:       this._syncSpiritLanternLighting(0, { immediate: true })
6880:     }
6881:     this._syncCeilingLights(nextVal ? 1 : null)
6882:     if (this._environment) {
6883:       stepEnvironmentAtmosphere(this._environment, this._elapsedSec, {
6884:         reducedMotion: Boolean(this.horrorDirector?.reducedMotion),
6885:         lightScale: nextVal ? 1 : undefined,
6886:       })
6887:     }
6888:     if (this.isPaused) {
6889:       this.renderFrame()
6890:     }
6891:     return this._devBrightnessOverride
6892:   }
6893: 
6894:   getDevBrightnessOverride() {
6895:     return Boolean(
6896:       this._devBrightnessOverride &&
6897:         this.isSandboxMode &&
6898:         !isProductionEnvironment()
6899:     )
6900:   }
6901: 
6902:   _applyDevBrightnessState() {
6903:     if (this.isDisposed || !this._environment?.lights) return
6904:     const env = this._environment
6905:     const lights = env.lights
6906:     const cfg = env.config || DEFAULT_ENVIRONMENT_CONFIG
6907:     const fog = env.fog
6908: 
6909:     if (this._devBrightnessOverride && this.isSandboxMode && !isProductionEnvironment()) {
6910:       if (!this._savedLightingState) {
6911:         this._savedLightingState = {
6912:           ambientIntensity: lights.ambientLight ? lights.ambientLight.intensity : cfg.ambientIntensity,
6913:           ambientColor: lights.ambientLight ? lights.ambientLight.color.getHex() : cfg.ambientColor,
6914:           hemiIntensity: lights.hemiLight ? lights.hemiLight.intensity : cfg.hemiIntensity,
6915:           hemiSkyColor: lights.hemiLight ? lights.hemiLight.color.getHex() : cfg.hemiSkyColor,
6916:           hemiGroundColor: lights.hemiLight ? lights.hemiLight.groundColor.getHex() : cfg.hemiGroundColor,
6917:           directionalIntensity: lights.directionalLight ? lights.directionalLight.intensity : cfg.directionalIntensity,
6918:           directionalColor: lights.directionalLight ? lights.directionalLight.color.getHex() : cfg.directionalColor,
6919:           fillIntensity: lights.fillLight ? lights.fillLight.intensity : (cfg.fillIntensity ?? 0),
6920:           fillColor: lights.fillLight ? lights.fillLight.color.getHex() : (cfg.fillColor ?? 0x475569),
6921:           fogDensity: fog?.isFogExp2 ? fog.density : (cfg.fogDensity ?? null),
6922:           environmentIntensity: Number.isFinite(this.scene?.environmentIntensity)
6923:             ? this.scene.environmentIntensity
6924:             : 0.13,
6925:           exposure: this.renderer ? this.renderer.toneMappingExposure : this.config.toneMappingExposure,
6926:         }
6927:       }
6928: 
6929:       // Broad neutral utility illumination so corridors, corners, props, enemies, and hiding spots read cleanly without color shift
6930:       if (lights.ambientLight) {
6931:         lights.ambientLight.intensity = 1.72
6932:         lights.ambientLight.color.setHex(0xcbd5e1)
6933:       }
6934: 
6935:       // Balanced sky and ground bounce light to illuminate ceilings, soffits, vertical walls, and floors evenly
6936:       if (lights.hemiLight) {
6937:         lights.hemiLight.intensity = 1.58
6938:         lights.hemiLight.color.setHex(0xdbeafe)
6939:         lights.hemiLight.groundColor.setHex(0x64748b)
6940:       }
6941: 
6942:       // Key and opposite fill directional lights preserve normal definition and visual contrast without harsh blowout
6943:       if (lights.directionalLight) {
6944:         lights.directionalLight.intensity = 1.15
6945:         lights.directionalLight.color.setHex(0xf1f5f9)
6946:       }
6947:       if (lights.fillLight) {
6948:         lights.fillLight.intensity = 0.85
6949:         lights.fillLight.color.setHex(0xcbd5e1)
6950:       }
6951: 
6952:       // Lift IBL environment reflections so metallic machinery, grates, hiding spots, and dark crevices show material detail
6953:       if (this.scene) {
6954:         const baseEnvIntensity = Number.isFinite(this._savedLightingState?.environmentIntensity)
6955:           ? this._savedLightingState.environmentIntensity
6956:           : 0.13
6957:         this.scene.environmentIntensity = Math.max(baseEnvIntensity, 0.62)
6958:       }
6959: 
6960:       // Reduce fog density enough for full-facility visibility and automatic bypass of fog distance culling
6961:       if (fog?.isFogExp2 && Number.isFinite(cfg?.fogDensity)) {
6962:         fog.density = Math.min(cfg.fogDensity * 0.08, 0.00075)
6963:       }
6964: 
6965:       // Gentle exposure bump for inspectability without clipping whites or washing out textures
6966:       if (this.renderer && Number.isFinite(this.config?.toneMappingExposure)) {
6967:         const baseExposure = Number.isFinite(this._savedLightingState?.exposure)
6968:           ? this._savedLightingState.exposure
6969:           : this.config.toneMappingExposure
6970:         this.renderer.toneMappingExposure = Math.max(1.42, baseExposure * 1.14)
6971:       }
6972:     } else {
6973:       // Restore original lighting precisely
6974:       if (this._savedLightingState) {
6975:         const saved = this._savedLightingState
6976:         if (lights.ambientLight) {
6977:           lights.ambientLight.intensity = saved.ambientIntensity
6978:           lights.ambientLight.color.setHex(saved.ambientColor)
6979:         }
6980:         if (lights.hemiLight) {
6981:           lights.hemiLight.intensity = saved.hemiIntensity
6982:           lights.hemiLight.color.setHex(saved.hemiSkyColor)
6983:           lights.hemiLight.groundColor.setHex(saved.hemiGroundColor)
6984:         }
6985:         if (lights.directionalLight) {
6986:           lights.directionalLight.intensity = saved.directionalIntensity
6987:           if (Number.isFinite(saved.directionalColor)) {
6988:             lights.directionalLight.color.setHex(saved.directionalColor)
6989:           }
6990:         }
6991:         if (lights.fillLight) {
6992:           lights.fillLight.intensity = saved.fillIntensity
6993:           if (Number.isFinite(saved.fillColor)) {
6994:             lights.fillLight.color.setHex(saved.fillColor)
6995:           }
6996:         }
6997:         if (fog?.isFogExp2 && Number.isFinite(saved.fogDensity)) {
6998:           fog.density = saved.fogDensity
6999:         }
7000:         if (this.scene && Number.isFinite(saved.environmentIntensity)) {
7001:           this.scene.environmentIntensity = saved.environmentIntensity
7002:         }
7003:         if (this.renderer && Number.isFinite(saved.exposure)) {
7004:           this.renderer.toneMappingExposure = saved.exposure
7005:         }
7006:         this._savedLightingState = null
7007:       } else if (cfg) {
7008:         if (lights.ambientLight) {
7009:           lights.ambientLight.intensity = cfg.ambientIntensity
7010:           lights.ambientLight.color.setHex(cfg.ambientColor)
7011:         }
7012:         if (lights.hemiLight) {
7013:           lights.hemiLight.intensity = cfg.hemiIntensity
7014:           lights.hemiLight.color.setHex(cfg.hemiSkyColor)
7015:           lights.hemiLight.groundColor.setHex(cfg.hemiGroundColor)
7016:         }
7017:         if (lights.directionalLight) {
7018:           lights.directionalLight.intensity = cfg.directionalIntensity
7019:           lights.directionalLight.color.setHex(cfg.directionalColor)
7020:         }
7021:         if (lights.fillLight) {
7022:           lights.fillLight.intensity = cfg.fillIntensity ?? 0
7023:           lights.fillLight.color.setHex(cfg.fillColor ?? 0x475569)
7024:         }
7025:         if (fog?.isFogExp2 && Number.isFinite(cfg.fogDensity)) {
7026:           fog.density = cfg.fogDensity
7027:         }
7028:         if (this.scene) {
7029:           this.scene.environmentIntensity = 0.13
7030:         }
7031:         if (this.renderer && Number.isFinite(this.config?.toneMappingExposure)) {
7032:           this.renderer.toneMappingExposure = this.config.toneMappingExposure
7033:         }
7034:       }
7035:     }
7036:   }
7037: 
7038:   setBattery(nextBattery) {
7039:     if (this.isDisposed) return this.battery
7040:     const raw = Number(nextBattery)

// === src/game/three/MazeSceneEngine.js : lines 10260-10410 (clearMaze & setMaze sandbox mode resolution) ===
10260:     if (this._moveCollisionOptions) {
10261:       this._moveCollisionOptions.propColliders = null
10262:     }
10263:     this._currentMaze = null
10264:     this._environmentalProps = []
10265:     this._hazardDecoys = []
10266:     const cfgSandbox = this.config?.sandbox
10267:     this.isSandboxMode = Boolean(cfgSandbox?.isSandbox || cfgSandbox?.enabled)
10268:     this.gameMode = this.isSandboxMode ? 'sandbox' : 'standard'
10269:     this.sandboxConfig = this.isSandboxMode ? cfgSandbox?.config || null : null
10270:     this.sandboxSummary = this.isSandboxMode ? cfgSandbox?.summary || null : null
10271:     this.collectibleManager?.setMaze(null)
10272:     this.horrorDirector?.setMaze(null)
10273:     this.audioEngine?.setMaze(null)
10274:     this.cameraRig?.setMaze(null)
10275:     if (this._environment && !this.isDisposed && !options?.skipEnvironmentSync) {
10276:       syncEnvironmentToMaze(this._environment, this.scene, null)
10277:       if (!this.isSandboxMode && this._devBrightnessOverride) {
10278:         this.setDevBrightnessOverride(false)
10279:       }
10280:     }
10281:     this._notifyStealthChange(true)
10282:     this.invalidateFlashlightShadow({ resetFirstRender: true })
10283:   }
10284: 
10285:   /**
10286:    * Builds and mounts 3D geometry for `maze`, safely disposing any previously
10287:    * mounted maze meshes without recreating the WebGLRenderer or animation loop.
10288:    */
10289:   setMaze(maze) {
10290:     if (this.isDisposed || !this.scene) {
10291:       return null
10292:     }
10293: 
10294:     if (maze && maze === this._currentMaze && this._mazeGroup) {
10295:       return this._mazeGroup
10296:     }
10297: 
10298:     this.clearMaze({ skipEnvironmentSync: Boolean(maze) })
10299: 
10300:     if (!maze) {
10301:       return null
10302:     }
10303: 
10304:     const nextGroup = buildMazeMeshes(maze, {
10305:       qualityPreset: this.graphicsConfig?.qualityPreset,
10306:       isSoftwareGl: this.isSoftwareGl,
10307:     })
10308:     if (!nextGroup) {
10309:       return null
10310:     }
10311: 
10312:     this._currentMaze = maze
10313:     const mazeIsSandbox = Boolean(maze?.isSandbox || maze?.gameMode === 'sandbox')
10314:     const activeCfgSandbox = this.config?.sandbox
10315:     const cfgIsSandbox = Boolean(
10316:       activeCfgSandbox?.isSandbox || activeCfgSandbox?.enabled
10317:     )
10318:     this.isSandboxMode = mazeIsSandbox || cfgIsSandbox
10319:     this.gameMode = this.isSandboxMode ? 'sandbox' : 'standard'
10320:     this.sandboxConfig = mazeIsSandbox
10321:       ? maze.sandboxConfig || activeCfgSandbox?.config || null
10322:       : cfgIsSandbox
10323:         ? activeCfgSandbox?.config || null
10324:         : null
10325:     this.sandboxSummary = mazeIsSandbox
10326:       ? maze.sandboxSummary || activeCfgSandbox?.summary || null
10327:       : cfgIsSandbox
10328:         ? activeCfgSandbox?.summary || null
10329:         : null
10330:     this._mazeGroup = nextGroup
10331:     this._cullableChunkNodes.length = 0
10332:     nextGroup.traverse?.((node) => {
10333:       if (
10334:         node?.userData?.isSpatialChunk === true &&
10335:         node.userData.chunkBounds &&
10336:         (node.isMesh || node.isInstancedMesh)
10337:       ) {
10338:         this._cullableChunkNodes.push(node)
10339:       }
10340:     })
10341:     const placedProps = Array.isArray(maze?.environmentalProps)
10342:       ? maze.environmentalProps
10343:       : nextGroup.userData?.environmentalPropsGroup?.userData?.placedProps ||
10344:         placeEnvironmentalProps(maze)
10345:     this._environmentalProps = Array.isArray(placedProps) ? placedProps : []
10346:     this._hazardDecoys = Array.isArray(maze?.hazardDecoys?.decoys)
10347:       ? maze.hazardDecoys.decoys
10348:       : []
10349:     const elevatorColliders = getElevatorColliderDescriptors(maze)
10350:     const allColliders =
10351:       elevatorColliders.length > 0
10352:         ? placedProps.concat(elevatorColliders)
10353:         : placedProps
10354:     this._propCollisionIndex = buildPropCollisionIndex(maze, allColliders, {
10355:       allowEmpty: true,
10356:     })
10357:     maze.propColliders = this._propCollisionIndex
10358:     if (this._moveCollisionOptions) {
10359:       this._moveCollisionOptions.propColliders = this._propCollisionIndex
10360:     }
10361:     this._startElevatorGroup =
10362:       nextGroup.userData?.startElevator ||
10363:       nextGroup.getObjectByName?.('maze-marker-start') ||
10364:       null
10365:     if (this._startElevatorGroup?.userData) {
10366:       this._startElevatorGroup.userData.reducedMotion = Boolean(
10367:         this.horrorDirector?.reducedMotion
10368:       )
10369:     }
10370:     this._exitGateGroup = nextGroup.userData?.exitGate || null
10371:     this._elevatorShaftsGroup =
10372:       nextGroup.userData?.elevatorShaftsGroup ||
10373:       nextGroup.getObjectByName?.('maze-elevator-shafts-group') ||
10374:       null
10375:     this._ceilingLightsGroup =
10376:       nextGroup.userData?.ceilingLightsGroup ||
10377:       nextGroup.userData?.ceilingGroup?.userData?.ceilingLightsGroup ||
10378:       nextGroup.getObjectByName?.('maze-ceiling-lights-group') ||
10379:       null
10380:     this._cachedAmbientAnchors = this._extractAmbientAnchors(maze, nextGroup)
10381:     const defaultLocked = Array.isArray(maze.keycards) && maze.keycards.length > 0
10382:     this.setExitLocked(defaultLocked, { animate: false })
10383: 
10384:     this.audioEngine?.setMaze(maze, this._cachedAmbientAnchors)
10385:     this.cameraRig?.setMaze(maze)
10386:     this.scene.add(nextGroup)
10387: 
10388:     if (this._environment) {
10389:       syncEnvironmentToMaze(this._environment, this.scene, maze)
10390:       if (!this.isSandboxMode || isProductionEnvironment()) {
10391:         if (this._devBrightnessOverride) {
10392:           this.setDevBrightnessOverride(false)
10393:         }
10394:       } else if (this._devBrightnessOverride) {
10395:         this.horrorDirector?.setLightEffectsSuppressed?.(true)
10396:         this._applyDevBrightnessState()
10397:       }
10398:     }
10399:     this.horrorDirector?.setMaze(maze)
10400: 
10401:     if (this.collectibleManager) {
10402:       this._collectedAttractedIds.clear()
10403:       this._activeRejectedContactIds.clear()
10404:       this._frameRejectedContactIds.clear()
10405:       this.collectibleManager.setMaze(maze)
10406:       if (maze.collectibles || maze.keycards) {
10407:         this.collectibleManager.syncState({
10408:           maze,
10409:           items: maze.collectibles?.items || [],
10410:           keycards: maze.keycards || [],

// === src/game/three/MazeSceneEngine.js : lines 10565-10605 (setSandboxConfig & getSandboxState) ===
10565:     }
10566:     this._notifyExtractionSequenceChange(true)
10567: 
10568:     return nextGroup
10569:   }
10570: 
10571:   setSandboxConfig(sandboxPayload) {
10572:     const nextEnabled = Boolean(
10573:       sandboxPayload?.isSandbox || sandboxPayload?.enabled
10574:     )
10575:     this.config.sandbox = nextEnabled ? sandboxPayload : null
10576:     this.isSandboxMode =
10577:       nextEnabled ||
10578:       Boolean(
10579:         this._currentMaze?.isSandbox ||
10580:           this._currentMaze?.gameMode === 'sandbox'
10581:       )
10582:     this.gameMode = this.isSandboxMode ? 'sandbox' : 'standard'
10583:     this.sandboxConfig = this.isSandboxMode
10584:       ? sandboxPayload?.config || this._currentMaze?.sandboxConfig || null
10585:       : null
10586:     this.sandboxSummary = this.isSandboxMode
10587:       ? sandboxPayload?.summary || this._currentMaze?.sandboxSummary || null
10588:       : null
10589:     if ((!this.isSandboxMode || isProductionEnvironment()) && this._devBrightnessOverride) {
10590:       this.setDevBrightnessOverride(false)
10591:     }
10592:   }
10593: 
10594:   getSandboxState() {
10595:     return {
10596:       isSandbox: Boolean(this.isSandboxMode),
10597:       gameMode: this.gameMode || (this.isSandboxMode ? 'sandbox' : 'standard'),
10598:       sandboxConfig: this.sandboxConfig || null,
10599:       summary: this.sandboxSummary || null,
10600:     }
10601:   }
10602: 
10603:   getPerformanceProfile() {
10604:     return { ...this.performanceProfile }
10605:   }

