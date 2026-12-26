package com.railtrack.app;

import android.app.Activity;
import android.content.pm.PackageInfo;
import android.view.Window;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The page's way to the native side of a journey: the fixes it missed (FixBuffer) and background tracking. */
@CapacitorPlugin(name = "SafarBuffer")
public class SafarBufferPlugin extends Plugin {
    /** Tells the page that a new fix was kept ("fix"), so that it reads it at once. */
    private final Runnable onFix = () -> notifyListeners("fix", new JSObject());

    @Override
    public void load() {
        FixBuffer.open(getContext());
        FixBuffer.listen(onFix);
    }

    @Override
    protected void handleOnDestroy() {
        FixBuffer.unlisten(onFix);
        super.handleOnDestroy();
    }

    /** The fixes later than "after" (a time in milliseconds), oldest first. */
    @PluginMethod
    public void drain(PluginCall call) {
        // The page sends a time in milliseconds, which arrives as a long. PluginCall.getDouble reads only doubles,
        // floats and ints and gave 0 for it, so every drain sent the whole journey's fixes; optDouble reads any number.
        double after = call.getData().optDouble("after", 0);
        TrackingSession.pageSeen();
        JSObject result = new JSObject();
        result.put("fixes", FixBuffer.after(after));
        call.resolve(result);
    }

    /**
     * A journey starts, and the native side keeps tracking alive (see TrackingSession). A new journey drops the
     * last one's fixes; one taken up again after the page was reopened ("keep") keeps them, since they are the ones
     * the page missed meanwhile.
     */
    @PluginMethod
    public void begin(PluginCall call) {
        boolean keep = call.getData().optBoolean("keep", false);
        getActivity().runOnUiThread(() -> {
            TrackingSession.begin(getActivity(), keep);
            call.resolve();
        });
    }

    /** The journey is over. */
    @PluginMethod
    public void end(PluginCall call) {
        TrackingSession.end(getContext());
        call.resolve();
    }

    /** Opens the app's page in the phone's settings. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            TrackingSession.openSettings(getActivity());
            call.resolve();
        });
    }

    /** Hides the phone's status bar and buttons for the full-screen clock ("on"), or brings them back. */
    @PluginMethod
    public void fullScreen(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
            if (on) {
                bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                bars.hide(WindowInsetsCompat.Type.systemBars());
            } else {
                bars.show(WindowInsetsCompat.Type.systemBars());
            }
            call.resolve();
        });
    }

    /** The app's version, for the page's Update and About. */
    @PluginMethod
    public void appInfo(PluginCall call) {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            JSObject result = new JSObject();
            result.put("versionName", info.versionName);
            result.put("versionCode", AppUpdate.installedCode(getContext()));
            // A test build: signed with another key, so it has no Google sign-in and no account is asked of it.
            result.put("debug", AppUpdate.debuggable(getContext()));
            call.resolve(result);
        } catch (Exception e) {
            call.reject("The version could not be read", e);
        }
    }

    /**
     * Checks for a newer version now, as the app does by itself when it opens: Android offers its download or install,
     * and the page hears what was found (state: debug, latest, newer, ready, running or failed; installed; latest).
     */
    @PluginMethod
    public void checkUpdate(PluginCall call) {
        Activity activity = getActivity();
        if (!(activity instanceof MainActivity)) {
            call.reject("The app is not open");
            return;
        }
        ((MainActivity) activity).checkUpdateNow(call::resolve);
    }

    /** Whether Android will let tracking go on with the screen off, for the page to show. */
    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(TrackingSession.status(getContext()));
    }
}
