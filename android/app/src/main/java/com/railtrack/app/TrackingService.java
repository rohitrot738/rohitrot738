package com.railtrack.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * Records a journey from Start to Stop, whatever becomes of the app's screen. The location plugin's own service lives
 * only as long as the screen: closed with Back, swiped away from the recent apps, or gone with the app's process, it
 * took the recording with it, and the stations passed until the app was opened again were not in the log. This one is
 * started on its own, stays in the foreground with the tracking notification, and is started again by Android when the
 * process was ended; the fixes go to FixBuffer, where the page finds them.
 */
public class TrackingService extends Service {
    /** The location plugin's channel, which phones that had the app before already have ("Journey tracking"). */
    private static final String CHANNEL = "com.equimaps.capacitor_background_geolocation";
    private static final int NOTIFICATION = 28352;
    private static boolean running;

    static boolean running() {
        return running;
    }

    /**
     * Starts the service, if it is not there. Without location permission Android refuses it (from Android 14 on), so
     * it is asked for again when the first fix comes and when the app comes back to the screen (TrackingSession).
     */
    static void start(Context context) {
        if (running) return;
        try {
            // Not startForegroundService: that one ends the app if the service then may not go to the foreground.
            context.startService(new Intent(context, TrackingService.class));
        } catch (IllegalStateException | SecurityException e) {
            Log.w(TrackingSession.TAG, "The recording service could not start", e);
        }
    }

    static void stop(Context context) {
        running = false; // at once: a journey started right after this one needs the service started again
        context.stopService(new Intent(context, TrackingService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // Without an intent it is Android starting it again after the process ended.
        if (!TrackingSession.goesOn(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            ServiceCompat.startForeground(this, NOTIFICATION, notification(),
                Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0);
        } catch (IllegalStateException | SecurityException e) {
            Log.w(TrackingSession.TAG, "The recording service may not run in the foreground", e);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent == null) Log.i(TrackingSession.TAG, "The journey goes on in a new process");
        running = true;
        TrackingSession.listen(this);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        TrackingSession.unlisten(this);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private Notification notification() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL,
                getString(R.string.capacitor_background_geolocation_notification_channel_name), NotificationManager.IMPORTANCE_DEFAULT);
            channel.enableLights(false);
            channel.enableVibration(false);
            channel.setSound(null, null);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_tracking)
            .setContentTitle(getString(R.string.app_name))
            .setContentText("Recording station passes and halts")
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(open == null ? null : PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .build();
    }
}
