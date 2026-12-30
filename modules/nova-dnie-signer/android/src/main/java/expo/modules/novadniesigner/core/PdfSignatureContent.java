package expo.modules.novadniesigner.core;

import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.pdmodel.interactive.digitalsignature.PDSignature;
import com.tom_roush.pdfbox.pdmodel.interactive.digitalsignature.SignatureOptions;
import com.tom_roush.pdfbox.pdmodel.interactive.digitalsignature.ExternalSigningSupport;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.Calendar;
import org.bouncycastle.asn1.*;
import org.bouncycastle.asn1.cms.*;
import org.bouncycastle.asn1.ess.ESSCertIDv2;
import org.bouncycastle.asn1.ess.SigningCertificateV2;
import org.bouncycastle.asn1.nist.NISTObjectIdentifiers;
import org.bouncycastle.asn1.pkcs.PKCSObjectIdentifiers;
import org.bouncycastle.asn1.x509.AlgorithmIdentifier;
import org.bouncycastle.cert.X509CertificateHolder;
import org.bouncycastle.cms.CMSProcessableByteArray;
import org.bouncycastle.cms.CMSSignedData;
import org.bouncycastle.cms.jcajce.JcaSimpleSignerInfoVerifierBuilder;
import org.bouncycastle.jce.provider.BouncyCastleProvider;

/** Una copia incremental; sólo publica el archivo después de verificar la firma CMS. */
final class PdfSignatureContent implements ProofSignatureProbe.Content, AutoCloseable {
    private final byte[] input;
    private final File target;
    private final boolean visible;
    private PdfPlacement placement;
    String expectedDni;
    int maxInputBytes=10*1024*1024,maxOutputBytes=12*1024*1024;
    java.util.function.IntConsumer progress=stage->{};
    @Override public void stage(int stage){progress.accept(stage);}
    private java.util.function.BooleanSupplier active=()->true;
    private final ByteArrayOutputStream output=new ByteArrayOutputStream();
    private PDDocument document;
    private SignatureOptions options;
    private ExternalSigningSupport external;
    private ASN1Set attributes;
    private byte[] signedContent;

    PdfSignatureContent(byte[] input,File target){this(input,target,false);}
    PdfSignatureContent(byte[] input,File target,boolean visible){this.input=input.clone();this.target=target;this.visible=visible;}

    PdfSignatureContent(byte[] input,File target,PdfPlacement placement){this(input,target,false);this.placement=placement;}

    PdfSignatureContent(byte[] input,File target,PdfPlacement placement,java.util.function.BooleanSupplier active) {
        this(input,target,placement);this.active=active;
    }
    static final class ValidationFailure extends IllegalArgumentException {
        ValidationFailure(String message){super(message);}
    }
    private void requireActive() throws java.io.InterruptedIOException {
        if(!active.getAsBoolean())throw new java.io.InterruptedIOException("Operación cancelada");
    }

    static byte[] read(InputStream stream) throws java.io.IOException {return read(stream,12*1024*1024);}
    private static byte[] read(InputStream stream,int limit) throws java.io.IOException {
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        byte[] block=new byte[8192];int count;
        while((count=stream.read(block))!=-1) {
            if(bytes.size()+count>limit)throw new java.io.IOException("PDF demasiado grande");
            bytes.write(block,0,count);
        }
        return bytes.toByteArray();
    }

