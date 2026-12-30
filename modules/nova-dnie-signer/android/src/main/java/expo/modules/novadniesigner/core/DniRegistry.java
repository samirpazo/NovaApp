package expo.modules.novadniesigner.core;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;

/** Registro local cifrado; la clave no sale de Android Keystore. */
final class DniRegistry {
    private final Context context;
    DniRegistry(Context context){this.context=context;}
    private javax.crypto.SecretKey key() throws Exception {
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
        if(!store.containsAlias("novasign-dni")){
            KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder("novasign-dni",KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());generator.generateKey();
        }
        return (javax.crypto.SecretKey)store.getKey("novasign-dni",null);
    }
    JSONArray load() throws Exception {
        String stored=context.getSharedPreferences("dni-registry",0).getString("records",null);
        if(stored==null)return new JSONArray();
        byte[] bytes=Base64.decode(stored,Base64.NO_WRAP);
        if(bytes.length<29)throw new IllegalStateException("Registro incompleto");
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,bytes,0,12));
        JSONArray records=new JSONArray(new String(cipher.doFinal(bytes,12,bytes.length-12),java.nio.charset.StandardCharsets.UTF_8));
        for(int i=0;i<records.length();i++){
            org.json.JSONObject record=records.getJSONObject(i);
            if(!record.getString("dni").matches("[0-9]{8}") || !record.getString("can").matches("[0-9]{6}"))throw new IllegalStateException("Registro inválido");
        }
        return records;
    }
    void save(JSONArray records) throws Exception {
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key());
        byte[] encrypted=cipher.doFinal(records.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
        byte[] bytes=new byte[12+encrypted.length];System.arraycopy(cipher.getIV(),0,bytes,0,12);System.arraycopy(encrypted,0,bytes,12,encrypted.length);
        if(!context.getSharedPreferences("dni-registry",0).edit().putString("records",Base64.encodeToString(bytes,Base64.NO_WRAP)).commit())throw new java.io.IOException("No se pudo guardar");
    }
}
