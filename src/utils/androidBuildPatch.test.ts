import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAdaptiveIconXml,
  buildAndroidColorsXml,
  buildAndroidStylesXml,
  buildMainActivityJava,
  patchAndroidManifest,
  patchAppBuildGradle,
  patchLauncherBackgroundXml,
} from './androidBuildPatch.ts';

const SAMPLE_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name">
        <activity
            android:name=".MainActivity"
            android:exported="true">
        </activity>
    </application>
    <uses-permission android:name="android.permission.INTERNET" />
</manifest>`;

const SAMPLE_BUILD_GRADLE = `android {
    namespace = "com.scalemeter.studio"
    defaultConfig {
        applicationId "com.scalemeter.studio"
        versionCode 1
        versionName "1.0"
    }
    buildTypes {
        release {
            minifyEnabled true
            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
        }
    }
}`;

describe('androidBuildPatch', () => {
  it('adds hardwareAccelerated, largeHeap, adjustResize, PDF/DWG/DXF/image VIEW + SEND intent-filters, and media permissions idempotently', () => {
    const once = patchAndroidManifest(SAMPLE_MANIFEST);
    assert.match(once, /android:hardwareAccelerated="true"/);
    assert.match(once, /android:largeHeap="true"/);
    assert.match(once, /android:windowSoftInputMode="adjustResize"/);
    assert.match(once, /android\.intent\.action\.VIEW/);
    assert.match(once, /android\.intent\.action\.SEND/);
    assert.match(once, /application\/pdf/);
    assert.match(once, /application\/acad/);
    assert.match(once, /application\/dxf/);
    assert.match(once, /application\/octet-stream/);
    assert.match(once, /android:pathPattern="\.\*\\\.dwg"/);
    assert.doesNotMatch(once, /android:pathSuffix/);
    assert.match(once, /image\/\*/);
    assert.match(once, /android\.permission\.READ_MEDIA_IMAGES/);
    assert.match(once, /android\.permission\.READ_EXTERNAL_STORAGE/);

    const twice = patchAndroidManifest(once);
    assert.equal(twice, once);
  });

  it('upgrades an older PDF-only manifest cleanly with DWG/DXF and SEND filters', () => {
    const legacyManifest = SAMPLE_MANIFEST.replace(
      '</activity>',
      `            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="application/pdf" />
            </intent-filter>
        </activity>`
    );
    const upgraded = patchAndroidManifest(legacyManifest);
    assert.match(upgraded, /application\/acad/);
    assert.match(upgraded, /android\.intent\.action\.SEND/);
    assert.equal(patchAndroidManifest(upgraded), upgraded);
  });

  it('updates ic_launcher_background color to ScaleMeter dark slate #0B0F14', () => {
    const xml = `<resources><color name="ic_launcher_background">#FFFFFF</color></resources>`;
    const patched = patchLauncherBackgroundXml(xml);
    assert.equal(
      patched,
      `<resources><color name="ic_launcher_background">#0B0F14</color></resources>`
    );
  });

  it('builds adaptive icon, dark colors XML, dark styles XML, and MainActivity Java intent & back bridge', () => {
    const iconXml = buildAdaptiveIconXml();
    assert.match(iconXml, /@color\/ic_launcher_background/);
    assert.match(iconXml, /@mipmap\/ic_launcher_foreground/);

    const colorsXml = buildAndroidColorsXml();
    assert.match(colorsXml, /#0B0F14/);
    assert.match(colorsXml, /#00E5FF/);

    const stylesXml = buildAndroidStylesXml();
    assert.match(stylesXml, /android:statusBarColor/);
    assert.match(stylesXml, /android:navigationBarColor/);
    assert.match(stylesXml, /windowLightStatusBar">false</);

    const activityJava = buildMainActivityJava();
    assert.match(activityJava, /OnBackPressedCallback/);
    assert.match(activityJava, /scalemeter:android-back/);
    assert.match(activityJava, /onNewIntent/);
    assert.match(activityJava, /ScaleMeterIntentBridge/);
    assert.match(activityJava, /scalemeter:open-intent-file/);
    assert.match(activityJava, /#0B0F14/);
  });

  it('patches versionCode, versionName, and env-based release signingConfig idempotently', () => {
    const once = patchAppBuildGradle(SAMPLE_BUILD_GRADLE, {
      versionCode: 42,
      versionName: '1.2.3',
    });
    assert.match(once, /versionCode 42/);
    assert.match(once, /versionName "1\.2\.3"/);
    assert.match(once, /signingConfigs \{/);
    assert.match(once, /signingConfig signingConfigs\.release/);

    const twice = patchAppBuildGradle(once, {
      versionCode: 42,
      versionName: '1.2.3',
    });
    assert.equal(twice, once);
    assert.ok(once.indexOf('buildTypes {') < once.indexOf('signingConfig signingConfigs.release'));
  });
});
