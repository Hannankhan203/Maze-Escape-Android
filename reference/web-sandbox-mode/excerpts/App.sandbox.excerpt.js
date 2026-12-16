// === src/App.jsx : lines 225-275 (Sandbox config loader & dev-brightness gating) ===
225:     lastConfirmedAutosave: null,
226:   })
227:   const [developerAccess, setDeveloperAccess] = useState(() => isDeveloperAccessEnabled())
228:   const [initialStartView, setInitialStartView] = useState(() =>
229:     isSandboxViewRequested() ? 'dev-sandbox' : 'menu'
230:   )
231:   const [sandboxConfig, setSandboxConfig] = useState(null)
232:   const sandboxConfigModuleRef = useRef(null)
233:   const loadSandboxConfigModule = useCallback(async () => {
234:     if (sandboxConfigModuleRef.current) {
235:       return sandboxConfigModuleRef.current
236:     }
237:     const mod = await import('./game/sandbox/sandboxConfig.js')
238:     sandboxConfigModuleRef.current = mod
239:     return mod
240:   }, [])
241: 
242:   useEffect(() => {
243:     if (!developerAccess) {
244:       return undefined
245:     }
246:     let cancelled = false
247:     void loadSandboxConfigModule().then((mod) => {
248:       if (cancelled) return
249:       setSandboxConfig((prev) => prev || mod.loadSandboxConfig())
250:     })
251:     return () => {
252:       cancelled = true
253:     }
254:   }, [developerAccess, loadSandboxConfigModule])
255:   const [manualEditorRequest, setManualEditorRequest] = useState({
256:     open: false,
257:     focusCoord: null,
258:     seed: null,
259:   })
260: 
261:   const [isPauseOpen, setIsPauseOpen] = useState(false)
262:   const [isSettingsOpen, setIsSettingsOpen] = useState(false)
263:   const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState(false)
264:   const [devBrightnessOverride, setDevBrightnessOverride] = useState(false)
265:   const [viewportError, setViewportError] = useState(null)
266: 
267:   const canUseDevBrightness = Boolean(
268:     developerAccess && state.isSandbox && !isProductionEnvironment()
269:   )
270:   const activeDevBrightness = Boolean(canUseDevBrightness && devBrightnessOverride)
271:   const handleToggleDevBrightness = useCallback(() => {
272:     setDevBrightnessOverride((prev) => (canUseDevBrightness ? !prev : false))
273:   }, [canUseDevBrightness])
274:   const [victorySummary, setVictorySummary] = useState(null)
275:   const [pendingVictoryActionRunId, setPendingVictoryActionRunId] = useState(null)

