package com.protectedcentral.app;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Downloads in the shell (build-4 audit, failure 5: "Download PNG" in the
 * Graphics Designer saved nothing, because a WebView has no download manager).
 *
 *  - blob: and data: files come from the page through window.PCShellFiles
 *    (src/services/nativeDownloads.ts reads the blob at the click, before the
 *    page revokes its address). The DownloadListener below catches the ones
 *    that page code does not, reading a blob: address in the page the same way.
 *  - Android 10 and later: saved through MediaStore to Pictures/Protected
 *    Central (images) or Downloads/Protected Central, with no storage
 *    permission. Older phones, or a failed save: the share sheet, through the
 *    FileProvider already in the manifest (cache-path).
 *  - http(s) files go to DownloadManager with the page's cookies for that
 *    address (CookieManager answers per host, so no other site's cookie goes).
 *
 * Only the app's own pages may save (checked against the WebView's address on
 * the main thread), and a file is at most 40 MB.
 */
final class ShellDownloads {
    static final String JS_NAME = "PCShellFiles";
    private static final String TAG = "PCShell";
    private static final int MAX_BYTES = 40 * 1024 * 1024;

    private final Activity activity;
    private final WebView webView;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    private ShellDownloads(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    static void attach(Activity activity, WebView webView) {
        ShellDownloads d = new ShellDownloads(activity, webView);
        webView.addJavascriptInterface(d, JS_NAME);
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) ->
            d.onDownload(url, userAgent, contentDisposition, mimeType));
    }

    /* ── From the page ── */

    @JavascriptInterface
    public void save(final String base64, final String name, final String mime) {
        if (base64 == null || base64.length() > MAX_BYTES / 3 * 4 + 4) { toast("That file is too large to save here."); return; }
        webView.post(() -> {
            if (!fromOwnSite()) { Log.w(TAG, "save refused: page is not the app"); return; }
            io.execute(() -> {
                byte[] bytes;
                try { bytes = Base64.decode(base64, Base64.DEFAULT); }
                catch (IllegalArgumentException e) { toast("Couldn't save the file."); return; }
                store(bytes, name, mime);
            });
        });
    }

    @JavascriptInterface
    public void failed(String why) {
        Log.w(TAG, "page could not read the file: " + why);
        toast("Couldn't save the file.");
    }

    /* ── WebView's DownloadListener ── */

    private void onDownload(String url, String userAgent, String contentDisposition, String mimeType) {
        if (url == null) return;
        String mime = mimeType == null || mimeType.isEmpty() ? "application/octet-stream" : mimeType;
        String name = URLUtil.guessFileName(url, contentDisposition, mime);
        if (url.startsWith("blob:")) {
            String js = "(function(u,n){fetch(u).then(function(r){return r.blob()}).then(function(b){"
                + "var f=new FileReader();f.onload=function(){var s=String(f.result);"
                + "window." + JS_NAME + ".save(s.slice(s.indexOf(',')+1),n,b.type||'application/octet-stream')};"
                + "f.readAsDataURL(b)}).catch(function(e){window." + JS_NAME + ".failed(String(e))})})("
                + quote(url) + "," + quote(name) + ")";
            webView.post(() -> webView.evaluateJavascript(js, null));
            return;
        }
        if (url.startsWith("data:")) {
            final String n = name;
            webView.post(() -> {
                if (!fromOwnSite()) return;
                io.execute(() -> saveDataUrl(url, n));
            });
            return;
        }
        if (url.startsWith("https://") || url.startsWith("http://")) {
            try {
                DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
                String cookies = CookieManager.getInstance().getCookie(url);
                if (cookies != null) r.addRequestHeader("Cookie", cookies);
                if (userAgent != null) r.addRequestHeader("User-Agent", userAgent);
                r.setMimeType(mime);
                r.setTitle(name);
                r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                /* Below Android 10 a public folder needs a storage permission the
                   app does not ask for; DownloadManager's own folder needs none. */
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                }
                DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm == null) { toast("Couldn't start the download."); return; }
                dm.enqueue(r);
                toast("Downloading " + name + "…");
            } catch (Exception e) {
                Log.w(TAG, "download failed", e);
                toast("Couldn't start the download.");
            }
        }
    }

    private void saveDataUrl(String url, String name) {
        int comma = url.indexOf(',');
        if (comma < 0) { toast("Couldn't save the file."); return; }
        String head = url.substring(5, comma);
        String mime = head.split(";")[0];
        if (mime.isEmpty()) mime = "application/octet-stream";
        try {
            byte[] bytes = head.endsWith(";base64")
                ? Base64.decode(url.substring(comma + 1), Base64.DEFAULT)
                : Uri.decode(url.substring(comma + 1)).getBytes(StandardCharsets.UTF_8);
            store(bytes, name, mime);
        } catch (IllegalArgumentException e) {
            toast("Couldn't save the file.");
        }
    }

    /* ── Writing the file ── */

    private void store(byte[] bytes, String name, String mime) {
        if (bytes.length == 0 || bytes.length > MAX_BYTES) { toast("That file is too large to save here."); return; }
        String type = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
        String file = cleanName(name, type);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                boolean image = type.startsWith("image/");
                ContentResolver cr = activity.getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, file);
                v.put(MediaStore.MediaColumns.MIME_TYPE, type);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, (image ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS) + "/Protected Central");
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri where = image
                    ? MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                    : MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                Uri item = cr.insert(where, v);
                if (item == null) throw new IOException("MediaStore gave no row");
                try (OutputStream out = cr.openOutputStream(item)) {
                    if (out == null) throw new IOException("MediaStore gave no stream");
                    out.write(bytes);
                }
                v.clear();
                v.put(MediaStore.MediaColumns.IS_PENDING, 0);
                cr.update(item, v, null, null);
                toast("Saved to " + (image ? "Pictures" : "Downloads") + " › Protected Central");
                return;
            } catch (Exception e) {
                Log.w(TAG, "MediaStore save failed; offering the share sheet", e);
            }
        }
        share(bytes, file, type);
    }

    private void share(byte[] bytes, String file, String type) {
        try {
            File dir = new File(activity.getCacheDir(), "shared");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("no cache folder");
            File f = new File(dir, file);
            try (FileOutputStream out = new FileOutputStream(f)) { out.write(bytes); }
            Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", f);
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType(type)
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.runOnUiThread(() -> activity.startActivity(Intent.createChooser(send, file)));
        } catch (Exception e) {
            Log.w(TAG, "share failed", e);
            toast("Couldn't save the file.");
        }
    }

    /* ── Helpers ── */

    /** Called on the main thread: the WebView's address is the app's own. */
    private boolean fromOwnSite() {
        String url = webView.getUrl();
        if (url == null) return false;
        Uri u = Uri.parse(url);
        String host = u.getHost();
        return "https".equals(u.getScheme()) && host != null
            && (host.equals("protectedcentral.com") || host.endsWith(".protectedcentral.com"));
    }

    private static String cleanName(String name, String type) {
        String n = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]+", " ").trim();
        if (n.isEmpty()) n = "download";
        if (n.length() > 120) n = n.substring(n.length() - 120);
        if (!n.contains(".")) {
            String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(type);
            if (ext != null) n = n + "." + ext;
        }
        return n;
    }

    private static String quote(String s) {
        return "'" + s.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "") + "'";
    }

    private void toast(String msg) {
        activity.runOnUiThread(() -> Toast.makeText(activity, msg, Toast.LENGTH_LONG).show());
    }
}
