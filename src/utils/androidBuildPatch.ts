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

  const hasPdfViewFilter = out.includes('android:mimeType="application/pdf"');
  const hasCadViewFilter = out.includes('android:mimeType="application/acad"');
  const hasOctetViewFilter = out.includes('SCALEMETER_CAD_INTENT_FILTERS_V2');
  const hasSendFilter = out.includes('android.intent.action.SEND');

  const pdfAndImageViewFilters = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:mimeType="application/pdf" />
                <data android:mimeType="application/x-pdf" />
                <data android:mimeType="application/acrobat" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:mimeType="image/*" />
            </intent-filter>`;

  const cadAndShareFilters = `
            <!-- SCALEMETER_CAD_INTENT_FILTERS_V2 -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:mimeType="application/acad" />
                <data android:mimeType="application/x-acad" />
                <data android:mimeType="application/autocad_dwg" />
                <data android:mimeType="application/x-autocad" />
                <data android:mimeType="application/dwg" />
                <data android:mimeType="application/x-dwg" />
                <data android:mimeType="image/vnd.dwg" />
                <data android:mimeType="image/x-dwg" />
                <data android:mimeType="drawing/dwg" />
                <data android:mimeType="application/dxf" />
                <data android:mimeType="application/x-dxf" />
                <data android:mimeType="image/vnd.dxf" />
                <data android:mimeType="image/x-dxf" />
                <data android:mimeType="drawing/dxf" />
                <data android:mimeType="application/octet-stream" />
                <data android:mimeType="binary/octet-stream" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:host="*" />
                <data android:mimeType="*/*" />
                <data android:pathPattern=".*\\.dwg" />
                <data android:pathPattern=".*\\..*\\.dwg" />
                <data android:pathPattern=".*\\..*\\..*\\.dwg" />
                <data android:pathPattern=".*\\..*\\..*\\..*\\.dwg" />
                <data android:pathPattern=".*\\..*\\..*\\..*\\..*\\.dwg" />
                <data android:pathPattern=".*\\.DWG" />
                <data android:pathPattern=".*\\..*\\.DWG" />
                <data android:pathPattern=".*\\..*\\..*\\.DWG" />
                <data android:pathPattern=".*\\.Dwg" />
                <data android:pathPattern=".*\\.dxf" />
                <data android:pathPattern=".*\\..*\\.dxf" />
                <data android:pathPattern=".*\\..*\\..*\\.dxf" />
                <data android:pathPattern=".*\\..*\\..*\\..*\\.dxf" />
                <data android:pathPattern=".*\\.DXF" />
                <data android:pathPattern=".*\\..*\\.DXF" />
                <data android:pathPattern=".*\\.Dxf" />
                <data android:pathPattern=".*\\.pdf" />
                <data android:pathPattern=".*\\..*\\.pdf" />
                <data android:pathPattern=".*\\..*\\..*\\.pdf" />
                <data android:pathPattern=".*\\..*\\..*\\..*\\.pdf" />
                <data android:pathPattern=".*\\.PDF" />
                <data android:pathPattern=".*\\..*\\.PDF" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:host="*" />
                <data android:pathPattern=".*\\.dwg" />
                <data android:pathPattern=".*\\..*\\.dwg" />
                <data android:pathPattern=".*\\..*\\..*\\.dwg" />
                <data android:pathPattern=".*\\.DWG" />
                <data android:pathPattern=".*\\.dxf" />
                <data android:pathPattern=".*\\..*\\.dxf" />
                <data android:pathPattern=".*\\.DXF" />
                <data android:pathPattern=".*\\.pdf" />
                <data android:pathPattern=".*\\..*\\.pdf" />
                <data android:pathPattern=".*\\.PDF" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="application/pdf" />
                <data android:mimeType="application/x-pdf" />
                <data android:mimeType="application/acrobat" />
                <data android:mimeType="application/acad" />
                <data android:mimeType="application/x-acad" />
                <data android:mimeType="application/autocad_dwg" />
                <data android:mimeType="application/x-autocad" />
                <data android:mimeType="application/dwg" />
                <data android:mimeType="application/x-dwg" />
                <data android:mimeType="image/vnd.dwg" />
                <data android:mimeType="image/x-dwg" />
                <data android:mimeType="drawing/dwg" />
                <data android:mimeType="application/dxf" />
                <data android:mimeType="application/x-dxf" />
                <data android:mimeType="image/vnd.dxf" />
                <data android:mimeType="image/x-dxf" />
                <data android:mimeType="drawing/dxf" />
                <data android:mimeType="application/octet-stream" />
                <data android:mimeType="binary/octet-stream" />
                <data android:mimeType="image/*" />
            </intent-filter>`;

  let filtersToInject = '';
  if (!hasPdfViewFilter) {
    filtersToInject += pdfAndImageViewFilters;
  }
  if (!hasCadViewFilter || !hasSendFilter || !hasOctetViewFilter) {
    filtersToInject += cadAndShareFilters;
  }
  if (filtersToInject) {
    out = out.replace('</activity>', `${filtersToInject}\n\n        </activity>`);
  }

  const permissionsToEnsure = [
    '<uses-permission android:name="android.permission.INTERNET" />',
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

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private final ExecutorService intentExecutor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private volatile String pendingIntentFileJson = null;
    private boolean handledLaunchIntent = false;

    private class IntentFileJsBridge {
        @JavascriptInterface
        public String consumePendingIntentFile() {
            String payload = pendingIntentFileJson;
            pendingIntentFileJson = null;
            return payload;
        }
    }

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

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(
                new IntentFileJsBridge(),
                "ScaleMeterIntentBridge"
            );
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

        if (!handledLaunchIntent) {
            handledLaunchIntent = true;
            handleIncomingIntent(getIntent());
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handledLaunchIntent = true;
        handleIncomingIntent(intent);
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        Uri targetUri = null;
        if (Intent.ACTION_VIEW.equals(action)) {
            targetUri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            targetUri = extractStreamUri(intent);
        }
        if (targetUri == null && intent.getClipData() != null && intent.getClipData().getItemCount() > 0) {
            ClipData.Item item = intent.getClipData().getItemAt(0);
            if (item != null) {
                targetUri = item.getUri();
            }
        }
        if (targetUri == null) return;

        final Uri uriToImport = targetUri;
        final String fallbackMime = intent.getType();
        intentExecutor.execute(() -> copyUriAndDispatchToWebView(uriToImport, fallbackMime));
    }

    @SuppressWarnings("deprecation")
    private Uri extractStreamUri(Intent intent) {
        if (Build.VERSION.SDK_INT >= 33) {
            return intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        }
        return intent.getParcelableExtra(Intent.EXTRA_STREAM);
    }

    private void copyUriAndDispatchToWebView(Uri uri, String fallbackMime) {
        ContentResolver resolver = getContentResolver();
        if (resolver == null) return;

        String rawName = null;
        try (Cursor cursor = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    rawName = cursor.getString(idx);
                }
            }
        } catch (Exception ignored) {
            // Fall back to URI path segment
        }

        if (rawName == null || rawName.trim().isEmpty()) {
            rawName = uri.getLastPathSegment();
        }
        if (rawName == null || rawName.trim().isEmpty()) {
            rawName = "blueprint";
        }
        String cleanName = new File(rawName).getName().replaceAll("[\\\\/:*?\\"<>|]", "_");
        if (cleanName.isEmpty()) {
            cleanName = "blueprint";
        }

        String mimeType = null;
        try {
            mimeType = resolver.getType(uri);
        } catch (Exception ignored) {
            mimeType = null;
        }
        if (mimeType == null || mimeType.trim().isEmpty()) {
            mimeType = fallbackMime != null ? fallbackMime : "application/octet-stream";
        }

        if (!cleanName.contains(".") && mimeType != null) {
            String lowerMime = mimeType.toLowerCase(Locale.ROOT);
            if (lowerMime.contains("pdf")) {
                cleanName = cleanName + ".pdf";
            } else if (lowerMime.contains("dxf")) {
                cleanName = cleanName + ".dxf";
            } else if (lowerMime.contains("dwg") || lowerMime.contains("acad")) {
                cleanName = cleanName + ".dwg";
            } else {
                String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(lowerMime);
                if (ext != null && !ext.isEmpty()) {
                    cleanName = cleanName + "." + ext;
                }
            }
        }

        File cacheFolder = new File(getCacheDir(), "incoming_intent");
        if (!cacheFolder.exists()) {
            cacheFolder.mkdirs();
        }
        long cutoffMs = System.currentTimeMillis() - 24L * 60L * 60L * 1000L;
        File[] existing = cacheFolder.listFiles();
        if (existing != null) {
            for (File f : existing) {
                if (f.isFile() && f.lastModified() < cutoffMs) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
        }

        File outFile = new File(cacheFolder, System.currentTimeMillis() + "_" + cleanName);
        try (InputStream in = resolver.openInputStream(uri);
             FileOutputStream out = new FileOutputStream(outFile)) {
            if (in == null) return;
            byte[] buf = new byte[16384];
            int len;
            while ((len = in.read(buf)) != -1) {
                out.write(buf, 0, len);
            }
            out.flush();
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            outFile.delete();
            return;
        }

        try {
            JSONObject obj = new JSONObject();
            obj.put("path", outFile.getAbsolutePath());
            obj.put("name", cleanName);
            obj.put("mimeType", mimeType);
            final String payloadJson = obj.toString();
            pendingIntentFileJson = payloadJson;

            final String quotedJson = JSONObject.quote(payloadJson);
            mainHandler.post(() -> {
                if (getBridge() == null) return;
                WebView webView = getBridge().getWebView();
                if (webView == null) return;
                String js = "(function(){ try { var p = JSON.parse(" + quotedJson + "); window.__scalemeterPendingIntentFile = p; window.dispatchEvent(new CustomEvent('scalemeter:open-intent-file', { detail: p })); } catch(e) {} })()";
                webView.evaluateJavascript(js, null);
            });
        } catch (Exception ignored) {
            // Ignore JSON serialization failures
        }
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