// === src/App.jsx : lines 1325-1615 (resetGameplaySessionToStart & Sandbox start/restart/return/manual-editor callbacks) ===
1325:   }, [cancelActiveLevelTransition, clearArrivalSafetyTimeout, getAutosaveController])
1326: 
1327:   const resetGameplaySessionToStart = useCallback(
1328:     (
1329:       current,
1330:       { startView = 'menu', syncSandboxUrl = false, sandboxUrlOpen = false } = {}
1331:     ) => {
1332:       if (current?.runId !== undefined) {
1333:         completedActionRunIdRef.current = current.runId
1334:       }
1335:       cancelActiveLevelTransition()
1336:       clearArrivalSafetyTimeout()
1337:       viewportEngineRef.current?.cancelSpawnSequence?.({ forceNotify: false })
1338:       arrivalEntryPathRef.current = null
1339:       setArrivalEntryPath(null)
1340:       if (arrivalStateRef.current.active) {
1341:         updateArrivalState((prev) => cancelArrivalSequenceState(prev))
1342:       }
1343:       setPendingVictoryActionRunId(null)
1344:       setVictorySummary(null)
1345:       pauseAmbienceRef.current?.stopImmediate()
1346:       setIsPauseOpen(false)
1347:       setIsSettingsOpen(false)
1348:       setIsDiagnosticsOpen(false)
1349:       setDevBrightnessOverride(false)
1350:       setIsExtractionActive(false)
1351:       setIsSpawnIntroActive(false)
1352:       setSpawnIntroStage('IDLE')
1353:       setViewportError(null)
1354:       setIsMazeReady(false)
1355:       setInitialStartView(startView)
1356:       if (syncSandboxUrl) {
1357:         syncSandboxUrlParam(sandboxUrlOpen)
1358:       }
1359:       pendingLevelAutosaveRef.current = null
1360:       savedBaselineRef.current = null
1361:       setRestoredRunInitialElapsedMs(0)
1362:       setIsRestoredSession(false)
1363:       getAutosaveController().markSessionBoundary()
1364:       gameLaunchStateRef.current = 'start'
1365:       setGameLaunchState('start')
1366:       dispatch(createNewGameAction(current))
1367:     },
1368:     [
1369:       cancelActiveLevelTransition,
1370:       clearArrivalSafetyTimeout,
1371:       updateArrivalState,
1372:       getAutosaveController,
1373:     ]
1374:   )
1375: 
1376:   const handleReturnToMainMenu = useCallback(() => {
1377:     const current = latestStateRef.current
1378:     const isTransitionRunning =
1379:       levelTransitionRef.current.active || arrivalLockedRef.current
1380:     if (
1381:       !isTransitionRunning &&
1382:       current?.hasWon &&
1383:       completedActionRunIdRef.current === current.runId
1384:     ) {
1385:       return
1386:     }
1387:     resetGameplaySessionToStart(current, {
1388:       startView: 'menu',
1389:       syncSandboxUrl: true,
1390:       sandboxUrlOpen: false,
1391:     })
1392:   }, [resetGameplaySessionToStart])
1393: 
1394:   const handleSandboxConfigChange = useCallback(
1395:     (nextConfig) => {
1396:       const mod = sandboxConfigModuleRef.current
1397:       if (mod) {
1398:         const saved = mod.saveSandboxConfig(nextConfig)
1399:         setSandboxConfig(saved.config)
1400:         return
1401:       }
1402:       setSandboxConfig(nextConfig)
1403:       void loadSandboxConfigModule().then((loadedMod) => {
1404:         loadedMod.saveSandboxConfig(nextConfig)
1405:       })
1406:     },
1407:     [loadSandboxConfigModule]
1408:   )
1409: 
1410:   const handleResetSandboxConfig = useCallback(() => {
1411:     const mod = sandboxConfigModuleRef.current
1412:     if (mod) {
1413:       const reset = mod.resetPersistedSandboxConfig()
1414:       setSandboxConfig(reset.config)
1415:       return
1416:     }
1417:     void loadSandboxConfigModule().then((loadedMod) => {
1418:       const reset = loadedMod.resetPersistedSandboxConfig()
1419:       setSandboxConfig(reset.config)
1420:     })
1421:   }, [loadSandboxConfigModule])
1422: 
1423:   const handleSandboxViewChange = useCallback((isOpen) => {
1424:     setInitialStartView(isOpen ? 'dev-sandbox' : 'menu')
1425:     syncSandboxUrlParam(isOpen)
1426:   }, [])
1427: 
1428:   const handleStartSandboxTest = useCallback(
1429:     (overrideConfig = null) => {
1430:       if (!developerAccess) return
1431:       if (!hasInjectedAudioContext) {
1432:         unlockSharedAudioContextSync()
1433:       }
1434:       const current = latestStateRef.current
1435:       cancelActiveLevelTransition()
1436:       clearArrivalSafetyTimeout()
1437:       arrivalEntryPathRef.current = ARRIVAL_ENTRY_PATHS.FRESH_GAME
1438:       setArrivalEntryPath(ARRIVAL_ENTRY_PATHS.FRESH_GAME)
1439:       setIsSettingsOpen(false)
1440:       setIsPauseOpen(false)
1441:       setIsDiagnosticsOpen(false)
1442:       setDevBrightnessOverride(false)
1443:       setVictorySummary(null)
1444:       setPendingVictoryActionRunId(null)
1445:       setIsExtractionActive(false)
1446:       setIsSpawnIntroActive(false)
1447:       setSpawnIntroStage('IDLE')
1448:       setViewportError(null)
1449:       pendingLevelAutosaveRef.current = null
1450:       savedBaselineRef.current = null
1451:       setRestoredRunInitialElapsedMs(0)
1452:       setIsRestoredSession(false)
1453:       getAutosaveController().markSessionBoundary()
1454: 
1455:       const rawTargetConfig = overrideConfig || sandboxConfig
1456:       const mod = sandboxConfigModuleRef.current
1457:       const savedConfig = mod
1458:         ? mod.saveSandboxConfig(rawTargetConfig).config
1459:         : rawTargetConfig
1460:       if (!mod) {
1461:         void loadSandboxConfigModule().then((loadedMod) => {
1462:           loadedMod.saveSandboxConfig(rawTargetConfig)
1463:         })
1464:       }
1465:       setSandboxConfig(savedConfig)
1466:       setManualEditorRequest({ open: false, focusCoord: null, seed: null })
1467:       setInitialStartView('dev-sandbox')
1468:       syncSandboxUrlParam(true)
1469: 
1470:       dispatch(
1471:         createStartSandboxAction(savedConfig, {
1472:           previousBaseSeed: current?.baseSeed ?? current?.seed,
1473:         })
1474:       )
1475:       gameLaunchStateRef.current = 'transitioning'
1476:       setGameLaunchState('transitioning')
1477:       setIsMazeReady(false)
1478:     },
1479:     [
1480:       developerAccess,
1481:       hasInjectedAudioContext,
1482:       sandboxConfig,
1483:       loadSandboxConfigModule,
1484:       cancelActiveLevelTransition,
1485:       clearArrivalSafetyTimeout,
1486:       getAutosaveController,
1487:     ]
1488:   )
1489: 
1490:   const handleRestartSandboxSameSeed = useCallback(() => {
1491:     const current = latestStateRef.current
1492:     if (!developerAccess || !current?.isSandbox) return
1493:     cancelActiveLevelTransition()
1494:     clearArrivalSafetyTimeout()
1495:     arrivalEntryPathRef.current = ARRIVAL_ENTRY_PATHS.REPLAY_LEVEL
1496:     setArrivalEntryPath(ARRIVAL_ENTRY_PATHS.REPLAY_LEVEL)
1497:     setVictorySummary(null)
1498:     setPendingVictoryActionRunId(null)
1499:     pauseAmbienceRef.current?.stopImmediate()
1500:     setIsPauseOpen(false)
1501:     setIsSettingsOpen(false)
1502:     setIsDiagnosticsOpen(false)
1503:     setIsExtractionActive(false)
1504:     setIsSpawnIntroActive(false)
1505:     setSpawnIntroStage('IDLE')
1506:     setViewportError(null)
1507:     pendingLevelAutosaveRef.current = null
1508:     savedBaselineRef.current = null
1509:     setRestoredRunInitialElapsedMs(0)
1510:     setIsRestoredSession(false)
1511:     getAutosaveController().markSessionBoundary()
1512:     dispatch(createReplayLevelAction(current))
1513:   }, [
1514:     developerAccess,
1515:     cancelActiveLevelTransition,
1516:     clearArrivalSafetyTimeout,
1517:     getAutosaveController,
1518:   ])
1519: 
1520:   const handleRestartSandboxNewSeed = useCallback(() => {
1521:     const current = latestStateRef.current
1522:     if (!developerAccess || !current?.isSandbox) return
1523:     cancelActiveLevelTransition()
1524:     clearArrivalSafetyTimeout()
1525:     arrivalEntryPathRef.current = ARRIVAL_ENTRY_PATHS.FRESH_GAME
1526:     setArrivalEntryPath(ARRIVAL_ENTRY_PATHS.FRESH_GAME)
1527:     setVictorySummary(null)
1528:     setPendingVictoryActionRunId(null)
1529:     pauseAmbienceRef.current?.stopImmediate()
1530:     setIsPauseOpen(false)
1531:     setIsSettingsOpen(false)
1532:     setIsDiagnosticsOpen(false)
1533:     setDevBrightnessOverride(false)
1534:     setIsExtractionActive(false)
1535:     setIsSpawnIntroActive(false)
1536:     setSpawnIntroStage('IDLE')
1537:     setViewportError(null)
1538:     pendingLevelAutosaveRef.current = null
1539:     savedBaselineRef.current = null
1540:     setRestoredRunInitialElapsedMs(0)
1541:     setIsRestoredSession(false)
1542:     getAutosaveController().markSessionBoundary()
1543: 
1544:     const freshSeed = generateFreshBaseSeed(current?.baseSeed ?? current?.seed)
1545:     let nextConfig = current?.sandboxConfig || sandboxConfig
1546:     if (nextConfig?.seed !== null && nextConfig?.seed !== undefined) {
1547:       const mod = sandboxConfigModuleRef.current
1548:       if (mod) {
1549:         const seeded = mod.setSandboxSeed(nextConfig, freshSeed)
1550:         nextConfig = mod.saveSandboxConfig(seeded.config).config
1551:         setSandboxConfig(nextConfig)
1552:       } else {
1553:         nextConfig = { ...nextConfig, seed: freshSeed }
1554:         setSandboxConfig(nextConfig)
1555:         void loadSandboxConfigModule().then((loadedMod) => {
1556:           const seeded = loadedMod.setSandboxSeed(nextConfig, freshSeed)
1557:           loadedMod.saveSandboxConfig(seeded.config)
1558:         })
1559:       }
1560:     }
1561: 
1562:     dispatch(
1563:       createStartSandboxAction(nextConfig, {
1564:         baseSeed: freshSeed,
1565:         previousBaseSeed: current?.baseSeed ?? current?.seed,
1566:       })
1567:     )
1568:     gameLaunchStateRef.current = 'transitioning'
1569:     setGameLaunchState('transitioning')
1570:     setIsMazeReady(Boolean(viewportEngineRef.current))
1571:   }, [
1572:     developerAccess,
1573:     sandboxConfig,
1574:     loadSandboxConfigModule,
1575:     cancelActiveLevelTransition,
1576:     clearArrivalSafetyTimeout,
1577:     getAutosaveController,
1578:   ])
1579: 
1580:   const handleReturnToSandboxConfig = useCallback(() => {
1581:     const current = latestStateRef.current
1582:     resetGameplaySessionToStart(current, {
1583:       startView: developerAccess ? 'dev-sandbox' : 'menu',
1584:       syncSandboxUrl: developerAccess,
1585:       sandboxUrlOpen: true,
1586:     })
1587:   }, [developerAccess, resetGameplaySessionToStart])
1588: 
1589:   const handleOpenManualEditorFromSandbox = useCallback(
1590:     (focusCoord = null) => {
1591:       if (!developerAccess) return
1592:       const current = latestStateRef.current
1593:       const activeBaseSeed =
1594:         current?.baseSeed ??
1595:         current?.maze?.baseSeed ??
1596:         current?.seed ??
1597:         current?.sandboxConfig?.seed ??
1598:         null
1599:       setManualEditorRequest({
1600:         open: true,
1601:         focusCoord: focusCoord || null,
1602:         seed: Number.isInteger(activeBaseSeed) && activeBaseSeed > 0 ? activeBaseSeed : null,
1603:       })
1604:       handleReturnToSandboxConfig()
1605:     },
1606:     [developerAccess, handleReturnToSandboxConfig]
1607:   )
1608: 
1609:   const handleConsumeManualFocus = useCallback(() => {
1610:     setManualEditorRequest((prev) =>
1611:       prev.open || prev.focusCoord || prev.seed
1612:         ? { open: false, focusCoord: null, seed: null }
1613:         : prev
1614:     )
1615:   }, [])

