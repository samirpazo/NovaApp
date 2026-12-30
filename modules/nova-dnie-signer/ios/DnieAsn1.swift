import Foundation
import Security

// MARK: - Strict DER ASN.1 Reader & Writer

struct Asn1Node {
  let tag: UInt8
  let value: Data
  let raw: Data

  func children() throws -> [Asn1Node] {
    var list: [Asn1Node] = []
    var offset = 0
    while offset < value.count {
      let (node, next) = try Asn1.parseOne(value, offset: offset)
      list.append(node)
      offset = next
    }
    return list
  }
}

enum Asn1 {
  static func parse(_ data: Data) throws -> Asn1Node {
    let (node, next) = try parseOne(data, offset: 0)
    guard next == data.count else {
      throw NSError(domain: "NovaDnieSigner", code: 301, userInfo: [NSLocalizedDescriptionKey: "Datos adicionales al final del objeto DER."])
    }
    return node
  }

  static func parseOne(_ data: Data, offset: Int) throws -> (Asn1Node, Int) {
    guard offset + 2 <= data.count else {
      throw NSError(domain: "NovaDnieSigner", code: 302, userInfo: [NSLocalizedDescriptionKey: "Objeto DER truncado."])
    }
    let start = offset
    let tag = data[offset]
    var cursor = offset + 1
    let lenByte = data[cursor]
    cursor += 1
    let length: Int
    if (lenByte & 0x80) == 0 {
      length = Int(lenByte)
    } else {
      let count = Int(lenByte & 0x7F)
      guard count > 0, count <= 3, cursor + count <= data.count else {
        throw NSError(domain: "NovaDnieSigner", code: 303, userInfo: [NSLocalizedDescriptionKey: "Longitud DER no válida."])
      }
      var n = 0
      for i in 0..<count {
        n = (n << 8) | Int(data[cursor + i])
      }
      cursor += count
      length = n
    }
    guard cursor + length <= data.count else {
      throw NSError(domain: "NovaDnieSigner", code: 304, userInfo: [NSLocalizedDescriptionKey: "Contenido DER incompleto."])
    }
    let value = data.subdata(in: cursor..<(cursor + length))
    let raw = data.subdata(in: start..<(cursor + length))
    return (Asn1Node(tag: tag, value: value, raw: raw), cursor + length)
  }

  static func expectedDerTotalLength(_ data: Data) -> Int? {
    guard data.count >= 2 else { return nil }
    let first = data[1]
    if (first & 0x80) == 0 {
      return 2 + Int(first)
    }
    let count = Int(first & 0x7F)
    guard count > 0, count <= 2, data.count >= 2 + count else { return nil }
    var len = 0
    for i in 0..<count { len = (len << 8) | Int(data[2 + i]) }
    return 2 + count + len
  }

  static func decodeOid(_ bytes: Data) -> String {
    guard !bytes.isEmpty else { return "" }
    let first = Int(bytes[0])
    var parts = [String(first / 40), String(first % 40)]
    var value = 0
    for i in 1..<bytes.count {
      let b = Int(bytes[i])
      value = (value << 7) | (b & 0x7F)
      if (b & 0x80) == 0 {
        parts.append(String(value))
        value = 0
      }
    }
    return parts.joined(separator: ".")
  }

  static func encodeOid(_ oid: String) -> Data {
    let parts = oid.split(separator: ".").compactMap { Int($0) }
    guard parts.count >= 2 else { return Data() }
    var out = Data([UInt8(parts[0] * 40 + parts[1])])
    for v in parts.dropFirst(2) {
      if v < 128 {
        out.append(UInt8(v))
      } else {
        var stack: [UInt8] = [UInt8(v & 0x7F)]
        var rem = v >> 7
        while rem > 0 {
          stack.append(UInt8((rem & 0x7F) | 0x80))
          rem >>= 7
        }
        out.append(contentsOf: stack.reversed())
      }
    }
    return out
  }

