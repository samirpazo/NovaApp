import Foundation

// MARK: - APDU Transport Abstraction (CoreNFC in prod, Mock in tests)

protocol DnieApduTransport {
  func transmit(_ command: Data) async throws -> Data
}

// MARK: - Secure Messaging Wrapper (ICAO 9303 AES-256-CBC + AES-256-CMAC 8-byte MAC)

final class DnieSecureMessaging {
  private let kEnc: Data
  private let kMac: Data
  private var ssc: [UInt8] = Array(repeating: 0, count: 16)

  init(kEnc: Data, kMac: Data) {
    self.kEnc = kEnc
    self.kMac = kMac
  }

  private func incrementSSC() {
    for i in stride(from: 15, through: 0, by: -1) {
      ssc[i] &+= 1
      if ssc[i] != 0 { break }
    }
  }

  private func ivForCurrentSSC() throws -> Data {
    try DnieCrypto.aesEncryptBlock(key: kEnc, block: Data(ssc))
  }

  func transmit(_ transport: DnieApduTransport, plainApdu: Data) async throws -> Data {
    guard plainApdu.count >= 4 else {
      throw NSError(domain: "NovaDnieSigner", code: 401, userInfo: [NSLocalizedDescriptionKey: "APDU demasiado corto."])
    }

    // Parse short APDU: CLA INS P1 P2 [Lc Data] [Le]
    let cla = plainApdu[0] | 0x0C
    let ins = plainApdu[1]
    let p1 = plainApdu[2]
    let p2 = plainApdu[3]
    var cmdData = Data()
    var le: UInt8? = nil

    if plainApdu.count == 5 {
      le = plainApdu[4]
    } else if plainApdu.count > 5 {
      let lc = Int(plainApdu[4])
      let dataEnd = 5 + lc
      if dataEnd <= plainApdu.count {
        cmdData = plainApdu.subdata(in: 5..<dataEnd)
        if dataEnd < plainApdu.count {
          le = plainApdu[dataEnd]
        }
      }
    }

    incrementSSC()
    let iv = try ivForCurrentSSC()

    var do87 = Data()
    if !cmdData.isEmpty {
      let padded = DnieCrypto.padIso7816(cmdData)
      let encrypted = try DnieCrypto.aesCbc(encrypt: true, key: kEnc, iv: iv, data: padded)
      var payload = Data([0x01])
      payload.append(encrypted)
      do87 = Asn1.tlv(0x87, payload)
    }

    var do97 = Data()
    if let leVal = le {
      do97 = Asn1.tlv(0x97, Data([leVal]))
    }

    // MAC input: SSC || pad(CLA' INS P1 P2) || pad(DO87 || DO97)
    var macInput = Data(ssc)
    macInput.append(DnieCrypto.padIso7816(Data([cla, ins, p1, p2])))
    var doBody = Data()
    doBody.append(do87)
    doBody.append(do97)
    if !doBody.isEmpty {
      macInput.append(DnieCrypto.padIso7816(doBody))
    }

    let macFull = try DnieCrypto.aesCmac(key: kMac, message: macInput)
    let do8e = Asn1.tlv(0x8E, macFull.prefix(8))

    var smData = Data()
    smData.append(do87)
    smData.append(do97)
    smData.append(do8e)

    var wrapped = Data([cla, ins, p1, p2])
    if smData.count <= 255 {
      wrapped.append(UInt8(smData.count))
      wrapped.append(smData)
      wrapped.append(0x00) // Le = 256
    } else {
      wrapped.append(0x00)
      wrapped.append(UInt8((smData.count >> 8) & 0xFF))
      wrapped.append(UInt8(smData.count & 0xFF))
      wrapped.append(smData)
      wrapped.append(0x00)
      wrapped.append(0x00)
    }

    let rawResp = try await receiveComplete(transport, command: wrapped)
    guard rawResp.count >= 2 else {
      throw NSError(domain: "NovaDnieSigner", code: 402, userInfo: [NSLocalizedDescriptionKey: "Respuesta SM incompleta."])
    }
    let outerSw1 = rawResp[rawResp.count - 2]
    let outerSw2 = rawResp[rawResp.count - 1]
    let respBody = rawResp.prefix(rawResp.count - 2)

    if respBody.isEmpty {
      incrementSSC()
      return Data([outerSw1, outerSw2])
    }

    // Parse response DOs: optional DO87, mandatory DO99, mandatory DO8E
    var cursor = 0
    var respDo87: Data? = nil
    var respDo87Payload: Data? = nil
    var respDo99: Data? = nil
    var respSw = Data([outerSw1, outerSw2])
    var respMac: Data? = nil

    while cursor < respBody.count {
      let (node, next) = try Asn1.parseOne(respBody, offset: cursor)
      cursor = next
      switch node.tag {
      case 0x87:
        respDo87 = node.raw
        respDo87Payload = node.value
      case 0x99:
        respDo99 = node.raw
        if node.value.count == 2 { respSw = node.value }
      case 0x8E:
        respMac = node.value
      default:
        break
      }
    }

    guard let macReceived = respMac, macReceived.count == 8, let do99Raw = respDo99 else {
      throw NSError(domain: "NovaDnieSigner", code: 403, userInfo: [NSLocalizedDescriptionKey: "MAC de canal seguro ausente en respuesta del DNIe."])
    }

    incrementSSC()
    var respMacInput = Data(ssc)
    var toMac = Data()
    if let r87 = respDo87 { toMac.append(r87) }
    toMac.append(do99Raw)
    respMacInput.append(DnieCrypto.padIso7816(toMac))

    let expectedMac = try DnieCrypto.aesCmac(key: kMac, message: respMacInput).prefix(8)
    guard expectedMac == macReceived else {
      throw NSError(domain: "NovaDnieSigner", code: 404, userInfo: [NSLocalizedDescriptionKey: "Verificación MAC del canal seguro falló."])
    }

    var plainData = Data()
    if let payload = respDo87Payload, payload.count > 1, payload[0] == 0x01 {
      let cipher = payload.dropFirst()
      let decIv = try ivForCurrentSSC()
      let decrypted = try DnieCrypto.aesCbc(encrypt: false, key: kEnc, iv: decIv, data: Data(cipher))
      plainData = try DnieCrypto.unpadIso7816(decrypted)
    }
    plainData.append(respSw)
    return plainData
  }

