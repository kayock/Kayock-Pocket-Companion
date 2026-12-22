package com.kayock.pocketcompanion;

import android.app.Activity;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Settings screen for the Pocket HTTPS base URL and device label. */
public class SettingsActivity extends Activity {
    private EditText baseUrlInput;
    private EditText profileInput;
    private Button testButton;
    private TextView testStatus;
    private SharedPreferences prefs;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_settings);
        prefs = getSharedPreferences(PocketConfig.PREFS, MODE_PRIVATE);
        baseUrlInput = findViewById(R.id.baseUrlInput);
        profileInput = findViewById(R.id.profileInput);
        testButton = findViewById(R.id.testButton);
        testStatus = findViewById(R.id.testStatus);

        baseUrlInput.setText(prefs.getString(PocketConfig.KEY_BASE_URL, PocketConfig.DEFAULT_BASE_URL));
        profileInput.setText(prefs.getString(PocketConfig.KEY_PROFILE, "Android device"));

        testButton.setOnClickListener(v -> testConnection());
        findViewById(R.id.cancelButton).setOnClickListener(v -> {
            setResult(RESULT_CANCELED);
            finish();
        });
        findViewById(R.id.saveButton).setOnClickListener(v -> save());
    }

    private String validatedUrl() {
        try {
            return PocketConfig.normalizeHttpsUrl(baseUrlInput.getText().toString());
        } catch (IllegalArgumentException e) {
            baseUrlInput.setError(getString(R.string.url_must_be_https));
            testStatus.setText(R.string.url_must_be_https);
            return null;
        }
    }

    private void save() {
        String normalized = validatedUrl();
        if (normalized == null) return;
        String profile = profileInput.getText().toString().trim();
        if (profile.isEmpty()) profile = "Android device";
        prefs.edit()
                .putString(PocketConfig.KEY_BASE_URL, normalized)
                .putString(PocketConfig.KEY_PROFILE, profile)
                .apply();
        setResult(RESULT_OK);
        finish();
    }

    private void testConnection() {
        String normalized = validatedUrl();
        if (normalized == null) return;
        testButton.setEnabled(false);
        testStatus.setText(R.string.testing);
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(normalized + "/api/health");
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(5000);
                conn.setRequestMethod("GET");
                conn.setUseCaches(false);
                int code = conn.getResponseCode();
                InputStream stream = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
                StringBuilder body = new StringBuilder();
                if (stream != null) {
                    try (BufferedReader reader = new BufferedReader(
                            new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = reader.readLine()) != null) {
                            body.append(line);
                        }
                    }
                }
                if (code != 200) {
                    runOnUiThread(() -> showTestResult(getString(R.string.test_failed,
                            "HTTP " + code)));
                    return;
                }
                String version;
                try {
                    version = new JSONObject(body.toString()).optString("version", "?");
                } catch (Exception e) {
                    version = "?";
                }
                final String shownVersion = version;
                runOnUiThread(() -> showTestResult(getString(R.string.test_ok, shownVersion)));
            } catch (Exception e) {
                String message = describeFailure(e);
                runOnUiThread(() -> showTestResult(getString(R.string.test_failed, message)));
            } finally {
                if (conn != null) conn.disconnect();
            }
        }, "pocket-settings-check").start();
    }

    /** Map network/TLS failures to clear, actionable messages (no TLS bypass). */
    private String describeFailure(Exception e) {
        Throwable root = e;
        while (root.getCause() != null && root.getCause() != root) {
            root = root.getCause();
        }
        if (e instanceof javax.net.ssl.SSLException
                || root instanceof javax.net.ssl.SSLException
                || e instanceof java.security.cert.CertificateException
                || root instanceof java.security.cert.CertificateException) {
            return getString(R.string.test_tls_untrusted);
        }
        if (e instanceof java.net.UnknownHostException || root instanceof java.net.UnknownHostException) {
            return getString(R.string.test_host_not_found);
        }
        if (e instanceof java.net.SocketTimeoutException || root instanceof java.net.SocketTimeoutException) {
            return getString(R.string.test_timeout);
        }
        if (e instanceof java.net.ConnectException || root instanceof java.net.ConnectException) {
            return getString(R.string.test_connect_failed);
        }
        if (e instanceof java.io.IOException || root instanceof java.io.IOException) {
            return getString(R.string.test_network_error) + " (" + root.getClass().getSimpleName() + ")";
        }
        return e.getClass().getSimpleName() + ": " + e.getMessage();
    }

    private void showTestResult(String text) {
        if (isFinishing() || isDestroyed()) return;
        testButton.setEnabled(true);
        testStatus.setText(text);
    }
}
