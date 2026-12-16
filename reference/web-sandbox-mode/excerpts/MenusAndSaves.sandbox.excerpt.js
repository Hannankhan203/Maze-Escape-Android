// === src/components/game/StartScreen.jsx : lines 42-95 (dev-sandbox view config & StartScreen props) ===
42:   },
43:   'dev-sandbox': {
44:     pageTestId: 'start-dev-sandbox-view',
45:     title: 'DEVELOPER SANDBOX',
46:     subtitle: 'Isolated Test Level Configuration & System Controls',
47:     headerBackTestId: 'dev-sandbox-header-back-btn',
48:   },
49: }
50: 
51: export default function StartScreen({
52:   onStartGame,
53:   onRestoreCloudSave = null,
54:   audioSettings = null,
55:   onAudioSettingChange = null,
56:   controlSettings = null,
57:   onControlSettingChange = null,
58:   graphicsSettings = null,
59:   onGraphicsSettingChange = null,
60:   gameplaySettings = null,
61:   onGameplaySettingChange = null,
62:   onRestoreDefaults = null,
63:   initialShowSettings = false,
64:   initialView = 'menu',
65:   developerAccess = false,
66:   onDeveloperUnlocked = null,
67:   sandboxConfig = null,
68:   onSandboxConfigChange = null,
69:   onResetSandboxConfig = null,
70:   onStartSandboxTest = null,
71:   onSandboxViewChange = null,
72:   initialShowManualEditor = false,
73:   initialFocusCoord = null,
74:   initialManualPreviewSeed = null,
75:   onConsumeManualFocus = null,
76: }) {
77:   const { isAuthenticated, loading: authLoading } = useAuth()
78: 
79:   const [activeView, setActiveView] = useState(() => {
80:     if (initialShowSettings) return 'settings'
81:     if (initialView === 'dev-sandbox' && !developerAccess) return 'menu'
82:     return initialView
83:   })
84: 
85:   const [isAuthModalOpen, setIsAuthModalOpen] = useState(false)
86:   const [authModalInitialMode, setAuthModalInitialMode] = useState('sign_in')
87:   const [isPendingStartLaunch, setIsPendingStartLaunch] = useState(false)
88:   const [isSaveLoadBusy, setIsSaveLoadBusy] = useState(false)
89: 
90:   const isMountedRef = useRef(true)
91:   const pendingStartLaunchRef = useRef(false)
92:   const launchDispatchedRef = useRef(false)
93:   const titleClickCountRef = useRef(0)
94:   const titleClickTimerRef = useRef(null)
95:   const devUnlockTimerRef = useRef(null)

// === src/components/game/StartScreen.jsx : lines 315-365 (handleTitleTapGesture & handleDevAccessSubmit) ===
315:       titleClickTimerRef.current = null
316:     }
317: 
318:     const nextCount = titleClickCountRef.current + 1
319:     titleClickCountRef.current = nextCount
320: 
321:     if (nextCount >= 7) {
322:       resetTitleGesture()
323:       setDevCodeInput('')
324:       setShowDevCode(false)
325:       setDevAccessError('')
326:       setDevAccessSuccess('')
327:       setIsDevAccessModalOpen(true)
328:       return
329:     }
330: 
331:     titleClickTimerRef.current = setTimeout(() => {
332:       titleClickCountRef.current = 0
333:       titleClickTimerRef.current = null
334:     }, 3500)
335:   }
336: 
337:   const handleAuthenticateDevCode = (e) => {
338:     e?.preventDefault()
339:     if (!devCodeInput.trim()) {
340:       setDevAccessError('Please enter the developer access code.')
341:       return
342:     }
343:     const success = authenticateDeveloperCode(devCodeInput)
344:     if (success) {
345:       developerAccessRef.current = true
346:       setDevAccessSuccess('Authorization granted. Developer Sandbox unlocked!')
347:       setDevAccessError('')
348:       onDeveloperUnlocked?.()
349:       if (devUnlockTimerRef.current !== null) {
350:         clearTimeout(devUnlockTimerRef.current)
351:       }
352:       devUnlockTimerRef.current = setTimeout(() => {
353:         devUnlockTimerRef.current = null
354:         if (!isMountedRef.current) return
355:         setIsDevAccessModalOpen(false)
356:         navigateView('dev-sandbox')
357:       }, 700)
358:     } else {
359:       setDevAccessError('Invalid access code. Authorization denied.')
360:       setDevAccessSuccess('')
361:     }
362:   }
363: 
364:   const pageMeta = START_PAGE_META[effectiveView] || null
365:   const isSubView = Boolean(pageMeta)

