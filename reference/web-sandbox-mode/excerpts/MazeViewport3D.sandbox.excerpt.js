// === src/components/game/MazeViewport3D.jsx : lines 275-355 (isSandboxMode, brightness override state & F1/Shift+D diagnostics hotkey) ===
275:           }
276:         })()))
277: 
278:   const isSandboxMode = Boolean(
279:     maze?.isSandbox ||
280:       maze?.gameMode === 'sandbox' ||
281:       engineConfig?.sandbox?.isSandbox ||
282:       engineConfig?.sandbox?.enabled
283:   )
284:   const sandboxBrightnessAllowed = Boolean(
285:     isSandboxMode &&
286:       !isProductionEnvironment() &&
287:       (canUseDevBrightness !== undefined ? canUseDevBrightness : true)
288:   )
289:   const [localDevBrightness, setLocalDevBrightness] = useState({
290:     allowed: sandboxBrightnessAllowed,
291:     enabled: false,
292:   })
293:   const resolvedLocalDevBrightness =
294:     sandboxBrightnessAllowed && localDevBrightness.allowed === sandboxBrightnessAllowed
295:       ? localDevBrightness.enabled
296:       : false
297:   const resolvedDevBrightness = sandboxBrightnessAllowed
298:     ? typeof onToggleDevBrightness === 'function'
299:       ? Boolean(devBrightnessOverride)
300:       : resolvedLocalDevBrightness
301:     : false
302: 
303:   const handleToggleDevBrightness = useCallback(() => {
304:     if (!sandboxBrightnessAllowed) return
305:     if (typeof onToggleDevBrightness === 'function') {
306:       onToggleDevBrightness()
307:     } else {
308:       setLocalDevBrightness((prev) => ({
309:         allowed: sandboxBrightnessAllowed,
310:         enabled:
311:           prev.allowed === sandboxBrightnessAllowed ? !prev.enabled : true,
312:       }))
313:     }
314:   }, [sandboxBrightnessAllowed, onToggleDevBrightness])
315: 
316:   useEffect(() => {
317:     engineRef.current?.setDevBrightnessOverride?.(
318:       Boolean(sandboxBrightnessAllowed && resolvedDevBrightness)
319:     )
320:   }, [sandboxBrightnessAllowed, resolvedDevBrightness, maze])
321: 
322:   useEffect(() => {
323:     if (!isSandboxMode || typeof window === 'undefined') return undefined
324:     const handleKeyDown = (e) => {
325:       if (
326:         (e.target &&
327:           (e.target.tagName === 'INPUT' ||
328:             e.target.tagName === 'TEXTAREA' ||
329:             e.target.tagName === 'SELECT' ||
330:             e.target.closest?.('[role="dialog"], [data-auth-overlay="true"]'))) ||
331:         (typeof document !== 'undefined' &&
332:           Boolean(document.querySelector('[data-auth-overlay="true"]')))
333:       ) {
334:         return
335:       }
336:       if (hasWon || isGameOver) return
337:       const isF1 = e.key === 'F1'
338:       const isShiftD = e.shiftKey && (e.key === 'd' || e.key === 'D')
339:       if ((isF1 || isShiftD) && !e.ctrlKey && !e.metaKey && !e.altKey) {
340:         e.preventDefault()
341:         setShowDiagnosticsModal((prev) => !prev)
342:       }
343:     }
344:     window.addEventListener('keydown', handleKeyDown)
345:     return () => window.removeEventListener('keydown', handleKeyDown)
346:   }, [isSandboxMode, hasWon, isGameOver])
347: 
348:   useEffect(() => {
349:     onDiagnosticsOpenChange?.(Boolean(isSandboxMode && showDiagnosticsModal))
350:   }, [isSandboxMode, showDiagnosticsModal, onDiagnosticsOpenChange])
351: 
352:   const handleAuditionCue = useCallback((presetId) => {
353:     const engine = engineRef.current
354:     if (!engine) return null
355:     if (auditionResetTimerRef.current) {

// === src/components/game/MazeViewport3D.jsx : lines 2395-2480 (Sandbox HUD cluster (SANDBOX badge, Diagnostics & Brightness buttons)) ===
2395:                     data-testid="maze-level-hud-live"
2396:                     data-announced-level={String(resolvedCurrentLevel)}
2397:                   >
2398:                     {levelAriaLabel}
2399:                   </span>
2400: 
2401:                   {isSandboxMode ? (
2402:                     <div className="maze-sandbox-hud-cluster" data-testid="maze-sandbox-hud-cluster">
2403:                       <div
2404:                         className="maze-sandbox-hud-badge"
2405:                         data-testid="maze-sandbox-badge"
2406:                         aria-label="Developer Sandbox Mode"
2407:                       >
2408:                         SANDBOX
2409:                       </div>
2410:                       <button
2411:                         type="button"
2412:                         className="maze-sandbox-hud-diagnostics-btn"
2413:                         data-testid="maze-sandbox-diagnostics-btn"
2414:                         data-viewport-control="true"
2415:                         onPointerDown={(e) => e.stopPropagation()}
2416:                         onClick={(e) => {
2417:                           e.stopPropagation()
2418:                           if (typeof onOpenDiagnostics === 'function') {
2419:                             onOpenDiagnostics()
2420:                           }
2421:                           setShowDiagnosticsModal(true)
2422:                         }}
2423:                         title="Open Sandbox Runtime Diagnostics (Hotkey: F1 or Shift+D)"
2424:                       >
2425:                         DIAGNOSTICS
2426:                       </button>
2427:                       {sandboxBrightnessAllowed ? (
2428:                         <button
2429:                           type="button"
2430:                           className={[
2431:                             'maze-sandbox-hud-brightness-btn',
2432:                             resolvedDevBrightness
2433:                               ? 'maze-sandbox-hud-brightness-btn--active'
2434:                               : '',
2435:                           ]
2436:                             .filter(Boolean)
2437:                             .join(' ')}
2438:                           data-testid="maze-sandbox-brightness-btn"
2439:                           data-viewport-control="true"
2440:                           data-active={String(Boolean(resolvedDevBrightness))}
2441:                           aria-pressed={Boolean(resolvedDevBrightness)}
2442:                           onPointerDown={(e) => e.stopPropagation()}
2443:                           onClick={(e) => {
2444:                             e.stopPropagation()
2445:                             handleToggleDevBrightness()
2446:                           }}
2447:                           title="Toggle Developer Full-Environment Brightness Override (Sandbox Only)"
2448:                         >
2449:                           <svg
2450:                             className="maze-sandbox-hud-brightness-icon"
2451:                             viewBox="0 0 24 24"
2452:                             width="13"
2453:                             height="13"
2454:                             fill="none"
2455:                             stroke="currentColor"
2456:                             strokeWidth="2"
2457:                             strokeLinecap="round"
2458:                             strokeLinejoin="round"
2459:                             aria-hidden="true"
2460:                           >
2461:                             <circle cx="12" cy="12" r="4" />
2462:                             <path d="M12 2v2" />
2463:                             <path d="M12 20v2" />
2464:                             <path d="m4.93 4.93 1.41 1.41" />
2465:                             <path d="m17.66 17.66 1.41 1.41" />
2466:                             <path d="M2 12h2" />
2467:                             <path d="M20 12h2" />
2468:                             <path d="m6.34 17.66-1.41 1.41" />
2469:                             <path d="m19.07 4.93-1.41 1.41" />
2470:                           </svg>
2471:                           <span className="maze-sandbox-hud-brightness-label">
2472:                             {resolvedDevBrightness
2473:                               ? 'TEST BRIGHTNESS: ON'
2474:                               : 'TEST BRIGHTNESS: OFF'}
2475:                           </span>
2476:                         </button>
2477:                       ) : null}
2478:                     </div>
2479:                   ) : null}
2480: 

// === src/components/game/MazeViewport3D.jsx : lines 3340-3385 (SandboxDiagnosticsModal mount) ===
3340:           </>
3341:         ) : null}
3342:         {isSandboxMode && showDiagnosticsModal && (
3343:           <LazyChunkBoundary
3344:             resetKey={showDiagnosticsModal ? 'open' : 'closed'}
3345:             errorTitle="Unable to load Sandbox Diagnostics."
3346:             onCancel={() => setShowDiagnosticsModal(false)}
3347:             cancelLabel="Close"
3348:           >
3349:             <Suspense fallback={null}>
3350:               <SandboxDiagnosticsModal
3351:                 isOpen={showDiagnosticsModal}
3352:                 engine={engineInstance}
3353:                 maze={maze}
3354:                 sandboxConfig={sandboxConfig || maze?.sandboxConfig}
3355:                 onClose={() => setShowDiagnosticsModal(false)}
3356:                 onRestartSameSeed={
3357:                   onRestartSameSeed
3358:                     ? () => {
3359:                         setShowDiagnosticsModal(false)
3360:                         onRestartSameSeed()
3361:                       }
3362:                     : null
3363:                 }
3364:                 onRestartNewSeed={
3365:                   onRestartNewSeed
3366:                     ? () => {
3367:                         setShowDiagnosticsModal(false)
3368:                         onRestartNewSeed()
3369:                       }
3370:                     : null
3371:                 }
3372:                 onOpenManualEditor={(coord) => {
3373:                   setShowDiagnosticsModal(false)
3374:                   onOpenManualEditor?.(coord)
3375:                 }}
3376:                 onReturnToSandbox={() => {
3377:                   setShowDiagnosticsModal(false)
3378:                   onReturnToSandbox?.()
3379:                 }}
3380:               />
3381:             </Suspense>
3382:           </LazyChunkBoundary>
3383:         )}
3384:       </div>
3385:     </div>

