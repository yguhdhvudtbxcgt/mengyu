package com.mengyu.chat;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

public class MainActivity extends android.app.Activity {

    private WebView webView;
    private Store store;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            w.setDecorFitsSystemWindows(false);
        } else {
            w.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            w.getAttributes().layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        }
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Color.TRANSPARENT);

        store = new Store(this);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF08080B);

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF08080B);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setMediaPlaybackRequiresUserGesture(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            s.setSafeBrowsingEnabled(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            s.setForceDark(WebSettings.FORCE_DARK_OFF);
        }

        webView.addJavascriptInterface(new Bridge(this, store, webView), "__mengyuNative");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage cm) {
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.deny();
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith("file://")) return false;
                try {
                    startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,
                            request.getUrl()));
                } catch (Exception ignored) {
                }
                return true;
            }
        });

        webView.loadUrl("file:///android_asset/index.html");

        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        applyInsets(root);
        root.postDelayed(new Runnable() {
            @Override public void run() { tuneLayerForWindow(); }
        }, 600);
    }

    /** 让网页自己根据 safe-area 变量留白：把真实 inset 通过 CSS 变量喂进去。 */
    private void applyInsets(final View root) {
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public android.view.WindowInsets onApplyWindowInsets(View v, android.view.WindowInsets insets) {
                pushInsets(insets);
                return insets;
            }
        });
        root.requestApplyInsets();
        // 兜底：有些 ROM 的首次分发早于网页 script 就绪，这里再推一次。
        root.post(new Runnable() {
            @Override public void run() {
                android.view.WindowInsets wi = root.getRootWindowInsets();
                if (wi == null) {
                    int statusBar = 0;
                    int id = getResources().getIdentifier("status_bar_height", "dimen", "android");
                    if (id > 0) statusBar = getResources().getDimensionPixelSize(id);
                    pushPx(statusBar, 0, 0, 0);
                } else {
                    pushInsets(wi);
                }
            }
        });
        root.postDelayed(new Runnable() {
            @Override public void run() {
                android.view.WindowInsets wi = root.getRootWindowInsets();
                if (wi != null) pushInsets(wi);
            }
        }, 900);
    }

    private void pushInsets(android.view.WindowInsets insets) {
        int top, bottom, left, right;
        int ime = 0;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            android.graphics.Insets bars = insets.getInsets(
                    android.view.WindowInsets.Type.systemBars()
                            | android.view.WindowInsets.Type.displayCutout());
            top = bars.top;
            bottom = bars.bottom;
            left = bars.left;
            right = bars.right;
            ime = insets.getInsets(android.view.WindowInsets.Type.ime()).bottom;
        } else {
            top = insets.getSystemWindowInsetTop();
            bottom = insets.getSystemWindowInsetBottom();
            left = insets.getSystemWindowInsetLeft();
            right = insets.getSystemWindowInsetRight();
        }

        // 键盘：用原生 padding 把网页顶起来，比依赖 adjustResize 稳（edge-to-edge 下经常不生效）。
        int keyboard = ime;
        final View root = findViewById(android.R.id.content);
        View child = root instanceof ViewGroup && ((ViewGroup) root).getChildCount() > 0
                ? ((ViewGroup) root).getChildAt(0) : null;
        if (child != null) {
            if (child.getPaddingBottom() != keyboard) {
                child.setPadding(child.getPaddingLeft(), child.getPaddingTop(),
                        child.getPaddingRight(), keyboard);
            }
        }
        // 键盘占用底部空间时，网页自己不用再让出手势条高度
        int cssBottom = keyboard > 0 ? 0 : bottom;
        pushPx(top, cssBottom, left, right);
    }

    private void pushPx(int top, int bottom, int left, int right) {
        float d = getResources().getDisplayMetrics().density;
        final String js = "document.documentElement.style.setProperty('--sat','"
                + (top / d) + "px');"
                + "document.documentElement.style.setProperty('--sab','"
                + (bottom / d) + "px');"
                + "document.documentElement.style.setProperty('--sal','"
                + (left / d) + "px');"
                + "document.documentElement.style.setProperty('--sar','"
                + (right / d) + "px');";
        if (webView == null) return;
        webView.post(new Runnable() {
            @Override public void run() {
                if (webView == null) return;
                webView.evaluateJavascript(js, null);
            }
        });
    }

    /** 外屏/小窗下，部分机型的 WebView 硬件合成会白屏或黑屏，退回软件层。 */
    private void tuneLayerForWindow() {
        if (webView == null) return;
        try {
            float d = getResources().getDisplayMetrics().density;
            int w = (int) (webView.getWidth() / d);
            int h = (int) (webView.getHeight() / d);
            if (w > 0 && h > 0 && w < 420 && h < 560) {
                if (webView.getLayerType() != View.LAYER_TYPE_SOFTWARE) {
                    webView.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
                }
            } else {
                if (webView.getLayerType() != View.LAYER_TYPE_HARDWARE) {
                    webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
                }
            }
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (webView == null) return;
        webView.post(new Runnable() {
            @Override public void run() {
                try {
                    tuneLayerForWindow();
                    android.view.WindowInsets wi = getWindow().getDecorView().getRootWindowInsets();
                    if (wi != null) pushInsets(wi);
                    webView.evaluateJavascript(
                            "window.__mengyu&&window.__mengyu.resize&&window.__mengyu.resize()", null);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    @Override
    public void onMultiWindowModeChanged(boolean isInMultiWindowMode) {
        super.onMultiWindowModeChanged(isInMultiWindowMode);
        if (webView == null) return;
        webView.postDelayed(new Runnable() {
            @Override public void run() {
                try {
                    tuneLayerForWindow();
                    android.view.WindowInsets wi = getWindow().getDecorView().getRootWindowInsets();
                    if (wi != null) pushInsets(wi);
                    webView.evaluateJavascript(
                            "window.__mengyu&&window.__mengyu.resize&&window.__mengyu.resize()", null);
                } catch (Throwable ignored) {
                }
            }
        }, 120);
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{return window.__mengyu&&window.__mengyu.back?String(window.__mengyu.back()):'0'}catch(e){return '0'}})()",
                value -> {
                    if (!"\"true\"".equals(value) && !"true".equals(value)) {
                        moveTaskToBack(true);
                    }
                });
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) webView.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
