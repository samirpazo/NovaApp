package expo.modules.novadniesigner.core;

import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;
import com.tom_roush.pdfbox.cos.COSName;
import com.tom_roush.pdfbox.multipdf.LayerUtility;
import com.tom_roush.pdfbox.pdmodel.*;
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle;
import com.tom_roush.pdfbox.pdmodel.font.PDType0Font;
import com.tom_roush.pdfbox.pdmodel.font.PDFont;
import com.tom_roush.pdfbox.pdmodel.graphics.form.PDFormXObject;
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.*;
import com.tom_roush.pdfbox.pdmodel.interactive.digitalsignature.PDSignature;
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDSignatureField;
import com.tom_roush.pdfbox.util.Matrix;
import java.io.InputStream;
import java.security.cert.X509Certificate;
import java.util.Calendar;
import java.util.Locale;
import org.bouncycastle.asn1.x500.X500Name;
import org.bouncycastle.asn1.x500.style.BCStyle;
import org.bouncycastle.asn1.x500.style.IETFUtils;

/** Apariencia vinculada al campo de firma; no afirma acreditación de la aplicación. */
final class SignatureAppearance {
    private static final int[] INK={18,35,56},MUTED={88,102,118};

    static String name(X509Certificate certificate) {
        X500Name subject=X500Name.getInstance(certificate.getSubjectX500Principal().getEncoded());
        String given=value(subject,BCStyle.GIVENNAME),surname=value(subject,BCStyle.SURNAME);
        String result=(given+" "+surname).trim();
        if(result.isEmpty())result=value(subject,BCStyle.CN);
        return result.isEmpty()?"Firmante identificado en el certificado":result;
    }

    private static String value(X500Name name,org.bouncycastle.asn1.ASN1ObjectIdentifier oid) {
        org.bouncycastle.asn1.x500.RDN[] entries=name.getRDNs(oid);
        return entries.length==0 ? "" : IETFUtils.valueToString(entries[0].getFirst().getValue()).replaceAll("\\p{Cntrl}"," ");
    }

    static PDPage page(PDDocument document,byte[] original) throws Exception {
        PDPage page=new PDPage(PDRectangle.LETTER);document.addPage(page);
        document.getPages().getCOSObject().setNeedToBeUpdated(true);
        document.getDocumentCatalog().getCOSObject().setNeedToBeUpdated(true);
        PDFont font=font(document);
        try(PDPageContentStream stream=new PDPageContentStream(document,page)) {
            rect(stream,46,720,28,4,119,17,54);
            text(stream,font,8,452,691,"FIRMA DIGITAL",MUTED);
            text(stream,font,27,46,631,"Página de firmas",INK);
            text(stream,font,10,46,604,"Firma vinculada al documento y a sus páginas precedentes.",MUTED);
            text(stream,font,9,46,375,"DOCUMENTO DE ENTRADA · SHA-256",INK);
            String hash=hex(java.security.MessageDigest.getInstance("SHA-256").digest(original));
            text(stream,font,9,46,354,hash.substring(0,32),MUTED);
            text(stream,font,9,46,340,hash.substring(32),MUTED);
            rect(stream,46,90,520,0.6f,218,224,231);
            text(stream,font,8,46,70,"Verifica la firma digital en el PDF original, no en una impresión o captura.",MUTED);
            text(stream,font,8,46,55,"La representación visible forma parte del contenido firmado.",MUTED);
        }
        return page;
    }

    static void attach(PDDocument document,PDPage page,PDSignature signature,X509Certificate certificate) throws Exception {
        X500Name subject=X500Name.getInstance(certificate.getSubjectX500Principal().getEncoded());
        String serial=value(subject,BCStyle.SERIALNUMBER);
        java.util.regex.Matcher dni=java.util.regex.Pattern.compile("PNOPE-([0-9]{8})").matcher(serial);
        String id=dni.matches()?"DNI  "+dni.group(1):"Identidad según certificado digital";
        PDAppearanceStream appearance=create(document,name(certificate),id,signature.getSignDate());
        attach(document,page,signature,appearance,new PDRectangle(46,578-appearance.getBBox().getHeight(),appearance.getBBox().getWidth(),appearance.getBBox().getHeight()));
    }

    static PDAppearanceStream create(PDDocument document,X509Certificate certificate,Calendar date) throws Exception {
        X500Name subject=X500Name.getInstance(certificate.getSubjectX500Principal().getEncoded());
        java.util.regex.Matcher dni=java.util.regex.Pattern.compile("PNOPE-([0-9]{8})").matcher(value(subject,BCStyle.SERIALNUMBER));
        return create(document,name(certificate),dni.matches()?"DNI  "+dni.group(1):"Identidad según certificado digital",date);
    }

    static void attach(PDDocument document,PDPage page,PDSignature signature,PDAppearanceStream appearance,PDRectangle rectangle) throws Exception {
        for(PDSignatureField field:document.getSignatureFields()) {
            if(field.getSignature()!=null && field.getSignature().getCOSObject()==signature.getCOSObject()) {
                PDAnnotationWidget widget=field.getWidgets().get(0);
                widget.setRectangle(rectangle);widget.setPage(page);widget.setPrinted(true);
                PDAppearanceDictionary dictionary=new PDAppearanceDictionary();dictionary.setNormalAppearance(appearance);
                widget.setAppearance(dictionary);widget.getCOSObject().setNeedToBeUpdated(true);
                boolean attached=false;
                for(PDAnnotation annotation:page.getAnnotations())
                    if(annotation.getCOSObject()==widget.getCOSObject())attached=true;
                if(!attached)page.getAnnotations().add(widget);
                field.getCOSObject().setNeedToBeUpdated(true);page.getCOSObject().setNeedToBeUpdated(true);
                return;
            }
        }
        throw new IllegalStateException("Campo de firma ausente");
    }

