package expo.modules.novadniesigner.core;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.security.cert.CertificateException;
import java.security.cert.CertificateExpiredException;
import java.security.cert.CertificateFactory;
import java.security.cert.CertificateNotYetValidException;
import java.security.cert.X509Certificate;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Locale;
import java.util.TimeZone;

/** Solo selecciona archivos y lee el certificado público, sin verificar credenciales. */
final class CertificateProbe {
    private static final int MAX_BYTES = 16384;
    private static final int MAX_READS = 80;

    static String inspectWithCapabilities(DnieProbe.Exchange exchange) throws IOException {
        // CardAccess debe consultarse antes de seleccionar la aplicación PKI.
        String capabilities = CardAccessProbe.inspect(exchange);
        return inspect(exchange) + "\n" + capabilities;
    }

    static String inspect(DnieProbe.Exchange exchange) throws IOException {
        DnieProbe.Selection selection = DnieProbe.selectApplications(exchange);
        if (!selection.success()) return selection.summary();
        return inspectSelected(exchange);
    }

    static String inspectSelected(DnieProbe.Exchange exchange) throws IOException {
        int selected = DnieProbe.status(exchange.send(new byte[] {
            0, (byte) 0xA4, 0x02, 0x04, 0x02, (byte) 0xCE, (byte) 0x82
        }));
        String prefix = "IAS/PKI: 9000 · CE82: ";
        if (selected != 0x9000) {
            return prefix + state(selected) + "";
        }
        try {
            byte[] der = readCertificate(exchange);
            return prefix + "seleccionado\n\n" + summarize(der);
        } catch (ReadFailure error) {
            return prefix + "seleccionado\n\n" + error.getMessage() + "";
        } catch (CertificateException error) {
            return prefix + "seleccionado\n\nEl archivo leído no contiene un certificado X.509 DER válido.";
        }
    }

    static byte[] readCertificate(DnieProbe.Exchange exchange) throws IOException, ReadFailure {
        ByteArrayOutputStream result = new ByteArrayOutputStream();
        for (int read = 0; read < MAX_READS; read++) {
            int offset = result.size();
            // El encabezado del manual dice B1, pero sus ejemplos de lectura usan B0.
            byte[] command = {0, (byte) 0xB0, (byte) (offset >> 8), (byte) offset, (byte) 0xFF};
            byte[] response = exchange.send(command);
            int sw = DnieProbe.status(response);
            // 6Cxx solo ajusta Le de esta lectura; no reintenta credenciales ni cambia el offset.
            if ((sw & 0xFF00) == 0x6C00) {
                command[4] = (byte) sw;
                response = exchange.send(command);
                sw = DnieProbe.status(response);
            }
            if (sw != 0x9000 && sw != 0x6282) {
                throw new ReadFailure("READ BINARY @" + offset + ": " + state(sw) + ".");
            }
            int bytes = response.length - 2;
            if (bytes > 256 || result.size() + bytes > MAX_BYTES) {
                throw new ReadFailure("La respuesta superó el límite de lectura de esta prueba.");
            }
            result.write(response, 0, bytes);
            int expected = expectedDERSize(result.toByteArray());
            if (expected > 0 && result.size() > expected) throw new ReadFailure("El archivo contiene datos adicionales al objeto DER.");
            if (expected > 0 && result.size() == expected) return result.toByteArray();
            if (sw == 0x6282) {
                if (result.size() == 0) throw new ReadFailure("El archivo de certificado está vacío.");
                throw new ReadFailure("El objeto DER está incompleto al llegar a fin de archivo.");
            }
            if (bytes == 0) throw new ReadFailure("El chip no devolvió datos.");
        }
        throw new ReadFailure("Se alcanzó el límite de lectura.");
    }

    private static int expectedDERSize(byte[] bytes) throws ReadFailure {
        if (bytes.length < 2) return -1;
        if (bytes[0] != 0x30 && bytes[0] != 0x31) throw new ReadFailure("Cabecera DER no reconocida.");
        int length = bytes[1] & 255;
        int header = 2;
        if ((length & 128) != 0) {
            int count = length & 127;
            if (count == 0 || count > 2) throw new ReadFailure("Longitud DER no admitida.");
            if (bytes.length < 2 + count) return -1;
            if (bytes[2] == 0) throw new ReadFailure("Longitud DER no mínima.");
            length = 0;
            for (int i=0;i<count;i++) length = (length << 8) | (bytes[2+i] & 255);
            if (length < 128 || (count == 2 && length < 256)) throw new ReadFailure("Longitud DER no mínima.");
            header += count;
        }
        if (header + length > MAX_BYTES) throw new ReadFailure("Objeto DER demasiado grande.");
        return header + length;
    }

    static X509Certificate parseCertificate(byte[] der) throws CertificateException {
        validateDER(der);
        ByteArrayInputStream input = new ByteArrayInputStream(der);
        X509Certificate certificate = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(input);
        if (input.available() != 0 || !Arrays.equals(der, certificate.getEncoded())) {
            throw new CertificateException("Se esperaba un único certificado DER");
        }
        return certificate;
    }

    static String summarize(byte[] der) throws CertificateException {
        X509Certificate certificate = parseCertificate(der);
        String dates;
        try {
            certificate.checkValidity();
            dates = "Vigente según el reloj del teléfono.";
        } catch (CertificateExpiredException error) {
            dates = "Certificado vencido.";
        } catch (CertificateNotYetValidException error) {
            dates = "Certificado aún no vigente.";
        }
        boolean[] usage = certificate.getKeyUsage();
        boolean permitsSigning = usage != null && ((usage.length > 0 && usage[0]) || (usage.length > 1 && usage[1]));
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        String key=certificate.getPublicKey().getAlgorithm();
        if(certificate.getPublicKey() instanceof java.security.interfaces.RSAPublicKey rsa)key+=" "+rsa.getModulus().bitLength()+" bits";
        return "Certificado X.509 leído: " + der.length + " bytes.\n"
            + "Clave: " + key + ".\n"
            + format.format(certificate.getNotBefore()) + " → " + format.format(certificate.getNotAfter()) + "\n"
            + dates + "\n"
            + (usage == null ? "KeyUsage no declarado."
                : permitsSigning ? "Uso: firma digital."
                : "Uso: sin permiso de firma.")
            + "\nConfianza y revocación: pendientes.";

    }

    private static void validateDER(byte[] der) throws CertificateException {
        if (der.length < 2 || der.length > MAX_BYTES || der[0] != 0x30) throw new CertificateException("DER no válido");
        int first = der[1] & 0xFF;
        int header = 2;
        int length = first;
        if ((first & 0x80) != 0) {
            int count = first & 0x7F;
            if (count == 0 || count > 2 || der.length < 2 + count || der[2] == 0) throw new CertificateException("Longitud DER no válida");
            length = 0;
            for (int i = 0; i < count; i++) length = (length << 8) | (der[2 + i] & 0xFF);
            if (length < 128 || (count == 2 && length < 256)) throw new CertificateException("Longitud DER no mínima");
            header += count;
        }
        if (header + length != der.length) throw new CertificateException("DER truncado o con datos adicionales");
    }

    private static String state(int sw) {
        return sw == -1 ? "respuesta incompleta" : String.format(Locale.ROOT, "%04X", sw);
    }

    static final class ReadFailure extends Exception {
        ReadFailure(String message) { super(message); }
    }
}
