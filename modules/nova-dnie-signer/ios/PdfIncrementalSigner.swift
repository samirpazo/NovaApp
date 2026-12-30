import Foundation
import PDFKit

struct PdfSignaturePlacement {
  let page: Int
  let x: Float
  let y: Float
  let width: Float
  let height: Float
  let angle: Int
}

struct PreparedPdfSignature {
  let pdfTemplate: Data
  let contentsHexOffset: Int
  let contentsHexCapacity: Int
  let signedAttributesDer: Data
  let certificate: ParsedX509Cert
}

enum PdfIncrementalSigner {
  private static let reservedSignatureBytes = 16384

  static func prepare(
    originalPdf: Data,
    certificate: ParsedX509Cert,
    expectedDni: String,
    placement: PdfSignaturePlacement,
    maxInputBytes: Int,
    maxOutputBytes: Int
  ) throws -> PreparedPdfSignature {
    guard !originalPdf.isEmpty, originalPdf.count <= maxInputBytes else {
      throw NSError(domain: "NovaDnieSigner", code: 601, userInfo: [NSLocalizedDescriptionKey: "El PDF está vacío o supera el tamaño permitido."])
    }
    guard let pdfDoc = PDFDocument(data: originalPdf), !pdfDoc.isEncrypted, pdfDoc.pageCount > 0, placement.page < pdfDoc.pageCount,
          let targetPage = pdfDoc.page(at: placement.page) else {
      throw NSError(domain: "NovaDnieSigner", code: 602, userInfo: [NSLocalizedDescriptionKey: "PDF inválido, cifrado o página fuera de rango."])
    }

    let crop = targetPage.bounds(for: .cropBox)
    let pageRotation = ((targetPage.rotation % 360) + 360) % 360
    let rect = computeRect(crop: crop, rotation: pageRotation, placement: placement)

    // Locate previous startxref, /Root object number, /Size, and target page indirect object
    let structure = try inspectPdfStructure(data: originalPdf, pageIndex: placement.page)

    let sigObjNum = structure.nextObjectNumber
    let widgetObjNum = sigObjNum + 1
    let apObjNum = sigObjNum + 2
    let fontObjNum = sigObjNum + 3
    let newSize = sigObjNum + 4

    // Build appearance Form XObject stream (institutional layout matching SignaturePdfValidator)
    let signDate = Date()
    let appearance = buildAppearanceStream(
      name: certificate.commonName,
      dni: expectedDni,
      date: signDate,
      pageRotation: pageRotation,
      placementAngle: placement.angle,
      fontObjNum: fontObjNum
    )

    // Start incremental update preserving EVERY original byte verbatim
    var out = originalPdf
    if out.last != 0x0A { out.append(0x0A) }

    var offsets: [(Int, Int)] = []

    // 1. Font object (standard Helvetica Type1 - zero external font asset needed, universally supported)
    offsets.append((fontObjNum, out.count))
    out.append(Data("\(fontObjNum) 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n".utf8))

    // 2. Appearance Form XObject
    offsets.append((apObjNum, out.count))
    out.append(Data("\(apObjNum) 0 obj\n".utf8))
    out.append(appearance)
    out.append(Data("\nendobj\n".utf8))

    // 3. Signature value dictionary with placeholder ByteRange and 16384-byte hex /Contents
    offsets.append((sigObjNum, out.count))
    let pdfDate = formatPdfDate(signDate)
    let safeName = escapePdfString(certificate.commonName)
    let byteRangePlaceholder = "[0 0000000000 0000000000 0000000000]"
    let sigPrefix = "\(sigObjNum) 0 obj\n<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /ETSI.CAdES.detached /Name (\(safeName)) /Reason (Firma digital con DNIe) /M (\(pdfDate)) /ByteRange "
    out.append(Data(sigPrefix.utf8))
    let byteRangeOffset = out.count
    out.append(Data(byteRangePlaceholder.utf8))
    out.append(Data(" /Contents <".utf8))
    let contentsLtOffset = out.count - 1
    let contentsHexOffset = out.count
    let hexLen = reservedSignatureBytes * 2
    out.append(Data(repeating: 0x30, count: hexLen)) // '0' * 32768
    out.append(Data("> >>\nendobj\n".utf8))
    let contentsGtEndOffset = contentsLtOffset + 1 + hexLen + 1

    // 4. Signature Widget Annotation + Field
    let fieldName = "NovaSign_\(sigObjNum)"
    offsets.append((widgetObjNum, out.count))
    let rectStr = String(format: "%.3f %.3f %.3f %.3f", rect.minX, rect.minY, rect.maxX, rect.maxY)
    let widgetObj = "\(widgetObjNum) 0 obj\n<< /Type /Annot /Subtype /Widget /FT /Sig /T (\(fieldName)) /V \(sigObjNum) 0 R /P \(structure.pageObjNum) 0 R /Rect [\(rectStr)] /F 132 /AP << /N \(apObjNum) 0 R >> >>\nendobj\n"
    out.append(Data(widgetObj.utf8))

    // 5. Updated target Page object (preserves all original keys, appends widget to /Annots)
    offsets.append((structure.pageObjNum, out.count))
    let updatedPageDict = appendIndirectRefToArrayKey(
      inDictBody: structure.pageDictBody,
      key: "/Annots",
      newRef: "\(widgetObjNum) 0 R"
    )
    out.append(Data("\(structure.pageObjNum) 0 obj\n<< \(updatedPageDict) >>\nendobj\n".utf8))

    // 6. Updated Root Catalog (preserves all original keys, updates /AcroForm /Fields + /SigFlags 3)
    offsets.append((structure.rootObjNum, out.count))
    let updatedRootDict = updateCatalogAcroForm(
      inRootBody: structure.rootDictBody,
      existingFields: structure.existingAcroFormFields,
      newWidgetRef: "\(widgetObjNum) 0 R"
    )
    out.append(Data("\(structure.rootObjNum) 0 obj\n<< \(updatedRootDict) >>\nendobj\n".utf8))

    // 7. Incremental xref table + trailer + startxref + %%EOF
    let xrefOffset = out.count
    offsets.sort { $0.0 < $1.0 }
    var xref = "xref\n"
    for (objNum, off) in offsets {
      xref += "\(objNum) 1\n"
      xref += String(format: "%010d 00000 n \n", off)
    }
    var trailer = "trailer\n<< /Size \(newSize) /Root \(structure.rootObjNum) 0 R /Prev \(structure.prevXrefOffset)"
    if let infoRef = structure.infoRef {
      trailer += " /Info \(infoRef)"
    }
    trailer += " >>\nstartxref\n\(xrefOffset)\n%%EOF\n"
    out.append(Data((xref + trailer).utf8))

    guard out.count <= maxOutputBytes else {
      throw NSError(domain: "NovaDnieSigner", code: 603, userInfo: [NSLocalizedDescriptionKey: "El PDF preparado supera el límite permitido."])
    }

    // Patch /ByteRange with exact byte offsets (padded with trailing spaces to preserve exact length)
    let r1 = contentsLtOffset
    let r2 = contentsGtEndOffset
    let r3 = out.count - r2
    let actualByteRange = "[0 \(r1) \(r2) \(r3)]"
    guard actualByteRange.count <= byteRangePlaceholder.count else {
      throw NSError(domain: "NovaDnieSigner", code: 604, userInfo: [NSLocalizedDescriptionKey: "ByteRange excedió el espacio reservado."])
    }
    let paddedByteRange = actualByteRange + String(repeating: " ", count: byteRangePlaceholder.count - actualByteRange.count)
    out.replaceSubrange(byteRangeOffset..<(byteRangeOffset + byteRangePlaceholder.count), with: Data(paddedByteRange.utf8))

    // Compute SHA-256 over the exact two signed byte ranges
    var signedBytes = Data(capacity: r1 + r3)
    signedBytes.append(out.subdata(in: 0..<r1))
    signedBytes.append(out.subdata(in: r2..<out.count))
    let contentDigest = DnieCrypto.sha256(signedBytes)

    let signedAttrs = buildSignedAttributes(certificate: certificate, contentDigest: contentDigest)
    return PreparedPdfSignature(
      pdfTemplate: out,
      contentsHexOffset: contentsHexOffset,
      contentsHexCapacity: hexLen,
      signedAttributesDer: signedAttrs,
      certificate: certificate
    )
  }

