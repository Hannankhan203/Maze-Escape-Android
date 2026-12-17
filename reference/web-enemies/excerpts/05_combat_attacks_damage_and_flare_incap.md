# Excerpt 05: Combat Variations, Hit Windows, Damage Mitigation & Flare Gun Incapacitation

Verbatim excerpts for all 12 attack variation timelines (4 per archetype), attack strike hit timing, Revenant lunge/circling/reach rules, player damage & Warding Charm consumption, swept flare projectile physics, cylinder hitboxes, and 3-stage incapacitation collapse.

## Attack Variation Tables & Motion Envelope Functions
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L68-L1068`
- **Notes**: ENEMY_ATTACK_VARIATIONS for wraith, phantom, and revenant, plus curve math and _selectAttackVariation.

```javascript
L68: function createEmptyAttackPoseScratch() {
L69:   return {
L70:     uYOffset: 0,
L71:     uRx: 0,
L72:     uRy: 0,
L73:     uRz: 0,
L74:     lowerRobeRx: 0,
L75:     lowerRobeRz: 0,
L76:     nRx: 0,
L77:     nRy: 0,
L78:     nRz: 0,
L79:     hRx: 0,
L80:     hRy: 0,
L81:     hRz: 0,
L82:     lArmRx: 0,
L83:     lArmRy: 0,
L84:     lArmRz: 0,
L85:     rArmRx: 0,
L86:     rArmRy: 0,
L87:     rArmRz: 0,
L88:     lElbRx: 0,
L89:     lElbRy: 0,
L90:     lElbRz: 0,
L91:     rElbRx: 0,
L92:     rElbRy: 0,
L93:     rElbRz: 0,
L94:     lWrRx: 0,
L95:     lWrRy: 0,
L96:     lWrRz: 0,
L97:     rWrRx: 0,
L98:     rWrRy: 0,
L99:     rWrRz: 0,
L100:     lLegRx: 0,
L101:     lLegRz: 0,
L102:     rLegRx: 0,
L103:     rLegRz: 0,
L104:     lKneeRx: 0,
L105:     rKneeRx: 0,
L106:   }
L107: }
L108: 
L109: const ATTACK_POSE_CHANNEL_KEYS = Object.keys(createEmptyAttackPoseScratch())
L110: 
L111: function freezePose(base, overrides = null) {
L112:   const out = { ...base, ...(overrides || {}) }
L113:   return Object.freeze(out)
L114: }
L115: 
L116: function buildVariation(id, enemyType, label, config) {
L117:   const base = ARCHETYPE_REST_ATTACK_POSES[enemyType] || ARCHETYPE_REST_ATTACK_POSES[ENEMY_TYPES.WRAITH]
L118:   return Object.freeze({
L119:     id,
L120:     enemyType,
L121:     label,
L122:     windupRatio: config.windupRatio ?? 0.54,
L123:     followRatio: config.followRatio ?? 0.3,
L124:     windupCurve: config.windupCurve || 'smooth',
L125:     strikeCurve: config.strikeCurve || 'snap',
L126:     strikePower: config.strikePower ?? 2.2,
L127:     poses: Object.freeze({
L128:       windup: freezePose(base, config.windup),
L129:       impact: freezePose(base, config.impact),
L130:       follow: freezePose(base, config.follow),
L131:       recover: freezePose(base, config.recover),
L132:     }),
L133:   })
L134: }
L135: 
L136: const ARCHETYPE_REST_ATTACK_POSES = Object.freeze({
L137:   [ENEMY_TYPES.WRAITH]: freezePose(createEmptyAttackPoseScratch(), {
L138:     uRx: -0.08,
L139:     lowerRobeRx: -0.06,
L140:     nRx: -0.1,
L141:     hRx: 0.06,
L142:     lArmRx: 0.08,
L143:     lArmRz: -0.06,
L144:     rArmRx: 0.08,
L145:     rArmRz: 0.06,
L146:     lElbRx: 0.36,
L147:     rElbRx: 0.38,
L148:     lWrRx: -0.16,
L149:     rWrRx: -0.2,
L150:     lLegRx: -0.04,
L151:     rLegRx: -0.04,
L152:   }),
L153:   [ENEMY_TYPES.PHANTOM]: freezePose(createEmptyAttackPoseScratch(), {
L154:     uRx: -0.14,
L155:     uRy: 0.05,
L156:     uRz: -0.055,
L157:     nRx: -0.12,
L158:     nRy: -0.03,
L159:     nRz: 0.085,
L160:     hRx: 0.1,
L161:     hRz: -0.11,
L162:     lArmRx: -0.06,
L163:     lArmRz: -0.06,
L164:     rArmRx: 0.14,
L165:     rArmRz: 0.06,
L166:     lElbRx: 0.24,
L167:     rElbRx: 0.58,
L168:     lWrRx: -0.14,
L169:     rWrRx: 0.12,
L170:     lLegRx: 0.08,
L171:     lLegRz: -0.04,
L172:     rLegRx: -0.08,
L173:     rLegRz: 0.025,
L174:     lKneeRx: -0.16,
L175:     rKneeRx: -0.1,
L176:   }),
L177:   [ENEMY_TYPES.REVENANT]: freezePose(createEmptyAttackPoseScratch(), {
L178:     uRx: -0.11,
L179:     uRz: 0.035,
L180:     nRx: -0.16,
L181:     nRz: -0.095,
L182:     hRx: 0.1,
L183:     hRz: 0.135,
L184:     lArmRx: 0.1,
L185:     lArmRz: -0.08,
L186:     rArmRx: 0.1,
L187:     rArmRz: 0.09,
L188:     lElbRx: 0.3,
L189:     rElbRx: 0.32,
L190:     lWrRx: -0.14,
L191:     rWrRx: -0.16,
L192:     lLegRx: -0.12,
L193:     lLegRz: -0.04,
L194:     rLegRx: -0.12,
L195:     rLegRz: 0.035,
L196:   }),
L197: })
L198: 
L199: export const ENEMY_ATTACK_VARIATIONS = Object.freeze({
L200:   [ENEMY_TYPES.WRAITH]: Object.freeze([
L201:     buildVariation('wraith_dual_rising_strike', ENEMY_TYPES.WRAITH, 'Dual-Hand Rising Strike', {
L202:       windupRatio: 0.54,
L203:       followRatio: 0.32,
L204:       strikePower: 2.1,
L205:       windup: {
L206:         uYOffset: -0.035,
L207:         uRx: 0.05,
L208:         uRz: -0.04,
L209:         lowerRobeRx: -0.04,
L210:         nRx: 0.02,
L211:         hRx: 0.12,
L212:         hRz: 0.16,
L213:         lArmRx: -0.58,
L214:         lArmRz: -0.34,
L215:         rArmRx: -0.64,
L216:         rArmRz: 0.34,
L217:         lElbRx: 1.02,
L218:         rElbRx: 1.08,
L219:         lWrRx: -0.28,
L220:         lWrRz: -0.1,
L221:         rWrRx: -0.3,
L222:         rWrRz: 0.1,
L223:         lLegRx: -0.08,
L224:         rLegRx: -0.1,
L225:       },
L226:       impact: {
L227:         uYOffset: 0.065,
L228:         uRx: -0.34,
L229:         uRz: 0.04,
L230:         lowerRobeRx: -0.26,
L231:         nRx: -0.24,
L232:         hRx: 0.22,
L233:         hRz: -0.12,
L234:         lArmRx: 1.46,
L235:         lArmRz: 0.1,
L236:         rArmRx: 1.54,
L237:         rArmRz: -0.1,
L238:         lElbRx: 0.22,
L239:         rElbRx: 0.2,
L240:         lWrRx: 0.42,
L241:         lWrRz: 0.12,
L242:         rWrRx: 0.44,
L243:         rWrRz: -0.12,
L244:         lLegRx: -0.34,
L245:         rLegRx: -0.3,
L246:       },
L247:       follow: {
L248:         uYOffset: 0.095,
L249:         uRx: -0.24,
L250:         lowerRobeRx: -0.2,
L251:         nRx: -0.18,
L252:         hRx: 0.16,
L253:         hRz: -0.06,
L254:         lArmRx: 1.88,
L255:         lArmRz: -0.16,
L256:         rArmRx: 1.94,
L257:         rArmRz: 0.16,
L258:         lElbRx: 0.34,
L259:         rElbRx: 0.32,
L260:         lWrRx: 0.22,
L261:         rWrRx: 0.24,
L262:         lLegRx: -0.24,
L263:         rLegRx: -0.22,
L264:       },
L265:     }),
L266:     buildVariation('wraith_single_hand_slash', ENEMY_TYPES.WRAITH, 'Single-Hand Slash', {
L267:       windupRatio: 0.5,
L268:       followRatio: 0.3,
L269:       strikePower: 2.5,
L270:       windup: {
L271:         uYOffset: 0.025,
L272:         uRx: -0.12,
L273:         uRy: -0.46,
L274:         uRz: -0.12,
L275:         lowerRobeRx: -0.12,
L276:         lowerRobeRz: -0.12,
L277:         nRx: -0.06,
L278:         nRy: 0.22,
L279:         hRx: 0.1,
L280:         hRy: 0.2,
L281:         hRz: 0.14,
L282:         lArmRx: -0.36,
L283:         lArmRz: -0.26,
L284:         rArmRx: 0.94,
L285:         rArmRy: 0.56,
L286:         rArmRz: 0.92,
L287:         lElbRx: 0.84,
L288:         rElbRx: 0.44,
L289:         lWrRx: -0.22,
L290:         rWrRx: 0.18,
L291:         rWrRy: 0.35,
L292:         lLegRx: -0.18,
L293:         rLegRx: -0.12,
L294:       },
L295:       impact: {
L296:         uYOffset: 0.01,
L297:         uRx: -0.32,
L298:         uRy: 0.32,
L299:         uRz: 0.1,
L300:         lowerRobeRx: -0.22,
L301:         lowerRobeRz: 0.14,
L302:         nRx: -0.18,
L303:         nRy: -0.16,
L304:         hRx: 0.18,
L305:         hRy: -0.14,
L306:         hRz: -0.16,
L307:         lArmRx: -0.44,
L308:         lArmRz: -0.32,
L309:         rArmRx: 1.44,
L310:         rArmRy: 0.64,
L311:         rArmRz: -0.14,
L312:         lElbRx: 0.72,
L313:         rElbRx: 0.14,
L314:         rElbRy: 0.25,
L315:         lWrRx: -0.18,
L316:         rWrRx: 0.36,
L317:         rWrRy: 0.45,
L318:         rWrRz: -0.22,
L319:         lLegRx: -0.28,
L320:         rLegRx: -0.34,
L321:       },
L322:       follow: {
L323:         uYOffset: -0.015,
L324:         uRx: -0.26,
L325:         uRy: 0.56,
L326:         uRz: 0.14,
L327:         lowerRobeRx: -0.18,
L328:         lowerRobeRz: 0.18,
L329:         nRx: -0.16,
L330:         nRy: -0.28,
L331:         hRx: 0.14,
L332:         hRy: -0.22,
L333:         hRz: -0.12,
L334:         lArmRx: -0.32,
L335:         lArmRz: -0.24,
L336:         rArmRx: 1.12,
L337:         rArmRy: 0.48,
L338:         rArmRz: -0.78,
L339:         lElbRx: 0.62,
L340:         rElbRx: 0.24,
L341:         rWrRx: 0.2,
L342:         rWrRz: -0.28,
L343:         lLegRx: -0.2,
L344:         rLegRx: -0.24,
L345:       },
L346:     }),
L347:     buildVariation('wraith_overhead_strike', ENEMY_TYPES.WRAITH, 'Overhead Strike', {
L348:       windupRatio: 0.56,
L349:       followRatio: 0.3,
L350:       strikePower: 2.35,
L351:       windup: {
L352:         uYOffset: 0.055,
L353:         uRx: 0.12,
L354:         uRz: 0.02,
L355:         lowerRobeRx: 0.04,
L356:         nRx: 0.06,
L357:         hRx: -0.06,
L358:         hRz: -0.1,
L359:         lArmRx: 2.08,
L360:         lArmRz: -0.22,
L361:         rArmRx: 2.12,
L362:         rArmRz: 0.22,
L363:         lElbRx: 0.72,
L364:         rElbRx: 0.74,
L365:         lWrRx: -0.26,
L366:         rWrRx: -0.26,
L367:         lLegRx: -0.02,
L368:         rLegRx: -0.04,
L369:       },
L370:       impact: {
L371:         uYOffset: -0.045,
L372:         uRx: -0.44,
L373:         uRz: 0,
L374:         lowerRobeRx: -0.32,
L375:         nRx: -0.26,
L376:         hRx: 0.26,
L377:         hRz: 0.08,
L378:         lArmRx: 0.66,
L379:         lArmRz: 0.06,
L380:         rArmRx: 0.68,
L381:         rArmRz: -0.06,
L382:         lElbRx: 0.2,
L383:         rElbRx: 0.2,
L384:         lWrRx: 0.44,
L385:         rWrRx: 0.44,
L386:         lLegRx: -0.36,
L387:         rLegRx: -0.32,
L388:       },
L389:       follow: {
L390:         uYOffset: -0.065,
L391:         uRx: -0.36,
L392:         lowerRobeRx: -0.26,
L393:         nRx: -0.22,
L394:         hRx: 0.2,
L395:         lArmRx: 0.18,
L396:         lArmRz: -0.08,
L397:         rArmRx: 0.2,
L398:         rArmRz: 0.08,
L399:         lElbRx: 0.3,
L400:         rElbRx: 0.3,
L401:         lWrRx: 0.3,
L402:         rWrRx: 0.3,
L403:         lLegRx: -0.26,
L404:         rLegRx: -0.24,
L405:       },
L406:     }),
L407:     buildVariation('wraith_reaching_lunge', ENEMY_TYPES.WRAITH, 'Reaching Lunge', {
L408:       windupRatio: 0.52,
L409:       followRatio: 0.28,
L410:       strikePower: 2.6,
L411:       windup: {
L412:         uYOffset: -0.06,
L413:         uRx: -0.22,
L414:         uRy: -0.36,
L415:         uRz: -0.06,
L416:         lowerRobeRx: -0.1,
L417:         nRx: -0.12,
L418:         nRy: 0.18,
L419:         hRx: 0.2,
L420:         hRy: 0.18,
L421:         lArmRx: 0.16,
L422:         lArmRz: -0.2,
L423:         rArmRx: -0.46,
L424:         rArmRz: 0.22,
L425:         lElbRx: 0.78,
L426:         rElbRx: 1.32,
L427:         lWrRx: -0.1,
L428:         rWrRx: -0.24,
L429:         lLegRx: -0.14,
L430:         rLegRx: -0.18,
L431:       },
L432:       impact: {
L433:         uYOffset: 0.02,
L434:         uRx: -0.5,
L435:         uRy: 0.42,
L436:         uRz: 0.08,
L437:         lowerRobeRx: -0.34,
L438:         nRx: -0.24,
L439:         nRy: -0.22,
L440:         hRx: 0.34,
L441:         hRy: -0.2,
L442:         hRz: -0.08,
L443:         lArmRx: -0.52,
L444:         lArmRz: -0.28,
L445:         rArmRx: 1.56,
L446:         rArmRz: -0.04,
L447:         lElbRx: 0.48,
L448:         rElbRx: 0.08,
L449:         lWrRx: -0.2,
L450:         rWrRx: 0.16,
L451:         lLegRx: -0.42,
L452:         rLegRx: -0.36,
L453:       },
L454:       follow: {
L455:         uYOffset: 0.03,
L456:         uRx: -0.38,
L457:         uRy: 0.26,
L458:         uRz: 0.04,
L459:         lowerRobeRx: -0.24,
L460:         nRx: -0.18,
L461:         nRy: -0.12,
L462:         hRx: 0.24,
L463:         hRy: -0.12,
L464:         lArmRx: -0.28,
L465:         lArmRz: -0.18,
L466:         rArmRx: 1.24,
L467:         rArmRz: 0.12,
L468:         lElbRx: 0.44,
L469:         rElbRx: 0.26,
L470:         rWrRx: 0.36,
L471:         lLegRx: -0.28,
L472:         rLegRx: -0.26,
L473:       },
L474:     }),
L475:   ]),
L476:   [ENEMY_TYPES.PHANTOM]: Object.freeze([
L477:     buildVariation('phantom_single_hand_rake', ENEMY_TYPES.PHANTOM, 'Single-Hand Rake', {
L478:       windupRatio: 0.52,
L479:       followRatio: 0.3,
L480:       strikePower: 2.35,
L481:       windup: {
L482:         uYOffset: -0.015,
L483:         uRx: -0.08,
L484:         uRy: 0.38,
L485:         uRz: 0.12,
L486:         nRx: -0.06,
L487:         nRy: -0.16,
L488:         nRz: 0.12,
L489:         hRx: 0.08,
L490:         hRy: -0.18,
L491:         hRz: -0.18,
L492:         lArmRx: -0.22,
L493:         lArmRy: -0.36,
L494:         lArmRz: -0.82,
L495:         rArmRx: 0.22,
L496:         rArmRz: 0.1,
L497:         lElbRx: 0.92,
L498:         rElbRx: 0.86,
L499:         lWrRx: -0.26,
L500:         rWrRx: 0.12,
L501:         lLegRx: 0.2,
L502:         rLegRx: -0.18,
L503:         lKneeRx: -0.32,
L504:         rKneeRx: -0.18,
L505:       },
L506:       impact: {
L507:         uYOffset: -0.032,
L508:         uRx: -0.36,
L509:         uRy: -0.36,
L510:         uRz: -0.16,
L511:         nRx: -0.22,
L512:         nRy: 0.18,
L513:         nRz: 0.04,
L514:         hRx: 0.22,
L515:         hRy: 0.16,
L516:         hRz: 0.12,
L517:         lArmRx: 1.38,
L518:         lArmRy: -0.3,
L519:         lArmRz: 0.18,
L520:         rArmRx: -0.18,
L521:         rArmRz: 0.2,
L522:         lElbRx: 0.2,
L523:         rElbRx: 0.74,
L524:         lWrRx: 0.42,
L525:         lWrRz: 0.18,
L526:         rWrRx: 0.05,
L527:         lLegRx: -0.12,
L528:         rLegRx: 0.22,
L529:         lKneeRx: -0.2,
L530:         rKneeRx: -0.34,
L531:       },
L532:       follow: {
L533:         uYOffset: -0.02,
L534:         uRx: -0.28,
L535:         uRy: -0.48,
L536:         uRz: -0.12,
L537:         nRx: -0.18,
L538:         nRy: 0.22,
L539:         hRx: 0.16,
L540:         hRy: 0.2,
L541:         lArmRx: 0.82,
L542:         lArmRy: -0.18,
L543:         lArmRz: 0.62,
L544:         rArmRx: 0.02,
L545:         rArmRz: 0.14,
L546:         lElbRx: 0.34,
L547:         rElbRx: 0.64,
L548:         lWrRx: 0.32,
L549:         lWrRz: 0.24,
L550:         lLegRx: -0.08,
L551:         rLegRx: 0.16,
L552:         lKneeRx: -0.18,
L553:         rKneeRx: -0.26,
L554:       },
L555:     }),
L556:     buildVariation('phantom_dual_hand_lunge', ENEMY_TYPES.PHANTOM, 'Dual-Hand Lunge', {
L557:       windupRatio: 0.54,
L558:       followRatio: 0.3,
L559:       strikePower: 2.5,
L560:       windup: {
L561:         uYOffset: -0.042,
L562:         uRx: -0.24,
L563:         uRy: 0.02,
L564:         uRz: -0.04,
L565:         nRx: -0.1,
L566:         nRy: -0.03,
L567:         hRx: 0.22,
L568:         hRz: -0.14,
L569:         lArmRx: -0.78,
L570:         lArmRz: -0.28,
L571:         rArmRx: -0.72,
L572:         rArmRz: 0.28,
L573:         lElbRx: 0.96,
L574:         rElbRx: 1.04,
L575:         lWrRx: -0.28,
L576:         rWrRx: -0.28,
L577:         lLegRx: 0.34,
L578:         rLegRx: 0.26,
L579:         lKneeRx: -0.5,
L580:         rKneeRx: -0.44,
L581:       },
L582:       impact: {
L583:         uYOffset: -0.01,
L584:         uRx: -0.46,
L585:         uRy: -0.06,
L586:         uRz: 0.04,
L587:         nRx: -0.24,
L588:         nRy: -0.03,
L589:         hRx: 0.32,
L590:         hRz: 0.06,
L591:         lArmRx: 1.48,
L592:         lArmRz: 0.08,
L593:         rArmRx: 1.52,
L594:         rArmRz: -0.08,
L595:         lElbRx: 0.14,
L596:         rElbRx: 0.14,
L597:         lWrRx: 0.44,
L598:         rWrRx: 0.44,
L599:         lLegRx: 0.16,
L600:         rLegRx: -0.28,
L601:         lKneeRx: -0.28,
L602:         rKneeRx: -0.12,
L603:       },
L604:       follow: {
L605:         uYOffset: -0.028,
L606:         uRx: -0.34,
L607:         uRy: 0.04,
L608:         nRx: -0.18,
L609:         hRx: 0.2,
L610:         lArmRx: 1.02,
L611:         lArmRz: -0.12,
L612:         rArmRx: 1.06,
L613:         rArmRz: 0.12,
L614:         lElbRx: 0.42,
L615:         rElbRx: 0.48,
L616:         lWrRx: 0.22,
L617:         rWrRx: 0.24,
L618:         lLegRx: 0.12,
L619:         rLegRx: -0.18,
L620:         lKneeRx: -0.22,
L621:         rKneeRx: -0.14,
L622:       },
L623:     }),
L624:     buildVariation('phantom_overhead_rake', ENEMY_TYPES.PHANTOM, 'Overhead Rake', {
L625:       windupRatio: 0.56,
L626:       followRatio: 0.3,
L627:       strikePower: 2.3,
L628:       windup: {
L629:         uYOffset: 0.02,
L630:         uRx: 0.1,
L631:         uRy: -0.12,
L632:         uRz: -0.16,
L633:         nRx: 0.04,
L634:         nRy: 0.04,
L635:         nRz: 0.14,
L636:         hRx: -0.06,
L637:         hRz: -0.24,
L638:         lArmRx: 2.16,
L639:         lArmRz: -0.28,
L640:         rArmRx: 2.32,
L641:         rArmRz: 0.24,
L642:         lElbRx: 0.68,
L643:         rElbRx: 0.72,
L644:         lWrRx: -0.26,
L645:         rWrRx: -0.24,
L646:         lLegRx: 0.1,
L647:         rLegRx: -0.08,
L648:         lKneeRx: -0.18,
L649:         rKneeRx: -0.12,
L650:       },
L651:       impact: {
L652:         uYOffset: -0.04,
L653:         uRx: -0.44,
L654:         uRy: 0.08,
L655:         uRz: 0.08,
L656:         nRx: -0.24,
L657:         hRx: 0.28,
L658:         hRz: 0.06,
L659:         lArmRx: 0.8,
L660:         lArmRz: 0.04,
L661:         rArmRx: 0.84,
L662:         rArmRz: -0.04,
L663:         lElbRx: 0.28,
L664:         rElbRx: 0.3,
L665:         lWrRx: 0.46,
L666:         rWrRx: 0.46,
L667:         lLegRx: 0.22,
L668:         rLegRx: -0.2,
L669:         lKneeRx: -0.34,
L670:         rKneeRx: -0.24,
L671:       },
L672:       follow: {
L673:         uYOffset: -0.045,
L674:         uRx: -0.36,
L675:         uRy: 0.06,
L676:         nRx: -0.2,
L677:         hRx: 0.18,
L678:         lArmRx: 0.2,
L679:         lArmRz: -0.1,
L680:         rArmRx: 0.26,
L681:         rArmRz: 0.1,
L682:         lElbRx: 0.38,
L683:         rElbRx: 0.44,
L684:         lWrRx: 0.3,
L685:         rWrRx: 0.32,
L686:         lLegRx: 0.16,
L687:         rLegRx: -0.14,
L688:         lKneeRx: -0.26,
L689:         rKneeRx: -0.18,
L690:       },
L691:     }),
L692:     buildVariation('phantom_cross_body_swipe', ENEMY_TYPES.PHANTOM, 'Cross-Body Swipe', {
L693:       windupRatio: 0.5,
L694:       followRatio: 0.32,
L695:       strikePower: 2.45,
L696:       windup: {
L697:         uYOffset: -0.018,
L698:         uRx: -0.16,
L699:         uRy: 0.44,
L700:         uRz: -0.12,
L701:         nRx: -0.1,
L702:         nRy: -0.2,
L703:         hRx: 0.14,
L704:         hRy: -0.2,
L705:         hRz: 0.1,
L706:         lArmRx: -0.42,
L707:         lArmRz: -0.22,
L708:         rArmRx: 0.86,
L709:         rArmRy: -0.38,
L710:         rArmRz: -0.62,
L711:         lElbRx: 0.72,
L712:         rElbRx: 0.92,
L713:         lWrRx: -0.18,
L714:         rWrRx: 0.08,
L715:         rWrRy: -0.32,
L716:         lLegRx: -0.12,
L717:         rLegRx: 0.22,
L718:         lKneeRx: -0.2,
L719:         rKneeRx: -0.34,
L720:       },
L721:       impact: {
L722:         uYOffset: -0.025,
L723:         uRx: -0.34,
L724:         uRy: -0.28,
L725:         uRz: 0.12,
L726:         nRx: -0.2,
L727:         nRy: 0.14,
L728:         hRx: 0.24,
L729:         hRy: 0.14,
L730:         hRz: -0.18,
L731:         lArmRx: -0.22,
L732:         lArmRz: -0.16,
L733:         rArmRx: 1.38,
L734:         rArmRy: 0.36,
L735:         rArmRz: 0.14,
L736:         lElbRx: 0.62,
L737:         rElbRx: 0.18,
L738:         rWrRx: 0.38,
L739:         rWrRy: 0.28,
L740:         rWrRz: 0.22,
L741:         lLegRx: 0.18,
L742:         rLegRx: -0.18,
L743:         lKneeRx: -0.28,
L744:         rKneeRx: -0.2,
L745:       },
L746:       follow: {
L747:         uYOffset: -0.012,
L748:         uRx: -0.24,
L749:         uRy: -0.48,
L750:         uRz: 0.14,
L751:         nRx: -0.16,
L752:         nRy: 0.22,
L753:         hRx: 0.18,
L754:         hRy: 0.22,
L755:         lArmRx: -0.1,
L756:         lArmRz: -0.12,
L757:         rArmRx: 1.04,
L758:         rArmRy: 0.42,
L759:         rArmRz: 0.86,
L760:         lElbRx: 0.54,
L761:         rElbRx: 0.16,
L762:         rWrRx: 0.24,
L763:         rWrRz: 0.28,
L764:         lLegRx: 0.12,
L765:         rLegRx: -0.12,
L766:         lKneeRx: -0.22,
L767:         rKneeRx: -0.16,
L768:       },
L769:     }),
L770:   ]),
L771:   [ENEMY_TYPES.REVENANT]: Object.freeze([
L772:     buildVariation('revenant_heavy_overhead_smash', ENEMY_TYPES.REVENANT, 'Heavy Overhead Smash', {
L773:       windupRatio: 0.56,
L774:       followRatio: 0.3,
L775:       strikePower: 2.25,
L776:       windup: {
L777:         uYOffset: 0.03,
L778:         uRx: -0.03,
L779:         uRz: 0.06,
L780:         nRx: -0.06,
L781:         hRx: 0.16,
L782:         hRz: 0.22,
L783:         lArmRx: 1.72,
L784:         lArmRz: -0.32,
L785:         rArmRx: 1.72,
L786:         rArmRz: 0.32,
L787:         lElbRx: 0.54,
L788:         rElbRx: 0.54,
L789:         lWrRx: -0.26,
L790:         rWrRx: -0.26,
L791:         lLegRx: -0.1,
L792:         rLegRx: -0.09,
L793:       },
L794:       impact: {
L795:         uYOffset: -0.05,
L796:         uRx: -0.42,
L797:         uRz: 0,
L798:         nRx: -0.3,
L799:         hRx: 0.24,
L800:         hRz: -0.02,
L801:         lArmRx: 0.44,
L802:         lArmRz: -0.06,
L803:         rArmRx: 0.44,
L804:         rArmRz: 0.07,
L805:         lElbRx: 0.24,
L806:         rElbRx: 0.24,
L807:         lWrRx: 0.38,
L808:         rWrRx: 0.38,
L809:         lLegRx: -0.34,
L810:         rLegRx: -0.3,
L811:       },
L812:       follow: {
L813:         uYOffset: -0.07,
L814:         uRx: -0.46,
L815:         uRz: 0.015,
L816:         nRx: -0.26,
L817:         hRx: 0.2,
L818:         lArmRx: 0.18,
L819:         lArmRz: -0.09,
L820:         rArmRx: 0.18,
L821:         rArmRz: 0.1,
L822:         lElbRx: 0.36,
L823:         rElbRx: 0.36,
L824:         lWrRx: 0.28,
L825:         rWrRx: 0.28,
L826:         lLegRx: -0.26,
L827:         rLegRx: -0.24,
L828:       },
L829:     }),
L830:     buildVariation('revenant_one_arm_hammer_strike', ENEMY_TYPES.REVENANT, 'One-Arm Hammer Strike', {
L831:       windupRatio: 0.56,
L832:       followRatio: 0.3,
L833:       strikePower: 2.4,
L834:       windup: {
L835:         uYOffset: 0.035,
L836:         uRx: 0.02,
L837:         uRy: -0.34,
L838:         uRz: 0.11,
L839:         nRx: -0.08,
L840:         nRy: 0.18,
L841:         nRz: -0.12,
L842:         hRx: 0.12,
L843:         hRy: 0.16,
L844:         hRz: 0.18,
L845:         lArmRx: -0.42,
L846:         lArmRz: -0.34,
L847:         rArmRx: 1.82,
L848:         rArmRy: -0.12,
L849:         rArmRz: 0.42,
L850:         lElbRx: 0.62,
L851:         rElbRx: 0.68,
L852:         lWrRx: -0.12,
L853:         rWrRx: -0.24,
L854:         lLegRx: -0.12,
L855:         rLegRx: -0.18,
L856:       },
L857:       impact: {
L858:         uYOffset: -0.055,
L859:         uRx: -0.42,
L860:         uRy: 0.26,
L861:         uRz: -0.12,
L862:         nRx: -0.28,
L863:         nRy: -0.14,
L864:         nRz: -0.04,
L865:         hRx: 0.26,
L866:         hRy: -0.12,
L867:         hRz: -0.04,
L868:         lArmRx: -0.14,
L869:         lArmRz: -0.22,
L870:         rArmRx: 0.44,
L871:         rArmRz: -0.06,
L872:         lElbRx: 0.56,
L873:         rElbRx: 0.26,
L874:         rWrRx: 0.42,
L875:         lLegRx: -0.32,
L876:         rLegRx: -0.24,
L877:       },
L878:       follow: {
L879:         uYOffset: -0.065,
L880:         uRx: -0.44,
L881:         uRy: 0.34,
L882:         uRz: -0.1,
L883:         nRx: -0.24,
L884:         nRy: -0.18,
L885:         hRx: 0.2,
L886:         hRy: -0.16,
L887:         lArmRx: 0.02,
L888:         lArmRz: -0.16,
L889:         rArmRx: 0.14,
L890:         rArmRz: -0.14,
L891:         lElbRx: 0.48,
L892:         rElbRx: 0.38,
L893:         rWrRx: 0.3,
L894:         lLegRx: -0.24,
L895:         rLegRx: -0.2,
L896:       },
L897:     }),
L898:     buildVariation('revenant_wide_horizontal_sweep', ENEMY_TYPES.REVENANT, 'Wide Horizontal Sweep', {
L899:       windupRatio: 0.52,
L900:       followRatio: 0.32,
L901:       strikePower: 2.45,
L902:       windup: {
L903:         uYOffset: -0.015,
L904:         uRx: -0.14,
L905:         uRy: 0.52,
L906:         uRz: 0.1,
L907:         nRx: -0.12,
L908:         nRy: -0.26,
L909:         hRx: 0.12,
L910:         hRy: -0.24,
L911:         hRz: 0.18,
L912:         lArmRx: 1.04,
L913:         lArmRy: -0.58,
L914:         lArmRz: -0.94,
L915:         rArmRx: -0.32,
L916:         rArmRz: 0.26,
L917:         lElbRx: 0.42,
L918:         rElbRx: 0.84,
L919:         lWrRx: 0.18,
L920:         lWrRy: -0.36,
L921:         lLegRx: -0.18,
L922:         rLegRx: -0.12,
L923:       },
L924:       impact: {
L925:         uYOffset: -0.03,
L926:         uRx: -0.32,
L927:         uRy: -0.16,
L928:         uRz: -0.06,
L929:         nRx: -0.22,
L930:         nRy: 0.08,
L931:         hRx: 0.2,
L932:         hRy: 0.08,
L933:         hRz: 0.06,
L934:         lArmRx: 1.36,
L935:         lArmRy: -0.44,
L936:         lArmRz: 0.08,
L937:         rArmRx: -0.42,
L938:         rArmRz: 0.32,
L939:         lElbRx: 0.16,
L940:         lElbRy: -0.22,
L941:         rElbRx: 0.68,
L942:         lWrRx: 0.34,
L943:         lWrRy: -0.32,
L944:         lWrRz: 0.2,
L945:         lLegRx: -0.3,
L946:         rLegRx: -0.34,
L947:       },
L948:       follow: {
L949:         uYOffset: -0.02,
L950:         uRx: -0.26,
L951:         uRy: -0.56,
L952:         uRz: -0.1,
L953:         nRx: -0.18,
L954:         nRy: 0.28,
L955:         hRx: 0.16,
L956:         hRy: 0.26,
L957:         lArmRx: 1.1,
L958:         lArmRy: -0.34,
L959:         lArmRz: 0.76,
L960:         rArmRx: -0.22,
L961:         rArmRz: 0.22,
L962:         lElbRx: 0.26,
L963:         rElbRx: 0.56,
L964:         lWrRx: 0.22,
L965:         lWrRz: 0.26,
L966:         lLegRx: -0.22,
L967:         rLegRx: -0.26,
L968:       },
L969:     }),
L970:     buildVariation('revenant_two_hand_forward_smash', ENEMY_TYPES.REVENANT, 'Two-Hand Forward Smash', {
L971:       windupRatio: 0.54,
L972:       followRatio: 0.3,
L973:       strikePower: 2.5,
L974:       windup: {
L975:         uYOffset: -0.04,
L976:         uRx: 0.14,
L977:         uRz: 0.02,
L978:         nRx: -0.24,
L979:         hRx: 0.18,
L980:         hRz: 0.08,
L981:         lArmRx: -0.56,
L982:         lArmRz: -0.58,
L983:         rArmRx: -0.56,
L984:         rArmRz: 0.58,
L985:         lElbRx: 0.9,
L986:         rElbRx: 0.9,
L987:         lWrRx: -0.24,
L988:         rWrRx: -0.24,
L989:         lLegRx: -0.08,
L990:         rLegRx: -0.08,
L991:       },
L992:       impact: {
L993:         uYOffset: -0.015,
L994:         uRx: -0.38,
L995:         uRz: 0,
L996:         nRx: -0.26,
L997:         hRx: 0.28,
L998:         hRz: 0,
L999:         lArmRx: 1.48,
L1000:         lArmRz: 0.16,
L1001:         rArmRx: 1.48,
L1002:         rArmRz: -0.16,
L1003:         lElbRx: 0.22,
L1004:         rElbRx: 0.22,
L1005:         lWrRx: 0.3,
L1006:         lWrRz: 0.16,
L1007:         rWrRx: 0.3,
L1008:         rWrRz: -0.16,
L1009:         lLegRx: -0.36,
L1010:         rLegRx: -0.34,
L1011:       },
L1012:       follow: {
L1013:         uYOffset: -0.035,
L1014:         uRx: -0.3,
L1015:         uRz: 0.02,
L1016:         nRx: -0.22,
L1017:         hRx: 0.18,
L1018:         lArmRx: 1.18,
L1019:         lArmRz: 0.26,
L1020:         rArmRx: 1.18,
L1021:         rArmRz: -0.26,
L1022:         lElbRx: 0.42,
L1023:         rElbRx: 0.42,
L1024:         lWrRx: 0.22,
L1025:         rWrRx: 0.22,
L1026:         lLegRx: -0.24,
L1027:         rLegRx: -0.22,
L1028:       },
L1029:     }),
L1030:   ]),
L1031: })
L1032: 
L1033: export function getAttackVariationsForEnemyType(rawType) {
L1034:   const normType = normalizeEnemyType(rawType)
L1035:   return ENEMY_ATTACK_VARIATIONS[normType] || ENEMY_ATTACK_VARIATIONS[ENEMY_TYPES.WRAITH]
L1036: }
L1037: 
L1038: function interpolatePoseInto(outPose, poseA, poseB, t) {
L1039:   for (let i = 0; i < ATTACK_POSE_CHANNEL_KEYS.length; i += 1) {
L1040:     const key = ATTACK_POSE_CHANNEL_KEYS[i]
L1041:     const a = poseA[key]
L1042:     outPose[key] = a + (poseB[key] - a) * t
L1043:   }
L1044: }
L1045: 
L1046: function evaluateAttackVariationPose(outPose, basePose, variation, progress, hitProgress) {
L1047:   const p = clampUnit(progress)
L1048:   const tImpact = Math.min(0.72, Math.max(0.28, hitProgress))
L1049:   const tWindupEnd = Math.max(0.16, tImpact * (variation?.windupRatio ?? 0.54))
L1050:   const tFollowEnd = Math.min(0.84, tImpact + (1 - tImpact) * (variation?.followRatio ?? 0.3))
L1051:   const poses = variation.poses
L1052: 
L1053:   if (p < tWindupEnd) {
L1054:     const localT = smoothstep01(p / Math.max(0.001, tWindupEnd))
L1055:     interpolatePoseInto(outPose, basePose, poses.windup, localT)
L1056:   } else if (p < tImpact) {
L1057:     const localT = snapOut01((p - tWindupEnd) / Math.max(0.001, tImpact - tWindupEnd), variation.strikePower || 2.2)
L1058:     interpolatePoseInto(outPose, poses.windup, poses.impact, localT)
L1059:   } else if (p < tFollowEnd) {
L1060:     const localT = snapOut01((p - tImpact) / Math.max(0.001, tFollowEnd - tImpact), 1.65)
L1061:     interpolatePoseInto(outPose, poses.impact, poses.follow, localT)
L1062:   } else {
L1063:     const localT = smoothstep01((p - tFollowEnd) / Math.max(0.001, 1 - tFollowEnd))
L1064:     interpolatePoseInto(outPose, poses.follow, poses.recover, localT)
L1065:   }
L1066: }
L1067: 
L1068: 
```

## Melee Strike Range, Strike Arc & Hit Evaluation
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L5816-L6029`
- **Notes**: Revenant circling stalk, attack initiation, hit-delay evaluation, and vertical/LOS/arc guards.

