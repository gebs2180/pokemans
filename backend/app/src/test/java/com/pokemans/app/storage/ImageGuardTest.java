package com.pokemans.app.storage;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Random;
import java.util.zip.CRC32;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

public class ImageGuardTest {

    private static byte[] encode(String format, int width, int height) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB), format, out);
        return out.toByteArray();
    }

    /** A PNG signature and IHDR claiming the given canvas, with no pixel data: a few dozen bytes. */
    public static byte[] pngClaiming(int width, int height) {
        return pngClaiming(width, height, 8, 2);
    }

    /** {@link #pngClaiming(int, int)} with a bit depth and PNG colour type (2 is RGB, 6 is RGBA). */
    public static byte[] pngClaiming(int width, int height, int depth, int colourType) {
        ByteBuffer ihdr = ByteBuffer.allocate(17);
        ihdr.put("IHDR".getBytes(StandardCharsets.US_ASCII)).putInt(width).putInt(height)
                .put((byte) depth).put((byte) colourType).put((byte) 0).put((byte) 0).put((byte) 0);
        CRC32 crc = new CRC32();
        crc.update(ihdr.array());
        ByteBuffer png = ByteBuffer.allocate(8 + 4 + 17 + 4);
        png.put(new byte[] {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'})
                .putInt(13).put(ihdr.array()).putInt((int) crc.getValue());
        return png.array();
    }

    /**
     * The headers of a three-component JPEG claiming the given canvas, up to its first scan, with no pixel data.
     *
     * @param sof            the frame marker: 0xC0 baseline, 0xC2 progressive
     * @param scanComponents how many components the first scan holds; fewer than three means several scans
     */
    static byte[] jpegClaiming(int width, int height, int sof, int precision, int scanComponents) {
        ByteBuffer jpeg = ByteBuffer.allocate(2 + 18 + 19 + 2 + 6 + 2 * scanComponents);
        jpeg.putShort((short) 0xFFD8);
        jpeg.putShort((short) 0xFFE0).putShort((short) 16).put("JFIF\0".getBytes(StandardCharsets.US_ASCII))
                .put(new byte[] {1, 1, 0, 0, 1, 0, 1, 0, 0});
        // 4:2:0, as phones save: luma sampled 2x2, each chroma 1x1.
        jpeg.put((byte) 0xFF).put((byte) sof).putShort((short) 17).put((byte) precision).putShort((short) height).putShort((short) width)
                .put(new byte[] {3, 1, 0x22, 0, 2, 0x11, 0, 3, 0x11, 0});
        jpeg.putShort((short) 0xFFDA).putShort((short) (6 + 2 * scanComponents)).put((byte) scanComponents);
        for (int i = 1; i <= scanComponents; i++) {
            jpeg.put((byte) i).put((byte) 0);
        }
        jpeg.put(new byte[] {0, 63, 0});
        return jpeg.array();
    }

    @Test
    void acceptsAFiftyMegapixelPhonePhoto() {
        assertThat(ImageGuard.safeHeader(jpegClaiming(8_192, 6_144, 0xC0, 8, 3))).isPresent();
        assertThat(ImageGuard.safeHeader(jpegClaiming(6_000, 8_000, 0xC0, 8, 3))).isPresent();
        assertThat(ImageGuard.safeHeader(pngClaiming(8_192, 6_144))).isPresent();
        assertThat(ImageGuard.safeHeader(pngClaiming(8_192, 6_144, 8, 6))).isPresent();
    }

    @Test
    void refusesMoreMegapixelsThanThat() {
        assertThat(ImageGuard.safeHeader(jpegClaiming(9_248, 6_936, 0xC0, 8, 3))).isEmpty(); // 64 MP
        assertThat(ImageGuard.safeHeader(pngClaiming(9_248, 6_936))).isEmpty();
    }

    @Test
    void refusesMoreThanEightBitsAChannelAtAnySize() throws IOException {
        assertThat(ImageGuard.safeHeader(pngClaiming(1_600, 1_200, 16, 2))).isEmpty();
        assertThat(ImageGuard.safeHeader(pngClaiming(1_600, 1_200, 16, 6))).isEmpty();
        assertThat(ImageGuard.safeHeader(encodeSixteenBit(64, 48))).isEmpty();
        assertThat(ImageGuard.safeHeader(jpegClaiming(1_600, 1_200, 0xC1, 12, 3))).isEmpty();
    }

    /** A decoder keeps a several-scan JPEG's coefficients as well as its pixels, so it is allowed fewer of them. */
    @Test
    void countsWhatASeveralScanJpegTakesToDecode() {
        assertThat(ImageGuard.safeHeader(jpegClaiming(4_000, 3_000, 0xC2, 8, 3))).isPresent();
        assertThat(ImageGuard.safeHeader(jpegClaiming(8_192, 6_144, 0xC2, 8, 3))).isEmpty();
        assertThat(ImageGuard.safeHeader(jpegClaiming(4_000, 3_000, 0xC0, 8, 1))).isPresent();
        assertThat(ImageGuard.safeHeader(jpegClaiming(8_192, 6_144, 0xC0, 8, 1))).isEmpty();
    }

    private static byte[] encodeSixteenBit(int width, int height) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_USHORT_GRAY), "png", out);
        return out.toByteArray();
    }

    @Test
    void acceptsOrdinaryJpegAndPng() throws IOException {
        assertThat(ImageGuard.safeHeader(encode("jpg", 1600, 1200))).hasValueSatisfying(h -> {
            assertThat(h.format()).isEqualTo("jpeg");
            assertThat(h.width()).isEqualTo(1600);
        });
        assertThat(ImageGuard.safeHeader(encode("png", 64, 48))).hasValueSatisfying(h -> assertThat(h.format()).isEqualTo("png"));
    }

    @Test
    void refusesADecompressionBombFromItsHeaderAlone() {
        byte[] bomb = pngClaiming(30_000, 30_000);
        assertThat(bomb.length).isLessThan(100);
        assertThat(ImageGuard.safeHeader(bomb)).isEmpty();
        assertThat(ImageGuard.safeHeader(pngClaiming(12_000, 9_000))).isEmpty(); // 108 MP: under the side cap, over the pixel cap
        assertThat(ImageGuard.safeHeader(pngClaiming(20_000, 100))).isEmpty();   // one side too long
        assertThat(ImageGuard.safeHeader(pngClaiming(4_000, 3_000))).isPresent();
    }

    @Test
    void refusesOtherFormatsWhateverTheyClaimToBe() throws IOException {
        assertThat(ImageGuard.safeHeader(encode("gif", 64, 48))).isEmpty();
        assertThat(ImageGuard.safeHeader(encode("bmp", 64, 48))).isEmpty();
        assertThat(ImageGuard.safeHeader(encode("tiff", 64, 48))).isEmpty();
    }

    @Test
    void neverThrowsOnGarbage() throws IOException {
        Random random = new Random(7);
        byte[] jpeg = encode("jpg", 200, 100);
        assertThat(ImageGuard.safeHeader(new byte[0])).isEmpty();
        for (int i = 0; i < 500; i++) {
            byte[] bytes = random.nextBoolean()
                    ? Arrays.copyOf(jpeg, random.nextInt(jpeg.length))   // truncated
                    : jpeg.clone();
            for (int flips = random.nextInt(8); flips > 0; flips--) {
                bytes[random.nextInt(Math.max(1, Math.min(bytes.length, 64)))] ^= (byte) random.nextInt(256);
            }
            if (bytes.length > 0) {
                ImageGuard.safeHeader(bytes); // empty or a header, never an exception
            }
            byte[] noise = new byte[random.nextInt(256)];
            random.nextBytes(noise);
            assertThat(ImageGuard.safeHeader(noise)).isEmpty();
        }
    }
}