  static func complete(prepared: PreparedPdfSignature, rsaSignature: Data) throws -> Data {
    let cmsDer = buildCmsSignedData(
      certificate: prepared.certificate,
      signedAttributesDer: prepared.signedAttributesDer,
      rsaSignature: rsaSignature
    )
    let hexString = cmsDer.map { String(format: "%02x", $0) }.joined()
    guard hexString.count <= prepared.contentsHexCapacity else {
      throw NSError(domain: "NovaDnieSigner", code: 605, userInfo: [NSLocalizedDescriptionKey: "El objeto CMS supera el espacio reservado."])
    }
    var finalPdf = prepared.pdfTemplate
    finalPdf.replaceSubrange(
      prepared.contentsHexOffset..<(prepared.contentsHexOffset + hexString.count),
      with: Data(hexString.utf8)
    )
    return finalPdf
  }

  // MARK: - CMS SignedData (CAdES-BES with ESSCertIDv2)

  static func buildSignedAttributes(certificate: ParsedX509Cert, contentDigest: Data) -> Data {
    let certHash = DnieCrypto.sha256(certificate.der)
    // contentType: 1.2.840.113549.1.9.3 -> id-data 1.2.840.113549.1.7.1
    let attrContentType = Asn1.sequence([
      Asn1.oid("1.2.840.113549.1.9.3"),
      Asn1.set([Asn1.oid("1.2.840.113549.1.7.1")]),
    ])
    // messageDigest: 1.2.840.113549.1.9.4 -> OCTET STRING
    let attrMessageDigest = Asn1.sequence([
      Asn1.oid("1.2.840.113549.1.9.4"),
      Asn1.set([Asn1.octetString(contentDigest)]),
    ])
    // id-aa-signingCertificateV2: 1.2.840.113549.1.9.16.2.47 -> SigningCertificateV2 { certs: SEQUENCE OF ESSCertIDv2 { certHash } }
    let essCertIdV2 = Asn1.sequence([Asn1.octetString(certHash)])
    let signingCertV2 = Asn1.sequence([Asn1.sequence([essCertIdV2])])
    let attrSigningCertV2 = Asn1.sequence([
      Asn1.oid("1.2.840.113549.1.9.16.2.47"),
      Asn1.set([signingCertV2]),
    ])
    return Asn1.set([attrContentType, attrMessageDigest, attrSigningCertV2])
  }