```javascript
L5816:     const verticalAttackDelta = playerContext?.playerWorldPos
L5817:       ? Math.abs((playerContext.playerWorldPos.y || 0) - (this.worldPos.y || 0))
L5818:       : 0
L5819:     const maxVerticalAttackReach = Number.isFinite(this.config?.verticalAttackReach)
L5820:       ? Math.max(0.1, this.config.verticalAttackReach)
L5821:       : 1.1
L5822:     const withinVerticalAttackReach = verticalAttackDelta <= maxVerticalAttackReach
L5823:     const hasDirectPlayerLOS = Boolean(
L5824:       playerContext?.playerWorldPos &&
L5825:         checkLineOfSight(this.worldPos, playerContext.playerWorldPos, this.maze)
L5826:     )
L5827:     const hasClearVisualAttackLOS =
L5828:       this.type === ENEMY_TYPES.REVENANT
L5829:         ? Boolean(
L5830:             withinVerticalAttackReach &&
L5831:               playerContext?.playerWorldPos &&
L5832:               this._hasClearRevenantVisionLOS(playerContext.playerWorldPos, ignoreCompromisedSpotId)
L5833:           )
L5834:         : hasDirectPlayerLOS
L5835:     const hasClearMeleeStrikeLOS = Boolean(
L5836:       hasDirectPlayerLOS &&
L5837:         withinVerticalAttackReach &&
L5838:         ((this.type !== ENEMY_TYPES.REVENANT && this.type !== ENEMY_TYPES.PHANTOM) ||
L5839:           !this.maze?.propColliders ||
L5840:           !playerContext?.playerWorldPos ||
L5841:           hasUnobstructedPropLineOfSight(
L5842:             this.worldPos.x,
L5843:             this.worldPos.z,
L5844:             playerContext.playerWorldPos.x,
L5845:             playerContext.playerWorldPos.z,
L5846:             this.maze.propColliders,
L5847:             ignoreCompromisedSpotId
L5848:               ? { ignoreOwnerId: ignoreCompromisedSpotId, includeEnemyOnly: true }
L5849:               : { includeEnemyOnly: true }
L5850:           ))
L5851:     )
L5852:     let attackHit = null
L5853: 
L5854:     // --- State Machine Transitions & Updates ---
L5855:     switch (this.state) {
L5856:       case ENEMY_STATES.ATTACK: {
L5857:         this.isMovingThisFrame = false
L5858:         this._hadChaseSightLastFrame = false
L5859:         const attackProgressPre = Math.min(1, this.attackTimer / Math.max(0.01, this.config.attackDuration))
L5860: 
L5861:         // Face player smoothly during attack (Revenant uses realistic 3-phase heavy combat tracking:
L5862:         // wind-up tracks live target, active cleave commits with damped turn, recovery reacquires;
L5863:         // hidden targets or tall opaque prop occlusion block Revenant tracking, rotation, and lunge)
L5864:         if (playerContext?.playerWorldPos) {
L5865:           const hasAttackSight =
L5866:             this.type === ENEMY_TYPES.REVENANT ? hasClearVisualAttackLOS : hasDirectPlayerLOS
L5867:           if (!isHidden && hasAttackSight) {
L5868:             this.awareness = 1.0
L5869:             this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration)
L5870:             this.lastKnownPlayerPos = { ...playerContext.playerWorldPos }
L5871:             this.lastKnownPlayerCell = playerContext.playerGridCell
L5872:               ? { ...playerContext.playerGridCell }
L5873:               : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L5874:           }
L5875: 
L5876:           if (this.type === ENEMY_TYPES.REVENANT) {
L5877:             const isWindup = this.attackTimer < this.config.attackHitDelay
L5878:             const isRecovery = attackProgressPre >= 0.72
L5879:             if (!isHidden && hasClearVisualAttackLOS) {
L5880:               const turnRate = isWindup
L5881:                 ? this.config.turnSpeed * 1.7
L5882:                 : isRecovery
L5883:                   ? this.config.turnSpeed * 1.15
L5884:                   : this.config.turnSpeed * 0.48
L5885:               this._rotateTowardWorldPos(
L5886:                 playerContext.playerWorldPos.x,
L5887:                 playerContext.playerWorldPos.z,
L5888:                 turnRate,
L5889:                 delta * attackTimeScale
L5890:               )
L5891:             }
L5892: 
L5893:             // Subtle heavy forward lunge during windup if player is circling/backing out of close reach
L5894:             if (isWindup && !isHidden && hasClearMeleeStrikeLOS && distToPlayer > 1.15 && distToPlayer <= effectiveAttackRange * 1.35) {
L5895:               const ldx = playerContext.playerWorldPos.x - this.worldPos.x
L5896:               const ldz = playerContext.playerWorldPos.z - this.worldPos.z
L5897:               const ldist = Math.hypot(ldx, ldz) || 1
L5898:               const lungeStep = Math.min(distToPlayer - 1.05, 0.75 * delta * attackTimeScale)
L5899:               if (lungeStep > 0) {
L5900:                 const lCol = resolveGridCollision(
L5901:                   this.worldPos.x + (ldx / ldist) * lungeStep,
L5902:                   this.worldPos.z + (ldz / ldist) * lungeStep,
L5903:                   this.maze,
L5904:                   {
L5905:                     radius: this.config.radius,
L5906:                     propColliders: this.maze?.propColliders || null,
L5907:                     includeEnemyOnly: true,
L5908:                   }
L5909:                 )
L5910:                 this.worldPos.x = lCol.x
L5911:                 this.worldPos.z = lCol.z
L5912:                 if (this.mesh) {
L5913:                   this.mesh.position.x = lCol.x
L5914:                   this.mesh.position.z = lCol.z
L5915:                 }
L5916:               }
L5917:             }
L5918:           } else if (!isHidden) {
L5919:             this._rotateTowardWorldPos(
L5920:               playerContext.playerWorldPos.x,
L5921:               playerContext.playerWorldPos.z,
L5922:               this.type === ENEMY_TYPES.PHANTOM ? this.config.turnSpeed * 1.35 : 14,
L5923:               delta * attackTimeScale
L5924:             )
L5925:           }
L5926:         }
L5927: 
L5928:         this.attackTimer += delta * attackTimeScale
L5929:         const attackProgress = Math.min(1, this.attackTimer / this.config.attackDuration)
L5930:         this._animateAttack(attackProgress)
L5931: 
L5932:         // Damage strike window: check if strike connects at attackHitDelay
L5933:         // Ensures exactly one damage event per attack, never strikes through walls/props,
L5934:         // enforces vertical reach, and validates forward strike arc.
L5935:         if (this.attackTimer >= this.config.attackHitDelay && !this.hasDealtDamageInAttack) {
L5936:           this.hasDealtDamageInAttack = true
L5937:           const liveDist = playerContext?.playerWorldPos
L5938:             ? Math.hypot(
L5939:                 playerContext.playerWorldPos.x - this.worldPos.x,
L5940:                 playerContext.playerWorldPos.z - this.worldPos.z
L5941:               )
L5942:             : distToPlayer
L5943:           let withinStrikeArc = true
L5944:           if (
L5945:             (this.type === ENEMY_TYPES.REVENANT || this.type === ENEMY_TYPES.PHANTOM) &&
L5946:             playerContext?.playerWorldPos &&
L5947:             liveDist > 0.35
L5948:           ) {
L5949:             const fx = -Math.sin(this.yaw)
L5950:             const fz = -Math.cos(this.yaw)
L5951:             const toPx = (playerContext.playerWorldPos.x - this.worldPos.x) / liveDist
L5952:             const toPz = (playerContext.playerWorldPos.z - this.worldPos.z) / liveDist
L5953:             const dot = fx * toPx + fz * toPz
L5954:             // Revenant uses its wide heavy cleave cone; Phantom's dual-arm cross-slash uses a
L5955:             // forward ~201 deg arc (+/-100.8 deg) that forgives slight sidesteps while rejecting behind targets.
L5956:             const minArcDot =
L5957:               this.type === ENEMY_TYPES.PHANTOM
L5958:                 ? Math.cos(Math.PI * 0.56)
L5959:                 : Math.cos(Math.PI * 0.65)
L5960:             withinStrikeArc = dot >= minArcDot
L5961:           }
L5962:           if (
L5963:             !isHidden &&
L5964:             withinVerticalAttackReach &&
L5965:             liveDist <= effectiveAttackRange * 1.25 &&
L5966:             hasClearMeleeStrikeLOS &&
L5967:             withinStrikeArc
L5968:           ) {
L5969:             attackHit = {
L5970:               enemyId: this.id,
L5971:               enemyType: this.type,
L5972:               damage: this.config.attackDamage,
L5973:               position: { ...this.worldPos },
L5974:               playerPos: playerContext.playerWorldPos ? { ...playerContext.playerWorldPos } : null,
L5975:             }
L5976:           }
L5977:         }
L5978: 
L5979:         // When attack duration finishes, enter cooldown and recover smoothly into CHASE/INVESTIGATE
L5980:         if (this.attackTimer >= this.config.attackDuration) {
L5981:           this.attackCooldownTimer = this.config.attackCooldown
L5982:           this.attackTimer = 0
L5983:           this.hasDealtDamageInAttack = false
L5984:           this._activeAttackVariation = null
L5985:           this.currentPathWaypoints = []
L5986:           this.currentPathIndex = 0
L5987:           this._stuckTimer = 0
L5988:           this._stuckRecoveryTimer = 0
L5989:           this._chaseStuckCount = 0
L5990:           this._postAttackThreatTimer = 3.0
L5991: 
L5992:           const hasPostAttackCloseSense =
L5993:             this.type === ENEMY_TYPES.REVENANT
L5994:               ? this._canRevenantCloseSense(playerContext, distToPlayer, isHidden)
L5995:               : distToPlayer <= this.config.closeProximityRange && hasDirectPlayerLOS
L5996: 
L5997:           if (
L5998:             !isHidden &&
L5999:             (perception.canSee || hasPostAttackCloseSense || this.loseSightTimer > 0)
L6000:           ) {
L6001:             this.state = ENEMY_STATES.CHASE
L6002:             this.awareness = 1.0
L6003:             const hasRecoverySight =
L6004:               this.type === ENEMY_TYPES.REVENANT ? hasClearVisualAttackLOS : hasDirectPlayerLOS
L6005:             if (hasRecoverySight && playerContext?.playerWorldPos) {
L6006:               this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration)
L6007:               this.lastKnownPlayerPos = { ...playerContext.playerWorldPos }
L6008:               this.lastKnownPlayerCell = playerContext.playerGridCell
L6009:                 ? { ...playerContext.playerGridCell }
L6010:                 : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L6011:             }
L6012:             this.repathCooldown = 0
L6013:             this._needsImmediateRepath = true
L6014:           } else {
L6015:             this.state = ENEMY_STATES.INVESTIGATE
L6016:             const fallbackCell = this.lastKnownPlayerCell || playerContext?.playerGridCell || this.getGridCell()
L6017:             this.investigateTarget = fallbackCell
L6018:             if (this.investigateTarget) {
L6019:               this._tryNavigateToCell(this.investigateTarget, {
L6020:                 runtimeOptions,
L6021:                 urgent: true,
L6022:                 targetWorldPos: this.lastKnownPlayerPos,
L6023:               })
L6024:             }
L6025:           }
L6026:         }
L6027:         break
L6028:       }
L6029: 
```

