package com.railtrack.app;

import java.io.EOFException;
import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;

/**
 * The running journey's location fixes in a file, one after another, so that they outlive the app's process: Android,
 * or the phone maker's battery saver, may end it in the background. Each fix is written as it comes, FIELDS numbers in
 * one piece; what was written is there for the next process however this one ends.
 */
final class FixFile {
    /** time, latitude, longitude, accuracy, speed (see FixBuffer). */
    static final int FIELDS = 5;
    private static final int SIZE = FIELDS * Double.BYTES;
    private final RandomAccessFile file;

    FixFile(File path) throws IOException {
        file = new RandomAccessFile(path, "rw");
        // A fix cut off halfway (the phone went dead) would put every later one out of step.
        long whole = file.length() / SIZE * SIZE;
        if (whole != file.length()) file.setLength(whole);
    }

    void add(double[] fix) throws IOException {
        ByteBuffer bytes = ByteBuffer.allocate(SIZE);
        for (int i = 0; i < FIELDS; i++) bytes.putDouble(fix[i]);
        file.seek(file.length());
        file.write(bytes.array());
    }

    /** The newest [most] fixes, oldest first. */
    List<double[]> read(int most) throws IOException {
        long count = Math.min(most, file.length() / SIZE);
        byte[] all = new byte[(int) count * SIZE];
        file.seek(file.length() / SIZE * SIZE - all.length);
        try {
            file.readFully(all);
        } catch (EOFException e) {
            throw new IOException("The fixes' file got shorter while it was read", e);
        }
        ByteBuffer bytes = ByteBuffer.wrap(all);
        List<double[]> fixes = new ArrayList<>((int) count);
        for (int i = 0; i < count; i++) {
            double[] fix = new double[FIELDS];
            for (int j = 0; j < FIELDS; j++) fix[j] = bytes.getDouble();
            fixes.add(fix);
        }
        return fixes;
    }

    void clear() throws IOException {
        file.setLength(0);
    }
}