  private func receiveComplete(_ transport: DnieApduTransport, command: Data) async throws -> Data {
    var collected = Data()
    var response = try await transport.transmit(command)
    for _ in 0..<12 {
      guard response.count >= 2 else {
        throw NSError(domain: "NovaDnieSigner", code: 405, userInfo: [NSLocalizedDescriptionKey: "Respuesta APDU incompleta."])
      }
      let dataLen = response.count - 2
      collected.append(response.prefix(dataLen))
      let sw1 = response[dataLen]
      let sw2 = response[dataLen + 1]
      if sw1 != 0x61 {
        collected.append(sw1)
        collected.append(sw2)
        return collected
      }
      response = try await transport.transmit(Data([0x00, 0xC0, 0x00, 0x00, sw2]))
    }
    throw NSError(domain: "NovaDnieSigner", code: 406, userInfo: [NSLocalizedDescriptionKey: "Demasiados fragmentos GET RESPONSE."])
  }
}

// MARK: - Peruvian DNIe 3.0 PACE-CAN + Signing Engine

enum DniePaceEngine {
  private static let iasAid = Data([
    0xA0, 0x00, 0x00, 0x00, 0x77, 0x03, 0x0C, 0x60,
    0x00, 0x00, 0x00, 0xFE, 0x00, 0x00, 0x05, 0x00,
  ])
  private static let pkiAid = Data([
    0xE8, 0x28, 0xBD, 0x08, 0x0F, 0xD2, 0x50,
    0x47, 0x65, 0x6E, 0x65, 0x72, 0x69, 0x63,
  ])

  static func statusWord(_ response: Data) -> UInt16 {
    guard response.count >= 2 else { return 0xFFFF }
    return (UInt16(response[response.count - 2]) << 8) | UInt16(response[response.count - 1])
  }