    @Override public byte[] prepare(X509Certificate certificate) throws Exception {
        if(input.length==0 || input.length>maxInputBytes)throw new ValidationFailure("El PDF está vacío o supera el máximo de esta firma.");
        document=PDDocument.load(input);
        validateDocument(document,input);
        PDSignature signature=new PDSignature();
        signature.setFilter(PDSignature.FILTER_ADOBE_PPKLITE);
        signature.setSubFilter(PDSignature.SUBFILTER_ETSI_CADES_DETACHED);
        signature.setReason("Firma digital con DNIe");
        signature.setSignDate(Calendar.getInstance());
        if(expectedDni!=null) {
            var subject=org.bouncycastle.asn1.x500.X500Name.getInstance(certificate.getSubjectX500Principal().getEncoded());
            var serials=subject.getRDNs(org.bouncycastle.asn1.x500.style.BCStyle.SERIALNUMBER);
            String serial=serials.length==0?"":org.bouncycastle.asn1.x500.style.IETFUtils.valueToString(serials[0].getFirst().getValue());
            if(!("PNOPE-"+expectedDni).equals(serial))throw new ValidationFailure("El DNIe leído no corresponde al DNI seleccionado. No se ha verificado el PIN.");
        }
        if(placement!=null && placement.certificateHash.length==0 && expectedDni==null)throw new ValidationFailure("Selecciona el DNIe antes de firmar.");
        if(placement!=null && placement.certificateHash.length>0 && !MessageDigest.isEqual(placement.certificateHash,MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded())))
            throw new ValidationFailure("El DNIe cambió después de colocar el sello. Vuelve a mover el sello con ese DNIe.");
        com.tom_roush.pdfbox.pdmodel.PDPage signaturePage=placement!=null ? document.getPage(placement.page)
            : visible ? SignatureAppearance.page(document,input) : null;
        if(visible || placement!=null)signature.setName(SignatureAppearance.name(certificate));
        options=new SignatureOptions();options.setPreferredSignatureSize(16384);
        if(visible || placement!=null)options.setPage(placement!=null ? placement.page : document.getNumberOfPages()-1);
        document.addSignature(signature,options);
        if(placement!=null) {
            var appearance=SignatureAppearance.create(document,certificate,signature.getSignDate());
            int angle=Math.floorMod(PdfPlacement.rotation(signaturePage)-placement.angle,360);
            float w=appearance.getBBox().getWidth(),h=appearance.getBBox().getHeight();
            com.tom_roush.pdfbox.util.Matrix matrix;
            switch(angle) {
                case 90:matrix=new com.tom_roush.pdfbox.util.Matrix(0,1,-1,0,h,0);break;
                case 180:matrix=new com.tom_roush.pdfbox.util.Matrix(-1,0,0,-1,w,h);break;
                case 270:matrix=new com.tom_roush.pdfbox.util.Matrix(0,-1,1,0,0,w);break;
                default:matrix=new com.tom_roush.pdfbox.util.Matrix();
            }
            appearance.setMatrix(matrix.createAffineTransform());
            SignatureAppearance.attach(document,signaturePage,signature,appearance,placement.rectangle(signaturePage));
        }
        else if(visible)SignatureAppearance.attach(document,signaturePage,signature,certificate);
        external=document.saveIncrementalForExternalSigning(output);
        if(output.size()>maxOutputBytes)throw new ValidationFailure("El resultado firmado supera el máximo de esta solicitud.");
        try(InputStream content=external.getContent()){signedContent=read(content,maxOutputBytes);}
        attributes=attributes(certificate,MessageDigest.getInstance("SHA-256").digest(signedContent));
        return attributes.getEncoded(ASN1Encoding.DER);
    }

    static int inspect(byte[] input) throws Exception {return inspect(input,10*1024*1024);}
    static int inspect(byte[] input,int limit) throws Exception {
        if(input.length==0 || input.length>limit)throw new ValidationFailure("El PDF está vacío o supera el máximo de esta firma.");
        try(PDDocument pdf=PDDocument.load(input)){validateDocument(pdf,input);return pdf.getNumberOfPages();}
    }

    static void validateDocument(PDDocument pdf,byte[] bytes) throws Exception {
        if(pdf.isEncrypted() || pdf.getNumberOfPages()==0)throw new ValidationFailure("El PDF está cifrado o no tiene páginas. Selecciona una copia sin contraseña.");
        com.tom_roush.pdfbox.cos.COSDictionary permissions=pdf.getDocumentCatalog().getCOSObject()
            .getCOSDictionary(com.tom_roush.pdfbox.cos.COSName.PERMS);
        if(permissions!=null && permissions.containsKey(com.tom_roush.pdfbox.cos.COSName.DOCMDP))
            throw new ValidationFailure("El PDF tiene restricciones de certificación. No se añadirá una firma.");
        for(com.tom_roush.pdfbox.pdmodel.interactive.form.PDSignatureField field:pdf.getSignatureFields())
            if(field.getCOSObject().containsKey(com.tom_roush.pdfbox.cos.COSName.getPDFName("Lock")))
                throw new ValidationFailure("El PDF tiene campos bloqueados. No se añadirá una firma.");
        int lastEnd=0;
        for(PDSignature sig:pdf.getSignatureDictionaries()) {
            int[] range=sig.getByteRange();
            if(range==null || range.length!=4 || range[0]!=0 || range[1]<0 || range[2]<=range[1]
                || range[3]<0 || (long)range[2]+range[3]>bytes.length)
                throw new IllegalArgumentException("Rangos de firma inválidos");
            try{verify(sig.getSignedContent(bytes),sig.getContents(bytes));}
            catch(Exception error){throw new ValidationFailure("Una firma previa no verifica. No se modificará ese PDF.");}
            lastEnd=Math.max(lastEnd,range[2]+range[3]);
        }
        if(lastEnd!=0 && lastEnd!=bytes.length)throw new ValidationFailure("El PDF tiene cambios posteriores a su última firma. Revisa el archivo antes de continuar.");
    }

    static ASN1Set attributes(X509Certificate certificate,byte[] digest) throws Exception {
        if(digest.length!=32)throw new IllegalArgumentException("SHA-256 requerido");
        ASN1EncodableVector values=new ASN1EncodableVector();
        values.add(new Attribute(CMSAttributes.contentType,new DERSet(CMSObjectIdentifiers.data)));
        values.add(new Attribute(CMSAttributes.messageDigest,new DERSet(new DEROctetString(digest))));
        values.add(new Attribute(PKCSObjectIdentifiers.id_aa_signingCertificateV2,new DERSet(
            new SigningCertificateV2(new ESSCertIDv2(MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded()))))));
        return new DERSet(values);
    }

    static byte[] cms(X509Certificate certificate,ASN1Set attributes,byte[] signature) throws Exception {
        X509CertificateHolder holder=new X509CertificateHolder(certificate.getEncoded());
        AlgorithmIdentifier sha256=new AlgorithmIdentifier(NISTObjectIdentifiers.id_sha256);
        SignerInfo signer=new SignerInfo(new SignerIdentifier(new IssuerAndSerialNumber(holder.getIssuer(),holder.getSerialNumber())),
            sha256,attributes,new AlgorithmIdentifier(PKCSObjectIdentifiers.rsaEncryption,DERNull.INSTANCE),new DEROctetString(signature),null);
        SignedData data=new SignedData(new DERSet(sha256),new ContentInfo(CMSObjectIdentifiers.data,null),
            new DERSet(holder.toASN1Structure()),null,new DERSet(signer));
        return new ContentInfo(CMSObjectIdentifiers.signedData,data).getEncoded(ASN1Encoding.DER);
    }

    static void verify(byte[] content,byte[] encoded) throws Exception {
        // /Contents tiene relleno cero reservado por PDFBox después del objeto DER.
        byte[] der;
        try(ASN1InputStream stream=new ASN1InputStream(encoded)){der=stream.readObject().getEncoded(ASN1Encoding.DER);}
        CMSSignedData data=new CMSSignedData(new CMSProcessableByteArray(content),der);
        if(data.getSignerInfos().size()!=1)throw new IllegalArgumentException("Firmante ausente");
        org.bouncycastle.cms.SignerInformation signer=data.getSignerInfos().getSigners().iterator().next();
        java.util.Collection<X509CertificateHolder> matches=data.getCertificates().getMatches(signer.getSID());
        if(matches.size()!=1 || !signer.verify(new JcaSimpleSignerInfoVerifierBuilder()
            .setProvider(new BouncyCastleProvider()).build(matches.iterator().next())))
            throw new IllegalArgumentException("CMS no válido");
    }

    @Override public String complete(X509Certificate certificate,byte[] signature) throws Exception {
        requireActive();
        byte[] encoded=cms(certificate,attributes,signature);
        verify(signedContent,encoded);
        external.setSignature(encoded);
        byte[] result=output.toByteArray();
        // Reabrir para comprobar ByteRange, contenido firmado y CMS antes de guardar.
        try(PDDocument check=PDDocument.load(result)) {
            validateDocument(check,result);
            if(!MessageDigest.isEqual(input,java.util.Arrays.copyOf(result,input.length)))
                throw new IllegalArgumentException("Revisión previa modificada");
            PDSignature sig=check.getLastSignatureDictionary();
            int[] range=sig.getByteRange();
            if(range.length!=4 || range[0]!=0 || (long)range[2]+range[3]!=result.length)
                throw new IllegalArgumentException("ByteRange inválido");
            byte[] bytes=sig.getSignedContent(result);
            if(!MessageDigest.isEqual(signedContent,bytes))throw new IllegalArgumentException("Contenido modificado");
            verify(bytes,sig.getContents(result));
        }
        File temporary=new File(target.getParentFile(),target.getName()+".tmp");
        try {
            try(FileOutputStream stream=new FileOutputStream(temporary)){stream.write(result);stream.getFD().sync();}
            requireActive();
            java.nio.file.Files.move(temporary.toPath(),target.toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        } finally {temporary.delete();}
        return "PDF firmado · RSA / SHA-256\n"+target.getName()+"\nFirma CMS e integridad verificadas.\nConfianza y revocación: comprobar en Firma Perú.";
    }

    @Override public void close() throws Exception {
        try {if(document!=null)document.close();} finally {if(options!=null)options.close();}
    }
}