## Attack Skeletal Articulation Timeline (_animateEnemyAttack)
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L5249-L5419`
- **Notes**: Windup, strike, follow, and recover articulation per archetype.

```javascript
L5249:   _captureAttackStartPose() {
L5250:     const rig = this.mesh?.userData?.rig
L5251:     const p = this._attackStartPose
L5252:     if (!rig || !p) return
L5253: 
L5254:     p.upperY = rig.upperBodyPivot?.position?.y ?? rig.restPose?.hipHeight ?? 1.0
L5255:     p.uRx = rig.upperBodyPivot?.rotation?.x ?? 0
L5256:     p.uRy = rig.upperBodyPivot?.rotation?.y ?? 0
L5257:     p.uRz = rig.upperBodyPivot?.rotation?.z ?? 0
L5258:     p.lowerRobeRx = rig.lowerRobePivot?.rotation?.x ?? 0
L5259:     p.lowerRobeRz = rig.lowerRobePivot?.rotation?.z ?? 0
L5260:     p.nRx = rig.neckPivot?.rotation?.x ?? 0
L5261:     p.nRy = rig.neckPivot?.rotation?.y ?? 0
L5262:     p.nRz = rig.neckPivot?.rotation?.z ?? 0
L5263:     p.hRx = rig.headPivot?.rotation?.x ?? 0
L5264:     p.hRy = rig.headPivot?.rotation?.y ?? 0
L5265:     p.hRz = rig.headPivot?.rotation?.z ?? 0
L5266:     p.lArmRx = rig.leftArmPivot?.rotation?.x ?? 0
L5267:     p.lArmRy = rig.leftArmPivot?.rotation?.y ?? 0
L5268:     p.lArmRz = rig.leftArmPivot?.rotation?.z ?? 0
L5269:     p.rArmRx = rig.rightArmPivot?.rotation?.x ?? 0
L5270:     p.rArmRy = rig.rightArmPivot?.rotation?.y ?? 0
L5271:     p.rArmRz = rig.rightArmPivot?.rotation?.z ?? 0
L5272:     p.lElbRx = rig.leftElbowPivot?.rotation?.x ?? 0
L5273:     p.lElbRy = rig.leftElbowPivot?.rotation?.y ?? 0
L5274:     p.lElbRz = rig.leftElbowPivot?.rotation?.z ?? 0
L5275:     p.rElbRx = rig.rightElbowPivot?.rotation?.x ?? 0
L5276:     p.rElbRy = rig.rightElbowPivot?.rotation?.y ?? 0
L5277:     p.rElbRz = rig.rightElbowPivot?.rotation?.z ?? 0
L5278:     p.lWrRx = rig.leftWristPivot?.rotation?.x ?? 0
L5279:     p.lWrRy = rig.leftWristPivot?.rotation?.y ?? 0
L5280:     p.lWrRz = rig.leftWristPivot?.rotation?.z ?? 0
L5281:     p.rWrRx = rig.rightWristPivot?.rotation?.x ?? 0
L5282:     p.rWrRy = rig.rightWristPivot?.rotation?.y ?? 0
L5283:     p.rWrRz = rig.rightWristPivot?.rotation?.z ?? 0
L5284:     p.lLegRx = rig.leftLegPivot?.rotation?.x ?? 0
L5285:     p.lLegRz = rig.leftLegPivot?.rotation?.z ?? 0
L5286:     p.rLegRx = rig.rightLegPivot?.rotation?.x ?? 0
L5287:     p.rLegRz = rig.rightLegPivot?.rotation?.z ?? 0
L5288:     p.lKneeRx = rig.leftKneePivot?.rotation?.x ?? 0
L5289:     p.rKneeRx = rig.rightKneePivot?.rotation?.x ?? 0
L5290:   }
L5291: 
L5292:   _enterAttackState(playerContext = null) {
L5293:     this.state = ENEMY_STATES.ATTACK
L5294:     this.attackTimer = 0
L5295:     this.hasDealtDamageInAttack = false
L5296:     this.currentPathWaypoints = []
L5297:     this.currentPathIndex = 0
L5298:     this._stuckTimer = 0
L5299:     this._stuckRecoveryTimer = 0
L5300:     this._chaseStuckCount = 0
L5301:     this.awareness = 1.0
L5302:     this.loseSightTimer = Math.max(
L5303:       this.loseSightTimer || 0,
L5304:       this.config.loseSightDuration || 2.0
L5305:     )
L5306:     this._postAttackThreatTimer = Math.max(this._postAttackThreatTimer || 0, 3.0)
L5307:     if (playerContext?.playerWorldPos) {
L5308:       this.lastKnownPlayerPos = { ...playerContext.playerWorldPos }
L5309:       this.lastKnownPlayerCell = playerContext.playerGridCell
L5310:         ? { ...playerContext.playerGridCell }
L5311:         : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L5312:     }
L5313:     this._selectAttackVariation()
L5314:     this._captureAttackStartPose()
L5315:   }
L5316: 
L5317:   /**
L5318:    * Articulates arms, torso, neck, head, legs, and claws using the locked active attack variation.
L5319:    * Aligns peak strike impact with attackHitDelay / attackDuration and enforces smooth entry & clean bounds.
L5320:    */
L5321:   _animateAttack(progress) {
L5322:     const rig = this.mesh?.userData?.rig
L5323:     if (!rig) return
L5324: 
L5325:     const sp = this._attackStartPose
L5326:     const variations = getAttackVariationsForEnemyType(this.type)
L5327:     const variation =
L5328:       this._activeAttackVariation && this._activeAttackVariation.enemyType === this.type
L5329:         ? this._activeAttackVariation
L5330:         : variations[0]
L5331:     const basePose =
L5332:       ARCHETYPE_REST_ATTACK_POSES[this.type] || ARCHETYPE_REST_ATTACK_POSES[ENEMY_TYPES.WRAITH]
L5333:     const duration = Math.max(0.01, Number(this.config?.attackDuration) || 0.8)
L5334:     const hitDelay = Math.max(0, Number(this.config?.attackHitDelay) || duration * 0.5)
L5335:     const hitProgress = hitDelay / duration
L5336: 
L5337:     const pose = this._attackPoseScratch
L5338:     evaluateAttackVariationPose(pose, basePose, variation, progress, hitProgress)
L5339: 
L5340:     const defaultHipY =
L5341:       this.type === ENEMY_TYPES.PHANTOM
L5342:         ? 0.948
L5343:         : this.type === ENEMY_TYPES.REVENANT
L5344:           ? 1.05
L5345:           : 1.08
L5346:     const hipY = rig.restPose?.hipHeight ?? defaultHipY
L5347:     const targetUpperY = hipY + pose.uYOffset
L5348: 
L5349:     const entryRatio = Math.min(1, Math.max(0, progress / 0.14))
L5350:     const entryBlend = entryRatio * entryRatio * (3 - 2 * entryRatio)
L5351:     const mixStart = (startVal, targetVal) =>
L5352:       progress < 0.14 ? startVal + (targetVal - startVal) * entryBlend : targetVal
L5353: 
L5354:     if (rig.upperBodyPivot) {
L5355:       rig.upperBodyPivot.position.y = mixStart(sp.upperY, targetUpperY)
L5356:       rig.upperBodyPivot.rotation.x = mixStart(sp.uRx, pose.uRx)
L5357:       rig.upperBodyPivot.rotation.y = mixStart(sp.uRy, pose.uRy)
L5358:       rig.upperBodyPivot.rotation.z = mixStart(sp.uRz, pose.uRz)
L5359:     }
L5360:     if (rig.lowerRobePivot) {
L5361:       rig.lowerRobePivot.rotation.x = mixStart(sp.lowerRobeRx, pose.lowerRobeRx)
L5362:       rig.lowerRobePivot.rotation.z = mixStart(sp.lowerRobeRz, pose.lowerRobeRz)
L5363:     }
L5364:     if (rig.neckPivot) {
L5365:       rig.neckPivot.rotation.x = mixStart(sp.nRx, pose.nRx)
L5366:       rig.neckPivot.rotation.y = mixStart(sp.nRy, pose.nRy)
L5367:       rig.neckPivot.rotation.z = mixStart(sp.nRz, pose.nRz)
L5368:     }
L5369:     if (rig.headPivot) {
L5370:       rig.headPivot.rotation.x = mixStart(sp.hRx, pose.hRx)
L5371:       rig.headPivot.rotation.y = mixStart(sp.hRy, pose.hRy)
L5372:       rig.headPivot.rotation.z = mixStart(sp.hRz, pose.hRz)
L5373:     }
L5374:     if (rig.leftArmPivot) {
L5375:       rig.leftArmPivot.rotation.x = mixStart(sp.lArmRx, pose.lArmRx)
L5376:       rig.leftArmPivot.rotation.y = mixStart(sp.lArmRy, pose.lArmRy)
L5377:       rig.leftArmPivot.rotation.z = mixStart(sp.lArmRz, pose.lArmRz)
L5378:     }
L5379:     if (rig.rightArmPivot) {
L5380:       rig.rightArmPivot.rotation.x = mixStart(sp.rArmRx, pose.rArmRx)
L5381:       rig.rightArmPivot.rotation.y = mixStart(sp.rArmRy, pose.rArmRy)
L5382:       rig.rightArmPivot.rotation.z = mixStart(sp.rArmRz, pose.rArmRz)
L5383:     }
L5384:     if (rig.leftElbowPivot) {
L5385:       rig.leftElbowPivot.rotation.x = mixStart(sp.lElbRx, pose.lElbRx)
L5386:       rig.leftElbowPivot.rotation.y = mixStart(sp.lElbRy, pose.lElbRy)
L5387:       rig.leftElbowPivot.rotation.z = mixStart(sp.lElbRz, pose.lElbRz)
L5388:     }
L5389:     if (rig.rightElbowPivot) {
L5390:       rig.rightElbowPivot.rotation.x = mixStart(sp.rElbRx, pose.rElbRx)
L5391:       rig.rightElbowPivot.rotation.y = mixStart(sp.rElbRy, pose.rElbRy)
L5392:       rig.rightElbowPivot.rotation.z = mixStart(sp.rElbRz, pose.rElbRz)
L5393:     }
L5394:     if (rig.leftWristPivot) {
L5395:       rig.leftWristPivot.rotation.x = mixStart(sp.lWrRx, pose.lWrRx)
L5396:       rig.leftWristPivot.rotation.y = mixStart(sp.lWrRy, pose.lWrRy)
L5397:       rig.leftWristPivot.rotation.z = mixStart(sp.lWrRz, pose.lWrRz)
L5398:     }
L5399:     if (rig.rightWristPivot) {
L5400:       rig.rightWristPivot.rotation.x = mixStart(sp.rWrRx, pose.rWrRx)
L5401:       rig.rightWristPivot.rotation.y = mixStart(sp.rWrRy, pose.rWrRy)
L5402:       rig.rightWristPivot.rotation.z = mixStart(sp.rWrRz, pose.rWrRz)
L5403:     }
L5404:     if (rig.leftLegPivot) {
L5405:       rig.leftLegPivot.rotation.x = mixStart(sp.lLegRx, pose.lLegRx)
L5406:       rig.leftLegPivot.rotation.z = mixStart(sp.lLegRz, pose.lLegRz)
L5407:     }
L5408:     if (rig.rightLegPivot) {
L5409:       rig.rightLegPivot.rotation.x = mixStart(sp.rLegRx, pose.rLegRx)
L5410:       rig.rightLegPivot.rotation.z = mixStart(sp.rLegRz, pose.rLegRz)
L5411:     }
L5412:     if (rig.leftKneePivot) {
L5413:       rig.leftKneePivot.rotation.x = Math.min(0, mixStart(sp.lKneeRx, pose.lKneeRx))
L5414:     }
L5415:     if (rig.rightKneePivot) {
L5416:       rig.rightKneePivot.rotation.x = Math.min(0, mixStart(sp.rKneeRx, pose.rKneeRx))
L5417:     }
L5418:   }
L5419: 
```

## Flare Gun Config, Cylinder Dimensions & Level-Scaled Incapacitation Durations
- **Original Source**: `src/game/mechanics/flareGunConfig.js`
- **Reference Copy**: `reference/web-enemies/integration/flareGunConfig.js`
- **Line Span**: `L175-L360`
- **Notes**: Archetype incapacitation durations and collider heights.

```javascript
L175:     threshold: 0.81,
L176:   }),
L177: ])
L178: 
L179: export const BASE_INCAPACITATION_DURATION_SECONDS = 90
L180: export const MAX_INCAPACITATION_DURATION_SECONDS = 90
L181: export const MIN_INCAPACITATION_DURATION_SECONDS = 12
L182: export const MAX_SAVED_INCAPACITATED_ENEMIES = 32
L183: 
L184: export const CANONICAL_FLARE_ENEMY_TYPES = Object.freeze([
L185:   'wraith',
L186:   'phantom',
L187:   'revenant',
L188: ])
L189: 
L190: const STANDARD_ENEMY_INCAPACITATION_MILESTONES = Object.freeze([
L191:   Object.freeze({ level: 1, durationSec: 90 }),
L192:   Object.freeze({ level: 5, durationSec: 75 }),
L193:   Object.freeze({ level: 10, durationSec: 60 }),
L194:   Object.freeze({ level: 15, durationSec: 45 }),
L195:   Object.freeze({ level: 20, durationSec: 35 }),
L196:   Object.freeze({ level: 30, durationSec: 25 }),
L197: ])
L198: 
L199: const REVENANT_INCAPACITATION_MILESTONES = Object.freeze([
L200:   Object.freeze({ level: 1, durationSec: 45 }),
L201:   Object.freeze({ level: 5, durationSec: 37 }),
L202:   Object.freeze({ level: 10, durationSec: 30 }),
L203:   Object.freeze({ level: 15, durationSec: 22 }),
L204:   Object.freeze({ level: 20, durationSec: 17 }),
L205:   Object.freeze({ level: 30, durationSec: 12 }),
L206: ])
L207: 
L208: /**
L209:  * Progression-scaled temporary incapacitation milestone tables by enemy archetype.
L210:  * Intermediate levels interpolate smoothly and deterministically between milestones
L211:  * and clamp to archetype bounds.
L212:  */
L213: export const INCAPACITATION_DURATION_MILESTONES = Object.freeze({
L214:   wraith: STANDARD_ENEMY_INCAPACITATION_MILESTONES,
L215:   phantom: STANDARD_ENEMY_INCAPACITATION_MILESTONES,
L216:   revenant: REVENANT_INCAPACITATION_MILESTONES,
L217: })
L218: 
L219: export const INCAPACITATION_DURATION_BOUNDS = Object.freeze({
L220:   wraith: Object.freeze({ min: 25, max: 90 }),
L221:   phantom: Object.freeze({ min: 25, max: 90 }),
L222:   revenant: Object.freeze({ min: 12, max: 45 }),
L223: })
L224: 
L225: export const ENEMY_INCAPACITATION_NOTIFICATIONS = Object.freeze({
L226:   wraith: Object.freeze({
L227:     incapacitated: 'WRAITH INCAPACITATED',
L228:     awakened: 'WRAITH HAS AWAKENED',
L229:   }),
L230:   phantom: Object.freeze({
L231:     incapacitated: 'PHANTOM INCAPACITATED',
L232:     awakened: 'PHANTOM HAS AWAKENED',
L233:   }),
L234:   revenant: Object.freeze({
L235:     incapacitated: 'REVENANT INCAPACITATED',
L236:     awakened: 'REVENANT HAS AWAKENED',
L237:   }),
L238: })
L239: 
L240: export const ENEMY_FLARE_HITBOX_HEIGHTS = Object.freeze({
L241:   wraith: 2.08,
L242:   phantom: 1.88,
L243:   revenant: 2.12,
L244: })
L245: 
L246: export const FLARE_HIT_RADIUS_MULTIPLIER = 0.96
L247: export const FLARE_MIN_HIT_RADIUS = 0.44
L248: 
L249: export const FLARE_FEEDBACK_TYPES = Object.freeze({
L250:   FIRED: 'flare_fired',
L251:   HIT: 'flare_hit',
L252:   MISS: 'flare_miss',
L253:   EMPTY: 'flare_empty',
L254:   NEEDS_RELOAD: 'flare_needs_reload',
L255:   RELOAD_STARTED: 'flare_reload_started',
L256:   RELOAD_COMMITTED: 'flare_reload_committed',
L257:   RELOAD_COMPLETED: 'flare_reload_completed',
L258:   RELOAD_CANCELED: 'flare_reload_canceled',
L259:   BLOCKED_HIDING: 'flare_blocked_hiding',
L260:   BLOCKED_HAZARD: 'flare_blocked_hazard',
L261:   ENEMY_INCAPACITATED: 'enemy_incapacitated',
L262:   ENEMY_AWAKENED: 'enemy_awakened',
L263:   INCAPACITATED_SYNC: 'enemy_incapacitated_sync',
L264: })
L265: 
L266: export function normalizeFlareEnemyType(enemyType) {
L267:   if (typeof enemyType !== 'string') return null
L268:   const normalized = enemyType.trim().toLowerCase()
L269:   return CANONICAL_FLARE_ENEMY_TYPES.includes(normalized) ? normalized : null
L270: }
L271: 
L272: /**
L273:  * Resolves the progression-scaled incapacitation duration (in seconds) for a
L274:  * canonical enemy archetype at the given level.
L275:  *
L276:  * Milestones:
L277:  * - Level 1:  Wraith/Phantom 90s, Revenant 45s
L278:  * - Level 5:  Wraith/Phantom 75s, Revenant 37s
L279:  * - Level 10: Wraith/Phantom 60s, Revenant 30s
L280:  * - Level 15: Wraith/Phantom 45s, Revenant 22s
L281:  * - Level 20: Wraith/Phantom 35s, Revenant 17s
L282:  * - Level 30+: Wraith/Phantom 25s, Revenant 12s
L283:  */
L284: export function resolveEnemyIncapacitationDuration(enemyType, level = 1) {
L285:   const canonicalType = normalizeFlareEnemyType(enemyType) || 'wraith'
L286:   const milestones =
L287:     INCAPACITATION_DURATION_MILESTONES[canonicalType] ||
L288:     STANDARD_ENEMY_INCAPACITATION_MILESTONES
L289:   const bounds = INCAPACITATION_DURATION_BOUNDS[canonicalType] || {
L290:     min: 25,
L291:     max: 90,
L292:   }
L293:   const numericLevel = Number(level)
L294:   const normLevel =
L295:     Number.isFinite(numericLevel) && numericLevel >= 1
L296:       ? Math.floor(numericLevel)
L297:       : 1
L298: 
L299:   if (normLevel <= milestones[0].level) {
L300:     return bounds.max
L301:   }
L302: 
L303:   const last = milestones[milestones.length - 1]
L304:   if (normLevel >= last.level) {
L305:     return bounds.min
L306:   }
L307: 
L308:   for (let i = 0; i < milestones.length - 1; i += 1) {
L309:     const start = milestones[i]
L310:     const end = milestones[i + 1]
L311:     if (normLevel === start.level) return start.durationSec
L312:     if (normLevel === end.level) return end.durationSec
L313:     if (normLevel > start.level && normLevel < end.level) {
L314:       const t = (normLevel - start.level) / (end.level - start.level)
L315:       const interpolated = start.durationSec + (end.durationSec - start.durationSec) * t
L316:       const rounded = Math.round(interpolated * 10) / 10
L317:       return Math.max(bounds.min, Math.min(bounds.max, rounded))
L318:     }
L319:   }
L320: 
L321:   return bounds.min
L322: }
L323: 
L324: export function formatIncapacitationNotificationText(enemyType) {
L325:   const canonicalType = normalizeFlareEnemyType(enemyType)
L326:   if (!canonicalType) return null
L327:   return ENEMY_INCAPACITATION_NOTIFICATIONS[canonicalType].incapacitated
L328: }
L329: 
L330: export function formatEnemyWakeNotificationText(enemyType) {
L331:   const canonicalType = normalizeFlareEnemyType(enemyType)
L332:   if (!canonicalType) return null
L333:   return ENEMY_INCAPACITATION_NOTIFICATIONS[canonicalType].awakened
L334: }
L335: 
L336: export function formatIncapacitationCountdown(remainingSec) {
L337:   const numeric = Number(remainingSec)
L338:   if (!Number.isFinite(numeric) || numeric <= 0) {
L339:     return '0s'
L340:   }
L341:   const totalSeconds = Math.max(1, Math.ceil(numeric))
L342:   if (totalSeconds >= 60) {
L343:     const minutes = Math.floor(totalSeconds / 60)
L344:     const seconds = totalSeconds % 60
L345:     return `${minutes}:${String(seconds).padStart(2, '0')}`
L346:   }
L347:   return `${totalSeconds}s`
L348: }
L349: 
L350: export function resolveFlareAmmoCap(maxAmmo = MAX_FLARE_AMMO) {
L351:   const numeric = Number(maxAmmo)
L352:   if (!Number.isFinite(numeric) || numeric <= 0) {
L353:     return MAX_FLARE_AMMO
L354:   }
L355:   return Math.min(MAX_FLARE_AMMO, Math.max(1, Math.floor(numeric)))
L356: }
L357: 
L358: export function resolveFlareAmmoPickupReward(rawReward = FLARE_AMMO_PICKUP_REWARD) {
L359:   const numeric = Number(rawReward)
L360:   if (!Number.isFinite(numeric) || numeric <= 0) {
```

## Swept Flare Segment vs Enemy Upright Cylinder Intersection
- **Original Source**: `src/game/mechanics/flareProjectilePhysics.js`
- **Reference Copy**: `reference/web-enemies/integration/flareProjectilePhysics.js`
- **Line Span**: `L205-L367`
- **Notes**: Swept 3D ray-cylinder intersection bounded by environment impact.

```javascript
L205:       const col = colliders[i]
L206:       if (!col || col.enabled === false || col.traversable || col.enemyOnly) continue
L207:       if (
L208:         col.maxX < minSegX ||
L209:         col.minX > maxSegX ||
L210:         col.maxZ < minSegZ ||
L211:         col.minZ > maxSegZ
L212:       ) {
L213:         continue
L214:       }
L215:       const tProp = intersectSegmentCollider3D(p0, p1, col, radius)
L216:       if (tProp !== null && tProp < bestT) {
L217:         bestT = tProp
L218:         hitKind = 'prop'
L219:       }
L220:     }
L221:   }
L222: 
L223:   if (!Number.isFinite(bestT) || bestT > 1) {
L224:     return null
L225:   }
L226:   const clampedT = Math.max(0, Math.min(1, bestT))
L227:   return {
L228:     t: clampedT,
L229:     kind: hitKind || 'wall',
L230:     point: {
L231:       x: p0.x + dx * clampedT,
L232:       y: p0.y + dy * clampedT,
L233:       z: p0.z + dz * clampedT,
L234:     },
L235:   }
L236: }
L237: 
L238: /**
L239:  * Exact swept 3D segment vs finite upright cylinder intersection for active enemy silhouettes.
L240:  */
L241: export function intersectSegmentEnemyCylinder(
L242:   p0,
L243:   p1,
L244:   enemyPos,
L245:   hitRadius,
L246:   hitHeight,
L247:   projRadius = FLARE_PROJECTILE_RADIUS
L248: ) {
L249:   if (!enemyPos) return null
L250:   const r = Math.max(0.15, hitRadius + projRadius)
L251:   const baseY = (Number.isFinite(enemyPos.y) ? enemyPos.y : 0) - projRadius
L252:   const topY = baseY + Math.max(0.6, hitHeight) + projRadius * 2
L253: 
L254:   const dx = p1.x - p0.x
L255:   const dy = p1.y - p0.y
L256:   const dz = p1.z - p0.z
L257: 
L258:   let tMin = 0
L259:   let tMax = 1
L260: 
L261:   if (Math.abs(dy) <= EPSILON) {
L262:     if (p0.y < baseY || p0.y > topY) return null
L263:   } else {
L264:     let ty1 = (baseY - p0.y) / dy
L265:     let ty2 = (topY - p0.y) / dy
L266:     if (ty1 > ty2) {
L267:       const tmp = ty1
L268:       ty1 = ty2
L269:       ty2 = tmp
L270:     }
L271:     if (ty1 > tMin) tMin = ty1
L272:     if (ty2 < tMax) tMax = ty2
L273:     if (tMin > tMax) return null
L274:   }
L275: 
L276:   const fx = p0.x - enemyPos.x
L277:   const fz = p0.z - enemyPos.z
L278:   const a = dx * dx + dz * dz
L279:   if (a <= EPSILON) {
L280:     return fx * fx + fz * fz <= r * r ? tMin : null
L281:   }
L282: 
L283:   const b = 2 * (fx * dx + fz * dz)
L284:   const c = fx * fx + fz * fz - r * r
L285:   const disc = b * b - 4 * a * c
L286:   if (disc < 0) return null
L287: 
L288:   const sqrtDisc = Math.sqrt(disc)
L289:   const tc1 = (-b - sqrtDisc) / (2 * a)
L290:   const tc2 = (-b + sqrtDisc) / (2 * a)
L291:   if (tc1 > tMin) tMin = tc1
L292:   if (tc2 < tMax) tMax = tc2
L293:   if (tMin > tMax || tMax < 0 || tMin > 1) return null
L294:   return Math.max(0, tMin)
L295: }
L296: 
L297: /**
L298:  * Resolves a swept flare projectile substep against maze walls, vertical props, and active enemies.
L299:  * Guarantees walls/solid tall props block enemies behind them and at most one enemy is impacted.
L300:  */
L301: export function resolveSweptFlareStep(p0, p1, maze, propIndex = null, enemies = null, options = {}) {
L302:   const projRadius = Number.isFinite(options?.radius)
L303:     ? options.radius
L304:     : FLARE_PROJECTILE_RADIUS
L305:   const envHit = findEarliestEnvironmentHit(p0, p1, maze, propIndex, projRadius)
L306:   const envLimitT = envHit ? envHit.t : 1.0001
L307: 
L308:   let bestEnemy = null
L309:   let bestEnemyT = envLimitT
L310:   const dx = p1.x - p0.x
L311:   const dy = p1.y - p0.y
L312:   const dz = p1.z - p0.z
L313: 
L314:   if (enemies) {
L315:     for (const enemy of enemies) {
L316:       if (!enemy || enemy.isDisposed || !enemy.worldPos) continue
L317:       const enemyType = enemy.getType?.() || enemy.type
L318:       const baseRadius = enemy.config?.radius ?? 0.52
L319:       const { height, radius } = getEnemyFlareHitDimensions(enemyType, baseRadius)
L320:       const tHit = intersectSegmentEnemyCylinder(
L321:         p0,
L322:         p1,
L323:         enemy.worldPos,
L324:         radius,
L325:         height,
L326:         projRadius
L327:       )
L328:       if (tHit !== null && tHit < bestEnemyT) {
L329:         bestEnemyT = tHit
L330:         bestEnemy = enemy
L331:       }
L332:     }
L333:   }
L334: 
L335:   if (bestEnemy && (!envHit || bestEnemyT < envHit.t)) {
L336:     return {
L337:       hit: true,
L338:       kind: 'enemy',
L339:       t: bestEnemyT,
L340:       enemy: bestEnemy,
L341:       point: {
L342:         x: p0.x + dx * bestEnemyT,
L343:         y: p0.y + dy * bestEnemyT,
L344:         z: p0.z + dz * bestEnemyT,
L345:       },
L346:     }
L347:   }
L348: 
L349:   if (envHit) {
L350:     return {
L351:       hit: true,
L352:       kind: envHit.kind,
L353:       t: envHit.t,
L354:       enemy: null,
L355:       point: envHit.point,
L356:     }
L357:   }
L358: 
L359:   return {
L360:     hit: false,
L361:     kind: null,
L362:     t: 1,
L363:     enemy: null,
L364:     point: { x: p1.x, y: p1.y, z: p1.z },
L365:   }
L366: }
L367: 
```

## Enemy Incapacitation State, Restore & 3-Stage Collapse Pose Interpolation
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L1601-L2406`
- **Notes**: applyIncapacitation, restoreIncapacitation, stagger/prone/brace/rest collapse pose math, and wake recovery.

