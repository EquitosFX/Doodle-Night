package com.equitosfx.doodlenight;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Updates Doodle Night from its GitHub releases, the same way Skyfall does: check the "latest"
 * release, compare its build number with this one, download the APK with progress, check its size,
 * then hand it to Android's package installer, which asks the viewer to confirm.
 */
public final class UpdateManager {

    public interface Listener {
        void onUpdateState(String json);
    }

    private static final String RELEASE_URL = "https://api.github.com/repos/EquitosFX/Doodle-Night/releases/tags/latest";
    private static final Pattern BUILD = Pattern.compile("build\\s+(\\d+)", Pattern.CASE_INSENSITIVE);

    static volatile UpdateManager instance;

    private final Context context;
    private final SharedPreferences prefs;
    private final Handler main = new Handler(Looper.getMainLooper());
    private Listener listener;

    public final int currentBuild;
    // idle | checking | uptodate | available | permission | downloading | installing | failed
    private volatile String state = "idle";
    private volatile int availableBuild = 0;
    private volatile String apkUrl = null;
    private volatile long apkSize = 0;
    private volatile float progress = 0f;
    private volatile String message = "";

    public UpdateManager(Context context) {
        this.context = context.getApplicationContext();
        this.prefs = this.context.getSharedPreferences("updates", Context.MODE_PRIVATE);
        int build = 0;
        try {
            PackageInfo info = this.context.getPackageManager().getPackageInfo(this.context.getPackageName(), 0);
            build = Build.VERSION.SDK_INT >= 28 ? (int) info.getLongVersionCode() : info.versionCode;
        } catch (Exception ignored) {
        }
        currentBuild = build;
        instance = this;
    }

    public void setListener(Listener l) {
        listener = l;
    }

