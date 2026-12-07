package com.railtrack.app;

import java.io.IOException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class UpdateVersions {
    private static final Pattern VERSION = Pattern.compile("(?m)^versionCode: ([0-9]+)$");
    // The app is shown as "Safar Saathi", but its update release (suffer-sathi-updates) and APK names (Suffer-Sathi-N.apk)
    // keep the old spelling: every installed copy looks for exactly these names, so changing them would stop its updates.
    private static final Pattern APK_NAME = Pattern.compile("^Suffer-Sathi-([0-9]{1,10})\\.apk$");
    /**
     * The repository's names, newest first: it is being renamed from rohitrot738 to safar-sathi, and an installed app
     * must keep updating across the rename. Update APKs are only ever taken from its fixed update release.
     */
    static final String[] REPOSITORIES = {"rohitrot738/safar-sathi", "rohitrot738/rohitrot738"};
    /**
     * Where new versions are published from now on: a public repository of releases only, one release per version
     * (tagged v<code>) carrying its APK and version.txt ("versionCode: <code>"). The app reads version.txt of the
     * latest release through github.com's download link, which, unlike GitHub's API, has no limit of 60 requests an
     * hour for each network address (many phones share one on mobile networks). The code repository can then be made
     * private; the update release in it (above) stays the way for versions from before this one.
     */
    static final String RELEASES = "rohitrot738/safar-saathi-releases";
    static final String LATEST_VERSION_URL = "https://github.com/" + RELEASES + "/releases/latest/download/version.txt";

    /** Where version [code]'s APK is in the releases repository. */
    static String releaseApkUrl(long code) {
        return "https://github.com/" + RELEASES + "/releases/download/v" + code + "/" + apkName(code);
    }

    static long parse(String body) throws IOException {
        Matcher match = VERSION.matcher(body);
        if (!match.find()) throw new IOException("Release has no version code");
        try {
            long value = Long.parseLong(match.group(1));
            if (value > Integer.MAX_VALUE) throw new IOException("Version code is too large");
            return value;
        } catch (NumberFormatException e) {
            throw new IOException("Invalid version code", e);
        }
    }

    static boolean shouldNotify(long available, long installed, long notified) {
        return available > installed && available > notified;
    }

    /** The release asset that carries version [code], as the build workflow names it. */
    static String apkName(long code) {
        return "Suffer-Sathi-" + code + ".apk";
    }

    /** The version code in an APK file name of ours, or 0 for any other name. */
    static long codeFromApkName(String name) {
        Matcher match = APK_NAME.matcher(name == null ? "" : name);
        if (!match.matches()) return 0;
        long value = Long.parseLong(match.group(1));
        return value > Integer.MAX_VALUE ? 0 : value;
    }

    /** True only for version [code]'s APK in its release of the releases repository or this repository's update release. */
    static boolean trustedUrl(String url, long code) {
        if (releaseApkUrl(code).equals(url)) return true;
        for (String repository : REPOSITORIES) {
            String expected = "https://github.com/" + repository + "/releases/download/suffer-sathi-updates/" + apkName(code);
            if (expected.equals(url)) return true;
        }
        return false;
    }
}