// === src/App.jsx : lines 2410-2475 (activeSandboxPayload & viewportEngineConfig memoization) ===
2410:     [viewportEngineConfig?.horrorDirector, horrorConfig]
2411:   )
2412: 
2413:   const activeSandboxPayload = useMemo(
2414:     () =>
2415:       state.isSandbox
2416:         ? (state.sandboxPayload ||
2417:             (state.sandboxConfig
2418:               ? { isSandbox: true, mode: 'sandbox', config: state.sandboxConfig }
2419:               : null))
2420:         : null,
2421:     [state.isSandbox, state.sandboxPayload, state.sandboxConfig]
2422:   )
2423: 
2424:   const engineConfig = useMemo(
2425:     () => ({
2426:       ...(viewportEngineConfig || {}),
2427:       skipSpawnSequence:
2428:         viewportEngineConfig?.skipSpawnSequence ??
2429:         (isRestoredSession ||
2430:           (Boolean(initialPlaying) && typeof requestAnimationFrame !== 'function')),
2431:       fov: settings.gameplay.fieldOfView,
2432:       cameraShake: settings.gameplay.cameraShake,
2433:       mouseSensitivity: settings.controls.mouseSensitivity,
2434:       touchLookSensitivity: settings.controls.touchLookSensitivity,
2435:       invertY: settings.controls.invertY,
2436:       touchControls: settings.controls.touchControls,
2437:       touchHaptics: settings.controls.touchHaptics,
2438:       keyBindings: settings.controls.keyBindings,
2439:       wayfinderGuide: settings.gameplay.wayfinderGuide,
2440:       graphics: settings.graphics,
2441:       camera: cameraConfig,
2442:       audio: audioConfig,
2443:       horrorDirector: horrorDirectorConfig,
2444:       sandbox: viewportEngineConfig?.sandbox ?? activeSandboxPayload,
2445:     }),
2446:     [
2447:       initialPlaying,
2448:       isRestoredSession,
2449:       viewportEngineConfig,
2450:       settings.gameplay.fieldOfView,
2451:       settings.gameplay.cameraShake,
2452:       settings.gameplay.wayfinderGuide,
2453:       settings.controls.mouseSensitivity,
2454:       settings.controls.touchLookSensitivity,
2455:       settings.controls.invertY,
2456:       settings.controls.touchControls,
2457:       settings.controls.touchHaptics,
2458:       settings.controls.keyBindings,
2459:       settings.graphics,
2460:       cameraConfig,
2461:       audioConfig,
2462:       horrorDirectorConfig,
2463:       activeSandboxPayload,
2464:     ]
2465:   )
2466: 
2467:   const modalAudioSettings = useMemo(
2468:     () => ({
2469:       masterVolume: Math.round(settings.audio.master * 100),
2470:       ambienceVolume: Math.round(settings.audio.ambience * 100),
2471:       effectsVolume: Math.round(settings.audio.effects * 100),
2472:       musicVolume: Math.round(settings.audio.music * 100),
2473:       muted: settings.audio.muted,
2474:       spatialAudio: settings.audio.spatialAudio,
2475:       footstepEchoes: settings.audio.footstepEchoes,

// === src/App.jsx : lines 2680-2750 (MazeViewport3D & StartScreen sandbox props) ===
2680:                     isLevelTransitioning={isLevelTransitionActive}
2681:                     levelTransitionPhase={levelTransition.phase}
2682:                     levelTransitionMeta={levelTransitionMeta}
2683:                     onLevelSceneReady={handleLevelSceneReady}
2684:                     isArrivalActive={isArrivalLocked}
2685:                     arrivalPhase={resolvedArrivalPhase}
2686:                     arrivalEntryPath={resolvedArrivalEntryPath}
2687:                     arrivalDoorProgress={resolvedArrivalDoorProgress}
2688:                     reducedMotion={Boolean(horrorConfig.reducedMotion)}
2689:                     sandboxConfig={state.isSandbox ? (state.sandboxConfig || sandboxConfig) : null}
2690:                     canUseDevBrightness={canUseDevBrightness}
2691:                     devBrightnessOverride={activeDevBrightness}
2692:                     onToggleDevBrightness={
2693:                       canUseDevBrightness ? handleToggleDevBrightness : null
2694:                     }
2695:                     onDiagnosticsOpenChange={
2696:                       state.isSandbox ? setIsDiagnosticsOpen : null
2697:                     }
2698:                     onRestartSameSeed={
2699:                       developerAccess && state.isSandbox ? handleRestartSandboxSameSeed : null
2700:                     }
2701:                     onRestartNewSeed={
2702:                       developerAccess && state.isSandbox ? handleRestartSandboxNewSeed : null
2703:                     }
2704:                     onOpenManualEditor={
2705:                       developerAccess && state.isSandbox ? handleOpenManualEditorFromSandbox : null
2706:                     }
2707:                     onReturnToSandbox={
2708:                       developerAccess && state.isSandbox ? handleReturnToSandboxConfig : null
2709:                     }
2710:                     topRightSlot={
2711:                       !state.isSandbox ? (
2712:                         <AutosaveStatusIndicator statusState={autosaveStatus} />
2713:                       ) : null
2714:                     }
2715:                   />
2716:                 </Suspense>
2717:               </LazyChunkBoundary>
2718:             )}
2719:             {viewportError && !state.isSandbox ? (
2720:               <AutosaveStatusIndicator statusState={autosaveStatus} />
2721:             ) : null}
2722:           </div>
2723:         ) : (
2724:           <StartScreen
2725:             key={initialStartView}
2726:             onStartGame={handleStartGame}
2727:             onRestoreCloudSave={handleRestoreCloudSave}
2728:             audioSettings={modalAudioSettings}
2729:             onAudioSettingChange={handleAudioSettingChange}
2730:             controlSettings={modalControlSettings}
2731:             onControlSettingChange={handleControlSettingChange}
2732:             graphicsSettings={settings.graphics}
2733:             onGraphicsSettingChange={handleGraphicsSettingChange}
2734:             gameplaySettings={modalGameplaySettings}
2735:             onGameplaySettingChange={handleGameplaySettingChange}
2736:             onRestoreDefaults={handleRestoreDefaults}
2737:             initialView={initialStartView}
2738:             developerAccess={developerAccess}
2739:             onDeveloperUnlocked={() => setDeveloperAccess(true)}
2740:             sandboxConfig={sandboxConfig}
2741:             onSandboxConfigChange={handleSandboxConfigChange}
2742:             onResetSandboxConfig={handleResetSandboxConfig}
2743:             onStartSandboxTest={handleStartSandboxTest}
2744:             onSandboxViewChange={handleSandboxViewChange}
2745:             initialShowManualEditor={manualEditorRequest.open}
2746:             initialFocusCoord={manualEditorRequest.focusCoord}
2747:             initialManualPreviewSeed={manualEditorRequest.seed}
2748:             onConsumeManualFocus={handleConsumeManualFocus}
2749:           />
2750:         )}

