# Excerpt 07: Rendering, Geometry Pooling, GLSL Shaders & Spatial Audio Pipeline

Verbatim excerpts covering `ENEMY_VISUAL_PRESETS`, Revenant dual `THREE.Points` GLSL shaders, procedural animation loops, pooled GPU resources, `HorrorAudioEngine` enemy concurrency/priority/attenuation, and `audioSynthesis.js` enemy sound recipes.

## ENEMY_VISUAL_PRESETS, Pooled Meshes & Revenant GLSL Particle Shader
- **Original Source**: `src/game/three/buildEnemy.js`
- **Reference Copy**: `reference/web-enemies/rendering/buildEnemy.js`
- **Line Span**: `L1-L426`
- **Notes**: Visual presets and custom GLSL vertex/fragment shader injected via onBeforeCompile.

```javascript
L1: // Procedural 3D enemy builder for Wraith, Phantom, and Revenant archetypes
L2: import * as THREE from 'three'
L3: import { gridToWorld } from '../world/worldCoords.js'
L4: import {
L5:   isSharedResource,
L6:   markSharedResource,
L7:   registerSharedPoolClearer,
L8: } from './sharedResources.js'
L9: import {
L10:   buildWraithClawHandGeometry,
L11:   buildWraithForearmGeometry,
L12:   buildWraithHeadAndEyesGeometries,
L13:   buildWraithNeckGeometry,
L14:   buildWraithRobeAndMistGeometries,
L15:   buildWraithTorsoGeometry,
L16:   buildWraithUpperArmGeometry,
L17: } from './wraithGeometry.js'
L18: import {
L19:   buildPhantomForearmGeometry,
L20:   buildPhantomHandGeometry,
L21:   buildPhantomHeadAndEyesGeometries,
L22:   buildPhantomNeckGeometry,
L23:   buildPhantomShinAndFootGeometry,
L24:   buildPhantomSleeveRagGeometry,
L25:   buildPhantomThighTrouserGeometry,
L26:   buildPhantomTorsoGeometries,
L27:   buildPhantomUpperArmGeometry,
L28: } from './phantomGeometry.js'
L29: import {
L30:   buildRevenantForearmGeometry,
L31:   buildRevenantHandGeometry,
L32:   buildRevenantHeadAndEyesGeometries,
L33:   buildRevenantLegShadowGeometry,
L34:   buildRevenantNeckGeometry,
L35:   buildRevenantParticlesGeometries,
L36:   buildRevenantShoulderRagGeometry,
L37:   buildRevenantTorsoGeometries,
L38:   buildRevenantUpperArmGeometry,
L39: } from './revenantGeometry.js'
L40: 
L41: export const ENEMY_PALETTE = {
L42:   chassis: 0x18212e,
L43:   plating: 0x27354b,
L44:   joints: 0x111824,
L45:   spines: 0x3e516e,
L46:   accentHardware: 0x64748b,
L47:   sensorNormal: 0xf59e0b,
L48:   sensorNormalEmissive: 0xd97706,
L49:   sensorAlert: 0xf97316,
L50:   sensorAlertEmissive: 0xea580c,
L51:   sensorChase: 0xef4444,
L52:   sensorChaseEmissive: 0xdc2626,
L53: }
L54: 
L55: export const ENEMY_VISUAL_PRESETS = {
L56:   wraith: {
L57:     scaleX: 1.0,
L58:     scaleY: 1.0,
L59:     scaleZ: 1.0,
L60:     chassis: 0x10141c,
L61:     plating: 0x9ab0c4,
L62:     spines: 0x1a2230,
L63:     hardware: 0x7a96ad,
L64:     sensorNormal: 0x7dd3fc,
L65:     sensorAlert: 0xa5f3fc,
L66:     sensorChase: 0xf43f5e,
L67:     lightDistance: 8.5,
L68:     lightIntensity: 2.2,
L69:   },
L70:   phantom: {
L71:     scaleX: 0.9,
L72:     scaleY: 0.93,
L73:     scaleZ: 0.95,
L74:     chassis: 0x2c2722,
L75:     plating: 0x7b8072,
L76:     spines: 0x1d1a18,
L77:     hardware: 0x64685e,
L78:     sensorNormal: 0x14b8a6,
L79:     sensorAlert: 0xfacc15,
L80:     sensorChase: 0xf43f5e,
L81:     lightDistance: 10.0,
L82:     lightIntensity: 2.4,
L83:   },
L84:   revenant: {
L85:     scaleX: 1.12,
L86:     scaleY: 1.18,
L87:     scaleZ: 1.12,
L88:     chassis: 0x0b0912,
L89:     plating: 0x1a1529,
L90:     spines: 0x2d2444,
L91:     hardware: 0xc4b5fd,
L92:     sensorNormal: 0xf97316,
L93:     sensorAlert: 0xfb923c,
L94:     sensorChase: 0xff1e00,
L95:     lightDistance: 8.0,
L96:     lightIntensity: 2.6,
L97:   },
L98: }
L99: 
L100: export const ENEMY_ARCHETYPE_MODEL_RADII = Object.freeze({
L101:   wraith: 0.55,
L102:   phantom: 0.5,
L103:   revenant: 0.64,
L104: })
L105: 
L106: export const DEFAULT_ENEMY_MODEL_CONFIG = {
L107:   height: 2.15,
L108:   eyeHeight: 1.88,
L109:   radius: 0.55,
L110:   lightIntensity: 2.2,
L111:   lightDistance: 8.5,
L112: }
L113: 
L114: const enemyGeoPool = new Map()
L115: const enemyMatPool = new Map()
L116: 
L117: function getPooledGeometry(key, factory) {
L118:   let geo = enemyGeoPool.get(key)
L119:   if (!geo) {
L120:     geo = markSharedResource(factory())
L121:     enemyGeoPool.set(key, geo)
L122:   }
L123:   return geo
L124: }
L125: 
L126: function getPooledMaterial(key, factory) {
L127:   let mat = enemyMatPool.get(key)
L128:   if (!mat) {
L129:     mat = markSharedResource(factory())
L130:     enemyMatPool.set(key, mat)
L131:   }
L132:   return mat
L133: }
L134: 
L135: export function disposeEnemyPools() {
L136:   for (const geo of enemyGeoPool.values()) {
L137:     geo?.dispose?.()
L138:   }
L139:   enemyGeoPool.clear()
L140: 
L141:   for (const mat of enemyMatPool.values()) {
L142:     mat?.dispose?.()
L143:   }
L144:   enemyMatPool.clear()
L145: }
L146: 
L147: export function getEnemyPoolStats() {
L148:   return {
L149:     geometries: enemyGeoPool.size,
L150:     materials: enemyMatPool.size,
L151:   }
L152: }
L153: 
L154: registerSharedPoolClearer(disposeEnemyPools)
L155: 
L156: function createEnemyMaterials(enemyType, preset) {
L157:   if (enemyType === 'wraith') {
L158:     const chassis = getPooledMaterial(
L159:       'wraith:chassis',
L160:       () =>
L161:         new THREE.MeshStandardMaterial({
L162:           color: preset.chassis,
L163:           roughness: 0.94,
L164:           metalness: 0.02,
L165:           side: THREE.DoubleSide,
L166:           vertexColors: true,
L167:         })
L168:     )
L169: 
L170:     const plating = getPooledMaterial(
L171:       'wraith:plating',
L172:       () =>
L173:         new THREE.MeshStandardMaterial({
L174:           color: preset.plating,
L175:           roughness: 0.72,
L176:           metalness: 0.04,
L177:           vertexColors: true,
L178:         })
L179:     )
L180: 
L181:     const joints = getPooledMaterial(
L182:       'shared:joints',
L183:       () =>
L184:         new THREE.MeshStandardMaterial({
L185:           color: ENEMY_PALETTE.joints,
L186:           roughness: 0.9,
L187:           metalness: 0.12,
L188:         })
L189:     )
L190: 
L191:     const spines = getPooledMaterial(
L192:       'wraith:spines',
L193:       () =>
L194:         new THREE.MeshStandardMaterial({
L195:           color: preset.spines,
L196:           roughness: 0.9,
L197:           metalness: 0.02,
L198:           transparent: true,
L199:           opacity: 0.72,
L200:           depthWrite: false,
L201:           side: THREE.DoubleSide,
L202:           vertexColors: true,
L203:         })
L204:     )
L205: 
L206:     const hardware = getPooledMaterial(
L207:       'wraith:hardware',
L208:       () =>
L209:         new THREE.MeshStandardMaterial({
L210:           color: preset.hardware,
L211:           emissive: 0x1e3a52,
L212:           emissiveIntensity: 0.36,
L213:           roughness: 0.85,
L214:           metalness: 0.0,
L215:           transparent: true,
L216:           opacity: 0.42,
L217:           depthWrite: false,
L218:           side: THREE.DoubleSide,
L219:           vertexColors: true,
L220:         })
L221:     )
L222: 
L223:     // Instance-owned ocular eye material for subtle supernatural glow per AI alert state
L224:     const sensor = new THREE.MeshStandardMaterial({
L225:       color: preset.sensorNormal,
L226:       emissive: preset.sensorNormal,
L227:       emissiveIntensity: 0.85,
L228:       roughness: 0.25,
L229:       metalness: 0.05,
L230:       vertexColors: true,
L231:     })
L232: 
L233:     return { chassis, plating, joints, spines, hardware, sensor }
L234:   }
L235: 
L236:   if (enemyType === 'phantom') {
L237:     const chassis = getPooledMaterial(
L238:       'phantom:chassis',
L239:       () =>
L240:         new THREE.MeshStandardMaterial({
L241:           color: preset.chassis,
L242:           roughness: 0.96,
L243:           metalness: 0.01,
L244:           side: THREE.DoubleSide,
L245:           vertexColors: true,
L246:         })
L247:     )
L248: 
L249:     const plating = getPooledMaterial(
L250:       'phantom:plating',
L251:       () =>
L252:         new THREE.MeshStandardMaterial({
L253:           color: 0xffffff,
L254:           roughness: 0.78,
L255:           metalness: 0.02,
L256:           vertexColors: true,
L257:         })
L258:     )
L259: 
L260:     const joints = getPooledMaterial(
L261:       'shared:joints',
L262:       () =>
L263:         new THREE.MeshStandardMaterial({
L264:           color: ENEMY_PALETTE.joints,
L265:           roughness: 0.9,
L266:           metalness: 0.12,
L267:         })
L268:     )
L269: 
L270:     const spines = getPooledMaterial(
L271:       'phantom:spines',
L272:       () =>
L273:         new THREE.MeshStandardMaterial({
L274:           color: preset.spines,
L275:           roughness: 0.96,
L276:           metalness: 0.0,
L277:           side: THREE.DoubleSide,
L278:           vertexColors: true,
L279:         })
L280:     )
L281: 
L282:     // Instance-owned material for recessed dead cataract eyeballs with muted state tinting
L283:     const sensor = new THREE.MeshStandardMaterial({
L284:       color: preset.sensorNormal,
L285:       emissive: preset.sensorNormal,
L286:       emissiveIntensity: 0.32,
L287:       roughness: 0.42,
L288:       metalness: 0.04,
L289:       vertexColors: true,
L290:     })
L291: 
L292:     return { chassis, plating, joints, spines, hardware: chassis, sensor }
L293:   }
L294: 
L295:   // 'revenant' -> The Revenant (opaque abyssal void core + layered translucent shadow shroud & rising particle shader)
L296:   const chassis = getPooledMaterial(
L297:     'revenant:chassis',
L298:     () =>
L299:       new THREE.MeshStandardMaterial({
L300:         color: preset.chassis,
L301:         roughness: 0.88,
L302:         metalness: 0.04,
L303:         transparent: false,
L304:         vertexColors: true,
L305:       })
L306:   )
L307: 
L308:   const plating = getPooledMaterial(
L309:     'revenant:plating',
L310:     () =>
L311:       new THREE.MeshStandardMaterial({
L312:         color: preset.plating,
L313:         roughness: 0.92,
L314:         metalness: 0.0,
L315:         transparent: true,
L316:         opacity: 0.48,
L317:         depthWrite: false,
L318:         side: THREE.DoubleSide,
L319:         vertexColors: true,
L320:       })
L321:   )
L322: 
L323:   const joints = getPooledMaterial(
L324:     'shared:joints',
L325:     () =>
L326:       new THREE.MeshStandardMaterial({
L327:         color: ENEMY_PALETTE.joints,
L328:         roughness: 0.9,
L329:         metalness: 0.12,
L330:       })
L331:   )
L332: 
L333:   const spines = getPooledMaterial(
L334:     'revenant:spines',
L335:     () =>
L336:       new THREE.MeshStandardMaterial({
L337:         color: preset.spines,
L338:         emissive: 0x160e2a,
L339:         emissiveIntensity: 0.4,
L340:         roughness: 0.8,
L341:         metalness: 0.0,
L342:         transparent: true,
L343:         opacity: 0.36,
L344:         depthWrite: false,
L345:         side: THREE.DoubleSide,
L346:         vertexColors: true,
L347:       })
L348:   )
L349: 
L350:   // Instance-owned additive particle material with per-mote shader drift, rise, and lifecycle fade
L351:   const particleUniforms = {
L352:     uTime: { value: 0 },
L353:     uMotionScale: { value: 1 },
L354:     uAlertBoost: { value: 0 },
L355:   }
L356:   const hardware = new THREE.PointsMaterial({
L357:     size: 0.068,
L358:     sizeAttenuation: true,
L359:     vertexColors: true,
L360:     transparent: true,
L361:     opacity: 0.78,
L362:     depthWrite: false,
L363:     blending: THREE.AdditiveBlending,
L364:   })
L365:   hardware.userData.particleUniforms = particleUniforms
L366:   hardware.onBeforeCompile = (shader) => {
L367:     shader.uniforms.uTime = particleUniforms.uTime
L368:     shader.uniforms.uMotionScale = particleUniforms.uMotionScale
L369:     shader.uniforms.uAlertBoost = particleUniforms.uAlertBoost
L370: 
L371:     shader.vertexShader = shader.vertexShader
L372:       .replace(
L373:         '#include <common>',
L374:         `#include <common>
L375:         attribute float aPhase;
L376:         uniform float uTime;
L377:         uniform float uMotionScale;
L378:         uniform float uAlertBoost;
L379:         varying float vMoteFade;`
L380:       )
L381:       .replace(
L382:         '#include <begin_vertex>',
L383:         `#include <begin_vertex>
L384:         float moteSpeed = (0.18 + uAlertBoost * 0.14) * max(0.2, uMotionScale);
L385:         float moteLife = fract(aPhase + uTime * moteSpeed);
L386:         float cloudMinY = 0.12;
L387:         float cloudSpanY = 1.96;
L388:         float targetY = mod(position.y - cloudMinY + moteLife * cloudSpanY, cloudSpanY) + cloudMinY;
L389:         float swirlAngle = moteLife * 6.2831853 + aPhase * 6.2831853;
L390:         float swirlRadius = (0.045 + 0.032 * uAlertBoost) * uMotionScale;
L391:         transformed.y = targetY;
L392:         transformed.x += cos(swirlAngle) * swirlRadius;
L393:         transformed.z += sin(swirlAngle) * swirlRadius;
L394:         vMoteFade = sin(moteLife * 3.14159265);`
L395:       )
L396: 
L397:     shader.fragmentShader = shader.fragmentShader
L398:       .replace(
L399:         '#include <common>',
L400:         `#include <common>
L401:         uniform float uAlertBoost;
L402:         varying float vMoteFade;`
L403:       )
L404:       .replace(
L405:         '#include <clipping_planes_fragment>',
L406:         `#include <clipping_planes_fragment>
L407:         vec2 cxy = 2.0 * gl_PointCoord - 1.0;
L408:         float r2 = dot(cxy, cxy);
L409:         if (r2 > 1.0) discard;
L410:         diffuseColor.a *= pow(1.0 - r2, 1.8) * vMoteFade * (0.88 + 0.28 * uAlertBoost);`
L411:       )
L412:   }
L413: 
L414:   // Instance-owned material for faint supernatural glowing eyes in shadowed featureless face
L415:   const sensor = new THREE.MeshStandardMaterial({
L416:     color: preset.sensorNormal,
L417:     emissive: preset.sensorNormal,
L418:     emissiveIntensity: 0.95,
L419:     roughness: 0.22,
L420:     metalness: 0.04,
L421:     vertexColors: true,
L422:   })
L423: 
L424:   return { chassis, plating, joints, spines, hardware, sensor, particleUniforms }
L425: }
L426: 
```

## buildEnemy Main Factory, Watcher's Eye Overlay & Resource Disposal
- **Original Source**: `src/game/three/buildEnemy.js`
- **Reference Copy**: `reference/web-enemies/rendering/buildEnemy.js`
- **Line Span**: `L1190-L1639`
- **Notes**: Archetype dispatch, spectral cloud Points construction, reveal wireframe rig, and safe disposal.