  static func signPdf(
    transport: DnieApduTransport,
    inputPdf: Data,
    outputPath: URL,
    expectedDni: String,
    placement: PdfSignaturePlacement,
    maxInputBytes: Int,
    maxOutputBytes: Int,
    can: String,
    pin: String,
    onStage: @escaping (Int, String) -> Void
  ) async throws -> (outputPath: String, sha256: String, message: String) {
    guard can.count == 6, can.allSatisfy({ $0.isASCII && $0.isNumber }) else {
      throw NSError(domain: "NovaDnieSigner", code: 501, userInfo: [NSLocalizedDescriptionKey: "El CAN debe tener 6 dígitos."])
    }
    guard pin.count == 6, pin.allSatisfy({ $0.isASCII && $0.isNumber }) else {
      throw NSError(domain: "NovaDnieSigner", code: 502, userInfo: [NSLocalizedDescriptionKey: "El PIN debe tener 6 dígitos."])
    }

    onStage(1, "Estableciendo canal seguro PACE...")

    // 1. Select MF (3F00) -> EF.CardAccess (011C) and read PACE profile
    let mfResp = try await transport.transmit(Data([0x00, 0xA4, 0x00, 0x0C, 0x02, 0x3F, 0x00]))
    let caResp = try await transport.transmit(Data([0x00, 0xA4, 0x02, 0x0C, 0x02, 0x01, 0x1C]))
    guard statusWord(mfResp) == 0x9000, statusWord(caResp) == 0x9000 else {
      throw NSError(domain: "NovaDnieSigner", code: 503, userInfo: [NSLocalizedDescriptionKey: "No se pudo seleccionar CardAccess en el DNIe."])
    }

    let cardAccessDer = try await readBinaryDer { cmd in try await transport.transmit(cmd) }
    let profile = try DnieX509.parseCardAccess(cardAccessDer)
    guard let curve = ECCurve.forIcaoParameterId(profile.parameterId) else {
      throw NSError(domain: "NovaDnieSigner", code: 504, userInfo: [NSLocalizedDescriptionKey: "Curva PACE (\(profile.parameterId)) no soportada."])
    }

    // 2. Select IAS & PKI applications
    var selIas = Data([0x00, 0xA4, 0x04, 0x0C, UInt8(iasAid.count)])
    selIas.append(iasAid)
    guard statusWord(try await transport.transmit(selIas)) == 0x9000 else {
      throw NSError(domain: "NovaDnieSigner", code: 505, userInfo: [NSLocalizedDescriptionKey: "No se pudo seleccionar la aplicación IAS del DNIe."])
    }
    var selPki = Data([0x00, 0xA4, 0x04, 0x0C, UInt8(pkiAid.count)])
    selPki.append(pkiAid)
    guard statusWord(try await transport.transmit(selPki)) == 0x9000 else {
      throw NSError(domain: "NovaDnieSigner", code: 506, userInfo: [NSLocalizedDescriptionKey: "No se pudo seleccionar la aplicación PKI del DNIe."])
    }

    // 3. Establish PACE-CAN (Generic Mapping, ref 0x02 = CAN)
    let sm = try await performPaceCan(transport: transport, profile: profile, curve: curve, can: can)

    onStage(2, "Leyendo certificado del DNIe...")

    // 4. Select & read certificate CE82 over Secure Messaging
    let selCert = try await sm.transmit(transport, plainApdu: Data([0x00, 0xA4, 0x02, 0x04, 0x02, 0xCE, 0x82]))
    guard statusWord(selCert) == 0x9000 else {
      throw NSError(domain: "NovaDnieSigner", code: 507, userInfo: [NSLocalizedDescriptionKey: "No se pudo seleccionar el certificado CE82."])
    }
    let certDer = try await readBinaryDer(chunkSize: 208) { cmd in
      try await sm.transmit(transport, plainApdu: cmd)
    }
    let cert = try DnieX509.parseCertificate(certDer)

    // 5. Verify DNI matches BEFORE sending VERIFY PIN (prevents burning PIN retries)
    let expectedSerial = "PNOPE-\(expectedDni)"
    guard cert.serialNumberAttribute == expectedSerial else {
      throw NSError(
        domain: "NovaDnieSigner",
        code: 508,
        userInfo: [NSLocalizedDescriptionKey: "El DNIe leído no corresponde al DNI requerido (\(expectedDni)). No se verificó el PIN."]
      )
    }

    // 6. Prepare incremental PDF & DER SignedAttributes
    let prepared = try PdfIncrementalSigner.prepare(
      originalPdf: inputPdf,
      certificate: cert,
      expectedDni: expectedDni,
      placement: placement,
      maxInputBytes: maxInputBytes,
      maxOutputBytes: maxOutputBytes
    )

    onStage(3, "Verificando PIN y firmando documento...")

    // 7. VERIFY PIN (00 20 00 03 0C <PIN padded with 0xFF>), zero PIN buffer immediately
    var pinCmd = [UInt8](repeating: 0xFF, count: 17)
    pinCmd[0] = 0x00
    pinCmd[1] = 0x20
    pinCmd[2] = 0x00
    pinCmd[3] = 0x03
    pinCmd[4] = 0x0C
    let pinAscii = [UInt8](pin.utf8)
    for i in 0..<min(6, pinAscii.count) { pinCmd[5 + i] = pinAscii[i] }
    let verifyResp: Data
    do {
      verifyResp = try await sm.transmit(transport, plainApdu: Data(pinCmd))
    } catch {
      for i in 0..<pinCmd.count { pinCmd[i] = 0 }
      throw error
    }
    for i in 0..<pinCmd.count { pinCmd[i] = 0 }

    let pinSw = statusWord(verifyResp)
    if pinSw != 0x9000 {
      let msg: String
      if (pinSw & 0xFFF0) == 0x63C0 {
        msg = "PIN rechazado · intentos restantes: \(pinSw & 0x0F). No se reintentará automáticamente."
      } else if pinSw == 0x6983 {
        msg = "PIN bloqueado. No se realizó la firma."
      } else {
        msg = String(format: "Verificación PIN falló (%04X). No se realizó la firma.", pinSw)
      }
      throw NSError(domain: "NovaDnieSigner", code: 509, userInfo: [NSLocalizedDescriptionKey: msg])
    }

    // 8. MSE:Set DST + PSO:Compute Digital Signature (SHA-256 of SignedAttributes DER)
    let mseDst = try await sm.transmit(
      transport,
      plainApdu: Data([0x00, 0x22, 0x41, 0xB6, 0x06, 0x84, 0x01, 0x82, 0x80, 0x01, 0x42])
    )
    guard statusWord(mseDst) == 0x9000 else {
      throw NSError(domain: "NovaDnieSigner", code: 510, userInfo: [NSLocalizedDescriptionKey: "No se pudo preparar la operación de firma en el chip."])
    }

    let digest = DnieCrypto.sha256(prepared.signedAttributesDer)
    var pso = Data([0x00, 0x2A, 0x9E, 0x9A, 0x20])
    pso.append(digest)

    var sigResp = try await sm.transmit(transport, plainApdu: pso)
    var rawSignature = Data()
    for _ in 0..<8 {
      let sw = statusWord(sigResp)
      guard sw == 0x9000 || (sw & 0xFF00) == 0x6100 else {
        throw NSError(domain: "NovaDnieSigner", code: 511, userInfo: [NSLocalizedDescriptionKey: String(format: "Operación de firma falló (%04X).", sw)])
      }
      rawSignature.append(sigResp.prefix(sigResp.count - 2))
      if sw == 0x9000 { break }
      sigResp = try await sm.transmit(transport, plainApdu: Data([0x00, 0xC0, 0x00, 0x00, UInt8(sw & 0xFF)]))
    }

    let expectedSigLen = (cert.modulusBitLength + 7) / 8
    guard rawSignature.count == expectedSigLen else {
      throw NSError(domain: "NovaDnieSigner", code: 512, userInfo: [NSLocalizedDescriptionKey: "Longitud de firma RSA recibida no válida."])
    }

    guard DnieX509.verifyRsaSha256(publicKey: cert.publicKey, message: prepared.signedAttributesDer, signature: rawSignature) else {
      throw NSError(domain: "NovaDnieSigner", code: 513, userInfo: [NSLocalizedDescriptionKey: "La firma recibida del chip no verifica con el certificado leído."])
    }

    onStage(4, "Verificando integridad y guardando PDF...")

    let finalPdf = try PdfIncrementalSigner.complete(prepared: prepared, rsaSignature: rawSignature)
    let tmpUrl = outputPath.appendingPathExtension("tmp")
    try finalPdf.write(to: tmpUrl, options: .atomic)
    if FileManager.default.fileExists(atPath: outputPath.path) {
      try FileManager.default.removeItem(at: outputPath)
    }
    try FileManager.default.moveItem(at: tmpUrl, to: outputPath)

    let shaHex = DnieCrypto.sha256(finalPdf).map { String(format: "%02x", $0) }.joined()
    return (outputPath.path, shaHex, "PDF firmado · RSA / SHA-256\nFirma CMS e integridad verificadas.")
  }