  static func buildCmsSignedData(
    certificate: ParsedX509Cert,
    signedAttributesDer: Data,
    rsaSignature: Data
  ) -> Data {
    // SHA-256 AlgorithmIdentifier: 2.16.840.1.101.3.4.2.1
    let sha256Alg = Asn1.sequence([Asn1.oid("2.16.840.1.101.3.4.2.1")])
    let rsaAlg = Asn1.sequence([Asn1.oid("1.2.840.113549.1.1.1"), Asn1.null])

    // SignedAttributes in SignerInfo uses implicit tag [0] (0xA0) instead of SET (0x31)
    var signedAttrsImplicit = signedAttributesDer
    signedAttrsImplicit[0] = 0xA0

    let issuerAndSerial = Asn1.sequence([certificate.issuerDer, certificate.serialNumberDer])
    let signerInfo = Asn1.sequence([
      Asn1.integer(1),
      issuerAndSerial,
      sha256Alg,
      signedAttrsImplicit,
      rsaAlg,
      Asn1.octetString(rsaSignature),
    ])

    let encapContentInfo = Asn1.sequence([Asn1.oid("1.2.840.113549.1.7.1")])
    let certificatesImplicit = Asn1.tlv(0xA0, certificate.der)

    let signedData = Asn1.sequence([
      Asn1.integer(1),
      Asn1.set([sha256Alg]),
      encapContentInfo,
      certificatesImplicit,
      Asn1.set([signerInfo]),
    ])

    return Asn1.sequence([
      Asn1.oid("1.2.840.113549.1.7.2"), // id-signedData
      Asn1.tlv(0xA0, signedData),
    ])
  }

