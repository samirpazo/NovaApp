package expo.modules.novadniesigner.core;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Arrays;
import java.util.Locale;
import java.util.logging.Level;
import java.util.logging.Logger;
import net.sf.scuba.smartcards.CardService;
import net.sf.scuba.smartcards.CardServiceException;
import net.sf.scuba.smartcards.CommandAPDU;
import net.sf.scuba.smartcards.ResponseAPDU;
import org.jmrtd.PACEKeySpec;
import org.jmrtd.lds.CardAccessFile;
import org.jmrtd.lds.PACEInfo;
import org.jmrtd.lds.SecurityInfo;
import org.jmrtd.protocol.PACEAPDUSender;
import org.jmrtd.protocol.PACEProtocol;
import org.jmrtd.protocol.PACEResult;
import org.jmrtd.protocol.SecureMessagingAPDUSender;
import org.jmrtd.protocol.SecureMessagingWrapper;

/** Un único intento PACE-CAN, seguido de lectura pública con MAC obligatorio. */
final class PaceCertificateProbe {
    static String inspect(DnieProbe.Exchange exchange, byte[] can) throws IOException {
        return run(exchange,can,null,null,null,null);
    }

    static String signProof(DnieProbe.Exchange exchange,byte[] can,byte[] pin,byte[] message) throws IOException {
        return run(exchange,can,pin,message,null,null);
    }

    static String signDocument(DnieProbe.Exchange exchange,byte[] can,byte[] pin,ProofSignatureProbe.Content content) throws IOException {
        return run(exchange,can,pin,null,content,null);
    }

    static String readForPlacement(DnieProbe.Exchange exchange,byte[] can,java.util.function.Consumer<byte[]> certificate) throws IOException {
        return run(exchange,can,null,null,null,certificate);
    }

    interface SessionAction {String run(DnieProbe.Exchange secure,Runnable nextDocument) throws IOException;}
    static String withSession(DnieProbe.Exchange exchange,byte[] can,int documents,SessionAction action)throws IOException {
        if(documents<1 || documents>100){Arrays.fill(can,(byte)0);throw new IllegalArgumentException("Cantidad de documentos inválida");}
        return run(exchange,can,null,null,null,null,action,documents);
    }
    private static String run(DnieProbe.Exchange exchange,byte[] can,byte[] pin,byte[] message,ProofSignatureProbe.Content content,java.util.function.Consumer<byte[]> certificate) throws IOException {
        return run(exchange,can,pin,message,content,certificate,null,0);
    }
    private static String run(DnieProbe.Exchange exchange,byte[] can,byte[] pin,byte[] message,ProofSignatureProbe.Content content,java.util.function.Consumer<byte[]> certificate,SessionAction session,int documents) throws IOException {
        Logger.getLogger("org.jmrtd").setLevel(Level.OFF);
        Logger.getLogger("net.sf.scuba").setLevel(Level.OFF);
        String stage = "CardAccess";
        Transport transport = new Transport(exchange);
        try {
            if (!validCAN(can)) return "El CAN debe tener 6 dígitos.";
            if (DnieProbe.status(exchange.send(new byte[]{0,(byte)0xA4,0,0x0C,2,0x3F,0}))!=0x9000
                || DnieProbe.status(exchange.send(new byte[]{0,(byte)0xA4,2,0x0C,2,1,0x1C}))!=0x9000) {
                return "No se pudo seleccionar CardAccess.";
            }
            CardAccessFile access = new CardAccessFile(new ByteArrayInputStream(CertificateProbe.readCertificate(exchange)));
            PACEInfo chosen=null;
            for (SecurityInfo info:access.getSecurityInfos()) {
                if (info instanceof PACEInfo pace && pace.getVersion()==2 && pace.getParameterId()!=null
                    && "0.4.0.127.0.7.2.2.4.4.4".equals(pace.getObjectIdentifier())) {chosen=pace;break;}
            }
            if(chosen==null) return "Perfil PACE no compatible con esta prueba.";
            stage="Selección PKI";
            DnieProbe.Selection selection=DnieProbe.selectApplications(exchange);
            if(!selection.success())return selection.summary();
            stage="PACE-CAN";
            SecureMessagingAPDUSender sender=new SecureMessagingAPDUSender(transport);
            PACEProtocol protocol=new PACEProtocol(new PACEAPDUSender(sender),null,256,256,true);
            // Referencia 02 = CAN. No se usa la referencia PIN (03).
            PACEResult result=protocol.doPACE(new PACEKeySpec(can,(byte)2),chosen.getObjectIdentifier(),
                PACEInfo.toParameterSpec(chosen.getParameterId()),chosen.getParameterId());
            SecureMessagingWrapper wrapper=result.getWrapper();
            if(wrapper==null) return "PACE no generó un canal seguro.";
            if(content!=null)content.stage(2);
            stage="Certificado por canal seguro";
            DnieProbe.Exchange protectedExchange=command->{
                byte[] bounded=command.clone();
                if((bounded[1]&255)==0xB0 && bounded.length==5) bounded[4]=(byte)208;
                try { return sender.transmit(wrapper,new CommandAPDU(bounded)).getBytes(); }
                catch(CardServiceException error) { throw new ChannelFailure(error.getSW()); }
            };
            if(session!=null)return session.run(protectedExchange,()->transport.authorizeDocument(documents));
            if(certificate!=null) {
                if(DnieProbe.status(protectedExchange.send(new byte[]{0,(byte)0xA4,2,4,2,(byte)0xCE,(byte)0x82}))!=0x9000)
                    return "No se pudo leer el certificado del sello.";
                certificate.accept(CertificateProbe.readCertificate(protectedExchange));
                return "Certificado leído. Coloca el sello.";
            }
            if(pin!=null && (message!=null || content!=null)) {
                transport.allowProof=true;
                return content==null ? ProofSignatureProbe.sign(protectedExchange,pin,message)
                    : ProofSignatureProbe.signContent(protectedExchange,pin,content);
            }
            return "PACE-CAN establecido · MAC verificado\n"+CertificateProbe.inspectSelected(protectedExchange);
        } catch(CardServiceException error) {
            int sw=error.getSW();
            return stage+": fallo"+(sw>0 ? String.format(Locale.ROOT," (%04X)",sw):"")+". Revisa el CAN o la conexión antes de repetir.";
        } catch(IOException error) {
            return stage+": comunicación interrumpida.";
        } catch(CertificateProbe.ReadFailure | IllegalArgumentException error) {
            return stage+": parámetros no compatibles.";
        } finally {
            if(can!=null)Arrays.fill(can,(byte)0);
            if(pin!=null)Arrays.fill(pin,(byte)0);
            transport.close();
        }
    }

