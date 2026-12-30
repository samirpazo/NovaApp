package expo.modules.novadniesigner.core;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Diagnóstico de EF.CardAccess (011C, ISO/ICAO), sin ejecutar PACE. */
final class CardAccessProbe {
    static String inspect(DnieProbe.Exchange exchange) throws IOException {
        int mf = DnieProbe.status(exchange.send(new byte[]{0,(byte)0xA4,0,0x0C,2,0x3F,0}));
        if (mf != 0x9000) return "\n\nCardAccess · MF: " + state(mf) + "";
        int selected = DnieProbe.status(exchange.send(new byte[]{0,(byte)0xA4,2,0x0C,2,1,0x1C}));
        if (selected != 0x9000) return "\n\nEF.CardAccess (011C): " + state(selected) + "";
        try {
            List<String> oids = paceOids(CertificateProbe.readCertificate(exchange));
            if (oids.isEmpty()) return "\n\nCardAccess leído: no anuncia un OID PACE reconocido.";
            return "\n\nEF.CardAccess anuncia PACE:\n" + String.join("\n",oids)
                + "\nCanal PACE: pendiente.";
        } catch (CertificateProbe.ReadFailure error) {
            return "\n\nCardAccess: " + error.getMessage();
        } catch (IllegalArgumentException error) {
            return "\n\nCardAccess · formato: " + error.getMessage();
        }
    }

    static List<String> paceOids(byte[] encoded) {
        Cursor outer = new Cursor(encoded,0,encoded.length);
        Cursor infos = outer.element(0x31);
        if (outer.position != outer.end) throw new IllegalArgumentException("Datos adicionales");
        List<String> result = new ArrayList<>();
        while (infos.position < infos.end) {
            Cursor info = infos.element(0x30);
            Cursor value = info.element(0x06);
            String oid = oid(value);
            // Solo mostramos OID de PACE, nunca datos personales o identificadores de tarjeta.
            if (oid.startsWith("0.4.0.127.0.7.2.2.4.") && !result.contains(oid)) result.add(oid);
            while (info.position < info.end) info.element(-1);
        }
        return result;
    }

    private static String oid(Cursor value) {
        if (value.position == value.end) throw new IllegalArgumentException("OID vacío");
        List<Long> arcs = new ArrayList<>();
        long arc=0; boolean pending=false;
        while (value.position < value.end) {
            int b=value.data[value.position++] & 255;
            if (!pending && b==0x80) throw new IllegalArgumentException("OID no mínimo");
            if (arc > (Long.MAX_VALUE >> 7)) throw new IllegalArgumentException("OID demasiado grande");
            arc=(arc<<7)|(b&127);pending=(b&128)!=0;
            if (!pending) {arcs.add(arc);arc=0;}
        }
        if (pending || arcs.isEmpty()) throw new IllegalArgumentException("OID truncado");
        long first=arcs.get(0);long base=first<40 ? 0 : first<80 ? 1 : 2;
        StringBuilder text=new StringBuilder().append(base).append('.').append(first-base*40);
        for(int i=1;i<arcs.size();i++) text.append('.').append(arcs.get(i));
        return text.toString();
    }

    private static String state(int sw) {
        return sw==-1 ? "respuesta incompleta" : String.format(Locale.ROOT,"%04X",sw);
    }

    private static final class Cursor {
        final byte[] data;final int end;int position;
        Cursor(byte[] data,int start,int end) {this.data=data;position=start;this.end=end;}
        Cursor element(int expected) {
            if(end-position<2) throw new IllegalArgumentException("TLV truncado");
            int tag=data[position++]&255;
            if((tag&31)==31 || (expected!=-1 && tag!=expected)) throw new IllegalArgumentException("Tag inesperado");
            int length=data[position++]&255;
            if((length&128)!=0) {
                int count=length&127;
                if(count==0 || count>2 || count>end-position || data[position]==0) throw new IllegalArgumentException("Longitud inválida");
                length=0;
                for(int i=0;i<count;i++) length=(length<<8)|(data[position++]&255);
                if(length<128 || (count==2 && length<256)) throw new IllegalArgumentException("Longitud no mínima");
            }
            if(length>end-position) throw new IllegalArgumentException("TLV incompleto");
            Cursor value=new Cursor(data,position,position+length);position+=length;return value;
        }
    }
}
