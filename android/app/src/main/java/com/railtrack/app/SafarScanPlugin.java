package com.railtrack.app;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Point;
import android.graphics.Rect;
import android.net.Uri;
import android.util.Base64;
import android.util.Log;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.common.api.OptionalModuleApi;
import com.google.android.gms.common.moduleinstall.InstallStatusListener;
import com.google.android.gms.common.moduleinstall.ModuleInstall;
import com.google.android.gms.common.moduleinstall.ModuleInstallClient;
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest;
import com.google.android.gms.common.moduleinstall.ModuleInstallResponse;
import com.google.android.gms.common.moduleinstall.ModuleInstallStatusUpdate;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.common.MlKitException;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScannerOptions;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanner;
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.File;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * The scanner of Scan BPC and Scan LP/ALP. Google's document scanner takes the page (a BPC, or CMS's sign-on screen),
 * from the camera or a photo in the phone's gallery, finds its edges and makes it flat; then ML Kit reads it, on the
 * phone: its text, line by line with where each line is, and a square code (a BPC's Data Matrix, with its number). The
 * page makes the train details out of that (bpc.js, crew.js).
 * The scanned picture is deleted as soon as it is read: nothing of it is kept, and nothing is sent anywhere.
 *
 * The scanner and the reader come with Google Play services, which download them the first time (that needs the
 * internet once); the debug build carries the reader in the APK (see build.gradle).
 */
@CapacitorPlugin(name = "SafarScan")
public class SafarScanPlugin extends Plugin {
    private static final String TAG = "SafarScan";
    /** How long the first scan waits for Google Play services to download the scanner, and then the reader. */
    private static final long DOWNLOAD_WAIT_SECONDS = 120;
    /** The BPC's square code is a Data Matrix; a QR code is read too, should a BPC have one instead. */
    private static final BarcodeScannerOptions CODES = new BarcodeScannerOptions.Builder()
        .setBarcodeFormats(Barcode.FORMAT_DATA_MATRIX, Barcode.FORMAT_QR_CODE)
        .build();

    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private ActivityResultLauncher<IntentSenderRequest> scanner;
    /** The page's call waiting for the scanner, or null. */
    private PluginCall scanning;
    /**
     * For the scan begun last: the scanner, and why Google Play services had not got it as it was opened (or null).
     * Said if the scanner comes back without a page while Google Play services still has not got it: the scanner
     * then could not work, and it was not the user's Back.
     */
    private volatile GmsDocumentScanner scanClient;
    private volatile String scanMissing;

    @Override
    public void load() {
        // Registered with the screen as it is made (as Capacitor does its own), so the scanner's answer comes back here.
        scanner = getBridge().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(),
            this::scanned);
    }

    @Override
    protected void handleOnDestroy() {
        work.shutdown();
        super.handleOnDestroy();
    }

    /**
     * Opens the scanner for one page. Answers {cancelled: true} when the user came back without a page, otherwise what
     * read() answers for it. Fails with NO_SCANNER and the reason when the scanner does not open, and with DOWNLOAD
     * and what to do when Google Play services has not got it (or the reader) yet.
     */
    @PluginMethod
    public void scan(PluginCall call) {
        if (scanning != null) {
            call.reject("The scanner is already open.", "BUSY");
            return;
        }
        scanning = call;
        GmsDocumentScanner client = GmsDocumentScanning.getClient(new GmsDocumentScannerOptions.Builder()
            .setGalleryImportAllowed(true)
            .setPageLimit(1)
            .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
            .build());
        scanClient = client;
        scanMissing = null;
        // While the user scans, Google Play services can be getting the reader, if it has not yet.
        work.execute(this::askForReaders);
        work.execute(() -> {
            try {
                // The first time, Google Play services downloads the scanner before it can open.
                awaitModules("scanner", client);
            } catch (ModuleMissing e) {
                // The scanner may open all the same (it asks for its download as well): that is said only if not.
                scanMissing = e.getMessage();
                Log.w(TAG, scanMissing);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                scanning = null;
                call.reject("it was stopped", "NO_SCANNER", e);
                return;
            }
            String download = scanMissing;
            getBridge().executeOnMainThread(() -> {
                Activity activity = getActivity();
                if (activity == null) {
                    scanning = null;
                    call.reject("the app's screen is closed", "NO_SCANNER");
                    return;
                }
                client.getStartScanIntent(activity)
                    .addOnSuccessListener(sender -> {
                        try {
                            scanner.launch(new IntentSenderRequest.Builder(sender).build());
                        } catch (RuntimeException e) {
                            scanning = null;
                            call.reject(describe(e), "NO_SCANNER", e);
                        }
                    })
                    .addOnFailureListener(e -> {
                        scanning = null;
                        Log.w(TAG, "The scanner did not open", e);
                        if (download != null) call.reject(download, "DOWNLOAD", e);
                        else call.reject(describe(e), "NO_SCANNER", e);
                    });
            });
        });
    }

    private void scanned(ActivityResult result) {
        PluginCall call = scanning;
        scanning = null;
        GmsDocumentScanningResult scan = result.getResultCode() == Activity.RESULT_OK
            ? GmsDocumentScanningResult.fromActivityResultIntent(result.getData()) : null;
        List<GmsDocumentScanningResult.Page> pages = scan == null ? null : scan.getPages();
        if (call == null) {
            // The page that asked is gone (Android closed the app while the scanner was open): the picture goes unread.
            if (pages != null) for (GmsDocumentScanningResult.Page page : pages) delete(page.getImageUri());
            return;
        }
        if (pages == null || pages.isEmpty()) {
            String missing = scanMissing;
            GmsDocumentScanner client = scanClient;
            if (missing == null || client == null) {
                call.resolve(cancelled());
                return;
            }
            // Google Play services had not got the scanner as it opened: unless it has it now, the scanner came back
            // because it could not work, and what to do is said.
            work.execute(() -> {
                if (modulesThere(client)) call.resolve(cancelled());
                else call.reject(missing, "DOWNLOAD");
            });
            return;
        }
        work.execute(() -> {
            InputImage image;
            try {
                image = InputImage.fromFilePath(getContext(), pages.get(0).getImageUri());
            } catch (Exception e) {
                call.reject("The scanned page could not be opened: " + describe(e), "BAD_IMAGE", e);
                return;
            } finally {
                // The picture is in memory now (or useless); the file goes at once.
                for (GmsDocumentScanningResult.Page page : pages) delete(page.getImageUri());
            }
            read(call, image);
        });
    }

    /** Reads {image: a picture, PNG or JPEG, as base64 or a data: URL}: what scan() does with the page it took. */
    @PluginMethod
    public void read(PluginCall call) {
        String data = call.getString("image", "");
        work.execute(() -> {
            Bitmap bitmap = null;
            try {
                byte[] bytes = Base64.decode(data.replaceFirst("^data:[^,]*,", ""), Base64.DEFAULT);
                bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            } catch (IllegalArgumentException e) {
                Log.w(TAG, "Not base64", e);
            }
            if (bitmap == null) {
                call.reject("That is not a picture.", "BAD_IMAGE");
                return;
            }
            read(call, InputImage.fromBitmap(bitmap, 0));
        });
    }

    /**
     * Answers {width, height, lines: [{text, box: [left, top, right, bottom], corners: [[x, y] x 4], angle, words:
     * [{text, box}]}], codes: [{format, value, box}]}, in the picture's pixels; a line's corners go round from its
     * top left as the line reads, so they give its slant. On the worker thread.
     */
    private void read(PluginCall call, InputImage image) {
        TextRecognizer text = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        BarcodeScanner codes = BarcodeScanning.getClient(CODES);
        try {
            awaitModules("text reader", text, codes);
            Text found = Tasks.await(text.process(image), 60, TimeUnit.SECONDS);
            List<Barcode> barcodes = Collections.emptyList();
            try {
                barcodes = Tasks.await(codes.process(image), 30, TimeUnit.SECONDS);
            } catch (ExecutionException | TimeoutException e) {
                Log.w(TAG, "The square code was not read; the text still is", e); // its number is printed too
            }
            call.resolve(answer(image, found, barcodes));
        } catch (ModuleMissing e) {
            call.reject(e.getMessage(), "DOWNLOAD", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            call.reject("Reading was stopped.", "READ_FAILED", e);
        } catch (ExecutionException e) {
            Throwable cause = e.getCause() != null ? e.getCause() : e;
            if (cause instanceof MlKitException && ((MlKitException) cause).getErrorCode() == MlKitException.UNAVAILABLE) {
                call.reject("The text reader is still being downloaded by Google Play services (it needs the internet once). "
                    + "Please try again in a minute.", "DOWNLOAD", e);
            } else {
                call.reject("The page could not be read: " + describe(cause), "READ_FAILED", e);
            }
        } catch (TimeoutException | RuntimeException e) {
            call.reject("The page could not be read: " + describe(e), "READ_FAILED", e);
        } finally {
            text.close();
            codes.close();
        }
    }

    private static JSObject answer(InputImage image, Text found, List<Barcode> barcodes) {
        boolean turned = image.getRotationDegrees() % 180 != 0;
        JSObject out = new JSObject();
        out.put("width", turned ? image.getHeight() : image.getWidth());
        out.put("height", turned ? image.getWidth() : image.getHeight());
        JSArray lines = new JSArray();
        for (Text.TextBlock block : found.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                JSObject item = new JSObject();
                item.put("text", line.getText());
                item.put("box", box(line.getBoundingBox()));
                item.put("corners", corners(line.getCornerPoints()));
                item.put("angle", line.getAngle());
                JSArray words = new JSArray();
                for (Text.Element element : line.getElements()) {
                    JSObject word = new JSObject();
                    word.put("text", element.getText());
                    word.put("box", box(element.getBoundingBox()));
                    words.put(word);
                }
                item.put("words", words);
                lines.put(item);
            }
        }
        out.put("lines", lines);
        JSArray codes = new JSArray();
        for (Barcode barcode : barcodes) {
            if (barcode.getRawValue() == null) continue;
            JSObject code = new JSObject();
            code.put("format", barcode.getFormat() == Barcode.FORMAT_DATA_MATRIX ? "datamatrix"
                : barcode.getFormat() == Barcode.FORMAT_QR_CODE ? "qr" : String.valueOf(barcode.getFormat()));
            code.put("value", barcode.getRawValue());
            code.put("box", box(barcode.getBoundingBox()));
            codes.put(code);
        }
        out.put("codes", codes);
        return out;
    }

    private static JSArray corners(Point[] points) {
        JSArray corners = new JSArray();
        if (points == null) return corners;
        for (Point point : points) {
            JSArray xy = new JSArray();
            xy.put(point.x);
            xy.put(point.y);
            corners.put(xy);
        }
        return corners;
    }

    private static JSArray box(Rect rect) {
        JSArray box = new JSArray();
        if (rect == null) return box;
        box.put(rect.left);
        box.put(rect.top);
        box.put(rect.right);
        box.put(rect.bottom);
        return box;
    }

    private static JSObject cancelled() {
        JSObject none = new JSObject();
        none.put("cancelled", true);
        return none;
    }

    /** Whether Google Play services has these now; true if it cannot be told. On the worker thread. */
    private boolean modulesThere(OptionalModuleApi... apis) {
        try {
            return Tasks.await(ModuleInstall.getClient(getContext()).areModulesAvailable(apis), 30, TimeUnit.SECONDS)
                .areModulesAvailable();
        } catch (ExecutionException | TimeoutException e) {
            Log.w(TAG, "Could not ask whether Google Play services has it now", e);
            return true;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return true;
        }
    }

    /** Asks Google Play services for the reader now, if it does not have it yet; nothing waits for it. */
    private void askForReaders() {
        TextRecognizer text = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        BarcodeScanner codes = BarcodeScanning.getClient(CODES);
        try {
            Tasks.await(ModuleInstall.getClient(getContext()).installModules(
                ModuleInstallRequest.newBuilder().addApi(text).addApi(codes).build()), 30, TimeUnit.SECONDS);
        } catch (Exception e) {
            Log.w(TAG, "Could not ask for the reader yet", e);
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
        } finally {
            text.close();
            codes.close();
        }
    }

    /**
     * Returns once Google Play services has the scanner or the text reader ("what": its name for the user),
     * downloading it first if it must (the first scan). On the worker thread.
     */
    private void awaitModules(String what, OptionalModuleApi... apis) throws ModuleMissing, InterruptedException {
        ModuleInstallClient modules = ModuleInstall.getClient(getContext());
        try {
            if (Tasks.await(modules.areModulesAvailable(apis), 30, TimeUnit.SECONDS).areModulesAvailable()) return;
        } catch (ExecutionException | TimeoutException e) {
            Log.w(TAG, "Could not ask whether the " + what + " is there; going on all the same", e);
            return;
        }
        CountDownLatch over = new CountDownLatch(1);
        AtomicInteger state = new AtomicInteger(-1);
        InstallStatusListener listener = update -> {
            int now = update.getInstallState();
            if (now == ModuleInstallStatusUpdate.InstallState.STATE_COMPLETED
                || now == ModuleInstallStatusUpdate.InstallState.STATE_FAILED
                || now == ModuleInstallStatusUpdate.InstallState.STATE_CANCELED) {
                state.set(now);
                over.countDown();
            }
        };
        ModuleInstallRequest.Builder request = ModuleInstallRequest.newBuilder().setListener(listener);
        for (OptionalModuleApi api : apis) request.addApi(api);
        try {
            ModuleInstallResponse response = Tasks.await(modules.installModules(request.build()), 30, TimeUnit.SECONDS);
            if (response.areModulesAlreadyInstalled()) return;
            if (!over.await(DOWNLOAD_WAIT_SECONDS, TimeUnit.SECONDS)) {
                throw new ModuleMissing("The " + what + " is still being downloaded by Google Play services. Please "
                    + "try again in a minute, with the internet on.");
            }
            if (state.get() != ModuleInstallStatusUpdate.InstallState.STATE_COMPLETED) {
                throw new ModuleMissing("Google Play services could not download the " + what + ". Please turn on "
                    + "the internet and try again.");
            }
        } catch (ExecutionException | TimeoutException e) {
            throw new ModuleMissing("Google Play services could not get the " + what + ": " + describe(e)
                + ". Please turn on the internet and try again.");
        } finally {
            modules.unregisterListener(listener);
        }
    }

    private void delete(Uri uri) {
        try {
            boolean gone = "file".equals(uri.getScheme()) && uri.getPath() != null
                ? new File(uri.getPath()).delete()
                : getContext().getContentResolver().delete(uri, null, null) > 0;
            if (!gone) Log.w(TAG, "The scanned page was not deleted: " + uri);
        } catch (RuntimeException e) {
            Log.w(TAG, "The scanned page was not deleted: " + uri, e);
        }
    }

    private static String describe(Throwable e) {
        Throwable cause = e instanceof ExecutionException && e.getCause() != null ? e.getCause() : e;
        return cause.getMessage() != null ? cause.getMessage() : cause.toString();
    }

    /** Google Play services does not have the scanner or the reader, and could not get it now. */
    private static final class ModuleMissing extends Exception {
        ModuleMissing(String message) {
            super(message);
        }
    }
}
