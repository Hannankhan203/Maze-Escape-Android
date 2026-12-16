// === src/game/three/buildMazeMeshes.js : lines 185-340 (ENVIRONMENTAL_OBJECTS hazard_decoys & prop builder gating) ===
185:         : []
186: 
187:   const decoyBaseExcludedCells =
188:     resolvedHidingSpots.length > 0
189:       ? [...normalizedExcludedCells, ...resolvedHidingSpots]
190:       : normalizedExcludedCells
191: 
192:   const sandboxConfig = maze?.sandboxConfig || null
193:   const isEnvEnabled = (id) =>
194:     !sandboxConfig ||
195:     isSandboxItemEnabled(
196:       sandboxConfig,
197:       SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
198:       id
199:     )
200: 
201:   const resolvedProps = Array.isArray(maze.environmentalProps)
202:     ? maze.environmentalProps
203:     : placeEnvironmentalProps(maze, {
204:         hazards: resolvedHazards,
205:         collectibles,
206:         keycards,
207:         hidingSpots: resolvedHidingSpots,
208:         excludedCells,
209:         density: propDensity,
210:         count: propCount,
211:       })
212: 
213:   const decoysEnabled = isEnvEnabled(ENVIRONMENTAL_OBJECT_TYPES.HAZARD_DECOYS)
214:   const sandboxDecoyLayers =
215:     decoysEnabled && maze.hazardDecoys?.byLayer ? maze.hazardDecoys.byLayer : null
216: 
217:   const resolvedFloorGrateDecoys = !decoysEnabled
218:     ? []
219:     : sandboxDecoyLayers
220:       ? sandboxDecoyLayers.floorGrateDecoys || []
221:       : placeFloorGrateDecoys(maze, {
222:           hazards: resolvedHazards,
223:           collectibles,
224:           keycards,
225:           excludedCells: decoyBaseExcludedCells,
226:           placedProps: resolvedProps,
227:         })
228: 
229:   const resolvedWallCollapseDecoys = !decoysEnabled
230:     ? []
231:     : sandboxDecoyLayers
232:       ? sandboxDecoyLayers.wallCollapseDecoys || []
233:       : placeWallCollapseDecoys(maze, {
234:           hazards: resolvedHazards,
235:           collectibles,
236:           keycards,
237:           excludedCells: decoyBaseExcludedCells,
238:           placedProps: resolvedProps,
239:         })
240: 
241:   const resolvedWaterTankDecoys = !decoysEnabled
242:     ? []
243:     : sandboxDecoyLayers
244:       ? sandboxDecoyLayers.waterTankDecoys || []
245:       : placeWaterTankDecoys(maze, {
246:           hazards: resolvedHazards,
247:           collectibles,
248:           keycards,
249:           excludedCells: decoyBaseExcludedCells,
250:           placedProps: resolvedProps,
251:         })
252: 
253:   const cumulativeDecoyExclusions = [
254:     ...decoyBaseExcludedCells,
255:     ...resolvedFloorGrateDecoys,
256:     ...resolvedWallCollapseDecoys,
257:     ...resolvedWaterTankDecoys,
258:   ]
259: 
260:   const resolvedSuspendedMachineryDecoys = !decoysEnabled
261:     ? []
262:     : sandboxDecoyLayers
263:       ? sandboxDecoyLayers.suspendedMachineryDecoys || []
264:       : placeSuspendedMachineryDecoys(maze, {
265:           hazards: resolvedHazards,
266:           collectibles,
267:           keycards,
268:           excludedCells: cumulativeDecoyExclusions,
269:           placedProps: resolvedProps,
270:         })
271:   cumulativeDecoyExclusions.push(...resolvedSuspendedMachineryDecoys)
272: 
273:   const resolvedVentilationDuctDecoys = !decoysEnabled
274:     ? []
275:     : sandboxDecoyLayers
276:       ? sandboxDecoyLayers.ventilationDuctDecoys || []
277:       : placeVentilationDuctDecoys(maze, {
278:           hazards: resolvedHazards,
279:           collectibles,
280:           keycards,
281:           excludedCells: cumulativeDecoyExclusions,
282:           placedProps: resolvedProps,
283:         })
284:   cumulativeDecoyExclusions.push(...resolvedVentilationDuctDecoys)
285: 
286:   const resolvedCeilingCollapseDecoys = !decoysEnabled
287:     ? []
288:     : sandboxDecoyLayers
289:       ? sandboxDecoyLayers.ceilingCollapseDecoys || []
290:       : placeCeilingCollapseDecoys(maze, {
291:           hazards: resolvedHazards,
292:           collectibles,
293:           keycards,
294:           excludedCells: cumulativeDecoyExclusions,
295:           placedProps: resolvedProps,
296:         })
297:   cumulativeDecoyExclusions.push(...resolvedCeilingCollapseDecoys)
298: 
299:   const resolvedElectricalWiringDecoys = !decoysEnabled
300:     ? []
301:     : sandboxDecoyLayers
302:       ? sandboxDecoyLayers.electricalWiringDecoys || []
303:       : placeElectricalWiringDecoys(maze, {
304:           hazards: resolvedHazards,
305:           collectibles,
306:           keycards,
307:           excludedCells: cumulativeDecoyExclusions,
308:           placedProps: resolvedProps,
309:         })
310:   cumulativeDecoyExclusions.push(...resolvedElectricalWiringDecoys)
311: 
312:   const resolvedSteamPipeDecoys = !decoysEnabled
313:     ? []
314:     : sandboxDecoyLayers
315:       ? sandboxDecoyLayers.steamPipeDecoys || []
316:       : placeSteamPipeDecoys(maze, {
317:           hazards: resolvedHazards,
318:           collectibles,
319:           keycards,
320:           excludedCells: cumulativeDecoyExclusions,
321:           placedProps: resolvedProps,
322:         })
323:   cumulativeDecoyExclusions.push(...resolvedSteamPipeDecoys)
324: 
325:   const resolvedFallingPipesDecoys = !decoysEnabled
326:     ? []
327:     : sandboxDecoyLayers
328:       ? sandboxDecoyLayers.fallingPipesDecoys || []
329:       : placeFallingPipesDecoys(maze, {
330:           hazards: resolvedHazards,
331:           collectibles,
332:           keycards,
333:           excludedCells: cumulativeDecoyExclusions,
334:           placedProps: resolvedProps,
335:         })
336: 
337:   const grateCutouts = resolveFloorGrateCutouts(maze, {
338:     hazards: resolvedHazards,
339:     decoys: resolvedFloorGrateDecoys,
340:   })