// === src/components/game/StartScreen.jsx : lines 435-465 (DeveloperSandboxView lazy mount) ===
435:                 />
436:               ) : effectiveView === 'dev-sandbox' && developerAccess ? (
437:                 <LazyChunkBoundary
438:                   resetKey={effectiveView}
439:                   errorTitle="Unable to load Developer Sandbox."
440:                   onCancel={() => navigateView('menu')}
441:                   cancelLabel="Back to Main Menu"
442:                 >
443:                   <Suspense
444:                     fallback={
445:                       <div className="lv-sandbox-lazy-status" role="status">
446:                         Loading Developer Sandbox...
447:                       </div>
448:                     }
449:                   >
450:                     <DeveloperSandboxView
451:                       sandboxConfig={sandboxConfig}
452:                       onChangeConfig={onSandboxConfigChange}
453:                       onResetConfig={onResetSandboxConfig}
454:                       onStartTestLevel={onStartSandboxTest}
455:                       onBack={() => navigateView('menu')}
456:                       initialShowManualEditor={initialShowManualEditor}
457:                       initialFocusCoord={initialFocusCoord}
458:                       initialPreviewSeed={initialManualPreviewSeed}
459:                       onConsumeInitialFocus={onConsumeManualFocus}
460:                     />
461:                   </Suspense>
462:                 </LazyChunkBoundary>
463:               ) : (
464:                 <div
465:                   className="lv-start-page__content"

// === src/components/game/StartScreen.jsx : lines 540-585 (Developer Sandbox button & Developer Access modal) ===
540:             >
541:               About / Credits
542:             </Button>
543:             {developerAccess ? (
544:               <Button
545:                 variant="secondary"
546:                 size="lg"
547:                 fullWidth
548:                 onClick={() => navigateView('dev-sandbox')}
549:                 data-testid="start-dev-sandbox-btn"
550:               >
551:                 Developer Sandbox
552:               </Button>
553:             ) : null}
554:           </div>
555:         </div>
556:       )}
557: 
558:       {/* Secret Developer Access Modal */}
559:       <Modal
560:         isOpen={isDevAccessModalOpen}
561:         onClose={handleCloseDevAccessModal}
562:         title="DEVELOPER ACCESS"
563:         subtitle="Facility Override Authorization"
564:         size="sm"
565:       >
566:         <form onSubmit={handleAuthenticateDevCode} className="lv-auth-form lv-dev-auth-form">
567:           <p className="lv-dev-auth-copy">
568:             Enter the facility security authorization code to unlock the Developer Testing Sandbox.
569:           </p>
570: 
571:           <div className="lv-auth-field">
572:             <label htmlFor="dev-auth-code-input" className="lv-auth-label">
573:               Security Access Code
574:             </label>
575:             <div className="lv-auth-input-wrapper">
576:               <input
577:                 id="dev-auth-code-input"
578:                 type={showDevCode ? 'text' : 'password'}
579:                 value={devCodeInput}
580:                 onChange={(e) => setDevCodeInput(e.target.value)}
581:                 placeholder="Enter access code"
582:                 autoFocus
583:                 data-testid="dev-auth-code-input"
584:                 className="lv-auth-input lv-auth-input--with-toggle lv-dev-auth-input"
585:               />