```javascript
L1601:   _getIncapacitationTimings(totalDurationSec) {
L1602:     const total = Math.max(0.2, Number(totalDurationSec) || BASE_INCAPACITATION_DURATION_SECONDS)
L1603:     let baseCollapse = 0.88
L1604:     let baseRecover = 1.15
L1605:     if (this.type === ENEMY_TYPES.PHANTOM) {
L1606:       baseCollapse = 0.92
L1607:       baseRecover = 1.22
L1608:     } else if (this.type === ENEMY_TYPES.REVENANT) {
L1609:       baseCollapse = 1.08
L1610:       baseRecover = 1.38
L1611:     }
L1612:     const collapseDur = Math.min(baseCollapse, total * 0.28)
L1613:     const recoverDur = Math.min(baseRecover, total * 0.30)
L1614:     const recoverStart = Math.max(collapseDur, total - recoverDur)
L1615:     return { total, collapseDur, recoverDur, recoverStart }
L1616:   }
L1617: 
L1618:   /**
L1619:    * Transitions the enemy into the non-lethal Flare Gun INCAPACITATED state.
L1620:    * Rejects duplicate hits while already incapacitated so remaining duration is never reset or extended.
L1621:    */
L1622:   applyIncapacitation(durationSec = BASE_INCAPACITATION_DURATION_SECONDS) {
L1623:     if (this.isDisposed) return false
L1624:     if (this.state === ENEMY_STATES.INCAPACITATED || this.incapacitationTimer > 0) {
L1625:       return false
L1626:     }
L1627: 
L1628:     const safeDuration = Number(durationSec)
L1629:     if (!Number.isFinite(safeDuration) || safeDuration <= 0) {
L1630:       return false
L1631:     }
L1632: 
L1633:     // Cancel any active attack or Echo Pulse stun cleanly
L1634:     this.attackTimer = 0
L1635:     this.hasDealtDamageInAttack = false
L1636:     this._activeAttackVariation = null
L1637:     this.isStunned = false
L1638:     this.stunTimer = 0
L1639:     this._preStunState = null
L1640: 
L1641:     // Clear pursuit awareness, targets, and navigation memory
L1642:     this.awareness = 0
L1643:     this.loseSightTimer = 0
L1644:     this.idleTimer = 0
L1645:     this.searchTimer = 0
L1646:     this.lastKnownPlayerPos = null
L1647:     this.lastKnownPlayerCell = null
L1648:     this.investigateTarget = null
L1649:     this._lastHeardWorldPos = null
L1650:     this._lastInvestigatedSoundEvent = null
L1651:     this._lastInvestigatedSoundKey = null
L1652:     this.currentPathWaypoints = []
L1653:     this.currentPathIndex = 0
L1654:     this.targetGridCell = null
L1655:     this.repathCooldown = 0
L1656:     this._needsImmediateRepath = false
L1657:     this._deferredRepathFrames = 0
L1658:     this._hadChaseSightLastFrame = false
L1659:     this._postAttackThreatTimer = 0
L1660:     this._postExitThreatTimer = 0
L1661:     this._stuckTimer = 0
L1662:     this._stuckAnchorTimer = 0
L1663:     this._stuckRecoveryTimer = 0
L1664:     this.isMovingThisFrame = false
L1665: 
L1666:     this._captureIncapStartPose()
L1667: 
L1668:     this.state = ENEMY_STATES.INCAPACITATED
L1669:     this.incapacitationDuration = safeDuration
L1670:     this.incapacitationTimer = safeDuration
L1671:     this._incapElapsed = 0
L1672: 
L1673:     if (this.mesh) {
L1674:       updateEnemyVisualState(this.mesh, this.state, {
L1675:         incapacitated: true,
L1676:         stunned: false,
L1677:         slowed: this.isTimeSlowed,
L1678:       })
L1679:     }
L1680: 
L1681:     return true
L1682:   }
L1683: 
L1684:   /**
L1685:    * Restores an enemy into the INCAPACITATED state with a saved remaining duration.
L1686:    * Starts in the collapsed pose without replaying a fresh hit stagger or granting a full timer.
L1687:    */
L1688:   restoreIncapacitation(remainingSec, totalDurationSec = remainingSec) {
L1689:     if (this.isDisposed) return false
L1690:     const safeRemaining = Number(remainingSec)
L1691:     if (!Number.isFinite(safeRemaining) || safeRemaining <= 0) {
L1692:       return false
L1693:     }
L1694:     const rawTotal = Number(totalDurationSec)
L1695:     const safeTotal =
L1696:       Number.isFinite(rawTotal) && rawTotal >= safeRemaining
L1697:         ? rawTotal
L1698:         : safeRemaining
L1699: 
L1700:     this.attackTimer = 0
L1701:     this.hasDealtDamageInAttack = false
L1702:     this._activeAttackVariation = null
L1703:     this.isStunned = false
L1704:     this.stunTimer = 0
L1705:     this._preStunState = null
L1706: 
L1707:     this.awareness = 0
L1708:     this.loseSightTimer = 0
L1709:     this.idleTimer = 0
L1710:     this.searchTimer = 0
L1711:     this.lastKnownPlayerPos = null
L1712:     this.lastKnownPlayerCell = null
L1713:     this.investigateTarget = null
L1714:     this._lastHeardWorldPos = null
L1715:     this._lastInvestigatedSoundEvent = null
L1716:     this._lastInvestigatedSoundKey = null
L1717:     this.currentPathWaypoints = []
L1718:     this.currentPathIndex = 0
L1719:     this.targetGridCell = null
L1720:     this.repathCooldown = 0
L1721:     this._needsImmediateRepath = false
L1722:     this._deferredRepathFrames = 0
L1723:     this._hadChaseSightLastFrame = false
L1724:     this._postAttackThreatTimer = 0
L1725:     this._postExitThreatTimer = 0
L1726:     this._stuckTimer = 0
L1727:     this._stuckAnchorTimer = 0
L1728:     this._stuckRecoveryTimer = 0
L1729:     this.isMovingThisFrame = false
L1730: 
L1731:     this._captureIncapStartPose()
L1732: 
L1733:     this.state = ENEMY_STATES.INCAPACITATED
L1734:     this.incapacitationDuration = safeTotal
L1735:     this.incapacitationTimer = safeRemaining
L1736:     const { collapseDur } = this._getIncapacitationTimings(safeTotal)
L1737:     this._incapElapsed = Math.max(collapseDur, safeTotal - safeRemaining)
L1738: 
L1739:     if (this.mesh) {
L1740:       this.mesh.position.y = 0
L1741:       updateEnemyVisualState(this.mesh, this.state, {
L1742:         incapacitated: true,
L1743:         stunned: false,
L1744:         slowed: this.isTimeSlowed,
L1745:       })
L1746:       this._animateIncapacitated()
L1747:     }
L1748: 
L1749:     return true
L1750:   }
L1751: 
L1752:   getIncapacitationState() {
L1753:     const active =
L1754:       !this.isDisposed &&
L1755:       this.state === ENEMY_STATES.INCAPACITATED &&
L1756:       this.incapacitationTimer > 0
L1757:     return {
L1758:       id: this.id,
L1759:       type: this.type,
L1760:       incapacitated: active,
L1761:       remainingSec: active ? Math.max(0, this.incapacitationTimer) : 0,
L1762:       durationSec: active ? Math.max(this.incapacitationTimer, this.incapacitationDuration || 0) : 0,
L1763:     }
L1764:   }
L1765: 
L1766:   _recoverFromIncapacitation() {
L1767:     this.incapacitationTimer = 0
L1768:     this.incapacitationDuration = 0
L1769:     this._incapElapsed = 0
L1770:     this.isStunned = false
L1771:     this.stunTimer = 0
L1772:     this._preStunState = null
L1773:     this.awareness = 0
L1774:     this.loseSightTimer = 0
L1775:     this.idleTimer = 0
L1776:     this.searchTimer = 0
L1777:     this.lastKnownPlayerPos = null
L1778:     this.lastKnownPlayerCell = null
L1779:     this.investigateTarget = null
L1780:     this._lastHeardWorldPos = null
L1781:     this.currentPathWaypoints = []
L1782:     this.currentPathIndex = 0
L1783:     this.targetGridCell = null
L1784:     this.repathCooldown = 0
L1785:     this._needsImmediateRepath = true
L1786:     this.isMovingThisFrame = false
L1787:     this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z }
L1788:     this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z }
L1789:     this.state = ENEMY_STATES.PATROL
L1790: 
L1791:     this._restoreRigRestHeightAndStance()
L1792:     if (this.mesh) {
L1793:       updateEnemyVisualState(this.mesh, this.state, {
L1794:         incapacitated: false,
L1795:         stunned: false,
L1796:         slowed: this.isTimeSlowed,
L1797:       })
L1798:     }
L1799:     this._captureAttackStartPose()
L1800:   }
L1801: 
L1802:   _animateIncapacitated() {
L1803:     const rig = this.mesh?.userData?.rig
L1804:     if (!rig) return
L1805: 
L1806:     if (this.mesh) {
L1807:       this.mesh.position.y = 0
L1808:     }
L1809: 
L1810:     const { total, collapseDur, recoverDur, recoverStart } = this._getIncapacitationTimings(
L1811:       this.incapacitationDuration || BASE_INCAPACITATION_DURATION_SECONDS
L1812:     )
L1813:     const elapsed = clampUnit(this._incapElapsed / total) * total
L1814:     const motionScale = this._reducedMotion ? 0.25 : 1.0
L1815:     const sp = this._incapStartPose || createEmptyAttackPoseScratch()
L1816:     const hipY = rig.restPose?.hipHeight ?? 1.0
L1817: 
L1818:     // Slow, grounded breathing/residual shudder while lying motionless on the floor.
L1819:     // Never modifies vertical ground contact height so there is zero floating or jitter.
L1820:     const holdElapsed = Math.max(0, elapsed - collapseDur)
L1821:     const holdBreath = Math.sin(holdElapsed * 1.35) * motionScale
L1822:     const holdDrift = Math.sin(holdElapsed * 0.68 + 0.9) * motionScale
L1823: 
L1824:     // Per-archetype 3-stage pose profiles:
L1825:     //   1) stagger: mid-fall buckling / loss of balance
L1826:     //   2) prone:   completed grounded prone pose lying flat on floor (y = 0)
L1827:     //   3) brace:   mid-recovery push-up / lift before returning to upright stance
L1828:     //   4) rest:    archetype's natural upright stance
L1829:     let stagger
L1830:     let prone
L1831:     let brace
L1832:     let rest
L1833: 
L1834:     if (this.type === ENEMY_TYPES.PHANTOM) {
L1835:       rest = {
L1836:         upperY: hipY,
L1837:         legY: hipY,
L1838:         uRx: -0.14,
L1839:         uRy: 0.05,
L1840:         uRz: -0.055,
L1841:         nRx: 0,
L1842:         nRz: 0,
L1843:         hRx: 0,
L1844:         hRy: 0,
L1845:         hRz: 0,
L1846:         lArmRx: 0,
L1847:         lArmRz: 0,
L1848:         rArmRx: 0,
L1849:         rArmRz: 0,
L1850:         lElbRx: 0,
L1851:         rElbRx: 0,
L1852:         lWrRx: 0,
L1853:         rWrRx: 0,
L1854:         lLegRx: 0,
L1855:         lLegRz: 0,
L1856:         rLegRx: 0,
L1857:         rLegRz: 0,
L1858:         lKneeRx: 0,
L1859:         rKneeRx: 0,
L1860:         lowerRobeRx: 0,
L1861:         lowerRobeRz: 0,
L1862:         lowerRobeScaleX: 1,
L1863:         lowerRobeScaleY: 1,
L1864:         lowerRobeScaleZ: 1,
L1865:         shroudRx: 0,
L1866:         shroudScaleX: 1,
L1867:         shroudScaleY: 1,
L1868:         shroudScaleZ: 1,
L1869:       }
L1870:       stagger = {
L1871:         upperY: hipY * 0.72,
L1872:         legY: hipY * 0.72,
L1873:         uRx: -0.58,
L1874:         uRy: 0.10,
L1875:         uRz: -0.12,
L1876:         nRx: 0.22,
L1877:         nRz: 0.10,
L1878:         hRx: 0.24,
L1879:         hRy: 0.16,
L1880:         hRz: 0.14,
L1881:         lArmRx: 0.64,
L1882:         lArmRz: -0.44,
L1883:         rArmRx: 0.54,
L1884:         rArmRz: 0.48,
L1885:         lElbRx: -0.62,
L1886:         rElbRx: -0.50,
L1887:         lWrRx: 0.14,
L1888:         rWrRx: 0.14,
L1889:         lLegRx: -0.52,
L1890:         lLegRz: -0.08,
L1891:         rLegRx: -0.46,
L1892:         rLegRz: 0.10,
L1893:         lKneeRx: -0.96,
L1894:         rKneeRx: -0.88,
L1895:         lowerRobeRx: 0,
L1896:         lowerRobeRz: 0,
L1897:         lowerRobeScaleX: 1,
L1898:         lowerRobeScaleY: 1,
L1899:         lowerRobeScaleZ: 1,
L1900:         shroudRx: 0,
L1901:         shroudScaleX: 1,
L1902:         shroudScaleY: 1,
L1903:         shroudScaleZ: 1,
L1904:       }
L1905:       prone = {
L1906:         upperY: 0.245,
L1907:         legY: 0.23,
L1908:         uRx: -1.48 + holdBreath * 0.012,
L1909:         uRy: 0.06,
L1910:         uRz: -0.10 + holdDrift * 0.010,
L1911:         nRx: 0.22 + holdBreath * 0.012,
L1912:         nRz: 0.08,
L1913:         hRx: 0.18 + holdBreath * 0.014,
L1914:         hRy: 0.46 + holdDrift * 0.025,
L1915:         hRz: 0.12,
L1916:         lArmRx: 0.12,
L1917:         lArmRz: -1.12 + holdDrift * 0.014,
L1918:         rArmRx: 0.10,
L1919:         rArmRz: 0.96 - holdDrift * 0.014,
L1920:         lElbRx: -0.24,
L1921:         rElbRx: -0.32,
L1922:         lWrRx: 0.10,
L1923:         rWrRx: 0.10,
L1924:         lLegRx: -1.48,
L1925:         lLegRz: -0.11,
L1926:         rLegRx: -1.46,
L1927:         rLegRz: 0.14,
L1928:         lKneeRx: -0.16,
L1929:         rKneeRx: -0.22,
L1930:         lowerRobeRx: 0,
L1931:         lowerRobeRz: 0,
L1932:         lowerRobeScaleX: 1,
L1933:         lowerRobeScaleY: 1,
L1934:         lowerRobeScaleZ: 1,
L1935:         shroudRx: 0,
L1936:         shroudScaleX: 1,
L1937:         shroudScaleY: 1,
L1938:         shroudScaleZ: 1,
L1939:       }
L1940:       brace = {
L1941:         upperY: hipY * 0.64,
L1942:         legY: hipY * 0.64,
L1943:         uRx: -0.74,
L1944:         uRy: 0.06,
L1945:         uRz: -0.08,
L1946:         nRx: 0.18,
L1947:         nRz: 0.05,
L1948:         hRx: 0.14,
L1949:         hRy: 0.14,
L1950:         hRz: 0.06,
L1951:         lArmRx: 0.56,
L1952:         lArmRz: -0.24,
L1953:         rArmRx: 0.52,
L1954:         rArmRz: 0.24,
L1955:         lElbRx: -0.46,
L1956:         rElbRx: -0.42,
L1957:         lWrRx: 0.20,
L1958:         rWrRx: 0.20,
L1959:         lLegRx: -0.68,
L1960:         lLegRz: -0.06,
L1961:         rLegRx: -0.64,
L1962:         rLegRz: 0.08,
L1963:         lKneeRx: -1.12,
L1964:         rKneeRx: -1.04,
L1965:         lowerRobeRx: 0,
L1966:         lowerRobeRz: 0,
L1967:         lowerRobeScaleX: 1,
L1968:         lowerRobeScaleY: 1,
L1969:         lowerRobeScaleZ: 1,
L1970:         shroudRx: 0,
L1971:         shroudScaleX: 1,
L1972:         shroudScaleY: 1,
L1973:         shroudScaleZ: 1,
L1974:       }
L1975:     } else if (this.type === ENEMY_TYPES.REVENANT) {
L1976:       rest = {
L1977:         upperY: hipY,
L1978:         legY: hipY,
L1979:         uRx: -0.11,
L1980:         uRy: 0,
L1981:         uRz: 0.035,
L1982:         nRx: 0,
L1983:         nRz: 0,
L1984:         hRx: 0,
L1985:         hRy: 0,
L1986:         hRz: 0,
L1987:         lArmRx: 0,
L1988:         lArmRz: 0,
L1989:         rArmRx: 0,
L1990:         rArmRz: 0,
L1991:         lElbRx: 0,
L1992:         rElbRx: 0,
L1993:         lWrRx: 0,
L1994:         rWrRx: 0,
L1995:         lLegRx: 0,
L1996:         lLegRz: 0,
L1997:         rLegRx: 0,
L1998:         rLegRz: 0,
L1999:         lKneeRx: 0,
L2000:         rKneeRx: 0,
L2001:         lowerRobeRx: 0,
L2002:         lowerRobeRz: 0,
L2003:         lowerRobeScaleX: 1,
L2004:         lowerRobeScaleY: 1,
L2005:         lowerRobeScaleZ: 1,
L2006:         shroudRx: 0,
L2007:         shroudScaleX: 1,
L2008:         shroudScaleY: 1,
L2009:         shroudScaleZ: 1,
L2010:       }
L2011:       stagger = {
L2012:         upperY: hipY * 0.90,
L2013:         legY: hipY,
L2014:         uRx: -0.58,
L2015:         uRy: -0.08,
L2016:         uRz: 0.12,
L2017:         nRx: 0.18,
L2018:         nRz: -0.08,
L2019:         hRx: 0.20,
L2020:         hRy: -0.16,
L2021:         hRz: -0.10,
L2022:         lArmRx: 0.56,
L2023:         lArmRz: -0.50,
L2024:         rArmRx: 0.46,
L2025:         rArmRz: 0.54,
L2026:         lElbRx: -0.40,
L2027:         rElbRx: -0.36,
L2028:         lWrRx: 0.12,
L2029:         rWrRx: 0.12,
L2030:         lLegRx: -0.42,
L2031:         lLegRz: -0.06,
L2032:         rLegRx: -0.36,
L2033:         rLegRz: 0.08,
L2034:         lKneeRx: 0,
L2035:         rKneeRx: 0,
L2036:         lowerRobeRx: 0,
L2037:         lowerRobeRz: 0,
L2038:         lowerRobeScaleX: 1,
L2039:         lowerRobeScaleY: 1,
L2040:         lowerRobeScaleZ: 1,
L2041:         shroudRx: -0.22,
L2042:         shroudScaleX: 1.06,
L2043:         shroudScaleY: 0.94,
L2044:         shroudScaleZ: 0.74,
L2045:       }
L2046:       prone = {
L2047:         upperY: 0.255,
L2048:         legY: hipY,
L2049:         uRx: -1.52 + holdBreath * 0.010,
L2050:         uRy: -0.06,
L2051:         uRz: 0.10 + holdDrift * 0.008,
L2052:         nRx: 0.26 + holdBreath * 0.010,
L2053:         nRz: -0.08,
L2054:         hRx: 0.18 + holdBreath * 0.010,
L2055:         hRy: -0.44 + holdDrift * 0.020,
L2056:         hRz: 0.12,
L2057:         lArmRx: 0.04,
L2058:         lArmRz: -1.08 + holdDrift * 0.010,
L2059:         rArmRx: 0.04,
L2060:         rArmRz: 1.14 - holdDrift * 0.010,
L2061:         lElbRx: -0.12,
L2062:         rElbRx: -0.14,
L2063:         lWrRx: 0.06,
L2064:         rWrRx: 0.06,
L2065:         lLegRx: -0.06,
L2066:         lLegRz: -0.10,
L2067:         rLegRx: -0.04,
L2068:         rLegRz: 0.12,
L2069:         lKneeRx: 0,
L2070:         rKneeRx: 0,
L2071:         lowerRobeRx: 0,
L2072:         lowerRobeRz: 0,
L2073:         lowerRobeScaleX: 1,
L2074:         lowerRobeScaleY: 1,
L2075:         lowerRobeScaleZ: 1,
L2076:         shroudRx: -0.08,
L2077:         shroudScaleX: 1.10,
L2078:         shroudScaleY: 0.94,
L2079:         shroudScaleZ: 0.40,
L2080:       }
L2081:       brace = {
L2082:         upperY: hipY * 0.84,
L2083:         legY: hipY,
L2084:         uRx: -0.68,
L2085:         uRy: -0.04,
L2086:         uRz: 0.06,
L2087:         nRx: 0.14,
L2088:         nRz: -0.04,
L2089:         hRx: 0.10,
L2090:         hRy: -0.12,
L2091:         hRz: 0.04,
L2092:         lArmRx: 0.42,
L2093:         lArmRz: -0.28,
L2094:         rArmRx: 0.38,
L2095:         rArmRz: 0.30,
L2096:         lElbRx: -0.34,
L2097:         rElbRx: -0.32,
L2098:         lWrRx: 0.16,
L2099:         rWrRx: 0.16,
L2100:         lLegRx: -0.46,
L2101:         lLegRz: -0.05,
L2102:         rLegRx: -0.40,
L2103:         rLegRz: 0.06,
L2104:         lKneeRx: 0,
L2105:         rKneeRx: 0,
L2106:         lowerRobeRx: 0,
L2107:         lowerRobeRz: 0,
L2108:         lowerRobeScaleX: 1,
L2109:         lowerRobeScaleY: 1,
L2110:         lowerRobeScaleZ: 1,
L2111:         shroudRx: -0.24,
L2112:         shroudScaleX: 1.06,
L2113:         shroudScaleY: 0.96,
L2114:         shroudScaleZ: 0.70,
L2115:       }
L2116:     } else {
L2117:       // Wraith: loses hover buoyancy and drops fully flat onto the floor
L2118:       rest = {
L2119:         upperY: hipY,
L2120:         legY: hipY,
L2121:         uRx: 0,
L2122:         uRy: 0,
L2123:         uRz: 0,
L2124:         nRx: 0,
L2125:         nRz: 0,
L2126:         hRx: 0,
L2127:         hRy: 0,
L2128:         hRz: 0,
L2129:         lArmRx: 0,
L2130:         lArmRz: 0,
L2131:         rArmRx: 0,
L2132:         rArmRz: 0,
L2133:         lElbRx: 0,
L2134:         rElbRx: 0,
L2135:         lWrRx: 0,
L2136:         rWrRx: 0,
L2137:         lLegRx: 0,
L2138:         lLegRz: 0,
L2139:         rLegRx: 0,
L2140:         rLegRz: 0,
L2141:         lKneeRx: 0,
L2142:         rKneeRx: 0,
L2143:         lowerRobeRx: 0,
L2144:         lowerRobeRz: 0,
L2145:         lowerRobeScaleX: 1,
L2146:         lowerRobeScaleY: 1,
L2147:         lowerRobeScaleZ: 1,
L2148:         shroudRx: 0,
L2149:         shroudScaleX: 1,
L2150:         shroudScaleY: 1,
L2151:         shroudScaleZ: 1,
L2152:       }
L2153:       stagger = {
L2154:         upperY: hipY * 0.86,
L2155:         legY: hipY,
L2156:         uRx: -0.60,
L2157:         uRy: 0.10,
L2158:         uRz: 0.12,
L2159:         nRx: 0.20,
L2160:         nRz: -0.08,
L2161:         hRx: 0.22,
L2162:         hRy: 0.18,
L2163:         hRz: -0.12,
L2164:         lArmRx: 0.58,
L2165:         lArmRz: -0.54,
L2166:         rArmRx: 0.50,
L2167:         rArmRz: 0.50,
L2168:         lElbRx: -0.46,
L2169:         rElbRx: -0.40,
L2170:         lWrRx: 0.12,
L2171:         rWrRx: 0.12,
L2172:         lLegRx: -0.44,
L2173:         lLegRz: -0.08,
L2174:         rLegRx: -0.40,
L2175:         rLegRz: 0.08,
L2176:         lKneeRx: 0,
L2177:         rKneeRx: 0,
L2178:         lowerRobeRx: -0.42,
L2179:         lowerRobeRz: -0.06,
L2180:         lowerRobeScaleX: 1.04,
L2181:         lowerRobeScaleY: 0.94,
L2182:         lowerRobeScaleZ: 0.62,
L2183:         shroudRx: 0,
L2184:         shroudScaleX: 1,
L2185:         shroudScaleY: 1,
L2186:         shroudScaleZ: 1,
L2187:       }
L2188:       prone = {
L2189:         upperY: 0.145,
L2190:         legY: hipY,
L2191:         uRx: -1.52 + holdBreath * 0.012,
L2192:         uRy: 0.08,
L2193:         uRz: 0.10 + holdDrift * 0.010,
L2194:         nRx: 0.18 + holdBreath * 0.012,
L2195:         nRz: -0.08,
L2196:         hRx: 0.14 + holdBreath * 0.012,
L2197:         hRy: 0.44 + holdDrift * 0.024,
L2198:         hRz: -0.12,
L2199:         lArmRx: 0.06,
L2200:         lArmRz: -1.08 + holdDrift * 0.012,
L2201:         rArmRx: 0.06,
L2202:         rArmRz: 1.00 - holdDrift * 0.012,
L2203:         lElbRx: -0.18,
L2204:         rElbRx: -0.22,
L2205:         lWrRx: 0.06,
L2206:         rWrRx: 0.06,
L2207:         lLegRx: -0.14,
L2208:         lLegRz: -0.10,
L2209:         rLegRx: -0.12,
L2210:         rLegRz: 0.12,
L2211:         lKneeRx: 0,
L2212:         rKneeRx: 0,
L2213:         lowerRobeRx: -0.18,
L2214:         lowerRobeRz: -0.05,
L2215:         lowerRobeScaleX: 1.08,
L2216:         lowerRobeScaleY: 0.92,
L2217:         lowerRobeScaleZ: 0.30,
L2218:         shroudRx: 0,
L2219:         shroudScaleX: 1,
L2220:         shroudScaleY: 1,
L2221:         shroudScaleZ: 1,
L2222:       }
L2223:       brace = {
L2224:         upperY: hipY * 0.80,
L2225:         legY: hipY,
L2226:         uRx: -0.70,
L2227:         uRy: 0.05,
L2228:         uRz: 0.06,
L2229:         nRx: 0.12,
L2230:         nRz: -0.04,
L2231:         hRx: 0.10,
L2232:         hRy: 0.12,
L2233:         hRz: -0.04,
L2234:         lArmRx: 0.46,
L2235:         lArmRz: -0.32,
L2236:         rArmRx: 0.44,
L2237:         rArmRz: 0.32,
L2238:         lElbRx: -0.38,
L2239:         rElbRx: -0.36,
L2240:         lWrRx: 0.14,
L2241:         rWrRx: 0.14,
L2242:         lLegRx: -0.46,
L2243:         lLegRz: -0.04,
L2244:         rLegRx: -0.42,
L2245:         rLegRz: 0.06,
L2246:         lKneeRx: 0,
L2247:         rKneeRx: 0,
L2248:         lowerRobeRx: -0.44,
L2249:         lowerRobeRz: -0.04,
L2250:         lowerRobeScaleX: 1.04,
L2251:         lowerRobeScaleY: 0.95,
L2252:         lowerRobeScaleZ: 0.62,
L2253:         shroudRx: 0,
L2254:         shroudScaleX: 1,
L2255:         shroudScaleY: 1,
L2256:         shroudScaleZ: 1,
L2257:       }
L2258:     }
L2259: 
L2260:     // Two-beat weighted fall with damped ground settle, stable prone hold, and two-beat get-up
L2261:     const collapseNorm = collapseDur > 0 ? clampUnit(elapsed / collapseDur) : 1
L2262:     const recoverNorm =
L2263:       elapsed > recoverStart && recoverDur > 0
L2264:         ? clampUnit((elapsed - recoverStart) / recoverDur)
L2265:         : 0
L2266: 
L2267:     // Subtle damped ground impact bounce at the very end of the fall (never sinks below prone floor height)
L2268:     const impactSettleLift =
L2269:       elapsed < collapseDur && collapseNorm > 0.84
L2270:         ? Math.sin(((collapseNorm - 0.84) / 0.16) * Math.PI) * 0.022 * motionScale
L2271:         : 0
L2272: 
L2273:     const blendTrack = (startVal, staggerVal, proneVal, braceVal, restVal) => {
L2274:       if (elapsed < collapseDur) {
L2275:         if (collapseNorm <= 0.36) {
L2276:           const t = smoothstep01(collapseNorm / 0.36)
L2277:           return startVal + (staggerVal - startVal) * t
L2278:         }
L2279:         // Accelerating gravity drop into floor impact (ease-in-out weighted slam)
L2280:         const rawDrop = clampUnit((collapseNorm - 0.36) / 0.50)
L2281:         const dropT = rawDrop < 0.7 ? (rawDrop / 0.7) * (rawDrop / 0.7) * 0.78 : 0.78 + smoothstep01((rawDrop - 0.7) / 0.3) * 0.22
L2282:         return staggerVal + (proneVal - staggerVal) * dropT
L2283:       }
L2284:       if (elapsed >= recoverStart) {
L2285:         if (recoverNorm <= 0.46) {
L2286:           const t = smoothstep01(recoverNorm / 0.46)
L2287:           return proneVal + (braceVal - proneVal) * t
L2288:         }
L2289:         const t = smoothstep01((recoverNorm - 0.46) / 0.54)
L2290:         return braceVal + (restVal - braceVal) * t
L2291:       }
L2292:       return proneVal
L2293:     }
L2294: 
L2295:     if (rig.upperBodyPivot) {
L2296:       rig.upperBodyPivot.position.y =
L2297:         blendTrack(sp.upperY ?? hipY, stagger.upperY, prone.upperY, brace.upperY, rest.upperY) +
L2298:         impactSettleLift
L2299:       rig.upperBodyPivot.rotation.x = blendTrack(sp.uRx ?? rest.uRx, stagger.uRx, prone.uRx, brace.uRx, rest.uRx)
L2300:       rig.upperBodyPivot.rotation.y = blendTrack(sp.uRy ?? rest.uRy, stagger.uRy, prone.uRy, brace.uRy, rest.uRy)
L2301:       rig.upperBodyPivot.rotation.z = blendTrack(sp.uRz ?? rest.uRz, stagger.uRz, prone.uRz, brace.uRz, rest.uRz)
L2302:     }
L2303:     if (rig.lowerRobePivot) {
L2304:       rig.lowerRobePivot.rotation.x = blendTrack(
L2305:         sp.lowerRobeRx ?? 0,
L2306:         stagger.lowerRobeRx,
L2307:         prone.lowerRobeRx,
L2308:         brace.lowerRobeRx,
L2309:         rest.lowerRobeRx
L2310:       )
L2311:       rig.lowerRobePivot.rotation.z = blendTrack(
L2312:         sp.lowerRobeRz ?? 0,
L2313:         stagger.lowerRobeRz,
L2314:         prone.lowerRobeRz,
L2315:         brace.lowerRobeRz,
L2316:         rest.lowerRobeRz
L2317:       )
L2318:       rig.lowerRobePivot.scale.set(
L2319:         blendTrack(1, stagger.lowerRobeScaleX, prone.lowerRobeScaleX, brace.lowerRobeScaleX, rest.lowerRobeScaleX),
L2320:         blendTrack(1, stagger.lowerRobeScaleY, prone.lowerRobeScaleY, brace.lowerRobeScaleY, rest.lowerRobeScaleY),
L2321:         blendTrack(1, stagger.lowerRobeScaleZ, prone.lowerRobeScaleZ, brace.lowerRobeScaleZ, rest.lowerRobeScaleZ)
L2322:       )
L2323:     }
L2324:     if (rig.shroudPivot) {
L2325:       rig.shroudPivot.rotation.x = blendTrack(0, stagger.shroudRx, prone.shroudRx, brace.shroudRx, rest.shroudRx)
L2326:       rig.shroudPivot.scale.set(
L2327:         blendTrack(1, stagger.shroudScaleX, prone.shroudScaleX, brace.shroudScaleX, rest.shroudScaleX),
L2328:         blendTrack(1, stagger.shroudScaleY, prone.shroudScaleY, brace.shroudScaleY, rest.shroudScaleY),
L2329:         blendTrack(1, stagger.shroudScaleZ, prone.shroudScaleZ, brace.shroudScaleZ, rest.shroudScaleZ)
L2330:       )
L2331:     }
L2332:     if (rig.neckPivot) {
L2333:       rig.neckPivot.rotation.x = blendTrack(sp.nRx ?? 0, stagger.nRx, prone.nRx, brace.nRx, rest.nRx)
L2334:       rig.neckPivot.rotation.y = blendTrack(sp.nRy ?? 0, 0, 0, 0, 0)
L2335:       rig.neckPivot.rotation.z = blendTrack(sp.nRz ?? 0, stagger.nRz, prone.nRz, brace.nRz, rest.nRz)
L2336:     }
L2337:     if (rig.headPivot) {
L2338:       rig.headPivot.rotation.x = blendTrack(sp.hRx ?? 0, stagger.hRx, prone.hRx, brace.hRx, rest.hRx)
L2339:       rig.headPivot.rotation.y = blendTrack(sp.hRy ?? 0, stagger.hRy, prone.hRy, brace.hRy, rest.hRy)
L2340:       rig.headPivot.rotation.z = blendTrack(sp.hRz ?? 0, stagger.hRz, prone.hRz, brace.hRz, rest.hRz)
L2341:     }
L2342:     if (rig.leftArmPivot) {
L2343:       rig.leftArmPivot.rotation.x = blendTrack(sp.lArmRx ?? 0, stagger.lArmRx, prone.lArmRx, brace.lArmRx, rest.lArmRx)
L2344:       rig.leftArmPivot.rotation.y = blendTrack(sp.lArmRy ?? 0, 0, 0, 0, 0)
L2345:       rig.leftArmPivot.rotation.z = blendTrack(sp.lArmRz ?? 0, stagger.lArmRz, prone.lArmRz, brace.lArmRz, rest.lArmRz)
L2346:     }
L2347:     if (rig.rightArmPivot) {
L2348:       rig.rightArmPivot.rotation.x = blendTrack(sp.rArmRx ?? 0, stagger.rArmRx, prone.rArmRx, brace.rArmRx, rest.rArmRx)
L2349:       rig.rightArmPivot.rotation.y = blendTrack(sp.rArmRy ?? 0, 0, 0, 0, 0)
L2350:       rig.rightArmPivot.rotation.z = blendTrack(sp.rArmRz ?? 0, stagger.rArmRz, prone.rArmRz, brace.rArmRz, rest.rArmRz)
L2351:     }
L2352:     if (rig.leftElbowPivot) {
L2353:       rig.leftElbowPivot.rotation.x = blendTrack(sp.lElbRx ?? 0, stagger.lElbRx, prone.lElbRx, brace.lElbRx, rest.lElbRx)
L2354:       rig.leftElbowPivot.rotation.y = blendTrack(sp.lElbRy ?? 0, 0, 0, 0, 0)
L2355:       rig.leftElbowPivot.rotation.z = blendTrack(sp.lElbRz ?? 0, 0, 0, 0, 0)
L2356:     }
L2357:     if (rig.rightElbowPivot) {
L2358:       rig.rightElbowPivot.rotation.x = blendTrack(sp.rElbRx ?? 0, stagger.rElbRx, prone.rElbRx, brace.rElbRx, rest.rElbRx)
L2359:       rig.rightElbowPivot.rotation.y = blendTrack(sp.rElbRy ?? 0, 0, 0, 0, 0)
L2360:       rig.rightElbowPivot.rotation.z = blendTrack(sp.rElbRz ?? 0, 0, 0, 0, 0)
L2361:     }
L2362:     if (rig.leftWristPivot) {
L2363:       rig.leftWristPivot.rotation.x = blendTrack(sp.lWrRx ?? 0, stagger.lWrRx, prone.lWrRx, brace.lWrRx, rest.lWrRx)
L2364:       rig.leftWristPivot.rotation.y = blendTrack(sp.lWrRy ?? 0, 0, 0, 0, 0)
L2365:       rig.leftWristPivot.rotation.z = blendTrack(sp.lWrRz ?? 0, 0, 0, 0, 0)
L2366:     }
L2367:     if (rig.rightWristPivot) {
L2368:       rig.rightWristPivot.rotation.x = blendTrack(sp.rWrRx ?? 0, stagger.rWrRx, prone.rWrRx, brace.rWrRx, rest.rWrRx)
L2369:       rig.rightWristPivot.rotation.y = blendTrack(sp.rWrRy ?? 0, 0, 0, 0, 0)
L2370:       rig.rightWristPivot.rotation.z = blendTrack(sp.rWrRz ?? 0, 0, 0, 0, 0)
L2371:     }
L2372:     if (rig.leftLegPivot) {
L2373:       if (this.type === ENEMY_TYPES.PHANTOM) {
L2374:         rig.leftLegPivot.position.y =
L2375:           blendTrack(sp.lLegY ?? hipY, stagger.legY, prone.legY, brace.legY, rest.legY) +
L2376:           impactSettleLift * 0.5
L2377:       }
L2378:       rig.leftLegPivot.rotation.x = blendTrack(sp.lLegRx ?? 0, stagger.lLegRx, prone.lLegRx, brace.lLegRx, rest.lLegRx)
L2379:       rig.leftLegPivot.rotation.z = blendTrack(sp.lLegRz ?? 0, stagger.lLegRz, prone.lLegRz, brace.lLegRz, rest.lLegRz)
L2380:     }
L2381:     if (rig.rightLegPivot) {
L2382:       if (this.type === ENEMY_TYPES.PHANTOM) {
L2383:         rig.rightLegPivot.position.y =
L2384:           blendTrack(sp.rLegY ?? hipY, stagger.legY, prone.legY, brace.legY, rest.legY) +
L2385:           impactSettleLift * 0.5
L2386:       }
L2387:       rig.rightLegPivot.rotation.x = blendTrack(sp.rLegRx ?? 0, stagger.rLegRx, prone.rLegRx, brace.rLegRx, rest.rLegRx)
L2388:       rig.rightLegPivot.rotation.z = blendTrack(sp.rLegRz ?? 0, stagger.rLegRz, prone.rLegRz, brace.rLegRz, rest.rLegRz)
L2389:     }
L2390:     if (rig.leftKneePivot) {
L2391:       rig.leftKneePivot.rotation.x = Math.min(
L2392:         0,
L2393:         blendTrack(sp.lKneeRx ?? 0, stagger.lKneeRx, prone.lKneeRx, brace.lKneeRx, rest.lKneeRx)
L2394:       )
L2395:     }
L2396:     if (rig.rightKneePivot) {
L2397:       rig.rightKneePivot.rotation.x = Math.min(
L2398:         0,
L2399:         blendTrack(sp.rKneeRx ?? 0, stagger.rKneeRx, prone.rKneeRx, brace.rKneeRx, rest.rKneeRx)
L2400:       )
L2401:     }
L2402:     if (rig.particleUniforms) {
L2403:       rig.particleUniforms.uAlertBoost.value = 0
L2404:     }
L2405:   }
L2406: 
```