  static func encodeLength(_ length: Int) -> Data {
    if length < 0x80 {
      return Data([UInt8(length)])
    } else if length <= 0xFF {
      return Data([0x81, UInt8(length)])
    } else if length <= 0xFFFF {
      return Data([0x82, UInt8((length >> 8) & 0xFF), UInt8(length & 0xFF)])
    } else {
      return Data([0x83, UInt8((length >> 16) & 0xFF), UInt8((length >> 8) & 0xFF), UInt8(length & 0xFF)])
    }
  }

  static func tlv(_ tag: UInt8, _ value: Data) -> Data {
    var out = Data([tag])
    out.append(encodeLength(value.count))
    out.append(value)
    return out
  }

  static func tlvTwoByte(_ tagHi: UInt8, _ tagLo: UInt8, _ value: Data) -> Data {
    var out = Data([tagHi, tagLo])
    out.append(encodeLength(value.count))
    out.append(value)
    return out
  }

  static func sequence(_ items: [Data]) -> Data {
    var body = Data()
    for item in items { body.append(item) }
    return tlv(0x30, body)
  }

  static func set(_ items: [Data]) -> Data {
    // DER SET requires lexicographical sorting by encoded bytes
    let sorted = items.sorted { $0.lexicographicallyPrecedes($1) }
    var body = Data()
    for item in sorted { body.append(item) }
    return tlv(0x31, body)
  }

  static func oid(_ dotted: String) -> Data {
    tlv(0x06, encodeOid(dotted))
  }

  static func integer(_ value: Int) -> Data {
    if value == 0 { return tlv(0x02, Data([0])) }
    var bytes: [UInt8] = []
    var v = value
    while v > 0 {
      bytes.insert(UInt8(v & 0xFF), at: 0)
      v >>= 8
    }
    if (bytes[0] & 0x80) != 0 { bytes.insert(0x00, at: 0) }
    return tlv(0x02, Data(bytes))
  }

  static func octetString(_ bytes: Data) -> Data {
    tlv(0x04, bytes)
  }

  static let null = Data([0x05, 0x00])
}

// MARK: - CardAccess & X.509 Certificate Metadata

struct PaceProfile {
  let oid: String
  let parameterId: Int
}

struct ParsedX509Cert {
  let der: Data
  let secCertificate: SecCertificate
  let publicKey: SecKey
  let modulusBitLength: Int
  let issuerDer: Data
  let serialNumberDer: Data
  let serialNumberAttribute: String // e.g. "PNOPE-72103034"
  let commonName: String
  let notBefore: Date
  let notAfter: Date
}

enum DnieX509 {
  static let paceOidAes256 = "0.4.0.127.0.7.2.2.4.4.4"

  static func parseCardAccess(_ der: Data) throws -> PaceProfile {
    let root = try Asn1.parse(der)
    guard root.tag == 0x31 else {
      throw NSError(domain: "NovaDnieSigner", code: 310, userInfo: [NSLocalizedDescriptionKey: "CardAccess no es un SET válido."])
    }
    for info in try root.children() where info.tag == 0x30 {
      let fields = try info.children()
      guard fields.count >= 3, fields[0].tag == 0x06, fields[1].tag == 0x02, fields[2].tag == 0x02 else { continue }
      let oid = Asn1.decodeOid(fields[0].value)
      let version = decodeSmallInt(fields[1].value)
      let paramId = decodeSmallInt(fields[2].value)
      if oid == paceOidAes256 && version == 2 {
        return PaceProfile(oid: oid, parameterId: paramId)
      }
    }
    throw NSError(domain: "NovaDnieSigner", code: 311, userInfo: [NSLocalizedDescriptionKey: "Perfil PACE del DNIe no compatible."])
  }