  private static func performPaceCan(
    transport: DnieApduTransport,
    profile: PaceProfile,
    curve: ECCurve,
    can: String
  ) async throws -> DnieSecureMessaging {
    let oidBytes = Asn1.encodeOid(profile.oid)

    // MSE:Set AT (CLA=00, INS=22, P1=C1, P2=A4)
    var mseData = Data()
    mseData.append(Asn1.tlv(0x80, oidBytes))
    mseData.append(Asn1.tlv(0x83, Data([0x02]))) // Reference 0x02 = CAN
    mseData.append(Asn1.tlv(0x84, Data([UInt8(profile.parameterId)])))
    var mseApdu = Data([0x00, 0x22, 0xC1, 0xA4, UInt8(mseData.count)])
    mseApdu.append(mseData)
    let mseResp = try await transport.transmit(mseApdu)
    guard statusWord(mseResp) == 0x9000 else {
      throw NSError(domain: "NovaDnieSigner", code: 520, userInfo: [NSLocalizedDescriptionKey: "MSE:Set AT rechazado. Revisa el CAN."])
    }

    // Step 1: Request encrypted nonce z (CLA=10, INS=86, P1=00, P2=00, 7C 00)
    let ga1Resp = try await generalAuthenticate(transport: transport, chaining: true, body: Data())
    let z = try extractDynamicAuthTag(ga1Resp, expectedTag: 0x80)
    let kPi = DnieCrypto.kdf256(secret: Data(can.utf8), counter: 3)
    let sBytes = try DnieCrypto.aesCbc(encrypt: false, key: kPi, iv: Data(repeating: 0, count: 16), data: z)
    let s = BigUInt(bigEndianBytes: sBytes)

    // Step 2: Map nonce -> G' = s*G + H
    let skPcd1 = curve.randomPrivateScalar()
    let pkPcd1 = curve.multiply(skPcd1, curve.g)
    let ga2Body = Asn1.tlv(0x81, pkPcd1.encodedUncompressed(fieldByteLength: curve.fieldByteLength))
    let ga2Resp = try await generalAuthenticate(transport: transport, chaining: true, body: ga2Body)
    let pkPicc1Bytes = try extractDynamicAuthTag(ga2Resp, expectedTag: 0x82)
    let pkPicc1 = try ECPoint.decodeUncompressed(pkPicc1Bytes, fieldByteLength: curve.fieldByteLength)
    guard curve.isOnCurve(pkPicc1) else {
      throw NSError(domain: "NovaDnieSigner", code: 521, userInfo: [NSLocalizedDescriptionKey: "Clave efímera PACE paso 1 inválida."])
    }
    let H = curve.multiply(skPcd1, pkPicc1)
    let gMapped = curve.add(curve.multiply(s, curve.g), H)

    // Step 3: Key agreement on mapped generator G'
    let skPcd2 = curve.randomPrivateScalar()
    let pkPcd2 = curve.multiply(skPcd2, gMapped)
    let ga3Body = Asn1.tlv(0x83, pkPcd2.encodedUncompressed(fieldByteLength: curve.fieldByteLength))
    let ga3Resp = try await generalAuthenticate(transport: transport, chaining: true, body: ga3Body)
    let pkPicc2Bytes = try extractDynamicAuthTag(ga3Resp, expectedTag: 0x84)
    let pkPicc2 = try ECPoint.decodeUncompressed(pkPicc2Bytes, fieldByteLength: curve.fieldByteLength)
    guard curve.isOnCurve(pkPicc2), pkPicc2 != pkPcd2 else {
      throw NSError(domain: "NovaDnieSigner", code: 522, userInfo: [NSLocalizedDescriptionKey: "Clave efímera PACE paso 2 inválida."])
    }
    let sharedPoint = curve.multiply(skPcd2, pkPicc2)
    let sharedSecret = sharedPoint.x.toBigEndianBytes(length: curve.fieldByteLength)

    let kEnc = DnieCrypto.kdf256(secret: sharedSecret, counter: 1)
    let kMac = DnieCrypto.kdf256(secret: sharedSecret, counter: 2)

    // Step 4: Mutual authentication tokens (T_PCD & T_PICC)
    let tPcd = try computeAuthToken(kMac: kMac, oidBytes: oidBytes, publicKeyBytes: pkPicc2Bytes)
    let ga4Body = Asn1.tlv(0x85, tPcd)
    let ga4Resp = try await generalAuthenticate(transport: transport, chaining: false, body: ga4Body)
    let tPiccReceived = try extractDynamicAuthTag(ga4Resp, expectedTag: 0x86)
    let tPiccExpected = try computeAuthToken(
      kMac: kMac,
      oidBytes: oidBytes,
      publicKeyBytes: pkPcd2.encodedUncompressed(fieldByteLength: curve.fieldByteLength)
    )
    guard tPiccReceived == tPiccExpected else {
      throw NSError(domain: "NovaDnieSigner", code: 523, userInfo: [NSLocalizedDescriptionKey: "Autenticación mutua PACE falló. Verifica el CAN."])
    }

    return DnieSecureMessaging(kEnc: kEnc, kMac: kMac)
  }

