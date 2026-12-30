package expo.modules.novadniesigner.core;

import java.io.IOException;
import java.util.Locale;

/** Selecciones documentadas en el manual RENIEC DNIe 3.0, secciones 1.1 y 1.2. */
final class DnieProbe {
    interface Exchange { byte[] send(byte[] command) throws IOException; }

    record Selection(boolean success, String summary) {}

    static String inspect(Exchange exchange) throws IOException {
        return selectApplications(exchange).summary();
    }

    static Selection selectApplications(Exchange exchange) throws IOException {
        StringBuilder result = new StringBuilder("Conexión ISO-DEP establecida.\n\n");
        int ias = status(exchange.send(new byte[] {
            0x00, (byte) 0xA4, 0x04, 0x0C, 0x10,
            (byte) 0xA0, 0x00, 0x00, 0x00, 0x77, 0x03, 0x0C, 0x60,
            0x00, 0x00, 0x00, (byte) 0xFE, 0x00, 0x00, 0x05, 0x00
        }));
        result.append("Aplicación IAS: ").append(describe(ias)).append("\n");
        if (ias != 0x9000) return new Selection(false, result.append("\n").append(nextStep(ias)).toString());
        int pki = status(exchange.send(new byte[] {
            0x00, (byte) 0xA4, 0x04, 0x0C, 0x0E,
            (byte) 0xE8, 0x28, (byte) 0xBD, 0x08, 0x0F, (byte) 0xD2, 0x50,
            0x47, 0x65, 0x6E, 0x65, 0x72, 0x69, 0x63
        }));
        result.append("Aplicación PKI: ").append(describe(pki)).append("\n\n");
        if (pki == 0x9000) {
            result.append("Aplicaciones IAS y PKI seleccionadas.");
        } else {
            result.append(nextStep(pki));
        }
        return new Selection(pki == 0x9000, result.toString());
    }

    static int status(byte[] response) {
        if (response == null || response.length < 2) return -1;
        int n = response.length;
        return ((response[n - 2] & 0xFF) << 8) | (response[n - 1] & 0xFF);
    }

    private static String describe(int sw) {
        if (sw == -1) return "respuesta incompleta";
        return String.format(Locale.ROOT, "%04X — %s", sw, switch (sw) {
            case 0x9000 -> "seleccionada";
            case 0x6982 -> "condiciones de seguridad no satisfechas";
            case 0x6985 -> "condiciones de uso no satisfechas";
            case 0x6A82 -> "aplicación o archivo no encontrado";
            case 0x6D00 -> "comando no admitido";
            case 0x6E00 -> "clase de comando no admitida";
            default -> "respuesta que debemos analizar";
        });
    }

    private static String nextStep(int sw) {
        if (sw == 0x6982 || sw == 0x6985) {
            return "Acceso restringido.";
        }
        return "No se pudo seleccionar la aplicación.";
    }
}
