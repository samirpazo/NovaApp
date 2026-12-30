package expo.modules.novadniesigner.core;

import com.tom_roush.pdfbox.pdmodel.PDPage;
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle;

/** Coordenadas relativas al CropBox: origen superior izquierdo, antes de firmar. */
final class PdfPlacement {
    final int page;
    final float x,y,width,height;
    final byte[] certificateHash;
    final int angle;
    PdfPlacement(int page,float x,float y,float width,float height,byte[] certificateHash) {this(page,x,y,width,height,certificateHash,0);}
    PdfPlacement(int page,float x,float y,float width,float height,byte[] certificateHash,int angle) {
        if(page<0 || !Float.isFinite(x) || !Float.isFinite(y) || !Float.isFinite(width) || !Float.isFinite(height)
            || x<0 || y<0 || width<=0 || height<=0 || x+width>1.00001f || y+height>1.00001f)
            throw new IllegalArgumentException("Posición fuera de página");
        if(angle!=0 && angle!=90 && angle!=180 && angle!=270)throw new IllegalArgumentException("Giro inválido");
        this.angle=angle;
        this.page=page;this.x=x;this.y=y;this.width=width;this.height=height;
        this.certificateHash=certificateHash.clone();
    }
    PdfPlacement resized(float factor) {
        if(!Float.isFinite(factor) || factor<=0)throw new IllegalArgumentException("Tamaño inválido");
        factor=Math.min(factor,Math.min(1/width,1/height));
        float newWidth=width*factor,newHeight=height*factor;
        float newX=Math.max(0,Math.min(1-newWidth,x+(width-newWidth)/2));
        float newY=Math.max(0,Math.min(1-newHeight,y+(height-newHeight)/2));
        return new PdfPlacement(page,newX,newY,newWidth,newHeight,certificateHash,angle);
    }
    PdfPlacement rotated(float pageWidth,float pageHeight) {
        float w=height*pageHeight/pageWidth,h=width*pageWidth/pageHeight;
        float scale=Math.min(1,Math.min(1/w,1/h));w*=scale;h*=scale;
        return new PdfPlacement(page,Math.max(0,Math.min(1-w,x+(width-w)/2)),
            Math.max(0,Math.min(1-h,y+(height-h)/2)),w,h,certificateHash,(angle+90)%360);
    }
    static int rotation(PDPage page) {return Math.floorMod(page.getRotation(),360);}
    static boolean sideways(PDPage page) {return rotation(page)==90 || rotation(page)==270;}
    PDRectangle rectangle(PDPage page) {
        PDRectangle crop=page.getCropBox();float w=crop.getWidth(),h=crop.getHeight();
        float left,bottom,rw,rh;
        switch(rotation(page)) {
            case 0:left=x*w;bottom=(1-y-height)*h;rw=width*w;rh=height*h;break;
            case 90:left=y*w;bottom=x*h;rw=height*w;rh=width*h;break;
            case 180:left=(1-x-width)*w;bottom=y*h;rw=width*w;rh=height*h;break;
            case 270:left=(1-y-height)*w;bottom=(1-x-width)*h;rw=height*w;rh=width*h;break;
            default:throw new IllegalArgumentException("Rotación de página no válida");
        }
        return new PDRectangle(crop.getLowerLeftX()+left,crop.getLowerLeftY()+bottom,rw,rh);
    }
}