## MazeSceneEngine Flare Hit Dispatch & Player Damage / Warding Charm Handler
- **Original Source**: `src/game/three/MazeSceneEngine.js`
- **Reference Copy**: `reference/web-enemies/integration/MazeSceneEngine.js`
- **Line Span**: `L8264-L8335`
- **Notes**: Flare impact on enemy triggering incapacitation, HUD notice, and audio.

```javascript
L8264:   _handleFlareImpactOnEnemy(enemy, point, inheritedLightSlot = null) {
L8265:     const enemyType =
L8266:       normalizeFlareEnemyType(enemy?.getType?.() || enemy?.type) ||
L8267:       enemy?.getType?.() ||
L8268:       enemy?.type ||
L8269:       'wraith'
L8270:     const currentLevel = this._currentMaze?.level ?? 1
L8271:     const durationSec = resolveEnemyIncapacitationDuration(enemyType, currentLevel)
L8272:     const applied = Boolean(enemy?.applyIncapacitation?.(durationSec))
L8273:     this._spawnFlareImpactFlash(point, true, inheritedLightSlot)
L8274:     this.audioEngine?.onFlareImpact?.(point, true, enemyType)
L8275:     if (applied) {
L8276:       this.audioEngine?.onEnemyIncapacitated?.(enemyType, point, enemy?.id ?? null)
L8277:     }
L8278:     const enemyState = enemy?.getIncapacitationState?.() || null
L8279:     const remainingSec = enemyState?.incapacitated ? enemyState.remainingSec : applied ? durationSec : 0
L8280:     const effectiveDurationSec = enemyState?.incapacitated ? enemyState.durationSec : durationSec
L8281:     if (applied) {
L8282:       // Emit one authoritative incapacitation event carrying the complete snapshot list
L8283:       // and update _lastIncapacitatedSyncKey so the HUD does not receive redundant updates.
L8284:       const { snapshots, syncKey } = this._buildIncapacitatedSyncPayload()
L8285:       this._lastIncapacitatedSyncKey = syncKey
L8286:       this._emitFlareStateChange(FLARE_FEEDBACK_TYPES.ENEMY_INCAPACITATED, {
L8287:         eventId: `incap-${this._mazeGenerationToken}-${++this._incapacitationEventSeq}`,
L8288:         enemyId: enemy?.id ?? null,
L8289:         enemyType,
L8290:         incapacitated: true,
L8291:         alreadyIncapacitated: false,
L8292:         durationSec,
L8293:         remainingSec: durationSec,
L8294:         impactPos: { x: point.x, y: point.y, z: point.z },
L8295:         incapacitatedEnemies: snapshots,
L8296:       })
L8297:     } else {
L8298:       this._emitFlareStateChange(FLARE_FEEDBACK_TYPES.HIT, {
L8299:         enemyId: enemy?.id ?? null,
L8300:         enemyType,
L8301:         incapacitated: false,
L8302:         alreadyIncapacitated: true,
L8303:         durationSec: effectiveDurationSec,
L8304:         remainingSec,
L8305:         impactPos: { x: point.x, y: point.y, z: point.z },
L8306:       })
L8307:     }
L8308:     return {
L8309:       hit: true,
L8310:       kind: 'enemy',
L8311:       enemy,
L8312:       enemyType,
L8313:       incapacitated: applied,
L8314:       durationSec: effectiveDurationSec,
L8315:       remainingSec,
L8316:     }
L8317:   }
L8318: 
L8319:   _handleFlareImpactOnEnvironment(point, surfaceKind = 'wall', inheritedLightSlot = null) {
L8320:     this._spawnFlareImpactFlash(point, false, inheritedLightSlot)
L8321:     this.audioEngine?.onFlareImpact?.(point, false, null)
L8322:     this._emitFlareStateChange(FLARE_FEEDBACK_TYPES.MISS, {
L8323:       surfaceKind,
L8324:       impactPos: { x: point.x, y: point.y, z: point.z },
L8325:     })
L8326:     return { hit: true, kind: surfaceKind, enemy: null }
L8327:   }
L8328: 
L8329:   _createFlareProjectileVisual(pos, dir) {
L8330:     const seq = ++this._flareProjectileSeq
L8331:     const visualSlot = this._acquireFlareProjectileVisualSlot()
L8332:     const lightSlot = this._acquireFlareLightSlot()
L8333:     if (lightSlot) {
L8334:       this._configureFlareProjectileLight(lightSlot, pos)
L8335:     }
```