// === src/components/game/PauseScreen.jsx : lines 310-415 (Sandbox pause menu actions (Resume, Same Seed, New Seed, Sandbox Config)) ===
310:               'lv-start-actions',
311:               'lv-start-actions--pause',
312:               isSandbox ? 'lv-start-actions--sandbox' : '',
313:             ]
314:               .filter(Boolean)
315:               .join(' ')}
316:             role="group"
317:             aria-label="Pause menu actions"
318:           >
319:             <Button
320:               variant="secondary"
321:               size="lg"
322:               fullWidth
323:               onClick={() => setActiveView('save-game')}
324:               data-testid="pause-save-game-btn"
325:             >
326:               Save Game
327:             </Button>
328:             <Button
329:               variant="secondary"
330:               size="lg"
331:               fullWidth
332:               onClick={() => setActiveView('load-game')}
333:               data-testid="pause-load-game-btn"
334:             >
335:               Load Game
336:             </Button>
337:             <Button
338:               variant="secondary"
339:               size="lg"
340:               fullWidth
341:               onClick={() => setActiveView('abilities')}
342:               data-testid="pause-abilities-btn"
343:             >
344:               Abilities
345:             </Button>
346:             <Button
347:               variant="secondary"
348:               size="lg"
349:               fullWidth
350:               onClick={() => setActiveView('settings')}
351:               data-testid="pause-settings-btn"
352:             >
353:               Settings
354:             </Button>
355:             <Button
356:               variant="secondary"
357:               size="lg"
358:               fullWidth
359:               onClick={() => setActiveView('how-to-play')}
360:               data-testid="pause-how-to-play-btn"
361:             >
362:               How to Play
363:             </Button>
364:             <Button
365:               variant="secondary"
366:               size="lg"
367:               fullWidth
368:               onClick={() => setActiveView('about')}
369:               data-testid="pause-about-btn"
370:             >
371:               About / Credits
372:             </Button>
373:             <Button
374:               variant="secondary"
375:               size="lg"
376:               fullWidth
377:               onClick={onRestart}
378:               data-testid="pause-restart-btn"
379:             >
380:               {isSandbox ? 'Restart (Same Seed)' : 'Restart'}
381:             </Button>
382:             {isSandbox && typeof onRestartNewSeed === 'function' ? (
383:               <Button
384:                 variant="secondary"
385:                 size="lg"
386:                 fullWidth
387:                 onClick={onRestartNewSeed}
388:                 data-testid="pause-restart-new-seed-btn"
389:               >
390:                 Restart (New Seed)
391:               </Button>
392:             ) : null}
393:             {isSandbox && typeof onReturnToSandbox === 'function' ? (
394:               <Button
395:                 variant="secondary"
396:                 size="lg"
397:                 fullWidth
398:                 onClick={onReturnToSandbox}
399:                 data-testid="pause-return-sandbox-btn"
400:               >
401:                 Sandbox Config
402:               </Button>
403:             ) : null}
404:             {typeof onMainMenu === 'function' ? (
405:               <Button
406:                 variant="secondary"
407:                 size="lg"
408:                 fullWidth
409:                 onClick={onMainMenu}
410:                 data-testid="pause-main-menu-btn"
411:               >
412:                 Main Menu
413:               </Button>
414:             ) : null}
415:             <Button