  private static func generalAuthenticate(transport: DnieApduTransport, chaining: Bool, body: Data) async throws -> Data {
    let wrapped = Asn1.tlv(0x7C, body)
    var apdu = Data([chaining ? 0x10 : 0x00, 0x86, 0x00, 0x00, UInt8(wrapped.count)])
    apdu.append(wrapped)
    apdu.append(0x00)
    let resp = try await transport.transmit(apdu)
    guard statusWord(resp) == 0x9000 else {
      throw NSError(domain: "NovaDnieSigner", code: 524, userInfo: [NSLocalizedDescriptionKey: String(format: "PACE General Authenticate falló (%04X). Revisa el CAN.", statusWord(resp))])
    }
    return resp.prefix(resp.count - 2)
  }

  private static func extractDynamicAuthTag(_ data: Data, expectedTag: UInt8) throws -> Data {
    let outer = try Asn1.parse(data)
    guard outer.tag == 0x7C else {
      throw NSError(domain: "NovaDnieSigner", code: 525, userInfo: [NSLocalizedDescriptionKey: "Respuesta PACE sin envoltorio 7C."])
    }
    for child in try outer.children() where child.tag == expectedTag {
      return child.value
    }
    throw NSError(domain: "NovaDnieSigner", code: 526, userInfo: [NSLocalizedDescriptionKey: "Etiqueta PACE esperada ausente."])
  }