```javascript
L1190: /**
L1191:  * Builds a procedural 3D horror enemy character ('wraith' -> The Wraith, 'phantom' -> The Phantom, or 'revenant' -> The Revenant)
L1192:  * with distinct silhouette, geometry, ocular optics, and articulated rig pivots.
L1193:  */
L1194: export function buildEnemy(options = {}) {
L1195:   const enemyType =
L1196:     options?.type && options.type in ENEMY_VISUAL_PRESETS
L1197:       ? options.type
L1198:       : 'wraith'
L1199:   const preset = ENEMY_VISUAL_PRESETS[enemyType]
L1200: 
L1201:   const archetypeRadius =
L1202:     ENEMY_ARCHETYPE_MODEL_RADII[enemyType] ?? DEFAULT_ENEMY_MODEL_CONFIG.radius
L1203: 
L1204:   const config = {
L1205:     ...DEFAULT_ENEMY_MODEL_CONFIG,
L1206:     radius: archetypeRadius,
L1207:     lightIntensity: preset.lightIntensity,
L1208:     lightDistance: preset.lightDistance,
L1209:     ...(options?.config || {}),
L1210:   }
L1211: 
L1212:   const sensorLightEnabled =
L1213:     typeof options?.sensorLightEnabled === 'boolean'
L1214:       ? options.sensorLightEnabled
L1215:       : typeof config.sensorLightEnabled === 'boolean'
L1216:         ? config.sensorLightEnabled
L1217:         : true
L1218: 
L1219:   const root = new THREE.Group()
L1220:   root.name = `maze-enemy-root-${enemyType}-${options?.id || 'default'}`
L1221:   root.visible = options?.visible !== false
L1222: 
L1223:   const rigScaleGroup = new THREE.Group()
L1224:   rigScaleGroup.name = 'maze-enemy-scale-group'
L1225:   rigScaleGroup.scale.set(preset.scaleX, preset.scaleY, preset.scaleZ)
L1226:   root.add(rigScaleGroup)
L1227: 
L1228:   const mats = createEnemyMaterials(enemyType, preset)
L1229: 
L1230:   let rig
L1231:   let modelHeight
L1232: 
L1233:   if (enemyType === 'wraith') {
L1234:     rig = buildWraithRig(rigScaleGroup, mats, sensorLightEnabled, preset, config)
L1235:     modelHeight = 2.28 * preset.scaleY
L1236:   } else if (enemyType === 'phantom') {
L1237:     rig = buildPhantomRig(rigScaleGroup, mats, sensorLightEnabled, preset, config)
L1238:     modelHeight = 1.88 * preset.scaleY
L1239:   } else {
L1240:     rig = buildRevenantRig(rigScaleGroup, mats, sensorLightEnabled, preset, config)
L1241:     modelHeight = 2.14 * preset.scaleY
L1242:   }
L1243: 
L1244:   if (options?.position) {
L1245:     root.position.set(
L1246:       options.position.x || 0,
L1247:       options.position.y || 0,
L1248:       options.position.z || 0
L1249:     )
L1250:   } else if (options?.maze && options?.spawnCell) {
L1251:     const worldPos = gridToWorld(
L1252:       options.spawnCell.row,
L1253:       options.spawnCell.col,
L1254:       options.maze
L1255:     )
L1256:     if (worldPos) {
L1257:       root.position.set(worldPos.x, 0, worldPos.z)
L1258:     }
L1259:   }
L1260: 
L1261:   if (Number.isFinite(options?.yaw)) {
L1262:     root.rotation.y = options.yaw
L1263:   }
L1264: 
L1265:   root.userData = {
L1266:     isEnemyModel: true,
L1267:     enemyType,
L1268:     id: options?.id || enemyType,
L1269:     height: modelHeight,
L1270:     radius: Number.isFinite(config.radius) ? config.radius : archetypeRadius,
L1271:     typePalette: preset,
L1272:     lightConfig: {
L1273:       intensity: config.lightIntensity,
L1274:       distance: config.lightDistance,
L1275:     },
L1276:     _visualState: null,
L1277:     rig,
L1278:   }
L1279: 
L1280:   root.traverse((node) => {
L1281:     if (node.isMesh) {
L1282:       node.castShadow = !node.userData?.skipShadowCasting
L1283:       node.receiveShadow = true
L1284:     }
L1285:   })
L1286: 
L1287:   return root
L1288: }
L1289: 
L1290: /**
L1291:  * Dynamically enables or disables an enemy's localized ocular PointLight in place
L1292:  * without resetting AI state or rebuilding the enemy rig.
L1293:  */
L1294: export function setEnemySensorLightEnabled(enemyGroup, enabled) {
L1295:   const rig = enemyGroup?.userData?.rig
L1296:   if (!rig) return false
L1297:   const want = Boolean(enabled)
L1298:   const existing = rig.sensorLight
L1299: 
L1300:   if (!want) {
L1301:     if (existing) {
L1302:       if (existing.parent) {
L1303:         existing.parent.remove(existing)
L1304:       }
L1305:       existing.dispose?.()
L1306:       rig.sensorLight = null
L1307:     }
L1308:     return false
L1309:   }
L1310: 
L1311:   if (!existing && rig.headPivot) {
L1312:     const preset = enemyGroup.userData.typePalette || ENEMY_VISUAL_PRESETS.wraith
L1313:     const lightCfg = enemyGroup.userData.lightConfig || { intensity: 1.5, distance: 7.5 }
L1314:     const light = new THREE.PointLight(
L1315:       preset.sensorNormal,
L1316:       lightCfg.intensity,
L1317:       lightCfg.distance,
L1318:       2
L1319:     )
L1320:     light.name = 'maze-enemy-sensor-light'
L1321:     if (enemyGroup.userData.enemyType === 'wraith') {
L1322:       light.position.set(0, 0.145, -0.24)
L1323:     } else if (enemyGroup.userData.enemyType === 'phantom') {
L1324:       light.position.set(0, 0.125, -0.22)
L1325:     } else {
L1326:       light.position.set(0, 0.145, -0.22)
L1327:     }
L1328:     rig.headPivot.add(light)
L1329:     rig.sensorLight = light
L1330: 
L1331:     const prevState = enemyGroup.userData._visualState || 'patrol'
L1332:     enemyGroup.userData._visualState = null
L1333:     updateEnemyVisualState(enemyGroup, prevState)
L1334:   }
L1335: 
L1336:   return Boolean(rig.sensorLight)
L1337: }
L1338: 
L1339: function ensureWatchersEyeRevealGroup(enemyGroup) {
L1340:   const rig = enemyGroup?.userData?.rig
L1341:   if (!rig) return null
L1342:   if (enemyGroup.userData.watchersEyeReveal) {
L1343:     return enemyGroup.userData.watchersEyeReveal
L1344:   }
L1345: 
L1346:   const parent = rig.scaleGroup || enemyGroup
L1347:   const group = new THREE.Group()
L1348:   group.name = 'maze-enemy-watchers-eye-reveal'
L1349:   group.visible = false
L1350:   group.userData = { isWatchersEyeReveal: true, skipShadowCasting: true }
L1351: 
L1352:   const hullGeo = getPooledGeometry(
L1353:     'shared:watchersEyeHull',
L1354:     () => new THREE.CapsuleGeometry(0.42, 1.05, 4, 10)
L1355:   )
L1356:   const hullMat = getPooledMaterial(
L1357:     'shared:watchersEyeHullMat',
L1358:     () =>
L1359:       new THREE.MeshBasicMaterial({
L1360:         color: 0xa855f7,
L1361:         transparent: true,
L1362:         opacity: 0.32,
L1363:         depthTest: false,
L1364:         depthWrite: false,
L1365:         fog: false,
L1366:       })
L1367:   )
L1368:   const hullMesh = new THREE.Mesh(hullGeo, hullMat)
L1369:   hullMesh.name = 'watchers-eye-silhouette'
L1370:   hullMesh.position.y = 1.05
L1371:   hullMesh.renderOrder = 60
L1372:   hullMesh.castShadow = false
L1373:   hullMesh.receiveShadow = false
L1374:   hullMesh.userData = { isWatchersEyeReveal: true, skipShadowCasting: true }
L1375:   group.add(hullMesh)
L1376: 
L1377:   const wireGeo = getPooledGeometry('shared:watchersEyeWire', () => {
L1378:     const cap = new THREE.CapsuleGeometry(0.45, 1.08, 4, 10)
L1379:     const edges = new THREE.EdgesGeometry(cap, 22)
L1380:     cap.dispose()
L1381:     return edges
L1382:   })
L1383:   const wireMat = getPooledMaterial(
L1384:     'shared:watchersEyeWireMat',
L1385:     () =>
L1386:       new THREE.LineBasicMaterial({
L1387:         color: 0xf0abfc,
L1388:         transparent: true,
L1389:         opacity: 0.92,
L1390:         depthTest: false,
L1391:         depthWrite: false,
L1392:         fog: false,
L1393:       })
L1394:   )
L1395:   const wireLines = new THREE.LineSegments(wireGeo, wireMat)
L1396:   wireLines.name = 'watchers-eye-wire'
L1397:   wireLines.position.y = 1.05
L1398:   wireLines.renderOrder = 61
L1399:   wireLines.userData = { isWatchersEyeReveal: true, skipShadowCasting: true }
L1400:   group.add(wireLines)
L1401: 
L1402:   const ringGeo = getPooledGeometry(
L1403:     'shared:watchersEyeRing',
L1404:     () => new THREE.TorusGeometry(0.36, 0.032, 6, 20)
L1405:   )
L1406:   const ringMat = getPooledMaterial(
L1407:     'shared:watchersEyeRingMat',
L1408:     () =>
L1409:       new THREE.MeshBasicMaterial({
L1410:         color: 0xfde047,
L1411:         transparent: true,
L1412:         opacity: 0.9,
L1413:         depthTest: false,
L1414:         depthWrite: false,
L1415:         fog: false,
L1416:       })
L1417:   )
L1418:   const beaconRing = new THREE.Mesh(ringGeo, ringMat)
L1419:   beaconRing.name = 'watchers-eye-beacon'
L1420:   beaconRing.position.y = 2.38
L1421:   beaconRing.rotation.x = Math.PI / 2
L1422:   beaconRing.renderOrder = 62
L1423:   beaconRing.castShadow = false
L1424:   beaconRing.receiveShadow = false
L1425:   beaconRing.userData = { isWatchersEyeReveal: true, skipShadowCasting: true }
L1426:   group.add(beaconRing)
L1427: 
L1428:   group.userData.hullMesh = hullMesh
L1429:   group.userData.beaconRing = beaconRing
L1430: 
L1431:   parent.add(group)
L1432:   enemyGroup.userData.watchersEyeReveal = group
L1433:   return group
L1434: }
L1435: 
L1436: /**
L1437:  * Toggles the Watcher's Eye through-wall spectral silhouette & beacon on an enemy.
L1438:  * Distinct from High-Contrast threat outlines and automatically tracks enemy transforms.
L1439:  */
L1440: export function setEnemyWatchersEyeReveal(enemyGroup, revealed, elapsedSec = 0) {
L1441:   if (!enemyGroup?.userData?.rig) return false
L1442:   const want = Boolean(revealed)
L1443:   const existing = enemyGroup.userData.watchersEyeReveal
L1444: 
L1445:   if (!want) {
L1446:     if (existing) {
L1447:       existing.visible = false
L1448:     }
L1449:     return false
L1450:   }
L1451: 
L1452:   const revealGroup = existing || ensureWatchersEyeRevealGroup(enemyGroup)
L1453:   if (!revealGroup) return false
L1454: 
L1455:   revealGroup.visible = true
L1456:   const t = Number.isFinite(elapsedSec) ? elapsedSec : 0
L1457:   const pulse = 1 + 0.12 * Math.sin(t * 5.4)
L1458:   if (revealGroup.userData?.beaconRing) {
L1459:     revealGroup.userData.beaconRing.scale.setScalar(pulse)
L1460:     revealGroup.userData.beaconRing.rotation.z = t * 1.8
L1461:   }
L1462:   if (revealGroup.userData?.hullMesh) {
L1463:     const hullPulse = 1 + 0.03 * Math.sin(t * 4.2)
L1464:     revealGroup.userData.hullMesh.scale.set(hullPulse, 1, hullPulse)
L1465:   }
L1466:   return true
L1467: }
L1468: 
L1469: const _tmpSlowColor = new THREE.Color()
L1470: const _tmpSlowEmissive = new THREE.Color()
L1471: const _tmpTemporalFrostTint = new THREE.Color(0x67e8f9)
L1472: 
L1473: /**
L1474:  * Updates an enemy's ocular sensor color and illumination based on AI alert state.
L1475:  */
L1476: export function updateEnemyVisualState(enemyGroup, state, statusOptions = null) {
L1477:   if (!enemyGroup?.userData?.rig) return
L1478: 
L1479:   const resolvedState = state || 'patrol'
L1480:   const isIncapacitated =
L1481:     Boolean(statusOptions?.incapacitated) || resolvedState === 'incapacitated'
L1482:   const isStunned = !isIncapacitated && Boolean(statusOptions?.stunned)
L1483:   const isSlowed = Boolean(statusOptions?.slowed) && !isStunned && !isIncapacitated
L1484:   const cacheKey = isIncapacitated
L1485:     ? `${resolvedState}:incapacitated`
L1486:     : isStunned
L1487:       ? `${resolvedState}:stunned`
L1488:       : isSlowed
L1489:         ? `${resolvedState}:slowed`
L1490:         : resolvedState
L1491:   if (enemyGroup.userData._visualState === cacheKey) {
L1492:     return
L1493:   }
L1494: 
L1495:   const { sensorMesh, sensorLight } = enemyGroup.userData.rig
L1496:   if (!sensorMesh) return
L1497: 
L1498:   const isWraith = enemyGroup.userData.enemyType === 'wraith'
L1499:   const isPhantom = enemyGroup.userData.enemyType === 'phantom'
L1500:   const isRevenant = enemyGroup.userData.enemyType === 'revenant'
L1501:   const preset = enemyGroup.userData.typePalette || ENEMY_VISUAL_PRESETS.wraith
L1502:   let color
L1503:   let emissive
L1504:   let intensity
L1505:   let eyeEmissiveIntensity
L1506:   let deadEyeEmissiveIntensity
L1507:   let revenantEyeEmissiveIntensity
L1508: 
L1509:   if (isIncapacitated) {
L1510:     color = 0x5c3624
L1511:     emissive = 0x3b1d12
L1512:     intensity = 0.08
L1513:     eyeEmissiveIntensity = 0.14
L1514:     deadEyeEmissiveIntensity = 0.09
L1515:     revenantEyeEmissiveIntensity = 0.14
L1516:   } else if (isStunned) {
L1517:     color = 0x38bdf8
L1518:     emissive = 0x0284c7
L1519:     intensity = 0.25
L1520:     eyeEmissiveIntensity = 0.35
L1521:     deadEyeEmissiveIntensity = 0.2
L1522:     revenantEyeEmissiveIntensity = 0.35
L1523:   } else {
L1524:     switch (resolvedState) {
L1525:       case 'attack':
L1526:         color = 0xff0033
L1527:         emissive = 0xff0022
L1528:         intensity = 3.6
L1529:         eyeEmissiveIntensity = 2.1
L1530:         deadEyeEmissiveIntensity = 1.15
L1531:         revenantEyeEmissiveIntensity = 2.25
L1532:         break
L1533:       case 'chase':
L1534:         color = preset.sensorChase
L1535:         emissive = preset.sensorChase
L1536:         intensity = 2.4
L1537:         eyeEmissiveIntensity = 1.65
L1538:         deadEyeEmissiveIntensity = 0.85
L1539:         revenantEyeEmissiveIntensity = 1.75
L1540:         break
L1541:       case 'investigate':
L1542:       case 'search':
L1543:         color = preset.sensorAlert
L1544:         emissive = preset.sensorAlert
L1545:         intensity = 1.7
L1546:         eyeEmissiveIntensity = 1.15
L1547:         deadEyeEmissiveIntensity = 0.55
L1548:         revenantEyeEmissiveIntensity = 1.25
L1549:         break
L1550:       case 'patrol':
L1551:       case 'idle':
L1552:       default:
L1553:         color = preset.sensorNormal
L1554:         emissive = preset.sensorNormal
L1555:         intensity = 1.1
L1556:         eyeEmissiveIntensity = 0.85
L1557:         deadEyeEmissiveIntensity = 0.32
L1558:         revenantEyeEmissiveIntensity = 0.85
L1559:         break
L1560:     }
L1561:   }
L1562: 
L1563:   _tmpSlowColor.setHex(color)
L1564:   _tmpSlowEmissive.setHex(emissive)
L1565:   if (isSlowed) {
L1566:     // Subtle temporal-frost shift that preserves each archetype's alert palette
L1567:     // (including Phantom's muted cataract eye aesthetic) and restores cleanly on exit.
L1568:     const slowTintMix = isPhantom ? 0.32 : 0.28
L1569:     _tmpSlowColor.lerp(_tmpTemporalFrostTint, slowTintMix)
L1570:     _tmpSlowEmissive.lerp(_tmpTemporalFrostTint, slowTintMix)
L1571:     intensity *= 0.78
L1572:     eyeEmissiveIntensity *= 0.76
L1573:     deadEyeEmissiveIntensity *= 0.74
L1574:     revenantEyeEmissiveIntensity *= 0.76
L1575:   }
L1576: 
L1577:   if (sensorMesh.material) {
L1578:     sensorMesh.material.color.copy(_tmpSlowColor)
L1579:     sensorMesh.material.emissive.copy(_tmpSlowEmissive)
L1580:     if (isWraith) {
L1581:       sensorMesh.material.emissiveIntensity = eyeEmissiveIntensity
L1582:     } else if (isPhantom) {
L1583:       sensorMesh.material.emissiveIntensity = deadEyeEmissiveIntensity
L1584:     } else if (isRevenant) {
L1585:       sensorMesh.material.emissiveIntensity = revenantEyeEmissiveIntensity
L1586:     }
L1587:   }
L1588:   if (sensorLight) {
L1589:     sensorLight.color.copy(_tmpSlowColor)
L1590:     sensorLight.intensity = intensity
L1591:   }
L1592:   enemyGroup.userData._visualState = cacheKey
L1593: }
L1594: 
L1595: /**
L1596:  * Safely disposes instance-owned geometries, materials, and lights owned by an enemy model
L1597:  * without destroying shared pooled geometries/materials.
L1598:  */
L1599: export function disposeEnemy(enemyGroup) {
L1600:   if (!enemyGroup) return false
L1601: 
L1602:   const disposedGeos = new Set()
L1603:   const disposedMats = new Set()
L1604: 
L1605:   enemyGroup.traverse((node) => {
L1606:     if (
L1607:       node.geometry &&
L1608:       !isSharedResource(node.geometry) &&
L1609:       !disposedGeos.has(node.geometry)
L1610:     ) {
L1611:       disposedGeos.add(node.geometry)
L1612:       node.geometry.dispose?.()
L1613:     }
L1614:     if (node.material) {
L1615:       const mats = Array.isArray(node.material) ? node.material : [node.material]
L1616:       for (let i = 0; i < mats.length; i += 1) {
L1617:         const m = mats[i]
L1618:         if (m && !isSharedResource(m) && !disposedMats.has(m)) {
L1619:           disposedMats.add(m)
L1620:           m.dispose?.()
L1621:         }
L1622:       }
L1623:     }
L1624:     if (typeof node.dispose === 'function' && node !== enemyGroup) {
L1625:       node.dispose()
L1626:     }
L1627:   })
L1628: 
L1629:   if (enemyGroup.userData) {
L1630:     enemyGroup.userData.watchersEyeReveal = null
L1631:   }
L1632:   if (enemyGroup.parent) {
L1633:     enemyGroup.parent.remove(enemyGroup)
L1634:   }
L1635:   enemyGroup.clear()
L1636: 
L1637:   return true
L1638: }
L1639: 
```