## MazeSceneEngine applyDamage & Active Hiding Controller Interruption
- **Original Source**: `src/game/three/MazeSceneEngine.js`
- **Reference Copy**: `reference/web-enemies/integration/MazeSceneEngine.js`
- **Line Span**: `L8726-L8825`
- **Notes**: Immunity check, Warding Charm absorption, health update, camera shake, and hiding interruption.

```javascript
L8726:   applyDamage(amount, meta = {}) {
L8727:     if (
L8728:       this.isDisposed ||
L8729:       this.isGameOver ||
L8730:       this.hasWon ||
L8731:       this.isSpawnSequenceActive() ||
L8732:       this.isExtractionSequenceActive() ||
L8733:       this.isLevelTransitionActive() ||
L8734:       this._arrivalActive ||
L8735:       this.health <= 0 ||
L8736:       this.damageImmunityTimer > 0
L8737:     ) {
L8738:       return false
L8739:     }
L8740: 
L8741:     const dmg = Math.max(0, Number(amount) || 0)
L8742:     if (dmg <= 0) return false
L8743: 
L8744:     const wardingCount = this._activeEffects?.wardingCharmsCount || 0
L8745:     if (wardingCount > 0) {
L8746:       this._activeEffects = {
L8747:         ...this._activeEffects,
L8748:         wardingCharmsCount: wardingCount - 1,
L8749:       }
L8750:       this.damageImmunityTimer = this.damageImmunityDuration
L8751:       if (meta?.enemyId) {
L8752:         this._abortAnyEnteringHidingController('enemy_hit_during_entry')
L8753:       }
L8754:       if (typeof this._onPlayerDamage === 'function') {
L8755:         this._onPlayerDamage({
L8756:           damage: dmg,
L8757:           health: this.health,
L8758:           maxHealth: this.maxHealth,
L8759:           enemyId: meta?.enemyId || null,
L8760:           hazardId: meta?.hazardId || null,
L8761:           hazardType: meta?.hazardType || null,
L8762:           isGameOver: false,
L8763:           absorbedByWardingCharm: true,
L8764:         })
L8765:       }
L8766:       return false
L8767:     }
L8768: 
L8769:     const prevHealth = this.health
L8770:     const nextHealth = Math.max(0, prevHealth - dmg)
L8771:     const healthDelta = prevHealth - nextHealth
L8772:     if (healthDelta <= 0) return false
L8773: 
L8774:     this.health = nextHealth
L8775:     this.damageImmunityTimer = this.damageImmunityDuration
L8776:     this.damageFeedbackTimer = 0.55
L8777:     this.cameraShakeIntensity =
L8778:       this.cameraShakeEnabled && !this.horrorDirector?.reducedMotion ? 0.28 : 0
L8779: 
L8780:     if (this.furnitureController?.isActive?.()) {
L8781:       this.furnitureController.interruptHandling({ immediate: true, reason: 'damage' })
L8782:     }
L8783:     if (this.pipesController?.isActive?.()) {
L8784:       this.pipesController.interruptHandling({ immediate: true, reason: 'damage' })
L8785:     }
L8786:     if (this.steamRepairController?.isActive?.()) {
L8787:       const activeRepairHazardId =
L8788:         this.steamRepairController.getActiveHazard?.()?.id || null
L8789:       const isSelfSteamTick =
L8790:         Boolean(meta?.hazardId) &&
L8791:         Boolean(activeRepairHazardId) &&
L8792:         meta.hazardId === activeRepairHazardId &&
L8793:         !meta?.enemyId
L8794:       if (!isSelfSteamTick) {
L8795:         this.steamRepairController.interruptRepair({ immediate: true, reason: 'damage' })
L8796:       }
L8797:     }
L8798:     if (this.electricalWiringController?.isActive?.()) {
L8799:       this.electricalWiringController.interruptNeutralize({ immediate: true, reason: 'damage' })
L8800:     }
L8801:     if (this.floorGrateController?.isActive?.()) {
L8802:       this.floorGrateController.interruptSecure({ immediate: true, reason: 'damage' })
L8803:     }
L8804:     if (this.wallCollapseController?.isActive?.()) {
L8805:       this.wallCollapseController.interruptClear({ immediate: true, reason: 'damage' })
L8806:     }
L8807:     if (this.waterTankController?.isActive?.()) {
L8808:       this.waterTankController.interruptClear({ immediate: true, reason: 'damage' })
L8809:     }
L8810:     if (this.suspendedMachineryController?.isActive?.()) {
L8811:       this.suspendedMachineryController.interruptClear({ immediate: true, reason: 'damage' })
L8812:     }
L8813:     if (this.ventilationDuctController?.isActive?.()) {
L8814:       this.ventilationDuctController.interruptClear({ immediate: true, reason: 'damage' })
L8815:     }
L8816: 
L8817:     const isGameOver = this.health <= 0
L8818:     if (!isGameOver && this.metalCupboardController?.isActive?.()) {
L8819:       this.metalCupboardController.handleDamage({ lethal: false })
L8820:     }
L8821:     if (!isGameOver && this.elevatedPlatformController?.isActive?.()) {
L8822:       this.elevatedPlatformController.handleDamage({ lethal: false })
L8823:     }
L8824:     if (!isGameOver && this.pipeCrawlspaceController?.isActive?.()) {
L8825:       this.pipeCrawlspaceController.handleDamage({ lethal: false })
```