  // MARK: - Appearance XObject & Geometry

  private static func computeRect(crop: CGRect, rotation: Int, placement: PdfSignaturePlacement) -> CGRect {
    let w = Double(crop.width)
    let h = Double(crop.height)
    let px = Double(placement.x), py = Double(placement.y)
    let pw = Double(placement.width), ph = Double(placement.height)
    let left: Double, bottom: Double, rw: Double, rh: Double
    switch rotation {
    case 90:
      left = py * w; bottom = px * h; rw = ph * w; rh = pw * h
    case 180:
      left = (1 - px - pw) * w; bottom = py * h; rw = pw * w; rh = ph * h
    case 270:
      left = (1 - py - ph) * w; bottom = (1 - px - pw) * h; rw = ph * w; rh = pw * h
    default:
      left = px * w; bottom = (1 - py - ph) * h; rw = pw * w; rh = ph * h
    }
    return CGRect(x: Double(crop.minX) + left, y: Double(crop.minY) + bottom, width: rw, height: rh)
  }

  private static func buildAppearanceStream(
    name: String,
    dni: String,
    date: Date,
    pageRotation: Int,
    placementAngle: Int,
    fontObjNum: Int
  ) -> Data {
    let fmt = DateFormatter()
    fmt.locale = Locale(identifier: "en_US_POSIX")
    fmt.timeZone = TimeZone(identifier: "America/Lima")
    fmt.dateFormat = "dd/MM/yyyy  HH:mm:ss"
    let dateText = "Fecha del equipo - \(fmt.string(from: date)) PET"
    let footer = "Firma digital en el marco de la Ley N. 27269 y su Reglamento."
    let safeName = escapePdfString(toWinAnsiSafe(name))
    let safeDni = escapePdfString("DNI \(dni)")
    let safeDate = escapePdfString(toWinAnsiSafe(dateText))
    let safeFooter = escapePdfString(toWinAnsiSafe(footer))

    let w: Double = 360
    let bodyH: Double = 80
    let h: Double = bodyH + 20

    let angle = ((pageRotation - placementAngle) % 360 + 360) % 360
    let matrixStr: String
    switch angle {
    case 90: matrixStr = String(format: "[0 1 -1 0 %.1f 0]", h)
    case 180: matrixStr = String(format: "[-1 0 0 -1 %.1f %.1f]", w, h)
    case 270: matrixStr = String(format: "[0 -1 1 0 0 %.1f]", w)
    default: matrixStr = "[1 0 0 1 0 0]"
    }

    let commands = """
    q
    0.969 0.976 0.988 rg 0 0 \(w) \(h) re f
    0.071 0.137 0.220 rg 0 \(bodyH) \(w) 20 re f
    0.467 0.067 0.212 rg 0 \(bodyH) 4 20 re f
    1 1 1 rg BT /F1 8.5 Tf 10 \(bodyH + 7) Td (DOCUMENTO FIRMADO DIGITALMENTE) Tj ET
    0.345 0.400 0.463 rg BT /F1 7 Tf 12 \(bodyH - 12) Td (FIRMADO POR) Tj ET
    0.071 0.137 0.220 rg BT /F1 11.5 Tf 12 \(bodyH - 27) Td (\(safeName)) Tj ET
    0.071 0.137 0.220 rg BT /F1 8.5 Tf 12 40 Td (\(safeDni)) Tj ET
    0.467 0.067 0.212 rg BT /F1 8 Tf 12 26 Td (\(safeDate)) Tj ET
    0.345 0.400 0.463 rg BT /F1 7 Tf 12 12 Td (\(safeFooter)) Tj ET
    0.467 0.067 0.212 rg 0 0 \(w) 3 re f
    Q
    """
    let streamData = Data(commands.utf8)
    let header = "<< /Type /XObject /Subtype /Form /BBox [0 0 \(w) \(h)] /Matrix \(matrixStr) /Resources << /Font << /F1 \(fontObjNum) 0 R >> >> /Length \(streamData.count) >>\nstream\n"
    var out = Data(header.utf8)
    out.append(streamData)
    out.append(Data("\nendstream".utf8))
    return out
  }

