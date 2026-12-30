package expo.modules.novadniesigner.core;

import android.content.Context;
import android.nfc.tech.IsoDep;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.function.BooleanSupplier;
import java.util.function.IntConsumer;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Public facade over the proven NovaDNIeAndroid signing core so the Kotlin Expo Module
 * can invoke NFC/PACE/PDF signing and encrypted CAN storage cleanly.
 */
public final class DnieSignerFacade {
    private DnieSignerFacade() {}

    public static final class SignResult {
        public final boolean success;
        public final String message;
        public final String outputSha256;

        public SignResult(boolean success, String message, String outputSha256) {
            this.success = success;
            this.message = message;
            this.outputSha256 = outputSha256;
        }
    }

    public static boolean hasSavedCan(Context context, String dni) throws Exception {
        return getSavedCan(context, dni) != null;
    }

    public static String getSavedCan(Context context, String dni) throws Exception {
        if (dni == null || !dni.matches("[0-9]{8}")) return null;
        JSONArray records = new DniRegistry(context).load();
        for (int i = 0; i < records.length(); i++) {
            JSONObject rec = records.getJSONObject(i);
            if (dni.equals(rec.optString("dni"))) {
                return rec.optString("can", null);
            }
        }
        return null;
    }

    public static void saveCan(Context context, String dni, String can) throws Exception {
        if (dni == null || !dni.matches("[0-9]{8}")) {
            throw new IllegalArgumentException("El DNI debe tener 8 dígitos.");
        }
        if (can == null || !can.matches("[0-9]{6}")) {
            throw new IllegalArgumentException("El CAN debe tener 6 dígitos.");
        }
        DniRegistry registry = new DniRegistry(context);
        JSONArray records = registry.load();
        JSONArray updated = new JSONArray();
        for (int i = 0; i < records.length(); i++) {
            JSONObject rec = records.getJSONObject(i);
            if (!dni.equals(rec.optString("dni"))) {
                updated.put(rec);
            }
        }
        JSONObject entry = new JSONObject();
        entry.put("dni", dni);
        entry.put("can", can);
        updated.put(entry);
        registry.save(updated);
    }

    public static void deleteCan(Context context, String dni) throws Exception {
        DniRegistry registry = new DniRegistry(context);
        JSONArray records = registry.load();
        JSONArray updated = new JSONArray();
        for (int i = 0; i < records.length(); i++) {
            JSONObject rec = records.getJSONObject(i);
            if (!dni.equals(rec.optString("dni"))) {
                updated.put(rec);
            }
        }
        registry.save(updated);
    }

    public static SignResult signPdfWithIsoDep(
        IsoDep isoDep,
        File inputFile,
        File outputFile,
        String expectedDni,
        int page,
        float x,
        float y,
        float width,
        float height,
        int angle,
        int maxInputBytes,
        int maxOutputBytes,
        byte[] canBytes,
        byte[] pinBytes,
        IntConsumer onStage,
        BooleanSupplier isActive
    ) throws Exception {
        byte[] inputBytes = Files.readAllBytes(inputFile.toPath());
        PdfPlacement placement = new PdfPlacement(page, x, y, width, height, new byte[0], angle);
        DnieProbe.Exchange exchange = command -> {
            if (!isActive.getAsBoolean()) {
                throw new java.io.InterruptedIOException("Operación cancelada");
            }
            return isoDep.transceive(command);
        };

        try (PdfSignatureContent content = new PdfSignatureContent(inputBytes, outputFile, placement, isActive)) {
            content.expectedDni = expectedDni;
            content.maxInputBytes = maxInputBytes;
            content.maxOutputBytes = maxOutputBytes;
            content.progress = onStage;
            onStage.accept(1);
            String message = PaceCertificateProbe.signDocument(exchange, canBytes, pinBytes, content);
            boolean ok = outputFile.exists() && outputFile.length() > 0 && message != null && message.startsWith("PDF firmado");
            if (!ok) {
                if (outputFile.exists()) outputFile.delete();
                return new SignResult(false, message != null ? message : "No se pudo completar la firma.", null);
            }
            byte[] signedBytes = Files.readAllBytes(outputFile.toPath());
            String sha = toHex(MessageDigest.getInstance("SHA-256").digest(signedBytes));
            return new SignResult(true, message, sha);
        } finally {
            Arrays.fill(canBytes, (byte) 0);
            Arrays.fill(pinBytes, (byte) 0);
        }
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(Character.forDigit((b >> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }
}
