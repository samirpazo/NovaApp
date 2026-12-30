package expo.modules.novadniesigner.core;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.cert.X509Certificate;
import java.security.interfaces.RSAPublicKey;
import java.util.Arrays;
import java.util.Locale;

/** Firma únicamente el mensaje técnico generado y mostrado por la propia app. */
final class ProofSignatureProbe {
    interface Content {
        default void stage(int stage) {}
        byte[] prepare(X509Certificate certificate) throws Exception;
        String complete(X509Certificate certificate, byte[] signature) throws Exception;
    }

    static String sign(DnieProbe.Exchange exchange, byte[] pin, byte[] message) throws IOException {
        String text=new String(message,java.nio.charset.StandardCharsets.UTF_8);
        if(!text.matches("Prueba técnica NovaSign\\n[0-9a-f-]{36}")) {
            if(pin!=null)Arrays.fill(pin,(byte)0);
            return "Mensaje de prueba no reconocido.";
        }
        return signContent(exchange,pin,new Content() {
            public byte[] prepare(X509Certificate certificate){return message;}
            public String complete(X509Certificate certificate,byte[] signature){
                return "Firma de prueba verificada · RSA / SHA-256\n\nEl chip firmó el mensaje mostrado y la verificación con el certificado leído fue correcta.\n\nConfianza y revocación: pendientes.";
            }
        });
    }