// === src/components/game/VictoryModal.jsx : lines 20-145 (Sandbox completion banner, Replay Test & Return to Sandbox) ===
20:   onReplayLevel = null,
21:   onMainMenu = null,
22:   isSandbox = false,
23:   onReturnToSandbox = null,
24: }) {
25:   const resolvedCompletedLevel = normalizeLevel(completedLevel)
26:   const resolvedNextLevel = normalizeLevel(nextLevel ?? getNextLevel(resolvedCompletedLevel))
27:   const rows = maze?.rows ?? 0
28:   const cols = maze?.cols ?? 0
29:   const seed = maze?.seed ?? ''
30: 
31:   const subtitle = isSandbox
32:     ? rows > 0 && cols > 0
33:       ? `Sandbox Test Complete · Labyrinth ${rows}×${cols} · Seed #${seed}`
34:       : 'Sandbox Test Complete'
35:     : rows > 0 && cols > 0
36:       ? `Level ${resolvedCompletedLevel} Complete · Labyrinth ${rows}×${cols} · Seed #${seed}`
37:       : `Level ${resolvedCompletedLevel} Complete`
38: 
39:   const levelScore = clampSafeScore(victorySummary?.score ?? 0)
40:   const resolvedCumulativeScore = clampSafeScore(
41:     victorySummary?.cumulativeScore ?? cumulativeScore ?? levelScore
42:   )
43:   const stars =
44:     victorySummary && Number.isFinite(Number(victorySummary.stars))
45:       ? Math.max(0, Math.min(3, Math.round(Number(victorySummary.stars))))
46:       : 0
47:   const breakdown = victorySummary?.breakdown || {}
48:   const baseScore = clampSafeScore(
49:     breakdown.levelCompletionScore ?? breakdown.baseScore ?? 0
50:   )
51:   const timeBonus = clampSafeScore(breakdown.timeBonus ?? 0)
52:   const healthBonus = clampSafeScore(
53:     breakdown.survivalBonus ?? breakdown.healthBonus ?? 0
54:   )
55:   const keycardBonus = clampSafeScore(
56:     breakdown.objectiveBonus ?? breakdown.keycardBonus ?? 0
57:   )
58:   const shardBonus = clampSafeScore(breakdown.shardBonus ?? 0)
59:   const collectibleBonus = clampSafeScore(breakdown.collectibleBonus ?? 0)
60:   const damagePenalty = clampSafeScore(
61:     breakdown.damagePenalty ?? breakdown.penalty ?? 0
62:   )
63:   const flawlessSurvival = Boolean(victorySummary?.stats?.flawlessSurvival)
64: 
65:   return (
66:     <Modal
67:       isOpen={isOpen}
68:       onClose={onReplayLevel}
69:       title={isSandbox ? 'Sandbox Test Complete' : 'Maze Escaped'}
70:       subtitle={subtitle}
71:       size="md"
72:       className="lv-modal--victory"
73:       showCloseButton={false}
74:       closeOnBackdrop={false}
75:       closeOnEscape={false}
76:       footer={
77:         <div
78:           className="maze-victory-actions"
79:           role="group"
80:           aria-label="Level completion actions"
81:         >
82:           {isSandbox ? (
83:             <Button
84:               variant="primary"
85:               size="lg"
86:               className="maze-victory-actions__primary"
87:               onClick={onReturnToSandbox || onMainMenu}
88:               disabled={isActionPending}
89:               data-testid="victory-return-sandbox-btn"
90:             >
91:               Return to Sandbox
92:             </Button>
93:           ) : (
94:             <Button
95:               variant="primary"
96:               size="lg"
97:               className="maze-victory-actions__primary"
98:               onClick={onNextLevel}
99:               disabled={isActionPending}
100:               data-testid="victory-next-level-btn"
101:             >
102:               Next Level
103:             </Button>
104:           )}
105:           <div className="maze-victory-actions__secondary">
106:             <Button
107:               variant="secondary"
108:               size="md"
109:               onClick={onReplayLevel}
110:               disabled={isActionPending}
111:               data-testid="victory-replay-level-btn"
112:             >
113:               {isSandbox ? 'Replay Test' : 'Replay Level'}
114:             </Button>
115:             {typeof onMainMenu === 'function' ? (
116:               <Button
117:                 variant="ghost"
118:                 size="md"
119:                 onClick={onMainMenu}
120:                 disabled={isActionPending}
121:                 data-testid="victory-main-menu-btn"
122:               >
123:                 Main Menu
124:               </Button>
125:             ) : null}
126:           </div>
127:         </div>
128:       }
129:     >
130:       {isSandbox ? (
131:         <div
132:           className="maze-victory-level-banner"
133:           aria-label="Sandbox Test Run Complete"
134:           data-testid="victory-sandbox-banner"
135:         >
136:           <div className="maze-victory-level-step maze-victory-level-step--completed">
137:             <span className="maze-victory-level-step__label">Mode</span>
138:             <span className="maze-victory-level-step__value">Developer Sandbox</span>
139:           </div>
140:           <span className="maze-victory-level-arrow" aria-hidden="true">
141:             &rarr;
142:           </span>
143:           <div className="maze-victory-level-step maze-victory-level-step--next">
144:             <span className="maze-victory-level-step__label">Progression</span>
145:             <span className="maze-victory-level-step__value">Isolated Test Run</span>

// === src/components/save/SaveLoadView.jsx : lines 1165-1186 (Developer Sandbox cloud-save restriction notice) ===
1165:       ) : null}
1166: 
1167:       {/* Sandbox Mode Save Restriction Notice */}
1168:       {isSaveMode && isSandbox ? (
1169:         <div
1170:           className="lv-saveload__banner lv-saveload__banner--warning"
1171:           role="status"
1172:           data-testid="saveload-sandbox-notice"
1173:         >
1174:           <div className="lv-saveload__banner-body">
1175:             <span className="lv-saveload__banner-title">
1176:               Developer Sandbox Active
1177:             </span>
1178:             <span>
1179:               Sandbox test sessions cannot be saved to standard campaign cloud save
1180:               slots. Start a standard game to save progress, or switch to Load Game to
1181:               load a saved campaign run.
1182:             </span>
1183:           </div>
1184:         </div>
1185:       ) : null}
1186: 

// === src/game/engine/autosaveController.js : lines 145-175 (Sandbox autosave exclusion guard) ===
145:     viewportError
146:   ) {
147:     return false
148:   }
149:   if (!gameState || typeof gameState !== 'object') {
150:     return false
151:   }
152:   if (gameState.isSandbox || gameState.gameMode === GAME_MODES.SANDBOX) {
153:     return false
154:   }
155:   if (gameState.hasWon || gameState.isGameOver) {
156:     return false
157:   }
158:   if (!Array.isArray(gameState.maze?.grid) || gameState.maze.grid.length === 0) {
159:     return false
160:   }
161:   if (
162:     !gameState.playerPos ||
163:     !Number.isInteger(gameState.playerPos.row) ||
164:     !Number.isInteger(gameState.playerPos.col)
165:   ) {
166:     return false
167:   }
168:   return true
169: }
170: 
171: /**
172:  * Deterministic checkpoint identity for a completed inter-level transition.
173:  */
174: export function buildLevelTransitionCheckpointKey({
175:   transitionId,

// === src/game/engine/unsavedProgress.js : lines 205-237 (Sandbox unsaved-progress exclusion guard) ===
205:   savedBaseline = null,
206: }) {
207:   if (!isPlaying || !gameState) {
208:     return false
209:   }
210: 
211:   if (gameState.isSandbox || gameState.gameMode === GAME_MODES.SANDBOX) {
212:     return false
213:   }
214: 
215:   const currentFingerprint = createGameplayProgressFingerprint(gameState, {
216:     liveBattery,
217:     liveChamberLoaded,
218:   })
219: 
220:   if (savedBaseline && typeof savedBaseline.fingerprint === 'string') {
221:     if (currentFingerprint !== savedBaseline.fingerprint) {
222:       return true
223:     }
224:     const baselinePlaytime = Number.isFinite(savedBaseline.playtimeMs)
225:       ? savedBaseline.playtimeMs
226:       : 0
227:     const deltaMs = Math.abs((Number(elapsedMs) || 0) - baselinePlaytime)
228:     return deltaMs >= MIN_UNSAVED_ELAPSED_DELTA_MS
229:   }
230: 
231:   return hasMeaningfulFreshSessionActivity(
232:     gameState,
233:     elapsedMs,
234:     liveBattery,
235:     liveChamberLoaded
236:   )
237: }