  // MARK: - Lightweight Raw PDF Structure Inspector (for Incremental Update)

  private struct PdfStructure {
    let prevXrefOffset: Int
    let nextObjectNumber: Int
    let rootObjNum: Int
    let rootDictBody: String
    let infoRef: String?
    let pageObjNum: Int
    let pageDictBody: String
    let existingAcroFormFields: String
  }

  private static func inspectPdfStructure(data: Data, pageIndex: Int) throws -> PdfStructure {
    let latin = String(data: data, encoding: .isoLatin1) ?? ""

    // Last startxref offset
    guard let startXrefRange = latin.range(of: "startxref", options: .backwards) else {
      throw NSError(domain: "NovaDnieSigner", code: 610, userInfo: [NSLocalizedDescriptionKey: "No se encontró startxref en el PDF."])
    }
    let afterStart = latin[startXrefRange.upperBound...]
    let prevXref = Int(afterStart.split(whereSeparator: { $0.isWhitespace }).first ?? "") ?? 0

    // Find /Root N 0 R and /Size M from last trailer or xref stream
    let rootObjNum = findLastRef(in: latin, key: "/Root")
    guard rootObjNum > 0 else {
      throw NSError(domain: "NovaDnieSigner", code: 611, userInfo: [NSLocalizedDescriptionKey: "No se pudo localizar el catálogo /Root del PDF."])
    }

    let maxObjNum = max(findLastInt(in: latin, key: "/Size") ?? 1, findMaxObjectNumber(in: latin) + 1)
    let infoObjNum = findLastRef(in: latin, key: "/Info")
    let infoRef = infoObjNum > 0 ? "\(infoObjNum) 0 R" : nil

    guard let rootBody = extractObjectDictBody(in: latin, objNum: rootObjNum) else {
      throw NSError(domain: "NovaDnieSigner", code: 612, userInfo: [NSLocalizedDescriptionKey: "No se pudo leer el diccionario /Root del PDF."])
    }

    // Collect existing /AcroForm /Fields if any
    var existingFields = ""
    if let acroRef = findRefInDict(rootBody, key: "/AcroForm"),
       let acroBody = extractObjectDictBody(in: latin, objNum: acroRef) {
      existingFields = extractArrayBody(in: acroBody, key: "/Fields") ?? ""
    } else if let inlineFields = extractArrayBody(in: rootBody, key: "/Fields") {
      existingFields = inlineFields
    }

    // Traverse /Pages tree to find the indirect object number of pageIndex
    guard let pagesRoot = findRefInDict(rootBody, key: "/Pages") else {
      throw NSError(domain: "NovaDnieSigner", code: 613, userInfo: [NSLocalizedDescriptionKey: "No se encontró /Pages en el catálogo del PDF."])
    }
    var pageRefs: [Int] = []
    collectPages(in: latin, nodeObjNum: pagesRoot, into: &pageRefs, depth: 0)
    guard pageIndex >= 0 && pageIndex < pageRefs.count else {
      throw NSError(domain: "NovaDnieSigner", code: 614, userInfo: [NSLocalizedDescriptionKey: "No se pudo localizar el objeto de la página destino."])
    }
    let pageObjNum = pageRefs[pageIndex]
    guard let pageBody = extractObjectDictBody(in: latin, objNum: pageObjNum) else {
      throw NSError(domain: "NovaDnieSigner", code: 615, userInfo: [NSLocalizedDescriptionKey: "No se pudo leer el diccionario de la página destino."])
    }

    return PdfStructure(
      prevXrefOffset: prevXref,
      nextObjectNumber: maxObjNum,
      rootObjNum: rootObjNum,
      rootDictBody: rootBody,
      infoRef: infoRef,
      pageObjNum: pageObjNum,
      pageDictBody: pageBody,
      existingAcroFormFields: existingFields
    )
  }

