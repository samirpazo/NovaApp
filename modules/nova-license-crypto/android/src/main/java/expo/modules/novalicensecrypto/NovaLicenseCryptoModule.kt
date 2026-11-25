package expo.modules.novalicensecrypto

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.security.spec.X509EncodedKeySpec

class NovaLicenseCryptoModule : Module() {
  private val spkiPrefix = byteArrayOf(0x30,0x59,0x30,0x13,0x06,0x07,0x2a,0x86.toByte(),0x48,0xce.toByte(),0x3d,0x02,0x01,0x06,0x08,0x2a,0x86.toByte(),0x48,0xce.toByte(),0x3d,0x03,0x01,0x07,0x03,0x42,0x00)
  private fun alias(value: String): String {
    require(value.matches(Regex("[a-fA-F0-9]{64}"))) { "Invalid key scope" }
    return "nova.license.$value"
  }
  private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
  private fun key(value: String): KeyStore.PrivateKeyEntry {
    val name = alias(value)
    var entry = store().getEntry(name, null) as? KeyStore.PrivateKeyEntry
    if (entry == null) {
      KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore").apply {
        initialize(KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
          .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
          .setDigests(KeyProperties.DIGEST_SHA256).build())
        generateKeyPair()
      }
      entry = store().getEntry(name, null) as KeyStore.PrivateKeyEntry
    }
    return entry
  }
  private fun publicBytes(pem: String): ByteArray {
    require(pem.length <= 8192 && pem.startsWith("-----BEGIN PUBLIC KEY-----")) { "Invalid public key" }
    val bytes = Base64.decode(pem.replace("-----BEGIN PUBLIC KEY-----", "").replace("-----END PUBLIC KEY-----", "").replace(Regex("\\s"), ""), Base64.DEFAULT)
    require(bytes.size == 91 && bytes.take(spkiPrefix.size).toByteArray().contentEquals(spkiPrefix)) { "Only P-256 keys are supported" }
    return bytes
  }
  private fun toRaw(der: ByteArray): ByteArray {
    require(der.size in 8..72 && der[0] == 0x30.toByte() && der[2] == 0x02.toByte())
    val rLength = der[3].toInt() and 255
    val sIndex = 4 + rLength
    require(sIndex + 2 < der.size && der[sIndex] == 0x02.toByte())
    val sLength = der[sIndex + 1].toInt() and 255
    require(sIndex + 2 + sLength == der.size)
    fun integer(start: Int, length: Int): ByteArray {
      val bytes = der.copyOfRange(start, start + length).dropWhile { it == 0.toByte() }.toByteArray()
      require(bytes.size <= 32)
      return ByteArray(32 - bytes.size) + bytes
    }
    return integer(4, rLength) + integer(sIndex + 2, sLength)
  }
  private fun toDer(raw: ByteArray): ByteArray {
    require(raw.size == 64)
    fun integer(bytes: ByteArray): ByteArray {
      var part = bytes.dropWhile { it == 0.toByte() }.toByteArray()
      if (part.isEmpty()) part = byteArrayOf(0)
      if (part[0].toInt() and 128 != 0) part = byteArrayOf(0) + part
      return byteArrayOf(2, part.size.toByte()) + part
    }
    val content = integer(raw.copyOfRange(0,32)) + integer(raw.copyOfRange(32,64))
    return byteArrayOf(0x30, content.size.toByte()) + content
  }
  override fun definition() = ModuleDefinition {
    Name("NovaLicenseCrypto")
    AsyncFunction("publicKey") { scope: String ->
      val encoded = Base64.encodeToString(key(scope).certificate.publicKey.encoded, Base64.NO_WRAP)
      "-----BEGIN PUBLIC KEY-----\n" + encoded.chunked(64).joinToString("\n") + "\n-----END PUBLIC KEY-----"
    }
    AsyncFunction("fingerprint") { pem: String ->
      MessageDigest.getInstance("SHA-256").digest(publicBytes(pem)).joinToString("") { "%02X".format(it.toInt() and 255) }
    }
    AsyncFunction("sign") { scope: String, challenge: String ->
      require(challenge.length in 1..1024)
      val signer = Signature.getInstance("SHA256withECDSA")
      signer.initSign(key(scope).privateKey)
      signer.update(challenge.toByteArray(StandardCharsets.UTF_8))
      Base64.encodeToString(toRaw(signer.sign()), Base64.NO_WRAP)
    }
    AsyncFunction("verify") { document: String, pem: String ->
      require(document.length in 1..65536)
      val parts = document.split('.')
      require(parts.size == 3 && parts.all { it.matches(Regex("[A-Za-z0-9_-]+")) })
      fun decode(value: String) = Base64.decode(value, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
      require(JSONObject(String(decode(parts[0]), StandardCharsets.UTF_8)).getString("alg") == "ES256")
      val verifier = Signature.getInstance("SHA256withECDSA")
      verifier.initVerify(KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(publicBytes(pem))))
      verifier.update((parts[0] + "." + parts[1]).toByteArray(StandardCharsets.US_ASCII))
      require(verifier.verify(toDer(decode(parts[2])))) { "Invalid license signature" }
      String(decode(parts[1]), StandardCharsets.UTF_8)
    }
  }
}