// === src/game/engine/cloudSaveRestoration.js : lines 235-260 (Sandbox cloud-save restoration rejection) ===
235:   if (!docValidation.ok) {
236:     return createRestorationFailure(
237:       'invalid_save_document',
238:       docValidation.error?.message || 'The cloud save failed integrity validation.'
239:     )
240:   }
241: 
242:   const saved = saveDocument.gameState
243:   if (
244:     Boolean(saved.isSandbox) ||
245:     Boolean(saved.sandboxConfig) ||
246:     Boolean(saved.sandboxPayload) ||
247:     (saved.gameMode !== undefined && saved.gameMode !== GAME_MODES.STANDARD)
248:   ) {
249:     return createRestorationFailure(
250:       'unsupported_mode',
251:       'Sandbox saves cannot be restored into standard campaign gameplay.'
252:     )
253:   }
254: 
255:   const currentLevel = normalizeLevel(saved.currentLevel)
256:   const baseSeed = normalizeBaseSeed(saved.baseSeed)
257:   const seed = normalizeSeed(saved.seed)
258:   const objectivesEnabled = saved.objectivesEnabled !== false
259: 
260:   // 1. Deterministically regenerate the maze from the saved world/level seeds

// === src/services/cloudSaveService.js : lines 1145-1165 (Cloud save serialization rejection for sandbox sessions) ===
1145:     )
1146:   }
1147: 
1148:   if (
1149:     Boolean(rawState.isSandbox) ||
1150:     Boolean(rawState.sandboxConfig) ||
1151:     Boolean(rawState.sandboxPayload) ||
1152:     (rawState.gameMode !== undefined && rawState.gameMode !== GAME_MODES.STANDARD)
1153:   ) {
1154:     return createFailure(
1155:       CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
1156:       'Developer Sandbox sessions cannot be saved to standard cloud save slots.'
1157:     )
1158:   }
1159: 
1160:   if (
1161:     typeof rawState.baseSeed !== 'number' ||
1162:     !Number.isInteger(rawState.baseSeed) ||
1163:     rawState.baseSeed < 1 ||
1164:     rawState.baseSeed > MAX_UINT32
1165:   ) {

