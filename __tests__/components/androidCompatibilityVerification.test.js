import fs from 'fs';
import path from 'path';

const ROOT_DIR = path.resolve(__dirname, '../..');

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

describe('AND-001 — Android package identity', () => {
  test('app.json declares canonical lowercase Android package ID', () => {
    const appJson = JSON.parse(readProjectFile('app.json'));
    expect(appJson?.expo?.android?.package).toBe('com.hannankhan203.theabyss');
  });

  test('no stale TheAbyssAndroid package identifier remains in app config', () => {
    const rawAppJson = readProjectFile('app.json');
    expect(rawAppJson).not.toContain('com.hannankhan203.TheAbyssAndroid');
  });
});

describe('AND-003 — End-of-run Android hardware Back behavior', () => {
  test('GameplayScreen handles stable end-of-run Back presses and blocks during busy transitions', () => {
    const source = readProjectFile('src/screens/GameplayScreen.jsx');

    // Platform-guarded BackHandler listener with cleanup
    expect(source).toMatch(/if\s*\(\s*Platform\.OS\s*!==\s*'android'\s*\)\s*return\s+undefined;/);
    expect(source).toMatch(/return\s*\(\)\s*=>\s*subscription\.remove\(\);/);

    // End-of-run branch checks pending restart and active level transition before navigating
    expect(source).toMatch(
      /if\s*\(\s*hasWonRef\.current\s*\|\|\s*isGameOverRef\.current\s*\)\s*\{[\s\S]*?pendingRestartRunIdRef\.current\s*!==\s*null\s*\|\|\s*levelTransitionRef\.current\?\.active[\s\S]*?return\s+true;[\s\S]*?handleExitToMenu\(\);[\s\S]*?return\s+true;[\s\S]*?\}/
    );
    expect(source).toMatch(/handleExitToMenu,\s*\n\s*handleOpenPause,/);
  });

  test('GameOverModal and LevelCompleteModal do not register duplicate BackHandler listeners', () => {
    const gameOverSource = readProjectFile('src/components/game/GameOverModal.jsx');
    const collectiblesHudSource = readProjectFile(
      'src/components/game/CollectiblesHudOverlay.jsx'
    );
    expect(gameOverSource).not.toContain('BackHandler');
    expect(collectiblesHudSource).not.toContain('BackHandler');
  });
});

describe('AND-004 — BackHandler platform guards and Modal portal updates', () => {
  test.each([
    'src/components/game/PauseScreen.jsx',
    'src/components/game/ElevatorTransitionOverlay.jsx',
    'src/components/game/StartTransitionOverlay.jsx',
    'src/components/common/Modal.jsx',
  ])('%s guards BackHandler listener registration with Platform.OS === android', (relPath) => {
    const source = readProjectFile(relPath);
    expect(source).toMatch(/Platform\.OS\s*!==\s*'android'/);
    expect(source).toMatch(/BackHandler\.addEventListener\(/);
    expect(source).toMatch(/\.remove\(\);/);
  });

  test('Modal memoizes overlayNode and provides explicit dependency array for portal upsert', () => {
    const modalSource = readProjectFile('src/components/common/Modal.jsx');
    expect(modalSource).toMatch(/const overlayNode = useMemo\(/);
    expect(modalSource).toMatch(
      /portalStore\.upsert\(portalId,\s*overlayNode\);[\s\S]*?\},\s*\[portalStore,\s*portalId,\s*resolvedVisible,\s*overlayNode\]\);/
    );
    // Should not contain an unbounded useLayoutEffect with no deps
    expect(modalSource).not.toMatch(/portalStore\.remove\(portalId\);\s*\}\s*return undefined;\s*\}\);/);
  });
});

describe('AND-007 — Accessible Android font scaling on compact HUD and modals', () => {
  test('CollectiblesHudOverlay applies maxFontSizeMultiplier to compact vitals, chips, and LevelCompleteModal', () => {
    const source = readProjectFile('src/components/game/CollectiblesHudOverlay.jsx');
    const matches = source.match(/maxFontSizeMultiplier=\{\d(?:\.\d+)?\}/g) || [];
    expect(matches.length).toBeGreaterThanOrEqual(20);
    // Must not globally disable accessibility font scaling
    expect(source).not.toMatch(/allowFontScaling=\{false\}/);
    // Summary rows allow label shrinking to avoid overlap
    expect(source).toMatch(/breakdownLabel:\s*\{[\s\S]*?flexShrink:\s*1,/);
    expect(source).toMatch(/breakdownRow:\s*\{[\s\S]*?gap:\s*SPACING\[3\],/);
  });

  test('GameOverModal applies maxFontSizeMultiplier and flexShrink to prevent clipping/overlap', () => {
    const source = readProjectFile('src/components/game/GameOverModal.jsx');
    const matches = source.match(/maxFontSizeMultiplier=\{\d(?:\.\d+)?\}/g) || [];
    expect(matches.length).toBeGreaterThanOrEqual(7);
    expect(source).not.toMatch(/allowFontScaling=\{false\}/);
    expect(source).toMatch(/summaryLabel:\s*\{[\s\S]*?flexShrink:\s*1,/);
  });

  test('PauseScreen root header caps font scale while leaving sub-pages scalable', () => {
    const source = readProjectFile('src/components/game/PauseScreen.jsx');
    const matches = source.match(/maxFontSizeMultiplier=\{1\.25\}/g) || [];
    expect(matches.length).toBeGreaterThanOrEqual(3);
    expect(source).not.toMatch(/allowFontScaling=\{false\}/);
  });

  test('GameplayScreen fixed HUD buttons cap font scaling at 1.2 without disabling scaling', () => {
    const source = readProjectFile('src/screens/GameplayScreen.jsx');
    expect(source).toMatch(/pauseLabel[\s\S]{0,120}maxFontSizeMultiplier=\{1\.2\}/);
    expect(source).toMatch(/torchButtonLabel[\s\S]{0,160}TORCH/);
    expect(source).toMatch(/hidingActionLabel[\s\S]{0,160}hidingActionLabel/);
    const matches = source.match(/maxFontSizeMultiplier=\{1\.2\}/g) || [];
    expect(matches.length).toBeGreaterThanOrEqual(6);
    expect(source).not.toMatch(/allowFontScaling=\{false\}/);
  });

  test('AuthModal keeps text inputs and instructions scalable', () => {
    const source = readProjectFile('src/components/auth/AuthModal.jsx');
    expect(source).not.toMatch(/allowFontScaling=\{false\}/);
  });
});
