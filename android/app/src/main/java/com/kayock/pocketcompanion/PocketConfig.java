package com.kayock.pocketcompanion;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** Shared configuration rules for the thin Android wrapper. */
public final class PocketConfig {
    public static final String PREFS = "pocket_wrapper";
    public static final String KEY_BASE_URL = "base_url";
    public static final String KEY_PROFILE = "profile";
    public static final String KEY_DEVICE_ID = "device_id";
    // Documentation/example LAN address. Users should change this in Settings if needed.
    public static final String DEFAULT_BASE_URL = "https://10.0.0.202:7475";

    private PocketConfig() {}

    /**
     * Validate and normalize a Pocket base URL. Only https is accepted so the
     * wrapper can never silently fall back to cleartext HTTP.
     */
    public static String normalizeHttpsUrl(String raw) {
        String value = (raw == null ? "" : raw.trim());
        if (value.isEmpty()) {
            throw new IllegalArgumentException("URL is empty");
        }
        if (!value.toLowerCase(Locale.ROOT).startsWith("https://")) {
            throw new IllegalArgumentException("URL must start with https://");
        }
        try {
            URI uri = new URI(value);
            if (uri.getScheme() == null || !"https".equalsIgnoreCase(uri.getScheme())) {
                throw new IllegalArgumentException("URL must use https");
            }
            if (uri.getHost() == null || uri.getHost().trim().isEmpty()) {
                throw new IllegalArgumentException("URL must include a host");
            }
            if (uri.getUserInfo() != null) {
                throw new IllegalArgumentException("URL must not include credentials");
            }
            if (uri.getRawQuery() != null || uri.getRawFragment() != null) {
                throw new IllegalArgumentException("Enter the base URL without query or fragment");
            }
        } catch (URISyntaxException e) {
            throw new IllegalArgumentException("URL is not valid");
        }
        while (value.endsWith("/")) {
            value = value.substring(0, value.length() - 1);
        }
        return value;
    }

    public static String hostOf(String normalizedUrl) {
        try {
            String host = new URI(normalizedUrl).getHost();
            return host == null ? "" : host.toLowerCase(Locale.ROOT);
        } catch (URISyntaxException e) {
            return "";
        }
    }

    public static int portOf(String normalizedUrl) {
        try {
            URI uri = new URI(normalizedUrl);
            return uri.getPort() == -1 ? 443 : uri.getPort();
        } catch (URISyntaxException e) {
            return 443;
        }
    }
}