    public synchronized String json() {
        try {
            JSONObject o = new JSONObject();
            o.put("state", state);
            o.put("current", currentBuild);
            o.put("available", availableBuild);
            o.put("progress", Math.round(progress * 100));
            o.put("message", message);
            o.put("canInstall", canInstall());
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    private void set(String newState, String msg) {
        state = newState;
        message = msg == null ? "" : msg;
        final String j = json();
        main.post(() -> {
            if (listener != null) listener.onUpdateState(j);
        });
    }

    private boolean busy() {
        return "checking".equals(state) || "downloading".equals(state) || "installing".equals(state);
    }

    /** Checks when the app opens, unless it checked in the last 10 minutes (GitHub allows 60 checks an hour). */
    public void checkOnOpening() {
        long last = prefs.getLong("last_check", 0L);
        if (System.currentTimeMillis() - last > 10 * 60 * 1000L) check();
    }

    public synchronized void check() {
        if (busy()) return;
        set("checking", null);
        new Thread(() -> {
            try {
                fetchLatest();
            } catch (UpdateException e) {
                set("failed", e.getMessage());
            } catch (IOException e) {
                set("failed", "Couldn't reach GitHub. Check the Shield's internet connection and try again.");
            } catch (Exception e) {
                set("failed", "Couldn't read the release details from GitHub.");
            }
        }, "dn-update-check").start();
    }

    private void fetchLatest() throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(RELEASE_URL).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        c.setRequestProperty("Accept", "application/vnd.github+json");
        c.setRequestProperty("User-Agent", "DoodleNight");
        c.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
        int code = c.getResponseCode();
        if (code == 404) throw new UpdateException("No release found on GitHub. If the repository has been made private, updates need a GitHub token.");
        if (code == 403 || code == 429) throw new UpdateException("GitHub is limiting checks for now. Try again in an hour.");
        if (code != 200) throw new UpdateException("GitHub replied with an error (" + code + "). Try again later.");
        String body = readAll(c.getInputStream());
        c.disconnect();
        JSONObject release = new JSONObject(body);
        Matcher m = BUILD.matcher(release.optString("name", ""));
        if (!m.find()) throw new UpdateException("The latest release doesn't say which build it is.");
        int build = Integer.parseInt(m.group(1));
        JSONArray assets = release.optJSONArray("assets");
        String url = null;
        long size = 0;
        if (assets != null) {
            for (int i = 0; i < assets.length(); i++) {
                JSONObject a = assets.getJSONObject(i);
                if (a.optString("name", "").endsWith(".apk")) {
                    url = a.optString("browser_download_url", null);
                    size = a.optLong("size", 0);
                    break;
                }
            }
        }
        if (url == null) throw new UpdateException("The latest release has no APK attached.");
        prefs.edit().putLong("last_check", System.currentTimeMillis()).apply();
        availableBuild = build;
        apkUrl = url;
        apkSize = size;
        if (build > currentBuild) set("available", null);
        else set("uptodate", null);
    }

    public boolean canInstall() {
        return context.getPackageManager().canRequestPackageInstalls();
    }

    /** The screen where the viewer allows Doodle Night to install apps. */
    public Intent permissionScreen() {
        Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.getPackageName()))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return i.resolveActivity(context.getPackageManager()) != null ? i : null;
    }

    public boolean waitingForPermission() {
        return "permission".equals(state);
    }

    /** Downloads and installs the newer build. Returns an intent to show if permission is needed first. */
    public synchronized Intent install() {
        if (busy() || apkUrl == null || availableBuild <= currentBuild) return null;
        if (!canInstall()) {
            set("permission", "Allow Doodle Night to install apps, then come back and choose Update again.");
            return permissionScreen();
        }
        set("downloading", null);
        progress = 0f;
        new Thread(() -> {
            try {
                File f = download();
                set("installing", null);
                installFile(f);
            } catch (UpdateException e) {
                set("failed", e.getMessage());
            } catch (IOException e) {
                set("failed", "The download stopped part-way. Check the connection and try again.");
            } catch (Exception e) {
                set("failed", "Android couldn't start the install: " + e.getMessage());
            }
        }, "dn-update-install").start();
        return null;
    }

    private File download() throws IOException, UpdateException {
        File dir = new File(context.getCacheDir(), "updates");
        dir.mkdirs();
        File[] old = dir.listFiles();
        if (old != null) for (File o : old) o.delete();
        File file = new File(dir, "doodle-night-" + availableBuild + ".apk");
        HttpURLConnection c = (HttpURLConnection) new URL(apkUrl).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("User-Agent", "DoodleNight");
        int code = c.getResponseCode();
        if (code != 200) throw new UpdateException("GitHub couldn't send the update (" + code + "). Try again later.");
        long total = apkSize > 0 ? apkSize : c.getContentLengthLong();
        long done = 0;
        float shown = 0f;
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(file)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                done += n;
                if (total > 0) {
                    float fr = Math.min(1f, (float) done / total);
                    if (fr - shown >= 0.02f) {
                        shown = fr;
                        progress = fr;
                        set("downloading", null);
                    }
                }
            }
        } finally {
            c.disconnect();
        }
        if (apkSize > 0 && file.length() != apkSize) throw new UpdateException("The download didn't arrive complete. Try again.");
        progress = 1f;
        return file;
    }

    private void installFile(File file) throws IOException {
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        params.setSize(file.length());
        int sessionId = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(sessionId)) {
            try (OutputStream out = session.openWrite("doodle-night.apk", 0, file.length()); InputStream in = new FileInputStream(file)) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                session.fsync(out);
            }
            Intent intent = new Intent(context, InstallResultReceiver.class);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent pending = PendingIntent.getBroadcast(context, sessionId, intent, flags);
            session.commit(pending.getIntentSender());
        }
    }

    /** Android's answer once it has installed (or refused) the update. */
    void onInstallResult(int status, String msg) {
        switch (status) {
            case PackageInstaller.STATUS_SUCCESS:
                set("uptodate", null);
                break;
            case PackageInstaller.STATUS_FAILURE_ABORTED:
                set("failed", "The install was cancelled.");
                break;
            case PackageInstaller.STATUS_FAILURE_CONFLICT:
            case PackageInstaller.STATUS_FAILURE_INCOMPATIBLE:
                set("failed", "Android wouldn't install it over this copy" + (msg != null ? " (" + msg + ")" : "")
                        + ". Uninstall Doodle Night and install the new build with Downloader.");
                break;
            case PackageInstaller.STATUS_FAILURE_STORAGE:
                set("failed", "There isn't enough free space on the Shield.");
                break;
            default:
                set("failed", "Android couldn't install the update" + (msg != null ? ": " + msg : "."));
        }
    }

    private static String readAll(InputStream in) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] b = new byte[16384];
        int n;
        while ((n = in.read(b)) > 0) bo.write(b, 0, n);
        in.close();
        return bo.toString("UTF-8");
    }

    static final class UpdateException extends Exception {
        UpdateException(String m) {
            super(m);
        }
    }

    /** Receives Android's progress on an install: asks the viewer to confirm, then reports the result. */
    public static final class InstallResultReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                @SuppressWarnings("deprecation")
                Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm != null) context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return;
            }
            UpdateManager m = instance;
            if (m != null) m.onInstallResult(status, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
        }
    }
}
