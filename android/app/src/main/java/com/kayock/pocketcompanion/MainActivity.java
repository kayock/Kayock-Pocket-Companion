package com.kayock.pocketcompanion;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Pocket Companion Ultra 2.1 Android client: a thin, trusted-TLS WebView over
 * the existing LAN PWA. No second backend state, no analytics, no background
 * capture. Cleartext HTTP and SSL-error bypasses are disabled.
 */
public class MainActivity extends Activity {
    private static final String TAG = "PocketCompanion";
    private static final int REQ_PERMISSIONS = 4201;
    private static final int REQ_SETTINGS = 4202;
    private static final int REQ_FILE_CHOOSER = 4203;

    private WebView webView;
    private TextView statusText;
    private SharedPreferences prefs;
    private String baseUrl;
    private String baseHost;
    private int basePort;
    private String deviceId;
    private String profileLabel;
    private boolean showingOfflineShell = false;

    private PermissionRequest pendingPermissionRequest;
    private String[] pendingPermissionResources;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean needsInitialSetup = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        prefs = getSharedPreferences(PocketConfig.PREFS, MODE_PRIVATE);

        deviceId = prefs.getString(PocketConfig.KEY_DEVICE_ID, "");
        if (deviceId.isEmpty()) {
            deviceId = "android-" + UUID.randomUUID();
            prefs.edit().putString(PocketConfig.KEY_DEVICE_ID, deviceId).apply();
        }
        profileLabel = prefs.getString(PocketConfig.KEY_PROFILE, "Android device");
        String storedUrl = prefs.getString(PocketConfig.KEY_BASE_URL, PocketConfig.DEFAULT_BASE_URL);
        try {
            baseUrl = PocketConfig.normalizeHttpsUrl(storedUrl);
        } catch (IllegalArgumentException e) {
            baseUrl = PocketConfig.DEFAULT_BASE_URL;
            prefs.edit().putString(PocketConfig.KEY_BASE_URL, baseUrl).apply();
        }
        baseHost = PocketConfig.hostOf(baseUrl);
        basePort = PocketConfig.portOf(baseUrl);

        statusText = findViewById(R.id.statusText);
        webView = findViewById(R.id.webview);
        Button settingsButton = findViewById(R.id.settingsButton);
        settingsButton.setOnClickListener(v -> openSettings());

        configureWebView();
        webView.addJavascriptInterface(new PocketBridge(), "PocketAndroid");

