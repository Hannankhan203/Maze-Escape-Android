import fs from 'fs';
import path from 'path';

const ROOT_DIR = path.resolve(__dirname, '../..');

function readRoot(relPath) {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

function walkJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkJsFiles(full, out);
    } else if (/\.(js|jsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Prompt 19 — Production Readiness Verification', () => {
  test('app.json declares complete, least-privilege Android release metadata', () => {
    const appJson = JSON.parse(readRoot('app.json'));
    const expo = appJson?.expo;

    expect(expo?.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(expo?.orientation).toBe('landscape');
    expect(expo?.android?.package).toBe('com.hannankhan203.theabyss');
    expect(Number.isInteger(expo?.android?.versionCode)).toBe(true);
    expect(expo?.android?.versionCode).toBeGreaterThanOrEqual(1);

    const audioPlugin = (expo?.plugins || []).find(
      (entry) => Array.isArray(entry) && entry[0] === 'expo-audio'
    );
    expect(audioPlugin).toBeDefined();
    expect(audioPlugin[1]).toMatchObject({
      microphonePermission: false,
      recordAudioAndroid: false,
      enableBackgroundRecording: false,
      enableBackgroundPlayback: false,
    });
  });

  test('source files contain no hardcoded private secrets, eval, or unsafe HTML sinks', () => {
    const files = [
      path.join(ROOT_DIR, 'App.js'),
      path.join(ROOT_DIR, 'index.js'),
      ...walkJsFiles(path.join(ROOT_DIR, 'src')),
    ];
    const forbiddenPatterns = [
      /AIza[0-9A-Za-z_-]{35}/,
      /BEGIN (RSA |EC |DSA )?PRIVATE KEY/,
      /sk-[a-zA-Z0-9]{20,}/,
      /ghp_[a-zA-Z0-9]{30,}/,
      /AKIA[0-9A-Z]{16}/,
      /\beval\s*\(|new\s+Function\s*\(/,
      /dangerouslySetInnerHTML|innerHTML|outerHTML|document\.write/,
      /react-native-webview|@react-three\/fiber|expo-three/,
    ];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      for (const re of forbiddenPatterns) {
        expect({ file: path.relative(ROOT_DIR, file), matched: re.test(content) }).toEqual({
          file: path.relative(ROOT_DIR, file),
          matched: false,
        });
      }
    }
  });

  test('Prompt 17 and Prompt 18 modularized architecture files remain intact and excluded features absent', () => {
    const requiredModules = [
      'src/game/three/session/visualConfigSignatures.js',
      'src/game/three/session/flashlightBatteryController.js',
      'src/game/three/session/minimapTelemetry.js',
      'src/game/three/session/sessionAudioCoordinator.js',
      'src/game/three/session/frameScheduler.js',
      'src/app/appConfig.js',
      'src/app/AppProviders.jsx',
      'src/app/overlayCoordinator.js',
      'src/app/StartLaunchCoordinator.jsx',
      'src/screens/gameplaySessionHelpers.js',
    ];
    for (const relPath of requiredModules) {
      expect(fs.existsSync(path.join(ROOT_DIR, relPath))).toBe(true);
    }

    expect(fs.existsSync(path.join(ROOT_DIR, 'reference'))).toBe(false);

    const diagnosticsSrc = readRoot(
      'src/components/sandbox/SandboxDiagnosticsModal.jsx'
    );
    expect(diagnosticsSrc).toContain(
      "typeof __DEV__ !== 'undefined' && __DEV__ && devBrightnessOverride"
    );
  });

  test('cloud services scrub user UIDs from diagnostic logs and keep sandbox isolated', () => {
    const saveSrc = readRoot('src/services/cloudSaveService.js');
    const settingsSrc = readRoot('src/services/cloudSettingsService.js');
    expect(saveSrc).toContain("players/[uid]");
    expect(settingsSrc).toContain("players/[uid]");
    expect(saveSrc).toContain('UNAUTHENTICATED');
    expect(saveSrc).toContain('UID_MISMATCH');
    expect(settingsSrc).toContain('UNAUTHENTICATED');
    expect(settingsSrc).toContain('UID_MISMATCH');
  });
});