  private static func computeAuthToken(kMac: Data, oidBytes: Data, publicKeyBytes: Data) throws -> Data {
    var inner = Data()
    inner.append(Asn1.tlv(0x06, oidBytes))
    inner.append(Asn1.tlv(0x86, publicKeyBytes))
    let input = Asn1.tlvTwoByte(0x7F, 0x49, inner)
    return try DnieCrypto.aesCmac(key: kMac, message: input).prefix(8)
  }

  private static func readBinaryDer(chunkSize: UInt8 = 0xFF, send: (Data) async throws -> Data) async throws -> Data {
    var result = Data()
    for _ in 0..<80 {
      let offset = result.count
      var cmd = Data([0x00, 0xB0, UInt8((offset >> 8) & 0xFF), UInt8(offset & 0xFF), chunkSize])
      var resp = try await send(cmd)
      var sw = statusWord(resp)
      if (sw & 0xFF00) == 0x6C00 {
        cmd[4] = UInt8(sw & 0xFF)
        resp = try await send(cmd)
        sw = statusWord(resp)
      }
      guard sw == 0x9000 || sw == 0x6282 else {
        throw NSError(domain: "NovaDnieSigner", code: 527, userInfo: [NSLocalizedDescriptionKey: String(format: "READ BINARY falló (%04X).", sw)])
      }
      let chunk = resp.prefix(resp.count - 2)
      result.append(chunk)
      if let expected = Asn1.expectedDerTotalLength(result) {
        if result.count == expected { return result }
        if result.count > expected {
          throw NSError(domain: "NovaDnieSigner", code: 528, userInfo: [NSLocalizedDescriptionKey: "Datos adicionales al final del archivo DER."])
        }
      }
      if sw == 0x6282 || chunk.isEmpty { break }
    }
    throw NSError(domain: "NovaDnieSigner", code: 529, userInfo: [NSLocalizedDescriptionKey: "Archivo DER incompleto."])
  }
}