    static PDAppearanceStream create(PDDocument document,String identity,String id,Calendar date) throws Exception {
        PDFont font=font(document);
        PDAppearanceStream appearance=new PDAppearanceStream(document);
        appearance.setResources(new PDResources());
        java.text.SimpleDateFormat format=new java.text.SimpleDateFormat("dd/MM/yyyy  HH:mm:ss",Locale.ROOT);
        format.setTimeZone(java.util.TimeZone.getTimeZone("America/Lima"));
        String dateText="Fecha del equipo · "+format.format(date.getTime())+" PET";
        String footer="Firma digital en el marco de la Ley N.º 27269 y su Reglamento.";
        String title="DOCUMENTO FIRMADO DIGITALMENTE";
        String[] lines=wrap(font,identity,12,427);
        float nameWidth=0;
        for(String line:lines)nameWidth=Math.max(nameWidth,font.getStringWidth(line)*12/1000);
        float width=Math.max(font.getStringWidth(title)*8.5f/1000+16,
            85+Math.max(nameWidth,Math.max(font.getStringWidth(id)*8.5f/1000,
                Math.max(font.getStringWidth(dateText)*8/1000,font.getStringWidth(footer)*7/1000)))+8);
        float bodyHeight=80+(lines.length-1)*14,height=bodyHeight+20;
        appearance.setBBox(new PDRectangle(width,height));
        try(PDPageContentStream stream=new PDPageContentStream(document,appearance)) {
            rect(stream,0,0,width,height,247,249,252);
            rect(stream,0,bodyHeight,width,20,18,35,56);
            rect(stream,0,bodyHeight,4,20,119,17,54);
            text(stream,font,8.5f,8,bodyHeight+7,title,new int[]{255,255,255});
            try(InputStream resource=PDFBoxResourceLoader.getStream("sello-peru.pdf");PDDocument seal=PDDocument.load(resource)) {
                PDFormXObject form=new LayerUtility(document).importPageAsForm(seal,0);
                float scale=Math.min(60/form.getBBox().getWidth(),64/form.getBBox().getHeight());
                float sealWidth=form.getBBox().getWidth()*scale,sealHeight=form.getBBox().getHeight()*scale;
                float sealX=(76-sealWidth)/2,sealY=3+(bodyHeight-3-sealHeight)/2;
                stream.saveGraphicsState();stream.transform(new Matrix(scale,0,0,scale,
                    sealX-form.getBBox().getLowerLeftX()*scale,sealY-form.getBBox().getLowerLeftY()*scale));
                stream.drawForm(form);stream.restoreGraphicsState();
            }
            rect(stream,76,8,0.7f,bodyHeight-16,217,224,232);
            text(stream,font,7,85,bodyHeight-11,"FIRMADO POR",MUTED);
            for(int i=0;i<lines.length;i++)text(stream,font,12,85,bodyHeight-26-i*14,lines[i],INK);
            text(stream,font,8.5f,85,40,id,INK);
            text(stream,font,8,85,26,dateText,new int[]{119,17,54});
            text(stream,font,7,85,12,footer,MUTED);
            rect(stream,0,0,width,3,119,17,54);
        }
        return appearance;
    }

    private static PDFont font(PDDocument document) throws Exception {
        try(InputStream resource=PDFBoxResourceLoader.getStream("com/tom_roush/pdfbox/resources/ttf/LiberationSans-Regular.ttf")) {
            // Los recursos del appearance se escriben incrementalmente: incrustar la fuente completa.
            return PDType0Font.load(document,resource,false);
        }
    }
    private static String[] wrap(PDFont font,String value,float size,float width) throws Exception {
        if(font.getStringWidth(value)/1000*size<=width)return new String[]{value};
        int split=value.length()/2;
        while(split>0 && value.charAt(split)!=' ')split--;
        if(split==0)throw new IllegalArgumentException("Nombre demasiado largo");
        String first=value.substring(0,split),second=value.substring(split+1);
        if(font.getStringWidth(first)/1000*size>width || font.getStringWidth(second)/1000*size>width)
            throw new IllegalArgumentException("Nombre demasiado largo");
        return new String[]{first,second};
    }
    private static void text(PDPageContentStream stream,PDFont font,float size,float x,float y,String value,int[] color)throws Exception {
        stream.setNonStrokingColor(color[0],color[1],color[2]);stream.beginText();stream.setFont(font,size);
        stream.newLineAtOffset(x,y);stream.showText(value);stream.endText();
    }
    private static void rect(PDPageContentStream stream,float x,float y,float w,float h,int r,int g,int b)throws Exception {
        stream.setNonStrokingColor(r,g,b);stream.addRect(x,y,w,h);stream.fill();
    }
    private static String hex(byte[] bytes){StringBuilder result=new StringBuilder();for(byte b:bytes)result.append(String.format(Locale.ROOT,"%02x",b&255));return result.toString();}
}
