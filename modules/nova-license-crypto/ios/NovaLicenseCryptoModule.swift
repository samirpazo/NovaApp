import ExpoModulesCore
import Foundation
import Security
import CryptoKit

public class NovaLicenseCryptoModule: Module {
  private let spkiPrefix = Data([0x30,0x59,0x30,0x13,0x06,0x07,0x2a,0x86,0x48,0xce,0x3d,0x02,0x01,0x06,0x08,0x2a,0x86,0x48,0xce,0x3d,0x03,0x01,0x07,0x03,0x42,0x00])
  private func invalid(_ message: String) -> NSError { NSError(domain: "NovaLicenseCrypto", code: 1, userInfo: [NSLocalizedDescriptionKey: message]) }
  private func key(_ scope: String) throws -> SecKey {
    guard scope.range(of: "^[a-fA-F0-9]{64}$", options: .regularExpression) != nil else { throw invalid("Invalid key scope") }
    let tag = Data("nova.license.\(scope)".utf8)
    let query: [CFString: Any] = [kSecClass: kSecClassKey, kSecAttrApplicationTag: tag, kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom, kSecReturnRef: true]
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecSuccess { return result as! SecKey }
    guard status == errSecItemNotFound else { throw invalid("Device key unavailable") }
    var attributes: [CFString: Any] = [kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom, kSecAttrKeySizeInBits: 256,
      kSecPrivateKeyAttrs: [kSecAttrIsPermanent: true, kSecAttrApplicationTag: tag, kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]]
    #if !targetEnvironment(simulator)
    attributes[kSecAttrTokenID] = kSecAttrTokenIDSecureEnclave
    #endif
    var error: Unmanaged<CFError>?
    guard let created = SecKeyCreateRandomKey(attributes as CFDictionary, &error) else { throw invalid("Cannot create device signing key") }
    return created
  }
  private func publicBytes(_ pem: String) throws -> Data {
    guard pem.utf8.count <= 8192, pem.hasPrefix("-----BEGIN PUBLIC KEY-----") else { throw invalid("Invalid public key") }
    let encoded = pem.replacingOccurrences(of: "-----BEGIN PUBLIC KEY-----", with: "").replacingOccurrences(of: "-----END PUBLIC KEY-----", with: "").components(separatedBy: .whitespacesAndNewlines).joined()
    guard let data = Data(base64Encoded: encoded), data.count == 91, data.prefix(spkiPrefix.count) == spkiPrefix else { throw invalid("Only P-256 keys are supported") }
    return data
  }
  private func base64Url(_ value: String) throws -> Data {
    guard value.range(of: "^[A-Za-z0-9_-]+$", options: .regularExpression) != nil else { throw invalid("Invalid JWS encoding") }
    let base64 = value.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    guard let data = Data(base64Encoded: base64 + String(repeating: "=", count: (4 - base64.count % 4) % 4)) else { throw invalid("Invalid JWS encoding") }
    return data
  }
  public func definition() -> ModuleDefinition {
    Name("NovaLicenseCrypto")
    AsyncFunction("publicKey") { (scope: String) throws -> String in
      let privateKey = try self.key(scope)
      guard let publicKey = SecKeyCopyPublicKey(privateKey), let raw = SecKeyCopyExternalRepresentation(publicKey, nil) as Data? else { throw self.invalid("Device public key unavailable") }
      let encoded = (self.spkiPrefix + raw).base64EncodedString()
      let lines = stride(from: 0, to: encoded.count, by: 64).map { offset in String(encoded.dropFirst(offset).prefix(64)) }
      return "-----BEGIN PUBLIC KEY-----\n" + lines.joined(separator: "\n") + "\n-----END PUBLIC KEY-----"
    }
    AsyncFunction("fingerprint") { (pem: String) throws -> String in
      SHA256.hash(data: try self.publicBytes(pem)).map { String(format: "%02X", $0) }.joined()
    }
    AsyncFunction("sign") { (scope: String, challenge: String) throws -> String in
      guard !challenge.isEmpty, challenge.utf8.count <= 1024 else { throw self.invalid("Invalid challenge") }
      let privateKey = try self.key(scope)
      guard let signature = SecKeyCreateSignature(privateKey, .ecdsaSignatureMessageX962SHA256, Data(challenge.utf8) as CFData, nil) as Data? else { throw self.invalid("Cannot sign challenge") }
      return try P256.Signing.ECDSASignature(derRepresentation: signature).rawRepresentation.base64EncodedString()
    }
    AsyncFunction("verify") { (document: String, pem: String) throws -> String in
      guard !document.isEmpty, document.utf8.count <= 65536 else { throw self.invalid("Invalid document size") }
      let parts = document.components(separatedBy: ".")
      guard parts.count == 3 else { throw self.invalid("Invalid JWS") }
      let header = try JSONSerialization.jsonObject(with: self.base64Url(parts[0])) as? [String: Any]
      guard header?["alg"] as? String == "ES256" else { throw self.invalid("Invalid signature algorithm") }
      let bytes = try self.publicBytes(pem)
      let attributes: [CFString: Any] = [kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom, kSecAttrKeyClass: kSecAttrKeyClassPublic, kSecAttrKeySizeInBits: 256]
      guard let publicKey = SecKeyCreateWithData(Data(bytes.dropFirst(self.spkiPrefix.count)) as CFData, attributes as CFDictionary, nil) else { throw self.invalid("Invalid public key") }
      let signature = try P256.Signing.ECDSASignature(rawRepresentation: self.base64Url(parts[2])).derRepresentation
      guard SecKeyVerifySignature(publicKey, .ecdsaSignatureMessageX962SHA256, Data((parts[0] + "." + parts[1]).utf8) as CFData, signature as CFData, nil) else { throw self.invalid("Invalid license signature") }
      guard let payload = String(data: try self.base64Url(parts[1]), encoding: .utf8) else { throw self.invalid("Invalid payload") }
      return payload
    }
  }
}