  static func parseCertificate(_ der: Data) throws -> ParsedX509Cert {
    guard let secCert = SecCertificateCreateWithData(nil, der as CFData),
          let pubKey = SecCertificateCopyKey(secCert) else {
      throw NSError(domain: "NovaDnieSigner", code: 320, userInfo: [NSLocalizedDescriptionKey: "Certificado X.509 del DNIe inválido."])
    }
    let attrs = SecKeyCopyAttributes(pubKey) as? [String: Any]
    let keyType = attrs?[kSecAttrKeyType as String] as? String
    let keyBits = attrs?[kSecAttrKeySizeInBits as String] as? Int ?? 0
    guard keyType == (kSecAttrKeyTypeRSA as String), keyBits >= 2048 else {
      throw NSError(domain: "NovaDnieSigner", code: 321, userInfo: [NSLocalizedDescriptionKey: "El certificado no contiene una clave RSA compatible."])
    }

    let root = try Asn1.parse(der)
    let certParts = try root.children()
    guard certParts.count >= 1 else {
      throw NSError(domain: "NovaDnieSigner", code: 322, userInfo: [NSLocalizedDescriptionKey: "Estructura X.509 incompleta."])
    }
    let tbsFields = try certParts[0].children()
    var idx = 0
    if tbsFields[0].tag == 0xA0 { idx = 1 } // optional version [0]
    guard tbsFields.count >= idx + 6 else {
      throw NSError(domain: "NovaDnieSigner", code: 323, userInfo: [NSLocalizedDescriptionKey: "TBSCertificate incompleto."])
    }
    let serialNode = tbsFields[idx]
    let issuerNode = tbsFields[idx + 2]
    let validityNode = tbsFields[idx + 3]
    let subjectNode = tbsFields[idx + 4]

    let validityChildren = try validityNode.children()
    let notBefore = parseAsn1Date(validityChildren[0]) ?? Date.distantFuture
    let notAfter = parseAsn1Date(validityChildren[1]) ?? Date.distantPast

    let now = Date()
    guard now >= notBefore && now <= notAfter else {
      throw NSError(domain: "NovaDnieSigner", code: 324, userInfo: [NSLocalizedDescriptionKey: "El certificado del DNIe está vencido o aún no vigente."])
    }

    let subjectAttrs = try extractNameAttributes(subjectNode)
    let serialAttr = subjectAttrs["2.5.4.5"] ?? ""
    let commonName = subjectAttrs["2.5.4.3"] ?? (SecCertificateCopySubjectSummary(secCert) as String? ?? "Firmante DNIe")

    return ParsedX509Cert(
      der: der,
      secCertificate: secCert,
      publicKey: pubKey,
      modulusBitLength: keyBits,
      issuerDer: issuerNode.raw,
      serialNumberDer: serialNode.raw,
      serialNumberAttribute: serialAttr,
      commonName: commonName,
      notBefore: notBefore,
      notAfter: notAfter
    )
  }

  static func verifyRsaSha256(publicKey: SecKey, message: Data, signature: Data) -> Bool {
    var error: Unmanaged<CFError>?
    return SecKeyVerifySignature(
      publicKey,
      .rsaSignatureMessagePKCS1v15SHA256,
      message as CFData,
      signature as CFData,
      &error
    )
  }

  private static func extractNameAttributes(_ nameNode: Asn1Node) throws -> [String: String] {
    var out: [String: String] = [:]
    for rdn in try nameNode.children() {
      for atv in try rdn.children() where atv.tag == 0x30 {
        let pair = try atv.children()
        if pair.count >= 2, pair[0].tag == 0x06,
           let val = String(data: pair[1].value, encoding: .utf8) ?? String(data: pair[1].value, encoding: .isoLatin1) {
          out[Asn1.decodeOid(pair[0].value)] = val
        }
      }
    }
    return out
  }

  private static func parseAsn1Date(_ node: Asn1Node) -> Date? {
    guard let s = String(data: node.value, encoding: .ascii) else { return nil }
    let fmt = DateFormatter()
    fmt.locale = Locale(identifier: "en_US_POSIX")
    fmt.timeZone = TimeZone(secondsFromGMT: 0)
    if node.tag == 0x17 { // UTCTime YYMMDDHHMMSSZ
      fmt.dateFormat = "yyMMddHHmmss'Z'"
      return fmt.date(from: s)
    } else if node.tag == 0x18 { // GeneralizedTime YYYYMMDDHHMMSSZ
      fmt.dateFormat = "yyyyMMddHHmmss'Z'"
      return fmt.date(from: s)
    }
    return nil
  }

  private static func decodeSmallInt(_ bytes: Data) -> Int {
    var n = 0
    for b in bytes { n = (n << 8) | Int(b) }
    return n
  }
}