// === src/game/three/buildMazeCeiling.js : lines 685-745 (ENVIRONMENTAL_OBJECTS ceiling_lights, ceiling_vents & graffiti gating) ===
685:     false
686:   )
687:   if (pillarDetailsMesh) {
688:     ceilingGroup.add(pillarDetailsMesh)
689:   }
690: 
691:   const sandboxConfig = maze?.sandboxConfig || null
692:   const isEnvEnabled = (id) =>
693:     !sandboxConfig ||
694:     isSandboxItemEnabled(
695:       sandboxConfig,
696:       SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
697:       id
698:     )
699: 
700:   // -------------------------------------------------------------------------
701:   // 4. Downward-Facing Ceiling Soffit Imperfections (Pooled 4x4 Detail Atlas)
702:   // -------------------------------------------------------------------------
703:   const ceilingImperfectionsMesh = isEnvEnabled(
704:     ENVIRONMENTAL_OBJECT_TYPES.SURFACE_IMPERFECTIONS_GRAFFITI
705:   )
706:     ? buildCeilingImperfectionMesh(
707:         maze,
708:         resolvedSurfaceSet.wallDetailMaterial,
709:         { soffitY: cfg.soffitY, excludedCutouts: shaftCutouts }
710:       )
711:     : null
712:   if (ceilingImperfectionsMesh) {
713:     ceilingGroup.add(ceilingImperfectionsMesh)
714:   }
715: 
716:   // -------------------------------------------------------------------------
717:   // 5. Industrial Ceiling Ventilation Ducts, Collars, Hangers & Grilles
718:   // -------------------------------------------------------------------------
719:   const ceilingVentsGroup = isEnvEnabled(ENVIRONMENTAL_OBJECT_TYPES.CEILING_VENTS)
720:     ? buildCeilingVents(maze, {
721:         soffitY: cfg.soffitY,
722:         beamBottomY: cfg.beamBottomY,
723:         beamWidth: cfg.beamWidth,
724:         ribBottomY: cfg.ribBottomY,
725:         ribWidth: cfg.ribWidth,
726:         worldSeed,
727:         qualityPreset,
728:         excludedCutouts: shaftCutouts,
729:       })
730:     : null
731:   if (ceilingVentsGroup) {
732:     ceilingGroup.add(ceilingVentsGroup)
733:   }
734: 
735:   // -------------------------------------------------------------------------
736:   // 6. Industrial Overhead Ceiling Lighting Fixtures
737:   // -------------------------------------------------------------------------
738:   const ceilingLightsGroup = isEnvEnabled(ENVIRONMENTAL_OBJECT_TYPES.CEILING_LIGHTS)
739:     ? buildCeilingLights(maze, {
740:         soffitY: cfg.soffitY,
741:         beamBottomY: cfg.beamBottomY,
742:         beamWidth: cfg.beamWidth,
743:         ribWidth: cfg.ribWidth,
744:         worldSeed,
745:         ventMetadata: ceilingVentsGroup?.userData?.ventMetadata || null,

// === src/game/three/buildElevators.js : lines 580-625 (ENVIRONMENTAL_OBJECTS broken_start_elevator & extraction_elevator gating) ===
580:       shapes.push({ kind: 'box', x: 0, z: -1.76, halfW: 1.64, halfD: 0.11 })
581:     }
582: 
583:     return shapes
584:   }
585: 
586:   const sandboxConfig = maze?.sandboxConfig || null
587:   const startEnabled =
588:     !sandboxConfig ||
589:     isSandboxItemEnabled(
590:       sandboxConfig,
591:       SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
592:       ENVIRONMENTAL_OBJECT_TYPES.BROKEN_START_ELEVATOR
593:     )
594:   const exitEnabled =
595:     !sandboxConfig ||
596:     isSandboxItemEnabled(
597:       sandboxConfig,
598:       SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
599:       ENVIRONMENTAL_OBJECT_TYPES.EXTRACTION_ELEVATOR
600:     )
601: 
602:   if (maze.start && startEnabled) {
603:     const startWorld = gridToWorld(maze.start.row, maze.start.col, maze)
604:     if (startWorld) {
605:       const layout = resolveElevatorLayout(maze, maze.start)
606:       descriptors.push({
607:         propId: 'elevator-start-structure',
608:         propType: 'elevator_start',
609:         row: maze.start.row,
610:         col: maze.start.col,
611:         position: [startWorld.x, 0, startWorld.z],
612:         rotationYaw: layout.yaw,
613:         scale: 1,
614:         shapes: buildShapesForCell(layout.localSides, false),
615:       })
616:     }
617:   }
618: 
619:   if (maze.exit && exitEnabled) {
620:     const exitWorld = gridToWorld(maze.exit.row, maze.exit.col, maze)
621:     if (exitWorld) {
622:       const layout = resolveElevatorLayout(maze, maze.exit)
623:       descriptors.push({
624:         propId: 'elevator-exit-structure',
625:         propType: 'elevator_exit',

// === src/game/three/buildElevatorShafts.js : lines 350-435 (ENVIRONMENTAL_OBJECTS elevator_shafts gating) ===
350: })
351: 
352: /**
353:  * Authoritative toggle check for `ENVIRONMENTAL_OBJECT_TYPES.ELEVATOR_SHAFTS`.
354:  * Defaults to enabled when `maze.sandboxConfig` is absent (normal campaign levels).
355:  */
356: export function isElevatorShaftsEnabled(maze) {
357:   const sandboxConfig = maze?.sandboxConfig || null
358:   return (
359:     !sandboxConfig ||
360:     isSandboxItemEnabled(
361:       sandboxConfig,
362:       SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
363:       ENVIRONMENTAL_OBJECT_TYPES.ELEVATOR_SHAFTS
364:     )
365:   )
366: }
367: 
368: /**
369:  * Authoritative toggle check for the corridor elevator portals/cabins
370:  * (`BROKEN_START_ELEVATOR` / `EXTRACTION_ELEVATOR`), kept independent of `ELEVATOR_SHAFTS`.
371:  */
372: export function isElevatorPortalEnabled(maze, kind) {
373:   const sandboxConfig = maze?.sandboxConfig || null
374:   if (!sandboxConfig) return true
375:   const itemType =
376:     kind === 'start'
377:       ? ENVIRONMENTAL_OBJECT_TYPES.BROKEN_START_ELEVATOR
378:       : kind === 'exit'
379:         ? ENVIRONMENTAL_OBJECT_TYPES.EXTRACTION_ELEVATOR
380:         : null
381:   if (!itemType) return true
382:   return isSandboxItemEnabled(
383:     sandboxConfig,
384:     SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
385:     itemType
386:   )
387: }
388: 
389: /**
390:  * Resolves exact world-space XZ cutout rects centered at `maze.start` and `maze.exit`
391:  * aligned to the elevator layout so ceiling slabs, girders, ducts, lights, conduits,
392:  * upper cavern vaults, and shaft interiors stay 100% consistent.
393:  *
394:  * Returns `[]` whenever `ELEVATOR_SHAFTS` is disabled in `maze.sandboxConfig`
395:  * (unless `respectSandbox: false` is explicitly passed).
396:  */
397: export function resolveElevatorShaftCutouts(
398:   maze,
399:   halfSpan = ELEVATOR_SHAFT_CONFIG.cutoutHalfSpan,
400:   { respectSandbox = true } = {}
401: ) {
402:   if (!maze?.grid || maze.grid.length === 0) return []
403:   if (respectSandbox && !isElevatorShaftsEnabled(maze)) return []
404: 
405:   const cutouts = []
406:   const entries = [
407:     ['start', maze.start],
408:     ['exit', maze.exit],
409:   ]
410: 
411:   for (let i = 0; i < entries.length; i += 1) {
412:     const [kind, cell] = entries[i]
413:     if (!cell || !Number.isFinite(cell.row) || !Number.isFinite(cell.col)) continue
414:     const world = gridToWorld(cell.row, cell.col, maze)
415:     if (!world) continue
416:     const layout = resolveElevatorLayout(maze, cell)
417:     cutouts.push({
418:       kind,
419:       row: cell.row,
420:       col: cell.col,
421:       cx: world.x,
422:       cz: world.z,
423:       halfSpan,
424:       minX: world.x - halfSpan,
425:       maxX: world.x + halfSpan,
426:       minZ: world.z - halfSpan,
427:       maxZ: world.z + halfSpan,
428:       yaw: layout.yaw,
429:       localSides: layout.localSides,
430:     })
431:   }
432: 
433:   return cutouts
434: }
435: 

// === src/game/three/buildStructuralDeterioration.js : lines 6295-6355 (ENVIRONMENTAL_OBJECTS hazard_decoys structural deterioration gating) ===
6295:     }
6296:     return result
6297:   }
6298: 
6299:   if (maze?.hazardDecoys) {
6300:     pushMap(maze.hazardDecoys.byLayer || maze.hazardDecoys)
6301:     return result
6302:   }
6303: 
6304:   const sandboxConfig = maze?.sandboxConfig || null
6305:   const decoysEnabled =
6306:     !sandboxConfig ||
6307:     isSandboxItemEnabled(
6308:       sandboxConfig,
6309:       SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
6310:       ENVIRONMENTAL_OBJECT_TYPES.HAZARD_DECOYS
6311:     )
6312:   if (!decoysEnabled) {
6313:     return result
6314:   }
6315: 
6316:   // Standalone fallback
6317:   const baseExcluded = Array.isArray(hidingSpots) ? [...hidingSpots] : []
6318:   const grateDecoys = Array.isArray(options.floorGrateDecoys)
6319:     ? options.floorGrateDecoys
6320:     : placeFloorGrateDecoys(maze, {
6321:         hazards,
6322:         collectibles,
6323:         keycards: options.keycards ?? maze?.keycards,
6324:         hidingSpots,
6325:         excludedCells: options.excludedCells,
6326:         placedProps: props,
6327:       })
6328:   const excl1 = [...baseExcluded, ...grateDecoys]
6329:   const wallDecoys = placeWallCollapseDecoys(maze, {
6330:     hazards,
6331:     collectibles,
6332:     keycards: options.keycards ?? maze?.keycards,
6333:     excludedCells: excl1,
6334:     placedProps: props,
6335:   })
6336:   const elecDecoys = placeElectricalWiringDecoys(maze, {
6337:     hazards,
6338:     collectibles,
6339:     keycards: options.keycards ?? maze?.keycards,
6340:     excludedCells: [...excl1, ...wallDecoys],
6341:     placedProps: props,
6342:   })
6343:   const steamDecoys = placeSteamPipeDecoys(maze, {
6344:     hazards,
6345:     collectibles,
6346:     keycards: options.keycards ?? maze?.keycards,
6347:     excludedCells: [...excl1, ...wallDecoys, ...elecDecoys],
6348:     placedProps: props,
6349:   })
6350: 
6351:   result.push(...grateDecoys, ...wallDecoys, ...elecDecoys, ...steamDecoys)
6352:   return result
6353: }
6354: 
6355: function buildFloorExclusionContext(maze, options = {}, resolvedHazards = []) {

