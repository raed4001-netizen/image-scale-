package com.scalemeter.studio;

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
                        if (!"true".equals(result) && !"\"true\"".equals(result)) {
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
