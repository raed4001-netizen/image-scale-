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

  const mainActMatch = out.match(/<activity\b[\s\S]*?android:name="\.MainActivity"[\s\S]*?>/);
  if (mainActMatch && !/android:windowSoftInputMode=/.test(mainActMatch[0])) {
    const updatedAct = mainActMatch[0].replace(
      /<activity\b/,
      '<activity\n            android:windowSoftInputMode="adjustResize"'
    );
    out = out.replace(mainActMatch[0], updatedAct);
  }

  if (!out.includes('android:mimeType="application/pdf"')) {
    const viewFilters = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:mimeType="application/pdf" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:mimeType="image/*" />
            </intent-filter>`;
    out = out.replace('</activity>', `${viewFilters}\n\n        </activity>`);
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

export function buildAndroidStylesXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>

    <!-- Base application theme. -->
    <style name="AppTheme" parent="Theme.AppCompat.Light.DarkActionBar">
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowBackground">@color/colorPrimary</item>
        <item name="android:statusBarColor">@color/colorPrimaryDark</item>
        <item name="android:navigationBarColor">@color/colorPrimaryDark</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
        <item name="android:statusBarColor">@color/colorPrimaryDark</item>
        <item name="android:navigationBarColor">@color/colorPrimaryDark</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>
</resources>
`;
}

export function buildMainActivityJava(): string {
  return `package com.scalemeter.studio;

import android.graphics.Color;
import android.os.Bundle;
import android.view.Window;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (window != null) {
            window.setStatusBarColor(Color.parseColor("#0B0F14"));
            window.setNavigationBarColor(Color.parseColor("#0B0F14"));
            WindowInsetsControllerCompat insetsController =
                WindowCompat.getInsetsController(window, window.getDecorView());
            if (insetsController != null) {
                insetsController.setAppearanceLightStatusBars(false);
                insetsController.setAppearanceLightNavigationBars(false);
            }
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null || getBridge().getWebView() == null) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                    return;
                }
                final OnBackPressedCallback self = this;
                getBridge().getWebView().evaluateJavascript(
                    "(function(){ try { var ev = new CustomEvent('scalemeter:android-back', { cancelable: true }); return !window.dispatchEvent(ev); } catch(e) { return false; } })()",
                    result -> {
                        if (!"true".equals(result) && !"\\"true\\"".equals(result)) {
                            self.setEnabled(false);
                            getOnBackPressedDispatcher().onBackPressed();
                            self.setEnabled(true);
                        }
                    }
                );
            }
        });
    }
}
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
