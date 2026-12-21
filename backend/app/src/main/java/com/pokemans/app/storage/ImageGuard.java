package com.pokemans.app.storage;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.Iterator;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;

/**
 * Reads an uploaded image's format and size from its header, without decoding the pixels, and refuses
 * one whose decode would take more memory than an ordinary phone photo's. Only 8-bit JPEG and PNG are
 * accepted, whatever Content-Type the upload declared. Every path that decodes an uploaded image asks
 * here first.
 */
public final class ImageGuard {

    /** Just above what a 50 MP phone saves (8192 x 6144 is 50.3 MP); decoded as RGB that is about 150 MB. */
    public static final long MAX_PIXELS = 52_000_000L;
    /**
     * What one decode may allocate at once, estimated from the header. Room for a 50 MP photo with an alpha
     * channel. A JPEG stored in several scans is held twice while it decodes, so those pass up to about 35 MP.
     */
    public static final long MAX_DECODED_BYTES = 210_000_000L;
    public static final int MAX_SIDE_PX = 16_000;
    private static final Set<String> FORMATS = Set.of("jpeg", "png");

    public record Header(String format, int width, int height) {
    }

    private ImageGuard() {
    }

    /** The header of a JPEG or PNG within the size limits, or empty if it's anything else. */
    public static Optional<Header> safeHeader(byte[] bytes) {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            if (in == null) {
                return Optional.empty();
            }
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) {
                return Optional.empty();
            }
            ImageReader reader = readers.next();
            try {
                String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                if (!FORMATS.contains(format)) {
                    return Optional.empty();
                }
                reader.setInput(in, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width <= 0 || height <= 0 || width > MAX_SIDE_PX || height > MAX_SIDE_PX
                        || (long) width * height > MAX_PIXELS) {
                    return Optional.empty();
                }
                double perPixel = format.equals("png") ? pngBytesPerPixel(bytes, width, height)
                        : jpegBytesPerPixel(bytes, width, height);
                if (!(perPixel * width * height <= MAX_DECODED_BYTES)) {
                    return Optional.empty();
                }
                return Optional.of(new Header(format, width, height));
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException e) {
            return Optional.empty();
        }
    }

    /** Infinite (so refused) for more than 8 bits a channel, or a header that disagrees with the reader's size. */
    private static double pngBytesPerPixel(byte[] b, int width, int height) {
        ByteBuffer header = ByteBuffer.wrap(b);
        if (header.getInt(16) != width || header.getInt(20) != height || b[24] > 8) {
            return Double.POSITIVE_INFINITY;
        }
        // Colour type 6 is RGB with alpha; the others decode to at most three channels in OpenCV.
        return b[25] == 6 ? 4 : 3;
    }

    /**
     * Walks the JPEG's segments to its first scan. Infinite (so refused) for anything but 8-bit baseline, extended or
     * progressive, or a frame that disagrees with the reader's size.
     */
    private static double jpegBytesPerPixel(byte[] b, int width, int height) {
        int frameComponents = 0;
        boolean progressive = false;
        double samplesPerPixel = 0;
        int at = 2;
        while (at < b.length) {
            // As libjpeg does: skip to the next marker, over any fill bytes.
            if (b[at] != (byte) 0xFF) {
                at++;
                continue;
            }
            while (b[at] == (byte) 0xFF) {
                at++;
            }
            int marker = b[at++] & 0xFF;
            if (marker == 0 || marker == 0x01 || marker >= 0xD0 && marker <= 0xD8) {
                continue; // no payload
            }
            if (marker == 0xD9) {
                break;
            }
            int length = u16(b, at);
            if (length < 2) {
                break;
            }
            if (marker == 0xDA) {
                if (frameComponents == 0) {
                    break;
                }
                int scanComponents = b[at + 2] & 0xFF;
                boolean severalScans = progressive || scanComponents < frameComponents;
                // The pixels, plus every coefficient (two bytes each) when they must be collected across scans.
                return Math.max(3, frameComponents) + (severalScans ? 2 * samplesPerPixel : 0);
            }
            boolean frame = marker >= 0xC0 && marker <= 0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC;
            if (frame) {
                if (frameComponents != 0 || marker > 0xC2 || (b[at + 2] & 0xFF) != 8 || u16(b, at + 3) != height
                        || u16(b, at + 5) != width) {
                    break;
                }
                progressive = marker == 0xC2;
                frameComponents = b[at + 7] & 0xFF;
                int maxH = 1;
                int maxV = 1;
                int blocks = 0;
                for (int c = 0; c < frameComponents; c++) {
                    int sampling = b[at + 9 + 3 * c] & 0xFF;
                    maxH = Math.max(maxH, sampling >> 4);
                    maxV = Math.max(maxV, sampling & 0xF);
                    blocks += (sampling >> 4) * (sampling & 0xF);
                }
                samplesPerPixel = (double) blocks / (maxH * maxV);
            }
            at += length;
        }
        return Double.POSITIVE_INFINITY;
    }

    private static int u16(byte[] b, int at) {
        return (b[at] & 0xFF) << 8 | b[at + 1] & 0xFF;
    }
}