    static final class ChannelFailure extends IOException {
        final int sw;
        ChannelFailure(int sw){super("Canal protegido interrumpido");this.sw=sw;}
    }

    static boolean validCAN(byte[] can) {
        if(can==null || can.length!=6)return false;
        for(byte digit:can)if(digit<'0' || digit>'9')return false;
        return true;
    }

    static boolean allowedInstruction(int ins) {
        return ins==0xA4 || ins==0xB0 || ins==0xC0 || ins==0x22 || ins==0x86;
    }

    static byte[] receiveComplete(DnieProbe.Exchange exchange, byte[] command) throws IOException {
        ByteArrayOutputStream collected = new ByteArrayOutputStream();
        byte[] response = exchange.send(command);
        for (int part = 0; ; part++) {
            if (response == null || response.length < 2) throw new IOException("Respuesta incompleta");
            int dataLength = response.length - 2;
            if (collected.size() + dataLength > 4096) throw new IOException("Respuesta demasiado larga");
            collected.write(response, 0, dataLength);
            int sw1 = response[dataLength] & 255;
            int sw2 = response[dataLength + 1] & 255;
            if (sw1 != 0x61) {
                collected.write(sw1);
                collected.write(sw2);
                return collected.toByteArray();
            }
            if (part >= 8) throw new IOException("Demasiados fragmentos");
            // Recoger el sobre cifrado completo antes de que JMRTD verifique el MAC y avance el SSC.
            response = exchange.send(new byte[]{0, (byte) 0xC0, 0, 0, (byte) sw2});
        }
    }

    private static final class Transport extends CardService {
        private final DnieProbe.Exchange exchange;
        private boolean open=true;
        private int sent,documents;
        private boolean allowProof;
        private boolean verifiedOnce;
        private boolean signedOnce;
        Transport(DnieProbe.Exchange exchange){this.exchange=exchange;}
        private void authorizeDocument(int limit){
            if(!open || limit<1 || limit>100 || documents>=limit || (documents>0 && !signedOnce))throw new IllegalStateException("Lote autorizado agotado o interrumpido");
            documents++;sent=0;allowProof=true;verifiedOnce=false;signedOnce=false;
        }
        @Override public void open(){open=true;}
        @Override public boolean isOpen(){return open;}
        @Override public ResponseAPDU transmit(CommandAPDU command) throws CardServiceException {
            int ins=command.getINS();
            boolean proofCommand=allowProof && (ins==0x20 || ins==0x2A);
            if(!open || ++sent>160 || (!allowedInstruction(ins) && !proofCommand))throw new CardServiceException("Comando fuera del alcance de la prueba");
            if(ins==0x20){
                if(verifiedOnce || command.getP1()!=0 || command.getP2()!=3)throw new CardServiceException("VERIFY no autorizado");
                verifiedOnce=true;
            }
            if(ins==0x2A){
                if(!verifiedOnce || signedOnce || command.getP1()!=0x9E || command.getP2()!=0x9A)throw new CardServiceException("Firma no autorizada");
                signedOnce=true;
            }
            try{
                byte[] response=receiveComplete(exchange,command.getBytes());
                if(response==null || response.length<2)throw new CardServiceException("Respuesta incompleta");
                return new ResponseAPDU(response);
            }catch(IOException error){throw new CardServiceException("Conexión NFC interrumpida",error);}
        }
        @Override public byte[] getATR(){return new byte[0];}
        @Override public void close(){open=false;}
        @Override public boolean isConnectionLost(Exception error){return error instanceof IOException;}
    }
}
