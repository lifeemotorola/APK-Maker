package com.woodcraft.studio;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;

/**
 * In-app updater for WoodCraft Studio.
 *
 * Every successful main-branch build is published by CI to the public rolling
 * GitHub release "apk-downloads" as WoodCraft.apk, with an asset label such as
 * version=2.5;sha256=...;commit=...;run=...;minSdk=23;code=1602345 .
 * The build stamps a monotonically increasing versionCode (commit time), so any
 * change merged to main produces a higher code than the installed app.
 *
 * This class checks that release (ETag-cached, so polling is cheap), downloads
 * the new APK, verifies its SHA-256, package name and signing certificate, and
 * hands it to the system PackageInstaller, which asks the user to confirm.
 * Nothing here is needed for the simulator itself: offline, checks simply fail
 * quietly and the app keeps working.
 */
final class Updater {

    static final String TAG = "WoodCraftUpdate";
    static final String REPO = "lifeemotorola/APK-Maker";
    static final String RELEASE_API = "https://api.github.com/repos/" + REPO + "/releases/tags/apk-downloads";
    static final String ASSET = "WoodCraft.apk";
    static final String PREFS = "woodcraft_update";
    static final String CHANNEL = "updates";
    static final int JOB_ID = 4242;
    static final int NOTIFY_ID = 4243;
    static final long JOB_PERIOD_MS = 30L * 60L * 1000L;
    static final String ACTION_INSTALL_STATUS = "com.woodcraft.studio.INSTALL_STATUS";
    static final String ACTION_SHOW_UPDATE = "com.woodcraft.studio.SHOW_UPDATE";

    interface Progress { void onProgress(long done, long total); }

    private Updater() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean autoEnabled(Context c) { return prefs(c).getBoolean("auto", true); }

    /* ------------------------------ identity ------------------------------ */

    @SuppressWarnings("deprecation")
    static long currentCode(Context c) {
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    static String currentName(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "";
        }
    }

