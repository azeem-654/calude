package com.protectedcentral.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/**
 * The shell's own WebView client: "No connection" only when there is none.
 *
 * Capacitor's client loads `server.errorPath` for every main-frame
 * onReceivedError and every main-frame onReceivedHttpError (any 4xx/5xx), so
 * the owner's phone showed "No connection" while online and stayed on it
 * (docs/audit/2026-12-05-phone-fixes-brief-for-cloud.md on local/results).
 * Here:
 *  - an HTTP status never replaces the page: the server's own answer shows,
 *    as it would in Chrome, and is logged;
 *  - a network failure (host lookup, connect, timeout) while Android says
 *    there is no working network shows the offline page;
 *  - any other main-frame failure is retried once, a second later; failing
 *    again, the page says it did not load (not "No connection") and why.
 * The page always carries the failing address and Android's error code, so a
 * screenshot says what happened (release builds cannot be inspected).
 *
 * errorPath is stripped from the Android build (mobile/build.sh) so the base
 * class's swap cannot run; it stays in capacitor.config.json for the iPhone.
 */
public class ShellWebViewClient extends BridgeWebViewClient {

    private static final String TAG = "PCShell";
    private static final long RETRY_WINDOW_MS = 30_000;

    private final Bridge bridge;
    private String retriedUrl = null;
    private long retriedAt = 0;

    public ShellWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    /* The base class also tells Capacitor's WebView listeners; it is called
       only while there is no errorPath, because with one it would load it. */
    private boolean baseIsSafe() {
        return bridge.getErrorUrl() == null;
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        if (baseIsSafe()) super.onReceivedError(view, request, error);
        if (!request.isForMainFrame()) return;

        final String url = request.getUrl().toString();
        final int code = error.getErrorCode();
        final boolean networkError =
            code == WebViewClient.ERROR_HOST_LOOKUP || code == WebViewClient.ERROR_CONNECT || code == WebViewClient.ERROR_TIMEOUT;
        final boolean online = isOnline(view.getContext());
        Log.w(TAG, "main-frame load failed: code=" + code + " (" + error.getDescription() + ") online=" + online + " method=" + request.getMethod() + " url=" + url);

        if (networkError && !online) {
            showPage(view, "offline", String.valueOf(code), url);
            return;
        }
        /* Once per address in half a minute, and only a GET: re-sending a form
           by loading its address would turn it into a different request. */
        long now = SystemClock.elapsedRealtime();
        boolean retried = url.equals(retriedUrl) && now - retriedAt < RETRY_WINDOW_MS;
        if (!retried && "GET".equalsIgnoreCase(request.getMethod())) {
            retriedUrl = url;
            retriedAt = now;
            Log.w(TAG, "retrying once: " + url);
            view.postDelayed(() -> view.loadUrl(url), 1000);
            return;
        }
        showPage(view, networkError ? "offline" : "failed", String.valueOf(code), url);
    }

    @Override
    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
        if (baseIsSafe()) super.onReceivedHttpError(view, request, errorResponse);
        if (request.isForMainFrame()) {
            Log.w(TAG, "main-frame HTTP " + errorResponse.getStatusCode() + " (" + errorResponse.getReasonPhrase() + ") url=" + request.getUrl() + " — page left as the server sent it");
        }
    }

    @Override
    public void onPageFinished(WebView view, String url) {
        super.onPageFinished(view, url);
        /* A page that loaded ends the retry for its address. */
        if (url != null && url.equals(retriedUrl)) retriedUrl = null;
    }

    /** Android's own view: a network that reaches the internet (validated, so a captive portal is not "online"). */
    static boolean isOnline(Context ctx) {
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            Network n = cm.getActiveNetwork();
            if (n == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(n);
            return caps != null
                && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        } catch (RuntimeException e) {
            /* Cannot tell (no permission, a vendor quirk): not offline, so the
               page retries and then says it did not load, rather than blaming
               a connection nobody checked. */
            Log.w(TAG, "could not read the network state", e);
            return true;
        }
    }

    /* The bundled offline.html, given its reason in the address it reads
       (location.search). Loaded as data with a local base URL rather than
       through Capacitor's local server, which only serves errorPath by exact
       address and would proxy anything else to the live site. */
    private void showPage(WebView view, String why, String code, String url) {
        String base = bridge.getLocalUrl() + "/offline.html?why=" + Uri.encode(why) + "&code=" + Uri.encode(code) + "&url=" + Uri.encode(url);
        String html;
        try (InputStream in = view.getContext().getAssets().open("public/offline.html")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            html = out.toString(StandardCharsets.UTF_8.name());
        } catch (Exception e) {
            Log.w(TAG, "offline.html missing from the build", e);
            html = "<!doctype html><meta name=viewport content='width=device-width'><body style='font:16px system-ui;padding:24px'>"
                + "<h1>The page did not load</h1><p>Code " + code + "</p>"
                + "<button onclick=\"location.replace('" + bridge.getAppUrl() + "')\">Try again</button>";
        }
        view.loadDataWithBaseURL(base, html, "text/html", "utf-8", null);
    }
}