  private static func collectPages(in latin: String, nodeObjNum: Int, into result: inout [Int], depth: Int) {
    guard depth < 32, let body = extractObjectDictBody(in: latin, objNum: nodeObjNum) else { return }
    if let kidsStr = extractArrayBody(in: body, key: "/Kids") {
      let regex = try? NSRegularExpression(pattern: #"(\d+)\s+0\s+R"#)
      let ns = kidsStr as NSString
      let matches = regex?.matches(in: kidsStr, range: NSRange(location: 0, length: ns.length)) ?? []
      for m in matches {
        if let childNum = Int(ns.substring(with: m.range(at: 1))) {
          collectPages(in: latin, nodeObjNum: childNum, into: &result, depth: depth + 1)
        }
      }
    } else if body.contains("/Type") && body.contains("/Page") {
      result.append(nodeObjNum)
    }
  }

  private static func extractObjectDictBody(in latin: String, objNum: Int) -> String? {
    let pattern = #"(?:^|[\r\n])"# + "\(objNum)" + #"\s+0\s+obj\b"#
    guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
    let ns = latin as NSString
    let matches = regex.matches(in: latin, range: NSRange(location: 0, length: ns.length))
    guard let last = matches.last else { return nil }
    let searchStart = last.range.location + last.range.length
    let tail = ns.substring(from: searchStart)
    guard let open = tail.range(of: "<<") else { return nil }
    var depth = 0
    var idx = open.lowerBound
    while idx < tail.endIndex {
      let nextIdx = tail.index(after: idx)
      if nextIdx < tail.endIndex {
        let pair = tail[idx...nextIdx]
        if pair == "<<" {
          depth += 1
          idx = tail.index(after: nextIdx)
          continue
        } else if pair == ">>" {
          depth -= 1
          if depth == 0 {
            let contentStart = tail.index(open.lowerBound, offsetBy: 2)
            return String(tail[contentStart..<idx]).trimmingCharacters(in: .whitespacesAndNewlines)
          }
          idx = tail.index(after: nextIdx)
          continue
        }
      }
      idx = nextIdx
    }
    return nil
  }

  private static func findLastRef(in latin: String, key: String) -> Int {
    let pattern = NSRegularExpression.escapedPattern(for: key) + #"\s+(\d+)\s+0\s+R"#
    guard let regex = try? NSRegularExpression(pattern: pattern) else { return 0 }
    let ns = latin as NSString
    guard let last = regex.matches(in: latin, range: NSRange(location: 0, length: ns.length)).last else { return 0 }
    return Int(ns.substring(with: last.range(at: 1))) ?? 0
  }

  private static func findLastInt(in latin: String, key: String) -> Int? {
    let pattern = NSRegularExpression.escapedPattern(for: key) + #"\s+(\d+)"#
    guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
    let ns = latin as NSString
    guard let last = regex.matches(in: latin, range: NSRange(location: 0, length: ns.length)).last else { return nil }
    return Int(ns.substring(with: last.range(at: 1)))
  }

  private static func findMaxObjectNumber(in latin: String) -> Int {
    guard let regex = try? NSRegularExpression(pattern: #"(?:^|[\r\n])(\d+)\s+0\s+obj\b"#) else { return 1 }
    let ns = latin as NSString
    var maxNum = 1
    for m in regex.matches(in: latin, range: NSRange(location: 0, length: ns.length)) {
      if let n = Int(ns.substring(with: m.range(at: 1))), n > maxNum { maxNum = n }
    }
    return maxNum
  }

  private static func findRefInDict(_ dict: String, key: String) -> Int? {
    let pattern = NSRegularExpression.escapedPattern(for: key) + #"\s+(\d+)\s+0\s+R"#
    guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
    let ns = dict as NSString
    guard let match = regex.firstMatch(in: dict, range: NSRange(location: 0, length: ns.length)) else { return nil }
    return Int(ns.substring(with: match.range(at: 1)))
  }

  private static func extractArrayBody(in dict: String, key: String) -> String? {
    let pattern = NSRegularExpression.escapedPattern(for: key) + #"\s*\[([^\]]*)\]"#
    guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
    let ns = dict as NSString
    guard let match = regex.firstMatch(in: dict, range: NSRange(location: 0, length: ns.length)) else { return nil }
    return ns.substring(with: match.range(at: 1)).trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private static func appendIndirectRefToArrayKey(inDictBody body: String, key: String, newRef: String) -> String {
    let pattern = NSRegularExpression.escapedPattern(for: key) + #"\s*\[([^\]]*)\]"#
    if let regex = try? NSRegularExpression(pattern: pattern) {
      let ns = body as NSString
      if let match = regex.firstMatch(in: body, range: NSRange(location: 0, length: ns.length)) {
        let existing = ns.substring(with: match.range(at: 1)).trimmingCharacters(in: .whitespacesAndNewlines)
        let joined = existing.isEmpty ? newRef : "\(existing) \(newRef)"
        return ns.replacingCharacters(in: match.range, with: "\(key) [\(joined)]")
      }
    }
    return "\(body) \(key) [\(newRef)]"
  }

  private static func updateCatalogAcroForm(inRootBody body: String, existingFields: String, newWidgetRef: String) -> String {
    let fields = existingFields.isEmpty ? newWidgetRef : "\(existingFields) \(newWidgetRef)"
    let replacement = "/AcroForm << /Fields [\(fields)] /SigFlags 3 >>"
    // Strip existing /AcroForm N 0 R or inline /AcroForm << ... >>
    var cleaned = body
    if let refRegex = try? NSRegularExpression(pattern: #"/AcroForm\s+\d+\s+0\s+R"#) {
      cleaned = refRegex.stringByReplacingMatches(in: cleaned, range: NSRange(location: 0, length: (cleaned as NSString).length), withTemplate: "")
    }
    if let inlineRegex = try? NSRegularExpression(pattern: #"/AcroForm\s*<<[^>]*>>"#) {
      cleaned = inlineRegex.stringByReplacingMatches(in: cleaned, range: NSRange(location: 0, length: (cleaned as NSString).length), withTemplate: "")
    }
    return "\(cleaned.trimmingCharacters(in: .whitespacesAndNewlines)) \(replacement)"
  }

  private static func formatPdfDate(_ date: Date) -> String {
    let fmt = DateFormatter()
    fmt.locale = Locale(identifier: "en_US_POSIX")
    fmt.timeZone = TimeZone(identifier: "America/Lima")
    fmt.dateFormat = "yyyyMMddHHmmss"
    return "D:\(fmt.string(from: date))-05'00'"
  }

  private static func escapePdfString(_ s: String) -> String {
    s.replacingOccurrences(of: "\\", with: "\\\\")
      .replacingOccurrences(of: "(", with: "\\(")
      .replacingOccurrences(of: ")", with: "\\)")
  }

  private static func toWinAnsiSafe(_ s: String) -> String {
    s.folding(options: .diacriticInsensitive, locale: Locale(identifier: "es_PE"))
  }
}
