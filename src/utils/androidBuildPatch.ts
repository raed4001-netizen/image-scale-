export function patchAndroidManifest(xml: string): string {
  let out = xml;

  const appTagMatch = out.match(/<application\b[^>]*>/);
  if (appTagMatch) {
    let appTag = appTagMatch[0];
    if (!/android:hardwareAccelerated=/.test(appTag)) {
      appTag = appTag.replace(/<application\b/, '<application\n        android:hardwareAccelerated="true"');
    }
    if (!/android:largeHeap=/.test(appTag)) {
      appTag = appTag.replace(/<application\b/, '<application\n        android:largeHeap="true"');
    }
    out = out.replace(appTagMatch[0], appTag);
  }

  const permissionsToEnsure = [
    '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  ];

  for (const permTag of permissionsToEnsure) {
    const nameMatch = permTag.match(/android:name="([^"]+)"/);
    const permName = nameMatch?.[1];
    if (permName && !out.includes(`android:name="${permName}"`)) {
      out = out.replace('</manifest>', `    ${permTag}\n</manifest>`);
    }
  }

  return out;
}

export function patchLauncherBackgroundXml(xml: string, hexColor = '#0B0F14'): string {
  if (/<color name="ic_launcher_background">[^<]*<\/color>/.test(xml)) {
    return xml.replace(
      /<color name="ic_launcher_background">[^<]*<\/color>/,
      `<color name="ic_launcher_background">${hexColor}</color>`
    );
  }
  return xml;
}

export function buildAdaptiveIconXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;
}

export function buildAndroidColorsXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="colorPrimary">#0B0F14</color>
    <color name="colorPrimaryDark">#0B0F14</color>
    <color name="colorAccent">#00E5FF</color>
</resources>
`;
}

export function patchAppBuildGradle(
  gradle: string,
  options?: { versionCode?: number; versionName?: string }
): string {
  let out = gradle;

  if (options?.versionCode && Number.isFinite(options.versionCode) && options.versionCode > 0) {
    out = out.replace(/\bversionCode\s+\d+/, `versionCode ${Math.floor(options.versionCode)}`);
  }

  if (options?.versionName && options.versionName.trim()) {
    const safeName = options.versionName.trim().replace(/"/g, '');
    out = out.replace(/\bversionName\s+"[^"]*"/, `versionName "${safeName}"`);
  }

  if (!out.includes('signingConfigs {') && out.includes('buildTypes {')) {
    const signingBlock = `    signingConfigs {
        release {
            def keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (keystorePath) {
                storeFile file(keystorePath)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {`;
    out = out.replace('    buildTypes {', signingBlock);
  }

  if (
    !out.includes('signingConfig signingConfigs.release') &&
    /buildTypes\s*\{\s*\n\s*release\s*\{\s*\n/.test(out)
  ) {
    out = out.replace(
      /(buildTypes\s*\{\s*\n\s*release\s*\{\s*\n)/,
      `$1            if (System.getenv("ANDROID_KEYSTORE_PATH")) {\n                signingConfig signingConfigs.release\n            }\n`
    );
  }

  return out;
}