        if (savedInstanceState != null && webView.restoreState(savedInstanceState) != null) {
            return;
        }
        // First run: no server URL has been saved yet. Open Settings with clear
        // guidance instead of failing against a placeholder host.
        if (!prefs.contains(PocketConfig.KEY_BASE_URL)) {
            needsInitialSetup = true;
            statusText.setText(R.string.status_first_run);
            openSettings();
            return;
        }
        loadPocket();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setLoadsImagesAutomatically(true);
        settings.setSafeBrowsingEnabled(true);
        settings.setUserAgentString(settings.getUserAgentString() + " PocketAndroid/2.2");

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, false);

        webView.setBackgroundColor(0xFF070B14);
        webView.setWebViewClient(new PocketWebViewClient());
        webView.setWebChromeClient(new PocketChromeClient());
        webView.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
    }

    private void loadPocket() {
        showingOfflineShell = false;
        statusText.setText(R.string.status_connecting);
        webView.loadUrl(baseUrl + "/");
    }

    private void openSettings() {
        startActivityForResult(new Intent(this, SettingsActivity.class), REQ_SETTINGS);
    }

    /** JS interface used only by the local Pocket page and bundled offline shell. */
    public class PocketBridge {
        @JavascriptInterface
        public void updateStatus(String text) {
            if (text == null) return;
            runOnUiThread(() -> {
                if (!isFinishing() && !isDestroyed()) statusText.setText(text);
            });
        }

        @JavascriptInterface
        public void openSettings() {
            runOnUiThread(() -> {
                if (!isFinishing() && !isDestroyed()) MainActivity.this.openSettings();
            });
        }

        @JavascriptInterface
        public String currentUrl() {
            return baseUrl;
        }
    }

    /**
     * Preseed the PWA's existing localStorage deviceId so the page registers
     * this wrapper as a durable Android device through /api/devices/register.
     * No separate client database is created.
     */
    private String seedScript() {
        String id = JSONObject.quote(deviceId);
        String label = JSONObject.quote(profileLabel);
        return "(function(){try{var k='kpc.v1';var s={};try{s=JSON.parse(localStorage.getItem(k)||'{}')||{};}catch(e){s={};}"
                + "if(!s.deviceId||String(s.deviceId).indexOf('android-')!==0){s.deviceId=" + id + ";}"
                + "if(!s.deviceLabel){s.deviceLabel=" + label + ";}"
                + "localStorage.setItem(k,JSON.stringify(s));}catch(e){}})()";
    }

    private String statusScript() {
        return "(function(){try{"
                + "var h=fetch('/api/health',{cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});"
                + "var m=fetch('/api/model/status',{cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});"
                + "Promise.all([h,m]).then(function(a){var health=a[0]||{};var model=a[1]||{};"
                + "if(!a[0]){window.PocketAndroid&&window.PocketAndroid.updateStatus('Pocket · offline or TLS not trusted');return;}"
                + "var selected=model.selected||model.model||'model?';var host=model.host||'host?';"
                + "var txt='Pocket '+(health.version||'?')+' · '+selected+' · '+host;"
                + "window.PocketAndroid&&window.PocketAndroid.updateStatus(txt);"
                + "}).catch(function(){window.PocketAndroid&&window.PocketAndroid.updateStatus('Pocket · offline or TLS not trusted');});"
                + "}catch(e){}})()";
    }

    private boolean isPocketOrigin(Uri uri) {
        if (uri == null || uri.getScheme() == null || !"https".equalsIgnoreCase(uri.getScheme())) return false;
        String host = uri.getHost();
        if (host == null) return false;
        int port = uri.getPort() == -1 ? 443 : uri.getPort();
        return host.equalsIgnoreCase(baseHost) && port == basePort;
    }

    private void loadOfflineShell() {
        showingOfflineShell = true;
        try (InputStream in = getAssets().open("offline.html")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            String html = out.toString(StandardCharsets.UTF_8.name());
            webView.loadDataWithBaseURL(baseUrl, html, "text/html", "utf-8", baseUrl + "#offline");
            statusText.setText(R.string.status_offline);
        } catch (Exception e) {
            Log.e(TAG, "offline shell failed", e);
            statusText.setText(R.string.status_offline);
        }
    }

    private class PocketWebViewClient extends WebViewClient {
        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            super.onPageStarted(view, url, favicon);
            if (url != null && url.startsWith("https://") && isPocketOrigin(Uri.parse(url))) {
                showingOfflineShell = false;
                view.evaluateJavascript(seedScript(), null);
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            if (showingOfflineShell || url == null || !url.startsWith("https://")) return;
            view.evaluateJavascript(statusScript(), null);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (isPocketOrigin(uri)) return false;
            // Never load cleartext or external origins inside the trusted wrapper.
            statusText.setText("Pocket · blocked non-Pocket link");
            return true;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            Uri uri = Uri.parse(url);
            if (isPocketOrigin(uri)) return false;
            statusText.setText("Pocket · blocked non-Pocket link");
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            super.onReceivedError(view, request, error);
            if (request != null && request.isForMainFrame()) {
                Log.w(TAG, "main frame error: " + error.getDescription());
                loadOfflineShell();
            }
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, android.net.http.SslError error) {
            // CRITICAL: never call handler.proceed(). Trust must come from the
            // Android system/user CA store configured in network_security_config.
            Log.w(TAG, "TLS certificate error; refusing connection: " + error.getUrl());
            handler.cancel();
            statusText.setText("Pocket · TLS untrusted — install LAN CA certificate");
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
            super.onReceivedHttpError(view, request, errorResponse);
            if (request != null && request.isForMainFrame() && errorResponse.getStatusCode() >= 500) {
                statusText.setText("Pocket · server error " + errorResponse.getStatusCode());
            }
        }
    }

    private class PocketChromeClient extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            runOnUiThread(() -> handlePermissionRequest(request));
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (pendingPermissionRequest == request) {
                pendingPermissionRequest = null;
                pendingPermissionResources = null;
            }
        }

        @Override
        public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(null);
            }
            filePathCallback = callback;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            // Allow JSON/CSV imports for user-created flashcard decks and notes.
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                    "application/json", "text/plain", "text/csv", "text/*", "application/*"
            });
            try {
                startActivityForResult(intent, REQ_FILE_CHOOSER);
                return true;
            } catch (ActivityNotFoundException e) {
                filePathCallback = null;
                callback.onReceiveValue(null);
                return false;
            }
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage message) {
            return true;
        }
    }

    private void handlePermissionRequest(PermissionRequest request) {
        if (isFinishing() || isDestroyed() || request == null) return;
        Uri origin = Uri.parse(request.getOrigin().toString());
        if (!isPocketOrigin(origin)) {
            request.deny();
            return;
        }
        String[] resources = request.getResources();
        List<String> androidPermissions = new ArrayList<>();
        for (String resource : resources) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                androidPermissions.add(Manifest.permission.RECORD_AUDIO);
            } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                androidPermissions.add(Manifest.permission.CAMERA);
            }
        }
        if (androidPermissions.isEmpty()) {
            request.deny();
            return;
        }
        List<String> missing = new ArrayList<>();
        for (String permission : androidPermissions) {
            if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
                if (!missing.contains(permission)) missing.add(permission);
            }
        }
        if (missing.isEmpty()) {
            request.grant(resources);
            return;
        }
        if (pendingPermissionRequest != null) {
            pendingPermissionRequest.deny();
        }
        pendingPermissionRequest = request;
        pendingPermissionResources = resources;
        requestPermissions(missing.toArray(new String[0]), REQ_PERMISSIONS);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_PERMISSIONS) return;
        PermissionRequest request = pendingPermissionRequest;
        String[] resources = pendingPermissionResources;
        pendingPermissionRequest = null;
        pendingPermissionResources = null;
        if (request == null || resources == null) return;
        boolean allGranted = grantResults.length > 0;
        for (int result : grantResults) {
            if (result != PackageManager.PERMISSION_GRANTED) {
                allGranted = false;
                break;
            }
        }
        if (!allGranted) {
            request.deny();
            return;
        }
        // Only grant the resources that this page requested and that map to the
        // permissions just approved. Never auto-grant camera for audio-only asks.
        List<String> allowed = new ArrayList<>();
        for (String resource : resources) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource) || PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                allowed.add(resource);
            }
        }
        request.grant(allowed.toArray(new String[0]));
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_SETTINGS) {
            if (resultCode == RESULT_OK) {
                String storedUrl = prefs.getString(PocketConfig.KEY_BASE_URL, PocketConfig.DEFAULT_BASE_URL);
                try {
                    baseUrl = PocketConfig.normalizeHttpsUrl(storedUrl);
                } catch (IllegalArgumentException e) {
                    baseUrl = PocketConfig.DEFAULT_BASE_URL;
                }
                baseHost = PocketConfig.hostOf(baseUrl);
                basePort = PocketConfig.portOf(baseUrl);
                profileLabel = prefs.getString(PocketConfig.KEY_PROFILE, "Android device");
                needsInitialSetup = false;
                loadPocket();
            } else if (needsInitialSetup) {
                statusText.setText(R.string.status_first_run);
            }
            return;
        }
        if (requestCode == REQ_FILE_CHOOSER) {
            if (filePathCallback == null) return;
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    result = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        result[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(result);
            filePathCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onPause() {
        // WebView.onPause pauses page rendering/timers while backgrounded. The
        // PWA's existing visibility handling cancels camera/queued snapshots and
        // releases media; no native background capture exists in this wrapper.
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    protected void onDestroy() {
        if (pendingPermissionRequest != null) {
            try { pendingPermissionRequest.deny(); } catch (Exception ignored) {}
            pendingPermissionRequest = null;
            pendingPermissionResources = null;
        }
        if (filePathCallback != null) {
            try { filePathCallback.onReceiveValue(null); } catch (Exception ignored) {}
            filePathCallback = null;
        }
        if (webView != null) {
            webView.removeJavascriptInterface("PocketAndroid");
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        return super.onKeyDown(keyCode, event);
    }
}
