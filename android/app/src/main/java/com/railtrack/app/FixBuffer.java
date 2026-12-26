package com.railtrack.app;

import android.content.Context;
import android.location.Location;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.util.ArrayDeque;

/**
 * The location fixes of the running journey, kept on the native side. The page writes the journey log, but Android may
 * stop running the page's script while the screen is off or the app is minimised, or close the screen or the whole app;
 * the fixes it missed wait here, each with its own time, and the page reads them when it runs again. They are in a file
 * too (FixFile), for a journey that goes on in a new process, and dropped when the journey ends.
 */
final class FixBuffer {
    /** About eleven hours at one fix a second. */
    private static final int LIMIT = 40000;
    private static final ArrayDeque<double[]> fixes = new ArrayDeque<>();
    private static FixFile file;
    private static boolean opened;
    /** Told of each new fix, on the thread it came on. */
    private static Runnable listener;

    private FixBuffer() {}

    /** Reads what an earlier process kept of the journey. To be called before anything else; later calls do nothing. */
    static synchronized void open(Context context) {
        if (opened) return;
        opened = true;
        try {
            file = new FixFile(new File(context.getNoBackupFilesDir(), "journey-fixes"));
            fixes.addAll(file.read(LIMIT));
        } catch (IOException e) {
            Log.w(TrackingSession.TAG, "The journey's fixes cannot be kept in a file", e);
        }
    }

    static synchronized void listen(Runnable onFix) {
        listener = onFix;
    }

    /** Only if it is still the one told: the screen made again may have taken over before the old one is gone. */
    static synchronized void unlisten(Runnable onFix) {
        if (listener == onFix) listener = null;
    }

    static void add(Location location) {
        if (location == null) return;
        Runnable told;
        synchronized (FixBuffer.class) {
            // The same fix comes from more than one listener (the location plugin's and the app's own), and they can
            // arrive a little out of order. Only a fix newer than the newest kept is added, so the list stays in time
            // order and after() gives each fix once.
            if (!fixes.isEmpty() && location.getTime() <= fixes.peekLast()[0]) return;
            if (fixes.size() >= LIMIT) fixes.removeFirst();
            double[] fix = {
                location.getTime(),
                location.getLatitude(),
                location.getLongitude(),
                location.hasAccuracy() ? location.getAccuracy() : Double.NaN,
                location.hasSpeed() ? location.getSpeed() : Double.NaN
            };
            fixes.addLast(fix);
            try {
                if (file != null) file.add(fix);
            } catch (IOException e) {
                Log.w(TrackingSession.TAG, "A fix could not be written to the file", e);
            }
            told = listener;
        }
        if (told != null) told.run();
    }

    /** The fixes later than [time], oldest first. */
    static synchronized JSArray after(double time) {
        JSArray result = new JSArray();
        for (double[] fix : fixes) {
            if (fix[0] <= time) continue;
            JSObject item = new JSObject();
            item.put("time", (long) fix[0]);
            item.put("latitude", fix[1]);
            item.put("longitude", fix[2]);
            item.put("accuracy", Double.isNaN(fix[3]) ? JSONObject.NULL : (Object) fix[3]);
            item.put("speed", Double.isNaN(fix[4]) ? JSONObject.NULL : (Object) fix[4]);
            result.put(item);
        }
        return result;
    }

    static synchronized int size() {
        return fixes.size();
    }

    /** The time of the newest fix, or 0 when there is none. */
    static synchronized long lastTime() {
        return fixes.isEmpty() ? 0 : (long) fixes.peekLast()[0];
    }

    static synchronized void clear() {
        fixes.clear();
        try {
            if (file != null) file.clear();
        } catch (IOException e) {
            Log.w(TrackingSession.TAG, "The journey's fixes could not be dropped from the file", e);
        }
    }
}