    /** build.json is written into assets/www by build.sh: {code,name,commit,time}. */
    static JSONObject buildInfo(Context c) {
        try (InputStream in = c.getAssets().open("www/build.json")) {
            return new JSONObject(new String(readAll(in), "UTF-8"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    static JSONObject info(Context c) {
        JSONObject o = new JSONObject();
        try {
            SharedPreferences p = prefs(c);
            JSONObject b = buildInfo(c);
            o.put("code", currentCode(c));
            o.put("name", currentName(c));
            o.put("commit", b.optString("commit", ""));
            o.put("builtAt", b.optString("time", ""));
            o.put("auto", autoEnabled(c));
            o.put("lastCheck", p.getLong("lastCheck", 0));
            o.put("canInstall", canInstall(c));
            String last = p.getString("last", null);
            if (last != null) o.put("last", new JSONObject(last));
        } catch (Exception e) {
            Log.w(TAG, "info failed", e);
        }
        return o;
    }

    static boolean canInstall(Context c) {
        if (Build.VERSION.SDK_INT >= 26) return c.getPackageManager().canRequestPackageInstalls();
        return true;
    }

    /* -------------------------------- check ------------------------------- */

    static JSONObject check(Context c) throws Exception {
        SharedPreferences p = prefs(c);
        String etag = p.getString("etag", null);
        String body = p.getString("body", null);
        HttpURLConnection con = open(RELEASE_API);
        if (etag != null && body != null) con.setRequestProperty("If-None-Match", etag);
        int status = con.getResponseCode();
        if (status == 304 && body != null) {
            con.disconnect();
        } else if (status == 200) {
            body = new String(readAll(con.getInputStream()), "UTF-8");
            String tag = con.getHeaderField("ETag");
            con.disconnect();
            p.edit().putString("body", body).putString("etag", tag).apply();
        } else {
            con.disconnect();
            throw new Exception("GitHub returned HTTP " + status);
        }

        JSONObject rel = new JSONObject(body);
        JSONArray assets = rel.optJSONArray("assets");
        JSONObject latest = null;
        for (int i = 0; assets != null && i < assets.length(); i++) {
            JSONObject a = assets.getJSONObject(i);
            if (!ASSET.equals(a.optString("name"))) continue;
            latest = new JSONObject();
            String label = a.optString("label", "");
            for (String part : label.split(";")) {
                int eq = part.indexOf('=');
                if (eq > 0) latest.put(part.substring(0, eq).trim(), part.substring(eq + 1).trim());
            }
            latest.put("url", a.optString("browser_download_url"));
            latest.put("size", a.optLong("size"));
            latest.put("date", a.optString("updated_at"));
        }
        long cur = currentCode(c);
        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("currentCode", cur);
        out.put("checkedAt", System.currentTimeMillis());
        boolean available = false;
        if (latest != null) {
            long code = parseLong(latest.optString("code", "0"));
            latest.put("code", code);
            available = code > cur && latest.optString("url").startsWith("https://");
            if (available) latest.put("notes", notes(c, latest.optString("commit", "")));
            out.put("latest", latest);
        }
        out.put("available", available);
        p.edit().putString("last", out.toString()).putLong("lastCheck", System.currentTimeMillis()).apply();
        return out;
    }

    /** "What's new": commit messages between the installed build and the new one. */
    static JSONArray notes(Context c, String latestCommit) {
        SharedPreferences p = prefs(c);
        if (latestCommit.isEmpty()) return new JSONArray();
        try {
            if (latestCommit.equals(p.getString("notesFor", ""))) return new JSONArray(p.getString("notes", "[]"));
        } catch (Exception ignored) { }
        JSONArray list = new JSONArray();
        String mine = buildInfo(c).optString("commit", "");
        try {
            if (!mine.isEmpty() && !mine.equals(latestCommit)) {
                JSONObject cmp = getJson("https://api.github.com/repos/" + REPO + "/compare/" + mine + "..." + latestCommit);
                JSONArray commits = cmp.optJSONArray("commits");
                for (int i = commits == null ? -1 : commits.length() - 1; i >= 0 && list.length() < 8; i--) {
                    addNote(list, commits.getJSONObject(i).getJSONObject("commit").optString("message"));
                }
            }
        } catch (Exception e) {
            Log.i(TAG, "compare unavailable: " + e.getMessage());
        }
        if (list.length() == 0) {
            try {
                JSONObject one = getJson("https://api.github.com/repos/" + REPO + "/commits/" + latestCommit);
                String msg = one.getJSONObject("commit").optString("message");
                for (String line : msg.split("\n")) if (list.length() < 6) addNote(list, line);
            } catch (Exception e) {
                Log.i(TAG, "commit notes unavailable: " + e.getMessage());
            }
        }
        p.edit().putString("notesFor", latestCommit).putString("notes", list.toString()).apply();
        return list;
    }

    private static void addNote(JSONArray list, String msg) {
        if (msg == null) return;
        String first = msg.split("\n")[0].trim();
        if (first.isEmpty() || first.startsWith("Merge ") || first.startsWith("Signed-off")) return;
        if (first.length() > 160) first = first.substring(0, 157) + "...";
        for (int i = 0; i < list.length(); i++) if (first.equals(list.optString(i))) return;
        list.put(first);
    }

    /* ------------------------------- download ----------------------------- */

    static File download(Context c, JSONObject latest, Progress cb) throws Exception {
        long code = latest.optLong("code");
        File dir = new File(c.getCacheDir(), "updates");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new Exception("Cannot create update folder");
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) if (!f.getName().equals("WoodCraft-" + code + ".apk")) f.delete();
        File out = new File(dir, "WoodCraft-" + code + ".apk");
        String want = latest.optString("sha256", "").toLowerCase();
        if (out.isFile() && !want.isEmpty() && want.equals(sha256(out))) return out;

        File part = new File(dir, "WoodCraft-" + code + ".part");
        HttpURLConnection con = open(latest.getString("url"));
        con.setRequestProperty("Accept", "application/octet-stream");
        con.setReadTimeout(60000);
        int status = con.getResponseCode();
        if (status != 200) { con.disconnect(); throw new Exception("Download failed: HTTP " + status); }
        long total = con.getContentLength() > 0 ? con.getContentLength() : latest.optLong("size");
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = con.getInputStream(); OutputStream os = new FileOutputStream(part)) {
            byte[] buf = new byte[64 * 1024];
            long done = 0, lastTick = 0;
            int n;
            while ((n = in.read(buf)) > 0) {
                os.write(buf, 0, n);
                md.update(buf, 0, n);
                done += n;
                long now = System.currentTimeMillis();
                if (cb != null && (now - lastTick > 150 || done == total)) { cb.onProgress(done, total); lastTick = now; }
            }
        } finally {
            con.disconnect();
        }
        String got = hex(md.digest());
        if (!want.isEmpty() && !want.equals(got)) {
            part.delete();
            throw new Exception("Checksum mismatch: the download was corrupted. Please try again.");
        }
        if (out.exists()) out.delete();
        if (!part.renameTo(out)) throw new Exception("Cannot save the update");
        verifyApk(c, out);
        return out;
    }

    /** Same package, same signing certificate: refuse anything else before installing. */
    @SuppressWarnings("deprecation")
    static void verifyApk(Context c, File apk) throws Exception {
        PackageManager pm = c.getPackageManager();
        PackageInfo arc = pm.getPackageArchiveInfo(apk.getAbsolutePath(), PackageManager.GET_SIGNATURES);
        if (arc == null) { apk.delete(); throw new Exception("The downloaded file is not a valid APK."); }
        if (!c.getPackageName().equals(arc.packageName)) { apk.delete(); throw new Exception("The download is a different app."); }
        PackageInfo mine = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES);
        Signature[] a = arc.signatures, b = mine.signatures;
        if (a != null && a.length > 0 && b != null && b.length > 0 && !Arrays.equals(a, b)) {
            apk.delete();
            throw new Exception("The update is signed with a different key, so Android would refuse it.");
        }
    }

    /* -------------------------------- install ----------------------------- */

    static void install(Context c, File apk) throws Exception {
        PackageInstaller installer = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(c.getPackageName());
        params.setSize(apk.length());
        if (Build.VERSION.SDK_INT >= 31) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        }
        int id = installer.createSession(params);
        PackageInstaller.Session session = installer.openSession(id);
        try {
            try (InputStream in = new FileInputStream(apk);
                 OutputStream out = session.openWrite("base.apk", 0, apk.length())) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                session.fsync(out);
            }
            Intent status = new Intent(c, MainActivity.class)
                    .setAction(ACTION_INSTALL_STATUS)
                    .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
            PendingIntent pi = PendingIntent.getActivity(c, id, status, flags);
            session.commit(pi.getIntentSender());
        } catch (Exception e) {
            session.abandon();
            throw e;
        } finally {
            session.close();
        }
    }

    /* ---------------------- background checks + notify --------------------- */

    static void schedule(Context c) {
        try {
            JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            if (!autoEnabled(c)) { js.cancel(JOB_ID); return; }
            if (Build.VERSION.SDK_INT >= 24 && js.getPendingJob(JOB_ID) != null) return;
            JobInfo job = new JobInfo.Builder(JOB_ID, new ComponentName(c, UpdateJobService.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPeriodic(JOB_PERIOD_MS)
                    .setPersisted(true)
                    .build();
            js.schedule(job);
        } catch (Throwable t) {
            Log.w(TAG, "could not schedule update checks", t);
        }
    }

    /** Post "update available" once per new build. */
    @SuppressWarnings("deprecation")
    static void maybeNotify(Context c, JSONObject result) {
        try {
            if (result == null || !result.optBoolean("available")) return;
            JSONObject latest = result.getJSONObject("latest");
            long code = latest.optLong("code");
            SharedPreferences p = prefs(c);
            if (p.getLong("notifiedCode", 0) >= code) return;
            if (Build.VERSION.SDK_INT >= 33
                    && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return;
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT);
                ch.setDescription("Tells you when a new version of WoodCraft Studio is ready to install");
                nm.createNotificationChannel(ch);
            }
            Intent open = new Intent(c, MainActivity.class).setAction(ACTION_SHOW_UPDATE)
                    .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
            PendingIntent pi = PendingIntent.getActivity(c, 1, open,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            JSONArray notes = latest.optJSONArray("notes");
            String text = notes != null && notes.length() > 0 ? notes.optString(0) : "Tap to download and install the latest version.";
            Notification.Builder nb = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
            nb.setSmallIcon(android.R.drawable.stat_sys_download_done)
                    .setContentTitle("WoodCraft Studio update ready: version " + latest.optString("version", "") + " (build " + code + ")")
                    .setContentText(text)
                    .setStyle(new Notification.BigTextStyle().bigText(text))
                    .setContentIntent(pi)
                    .setAutoCancel(true);
            nm.notify(NOTIFY_ID, nb.build());
            p.edit().putLong("notifiedCode", code).apply();
        } catch (Throwable t) {
            Log.w(TAG, "notify failed", t);
        }
    }

    static void cancelNotification(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(NOTIFY_ID);
    }

    /* -------------------------------- helpers ----------------------------- */

    static HttpURLConnection open(String url) throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        con.setConnectTimeout(15000);
        con.setReadTimeout(20000);
        con.setInstanceFollowRedirects(true);
        con.setRequestProperty("User-Agent", "WoodCraft-Updater");
        con.setRequestProperty("Accept", "application/vnd.github+json");
        return con;
    }

    static JSONObject getJson(String url) throws Exception {
        HttpURLConnection con = open(url);
        try {
            int status = con.getResponseCode();
            if (status != 200) throw new Exception("HTTP " + status);
            return new JSONObject(new String(readAll(con.getInputStream()), "UTF-8"));
        } finally {
            con.disconnect();
        }
    }

    static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[16 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        in.close();
        return bo.toByteArray();
    }

    static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        return hex(md.digest());
    }

    static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format("%02x", x & 0xff));
        return sb.toString();
    }

    static long parseLong(String s) {
        try { return Long.parseLong(s.trim()); } catch (Exception e) { return 0; }
    }
}
