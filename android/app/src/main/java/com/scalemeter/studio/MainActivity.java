package com.scalemeter.studio;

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
                        if (!"true".equals(result) && !"\"true\"".equals(result)) {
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
        String cleanName = new File(rawName).getName().replaceAll("[\\/:*?\"<>|]", "_");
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
