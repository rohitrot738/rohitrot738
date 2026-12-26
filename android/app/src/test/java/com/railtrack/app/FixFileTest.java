package com.railtrack.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.List;

public class FixFileTest {
    @Rule public final TemporaryFolder folder = new TemporaryFolder();
    private File file;

    @Before
    public void setUp() {
        file = new File(folder.getRoot(), "fixes");
    }

    private static double[] fix(double time) {
        return new double[] {time, 28.5, 77.25, 12, Double.NaN};
    }

    @Test
    public void whatWasAddedIsReadAgainByAnotherProcess() throws IOException {
        FixFile first = new FixFile(file);
        assertEquals(0, first.read(10).size());
        first.add(fix(1000));
        first.add(fix(2000));
        // Not closed: Android ends a process without a word.
        List<double[]> kept = new FixFile(file).read(10);
        assertEquals(2, kept.size());
        assertArrayEquals(fix(1000), kept.get(0), 0);
        assertArrayEquals(fix(2000), kept.get(1), 0);
    }

    @Test
    public void theNewestAreReadWhenThereAreMoreThanAskedFor() throws IOException {
        FixFile fixes = new FixFile(file);
        for (int i = 1; i <= 5; i++) fixes.add(fix(i));
        List<double[]> kept = fixes.read(2);
        assertEquals(2, kept.size());
        assertEquals(4, kept.get(0)[0], 0);
        assertEquals(5, kept.get(1)[0], 0);
    }

    @Test
    public void aHalfWrittenFixAtTheEndIsDropped() throws IOException {
        new FixFile(file).add(fix(1000));
        try (FileOutputStream out = new FileOutputStream(file, true)) {
            out.write(new byte[] {1, 2, 3});
        }
        FixFile again = new FixFile(file);
        again.add(fix(2000));
        List<double[]> kept = again.read(10);
        assertEquals(2, kept.size());
        assertEquals(1000, kept.get(0)[0], 0);
        assertEquals(2000, kept.get(1)[0], 0);
    }

    @Test
    public void clearedItIsEmptyAndGoesOn() throws IOException {
        FixFile fixes = new FixFile(file);
        fixes.add(fix(1000));
        fixes.clear();
        assertEquals(0, file.length());
        fixes.add(fix(2000));
        assertEquals(1, new FixFile(file).read(10).size());
        assertTrue(file.delete());
    }
}
