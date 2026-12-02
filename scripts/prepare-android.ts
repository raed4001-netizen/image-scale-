import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildAdaptiveIconXml,
  buildAndroidColorsXml,
  buildAndroidStylesXml,
  buildMainActivityJava,
  patchAndroidManifest,
  patchAppBuildGradle,
  patchLauncherBackgroundXml,
} from '../src/utils/androidBuildPatch.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT, 'android');

function run(cmd: string) {
  execSync(cmd, { cwd: ROOT, stdio: 'inherit' });
}

function main() {
  const distIndex = path.join(ROOT, 'dist', 'index.html');
  if (!fs.existsSync(distIndex)) {
    console.log('dist/ not found; building web bundle first...');
    run('npm run build');
  }

  if (!fs.existsSync(ANDROID_DIR)) {
    console.log('Adding Capacitor Android project...');
    run('npx cap add android');
  }

  console.log('Syncing web assets into Capacitor Android project...');
  run('npx cap sync android');

  // 1. Patch AndroidManifest.xml (largeHeap + hardwareAccelerated + adjustResize + PDF/Image open filters + media permissions)
  const manifestPath = path.join(ANDROID_DIR, 'app/src/main/AndroidManifest.xml');
  if (fs.existsSync(manifestPath)) {
    const raw = fs.readFileSync(manifestPath, 'utf-8');
    fs.writeFileSync(manifestPath, patchAndroidManifest(raw), 'utf-8');
  }

  // 2. Patch launcher icon background color + adaptive icon XML + dark theme colors.xml & styles.xml
  const bgXmlPath = path.join(ANDROID_DIR, 'app/src/main/res/values/ic_launcher_background.xml');
  if (fs.existsSync(bgXmlPath)) {
    const rawBg = fs.readFileSync(bgXmlPath, 'utf-8');
    fs.writeFileSync(bgXmlPath, patchLauncherBackgroundXml(rawBg, '#0B0F14'), 'utf-8');
  }

  const colorsXmlPath = path.join(ANDROID_DIR, 'app/src/main/res/values/colors.xml');
  fs.writeFileSync(colorsXmlPath, buildAndroidColorsXml(), 'utf-8');

  const stylesXmlPath = path.join(ANDROID_DIR, 'app/src/main/res/values/styles.xml');
  fs.writeFileSync(stylesXmlPath, buildAndroidStylesXml(), 'utf-8');

  const mainActivityPath = path.join(
    ANDROID_DIR,
    'app/src/main/java/com/scalemeter/studio/MainActivity.java'
  );
  fs.mkdirSync(path.dirname(mainActivityPath), { recursive: true });
  fs.writeFileSync(mainActivityPath, buildMainActivityJava(), 'utf-8');

  const anyDpiDir = path.join(ANDROID_DIR, 'app/src/main/res/mipmap-anydpi-v26');
  fs.mkdirSync(anyDpiDir, { recursive: true });
  const adaptiveXml = buildAdaptiveIconXml();
  fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher.xml'), adaptiveXml, 'utf-8');
  fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher_round.xml'), adaptiveXml, 'utf-8');

  // 3. Copy ScaleMeter PNG icons into Android mipmap densities & splash
  const icon192 = path.join(ROOT, 'public/pwa-192x192.png');
  const icon512 = path.join(ROOT, 'public/pwa-512x512.png');
  const iconMaskable = path.join(ROOT, 'public/pwa-maskable-512x512.png');

  const mipmapDensities = [
    { dir: 'mipmap-mdpi', src: icon192 },
    { dir: 'mipmap-hdpi', src: icon192 },
    { dir: 'mipmap-xhdpi', src: icon192 },
    { dir: 'mipmap-xxhdpi', src: icon512 },
    { dir: 'mipmap-xxxhdpi', src: icon512 },
  ];

  for (const { dir, src } of mipmapDensities) {
    if (!fs.existsSync(src)) continue;
    const targetDir = path.join(ANDROID_DIR, 'app/src/main/res', dir);
    fs.mkdirSync(targetDir, { recursive: true });
    fs.copyFileSync(src, path.join(targetDir, 'ic_launcher.png'));
    fs.copyFileSync(src, path.join(targetDir, 'ic_launcher_round.png'));
    const fgSrc = fs.existsSync(iconMaskable) ? iconMaskable : src;
    fs.copyFileSync(fgSrc, path.join(targetDir, 'ic_launcher_foreground.png'));
  }

  const splashDrawables = [
    'drawable',
    'drawable-land-hdpi',
    'drawable-land-mdpi',
    'drawable-land-xhdpi',
    'drawable-land-xxhdpi',
    'drawable-land-xxxhdpi',
    'drawable-port-hdpi',
    'drawable-port-mdpi',
    'drawable-port-xhdpi',
    'drawable-port-xxhdpi',
    'drawable-port-xxxhdpi',
  ];
  if (fs.existsSync(icon512)) {
    for (const dir of splashDrawables) {
      const targetDir = path.join(ANDROID_DIR, 'app/src/main/res', dir);
      if (fs.existsSync(targetDir)) {
        fs.copyFileSync(icon512, path.join(targetDir, 'splash.png'));
      }
    }
  }

  // 4. Patch app/build.gradle (env-var signing support + optional CI versionCode/versionName)
  const buildGradlePath = path.join(ANDROID_DIR, 'app/build.gradle');
  if (fs.existsSync(buildGradlePath)) {
    const rawGradle = fs.readFileSync(buildGradlePath, 'utf-8');
    const envCode = Number(process.env.APP_VERSION_CODE || '');
    const envName = process.env.APP_VERSION_NAME || '';
    const patchedGradle = patchAppBuildGradle(rawGradle, {
      versionCode: Number.isFinite(envCode) && envCode > 0 ? envCode : undefined,
      versionName: envName || undefined,
    });
    fs.writeFileSync(buildGradlePath, patchedGradle, 'utf-8');
  }

  console.log('Capacitor Android project prepared successfully.');
}

main();