    record Result(boolean success,boolean cancelled,String stage,int sw,String message) {
        static Result failure(String stage,int sw,String message){return new Result(false,false,stage,sw,message);}
    }
    static String signContent(DnieProbe.Exchange exchange, byte[] pin, Content content) throws IOException {
        return signResult(exchange,pin,content,null).message();
    }
    static Result signResult(DnieProbe.Exchange exchange,byte[] pin,Content content,X509Certificate cached) throws IOException {
        String stage="Preparación";
        try {
            if(!PaceCertificateProbe.validCAN(pin))return Result.failure(stage,0,"El PIN debe tener 6 dígitos.");

            stage="Selección de certificado";
            int selected=cached!=null?0x9000:DnieProbe.status(exchange.send(new byte[]{0,(byte)0xA4,2,4,2,(byte)0xCE,(byte)0x82}));
            if(selected!=0x9000)return Result.failure(stage,selected,"Certificado CE82: "+state(selected));
            stage="Lectura del certificado";
            X509Certificate certificate=cached!=null?cached:CertificateProbe.parseCertificate(CertificateProbe.readCertificate(exchange));
            certificate.checkValidity();
            boolean[] usage=certificate.getKeyUsage();
            if(!(certificate.getPublicKey() instanceof RSAPublicKey) || usage==null
                || !((usage.length>0&&usage[0]) || (usage.length>1&&usage[1])))return Result.failure(stage,0,"El certificado no permite esta prueba RSA de firma.");
            stage="Preparación del contenido";
            byte[] message=content.prepare(certificate);
            if(message==null || message.length==0 || message.length>1048576)return Result.failure(stage,0,"Contenido de firma no válido.");
            content.stage(3);
            stage="Verificación PIN";
            byte[] verify=pinCommand(pin);
            int sw;
            try {sw=DnieProbe.status(exchange.send(verify));}
            finally {Arrays.fill(verify,(byte)0);Arrays.fill(pin,(byte)0);}
            if(sw!=0x9000)return Result.failure(stage,sw,pinFailure(sw));
            stage="Preparación de firma";
            sw=DnieProbe.status(exchange.send(new byte[]{0,0x22,0x41,(byte)0xB6,6,(byte)0x84,1,(byte)0x82,(byte)0x80,1,0x42}));
            if(sw!=0x9000)return Result.failure(stage,sw,"Preparación de firma: "+state(sw));
            byte[] digest=MessageDigest.getInstance("SHA-256").digest(message);
            byte[] command=new byte[37];command[1]=0x2A;command[2]=(byte)0x9E;command[3]=(byte)0x9A;command[4]=32;
            System.arraycopy(digest,0,command,5,32);
            stage="Operación de firma";
            byte[] response=exchange.send(command);
            ByteArrayOutputStream signature=new ByteArrayOutputStream();
            for(int part=0;part<8;part++) {
                sw=DnieProbe.status(response);
                if(sw!=0x9000 && (sw&0xFF00)!=0x6100)return Result.failure(stage,sw,"Operación de firma: "+state(sw));
                if(signature.size()+response.length-2>1024)return Result.failure(stage,0,"Respuesta de firma demasiado grande.");
                signature.write(response,0,response.length-2);
                if(sw==0x9000) {
                    byte[] bytes=signature.toByteArray();
                    if(bytes.length!=(((RSAPublicKey)certificate.getPublicKey()).getModulus().bitLength()+7)/8)return Result.failure(stage,0,"Longitud de firma no válida.");
                    stage="Verificación de firma";
                    if(!verifyProof(certificate.getPublicKey(),message,bytes))return Result.failure(stage,0,"La firma recibida no verifica con el certificado leído.");
                    content.stage(4);
                    stage="Guardado del resultado";
                    return new Result(true,false,stage,0x9000,content.complete(certificate,bytes));
                }
                stage="Recepción de firma";
                response=exchange.send(new byte[]{0,(byte)0xC0,0,0,(byte)sw});
            }
            return Result.failure(stage,0,"Respuesta de firma incompleta.");
        } catch(PdfSignatureContent.ValidationFailure error) {
            return Result.failure(stage,0,error.getMessage());
        } catch(java.io.InterruptedIOException error) {
            return new Result(false,true,stage,0,"Operación cancelada. No se reintentará automáticamente.");
        } catch(IOException error) {
            if(stage.equals("Guardado del resultado"))return Result.failure(stage,0,"No se pudo guardar el resultado. Comprueba el espacio disponible antes de repetir.");
            if(stage.equals("Preparación del contenido"))return Result.failure(stage,0,"No se pudo preparar el documento. Selecciona un PDF válido e inténtalo de nuevo.");
            if(error instanceof PaceCertificateProbe.ChannelFailure failure) {
                return Result.failure(stage,failure.sw,stage+": canal protegido interrumpido"+(failure.sw>0 ? " (SW "+state(failure.sw)+")" : "")+".");
            }
            return Result.failure(stage,0,stage+": conexión NFC interrumpida.");
        } catch(CertificateProbe.ReadFailure | GeneralSecurityException error) {
            return Result.failure(stage,0,"No se pudo validar el certificado o verificar la firma de prueba.");
        } catch(Exception error) {
            return Result.failure(stage,0,stage+": no se pudo preparar o guardar el contenido firmado.");
        } finally {if(pin!=null)Arrays.fill(pin,(byte)0);}
    }
    static byte[] pinCommand(byte[] pin) {
        if(!PaceCertificateProbe.validCAN(pin))throw new IllegalArgumentException("PIN no válido");
        byte[] command=new byte[17];Arrays.fill(command,5,17,(byte)0xFF);
        command[1]=0x20;command[3]=3;command[4]=12;
        System.arraycopy(pin,0,command,5,pin.length);return command;
    }

    static String pinFailure(int sw) {
        if((sw&0xFFF0)==0x63C0)return "PIN rechazado · intentos restantes: "+(sw&15)+". No se repetirá automáticamente.";
        if(sw==0x6983)return "PIN bloqueado. No se realizó la firma.";
        return "Verificación PIN: "+state(sw)+". No se realizó la firma.";
    }

    static boolean verifyProof(PublicKey key,byte[] message,byte[] signature) throws GeneralSecurityException {
        Signature verifier=Signature.getInstance("SHA256withRSA");verifier.initVerify(key);verifier.update(message);return verifier.verify(signature);
    }
    private static String state(int sw){return sw==-1?"respuesta incompleta":String.format(Locale.ROOT,"%04X",sw);}
}