// === src/App.jsx : lines 2830-2925 (VictoryModal, PauseScreen & Game Over sandbox actions) ===
2830:               inventory={state.inventory}
2831:               activeEffects={state.activeEffects}
2832:               keyBindings={settings.controls.keyBindings}
2833:               onResume={() => {
2834:                 pauseAmbienceRef.current?.stopImmediate()
2835:                 setIsPauseOpen(false)
2836:               }}
2837:               onRestart={handleRestartRun}
2838:               isSandbox={Boolean(state.isSandbox)}
2839:               onRestartNewSeed={
2840:                 developerAccess && state.isSandbox ? handleRestartSandboxNewSeed : null
2841:               }
2842:               onReturnToSandbox={
2843:                 developerAccess && state.isSandbox ? handleReturnToSandboxConfig : null
2844:               }
2845:               onMainMenu={handleReturnToMainMenu}
2846:               getSaveSnapshot={getSaveSnapshot}
2847:               hasUnsavedProgress={hasUnsavedProgress}
2848:               onManualSaveConfirmed={handleManualSaveConfirmed}
2849:               onRestoreCloudSave={handleRestoreCloudSave}
2850:               audioSettings={modalAudioSettings}
2851:               onAudioSettingChange={handleAudioSettingChange}
2852:               controlSettings={modalControlSettings}
2853:               onControlSettingChange={handleControlSettingChange}
2854:               graphicsSettings={settings.graphics}
2855:               onGraphicsSettingChange={handleGraphicsSettingChange}
2856:               gameplaySettings={modalGameplaySettings}
2857:               onGameplaySettingChange={handleGameplaySettingChange}
2858:               onRestoreDefaults={handleRestoreDefaults}
2859:             />
2860:           </Suspense>
2861:         </LazyChunkBoundary>
2862:       ) : null}
2863: 
2864:       <VictoryModal
2865:         isOpen={victoryModalViewModel.isOpen}
2866:         completedLevel={victoryModalViewModel.completedLevel}
2867:         nextLevel={victoryModalViewModel.nextLevel}
2868:         maze={state.maze}
2869:         victorySummary={victoryModalViewModel.victorySummary}
2870:         cumulativeScore={victoryModalViewModel.cumulativeScore}
2871:         formattedTime={victoryModalViewModel.formattedTime}
2872:         shardsCollected={victoryModalViewModel.shardsCollected}
2873:         totalShards={victoryModalViewModel.totalShards}
2874:         isActionPending={isVictoryActionPending}
2875:         onNextLevel={handleNextLevel}
2876:         onReplayLevel={handleReplayCompletedLevel}
2877:         onMainMenu={handleReturnToMainMenu}
2878:         isSandbox={Boolean(state.isSandbox)}
2879:         onReturnToSandbox={
2880:           developerAccess && state.isSandbox ? handleReturnToSandboxConfig : null
2881:         }
2882:       />
2883: 
2884:       <Modal
2885:         isOpen={isPlaying && state.isGameOver && !state.hasWon && !isArrivalLocked}
2886:         onClose={handleRestartRun}
2887:         title="Claimed by the Dark"
2888:         subtitle="Trapped in the abandoned underground facility, you fell to the darkness, hazards, and hostile threats."
2889:         size="md"
2890:         showCloseButton={false}
2891:         closeOnBackdrop={false}
2892:         closeOnEscape={false}
2893:         footer={
2894:           <div className="lv-sandbox-gameover-actions">
2895:             <Button variant="primary" onClick={handleRestartRun}>
2896:               {state.isSandbox ? 'Restart (Same Seed)' : 'Try Again'}
2897:             </Button>
2898:             {developerAccess && state.isSandbox ? (
2899:               <Button
2900:                 variant="secondary"
2901:                 onClick={handleRestartSandboxNewSeed}
2902:                 data-testid="gameover-restart-new-seed-btn"
2903:               >
2904:                 New Seed
2905:               </Button>
2906:             ) : null}
2907:             {developerAccess && state.isSandbox ? (
2908:               <Button
2909:                 variant="secondary"
2910:                 onClick={handleReturnToSandboxConfig}
2911:                 data-testid="gameover-return-sandbox-btn"
2912:               >
2913:                 Return to Sandbox
2914:               </Button>
2915:             ) : null}
2916:             <Button
2917:               variant="ghost"
2918:               onClick={handleReturnToMainMenu}
2919:               data-testid="gameover-main-menu-btn"
2920:             >
2921:               Main Menu
2922:             </Button>
2923:           </div>
2924:         }
2925:       >