## Procedural Idle, Patrol, Chase & Shader Uniform Animation Loops
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L4388-L5248`
- **Notes**: Per-archetype skeletal motion and Revenant spectral cloud uniform updates.

```javascript
L4388:   _updateRevenantSpectralEffects(
L4389:     isChase = false,
L4390:     isAlert = false,
L4391:     delta = 0,
L4392:     attackTimeScale = 1.0,
L4393:     isStunned = false
L4394:   ) {
L4395:     const rig = this.mesh?.userData?.rig
L4396:     if (!rig) return
L4397: 
L4398:     const motionScale = this._reducedMotion ? 0.3 : 1.0
L4399:     const timeScale = Number.isFinite(attackTimeScale) ? Math.max(0, attackTimeScale) : 1.0
L4400:     if (delta > 0) {
L4401:       this._spectralTime = (this._spectralTime + delta * timeScale * motionScale) % 1000
L4402:     }
L4403: 
L4404:     const targetAlertBoost = isStunned
L4405:       ? isChase
L4406:         ? 0.35
L4407:         : isAlert
L4408:           ? 0.2
L4409:           : 0.0
L4410:       : isChase
L4411:         ? 1.0
L4412:         : isAlert
L4413:           ? 0.45
L4414:           : 0.0
L4415:     if (delta > 0) {
L4416:       const rate = targetAlertBoost > this._alertBoost ? 8.5 : 3.2
L4417:       const alpha = 1 - Math.exp(-rate * delta)
L4418:       this._alertBoost += (targetAlertBoost - this._alertBoost) * alpha
L4419:     } else if (this._alertBoost === 0 && targetAlertBoost > 0) {
L4420:       this._alertBoost = targetAlertBoost
L4421:     }
L4422:     const boost = Math.max(0, Math.min(1, this._alertBoost))
L4423: 
L4424:     const amp = (0.042 + boost * 0.033) * motionScale
L4425:     const shroudSwingAmp = (0.045 + boost * 0.025) * motionScale
L4426:     const innerRotSpeed = 1.35 + boost * 0.7
L4427:     const innerBobAmp = (0.045 + boost * 0.025) * motionScale
L4428:     const outerRotSpeed = 0.72 + boost * 0.43
L4429:     const outerBobAmp = (0.05 + boost * 0.02) * motionScale
L4430:     const phase = this.hoverPhase
L4431: 
L4432:     if (rig.shroudPivot) {
L4433:       const sx = 1 + Math.sin(phase * 2.15) * amp
L4434:       const sy = 1 + Math.cos(phase * 1.55) * (amp * 0.6)
L4435:       const sz = 1 - Math.sin(phase * 2.15) * amp
L4436:       rig.shroudPivot.scale.set(sx, sy, sz)
L4437:       rig.shroudPivot.rotation.z = Math.sin(phase * 1.35) * shroudSwingAmp
L4438:     }
L4439: 
L4440:     if (rig.particleUniforms) {
L4441:       rig.particleUniforms.uTime.value = this._spectralTime
L4442:       rig.particleUniforms.uMotionScale.value = motionScale
L4443:       rig.particleUniforms.uAlertBoost.value = boost
L4444:     }
L4445: 
L4446:     if (rig.particleInner) {
L4447:       rig.particleInner.visible = Boolean(this._particlesEnabled)
L4448:       if (this._particlesEnabled) {
L4449:         rig.particleInner.rotation.y = phase * innerRotSpeed * motionScale
L4450:         rig.particleInner.position.y = Math.sin(phase * 1.75) * innerBobAmp
L4451:       }
L4452:     }
L4453: 
L4454:     if (rig.particleOuter) {
L4455:       rig.particleOuter.visible = Boolean(this._particlesEnabled)
L4456:       if (this._particlesEnabled) {
L4457:         rig.particleOuter.rotation.y = -phase * outerRotSpeed * motionScale
L4458:         rig.particleOuter.rotation.x = Math.sin(phase * 0.8) * 0.05 * motionScale
L4459:         rig.particleOuter.position.y = Math.cos(phase * 1.2) * outerBobAmp
L4460:       }
L4461:     }
L4462:   }
L4463: 
L4464:   _animateLimbs(phase, amplitude, delta = null) {
L4465:     if (this._skipFarVisualArticulation) return
L4466:     const rig = this.mesh?.userData?.rig
L4467:     if (!rig) return
L4468:     const motionScale = this._reducedMotion ? 0.35 : 1.0
L4469:     const hasDelta = Number.isFinite(delta) && delta > 0
L4470:     const blend = hasDelta ? 1 - Math.exp(-12 * delta) : 1
L4471:     const step = (current, target) => (hasDelta ? current + (target - current) * blend : target)
L4472: 
L4473:     if (this.type === ENEMY_TYPES.WRAITH) {
L4474:       const sinP = Math.sin(phase)
L4475:       const cosP = Math.cos(phase)
L4476:       const isChase = this.state === ENEMY_STATES.CHASE
L4477:       const isAlert =
L4478:         this.state === ENEMY_STATES.INVESTIGATE || this.state === ENEMY_STATES.SEARCH
L4479:       const hipY = rig.restPose?.hipHeight ?? 1.08
L4480: 
L4481:       // Spectral hover float & forward lean (-Z convention: rx < 0 leans forward)
L4482:       if (rig.upperBodyPivot) {
L4483:         const targetY =
L4484:           hipY +
L4485:           Math.sin(this.hoverPhase * (isChase ? 2.4 : 1.25)) *
L4486:             (isChase ? 0.042 : 0.028) *
L4487:             motionScale
L4488:         rig.upperBodyPivot.position.y = step(rig.upperBodyPivot.position.y, targetY)
L4489:         rig.upperBodyPivot.rotation.x = step(
L4490:           rig.upperBodyPivot.rotation.x,
L4491:           isChase ? -0.3 : isAlert ? -0.22 : -0.14
L4492:         )
L4493:         rig.upperBodyPivot.rotation.y = step(rig.upperBodyPivot.rotation.y, 0)
L4494:         rig.upperBodyPivot.rotation.z = step(
L4495:           rig.upperBodyPivot.rotation.z,
L4496:           Math.sin(phase * 0.5) * (isChase ? 0.055 : 0.032) * motionScale
L4497:         )
L4498:       }
L4499: 
L4500:       if (rig.neckPivot) {
L4501:         rig.neckPivot.rotation.x = step(
L4502:           rig.neckPivot.rotation.x,
L4503:           isChase ? -0.16 : isAlert ? -0.2 : -0.12
L4504:         )
L4505:         rig.neckPivot.rotation.y = step(rig.neckPivot.rotation.y, 0)
L4506:         rig.neckPivot.rotation.z = step(
L4507:           rig.neckPivot.rotation.z,
L4508:           Math.sin(this.hoverPhase * 0.7) * 0.07 * motionScale
L4509:         )
L4510:       }
L4511:       if (rig.headPivot) {
L4512:         rig.headPivot.rotation.x = step(
L4513:           rig.headPivot.rotation.x,
L4514:           isChase ? 0.18 : isAlert ? 0.12 : 0.08
L4515:         )
L4516:         if (this.state !== ENEMY_STATES.SEARCH) {
L4517:           rig.headPivot.rotation.y = step(rig.headPivot.rotation.y, 0)
L4518:         }
L4519:         rig.headPivot.rotation.z = step(
L4520:           rig.headPivot.rotation.z,
L4521:           Math.sin(this.hoverPhase * (isChase ? 2.6 : 0.95) + 0.7) *
L4522:             (isChase ? 0.08 : 0.12) *
L4523:             motionScale
L4524:         )
L4525:       }
L4526: 
L4527:       // Dissolving lower mist & shredded robes trail cleanly behind forward glide (-Z front => rx < 0 trails +Z)
L4528:       const trailX = isChase ? -0.32 : isAlert ? -0.24 : -0.2
L4529:       if (rig.leftLegPivot) {
L4530:         rig.leftLegPivot.rotation.x = step(
L4531:           rig.leftLegPivot.rotation.x,
L4532:           trailX + sinP * (amplitude * 0.26)
L4533:         )
L4534:         rig.leftLegPivot.rotation.z = step(
L4535:           rig.leftLegPivot.rotation.z,
L4536:           Math.cos(this.hoverPhase * 1.1) * 0.06 * motionScale
L4537:         )
L4538:       }
L4539:       if (rig.rightLegPivot) {
L4540:         rig.rightLegPivot.rotation.x = step(
L4541:           rig.rightLegPivot.rotation.x,
L4542:           trailX - sinP * (amplitude * 0.3)
L4543:         )
L4544:         rig.rightLegPivot.rotation.z = step(
L4545:           rig.rightLegPivot.rotation.z,
L4546:           -Math.cos(this.hoverPhase * 1.1) * 0.06 * motionScale
L4547:         )
L4548:       }
L4549:       if (rig.lowerRobePivot) {
L4550:         rig.lowerRobePivot.rotation.x = step(
L4551:           rig.lowerRobePivot.rotation.x,
L4552:           isChase ? -0.2 : isAlert ? -0.14 : -0.1
L4553:         )
L4554:         rig.lowerRobePivot.rotation.z = step(rig.lowerRobePivot.rotation.z, -sinP * 0.06)
L4555:       }
L4556: 
L4557:       // Long thin clawed arms reach forward (+rx) when chasing/investigating, with subtle independent wrist motion
L4558:       if (isChase) {
L4559:         if (rig.leftArmPivot) {
L4560:           rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, 0.76 + sinP * 0.22)
L4561:           rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.08)
L4562:         }
L4563:         if (rig.rightArmPivot) {
L4564:           rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, 0.84 - sinP * 0.24)
L4565:           rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.08)
L4566:         }
L4567:         if (rig.leftElbowPivot) {
L4568:           rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.42 + cosP * 0.12)
L4569:         }
L4570:         if (rig.rightElbowPivot) {
L4571:           rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.46 - cosP * 0.1)
L4572:         }
L4573:         if (rig.leftWristPivot) {
L4574:           rig.leftWristPivot.rotation.x = step(
L4575:             rig.leftWristPivot.rotation.x,
L4576:             0.24 + Math.sin(phase * 1.15 + 0.35) * 0.09 * motionScale
L4577:           )
L4578:           rig.leftWristPivot.rotation.z = step(
L4579:             rig.leftWristPivot.rotation.z,
L4580:             Math.cos(this.hoverPhase * 1.45) * 0.065 * motionScale
L4581:           )
L4582:         }
L4583:         if (rig.rightWristPivot) {
L4584:           rig.rightWristPivot.rotation.x = step(
L4585:             rig.rightWristPivot.rotation.x,
L4586:             0.28 - Math.cos(phase * 1.25 + 0.8) * 0.1 * motionScale
L4587:           )
L4588:           rig.rightWristPivot.rotation.z = step(
L4589:             rig.rightWristPivot.rotation.z,
L4590:             -Math.sin(this.hoverPhase * 1.6 + 0.5) * 0.07 * motionScale
L4591:           )
L4592:         }
L4593:       } else if (isAlert) {
L4594:         if (rig.leftArmPivot) {
L4595:           rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, 0.34 - sinP * 0.15)
L4596:           rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.06)
L4597:         }
L4598:         if (rig.rightArmPivot) {
L4599:           rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, 0.38 + sinP * 0.17)
L4600:           rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.06)
L4601:         }
L4602:         if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.56)
L4603:         if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.62)
L4604:         if (rig.leftWristPivot) {
L4605:           rig.leftWristPivot.rotation.x = step(
L4606:             rig.leftWristPivot.rotation.x,
L4607:             0.18 + Math.sin(phase + 0.4) * 0.065 * motionScale
L4608:           )
L4609:           rig.leftWristPivot.rotation.z = step(
L4610:             rig.leftWristPivot.rotation.z,
L4611:             Math.cos(this.hoverPhase * 1.2) * 0.055 * motionScale
L4612:           )
L4613:         }
L4614:         if (rig.rightWristPivot) {
L4615:           rig.rightWristPivot.rotation.x = step(
L4616:             rig.rightWristPivot.rotation.x,
L4617:             0.22 - Math.cos(phase + 0.9) * 0.07 * motionScale
L4618:           )
L4619:           rig.rightWristPivot.rotation.z = step(
L4620:             rig.rightWristPivot.rotation.z,
L4621:             -Math.sin(this.hoverPhase * 1.35 + 0.4) * 0.055 * motionScale
L4622:           )
L4623:         }
L4624:       } else {
L4625:         if (rig.leftArmPivot) {
L4626:           rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, -0.06 + sinP * 0.16)
L4627:           rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.06)
L4628:         }
L4629:         if (rig.rightArmPivot) {
L4630:           rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, -0.03 - sinP * 0.18)
L4631:           rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.06)
L4632:         }
L4633:         if (rig.leftElbowPivot) {
L4634:           rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.34 + cosP * 0.08)
L4635:         }
L4636:         if (rig.rightElbowPivot) {
L4637:           rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.38 - cosP * 0.09)
L4638:         }
L4639:         if (rig.leftWristPivot) {
L4640:           rig.leftWristPivot.rotation.x = step(
L4641:             rig.leftWristPivot.rotation.x,
L4642:             -0.14 + Math.sin(phase + 0.25) * 0.06 * motionScale
L4643:           )
L4644:           rig.leftWristPivot.rotation.z = step(
L4645:             rig.leftWristPivot.rotation.z,
L4646:             Math.cos(this.hoverPhase * 1.05) * 0.048 * motionScale
L4647:           )
L4648:         }
L4649:         if (rig.rightWristPivot) {
L4650:           rig.rightWristPivot.rotation.x = step(
L4651:             rig.rightWristPivot.rotation.x,
L4652:             -0.18 - Math.cos(phase + 0.75) * 0.07 * motionScale
L4653:           )
L4654:           rig.rightWristPivot.rotation.z = step(
L4655:             rig.rightWristPivot.rotation.z,
L4656:             -Math.sin(this.hoverPhase * 1.2 + 0.5) * 0.052 * motionScale
L4657:           )
L4658:         }
L4659:       }
L4660:       if (rig.leftArmPivot) rig.leftArmPivot.rotation.y = step(rig.leftArmPivot.rotation.y, 0)
L4661:       if (rig.rightArmPivot) rig.rightArmPivot.rotation.y = step(rig.rightArmPivot.rotation.y, 0)
L4662:       if (rig.leftElbowPivot) {
L4663:         rig.leftElbowPivot.rotation.y = step(rig.leftElbowPivot.rotation.y, 0)
L4664:         rig.leftElbowPivot.rotation.z = step(rig.leftElbowPivot.rotation.z, 0)
L4665:       }
L4666:       if (rig.rightElbowPivot) {
L4667:         rig.rightElbowPivot.rotation.y = step(rig.rightElbowPivot.rotation.y, 0)
L4668:         rig.rightElbowPivot.rotation.z = step(rig.rightElbowPivot.rotation.z, 0)
L4669:       }
L4670:       if (rig.leftWristPivot) rig.leftWristPivot.rotation.y = step(rig.leftWristPivot.rotation.y, 0)
L4671:       if (rig.rightWristPivot) rig.rightWristPivot.rotation.y = step(rig.rightWristPivot.rotation.y, 0)
L4672:       return
L4673:     }
L4674: 
L4675:     if (this.type === ENEMY_TYPES.PHANTOM) {
L4676:       const sinP = Math.sin(phase)
L4677:       const cosP = Math.cos(phase)
L4678:       const isChase = this.state === ENEMY_STATES.CHASE
L4679:       const isAlert =
L4680:         this.state === ENEMY_STATES.INVESTIGATE || this.state === ENEMY_STATES.SEARCH
L4681:       const hipY = rig.restPose?.hipHeight ?? 0.948
L4682: 
L4683:       // Broken asymmetrical undead limp with anatomically backward knee flexion (knee rx <= 0)
L4684:       if (rig.leftLegPivot) {
L4685:         rig.leftLegPivot.rotation.x = step(
L4686:           rig.leftLegPivot.rotation.x,
L4687:           sinP * (amplitude * 0.66) - 0.06
L4688:         )
L4689:         rig.leftLegPivot.rotation.z = step(rig.leftLegPivot.rotation.z, -0.045)
L4690:       }
L4691:       if (rig.rightLegPivot) {
L4692:         rig.rightLegPivot.rotation.x = step(
L4693:           rig.rightLegPivot.rotation.x,
L4694:           -sinP * (amplitude * 1.06) + 0.04
L4695:         )
L4696:         rig.rightLegPivot.rotation.z = step(rig.rightLegPivot.rotation.z, 0.03)
L4697:       }
L4698:       if (rig.leftKneePivot) {
L4699:         rig.leftKneePivot.rotation.x = step(
L4700:           rig.leftKneePivot.rotation.x,
L4701:           -Math.max(0.08, cosP * 0.22 + 0.22)
L4702:         )
L4703:       }
L4704:       if (rig.rightKneePivot) {
L4705:         rig.rightKneePivot.rotation.x = step(
L4706:           rig.rightKneePivot.rotation.x,
L4707:           -Math.max(0.06, -cosP * (isChase ? 0.56 : 0.44) + 0.16)
L4708:         )
L4709:       }
L4710: 
L4711:       // Forward-hunched twisted scoliotic posture & uneven shoulder roll (-Z: torso rx < 0)
L4712:       if (rig.upperBodyPivot) {
L4713:         const targetY =
L4714:           hipY - Math.max(0, Math.sin(phase + 0.6)) * (isChase ? 0.028 : 0.018)
L4715:         rig.upperBodyPivot.position.y = step(rig.upperBodyPivot.position.y, targetY)
L4716:         rig.upperBodyPivot.rotation.x = step(
L4717:           rig.upperBodyPivot.rotation.x,
L4718:           isChase ? -0.34 : isAlert ? -0.24 : -0.15
L4719:         )
L4720:         rig.upperBodyPivot.rotation.y = step(
L4721:           rig.upperBodyPivot.rotation.y,
L4722:           0.05 + cosP * (isChase ? 0.09 : 0.06)
L4723:         )
L4724:         rig.upperBodyPivot.rotation.z = step(
L4725:           rig.upperBodyPivot.rotation.z,
L4726:           -0.06 + sinP * (isChase ? 0.06 : 0.045)
L4727:         )
L4728:       }
L4729: 
L4730:       // Forward-craned crooked neck & upward counter-pitched gaze (preserve headPivot.rotation.y)
L4731:       if (rig.neckPivot) {
L4732:         rig.neckPivot.rotation.x = step(
L4733:           rig.neckPivot.rotation.x,
L4734:           isChase ? -0.14 : isAlert ? -0.18 : -0.12
L4735:         )
L4736:         rig.neckPivot.rotation.y = step(rig.neckPivot.rotation.y, -0.03)
L4737:         rig.neckPivot.rotation.z = step(
L4738:           rig.neckPivot.rotation.z,
L4739:           0.085 + Math.sin(this.hoverPhase * 0.85) * 0.04 * motionScale
L4740:         )
L4741:       }
L4742:       if (rig.headPivot) {
L4743:         rig.headPivot.rotation.x = step(
L4744:           rig.headPivot.rotation.x,
L4745:           isChase ? 0.22 : isAlert ? 0.15 : 0.1
L4746:         )
L4747:         rig.headPivot.rotation.z = step(
L4748:           rig.headPivot.rotation.z,
L4749:           -0.11 + Math.sin(this.hoverPhase * 1.15) * 0.065 * motionScale
L4750:         )
L4751:       }
L4752: 
L4753:       // Damaged arms reaching forward (+rx) & crooked elbows flexing forward (+rx)
L4754:       if (isChase) {
L4755:         if (rig.leftArmPivot) {
L4756:           rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, 0.74 + sinP * 0.26)
L4757:           rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.06)
L4758:         }
L4759:         if (rig.rightArmPivot) {
L4760:           rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, 0.88 - sinP * 0.28)
L4761:           rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.08)
L4762:         }
L4763:         if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.52 + cosP * 0.14)
L4764:         if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.38 - cosP * 0.14)
L4765:         if (rig.leftWristPivot) {
L4766:           rig.leftWristPivot.rotation.x = step(rig.leftWristPivot.rotation.x, 0.26)
L4767:           rig.leftWristPivot.rotation.z = step(rig.leftWristPivot.rotation.z, 0)
L4768:         }
L4769:         if (rig.rightWristPivot) {
L4770:           rig.rightWristPivot.rotation.x = step(rig.rightWristPivot.rotation.x, 0.22)
L4771:           rig.rightWristPivot.rotation.z = step(rig.rightWristPivot.rotation.z, 0)
L4772:         }
L4773:       } else if (isAlert) {
L4774:         if (rig.leftArmPivot) {
L4775:           rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, 0.24 + sinP * 0.18)
L4776:           rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.07)
L4777:         }
L4778:         if (rig.rightArmPivot) {
L4779:           rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, 0.44 - sinP * 0.18)
L4780:           rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.06)
L4781:         }
L4782:         if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.48)
L4783:         if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.72)
L4784:         if (rig.leftWristPivot) {
L4785:           rig.leftWristPivot.rotation.x = step(rig.leftWristPivot.rotation.x, 0.14)
L4786:           rig.leftWristPivot.rotation.z = step(rig.leftWristPivot.rotation.z, 0)
L4787:         }
L4788:         if (rig.rightWristPivot) {
L4789:           rig.rightWristPivot.rotation.x = step(rig.rightWristPivot.rotation.x, 0.22)
L4790:           rig.rightWristPivot.rotation.z = step(rig.rightWristPivot.rotation.z, 0)
L4791:         }
L4792:       } else {
L4793:         if (rig.leftArmPivot) {
L4794:           rig.leftArmPivot.rotation.x = step(
L4795:             rig.leftArmPivot.rotation.x,
L4796:             -0.04 + sinP * (amplitude * 0.52)
L4797:           )
L4798:           rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.07)
L4799:         }
L4800:         if (rig.rightArmPivot) {
L4801:           rig.rightArmPivot.rotation.x = step(
L4802:             rig.rightArmPivot.rotation.x,
L4803:             0.14 - sinP * (amplitude * 0.72)
L4804:           )
L4805:           rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.06)
L4806:         }
L4807:         if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.26 + cosP * 0.1)
L4808:         if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.62 - cosP * 0.12)
L4809:         if (rig.leftWristPivot) {
L4810:           rig.leftWristPivot.rotation.x = step(rig.leftWristPivot.rotation.x, -0.14)
L4811:           rig.leftWristPivot.rotation.z = step(rig.leftWristPivot.rotation.z, 0)
L4812:         }
L4813:         if (rig.rightWristPivot) {
L4814:           rig.rightWristPivot.rotation.x = step(rig.rightWristPivot.rotation.x, 0.16)
L4815:           rig.rightWristPivot.rotation.z = step(rig.rightWristPivot.rotation.z, 0)
L4816:         }
L4817:       }
L4818:       if (rig.leftArmPivot) rig.leftArmPivot.rotation.y = step(rig.leftArmPivot.rotation.y, 0)
L4819:       if (rig.rightArmPivot) rig.rightArmPivot.rotation.y = step(rig.rightArmPivot.rotation.y, 0)
L4820:       if (rig.leftElbowPivot) {
L4821:         rig.leftElbowPivot.rotation.y = step(rig.leftElbowPivot.rotation.y, 0)
L4822:         rig.leftElbowPivot.rotation.z = step(rig.leftElbowPivot.rotation.z, 0)
L4823:       }
L4824:       if (rig.rightElbowPivot) {
L4825:         rig.rightElbowPivot.rotation.y = step(rig.rightElbowPivot.rotation.y, 0)
L4826:         rig.rightElbowPivot.rotation.z = step(rig.rightElbowPivot.rotation.z, 0)
L4827:       }
L4828:       if (rig.leftWristPivot) rig.leftWristPivot.rotation.y = step(rig.leftWristPivot.rotation.y, 0)
L4829:       if (rig.rightWristPivot) rig.rightWristPivot.rotation.y = step(rig.rightWristPivot.rotation.y, 0)
L4830:       return
L4831:     }
L4832: 
L4833:     if (this.type === ENEMY_TYPES.REVENANT) {
L4834:       const sinP = Math.sin(phase)
L4835:       const cosP = Math.cos(phase)
L4836:       const isChase = this.state === ENEMY_STATES.CHASE
L4837:       const isAlert =
L4838:         this.state === ENEMY_STATES.INVESTIGATE || this.state === ENEMY_STATES.SEARCH
L4839:       const hipY = rig.restPose?.hipHeight ?? 1.05
L4840: 
L4841:       // Tall looming forward apparition glide (-Z: torso/neck rx < 0, head rx > 0)
L4842:       if (rig.upperBodyPivot) {
L4843:         const targetY =
L4844:           hipY +
L4845:           Math.sin(this.hoverPhase * (isChase ? 2.2 : 1.35)) *
L4846:             (isChase ? 0.048 : 0.032) *
L4847:             motionScale
L4848:         rig.upperBodyPivot.position.y = step(rig.upperBodyPivot.position.y, targetY)
L4849:         rig.upperBodyPivot.rotation.x = step(
L4850:           rig.upperBodyPivot.rotation.x,
L4851:           isChase ? -0.26 : isAlert ? -0.19 : -0.11
L4852:         )
L4853:         rig.upperBodyPivot.rotation.y = step(
L4854:           rig.upperBodyPivot.rotation.y,
L4855:           cosP * (isChase ? 0.075 : 0.045)
L4856:         )
L4857:         rig.upperBodyPivot.rotation.z = step(
L4858:           rig.upperBodyPivot.rotation.z,
L4859:           0.035 + sinP * (isChase ? 0.055 : 0.035) * motionScale
L4860:         )
L4861:       }
L4862: 
L4863:       if (rig.neckPivot) {
L4864:         rig.neckPivot.rotation.x = step(
L4865:           rig.neckPivot.rotation.x,
L4866:           isChase ? -0.22 : isAlert ? -0.2 : -0.16
L4867:         )
L4868:         rig.neckPivot.rotation.y = step(rig.neckPivot.rotation.y, 0)
L4869:         rig.neckPivot.rotation.z = step(
L4870:           rig.neckPivot.rotation.z,
L4871:           -0.095 + Math.sin(this.hoverPhase * 0.9) * 0.04 * motionScale
L4872:         )
L4873:       }
L4874:       if (rig.headPivot) {
L4875:         rig.headPivot.rotation.x = step(
L4876:           rig.headPivot.rotation.x,
L4877:           isChase ? 0.2 : isAlert ? 0.14 : 0.1
L4878:         )
L4879:         if (this.state !== ENEMY_STATES.SEARCH) {
L4880:           rig.headPivot.rotation.y = step(rig.headPivot.rotation.y, 0)
L4881:         }
L4882:         rig.headPivot.rotation.z = step(
L4883:           rig.headPivot.rotation.z,
L4884:           0.135 + Math.sin(this.hoverPhase * 1.3 + 0.4) * 0.08 * motionScale
L4885:         )
L4886:       }
L4887: 
L4888:       // Hyper-elongated trailing shadow legs drifting backward (+Z => rx < 0)
L4889:       const legTrail = isChase ? -0.34 : isAlert ? -0.26 : -0.22
L4890:       if (rig.leftLegPivot) {
L4891:         rig.leftLegPivot.rotation.x = step(
L4892:           rig.leftLegPivot.rotation.x,
L4893:           legTrail + sinP * (amplitude * 0.32)
L4894:         )
L4895:         rig.leftLegPivot.rotation.z = step(rig.leftLegPivot.rotation.z, -0.04 + cosP * 0.035)
L4896:       }
L4897:       if (rig.rightLegPivot) {
L4898:         rig.rightLegPivot.rotation.x = step(
L4899:           rig.rightLegPivot.rotation.x,
L4900:           legTrail - sinP * (amplitude * 0.38)
L4901:         )
L4902:         rig.rightLegPivot.rotation.z = step(rig.rightLegPivot.rotation.z, 0.035 - cosP * 0.035)
L4903:       }
L4904: 
L4905:       // Elongated arms reaching forward (+rx) & flexing elbows forward (+rx)
L4906:       if (isChase) {
L4907:         if (rig.leftArmPivot) {
L4908:           rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, 0.74 + sinP * 0.22)
L4909:           rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.1)
L4910:         }
L4911:         if (rig.rightArmPivot) {
L4912:           rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, 0.78 - sinP * 0.2)
L4913:           rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.1)
L4914:         }
L4915:         if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.38 + cosP * 0.1)
L4916:         if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.42 - cosP * 0.1)
L4917:         if (rig.leftWristPivot) {
L4918:           rig.leftWristPivot.rotation.x = step(rig.leftWristPivot.rotation.x, 0.22)
L4919:           rig.leftWristPivot.rotation.z = step(rig.leftWristPivot.rotation.z, 0)
L4920:         }
L4921:         if (rig.rightWristPivot) {
L4922:           rig.rightWristPivot.rotation.x = step(rig.rightWristPivot.rotation.x, 0.26)
L4923:           rig.rightWristPivot.rotation.z = step(rig.rightWristPivot.rotation.z, 0)
L4924:         }
L4925:       } else if (isAlert) {
L4926:         if (rig.leftArmPivot) {
L4927:           rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, 0.34 - sinP * 0.15)
L4928:           rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.08)
L4929:         }
L4930:         if (rig.rightArmPivot) {
L4931:           rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, 0.38 + sinP * 0.16)
L4932:           rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.09)
L4933:         }
L4934:         if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.48)
L4935:         if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.52)
L4936:         if (rig.leftWristPivot) {
L4937:           rig.leftWristPivot.rotation.x = step(rig.leftWristPivot.rotation.x, 0.14)
L4938:           rig.leftWristPivot.rotation.z = step(rig.leftWristPivot.rotation.z, 0)
L4939:         }
L4940:         if (rig.rightWristPivot) {
L4941:           rig.rightWristPivot.rotation.x = step(rig.rightWristPivot.rotation.x, 0.18)
L4942:           rig.rightWristPivot.rotation.z = step(rig.rightWristPivot.rotation.z, 0)
L4943:         }
L4944:       } else {
L4945:         if (rig.leftArmPivot) {
L4946:           rig.leftArmPivot.rotation.x = step(
L4947:             rig.leftArmPivot.rotation.x,
L4948:             -0.05 + sinP * (amplitude * 0.4)
L4949:           )
L4950:           rig.leftArmPivot.rotation.z = step(rig.leftArmPivot.rotation.z, -0.08)
L4951:         }
L4952:         if (rig.rightArmPivot) {
L4953:           rig.rightArmPivot.rotation.x = step(
L4954:             rig.rightArmPivot.rotation.x,
L4955:             -0.03 - sinP * (amplitude * 0.44)
L4956:           )
L4957:           rig.rightArmPivot.rotation.z = step(rig.rightArmPivot.rotation.z, 0.09)
L4958:         }
L4959:         if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.x = step(rig.leftElbowPivot.rotation.x, 0.32 + cosP * 0.08)
L4960:         if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.x = step(rig.rightElbowPivot.rotation.x, 0.36 - cosP * 0.08)
L4961:         if (rig.leftWristPivot) {
L4962:           rig.leftWristPivot.rotation.x = step(rig.leftWristPivot.rotation.x, -0.14)
L4963:           rig.leftWristPivot.rotation.z = step(rig.leftWristPivot.rotation.z, 0)
L4964:         }
L4965:         if (rig.rightWristPivot) {
L4966:           rig.rightWristPivot.rotation.x = step(rig.rightWristPivot.rotation.x, -0.16)
L4967:           rig.rightWristPivot.rotation.z = step(rig.rightWristPivot.rotation.z, 0)
L4968:         }
L4969:       }
L4970:       if (rig.leftArmPivot) rig.leftArmPivot.rotation.y = step(rig.leftArmPivot.rotation.y, 0)
L4971:       if (rig.rightArmPivot) rig.rightArmPivot.rotation.y = step(rig.rightArmPivot.rotation.y, 0)
L4972:       if (rig.leftElbowPivot) {
L4973:         rig.leftElbowPivot.rotation.y = step(rig.leftElbowPivot.rotation.y, 0)
L4974:         rig.leftElbowPivot.rotation.z = step(rig.leftElbowPivot.rotation.z, 0)
L4975:       }
L4976:       if (rig.rightElbowPivot) {
L4977:         rig.rightElbowPivot.rotation.y = step(rig.rightElbowPivot.rotation.y, 0)
L4978:         rig.rightElbowPivot.rotation.z = step(rig.rightElbowPivot.rotation.z, 0)
L4979:       }
L4980:       if (rig.leftWristPivot) rig.leftWristPivot.rotation.y = step(rig.leftWristPivot.rotation.y, 0)
L4981:       if (rig.rightWristPivot) rig.rightWristPivot.rotation.y = step(rig.rightWristPivot.rotation.y, 0)
L4982:       return
L4983:     }
L4984: 
L4985:     const sinP = Math.sin(phase)
L4986:     if (rig.leftLegPivot) rig.leftLegPivot.rotation.x = step(rig.leftLegPivot.rotation.x, sinP * amplitude)
L4987:     if (rig.rightLegPivot) rig.rightLegPivot.rotation.x = step(rig.rightLegPivot.rotation.x, -sinP * amplitude)
L4988:     if (rig.leftArmPivot) rig.leftArmPivot.rotation.x = step(rig.leftArmPivot.rotation.x, -sinP * (amplitude * 0.8) + 0.15)
L4989:     if (rig.rightArmPivot) rig.rightArmPivot.rotation.x = step(rig.rightArmPivot.rotation.x, sinP * (amplitude * 0.8) + 0.15)
L4990:   }
L4991: 
L4992:   _dampLimbs(delta) {
L4993:     if (this._skipFarVisualArticulation) return
L4994:     const rig = this.mesh?.userData?.rig
L4995:     if (!rig) return
L4996:     const decay = Math.exp(-12 * delta)
L4997:     const blend = 1 - Math.exp(-8 * delta)
L4998:     const motionScale = this._reducedMotion ? 0.35 : 1.0
L4999: 
L5000:     if (this.type === ENEMY_TYPES.WRAITH) {
L5001:       const hipY = rig.restPose?.hipHeight ?? 1.08
L5002:       const idleWave = Math.sin(this.hoverPhase * 1.1)
L5003: 
L5004:       if (rig.upperBodyPivot) {
L5005:         const targetY = hipY + idleWave * 0.028 * motionScale
L5006:         rig.upperBodyPivot.position.y += (targetY - rig.upperBodyPivot.position.y) * blend
L5007:         rig.upperBodyPivot.rotation.x += (-0.08 - rig.upperBodyPivot.rotation.x) * blend
L5008:         rig.upperBodyPivot.rotation.y += (0 - rig.upperBodyPivot.rotation.y) * blend
L5009:         rig.upperBodyPivot.rotation.z +=
L5010:           (Math.sin(this.hoverPhase * 0.5) * 0.025 * motionScale - rig.upperBodyPivot.rotation.z) *
L5011:           blend
L5012:       }
L5013:       if (rig.lowerRobePivot) {
L5014:         rig.lowerRobePivot.rotation.x += (-0.06 - rig.lowerRobePivot.rotation.x) * blend
L5015:         rig.lowerRobePivot.rotation.z *= decay
L5016:       }
L5017:       if (rig.neckPivot) {
L5018:         rig.neckPivot.rotation.x += (-0.1 - rig.neckPivot.rotation.x) * blend
L5019:         rig.neckPivot.rotation.y *= decay
L5020:         rig.neckPivot.rotation.z +=
L5021:           (Math.sin(this.hoverPhase * 0.6) * 0.08 * motionScale - rig.neckPivot.rotation.z) * blend
L5022:       }
L5023:       if (rig.headPivot) {
L5024:         rig.headPivot.rotation.x +=
L5025:           (0.06 + Math.sin(this.hoverPhase * 0.8) * 0.03 * motionScale - rig.headPivot.rotation.x) *
L5026:           blend
L5027:         rig.headPivot.rotation.z +=
L5028:           (Math.sin(this.hoverPhase * 1.05 + 0.6) * 0.11 * motionScale - rig.headPivot.rotation.z) *
L5029:           blend
L5030:         if (this.state === ENEMY_STATES.IDLE) {
L5031:           rig.headPivot.rotation.y +=
L5032:             (Math.sin(this.hoverPhase * 0.45) * 0.14 * motionScale - rig.headPivot.rotation.y) *
L5033:             blend
L5034:         } else if (this.state !== ENEMY_STATES.SEARCH) {
L5035:           rig.headPivot.rotation.y += (0 - rig.headPivot.rotation.y) * blend
L5036:         }
L5037:       }
L5038:       if (rig.leftLegPivot) {
L5039:         rig.leftLegPivot.rotation.x +=
L5040:           (-0.04 + idleWave * 0.05 * motionScale - rig.leftLegPivot.rotation.x) * blend
L5041:         rig.leftLegPivot.rotation.z *= decay
L5042:       }
L5043:       if (rig.rightLegPivot) {
L5044:         rig.rightLegPivot.rotation.x +=
L5045:           (-0.04 - idleWave * 0.05 * motionScale - rig.rightLegPivot.rotation.x) * blend
L5046:         rig.rightLegPivot.rotation.z *= decay
L5047:       }
L5048:       const targetArmX = 0.08 + Math.sin(this.hoverPhase * 0.8) * 0.04 * motionScale
L5049:       if (rig.leftArmPivot) {
L5050:         rig.leftArmPivot.rotation.x += (targetArmX - rig.leftArmPivot.rotation.x) * blend
L5051:         rig.leftArmPivot.rotation.y *= decay
L5052:         rig.leftArmPivot.rotation.z += (-0.06 - rig.leftArmPivot.rotation.z) * blend
L5053:       }
L5054:       if (rig.rightArmPivot) {
L5055:         rig.rightArmPivot.rotation.x += (targetArmX - rig.rightArmPivot.rotation.x) * blend
L5056:         rig.rightArmPivot.rotation.y *= decay
L5057:         rig.rightArmPivot.rotation.z += (0.06 - rig.rightArmPivot.rotation.z) * blend
L5058:       }
L5059:       if (rig.leftElbowPivot) {
L5060:         rig.leftElbowPivot.rotation.x += (0.36 - rig.leftElbowPivot.rotation.x) * blend
L5061:         rig.leftElbowPivot.rotation.y *= decay
L5062:         rig.leftElbowPivot.rotation.z *= decay
L5063:       }
L5064:       if (rig.rightElbowPivot) {
L5065:         rig.rightElbowPivot.rotation.x += (0.38 - rig.rightElbowPivot.rotation.x) * blend
L5066:         rig.rightElbowPivot.rotation.y *= decay
L5067:         rig.rightElbowPivot.rotation.z *= decay
L5068:       }
L5069:       if (rig.leftWristPivot) {
L5070:         const lWrTargetX = -0.16 + Math.sin(this.hoverPhase * 1.3 + 0.4) * 0.055 * motionScale
L5071:         const lWrTargetZ = Math.cos(this.hoverPhase * 0.95) * 0.048 * motionScale
L5072:         rig.leftWristPivot.rotation.x += (lWrTargetX - rig.leftWristPivot.rotation.x) * blend
L5073:         rig.leftWristPivot.rotation.y *= decay
L5074:         rig.leftWristPivot.rotation.z += (lWrTargetZ - rig.leftWristPivot.rotation.z) * blend
L5075:       }
L5076:       if (rig.rightWristPivot) {
L5077:         const rWrTargetX = -0.2 + Math.cos(this.hoverPhase * 1.55 + 1.1) * 0.065 * motionScale
L5078:         const rWrTargetZ = -Math.sin(this.hoverPhase * 1.15 + 0.6) * 0.055 * motionScale
L5079:         rig.rightWristPivot.rotation.x += (rWrTargetX - rig.rightWristPivot.rotation.x) * blend
L5080:         rig.rightWristPivot.rotation.y *= decay
L5081:         rig.rightWristPivot.rotation.z += (rWrTargetZ - rig.rightWristPivot.rotation.z) * blend
L5082:       }
L5083:       return
L5084:     }
L5085: 
L5086:     if (this.type === ENEMY_TYPES.PHANTOM) {
L5087:       const hipY = rig.restPose?.hipHeight ?? 0.948
L5088:       const twitch = Math.sin(this.hoverPhase * 1.15) * motionScale
L5089: 
L5090:       if (rig.upperBodyPivot) {
L5091:         const targetY = hipY + Math.sin(this.hoverPhase * 0.7) * 0.008 * motionScale
L5092:         rig.upperBodyPivot.position.y += (targetY - rig.upperBodyPivot.position.y) * blend
L5093:         rig.upperBodyPivot.rotation.x += (-0.14 - rig.upperBodyPivot.rotation.x) * blend
L5094:         rig.upperBodyPivot.rotation.y += (0.05 - rig.upperBodyPivot.rotation.y) * blend
L5095:         rig.upperBodyPivot.rotation.z +=
L5096:           (-0.055 + Math.sin(this.hoverPhase * 0.65) * 0.015 * motionScale - rig.upperBodyPivot.rotation.z) *
L5097:           blend
L5098:       }
L5099:       if (rig.neckPivot) {
L5100:         rig.neckPivot.rotation.x += (-0.12 - rig.neckPivot.rotation.x) * blend
L5101:         rig.neckPivot.rotation.y += (-0.03 - rig.neckPivot.rotation.y) * blend
L5102:         rig.neckPivot.rotation.z += (0.085 - rig.neckPivot.rotation.z) * blend
L5103:       }
L5104:       if (rig.headPivot) {
L5105:         rig.headPivot.rotation.x += (0.1 + twitch * 0.03 - rig.headPivot.rotation.x) * blend
L5106:         rig.headPivot.rotation.z +=
L5107:           (-0.11 + Math.sin(this.hoverPhase * 0.75 + 0.5) * 0.05 * motionScale - rig.headPivot.rotation.z) *
L5108:           blend
L5109:         if (this.state === ENEMY_STATES.IDLE) {
L5110:           rig.headPivot.rotation.y +=
L5111:             (Math.sin(this.hoverPhase * 0.52) * 0.18 * motionScale - rig.headPivot.rotation.y) *
L5112:             blend
L5113:         } else if (this.state !== ENEMY_STATES.SEARCH) {
L5114:           rig.headPivot.rotation.y += (0 - rig.headPivot.rotation.y) * blend
L5115:         }
L5116:       }
L5117:       if (rig.leftLegPivot) {
L5118:         rig.leftLegPivot.rotation.x += (-0.06 - rig.leftLegPivot.rotation.x) * blend
L5119:         rig.leftLegPivot.rotation.z += (-0.04 - rig.leftLegPivot.rotation.z) * blend
L5120:       }
L5121:       if (rig.rightLegPivot) {
L5122:         rig.rightLegPivot.rotation.x += (0.04 - rig.rightLegPivot.rotation.x) * blend
L5123:         rig.rightLegPivot.rotation.z += (0.025 - rig.rightLegPivot.rotation.z) * blend
L5124:       }
L5125:       if (rig.leftKneePivot) {
L5126:         rig.leftKneePivot.rotation.x += (-0.14 - rig.leftKneePivot.rotation.x) * blend
L5127:       }
L5128:       if (rig.rightKneePivot) {
L5129:         rig.rightKneePivot.rotation.x += (-0.08 - rig.rightKneePivot.rotation.x) * blend
L5130:       }
L5131:       if (rig.leftArmPivot) {
L5132:         rig.leftArmPivot.rotation.x += (-0.06 + twitch * 0.03 - rig.leftArmPivot.rotation.x) * blend
L5133:         rig.leftArmPivot.rotation.y *= decay
L5134:         rig.leftArmPivot.rotation.z += (-0.06 - rig.leftArmPivot.rotation.z) * blend
L5135:       }
L5136:       if (rig.rightArmPivot) {
L5137:         rig.rightArmPivot.rotation.x +=
L5138:           (0.14 - twitch * 0.03 - rig.rightArmPivot.rotation.x) * blend
L5139:         rig.rightArmPivot.rotation.y *= decay
L5140:         rig.rightArmPivot.rotation.z += (0.06 - rig.rightArmPivot.rotation.z) * blend
L5141:       }
L5142:       if (rig.leftElbowPivot) {
L5143:         rig.leftElbowPivot.rotation.x += (0.24 - rig.leftElbowPivot.rotation.x) * blend
L5144:         rig.leftElbowPivot.rotation.y *= decay
L5145:         rig.leftElbowPivot.rotation.z *= decay
L5146:       }
L5147:       if (rig.rightElbowPivot) {
L5148:         rig.rightElbowPivot.rotation.x += (0.58 - rig.rightElbowPivot.rotation.x) * blend
L5149:         rig.rightElbowPivot.rotation.y *= decay
L5150:         rig.rightElbowPivot.rotation.z *= decay
L5151:       }
L5152:       if (rig.leftWristPivot) {
L5153:         rig.leftWristPivot.rotation.x += (-0.14 - rig.leftWristPivot.rotation.x) * blend
L5154:         rig.leftWristPivot.rotation.y *= decay
L5155:         rig.leftWristPivot.rotation.z *= decay
L5156:       }
L5157:       if (rig.rightWristPivot) {
L5158:         rig.rightWristPivot.rotation.x += (0.12 - rig.rightWristPivot.rotation.x) * blend
L5159:         rig.rightWristPivot.rotation.y *= decay
L5160:         rig.rightWristPivot.rotation.z *= decay
L5161:       }
L5162:       return
L5163:     }
L5164: 
L5165:     if (this.type === ENEMY_TYPES.REVENANT) {
L5166:       const hipY = rig.restPose?.hipHeight ?? 1.05
L5167:       const hoverWave = Math.sin(this.hoverPhase * 1.15) * motionScale
L5168: 
L5169:       if (rig.upperBodyPivot) {
L5170:         const targetY = hipY + hoverWave * 0.032
L5171:         rig.upperBodyPivot.position.y += (targetY - rig.upperBodyPivot.position.y) * blend
L5172:         rig.upperBodyPivot.rotation.x += (-0.11 - rig.upperBodyPivot.rotation.x) * blend
L5173:         rig.upperBodyPivot.rotation.y += (0 - rig.upperBodyPivot.rotation.y) * blend
L5174:         rig.upperBodyPivot.rotation.z +=
L5175:           (0.035 + Math.sin(this.hoverPhase * 0.65) * 0.025 * motionScale - rig.upperBodyPivot.rotation.z) *
L5176:           blend
L5177:       }
L5178:       if (rig.neckPivot) {
L5179:         rig.neckPivot.rotation.x += (-0.16 - rig.neckPivot.rotation.x) * blend
L5180:         rig.neckPivot.rotation.y *= decay
L5181:         rig.neckPivot.rotation.z +=
L5182:           (-0.095 + Math.sin(this.hoverPhase * 0.75) * 0.035 * motionScale - rig.neckPivot.rotation.z) *
L5183:           blend
L5184:       }
L5185:       if (rig.headPivot) {
L5186:         rig.headPivot.rotation.x +=
L5187:           (0.1 + Math.sin(this.hoverPhase * 0.85) * 0.035 * motionScale - rig.headPivot.rotation.x) *
L5188:           blend
L5189:         rig.headPivot.rotation.z +=
L5190:           (0.135 + Math.sin(this.hoverPhase * 1.1 + 0.5) * 0.07 * motionScale - rig.headPivot.rotation.z) *
L5191:           blend
L5192:         if (this.state === ENEMY_STATES.IDLE) {
L5193:           rig.headPivot.rotation.y +=
L5194:             (Math.sin(this.hoverPhase * 0.42) * 0.15 * motionScale - rig.headPivot.rotation.y) *
L5195:             blend
L5196:         } else if (this.state !== ENEMY_STATES.SEARCH) {
L5197:           rig.headPivot.rotation.y += (0 - rig.headPivot.rotation.y) * blend
L5198:         }
L5199:       }
L5200:       if (rig.leftLegPivot) {
L5201:         rig.leftLegPivot.rotation.x += (-0.04 + hoverWave * 0.05 - rig.leftLegPivot.rotation.x) * blend
L5202:         rig.leftLegPivot.rotation.z += (-0.04 - rig.leftLegPivot.rotation.z) * blend
L5203:       }
L5204:       if (rig.rightLegPivot) {
L5205:         rig.rightLegPivot.rotation.x += (-0.04 - hoverWave * 0.05 - rig.rightLegPivot.rotation.x) * blend
L5206:         rig.rightLegPivot.rotation.z += (0.035 - rig.rightLegPivot.rotation.z) * blend
L5207:       }
L5208:       const idleArmX = 0.08 + Math.sin(this.hoverPhase * 0.75) * 0.04 * motionScale
L5209:       if (rig.leftArmPivot) {
L5210:         rig.leftArmPivot.rotation.x += (idleArmX - rig.leftArmPivot.rotation.x) * blend
L5211:         rig.leftArmPivot.rotation.y *= decay
L5212:         rig.leftArmPivot.rotation.z += (-0.08 - rig.leftArmPivot.rotation.z) * blend
L5213:       }
L5214:       if (rig.rightArmPivot) {
L5215:         rig.rightArmPivot.rotation.x += (idleArmX - rig.rightArmPivot.rotation.x) * blend
L5216:         rig.rightArmPivot.rotation.y *= decay
L5217:         rig.rightArmPivot.rotation.z += (0.09 - rig.rightArmPivot.rotation.z) * blend
L5218:       }
L5219:       if (rig.leftElbowPivot) {
L5220:         rig.leftElbowPivot.rotation.x += (0.3 - rig.leftElbowPivot.rotation.x) * blend
L5221:         rig.leftElbowPivot.rotation.y *= decay
L5222:         rig.leftElbowPivot.rotation.z *= decay
L5223:       }
L5224:       if (rig.rightElbowPivot) {
L5225:         rig.rightElbowPivot.rotation.x += (0.32 - rig.rightElbowPivot.rotation.x) * blend
L5226:         rig.rightElbowPivot.rotation.y *= decay
L5227:         rig.rightElbowPivot.rotation.z *= decay
L5228:       }
L5229:       if (rig.leftWristPivot) {
L5230:         rig.leftWristPivot.rotation.x += (-0.14 - rig.leftWristPivot.rotation.x) * blend
L5231:         rig.leftWristPivot.rotation.y *= decay
L5232:         rig.leftWristPivot.rotation.z *= decay
L5233:       }
L5234:       if (rig.rightWristPivot) {
L5235:         rig.rightWristPivot.rotation.x += (-0.16 - rig.rightWristPivot.rotation.x) * blend
L5236:         rig.rightWristPivot.rotation.y *= decay
L5237:         rig.rightWristPivot.rotation.z *= decay
L5238:       }
L5239: 
L5240:       return
L5241:     }
L5242: 
L5243:     if (rig.leftLegPivot) rig.leftLegPivot.rotation.x *= decay
L5244:     if (rig.rightLegPivot) rig.rightLegPivot.rotation.x *= decay
L5245:     if (rig.leftArmPivot) rig.leftArmPivot.rotation.x *= decay
L5246:     if (rig.rightArmPivot) rig.rightArmPivot.rotation.x *= decay
L5247:   }
L5248: 
```

## HorrorAudioEngine Enemy Concurrency Limits
- **Original Source**: `src/game/three/HorrorAudioEngine.js`
- **Reference Copy**: `reference/web-enemies/audio/HorrorAudioEngine.js`
- **Line Span**: `L100-L116`
- **Notes**: Cooldowns and max concurrent slot budgets.

```javascript
L100: export const ENEMY_AUDIO_LIMITS = Object.freeze({
L101:   chaseAlertCooldownSec: 2.0,
L102:   investigateAlertCooldownSec: 2.4,
L103:   attackWindupCooldownSec: 0.4,
L104:   stunCooldownSec: 0.25,
L105:   vocalCooldownSec: 5.5,
L106:   breathCooldownSec: 3.5,
L107:   maxConcurrentAlerts: 2,
L108:   maxConcurrentAttacks: 2,
L109:   maxConcurrentStuns: 3,
L110:   maxConcurrentVocals: 1,
L111:   maxConcurrentBreaths: 2,
L112:   maxConcurrentFootsteps: 3,
L113:   maxConcurrentIncap: 3,
L114:   maxActiveEnemyCues: 6,
L115: })
L116: 
```

## HorrorAudioEngine Enemy Cue Update Loop & Priority Eviction
- **Original Source**: `src/game/three/HorrorAudioEngine.js`
- **Reference Copy**: `reference/web-enemies/audio/HorrorAudioEngine.js`
- **Line Span**: `L4108-L4915`
- **Notes**: Sorted listener distance evaluation, edge-triggered alerts/stuns/incap/recovery, footsteps, vocals, breaths, and priority eviction.

```javascript
L4108:     // 2. Enemy state cues, footsteps, and adaptive chase music evaluation
L4109:     let anyChaseOrAttack = false
L4110:     let anyInvestigateOrClose = false
L4111:     let nearestEnemyDist = Infinity
L4112:     const enemies = context.enemies
L4113:     this._ambientEnemyList.length = 0
L4114:     this._sortedEnemiesScratch.length = 0
L4115: 
L4116:     if (enemies) {
L4117:       for (const enemy of enemies) {
L4118:         if (!enemy || enemy.isDisposed) continue
L4119:         this._ambientEnemyList.push(enemy)
L4120:         this._sortedEnemiesScratch.push(enemy)
L4121:       }
L4122: 
L4123:       if (this._sortedEnemiesScratch.length > 1) {
L4124:         const lx = this._listenerPos.x
L4125:         const lz = this._listenerPos.z
L4126:         this._sortedEnemiesScratch.sort((a, b) => {
L4127:           const ap = a.worldPos
L4128:           const bp = b.worldPos
L4129:           const ad = ap ? (ap.x - lx) * (ap.x - lx) + (ap.z - lz) * (ap.z - lz) : Infinity
L4130:           const bd = bp ? (bp.x - lx) * (bp.x - lx) + (bp.z - lz) * (bp.z - lz) : Infinity
L4131:           return ad - bd
L4132:         })
L4133:       }
L4134: 
L4135:       for (let ei = 0; ei < this._sortedEnemiesScratch.length; ei += 1) {
L4136:         const enemy = this._sortedEnemiesScratch[ei]
L4137:         const enemyId = enemy.id
L4138:         const enemyType = enemy.type || 'wraith'
L4139:         const state = enemy.state
L4140:         const worldPos = enemy.worldPos
L4141: 
L4142:         let tracker = this._enemyStateMap.get(enemyId)
L4143:         if (!tracker) {
L4144:           tracker = {
L4145:             lastState: state,
L4146:             wasStunned: false,
L4147:             wasIncapacitated: state === 'incapacitated',
L4148:             lastStunEventId: null,
L4149:             lastStunAt: -10,
L4150:             lastStunRecoveryAt: -10,
L4151:             stepTimer: 0,
L4152:             lastChaseAlertAt: -10,
L4153:             lastInvestigateAlertAt: -10,
L4154:             lastAttackAt: -10,
L4155:             lastVocalAt: -10,
L4156:             lastBreathAt: -10,
L4157:           }
L4158:           this._enemyStateMap.set(enemyId, tracker)
L4159:         }
L4160: 
L4161:         const isCurrentlyIncapacitated = state === 'incapacitated'
L4162:         const isCurrentlyStunned =
L4163:           !isCurrentlyIncapacitated && Boolean(enemy.isStunned || (enemy.stunTimer || 0) > 0)
L4164:         const incomingStunEventId = enemy._lastStunEventId ?? null
L4165:         const hasNewStunEvent =
L4166:           incomingStunEventId !== null &&
L4167:           incomingStunEventId !== undefined &&
L4168:           incomingStunEventId !== tracker.lastStunEventId
L4169: 
L4170:         let distToListener = Infinity
L4171:         if (worldPos) {
L4172:           distToListener = Math.hypot(
L4173:             worldPos.x - this._listenerPos.x,
L4174:             worldPos.z - this._listenerPos.z
L4175:           )
L4176:           if (distToListener < nearestEnemyDist) nearestEnemyDist = distToListener
L4177:         }
L4178: 
L4179:         if (state === 'chase' || state === 'attack') {
L4180:           anyChaseOrAttack = true
L4181:         } else if (state === 'investigate' || state === 'search') {
L4182:           anyInvestigateOrClose = true
L4183:         }
L4184: 
L4185:         if (isCurrentlyIncapacitated) {
L4186:           tracker.wasIncapacitated = true
L4187:         } else if (tracker.wasIncapacitated) {
L4188:           tracker.wasIncapacitated = false
L4189:           this._dispatchEnemyCue({
L4190:             category: ENEMY_AUDIO_CATEGORIES.INCAP_RECOVERY,
L4191:             enemyId,
L4192:             enemyType,
L4193:             worldPos,
L4194:             spatialOptions: {
L4195:               refDistance: 2.0,
L4196:               maxDistance: 20,
L4197:               rolloff: 1.35,
L4198:               ttlMs: 800,
L4199:               targetBus: this.enemyVocalGain || this.effectsGain,
L4200:               sendToReverb: true,
L4201:             },
L4202:             cueName: 'enemy_incap_recovery',
L4203:             cueMeta: { enemyId, enemyType },
L4204:             priority: ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.INCAP_RECOVERY],
L4205:             triggerCue: (dest, onComplete) =>
L4206:               triggerEnemyIncapacitatedCue(this.ctx, dest, this.noiseBuffer, true, enemyType, {
L4207:                 enemyId,
L4208:                 onComplete,
L4209:               }),
L4210:           })
L4211:         }
L4212: 
L4213:         // Edge-triggered Echo Pulse stun entry and single-shot recovery transition cues
L4214:         if (isCurrentlyStunned) {
L4215:           if (
L4216:             (!tracker.wasStunned || hasNewStunEvent) &&
L4217:             this._elapsedSec - tracker.lastStunAt >= ENEMY_AUDIO_LIMITS.stunCooldownSec
L4218:           ) {
L4219:             tracker.lastStunAt = this._elapsedSec
L4220:             this._dispatchEnemyCue({
L4221:               category: ENEMY_AUDIO_CATEGORIES.STUN,
L4222:               enemyId,
L4223:               enemyType,
L4224:               worldPos,
L4225:               spatialOptions: {
L4226:                 refDistance: 2.0,
L4227:                 maxDistance: 20,
L4228:                 rolloff: 1.3,
L4229:                 ttlMs: 800,
L4230:                 targetBus: this.enemyVocalGain || this.effectsGain,
L4231:                 sendToReverb: true,
L4232:               },
L4233:               cueName: 'enemy_stun',
L4234:               cueMeta: {
L4235:                 enemyId,
L4236:                 enemyType,
L4237:                 stunEventId: incomingStunEventId,
L4238:               },
L4239:               priority: ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.STUN],
L4240:               triggerCue: (dest, onComplete) =>
L4241:                 triggerEnemyStunCue(this.ctx, dest, this.noiseBuffer, false, enemyType, {
L4242:                   enemyId,
L4243:                   onComplete,
L4244:                 }),
L4245:             })
L4246:           }
L4247:           tracker.wasStunned = true
L4248:           if (incomingStunEventId !== null && incomingStunEventId !== undefined) {
L4249:             tracker.lastStunEventId = incomingStunEventId
L4250:           }
L4251:         } else if (tracker.wasStunned) {
L4252:           tracker.wasStunned = false
L4253:           tracker.lastStunEventId = null
L4254:           if (
L4255:             this._elapsedSec - tracker.lastStunRecoveryAt >=
L4256:             ENEMY_AUDIO_LIMITS.stunCooldownSec
L4257:           ) {
L4258:             tracker.lastStunRecoveryAt = this._elapsedSec
L4259:             this._dispatchEnemyCue({
L4260:               category: ENEMY_AUDIO_CATEGORIES.STUN_RECOVERY,
L4261:               enemyId,
L4262:               enemyType,
L4263:               worldPos,
L4264:               spatialOptions: {
L4265:                 refDistance: 2.0,
L4266:                 maxDistance: 18,
L4267:                 rolloff: 1.35,
L4268:                 ttlMs: 800,
L4269:                 targetBus: this.enemyVocalGain || this.effectsGain,
L4270:                 sendToReverb: true,
L4271:               },
L4272:               cueName: 'enemy_stun_recovery',
L4273:               cueMeta: { enemyId, enemyType },
L4274:               priority: ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.STUN_RECOVERY],
L4275:               triggerCue: (dest, onComplete) =>
L4276:                 triggerEnemyStunCue(this.ctx, dest, this.noiseBuffer, true, enemyType, {
L4277:                   enemyId,
L4278:                   onComplete,
L4279:                 }),
L4280:             })
L4281:           }
L4282:         }
L4283: 
L4284:         // Edge-triggered state transition cues (never restarted every frame or fired while stunned/incapacitated)
L4285:         if (state !== tracker.lastState) {
L4286:           if (!isCurrentlyStunned && !isCurrentlyIncapacitated) {
L4287:             if (
L4288:               state === 'chase' &&
L4289:               tracker.lastState !== 'attack' &&
L4290:               this._elapsedSec - tracker.lastChaseAlertAt >=
L4291:                 ENEMY_AUDIO_LIMITS.chaseAlertCooldownSec
L4292:             ) {
L4293:               tracker.lastChaseAlertAt = this._elapsedSec
L4294:               this._dispatchEnemyCue({
L4295:                 category: ENEMY_AUDIO_CATEGORIES.ALERT_CHASE,
L4296:                 enemyId,
L4297:                 enemyType,
L4298:                 worldPos,
L4299:                 spatialOptions: { maxDistance: 24, ttlMs: 650 },
L4300:                 cueName: 'enemy_detect_chase',
L4301:                 cueMeta: { enemyId, enemyType },
L4302:                 priority: ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.ALERT_CHASE],
L4303:                 triggerCue: (dest, onComplete) =>
L4304:                   triggerEnemyAlertCue(this.ctx, dest, true, enemyType, {
L4305:                     enemyId,
L4306:                     onComplete,
L4307:                   }),
L4308:               })
L4309:             } else if (
L4310:               state === 'investigate' &&
L4311:               (tracker.lastState === 'patrol' || tracker.lastState === 'idle') &&
L4312:               this._elapsedSec - tracker.lastInvestigateAlertAt >=
L4313:                 ENEMY_AUDIO_LIMITS.investigateAlertCooldownSec
L4314:             ) {
L4315:               tracker.lastInvestigateAlertAt = this._elapsedSec
L4316:               this._dispatchEnemyCue({
L4317:                 category: ENEMY_AUDIO_CATEGORIES.ALERT_INVESTIGATE,
L4318:                 enemyId,
L4319:                 enemyType,
L4320:                 worldPos,
L4321:                 spatialOptions: { maxDistance: 18, ttlMs: 500 },
L4322:                 cueName: 'enemy_detect_investigate',
L4323:                 cueMeta: { enemyId, enemyType },
L4324:                 priority: ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.ALERT_INVESTIGATE],
L4325:                 triggerCue: (dest, onComplete) =>
L4326:                   triggerEnemyAlertCue(this.ctx, dest, false, enemyType, {
L4327:                     enemyId,
L4328:                     onComplete,
L4329:                   }),
L4330:               })
L4331:             } else if (
L4332:               state === 'attack' &&
L4333:               this._elapsedSec - tracker.lastAttackAt >=
L4334:                 ENEMY_AUDIO_LIMITS.attackWindupCooldownSec
L4335:             ) {
L4336:               tracker.lastAttackAt = this._elapsedSec
L4337:               this._dispatchEnemyCue({
L4338:                 category: ENEMY_AUDIO_CATEGORIES.ATTACK_WINDUP,
L4339:                 enemyId,
L4340:                 enemyType,
L4341:                 worldPos,
L4342:                 spatialOptions: {
L4343:                   maxDistance: 16,
L4344:                   ttlMs: 700,
L4345:                   targetBus: this.enemyAttackGain || this.effectsGain,
L4346:                   sendToReverb: false,
L4347:                 },
L4348:                 cueName: 'enemy_attack_windup',
L4349:                 cueMeta: { enemyId, enemyType },
L4350:                 priority: ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.ATTACK_WINDUP],
L4351:                 triggerCue: (dest, onComplete) =>
L4352:                   triggerEnemyAttackCue(this.ctx, dest, this.noiseBuffer, false, enemyType, {
L4353:                     enemyId,
L4354:                     onComplete,
L4355:                   }),
L4356:               })
L4357:             }
L4358:           }
L4359: 
L4360:           tracker.lastState = state
L4361:         }
L4362: 
L4363:         // Positional enemy footsteps while patrolling, investigating, or chasing (only when genuinely moving)
L4364:         const isAliveAndActive = !isCurrentlyStunned && !isCurrentlyIncapacitated
L4365:         let actuallyMoving = isAliveAndActive
L4366:         if (enemy._hasLiveUpdate && typeof enemy.isMovingThisFrame === 'boolean') {
L4367:           actuallyMoving = isAliveAndActive && enemy.isMovingThisFrame
L4368:         }
L4369: 
L4370:         if ((state === 'patrol' || state === 'investigate' || state === 'chase') && actuallyMoving) {
L4371:           const isChasing = state === 'chase'
L4372:           const stepPeriod =
L4373:             enemyType === 'revenant'
L4374:               ? isChasing
L4375:                 ? 0.42
L4376:                 : state === 'investigate'
L4377:                   ? 0.62
L4378:                   : 0.78
L4379:               : enemyType === 'phantom'
L4380:                 ? isChasing
L4381:                   ? 0.22
L4382:                   : state === 'investigate'
L4383:                     ? 0.3
L4384:                     : 0.42
L4385:                 : isChasing
L4386:                   ? 0.28
L4387:                   : state === 'investigate'
L4388:                     ? 0.42
L4389:                     : 0.56
L4390:           const rawSpeedMult = Number(enemy.speedMultiplier)
L4391:           const footstepTimeScale = Number.isFinite(rawSpeedMult)
L4392:             ? Math.max(0.1, Math.min(2.0, rawSpeedMult))
L4393:             : enemy.isTimeSlowed
L4394:               ? 0.5
L4395:               : 1.0
L4396:           tracker.stepTimer += delta * footstepTimeScale
L4397:           if (tracker.stepTimer >= stepPeriod) {
L4398:             tracker.stepTimer = Math.max(0, (tracker.stepTimer - stepPeriod) % stepPeriod)
L4399:             this._dispatchEnemyCue({
L4400:               category: ENEMY_AUDIO_CATEGORIES.FOOTSTEP,
L4401:               enemyId,
L4402:               enemyType,
L4403:               worldPos,
L4404:               spatialOptions: {
L4405:                 refDistance: 2.2,
L4406:                 maxDistance: isChasing ? 24 : 18,
L4407:                 rolloff: 1.25,
L4408:                 wallAttBase: 0.62,
L4409:                 minOcclusionGain: 0.16,
L4410:                 initialBlockedCutoff: 1650,
L4411:                 minLowpassCutoff: 480,
L4412:                 ttlMs: 500,
L4413:               },
L4414:               cueName: 'enemy_footstep',
L4415:               cueMeta: { enemyId, enemyType, isChasing },
L4416:               priority: ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.FOOTSTEP],
L4417:               triggerCue: (dest, onComplete) =>
L4418:                 triggerEnemyFootstep(this.ctx, dest, this.noiseBuffer, isChasing, enemyType, {
L4419:                   enemyId,
L4420:                   onComplete,
L4421:                 }),
L4422:             })
L4423:           }
L4424:         } else {
L4425:           // Reset/damp step phase when stationary, stunned, incapacitated, or attacking so footsteps stop immediately
L4426:           tracker.stepTimer = 0
L4427:         }
L4428: 
L4429:         // Occasional enemy vocalizations during investigate, search, chase, or attack states
L4430:         // No pre-dispatch active-count gate so _acquireEnemyCueSlot can evict distant/lower-priority cues.
L4431:         if (
L4432:           !isCurrentlyStunned &&
L4433:           !isCurrentlyIncapacitated &&
L4434:           (state === 'investigate' || state === 'search' || state === 'chase' || state === 'attack') &&
L4435:           worldPos &&
L4436:           distToListener <= 20.0
L4437:         ) {
L4438:           const isCombat = state === 'chase' || state === 'attack'
L4439:           const vocalCooldown = isCombat
L4440:             ? ENEMY_AUDIO_LIMITS.vocalCooldownSec * 0.55
L4441:             : ENEMY_AUDIO_LIMITS.vocalCooldownSec * 1.1
L4442:           if (this._elapsedSec - tracker.lastVocalAt >= vocalCooldown) {
L4443:             const vocalChance = (isCombat ? 0.05 : 0.025) * Math.max(0.2, 1.0 - distToListener / 20.0)
L4444:             if (this._ambientRng() < vocalChance) {
L4445:               const variantList = isCombat ? ['snarl', 'burst'] : ['growl', 'snarl']
L4446:               const variantIdx = Math.floor(this._ambientRng() * variantList.length)
L4447:               const variant = variantList[Math.max(0, Math.min(variantList.length - 1, variantIdx))]
L4448:               this._dispatchEnemyCue({
L4449:                 category: ENEMY_AUDIO_CATEGORIES.VOCAL,
L4450:                 enemyId,
L4451:                 enemyType,
L4452:                 worldPos,
L4453:                 spatialOptions: {
L4454:                   refDistance: 2.0,
L4455:                   maxDistance: 20,
L4456:                   rolloff: 1.35,
L4457:                   ttlMs: 800,
L4458:                   targetBus: this.enemyVocalGain || this.effectsGain,
L4459:                   sendToReverb: true,
L4460:                 },
L4461:                 cueName: 'enemy_vocal',
L4462:                 cueMeta: { enemyId, enemyType, variant },
L4463:                 priority: ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.VOCAL],
L4464:                 triggerCue: (dest, onComplete) =>
L4465:                   triggerEnemyVocalCue(this.ctx, dest, this.noiseBuffer, enemyType, variant, {
L4466:                     enemyId,
L4467:                     onComplete,
L4468:                   }),
L4469:               })
L4470:               if (!this._lastDispatchRejectedBySlot) {
L4471:                 tracker.lastVocalAt = this._elapsedSec
L4472:               }
L4473:             }
L4474:           }
L4475:         }
L4476: 
L4477:         // Occasional enemy breathing during patrol, investigate, search, or chase states
L4478:         // No pre-dispatch active-count gate so _acquireEnemyCueSlot can evict distant/lower-priority cues.
L4479:         if (
L4480:           !isCurrentlyStunned &&
L4481:           !isCurrentlyIncapacitated &&
L4482:           worldPos &&
L4483:           distToListener <= 16.0 &&
L4484:           (state === 'patrol' || state === 'investigate' || state === 'search' || state === 'chase')
L4485:         ) {
L4486:           const isCombat = state === 'chase'
L4487:           const breathCooldown = isCombat
L4488:             ? ENEMY_AUDIO_LIMITS.breathCooldownSec * 0.65
L4489:             : ENEMY_AUDIO_LIMITS.breathCooldownSec * 1.35
L4490:           const timeSinceVocal = this._elapsedSec - tracker.lastVocalAt
L4491:           let hasActiveVocal = false
L4492:           for (const e of this._activeEnemyCues) {
L4493:             if (
L4494:               e.enemyId === enemyId &&
L4495:               e.category === ENEMY_AUDIO_CATEGORIES.VOCAL &&
L4496:               e?.handle?.isActive?.()
L4497:             ) {
L4498:               hasActiveVocal = true
L4499:               break
L4500:             }
L4501:           }
L4502:           if (
L4503:             timeSinceVocal >= 2.0 &&
L4504:             !hasActiveVocal &&
L4505:             this._elapsedSec - (tracker.lastBreathAt || -10) >= breathCooldown
L4506:           ) {
L4507:             const breathChance = (isCombat ? 0.08 : 0.035) * Math.max(0.2, 1.0 - distToListener / 16.0)
L4508:             if (this._ambientRng() < breathChance) {
L4509:               this._dispatchEnemyCue({
L4510:                 category: ENEMY_AUDIO_CATEGORIES.BREATH,
L4511:                 enemyId,
L4512:                 enemyType,
L4513:                 worldPos,
L4514:                 spatialOptions: {
L4515:                   refDistance: 1.8,
L4516:                   maxDistance: 16,
L4517:                   rolloff: 1.4,
L4518:                   ttlMs: 700,
L4519:                   targetBus: this.enemyVocalGain || this.effectsGain,
L4520:                   sendToReverb: true,
L4521:                 },
L4522:                 cueName: 'enemy_breath',
L4523:                 cueMeta: { enemyId, enemyType },
L4524:                 priority: ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.BREATH],
L4525:                 triggerCue: (dest, onComplete) =>
L4526:                   triggerEnemyBreathCue(this.ctx, dest, this.noiseBuffer, enemyType, {
L4527:                     enemyId,
L4528:                     onComplete,
L4529:                   }),
L4530:               })
L4531:               if (!this._lastDispatchRejectedBySlot) {
L4532:                 tracker.lastBreathAt = this._elapsedSec
L4533:               }
L4534:             }
L4535:           }
L4536:         }
L4537:       }
L4538:       this._sortedEnemiesScratch.length = 0
L4539:     }
L4540: 
L4541:     // Discrete attack hits
L4542:     if (context.attackHits?.length > 0) {
L4543:       for (let i = 0; i < context.attackHits.length; i += 1) {
L4544:         const hit = context.attackHits[i]
L4545:         const hitType = hit.enemyType || 'wraith'
L4546:         this._dispatchEnemyCue({
L4547:           category: ENEMY_AUDIO_CATEGORIES.ATTACK_HIT,
L4548:           enemyId: hit.enemyId,
L4549:           enemyType: hitType,
L4550:           worldPos: hit.position || this._listenerPos,
L4551:           spatialOptions: {
L4552:             maxDistance: 16,
L4553:             ttlMs: 600,
L4554:             targetBus: this.enemyAttackGain || this.effectsGain,
L4555:             sendToReverb: false,
L4556:           },
L4557:           cueName: 'enemy_attack_hit',
L4558:           cueMeta: { enemyId: hit.enemyId, enemyType: hitType },
L4559:           priority: ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.ATTACK_HIT],
L4560:           triggerCue: (dest, onComplete) =>
L4561:             triggerEnemyAttackCue(this.ctx, dest, this.noiseBuffer, true, hitType, {
L4562:               enemyId: hit.enemyId,
L4563:               onComplete,
L4564:             }),
L4565:         })
L4566:       }
L4567:     }
L4568: 
L4569:     // 4. Environmental hazards positional state-change cues
L4570:     const hazards = context.hazards
L4571:     const suppressHazardCuesForSpawn = Boolean(context.isSpawnSequenceActive)
L4572:     if (hazards) {
L4573:       for (const hazard of hazards) {
L4574:         if (!hazard || hazard.isDisposed) continue
L4575:         const prevState = this._hazardStateMap.get(hazard.id)
L4576:         const nextState = hazard.state
L4577:         if (
L4578:           !suppressHazardCuesForSpawn &&
L4579:           prevState !== undefined &&
L4580:           nextState !== prevState &&
L4581:           (nextState === 'warning' || nextState === 'active')
L4582:         ) {
L4583:           const hazardSub = this._resolveHazardSubtitle(hazard.type, nextState)
L4584:           if (hazardSub) {
L4585:             const hazardMaxDistance = 18
L4586:             const { dest, attenuation, isSpatiallyAudible } = this._createPositionalDestination(
L4587:               hazard.worldPos,
L4588:               {
L4589:                 maxDistance: hazardMaxDistance,
L4590:                 ttlMs: 800,
L4591:                 targetBus: this.hazardAudioGain || this.effectsGain,
L4592:                 sendToReverb: false,
L4593:               }
L4594:             )
L4595:             this._recordCue(`hazard_${hazard.type}_${nextState}`, {
L4596:               hazardId: hazard.id,
L4597:               gain: attenuation.gain,
L4598:               distance: attenuation.distance,
L4599:               wallCount: attenuation.wallCount,
L4600:             })
L4601:             if (dest) {
L4602:               triggerHazardCue(this.ctx, dest, this.noiseBuffer, hazard.type, nextState)
L4603:             }
L4604:             if (isSpatiallyAudible) {
L4605:               this._emitSubtitle(
L4606:                 hazardSub.text,
L4607:                 'hazard',
L4608:                 attenuation.distance,
L4609:                 hazardSub.priority,
L4610:                 {
L4611:                   attenuation,
L4612:                   maxDistance: hazardMaxDistance,
L4613:                 }
L4614:               )
L4615:             }
L4616:           }
L4617:         }
L4618:         this._hazardStateMap.set(hazard.id, nextState)
L4619:       }
L4620:     }
L4621: 
L4622:     // 4b. Overhead industrial ceiling light ballast hum & synchronized flicker SFX
L4623:     if (context.ceilingLightsGroup) {
L4624:       this.updateCeilingLights(context.ceilingLightsGroup, context)
L4625:     }
L4626: 
L4627:     // 4c. Unified procedural ambient horror scheduler (calm, spatialized, context-aware)
L4628:     this._updateAmbientHorror(delta, context, anyChaseOrAttack, anyInvestigateOrClose, nearestEnemyDist)
L4629: 
L4630:     // 4d. Independent procedural distant thunder & lightning crack scheduler
L4631:     this._updateThunderAtmosphere(delta, context, anyChaseOrAttack)
L4632: 
L4633:     // 4e. Continuous enclosed subterranean rainfall bed contextual ducking & subtle breath drift
L4634:     this._updateRainAtmosphere(delta, context, anyChaseOrAttack)
L4635: 
L4636:     // 4f. Centralized player breathing cadence & physiological state resolution
L4637:     if (this._playerVoiceController) {
L4638:       if (this.isUnlocked && this._isContextRunning() && this.effectsGain) {
L4639:         const bCtx = this._playerBreathingContext
L4640:         bCtx.playerMotion = motion || null
L4641:         bCtx.stamina = context.stamina
L4642:         bCtx.maxStamina = context.maxStamina
L4643:         bCtx.isExhausted = Boolean(context.isExhausted)
L4644:         bCtx.anyChaseOrAttack = anyChaseOrAttack
L4645:         bCtx.nearestEnemyDist = nearestEnemyDist
L4646:         bCtx.enemies = null
L4647:         this.updatePlayerBreathing(delta, bCtx)
L4648:       } else {
L4649:         this._playerVoiceController.update(delta)
L4650:       }
L4651:     }
L4652: 
L4653:     // 5. Adaptive chase / tension / ambient music mood transition (edge-driven)
L4654:     const desiredMood = anyChaseOrAttack
L4655:       ? MUSIC_MOODS.CHASE
L4656:       : anyInvestigateOrClose
L4657:         ? MUSIC_MOODS.TENSION
L4658:         : MUSIC_MOODS.AMBIENT
L4659: 
L4660:     if (desiredMood !== this._musicMood) {
L4661:       this._musicMood = desiredMood
L4662:       this._musicLayer?.setMood?.(desiredMood)
L4663:       this._recordCue('music_mood_change', { mood: desiredMood })
L4664:     }
L4665:     this._musicLayer?.tick?.(delta)
L4666:   }
L4667: 
L4668:   _getEnemyConcurrencyBucket(category) {
L4669:     if (
L4670:       category === ENEMY_AUDIO_CATEGORIES.ALERT_CHASE ||
L4671:       category === ENEMY_AUDIO_CATEGORIES.ALERT_INVESTIGATE
L4672:     ) {
L4673:       return 'alert'
L4674:     }
L4675:     if (
L4676:       category === ENEMY_AUDIO_CATEGORIES.ATTACK_WINDUP ||
L4677:       category === ENEMY_AUDIO_CATEGORIES.ATTACK_HIT
L4678:     ) {
L4679:       return 'attack'
L4680:     }
L4681:     if (
L4682:       category === ENEMY_AUDIO_CATEGORIES.STUN ||
L4683:       category === ENEMY_AUDIO_CATEGORIES.STUN_RECOVERY
L4684:     ) {
L4685:       return 'stun'
L4686:     }
L4687:     if (category === ENEMY_AUDIO_CATEGORIES.VOCAL) {
L4688:       return 'vocal'
L4689:     }
L4690:     if (category === ENEMY_AUDIO_CATEGORIES.BREATH) {
L4691:       return 'breath'
L4692:     }
L4693:     return 'footstep'
L4694:   }
L4695: 
L4696:   _getEnemyBucketLimit(bucket) {
L4697:     if (bucket === 'alert') return ENEMY_AUDIO_LIMITS.maxConcurrentAlerts
L4698:     if (bucket === 'attack') return ENEMY_AUDIO_LIMITS.maxConcurrentAttacks
L4699:     if (bucket === 'stun') return ENEMY_AUDIO_LIMITS.maxConcurrentStuns
L4700:     if (bucket === 'vocal') return ENEMY_AUDIO_LIMITS.maxConcurrentVocals
L4701:     if (bucket === 'breath') return ENEMY_AUDIO_LIMITS.maxConcurrentBreaths
L4702:     return ENEMY_AUDIO_LIMITS.maxConcurrentFootsteps
L4703:   }
L4704: 
L4705:   _pruneActiveEnemyCues() {
L4706:     if (!this._activeEnemyCues || this._activeEnemyCues.size === 0) return
L4707:     const scratch = this._enemyCueScratch
L4708:     const startIdx = scratch.length
L4709:     for (const entry of this._activeEnemyCues) {
L4710:       if (!entry?.handle?.isActive?.()) {
L4711:         scratch.push(entry)
L4712:       }
L4713:     }
L4714:     if (scratch.length === startIdx) return
L4715:     try {
L4716:       for (let i = startIdx; i < scratch.length; i += 1) {
L4717:         this._stopEnemyCueEntry(scratch[i], { immediate: true })
L4718:       }
L4719:     } finally {
L4720:       scratch.length = startIdx
L4721:     }
L4722:   }
L4723: 
L4724:   _getActiveEnemyCueCount(category = null) {
L4725:     this._pruneActiveEnemyCues()
L4726:     if (!category) return this._activeEnemyCues.size
L4727:     let count = 0
L4728:     for (const entry of this._activeEnemyCues) {
L4729:       if (entry.category === category) count += 1
L4730:     }
L4731:     return count
L4732:   }
L4733: 
L4734:   _evictLowestPriorityEnemyCue(
L4735:     candidates,
L4736:     incomingGain,
L4737:     incomingPriority,
L4738:     bucketFilter = null
L4739:   ) {
L4740:     let victim = null
L4741:     for (const c of candidates) {
L4742:       if (
L4743:         bucketFilter !== null &&
L4744:         this._getEnemyConcurrencyBucket(c.category) !== bucketFilter
L4745:       ) {
L4746:         continue
L4747:       }
L4748:       if (!victim) {
L4749:         victim = c
L4750:         continue
L4751:       }
L4752:       if (c.priority < victim.priority) {
L4753:         victim = c
L4754:       } else if (c.priority === victim.priority && c.gain < victim.gain - 1e-4) {
L4755:         victim = c
L4756:       } else if (
L4757:         c.priority === victim.priority &&
L4758:         Math.abs(c.gain - victim.gain) <= 1e-4 &&
L4759:         c.startedAt < victim.startedAt
L4760:       ) {
L4761:         victim = c
L4762:       }
L4763:     }
L4764:     if (!victim) return false
L4765:     const beatsVictim =
L4766:       incomingPriority > victim.priority ||
L4767:       (incomingPriority === victim.priority && incomingGain > victim.gain + 0.02)
L4768:     if (!beatsVictim) return false
L4769: 
L4770:     this._stopEnemyCueEntry(victim, { immediate: true })
L4771:     return true
L4772:   }
L4773: 
L4774:   _acquireEnemyCueSlot(category, gain = 1, priority = 1) {
L4775:     this._pruneActiveEnemyCues()
L4776:     const bucket = this._getEnemyConcurrencyBucket(category)
L4777:     const bucketLimit = this._getEnemyBucketLimit(bucket)
L4778: 
L4779:     let bucketCount = 0
L4780:     for (const entry of this._activeEnemyCues) {
L4781:       if (this._getEnemyConcurrencyBucket(entry.category) === bucket) {
L4782:         bucketCount += 1
L4783:       }
L4784:     }
L4785:     if (bucketCount >= bucketLimit) {
L4786:       if (
L4787:         !this._evictLowestPriorityEnemyCue(
L4788:           this._activeEnemyCues,
L4789:           gain,
L4790:           priority,
L4791:           bucket
L4792:         )
L4793:       ) {
L4794:         return false
L4795:       }
L4796:     }
L4797: 
L4798:     if (this._activeEnemyCues.size >= ENEMY_AUDIO_LIMITS.maxActiveEnemyCues) {
L4799:       if (
L4800:         !this._evictLowestPriorityEnemyCue(
L4801:           this._activeEnemyCues,
L4802:           gain,
L4803:           priority
L4804:         )
L4805:       ) {
L4806:         return false
L4807:       }
L4808:     }
L4809: 
L4810:     return true
L4811:   }
L4812: 
L4813:   _stopEnemyCueEntry(entry, { immediate = false } = {}) {
L4814:     if (!entry || entry.cleaned) return
L4815:     entry.cleaned = true
L4816:     this._activeEnemyCues.delete(entry)
L4817:     const isImm = Boolean(immediate || this.isDisposed)
L4818:     try {
L4819:       entry.handle?.stop?.({
L4820:         immediate: isImm,
L4821:         delayMs: 45,
L4822:         scheduleDisconnect: isImm
L4823:           ? null
L4824:           : (disconnectFn, delayMs) => {
L4825:               this._scheduleFadeCleanup(disconnectFn, delayMs)
L4826:             },
L4827:       })
L4828:     } catch {
L4829:       // Ignore already-stopped enemy cue handle errors
L4830:     }
L4831:     if (typeof entry.cleanup === 'function') {
L4832:       if (isImm) {
L4833:         try {
L4834:           entry.cleanup()
L4835:         } catch {
L4836:           // Ignore already-cleaned positional destination errors
L4837:         }
L4838:       } else {
L4839:         this._scheduleFadeCleanup(entry.cleanup, 45)
L4840:       }
L4841:     }
L4842:   }
L4843: 
L4844:   _stopActiveEnemyCues({ immediate = false, category = null } = {}) {
L4845:     if (!this._activeEnemyCues || this._activeEnemyCues.size === 0) return
L4846:     const scratch = this._enemyCueScratch
L4847:     const startIdx = scratch.length
L4848:     for (const entry of this._activeEnemyCues) {
L4849:       if (category && entry.category !== category) continue
L4850:       scratch.push(entry)
L4851:     }
L4852:     if (scratch.length === startIdx) return
L4853:     try {
L4854:       for (let i = startIdx; i < scratch.length; i += 1) {
L4855:         this._stopEnemyCueEntry(scratch[i], { immediate })
L4856:       }
L4857:     } finally {
L4858:       scratch.length = startIdx
L4859:     }
L4860:   }
L4861: 
L4862:   _dispatchEnemyCue({
L4863:     category,
L4864:     enemyId,
L4865:     enemyType,
L4866:     worldPos,
L4867:     spatialOptions = {},
L4868:     cueName,
L4869:     cueMeta = {},
L4870:     priority = ENEMY_AUDIO_PRIORITIES[category] ?? 1,
L4871:     triggerCue,
L4872:   }) {
L4873:     this._lastDispatchRejectedBySlot = false
L4874:     const resolvedPriority = Number.isFinite(Number(priority))
L4875:       ? Number(priority)
L4876:       : ENEMY_AUDIO_PRIORITIES[category] ?? 1
L4877:     const previewAttenuation = computeSpatialAudioAttenuation(
L4878:       worldPos,
L4879:       this._listenerPos,
L4880:       this.maze,
L4881:       spatialOptions
L4882:     )
L4883: 
L4884:     const canSynthesize =
L4885:       this.isUnlocked &&
L4886:       this.ctx &&
L4887:       !this.isPaused &&
L4888:       !this._isGameOver &&
L4889:       !this._hasWon &&
L4890:       this._isSpatiallyAudible(previewAttenuation)
L4891: 
L4892:     if (canSynthesize && !this._acquireEnemyCueSlot(category, previewAttenuation.gain, resolvedPriority)) {
L4893:       this._lastDispatchRejectedBySlot = true
L4894:       return false
L4895:     }
L4896: 
L4897:     const entry = {
L4898:       handle: null,
L4899:       cleanup: null,
L4900:       category,
L4901:       enemyId,
L4902:       enemyType,
L4903:       priority: resolvedPriority,
L4904:       gain: previewAttenuation.gain,
L4905:       startedAt: this._elapsedSec,
L4906:       cleaned: false,
L4907:     }
L4908: 
L4909:     const spatial = this._createPositionalDestination(worldPos, {
L4910:       ...spatialOptions,
L4911:       onCleanup: () => {
L4912:         if (entry.cleaned) return
L4913:         entry.cleaned = true
L4914:         this._activeEnemyCues.delete(entry)
L4915:         try {
```

## HorrorAudioEngine Explicit Enemy Event Triggers (Hiding Denied, Flare, Incap, Wake)
- **Original Source**: `src/game/three/HorrorAudioEngine.js`
- **Reference Copy**: `reference/web-enemies/audio/HorrorAudioEngine.js`
- **Line Span**: `L2895-L3145`
- **Notes**: Immediate non-loop event cue triggers.

```javascript
L2895:   onHidingDenied(reason = 'wraith_spotted', worldPos = null) {
L2896:     if (this.isDisposed || this.isPaused) return false
L2897:     const maxDistance = 14
L2898:     const { dest, attenuation } = this._createPositionalDestination(
L2899:       worldPos || this._listenerPos,
L2900:       {
L2901:         maxDistance,
L2902:         ttlMs: 1100,
L2903:         targetBus: this.effectsGain,
L2904:       }
L2905:     )
L2906:     this._recordCue(`hiding_denied_${reason}`, {
L2907:       reason,
L2908:       gain: attenuation.gain,
L2909:     })
L2910:     if (dest) {
L2911:       this._triggerHidingDeniedAudio(dest, reason)
L2912:     }
L2913:     const message =
L2914:       reason === 'revenant_spotted'
L2915:         ? "REVENANT HAS SPOTTED YOU — YOU CAN'T HIDE!"
L2916:         : reason === 'phantom_spotted'
L2917:           ? "PHANTOM HAS DETECTED YOU — YOU CAN'T HIDE!"
L2918:           : "WRAITH IS NEARBY — YOU CAN'T HIDE!"
L2919:     return this._emitSubtitle(message, 'enemy', attenuation.distance, 15, {
L2920:       maxDistance,
L2921:     })
L2922:   }
L2923: 
L2924:   onHazardInteraction(action, hazardType = null, worldPos = null) {
L2925:     if (this.isDisposed || this.isPaused || !action) return
L2926:     const maxDistance = 14
L2927:     const { dest, attenuation } = this._createPositionalDestination(
L2928:       worldPos || this._listenerPos,
L2929:       {
L2930:         maxDistance,
L2931:         ttlMs: 1100,
L2932:         targetBus: this.hazardAudioGain || this.effectsGain,
L2933:       }
L2934:     )
L2935:     this._recordCue(`hazard_interact_${action}`, {
L2936:       hazardType: hazardType || null,
L2937:       action,
L2938:       gain: attenuation.gain,
L2939:     })
L2940:     if (dest) {
L2941:       triggerHazardInteractionCue(this.ctx, dest, this.noiseBuffer, action, hazardType)
L2942:     }
L2943:     const sub = this._resolveHazardInteractionSubtitle(action, hazardType)
L2944:     if (sub && this._isSpatiallyAudible(attenuation)) {
L2945:       this._emitSubtitle(sub.text, 'hazard', attenuation.distance, sub.priority, {
L2946:         maxDistance,
L2947:       })
L2948:     }
L2949:   }
L2950: 
L2951:   stopDuctClearingCues({ immediate = false } = {}) {
L2952:     if (!this._activeDuctClearingCleanups || this._activeDuctClearingCleanups.size === 0) {
L2953:       return false
L2954:     }
L2955:     const entries = Array.from(this._activeDuctClearingCleanups)
L2956:     this._activeDuctClearingCleanups.clear()
L2957:     const now = this.ctx?.currentTime || 0
L2958:     for (const entry of entries) {
L2959:       try {
L2960:         if (!immediate && entry.dest?.gain && this.ctx) {
L2961:           setGainSmooth(entry.dest, 0, now, 0.025)
L2962:           this._scheduleFadeCleanup(() => entry.cleanup?.(), 65)
L2963:         } else {
L2964:           if (entry.dest?.gain) {
L2965:             entry.dest.gain.cancelScheduledValues?.(now)
L2966:             if (typeof entry.dest.gain.setValueAtTime === 'function') {
L2967:               entry.dest.gain.setValueAtTime(0, now)
L2968:             } else {
L2969:               entry.dest.gain.value = 0
L2970:             }
L2971:           }
L2972:           entry.cleanup?.()
L2973:         }
L2974:       } catch {
L2975:         // Ignore already-cleaned node errors
L2976:       }
L2977:     }
L2978:     return true
L2979:   }
L2980: 
L2981:   onDuctClearingStage(stage = 'brace', worldPos = null) {
L2982:     if (this.isDisposed || this.isPaused || this._isGameOver || this._hasWon || !stage) {
L2983:       return
L2984:     }
L2985:     const maxDistance = 12
L2986:     const activeEntry = { cleanup: null, dest: null }
L2987:     const { dest, attenuation, cleanup } = this._createPositionalDestination(
L2988:       worldPos || this._listenerPos,
L2989:       {
L2990:         maxDistance,
L2991:         ttlMs: 900,
L2992:         targetBus: this.hazardAudioGain || this.effectsGain,
L2993:         onCleanup: () => {
L2994:           this._activeDuctClearingCleanups?.delete(activeEntry)
L2995:         },
L2996:       }
L2997:     )
L2998:     this._recordCue(`duct_clear_${stage}`, {
L2999:       stage,
L3000:       gain: attenuation.gain,
L3001:     })
L3002:     if (dest) {
L3003:       activeEntry.cleanup = cleanup
L3004:       activeEntry.dest = dest
L3005:       this._activeDuctClearingCleanups?.add(activeEntry)
L3006:       triggerDuctClearingStageCue(this.ctx, dest, this.noiseBuffer, stage)
L3007:     }
L3008:   }
L3009: 
L3010:   onFlashlightToggle(active) {
L3011:     if (this.isDisposed) return
L3012:     this._recordCue('flashlight_toggle', { active })
L3013:     if (!this.isUnlocked || !this.ctx || !this.effectsGain || this.isPaused) return
L3014:     triggerFlashlightCue(this.ctx, this.effectsGain, this.noiseBuffer, active)
L3015:   }
L3016: 
L3017:   onFlareFired() {
L3018:     if (this.isDisposed) return
L3019:     this._recordCue('flare_fired', {})
L3020:     if (!this.isUnlocked || !this.ctx || !this.effectsGain || this.isPaused) return
L3021:     triggerFlareShotCue(this.ctx, this.effectsGain, this.noiseBuffer)
L3022:   }
L3023: 
L3024:   onFlareEmpty() {
L3025:     if (this.isDisposed) return
L3026:     this._recordCue('flare_empty', {})
L3027:     if (!this.isUnlocked || !this.ctx || !this.effectsGain || this.isPaused) return
L3028:     triggerFlareEmptyCue(this.ctx, this.effectsGain)
L3029:   }
L3030: 
L3031:   onFlareReloadCue(cueKey) {
L3032:     if (this.isDisposed || typeof cueKey !== 'string') return
L3033:     this._recordCue(`flare_reload_${cueKey}`, { cueKey })
L3034:     if (!this.isUnlocked || !this.ctx || !this.effectsGain || this.isPaused) return
L3035:     switch (cueKey) {
L3036:       case FLARE_RELOAD_AUDIO_CUES.LATCH_RELEASE:
L3037:         triggerFlareReloadLatchCue(this.ctx, this.effectsGain, this.noiseBuffer)
L3038:         break
L3039:       case FLARE_RELOAD_AUDIO_CUES.BARREL_OPEN:
L3040:         triggerFlareReloadOpenCue(this.ctx, this.effectsGain, this.noiseBuffer)
L3041:         break
L3042:       case FLARE_RELOAD_AUDIO_CUES.SHELL_EJECT:
L3043:         triggerFlareReloadEjectCue(this.ctx, this.effectsGain, this.noiseBuffer)
L3044:         break
L3045:       case FLARE_RELOAD_AUDIO_CUES.SHELL_INSERT:
L3046:         triggerFlareReloadInsertCue(this.ctx, this.effectsGain, this.noiseBuffer)
L3047:         break
L3048:       case FLARE_RELOAD_AUDIO_CUES.BARREL_CLOSE:
L3049:         triggerFlareReloadCloseCue(this.ctx, this.effectsGain, this.noiseBuffer)
L3050:         break
L3051:       default:
L3052:         break
L3053:     }
L3054:   }
L3055: 
L3056:   onFlareImpact(worldPos = null, hitEnemy = false, enemyType = null) {
L3057:     if (this.isDisposed || this.isPaused) return
L3058:     if (!this.isUnlocked || !this.ctx || !this.effectsGain) return
L3059:     const pos = worldPos || this._listenerPos
L3060:     const { dest, attenuation, isSpatiallyAudible } = this._createPositionalDestination(pos, {
L3061:       maxDistance: hitEnemy ? 24 : 20,
L3062:       ttlMs: 700,
L3063:       targetBus: this.effectsGain,
L3064:       sendToReverb: true,
L3065:     })
L3066:     this._recordCue(hitEnemy ? 'flare_impact_enemy' : 'flare_impact_wall', {
L3067:       hitEnemy,
L3068:       enemyType,
L3069:       gain: attenuation.gain,
L3070:       distance: attenuation.distance,
L3071:     })
L3072:     if (dest) {
L3073:       triggerFlareImpactCue(this.ctx, dest, this.noiseBuffer, hitEnemy)
L3074:     }
L3075:     if (hitEnemy && isSpatiallyAudible) {
L3076:       this._emitSubtitle('Flare incapacitated enemy', 'player', attenuation.distance, 14, {
L3077:         attenuation,
L3078:         maxDistance: 24,
L3079:       })
L3080:     }
L3081:   }
L3082: 
L3083:   onEnemyIncapacitated(enemyType = 'wraith', worldPos = null, enemyId = null) {
L3084:     if (this.isDisposed || this.isPaused) return
L3085:     if (!this.isUnlocked || !this.ctx || (!this.enemyVocalGain && !this.effectsGain)) return
L3086:     this._dispatchEnemyCue({
L3087:       category: ENEMY_AUDIO_CATEGORIES.INCAPACITATED,
L3088:       enemyId: enemyId || `${enemyType}-incap`,
L3089:       enemyType,
L3090:       worldPos: worldPos || this._listenerPos,
L3091:       spatialOptions: {
L3092:         refDistance: 2.0,
L3093:         maxDistance: 22,
L3094:         rolloff: 1.3,
L3095:         ttlMs: 900,
L3096:         targetBus: this.enemyVocalGain || this.effectsGain,
L3097:         sendToReverb: true,
L3098:       },
L3099:       cueName: 'enemy_incapacitated',
L3100:       cueMeta: { enemyId, enemyType },
L3101:       priority: ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.INCAPACITATED],
L3102:       triggerCue: (dest, onComplete) =>
L3103:         triggerEnemyIncapacitatedCue(this.ctx, dest, this.noiseBuffer, false, enemyType, {
L3104:           enemyId,
L3105:           onComplete,
L3106:         }),
L3107:     })
L3108:   }
L3109: 
L3110:   onEnemyRecovered(enemyType = 'wraith', worldPos = null, enemyId = null) {
L3111:     if (this.isDisposed || this.isPaused) return
L3112:     if (!this.isUnlocked || !this.ctx || (!this.enemyVocalGain && !this.effectsGain)) return
L3113:     this._dispatchEnemyCue({
L3114:       category: ENEMY_AUDIO_CATEGORIES.INCAPACITATED,
L3115:       enemyId: enemyId || `${enemyType}-wake`,
L3116:       enemyType,
L3117:       worldPos: worldPos || this._listenerPos,
L3118:       spatialOptions: {
L3119:         refDistance: 2.0,
L3120:         maxDistance: 22,
L3121:         rolloff: 1.3,
L3122:         ttlMs: 900,
L3123:         targetBus: this.enemyVocalGain || this.effectsGain,
L3124:         sendToReverb: true,
L3125:       },
L3126:       cueName: 'enemy_awakened',
L3127:       cueMeta: { enemyId, enemyType },
L3128:       priority: ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.INCAPACITATED],
L3129:       triggerCue: (dest, onComplete) =>
L3130:         triggerEnemyIncapacitatedCue(this.ctx, dest, this.noiseBuffer, true, enemyType, {
L3131:           enemyId,
L3132:           onComplete,
L3133:         }),
L3134:     })
L3135:   }
L3136: 
L3137:   getAuditionPresets() {
L3138:     return AUDITION_PRESETS
L3139:   }
L3140: 
L3141:   _resolveAuditionPreset(presetId) {
L3142:     const key = typeof presetId === 'string' ? presetId.trim().toLowerCase() : ''
L3143:     if (!key) return null
L3144:     for (let i = 0; i < AUDITION_PRESETS.length; i += 1) {
L3145:       const preset = AUDITION_PRESETS[i]
```

## Procedural Audio Synthesis Archetype Alert/Footstep/Attack Recipes
- **Original Source**: `src/game/three/audioSynthesis.js`
- **Reference Copy**: `reference/web-enemies/audio/audioSynthesis.js`
- **Line Span**: `L515-L1065`
- **Notes**: Wraith, Phantom, and Revenant procedural alert, footstep, and attack synthesis specs.

```javascript
L515:   [ENEMY_AUDIO_CATEGORIES.ATTACK_WINDUP]: 4,
L516:   [ENEMY_AUDIO_CATEGORIES.ATTACK_HIT]: 5,
L517: })
L518: 
L519: export const ENEMY_ALERT_SPECS = Object.freeze({
L520:   wraith: Object.freeze({
L521:     identity: 'spectral_chime',
L522:     investigate: Object.freeze({
L523:       durationSec: 0.14,
L524:       layers: Object.freeze([
L525:         Object.freeze({
L526:           type: 'sine',
L527:           freqStart: 780,
L528:           freqEnd: 690,
L529:           duration: 0.14,
L530:           attack: 0.025,
L531:           gain: 0.058,
L532:           filterType: 'bandpass',
L533:           filterFreq: 740,
L534:           filterQ: 1.5,
L535:         }),
L536:       ]),
L537:     }),
L538:     chase: Object.freeze({
L539:       durationSec: 0.3,
L540:       layers: Object.freeze([
L541:         Object.freeze({
L542:           type: 'sine',
L543:           freqStart: 587,
L544:           freqEnd: 554,
L545:           duration: 0.28,
L546:           attack: 0.006,
L547:           gain: 0.16,
L548:         }),
L549:         Object.freeze({
L550:           type: 'triangle',
L551:           freqStart: 1245,
L552:           freqEnd: 1175,
L553:           duration: 0.22,
L554:           attack: 0.004,
L555:           gain: 0.1,
L556:           filterType: 'highpass',
L557:           filterFreq: 720,
L558:         }),
L559:         Object.freeze({
L560:           type: 'sine',
L561:           freqStart: 294,
L562:           freqEnd: 277,
L563:           duration: 0.26,
L564:           attack: 0.008,
L565:           gain: 0.13,
L566:         }),
L567:       ]),
L568:     }),
L569:   }),
L570:   phantom: Object.freeze({
L571:     identity: 'dual_telemetry_ping',
L572:     investigate: Object.freeze({
L573:       durationSec: 0.15,
L574:       layers: Object.freeze([
L575:         Object.freeze({
L576:           type: 'sine',
L577:           freqStart: 1280,
L578:           freqEnd: 1410,
L579:           duration: 0.065,
L580:           attack: 0.012,
L581:           gain: 0.048,
L582:         }),
L583:         Object.freeze({
L584:           type: 'sine',
L585:           freqStart: 1350,
L586:           freqEnd: 1180,
L587:           duration: 0.07,
L588:           attack: 0.012,
L589:           gain: 0.036,
L590:           delay: 0.075,
L591:         }),
L592:       ]),
L593:     }),
L594:     chase: Object.freeze({
L595:       durationSec: 0.27,
L596:       layers: Object.freeze([
L597:         Object.freeze({
L598:           type: 'triangle',
L599:           freqStart: 980,
L600:           freqEnd: 1180,
L601:           duration: 0.085,
L602:           attack: 0.003,
L603:           gain: 0.16,
L604:           filterType: 'bandpass',
L605:           filterFreq: 1350,
L606:           filterQ: 1.4,
L607:         }),
L608:         Object.freeze({
L609:           type: 'sine',
L610:           freqStart: 1480,
L611:           freqEnd: 1390,
L612:           duration: 0.16,
L613:           attack: 0.003,
L614:           gain: 0.18,
L615:           delay: 0.095,
L616:         }),
L617:         Object.freeze({
L618:           type: 'triangle',
L619:           freqStart: 740,
L620:           freqEnd: 695,
L621:           duration: 0.13,
L622:           attack: 0.004,
L623:           gain: 0.11,
L624:           delay: 0.095,
L625:         }),
L626:       ]),
L627:     }),
L628:   }),
L629:   revenant: Object.freeze({
L630:     identity: 'industrial_relay_pulse',
L631:     investigate: Object.freeze({
L632:       durationSec: 0.16,
L633:       layers: Object.freeze([
L634:         Object.freeze({
L635:           type: 'sine',
L636:           freqStart: 185,
L637:           freqEnd: 142,
L638:           duration: 0.16,
L639:           attack: 0.035,
L640:           gain: 0.068,
L641:           filterType: 'lowpass',
L642:           filterFreq: 320,
L643:         }),
L644:       ]),
L645:     }),
L646:     chase: Object.freeze({
L647:       durationSec: 0.32,
L648:       layers: Object.freeze([
L649:         Object.freeze({
L650:           type: 'triangle',
L651:           freqStart: 215,
L652:           freqEnd: 96,
L653:           duration: 0.18,
L654:           attack: 0.004,
L655:           gain: 0.22,
L656:           filterType: 'bandpass',
L657:           filterFreq: 390,
L658:           filterQ: 1.2,
L659:         }),
L660:         Object.freeze({
L661:           type: 'sine',
L662:           freqStart: 124,
L663:           freqEnd: 62,
L664:           duration: 0.28,
L665:           attack: 0.005,
L666:           gain: 0.22,
L667:         }),
L668:         Object.freeze({
L669:           type: 'triangle',
L670:           freqStart: 320,
L671:           freqEnd: 302,
L672:           duration: 0.26,
L673:           attack: 0.008,
L674:           gain: 0.12,
L675:           filterType: 'lowpass',
L676:           filterFreq: 920,
L677:           delay: 0.025,
L678:         }),
L679:       ]),
L680:     }),
L681:   }),
L682: })
L683: 
L684: function normalizeAlertEnemyType(enemyType) {
L685:   return enemyType === 'phantom' || enemyType === 'revenant' ? enemyType : 'wraith'
L686: }
L687: 
L688: /**
L689:  * Creates a lifecycle-managed enemy audio cue handle that tracks every scheduled
L690:  * Web Audio source and bus node so HorrorAudioEngine can enforce concurrency caps
L691:  * and cleanly cancel/disconnect in-flight enemy audio on pause, reset, or dispose.
L692:  */
L693: export function createEnemyCueHandle(
L694:   ctx,
L695:   dest,
L696:   {
L697:     cueGainValue = 1,
L698:     highpassHz = 0,
L699:     lowpassHz = 0,
L700:     durationSec = 0.5,
L701:     kind = 'enemy_cue',
L702:     variant = 'wraith',
L703:     category = ENEMY_AUDIO_CATEGORIES.VOCAL,
L704:     enemyId = null,
L705:     enemyType = 'wraith',
L706:     priority = 1,
L707:     onComplete = null,
L708:     onStop = null,
L709:   } = {}
L710: ) {
L711:   const handle = createCueBusHandle(ctx, dest, {
L712:     cueGainValue,
L713:     highpassHz,
L714:     lowpassHz,
L715:     durationSec,
L716:     kind,
L717:     variant,
L718:     onComplete,
L719:     onStop,
L720:   })
L721:   handle.category = category
L722:   handle.enemyId = enemyId
L723:   handle.enemyType = enemyType
L724:   handle.priority = priority
L725:   return handle
L726: }
L727: 
L728: /**
L729:  * Reusable single-source PCM playback helper reserved for future Phase 2-5
L730:  * occasional enemy-specific vocalizations routed through HorrorAudioEngine.enemyVocalGain.
L731:  */
L732: export function playEnemyPcmBufferCue(
L733:   ctx,
L734:   dest,
L735:   pcmBuffer,
L736:   {
L737:     delaySec = 0,
L738:     cueGainValue = 0.85,
L739:     highpassHz = 55,
L740:     lowpassHz = 7800,
L741:     kind = 'enemy_vocal',
L742:     variant = 'default',
L743:     enemyId = null,
L744:     enemyType = 'wraith',
L745:     priority = 2,
L746:     onComplete = null,
L747:     onStop = null,
L748:   } = {}
L749: ) {
L750:   if (!ctx || !dest || !pcmBuffer || typeof ctx.createBufferSource !== 'function') return null
L751:   const safeDelay = Math.max(0, Number.isFinite(delaySec) ? delaySec : 0)
L752:   const bufDuration =
L753:     Number.isFinite(pcmBuffer.duration) && pcmBuffer.duration > 0
L754:       ? pcmBuffer.duration
L755:       : pcmBuffer.length / (pcmBuffer.sampleRate || ctx.sampleRate || 44100)
L756:   const now = (ctx.currentTime || 0) + safeDelay
L757: 
L758:   const handle = createEnemyCueHandle(ctx, dest, {
L759:     cueGainValue,
L760:     highpassHz,
L761:     lowpassHz,
L762:     durationSec: safeDelay + bufDuration,
L763:     kind,
L764:     variant,
L765:     category: ENEMY_AUDIO_CATEGORIES.VOCAL,
L766:     enemyId,
L767:     enemyType,
L768:     priority,
L769:     onComplete,
L770:     onStop,
L771:   })
L772:   handle.pcmBuffer = pcmBuffer
L773: 
L774:   const src = ctx.createBufferSource()
L775:   src.buffer = pcmBuffer
L776:   src.loop = false
L777:   src.connect(handle.target)
L778:   src.start?.(now)
L779:   src.stop?.(now + bufDuration + 0.005)
L780:   handle.track(src)
L781: 
L782:   return handle
L783: }
L784: 
L785: export function triggerEnemyFootstep(
L786:   ctx,
L787:   dest,
L788:   noiseBuffer,
L789:   isChasing = false,
L790:   enemyType = 'wraith',
L791:   options = {}
L792: ) {
L793:   if (!ctx || !dest) return null
L794:   const normalizedType = normalizeAlertEnemyType(enemyType)
L795:   const durationSec =
L796:     normalizedType === 'revenant'
L797:       ? isChasing
L798:         ? 0.22
L799:         : 0.28
L800:       : normalizedType === 'phantom'
L801:         ? isChasing
L802:           ? 0.09
L803:           : 0.12
L804:         : isChasing
L805:           ? 0.14
L806:           : 0.19
L807: 
L808:   const handle = createEnemyCueHandle(ctx, dest, {
L809:     durationSec,
L810:     kind: 'enemy_footstep',
L811:     variant: normalizedType,
L812:     category: ENEMY_AUDIO_CATEGORIES.FOOTSTEP,
L813:     enemyId: options?.enemyId ?? null,
L814:     enemyType: normalizedType,
L815:     priority: Number.isFinite(Number(options?.priority))
L816:       ? Number(options.priority)
L817:       : ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.FOOTSTEP],
L818:     onComplete: options?.onComplete,
L819:   })
L820: 
L821:   if (normalizedType === 'revenant') {
L822:     // Lumbering heavy sub-bass stomp + concrete grit
L823:     handle.track(
L824:       playToneBurst(ctx, handle.target, {
L825:         type: 'sine',
L826:         freqStart: isChasing ? 66 : 54,
L827:         freqEnd: 24,
L828:         duration: isChasing ? 0.22 : 0.28,
L829:         attack: 0.008,
L830:         gain: isChasing ? 0.56 : 0.42,
L831:       })
L832:     )
L833:     handle.track(
L834:       playNoiseBurst(ctx, handle.target, noiseBuffer, {
L835:         duration: isChasing ? 0.16 : 0.2,
L836:         gain: isChasing ? 0.34 : 0.22,
L837:         filterType: 'lowpass',
L838:         filterFreq: isChasing ? 320 : 240,
L839:         offset: Math.random() * 1.2,
L840:       })
L841:     )
L842:     return handle
L843:   }
L844: 
L845:   if (normalizedType === 'phantom') {
L846:     // Quick sharp chitin/clawed metallic taps
L847:     handle.track(
L848:       playToneBurst(ctx, handle.target, {
L849:         type: 'triangle',
L850:         freqStart: isChasing ? 185 : 145,
L851:         freqEnd: 68,
L852:         duration: isChasing ? 0.09 : 0.12,
L853:         attack: 0.003,
L854:         gain: isChasing ? 0.3 : 0.2,
L855:       })
L856:     )
L857:     handle.track(
L858:       playNoiseBurst(ctx, handle.target, noiseBuffer, {
L859:         duration: 0.08,
L860:         gain: isChasing ? 0.24 : 0.14,
L861:         filterType: 'highpass',
L862:         filterFreq: isChasing ? 1150 : 860,
L863:         offset: Math.random() * 1.2,
L864:       })
L865:     )
L866:     return handle
L867:   }
L868: 
L869:   // Heavy metallic/concrete wraith step
L870:   handle.track(
L871:     playToneBurst(ctx, handle.target, {
L872:       type: 'triangle',
L873:       freqStart: isChasing ? 96 : 74,
L874:       freqEnd: 34,
L875:       duration: isChasing ? 0.14 : 0.19,
L876:       attack: 0.006,
L877:       gain: isChasing ? 0.42 : 0.28,
L878:     })
L879:   )
L880:   handle.track(
L881:     playNoiseBurst(ctx, handle.target, noiseBuffer, {
L882:       duration: isChasing ? 0.11 : 0.15,
L883:       gain: isChasing ? 0.28 : 0.16,
L884:       filterType: 'bandpass',
L885:       filterFreq: isChasing ? 520 : 340,
L886:       filterQ: 1.5,
L887:       offset: Math.random() * 1.2,
L888:     })
L889:   )
L890:   return handle
L891: }
L892: 
L893: export function triggerPlayerFootstep(ctx, dest, noiseBuffer, isSprinting = false) {
L894:   playToneBurst(ctx, dest, {
L895:     type: 'sine',
L896:     freqStart: isSprinting ? 115 : 88,
L897:     freqEnd: 46,
L898:     duration: 0.08,
L899:     attack: 0.004,
L900:     gain: isSprinting ? 0.18 : 0.1,
L901:   })
L902:   playNoiseBurst(ctx, dest, noiseBuffer, {
L903:     duration: isSprinting ? 0.09 : 0.07,
L904:     gain: isSprinting ? 0.14 : 0.08,
L905:     filterType: 'lowpass',
L906:     filterFreq: isSprinting ? 950 : 620,
L907:     offset: Math.random() * 1.4,
L908:   })
L909: }
L910: 
L911: export function triggerEnemyAlertCue(
L912:   ctx,
L913:   dest,
L914:   isChase = true,
L915:   enemyType = 'wraith',
L916:   options = {}
L917: ) {
L918:   if (!ctx || !dest) return null
L919:   const normalizedType = normalizeAlertEnemyType(enemyType)
L920:   const archetypeSpec = ENEMY_ALERT_SPECS[normalizedType]
L921:   const modeKey = isChase ? 'chase' : 'investigate'
L922:   const spec = archetypeSpec[modeKey]
L923: 
L924:   const category = isChase
L925:     ? ENEMY_AUDIO_CATEGORIES.ALERT_CHASE
L926:     : ENEMY_AUDIO_CATEGORIES.ALERT_INVESTIGATE
L927:   const handle = createEnemyCueHandle(ctx, dest, {
L928:     cueGainValue:
L929:       Number.isFinite(Number(options?.cueGainValue)) && Number(options.cueGainValue) > 0
L930:         ? Number(options.cueGainValue)
L931:         : 1,
L932:     durationSec: spec.durationSec,
L933:     kind: isChase ? 'enemy_detect_chase' : 'enemy_detect_investigate',
L934:     variant: normalizedType,
L935:     category,
L936:     enemyId: options?.enemyId ?? null,
L937:     enemyType: normalizedType,
L938:     priority: Number.isFinite(Number(options?.priority))
L939:       ? Number(options.priority)
L940:       : ENEMY_AUDIO_PRIORITIES[category],
L941:     onComplete: options?.onComplete,
L942:   })
L943:   handle.isChase = Boolean(isChase)
L944:   handle.identity = archetypeSpec.identity
L945: 
L946:   for (let i = 0; i < spec.layers.length; i += 1) {
L947:     handle.track(playToneBurst(ctx, handle.target, spec.layers[i]))
L948:   }
L949: 
L950:   return handle
L951: }
L952: 
L953: export function triggerEnemyAttackCue(
L954:   ctx,
L955:   dest,
L956:   noiseBuffer,
L957:   isImpact = false,
L958:   enemyType = 'wraith',
L959:   options = {}
L960: ) {
L961:   if (!ctx || !dest) return null
L962:   const normalizedType = normalizeAlertEnemyType(enemyType)
L963:   const durationSec =
L964:     normalizedType === 'revenant'
L965:       ? 0.38
L966:       : normalizedType === 'phantom'
L967:         ? isImpact
L968:           ? 0.21
L969:           : 0.18
L970:         : isImpact
L971:           ? 0.24
L972:           : 0.26
L973: 
L974:   const attackCategory = isImpact
L975:     ? ENEMY_AUDIO_CATEGORIES.ATTACK_HIT
L976:     : ENEMY_AUDIO_CATEGORIES.ATTACK_WINDUP
L977:   const handle = createEnemyCueHandle(ctx, dest, {
L978:     durationSec,
L979:     kind: isImpact ? 'enemy_attack_hit' : 'enemy_attack_windup',
L980:     variant: normalizedType,
L981:     category: attackCategory,
L982:     enemyId: options?.enemyId ?? null,
L983:     enemyType: normalizedType,
L984:     priority: Number.isFinite(Number(options?.priority))
L985:       ? Number(options.priority)
L986:       : ENEMY_AUDIO_PRIORITIES[attackCategory],
L987:     onComplete: options?.onComplete,
L988:   })
L989: 
L990:   if (normalizedType === 'revenant') {
L991:     if (isImpact) {
L992:       handle.track(
L993:         playToneBurst(ctx, handle.target, {
L994:           type: 'sine',
L995:           freqStart: 110,
L996:           freqEnd: 26,
L997:           duration: 0.36,
L998:           attack: 0.004,
L999:           gain: 0.58,
L1000:         })
L1001:       )
L1002:       handle.track(
L1003:         playNoiseBurst(ctx, handle.target, noiseBuffer, {
L1004:           duration: 0.28,
L1005:           gain: 0.46,
L1006:           filterType: 'lowpass',
L1007:           filterFreq: 760,
L1008:           filterFreqEnd: 160,
L1009:         })
L1010:       )
L1011:     } else {
L1012:       handle.track(
L1013:         playToneBurst(ctx, handle.target, {
L1014:           type: 'sawtooth',
L1015:           freqStart: 85,
L1016:           freqEnd: 125,
L1017:           duration: 0.36,
L1018:           attack: 0.04,
L1019:           gain: 0.28,
L1020:           filterType: 'lowpass',
L1021:           filterFreq: 520,
L1022:         })
L1023:       )
L1024:     }
L1025:     return handle
L1026:   }
L1027: 
L1028:   if (normalizedType === 'phantom') {
L1029:     if (isImpact) {
L1030:       handle.track(
L1031:         playNoiseBurst(ctx, handle.target, noiseBuffer, {
L1032:           duration: 0.14,
L1033:           gain: 0.38,
L1034:           filterType: 'bandpass',
L1035:           filterFreq: 2200,
L1036:           filterFreqEnd: 700,
L1037:           filterQ: 1.4,
L1038:         })
L1039:       )
L1040:       handle.track(
L1041:         playNoiseBurst(ctx, handle.target, noiseBuffer, {
L1042:           duration: 0.12,
L1043:           gain: 0.3,
L1044:           filterType: 'highpass',
L1045:           filterFreq: 1800,
L1046:           delay: 0.07,
L1047:         })
L1048:       )
L1049:     } else {
L1050:       handle.track(
L1051:         playNoiseBurst(ctx, handle.target, noiseBuffer, {
L1052:           duration: 0.18,
L1053:           gain: 0.26,
L1054:           filterType: 'highpass',
L1055:           filterFreq: 1800,
L1056:           filterFreqEnd: 3200,
L1057:           filterQ: 2.6,
L1058:         })
L1059:       )
L1060:     }
L1061:     return handle
L1062:   }
L1063: 
L1064:   if (isImpact) {
L1065:     handle.track(
```

## Procedural Vocal, Breath & Stun Recipes
- **Original Source**: `src/game/three/audioSynthesis.js`
- **Reference Copy**: `reference/web-enemies/audio/audioSynthesis.js`
- **Line Span**: `L1110-L1755`
- **Notes**: Archetype vocal, breath, and stun DSP graphs.

```javascript
L1110:     )
L1111:   }
L1112:   return handle
L1113: }
L1114: 
L1115: export const ENEMY_VOCAL_SPECS = Object.freeze({
L1116:   wraith: Object.freeze({
L1117:     identity: 'whisper_growl',
L1118:     variants: Object.freeze({
L1119:       growl: Object.freeze({
L1120:         durationSec: 0.42,
L1121:         layers: Object.freeze([
L1122:           Object.freeze({
L1123:             type: 'sine',
L1124:             freqStart: 125,
L1125:             freqEnd: 95,
L1126:             duration: 0.42,
L1127:             attack: 0.04,
L1128:             gain: 0.18,
L1129:             filterType: 'bandpass',
L1130:             filterFreq: 420,
L1131:             filterQ: 2.2,
L1132:           }),
L1133:           Object.freeze({
L1134:             type: 'triangle',
L1135:             freqStart: 185,
L1136:             freqEnd: 140,
L1137:             duration: 0.35,
L1138:             attack: 0.05,
L1139:             gain: 0.11,
L1140:             filterType: 'highpass',
L1141:             filterFreq: 320,
L1142:           }),
L1143:         ]),
L1144:       }),
L1145:       snarl: Object.freeze({
L1146:         durationSec: 0.34,
L1147:         layers: Object.freeze([
L1148:           Object.freeze({
L1149:             type: 'sawtooth',
L1150:             freqStart: 145,
L1151:             freqEnd: 190,
L1152:             duration: 0.34,
L1153:             attack: 0.02,
L1154:             gain: 0.15,
L1155:             filterType: 'bandpass',
L1156:             filterFreq: 680,
L1157:             filterQ: 2.8,
L1158:           }),
L1159:         ]),
L1160:       }),
L1161:       burst: Object.freeze({
L1162:         durationSec: 0.25,
L1163:         layers: Object.freeze([
L1164:           Object.freeze({
L1165:             type: 'triangle',
L1166:             freqStart: 210,
L1167:             freqEnd: 160,
L1168:             duration: 0.25,
L1169:             attack: 0.015,
L1170:             gain: 0.16,
L1171:             filterType: 'bandpass',
L1172:             filterFreq: 850,
L1173:             filterQ: 2.0,
L1174:           }),
L1175:         ]),
L1176:       }),
L1177:     }),
L1178:   }),
L1179:   phantom: Object.freeze({
L1180:     identity: 'raspy_snarl',
L1181:     variants: Object.freeze({
L1182:       growl: Object.freeze({
L1183:         durationSec: 0.38,
L1184:         layers: Object.freeze([
L1185:           Object.freeze({
L1186:             type: 'triangle',
L1187:             freqStart: 165,
L1188:             freqEnd: 128,
L1189:             duration: 0.38,
L1190:             attack: 0.025,
L1191:             gain: 0.22,
L1192:             filterType: 'bandpass',
L1193:             filterFreq: 1100,
L1194:             filterQ: 2.5,
L1195:           }),
L1196:           Object.freeze({
L1197:             type: 'sine',
L1198:             freqStart: 240,
L1199:             freqEnd: 195,
L1200:             duration: 0.3,
L1201:             attack: 0.03,
L1202:             gain: 0.13,
L1203:           }),
L1204:         ]),
L1205:       }),
L1206:       snarl: Object.freeze({
L1207:         durationSec: 0.32,
L1208:         layers: Object.freeze([
L1209:           Object.freeze({
L1210:             type: 'sawtooth',
L1211:             freqStart: 180,
L1212:             freqEnd: 245,
L1213:             duration: 0.32,
L1214:             attack: 0.015,
L1215:             gain: 0.2,
L1216:             filterType: 'highpass',
L1217:             filterFreq: 820,
L1218:             filterQ: 2.2,
L1219:           }),
L1220:         ]),
L1221:       }),
L1222:       burst: Object.freeze({
L1223:         durationSec: 0.22,
L1224:         layers: Object.freeze([
L1225:           Object.freeze({
L1226:             type: 'triangle',
L1227:             freqStart: 280,
L1228:             freqEnd: 210,
L1229:             duration: 0.22,
L1230:             attack: 0.01,
L1231:             gain: 0.22,
L1232:             filterType: 'bandpass',
L1233:             filterFreq: 1450,
L1234:             filterQ: 1.8,
L1235:           }),
L1236:         ]),
L1237:       }),
L1238:     }),
L1239:   }),
L1240:   revenant: Object.freeze({
L1241:     identity: 'guttural_roar',
L1242:     variants: Object.freeze({
L1243:       growl: Object.freeze({
L1244:         durationSec: 0.65,
L1245:         layers: Object.freeze([
L1246:           Object.freeze({
L1247:             type: 'sine',
L1248:             freqStart: 82,
L1249:             freqEnd: 54,
L1250:             duration: 0.65,
L1251:             attack: 0.06,
L1252:             gain: 0.32,
L1253:             filterType: 'lowpass',
L1254:             filterFreq: 280,
L1255:             filterQ: 1.5,
L1256:           }),
L1257:           Object.freeze({
L1258:             type: 'sawtooth',
L1259:             freqStart: 110,
L1260:             freqEnd: 72,
L1261:             duration: 0.55,
L1262:             attack: 0.05,
L1263:             gain: 0.22,
L1264:             filterType: 'bandpass',
L1265:             filterFreq: 340,
L1266:             filterQ: 2.0,
L1267:           }),
L1268:         ]),
L1269:       }),
L1270:       snarl: Object.freeze({
L1271:         durationSec: 0.52,
L1272:         layers: Object.freeze([
L1273:           Object.freeze({
L1274:             type: 'sawtooth',
L1275:             freqStart: 96,
L1276:             freqEnd: 124,
L1277:             duration: 0.52,
L1278:             attack: 0.03,
L1279:             gain: 0.28,
L1280:             filterType: 'lowpass',
L1281:             filterFreq: 460,
L1282:             filterQ: 1.8,
L1283:           }),
L1284:         ]),
L1285:       }),
L1286:       burst: Object.freeze({
L1287:         durationSec: 0.44,
L1288:         layers: Object.freeze([
L1289:           Object.freeze({
L1290:             type: 'sine',
L1291:             freqStart: 130,
L1292:             freqEnd: 78,
L1293:             duration: 0.44,
L1294:             attack: 0.015,
L1295:             gain: 0.3,
L1296:             filterType: 'lowpass',
L1297:             filterFreq: 520,
L1298:             filterQ: 1.4,
L1299:           }),
L1300:         ]),
L1301:       }),
L1302:     }),
L1303:   }),
L1304: })
L1305: 
L1306: export function triggerEnemyVocalCue(
L1307:   ctx,
L1308:   dest,
L1309:   noiseBuffer,
L1310:   enemyType = 'wraith',
L1311:   variant = 'growl',
L1312:   options = {}
L1313: ) {
L1314:   if (!ctx || !dest) return null
L1315:   const normalizedType = normalizeAlertEnemyType(enemyType)
L1316:   const archetypeSpec = ENEMY_VOCAL_SPECS[normalizedType] || ENEMY_VOCAL_SPECS.wraith
L1317:   const validVariant =
L1318:     archetypeSpec.variants && variant in archetypeSpec.variants ? variant : 'growl'
L1319:   const spec = archetypeSpec.variants[validVariant]
L1320: 
L1321:   const handle = createEnemyCueHandle(ctx, dest, {
L1322:     cueGainValue:
L1323:       Number.isFinite(Number(options?.cueGainValue)) && Number(options.cueGainValue) > 0
L1324:         ? Number(options.cueGainValue)
L1325:         : 1,
L1326:     durationSec: spec.durationSec,
L1327:     kind: 'enemy_vocal',
L1328:     variant: `${normalizedType}_${validVariant}`,
L1329:     category: ENEMY_AUDIO_CATEGORIES.VOCAL,
L1330:     enemyId: options?.enemyId ?? null,
L1331:     enemyType: normalizedType,
L1332:     priority: Number.isFinite(Number(options?.priority))
L1333:       ? Number(options.priority)
L1334:       : ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.VOCAL],
L1335:     onComplete: options?.onComplete,
L1336:   })
L1337:   handle.identity = archetypeSpec.identity
L1338: 
L1339:   for (let i = 0; i < spec.layers.length; i += 1) {
L1340:     handle.track(playToneBurst(ctx, handle.target, spec.layers[i]))
L1341:   }
L1342: 
L1343:   handle.track(
L1344:     playNoiseBurst(ctx, handle.target, noiseBuffer, {
L1345:       duration: spec.durationSec * 0.85,
L1346:       gain: normalizedType === 'revenant' ? 0.22 : normalizedType === 'phantom' ? 0.16 : 0.12,
L1347:       filterType: normalizedType === 'revenant' ? 'lowpass' : 'bandpass',
L1348:       filterFreq: normalizedType === 'revenant' ? 380 : normalizedType === 'phantom' ? 1250 : 650,
L1349:       filterQ: 1.5,
L1350:       offset: Math.random() * 2.0,
L1351:     })
L1352:   )
L1353: 
L1354:   return handle
L1355: }
L1356: 
L1357: export const ENEMY_BREATH_SPECS = Object.freeze({
L1358:   wraith: Object.freeze({
L1359:     durationSec: 0.48,
L1360:     layers: Object.freeze([
L1361:       Object.freeze({
L1362:         type: 'sine',
L1363:         freqStart: 95,
L1364:         freqEnd: 82,
L1365:         duration: 0.48,
L1366:         attack: 0.08,
L1367:         gain: 0.12,
L1368:         filterType: 'bandpass',
L1369:         filterFreq: 320,
L1370:         filterQ: 1.8,
L1371:       }),
L1372:     ]),
L1373:     noiseGain: 0.08,
L1374:     filterFreq: 450,
L1375:     filterType: 'bandpass',
L1376:   }),
L1377:   phantom: Object.freeze({
L1378:     durationSec: 0.38,
L1379:     layers: Object.freeze([
L1380:       Object.freeze({
L1381:         type: 'triangle',
L1382:         freqStart: 120,
L1383:         freqEnd: 105,
L1384:         duration: 0.38,
L1385:         attack: 0.05,
L1386:         gain: 0.14,
L1387:         filterType: 'bandpass',
L1388:         filterFreq: 820,
L1389:         filterQ: 2.0,
L1390:       }),
L1391:     ]),
L1392:     noiseGain: 0.11,
L1393:     filterFreq: 950,
L1394:     filterType: 'highpass',
L1395:   }),
L1396:   revenant: Object.freeze({
L1397:     durationSec: 0.62,
L1398:     layers: Object.freeze([
L1399:       Object.freeze({
L1400:         type: 'sine',
L1401:         freqStart: 64,
L1402:         freqEnd: 52,
L1403:         duration: 0.62,
L1404:         attack: 0.1,
L1405:         gain: 0.18,
L1406:         filterType: 'lowpass',
L1407:         filterFreq: 220,
L1408:         filterQ: 1.5,
L1409:       }),
L1410:     ]),
L1411:     noiseGain: 0.15,
L1412:     filterFreq: 280,
L1413:     filterType: 'lowpass',
L1414:   }),
L1415: })
L1416: 
L1417: export function triggerEnemyBreathCue(
L1418:   ctx,
L1419:   dest,
L1420:   noiseBuffer,
L1421:   enemyType = 'wraith',
L1422:   options = {}
L1423: ) {
L1424:   if (!ctx || !dest) return null
L1425:   const normalizedType = normalizeAlertEnemyType(enemyType)
L1426:   const spec = ENEMY_BREATH_SPECS[normalizedType] || ENEMY_BREATH_SPECS.wraith
L1427: 
L1428:   const handle = createEnemyCueHandle(ctx, dest, {
L1429:     cueGainValue:
L1430:       Number.isFinite(Number(options?.cueGainValue)) && Number(options.cueGainValue) > 0
L1431:         ? Number(options.cueGainValue)
L1432:         : 1,
L1433:     durationSec: spec.durationSec,
L1434:     kind: 'enemy_breath',
L1435:     variant: normalizedType,
L1436:     category: ENEMY_AUDIO_CATEGORIES.BREATH,
L1437:     enemyId: options?.enemyId ?? null,
L1438:     enemyType: normalizedType,
L1439:     priority: Number.isFinite(Number(options?.priority))
L1440:       ? Number(options.priority)
L1441:       : ENEMY_AUDIO_PRIORITIES[ENEMY_AUDIO_CATEGORIES.BREATH],
L1442:     onComplete: options?.onComplete,
L1443:   })
L1444: 
L1445:   for (let i = 0; i < spec.layers.length; i += 1) {
L1446:     handle.track(playToneBurst(ctx, handle.target, spec.layers[i]))
L1447:   }
L1448: 
L1449:   handle.track(
L1450:     playNoiseBurst(ctx, handle.target, noiseBuffer, {
L1451:       duration: spec.durationSec * 0.9,
L1452:       gain: spec.noiseGain,
L1453:       filterType: spec.filterType,
L1454:       filterFreq: spec.filterFreq,
L1455:       filterQ: 1.6,
L1456:       offset: Math.random() * 3.0,
L1457:     })
L1458:   )
L1459: 
L1460:   return handle
L1461: }
L1462: 
L1463: export const ENEMY_STUN_SPECS = Object.freeze({
L1464:   wraith: Object.freeze({
L1465:     identity: 'spectral_phase_destabilize',
L1466:     stun: Object.freeze({
L1467:       durationSec: 0.44,
L1468:       layers: Object.freeze([
L1469:         Object.freeze({
L1470:           type: 'sine',
L1471:           freqStart: 420,
L1472:           freqEnd: 140,
L1473:           duration: 0.42,
L1474:           attack: 0.006,
L1475:           gain: 0.26,
L1476:           filterType: 'bandpass',
L1477:           filterFreq: 520,
L1478:           filterQ: 2.0,
L1479:         }),
L1480:         Object.freeze({
L1481:           type: 'triangle',
L1482:           freqStart: 640,
L1483:           freqEnd: 230,
L1484:           duration: 0.36,
L1485:           attack: 0.008,
L1486:           gain: 0.16,
L1487:           filterType: 'bandpass',
L1488:           filterFreq: 760,
L1489:           filterQ: 1.8,
L1490:         }),
L1491:       ]),
L1492:       noise: Object.freeze({
L1493:         duration: 0.28,
L1494:         gain: 0.16,
L1495:         filterType: 'bandpass',
L1496:         filterFreq: 720,
L1497:         filterFreqEnd: 320,
L1498:         filterQ: 1.5,
L1499:       }),
L1500:     }),
L1501:     recovery: Object.freeze({
L1502:       durationSec: 0.4,
L1503:       layers: Object.freeze([
L1504:         Object.freeze({
L1505:           type: 'sine',
L1506:           freqStart: 185,
L1507:           freqEnd: 390,
L1508:           duration: 0.38,
L1509:           attack: 0.03,
L1510:           gain: 0.2,
L1511:           filterType: 'bandpass',
L1512:           filterFreq: 560,
L1513:           filterQ: 1.9,
L1514:         }),
L1515:         Object.freeze({
L1516:           type: 'triangle',
L1517:           freqStart: 310,
L1518:           freqEnd: 540,
L1519:           duration: 0.3,
L1520:           attack: 0.025,
L1521:           gain: 0.12,
L1522:           delay: 0.04,
L1523:         }),
L1524:       ]),
L1525:       noise: Object.freeze({
L1526:         duration: 0.24,
L1527:         gain: 0.13,
L1528:         filterType: 'bandpass',
L1529:         filterFreq: 540,
L1530:         filterFreqEnd: 880,
L1531:         filterQ: 1.5,
L1532:       }),
L1533:     }),
L1534:   }),
L1535:   phantom: Object.freeze({
L1536:     identity: 'acoustic_sonar_disruption',
L1537:     stun: Object.freeze({
L1538:       durationSec: 0.36,
L1539:       layers: Object.freeze([
L1540:         Object.freeze({
L1541:           type: 'sawtooth',
L1542:           freqStart: 1120,
L1543:           freqEnd: 290,
L1544:           duration: 0.34,
L1545:           attack: 0.004,
L1546:           gain: 0.2,
L1547:           filterType: 'bandpass',
L1548:           filterFreq: 1450,
L1549:           filterQ: 2.6,
L1550:         }),
L1551:         Object.freeze({
L1552:           type: 'triangle',
L1553:           freqStart: 680,
L1554:           freqEnd: 220,
L1555:           duration: 0.28,
L1556:           attack: 0.006,
L1557:           gain: 0.16,
L1558:           delay: 0.03,
L1559:         }),
L1560:       ]),
L1561:       noise: Object.freeze({
L1562:         duration: 0.22,
L1563:         gain: 0.18,
L1564:         filterType: 'highpass',
L1565:         filterFreq: 1600,
L1566:         filterFreqEnd: 780,
L1567:         filterQ: 1.6,
L1568:       }),
L1569:     }),
L1570:     recovery: Object.freeze({
L1571:       durationSec: 0.32,
L1572:       layers: Object.freeze([
L1573:         Object.freeze({
L1574:           type: 'triangle',
L1575:           freqStart: 540,
L1576:           freqEnd: 1180,
L1577:           duration: 0.28,
L1578:           attack: 0.015,
L1579:           gain: 0.18,
L1580:           filterType: 'bandpass',
L1581:           filterFreq: 1320,
L1582:           filterQ: 2.0,
L1583:         }),
L1584:         Object.freeze({
L1585:           type: 'sine',
L1586:           freqStart: 920,
L1587:           freqEnd: 1360,
L1588:           duration: 0.2,
L1589:           attack: 0.01,
L1590:           gain: 0.14,
L1591:           delay: 0.07,
L1592:         }),
L1593:       ]),
L1594:       noise: Object.freeze({
L1595:         duration: 0.18,
L1596:         gain: 0.14,
L1597:         filterType: 'highpass',
L1598:         filterFreq: 1350,
L1599:         filterFreqEnd: 2200,
L1600:         filterQ: 1.5,
L1601:       }),
L1602:     }),
L1603:   }),
L1604:   revenant: Object.freeze({
L1605:     identity: 'sub_bass_guttural_concussion',
L1606:     stun: Object.freeze({
L1607:       durationSec: 0.54,
L1608:       layers: Object.freeze([
L1609:         Object.freeze({
L1610:           type: 'sine',
L1611:           freqStart: 112,
L1612:           freqEnd: 24,
L1613:           duration: 0.5,
L1614:           attack: 0.005,
L1615:           gain: 0.44,
L1616:         }),
L1617:         Object.freeze({
L1618:           type: 'sawtooth',
L1619:           freqStart: 86,
L1620:           freqEnd: 40,
L1621:           duration: 0.46,
L1622:           attack: 0.015,
L1623:           gain: 0.24,
L1624:           filterType: 'lowpass',
L1625:           filterFreq: 310,
L1626:           filterQ: 1.8,
L1627:         }),
L1628:       ]),
L1629:       noise: Object.freeze({
L1630:         duration: 0.34,
L1631:         gain: 0.28,
L1632:         filterType: 'lowpass',
L1633:         filterFreq: 380,
L1634:         filterFreqEnd: 120,
L1635:         filterQ: 1.2,
L1636:       }),
L1637:     }),
L1638:     recovery: Object.freeze({
L1639:       durationSec: 0.56,
L1640:       layers: Object.freeze([
L1641:         Object.freeze({
L1642:           type: 'sine',
L1643:           freqStart: 34,
L1644:           freqEnd: 76,
L1645:           duration: 0.54,
L1646:           attack: 0.04,
L1647:           gain: 0.34,
L1648:         }),
L1649:         Object.freeze({
L1650:           type: 'sawtooth',
L1651:           freqStart: 62,
L1652:           freqEnd: 98,
L1653:           duration: 0.48,
L1654:           attack: 0.05,
L1655:           gain: 0.22,
L1656:           filterType: 'lowpass',
L1657:           filterFreq: 360,
L1658:           filterQ: 2.0,
L1659:           delay: 0.04,
L1660:         }),
L1661:       ]),
L1662:       noise: Object.freeze({
L1663:         duration: 0.38,
L1664:         gain: 0.22,
L1665:         filterType: 'lowpass',
L1666:         filterFreq: 320,
L1667:         filterFreqEnd: 460,
L1668:         filterQ: 1.4,
L1669:         delay: 0.03,
L1670:       }),
L1671:     }),
L1672:   }),
L1673: })
L1674: 
L1675: export function triggerEnemyStunCue(
L1676:   ctx,
L1677:   dest,
L1678:   noiseBuffer,
L1679:   isRecovery = false,
L1680:   enemyType = 'wraith',
L1681:   options = {}
L1682: ) {
L1683:   if (!ctx || !dest) return null
L1684:   const normalizedType = normalizeAlertEnemyType(enemyType)
L1685:   const archetypeSpec = ENEMY_STUN_SPECS[normalizedType] || ENEMY_STUN_SPECS.wraith
L1686:   const spec = isRecovery ? archetypeSpec.recovery : archetypeSpec.stun
L1687:   const category = isRecovery
L1688:     ? ENEMY_AUDIO_CATEGORIES.STUN_RECOVERY
L1689:     : ENEMY_AUDIO_CATEGORIES.STUN
L1690: 
L1691:   const handle = createEnemyCueHandle(ctx, dest, {
L1692:     cueGainValue:
L1693:       Number.isFinite(Number(options?.cueGainValue)) && Number(options.cueGainValue) > 0
L1694:         ? Number(options.cueGainValue)
L1695:         : 1,
L1696:     durationSec: spec.durationSec,
L1697:     kind: isRecovery ? 'enemy_stun_recovery' : 'enemy_stun',
L1698:     variant: normalizedType,
L1699:     category,
L1700:     enemyId: options?.enemyId ?? null,
L1701:     enemyType: normalizedType,
L1702:     priority: Number.isFinite(Number(options?.priority))
L1703:       ? Number(options.priority)
L1704:       : ENEMY_AUDIO_PRIORITIES[category],
L1705:     onComplete: options?.onComplete,
L1706:   })
L1707:   handle.isRecovery = Boolean(isRecovery)
L1708:   handle.identity = archetypeSpec.identity
L1709: 
L1710:   for (let i = 0; i < spec.layers.length; i += 1) {
L1711:     handle.track(playToneBurst(ctx, handle.target, spec.layers[i]))
L1712:   }
L1713: 
L1714:   if (spec.noise) {
L1715:     handle.track(
L1716:       playNoiseBurst(ctx, handle.target, noiseBuffer, {
L1717:         ...spec.noise,
L1718:         offset: Math.random() * 1.6,
L1719:       })
L1720:     )
L1721:   }
L1722: 
L1723:   return handle
L1724: }
L1725: 
L1726: export function triggerHidingSpotCue(ctx, dest, noiseBuffer, action = 'enter') {
L1727:   if (!ctx || !dest) return null
L1728:   const isEnter = action === 'enter'
L1729:   const handle = createCueBusHandle(ctx, dest, { durationSec: 0.72 })
L1730:   // Crisp locker door hinge creak + heavy steel latch clunk + brief concrete corridor reflection
L1731:   handle.track(
L1732:     playNoiseBurst(ctx, handle.target, noiseBuffer, {
L1733:       duration: 0.24,
L1734:       attack: 0.002,
L1735:       gain: 0.28,
L1736:       filterType: 'bandpass',
L1737:       filterFreq: isEnter ? 760 : 580,
L1738:       filterFreqEnd: isEnter ? 400 : 880,
L1739:       filterQ: 4.5,
L1740:     })
L1741:   )
L1742:   handle.track(
L1743:     playToneBurst(ctx, handle.target, {
L1744:       type: 'square',
L1745:       freqStart: isEnter ? 164 : 215,
L1746:       freqEnd: 62,
L1747:       duration: 0.095,
L1748:       attack: 0.002,
L1749:       gain: 0.22,
L1750:       filterType: 'lowpass',
L1751:       filterFreq: 560,
L1752:       delay: isEnter ? 0.13 : 0.015,
L1753:     })
L1754:   )
L1755:   if (noiseBuffer) {
```

## Incapacitation Collapse & Awakening Synthesis Recipe
- **Original Source**: `src/game/three/audioSynthesis.js`
- **Reference Copy**: `reference/web-enemies/audio/audioSynthesis.js`
- **Line Span**: `L3685-L3845`
- **Notes**: triggerEnemyIncapacitatedCue collapse and wake audio synthesis.

```javascript
L3685: 
L3686: export function triggerEnemyIncapacitatedCue(
L3687:   ctx,
L3688:   dest,
L3689:   noiseBuffer,
L3690:   isRecovery = false,
L3691:   enemyType = 'wraith',
L3692:   options = {}
L3693: ) {
L3694:   if (!ctx || !dest) return null
L3695:   const normalizedType = normalizeAlertEnemyType(enemyType)
L3696:   const category = isRecovery
L3697:     ? ENEMY_AUDIO_CATEGORIES.INCAP_RECOVERY
L3698:     : ENEMY_AUDIO_CATEGORIES.INCAPACITATED
L3699:   const durationSec = isRecovery ? 0.65 : 0.82
L3700: 
L3701:   const handle = createEnemyCueHandle(ctx, dest, {
L3702:     cueGainValue:
L3703:       Number.isFinite(Number(options?.cueGainValue)) && Number(options.cueGainValue) > 0
L3704:         ? Number(options.cueGainValue)
L3705:         : 1,
L3706:     durationSec,
L3707:     kind: isRecovery ? 'enemy_incap_recovery' : 'enemy_incapacitated',
L3708:     variant: normalizedType,
L3709:     category,
L3710:     enemyId: options?.enemyId ?? null,
L3711:     enemyType: normalizedType,
L3712:     priority: Number.isFinite(Number(options?.priority))
L3713:       ? Number(options.priority)
L3714:       : ENEMY_AUDIO_PRIORITIES[category],
L3715:     onComplete: options?.onComplete,
L3716:   })
L3717:   handle.isRecovery = Boolean(isRecovery)
L3718: 
L3719:   if (!isRecovery) {
L3720:     if (normalizedType === 'phantom') {
L3721:       handle.track(
L3722:         playToneBurst(ctx, handle.target, {
L3723:           type: 'sawtooth',
L3724:           freqStart: 690,
L3725:           freqEnd: 175,
L3726:           duration: 0.44,
L3727:           attack: 0.008,
L3728:           gain: 0.24,
L3729:           filterType: 'bandpass',
L3730:           filterFreq: 1120,
L3731:           filterFreqEnd: 380,
L3732:           filterQ: 2.8,
L3733:         })
L3734:       )
L3735:       handle.track(
L3736:         playToneBurst(ctx, handle.target, {
L3737:           type: 'triangle',
L3738:           freqStart: 150,
L3739:           freqEnd: 52,
L3740:           duration: 0.28,
L3741:           attack: 0.01,
L3742:           gain: 0.22,
L3743:           delay: 0.14,
L3744:         })
L3745:       )
L3746:     } else if (normalizedType === 'revenant') {
L3747:       handle.track(
L3748:         playToneBurst(ctx, handle.target, {
L3749:           type: 'sawtooth',
L3750:           freqStart: 165,
L3751:           freqEnd: 46,
L3752:           duration: 0.62,
L3753:           attack: 0.012,
L3754:           gain: 0.3,
L3755:           filterType: 'lowpass',
L3756:           filterFreq: 420,
L3757:         })
L3758:       )
L3759:       handle.track(
L3760:         playToneBurst(ctx, handle.target, {
L3761:           type: 'triangle',
L3762:           freqStart: 88,
L3763:           freqEnd: 34,
L3764:           duration: 0.36,
L3765:           attack: 0.01,
L3766:           gain: 0.32,
L3767:           delay: 0.18,
L3768:         })
L3769:       )
L3770:     } else {
L3771:       handle.track(
L3772:         playToneBurst(ctx, handle.target, {
L3773:           type: 'sine',
L3774:           freqStart: 540,
L3775:           freqEnd: 145,
L3776:           duration: 0.48,
L3777:           attack: 0.01,
L3778:           gain: 0.22,
L3779:         })
L3780:       )
L3781:       handle.track(
L3782:         playToneBurst(ctx, handle.target, {
L3783:           type: 'triangle',
L3784:           freqStart: 860,
L3785:           freqEnd: 290,
L3786:           duration: 0.34,
L3787:           attack: 0.006,
L3788:           gain: 0.16,
L3789:           filterType: 'bandpass',
L3790:           filterFreq: 980,
L3791:           filterQ: 2.2,
L3792:         })
L3793:       )
L3794:     }
L3795:     if (noiseBuffer) {
L3796:       handle.track(
L3797:         playNoiseBurst(ctx, handle.target, noiseBuffer, {
L3798:           duration: 0.45,
L3799:           attack: 0.01,
L3800:           gain: 0.22,
L3801:           filterType: 'bandpass',
L3802:           filterFreq: normalizedType === 'revenant' ? 620 : 1480,
L3803:           filterFreqEnd: 280,
L3804:           filterQ: 1.5,
L3805:           offset: 0.4,
L3806:         })
L3807:       )
L3808:     }
L3809:   } else {
L3810:     // Recovery rise / mechanical & vocal stir
L3811:     handle.track(
L3812:       playToneBurst(ctx, handle.target, {
L3813:         type: normalizedType === 'revenant' ? 'sawtooth' : 'triangle',
L3814:         freqStart: normalizedType === 'revenant' ? 58 : 175,
L3815:         freqEnd: normalizedType === 'revenant' ? 148 : 420,
L3816:         duration: 0.46,
L3817:         attack: 0.04,
L3818:         gain: 0.2,
L3819:         filterType: 'bandpass',
L3820:         filterFreq: normalizedType === 'revenant' ? 320 : 740,
L3821:         filterQ: 2.0,
L3822:       })
L3823:     )
L3824:     if (noiseBuffer) {
L3825:       handle.track(
L3826:         playNoiseBurst(ctx, handle.target, noiseBuffer, {
L3827:           duration: 0.36,
L3828:           attack: 0.04,
L3829:           gain: 0.14,
L3830:           filterType: 'bandpass',
L3831:           filterFreq: 680,
L3832:           filterFreqEnd: 1200,
L3833:           filterQ: 1.8,
L3834:           offset: 0.85,
L3835:         })
L3836:       )
L3837:     }
L3838:   }
L3839: 
L3840:   return handle
L3841: }
L3842: 
L3843: 
L3844: export function triggerLightFailureCue(ctx, dest, noiseBuffer, isBlackout = false) {
L3845:   const handle = createAmbientCueHandle(ctx, dest, isBlackout ? 1.05 : 0.65, {
```
