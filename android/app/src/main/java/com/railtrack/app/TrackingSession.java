package com.railtrack.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;

import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

/**
 * What the app does natively for the length of one journey, from Start to Stop, with the screen off, the app minimised
 * or its screen closed: a service of its own runs in the foreground (TrackingService), and while it does the processor
 * is kept awake, and both the GPS receiver itself and Google's combined location are listened to (the combined one goes
 * quiet when the phone thinks it is still, and has mobile towers and Wi-Fi where the receiver hears nothing). The user
 * is asked for the two things Android needs for background location: "Allow all the time", and no battery restriction.
 */
final class TrackingSession {
    static final String TAG = "SathiTracking";
    private static final int BACKGROUND_REQUEST = 7341;
    private static final int NOTIFICATION_REQUEST = 7342;
    private static final String JOURNEY = "journey", GOES_ON = "goes-on";
    /** A journey whose page has not been seen for this long is taken as forgotten, and its recording ends. */
    private static final long FORGOTTEN_MS = 18 * 60 * 60 * 1000L;
    private static boolean gpsStarted, fusedStarted, askedBackground, askedBattery, askedLocationOn, askedNotifications;
    private static long pageSeen = SystemClock.elapsedRealtime();
    private static Context recordingFor;
    private static PowerManager.WakeLock wakeLock;
    private static FusedLocationProviderClient fused;
    private static final LocationCallback fusedFixes = new LocationCallback() {
        @Override
        public void onLocationResult(LocationResult result) {
            for (Location location : result.getLocations()) keep(location);
        }
    };
    private static final LocationListener gps = new LocationListener() {
        @Override
        public void onLocationChanged(Location location) {
            keep(location);
        }

        @Override
        public void onStatusChanged(String provider, int status, Bundle extras) {}

        @Override
        public void onProviderEnabled(String provider) {}

        @Override
        public void onProviderDisabled(String provider) {}
    };

    private TrackingSession() {}

    private static void keep(Location location) {
        FixBuffer.add(location);
        synchronized (TrackingSession.class) {
            if (recordingFor == null) return;
            startGps(recordingFor); // GPS switched on only now, with the app out of sight
            if (SystemClock.elapsedRealtime() - pageSeen < FORGOTTEN_MS) return;
            Log.i(TAG, "The journey was never stopped, and the app not opened again: its recording ends");
            journey(recordingFor).edit().putBoolean(GOES_ON, false).apply();
            TrackingService.stop(recordingFor);
        }
    }

    static synchronized void begin(Activity activity, boolean keepFixes) {
        Context app = activity.getApplicationContext();
        askedBackground = false;
        askedBattery = false;
        askedLocationOn = false;
        askedNotifications = false;
        FixBuffer.open(app);
        if (!keepFixes) FixBuffer.clear();
        pageSeen();
        journey(app).edit().putBoolean(GOES_ON, true).apply();
        record(app);
        prompt(activity);
    }

    /** Stop: nothing is recorded any more, and the fixes, which the page has read, are dropped. */
    static synchronized void end(Context context) {
        Context app = context.getApplicationContext();
        journey(app).edit().putBoolean(GOES_ON, false).apply();
        TrackingService.stop(app);
        unlisten(app);
        FixBuffer.open(app);
        FixBuffer.clear();
    }

    /** Whether a journey goes on: kept on the phone, for a new process that takes it up. */
    static boolean goesOn(Context context) {
        return journey(context).getBoolean(GOES_ON, false);
    }

    private static SharedPreferences journey(Context context) {
        return context.getSharedPreferences(JOURNEY, Context.MODE_PRIVATE);
    }

    /** The page is there and reads the fixes. */
    static synchronized void pageSeen() {
        pageSeen = SystemClock.elapsedRealtime();
    }

    /**
     * Has the journey, if one goes on, recorded: called at its start, when the first fix arrived from the location
     * plugin (location permission is there now) and when the app is back on screen (location or its permission may have
     * been switched on meanwhile).
     */
    static synchronized void record(Context context) {
        if (TrackingService.running() && gpsStarted && fusedStarted && wakeLock != null && wakeLock.isHeld()) return;
        Context app = context.getApplicationContext();
        if (!goesOn(app) || !(granted(app, Manifest.permission.ACCESS_FINE_LOCATION)
            || granted(app, Manifest.permission.ACCESS_COARSE_LOCATION))) return;
        if (TrackingService.running()) listen(app);
        else TrackingService.start(app);
    }

    /** The recording service runs: the phone is kept awake and the location listened to. */
    static synchronized void listen(Context context) {
        Context app = context.getApplicationContext();
        FixBuffer.open(app);
        recordingFor = app;
        if (wakeLock == null) {
            PowerManager power = (PowerManager) app.getSystemService(Context.POWER_SERVICE);
            if (power != null) {
                wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SufferSathi:tracking");
                wakeLock.setReferenceCounted(false);
            }
        }
        if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire(FORGOTTEN_MS);
        startGps(app);
        startFused(app);
    }

    static synchronized void unlisten(Context context) {
        recordingFor = null;
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (gpsStarted) {
            LocationManager manager = (LocationManager) context.getApplicationContext().getSystemService(Context.LOCATION_SERVICE);
            if (manager != null) manager.removeUpdates(gps);
            gpsStarted = false;
        }
        if (fusedStarted) {
            fused.removeLocationUpdates(fusedFixes);
            fusedStarted = false;
        }
    }

