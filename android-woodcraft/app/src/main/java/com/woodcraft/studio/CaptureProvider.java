package com.woodcraft.studio;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Minimal private provider for one file: the camera app writes the full-size
 * photo to content://com.woodcraft.studio.capture/capture.jpg (write permission
 * is granted per request), then the WebView reads it back as the picked file.
 * Not exported; no other paths are reachable.
 */
public class CaptureProvider extends ContentProvider {

    public static final String AUTHORITY = "com.woodcraft.studio.capture";
    public static final Uri CAPTURE_URI = Uri.parse("content://" + AUTHORITY + "/capture.jpg");

    public static File captureFile(android.content.Context c) {
        File dir = new File(c.getCacheDir(), "capture");
        dir.mkdirs();
        return new File(dir, "capture.jpg");
    }

    @Override
    public boolean onCreate() { return true; }

    private File fileFor(Uri uri) throws FileNotFoundException {
        if (!"capture.jpg".equals(uri.getLastPathSegment())) throw new FileNotFoundException("not available");
        return captureFile(getContext());
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = fileFor(uri);
        int m;
        if (mode.contains("w")) m = ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE;
        else m = ParcelFileDescriptor.MODE_READ_ONLY;
        return ParcelFileDescriptor.open(f, m);
    }

    @Override
    public String getType(Uri uri) { return "image/jpeg"; }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        File f;
        try { f = fileFor(uri); } catch (FileNotFoundException e) { return null; }
        MatrixCursor c = new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
        c.addRow(new Object[]{"camera-" + System.currentTimeMillis() + ".jpg", f.length()});
        return c;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) { return null; }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) { return 0; }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) { return 0; }
}