    private static void startGps(Context app) {
        if (gpsStarted) return;
        LocationManager manager = (LocationManager) app.getSystemService(Context.LOCATION_SERVICE);
        if (manager == null) return;
        try {
            if (!manager.isProviderEnabled(LocationManager.GPS_PROVIDER)) return;
            manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, gps, Looper.getMainLooper());
            gpsStarted = true;
        } catch (SecurityException | IllegalArgumentException e) {
            Log.w(TAG, "GPS listener could not start", e);
        }
    }

    private static void startFused(Context app) {
        if (fusedStarted) return;
        try {
            if (fused == null) fused = LocationServices.getFusedLocationProviderClient(app);
            fused.requestLocationUpdates(new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000L).build(),
                fusedFixes, Looper.getMainLooper());
            fusedStarted = true;
        } catch (SecurityException e) {
            Log.w(TAG, "Combined location could not start", e);
        }
    }

    /**
     * Asks, one at a time, for what tracking needs: location switched on, notifications (the tracking notification
     * is what keeps Android from stopping the app), no battery restriction, and "Allow all the time". Each is asked
     * once when the app is opened and once more when a journey starts, if it is still missing. Called whenever the
     * app comes to the screen, when a journey starts, and after a permission answer, so one question follows the
     * other even when Android answers a request without showing anything. "Allow all the time" can only be asked
     * once ordinary location access has been given, which the first journey asks for.
     */
    static synchronized void prompt(Activity activity) {
        if (activity.isFinishing() || activity.isDestroyed()) return;
        if (!askedLocationOn && !locationOn(activity)) {
            askedLocationOn = true;
            new AlertDialog.Builder(activity)
                .setTitle("Location (GPS) is off")
                .setMessage("To log the journey, the phone's Location must be on. Turn it on now?")
                .setPositiveButton("Turn on", (dialog, which) -> {
                    try {
                        activity.startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
                    } catch (RuntimeException e) {
                        Log.w(TAG, "Location settings could not be opened", e);
                    }
                })
                .setNegativeButton("Later", (dialog, which) -> prompt(activity))
                .setCancelable(false)
                .show();
            return;
        }
        if (!askedNotifications && !NotificationManagerCompat.from(activity).areNotificationsEnabled()) {
            askedNotifications = true;
            if (Build.VERSION.SDK_INT >= 33 && !granted(activity, Manifest.permission.POST_NOTIFICATIONS)
                && ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.POST_NOTIFICATIONS)) {
                // Turned down once: Android will still show its own question.
                ActivityCompat.requestPermissions(activity, new String[] {Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_REQUEST);
                return;
            }
            // Never asked, or turned down for good: Android's question may not appear, so the app's notification
            // settings are opened instead.
            try {
                Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName());
                activity.startActivity(intent);
                return;
            } catch (RuntimeException e) {
                Log.w(TAG, "Notification settings could not be opened", e);
            }
        }
        if (!askedBattery && !batteryUnrestricted(activity)) {
            askedBattery = true;
            try {
                activity.startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + activity.getPackageName())));
                return;
            } catch (RuntimeException e) {
                Log.w(TAG, "Battery question could not be shown", e);
            }
        }
        if (Build.VERSION.SDK_INT >= 29 && !askedBackground
            && granted(activity, Manifest.permission.ACCESS_FINE_LOCATION)
            && !granted(activity, Manifest.permission.ACCESS_BACKGROUND_LOCATION)) {
            askedBackground = true;
            // Android 11 and later answer this with the screen that offers "Allow all the time", or with nothing at
            // all when the user has turned it down before; the page's settings button covers that case.
            ActivityCompat.requestPermissions(activity, new String[] {Manifest.permission.ACCESS_BACKGROUND_LOCATION}, BACKGROUND_REQUEST);
        }
    }

    private static boolean locationOn(Context context) {
        LocationManager manager = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
        if (manager == null) return true;
        if (Build.VERSION.SDK_INT >= 28) return manager.isLocationEnabled();
        try {
            return manager.isProviderEnabled(LocationManager.GPS_PROVIDER);
        } catch (RuntimeException e) {
            return true;
        }
    }

    /** Opens this app's page in the phone's settings, where location and battery are set by hand. */
    static void openSettings(Activity activity) {
        try {
            activity.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", activity.getPackageName(), null)));
        } catch (RuntimeException e) {
            Log.w(TAG, "App settings could not be opened", e);
        }
    }

    /** What the page shows the user about background tracking. */
    static synchronized JSObject status(Context context) {
        JSObject result = new JSObject();
        result.put("backgroundLocation", Build.VERSION.SDK_INT < 29 || granted(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION));
        result.put("batteryUnrestricted", batteryUnrestricted(context));
        result.put("notifications", NotificationManagerCompat.from(context).areNotificationsEnabled());
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        result.put("powerSaving", power != null && power.isPowerSaveMode());
        result.put("recording", TrackingService.running());
        result.put("gps", gpsStarted);
        result.put("locationOn", locationOn(context));
        try {
            result.put("version", AppUpdate.installedCode(context));
        } catch (PackageManager.NameNotFoundException e) {
            result.put("version", 0);
        }
        result.put("fixes", FixBuffer.size());
        result.put("lastFixTime", FixBuffer.lastTime());
        return result;
    }

    private static boolean batteryUnrestricted(Context context) {
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        return power == null || power.isIgnoringBatteryOptimizations(context.getPackageName());
    }

    private static boolean granted(Context context, String permission) {
        return context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }
}
