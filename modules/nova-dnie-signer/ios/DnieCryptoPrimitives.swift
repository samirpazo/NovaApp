import CommonCrypto
import CryptoKit
import Foundation
import Security

// MARK: - Minimal BigUInt for 256/384-bit Elliptic Curve Arithmetic (PACE-GM)

struct BigUInt: Equatable, Comparable {
  // Little-endian 64-bit limbs, normalized (no trailing zero limbs)
  var limbs: [UInt64]

  static let zero = BigUInt(limbs: [])
  static let one = BigUInt(limbs: [1])

  init(limbs: [UInt64]) {
    var v = limbs
    while v.last == 0 { v.removeLast() }
    self.limbs = v
  }

  init(_ value: UInt64) {
    self.limbs = value == 0 ? [] : [value]
  }

  init(bigEndianBytes data: Data) {
    var bytes = [UInt8](data)
    while bytes.first == 0 { bytes.removeFirst() }
    if bytes.isEmpty {
      self.init(limbs: [])
      return
    }
    var result: [UInt64] = []
    var i = bytes.count
    while i > 0 {
      let start = max(0, i - 8)
      var limb: UInt64 = 0
      for b in bytes[start..<i] {
        limb = (limb << 8) | UInt64(b)
      }
      result.append(limb)
      i = start
    }
    self.init(limbs: result)
  }

  init(hex: String) {
    let cleaned = hex.replacingOccurrences(of: " ", with: "")
    var data = Data()
    var idx = cleaned.startIndex
    while idx < cleaned.endIndex {
      let next = cleaned.index(idx, offsetBy: 2, limitedBy: cleaned.endIndex) ?? cleaned.endIndex
      let byte = UInt8(cleaned[idx..<next], radix: 16) ?? 0
      data.append(byte)
      idx = next
    }
    self.init(bigEndianBytes: data)
  }

  var isZero: Bool { limbs.isEmpty }

  var bitWidth: Int {
    guard let last = limbs.last else { return 0 }
    return (limbs.count - 1) * 64 + (64 - last.leadingZeroBitCount)
  }

  func bit(at index: Int) -> Bool {
    let limbIdx = index / 64
    guard limbIdx < limbs.count else { return false }
    return ((limbs[limbIdx] >> (index % 64)) & 1) == 1
  }

  func toBigEndianBytes(length: Int) -> Data {
    var out = [UInt8](repeating: 0, count: length)
    for limbIdx in 0..<limbs.count {
      var limb = limbs[limbIdx]
      for byteInLimb in 0..<8 {
        let pos = length - 1 - (limbIdx * 8 + byteInLimb)
        if pos >= 0 {
          out[pos] = UInt8(limb & 0xFF)
        }
        limb >>= 8
      }
    }
    return Data(out)
  }

  static func < (lhs: BigUInt, rhs: BigUInt) -> Bool {
    if lhs.limbs.count != rhs.limbs.count {
      return lhs.limbs.count < rhs.limbs.count
    }
    for i in stride(from: lhs.limbs.count - 1, through: 0, by: -1) {
      if lhs.limbs[i] != rhs.limbs[i] {
        return lhs.limbs[i] < rhs.limbs[i]
      }
    }
    return false
  }

  static func + (lhs: BigUInt, rhs: BigUInt) -> BigUInt {
    let n = max(lhs.limbs.count, rhs.limbs.count)
    var out = [UInt64](repeating: 0, count: n + 1)
    var carry: UInt64 = 0
    for i in 0..<n {
      let a = i < lhs.limbs.count ? lhs.limbs[i] : 0
      let b = i < rhs.limbs.count ? rhs.limbs[i] : 0
      let (s1, c1) = a.addingReportingOverflow(b)
      let (s2, c2) = s1.addingReportingOverflow(carry)
      out[i] = s2
      carry = (c1 ? 1 : 0) + (c2 ? 1 : 0)
    }
    out[n] = carry
    return BigUInt(limbs: out)
  }

  static func - (lhs: BigUInt, rhs: BigUInt) -> BigUInt {
    precondition(lhs >= rhs, "BigUInt underflow")
    var out = [UInt64](repeating: 0, count: lhs.limbs.count)
    var borrow: UInt64 = 0
    for i in 0..<lhs.limbs.count {
      let a = lhs.limbs[i]
      let b = i < rhs.limbs.count ? rhs.limbs[i] : 0
      let (d1, b1) = a.subtractingReportingOverflow(b)
      let (d2, b2) = d1.subtractingReportingOverflow(borrow)
      out[i] = d2
      borrow = (b1 ? 1 : 0) + (b2 ? 1 : 0)
    }
    return BigUInt(limbs: out)
  }

  static func * (lhs: BigUInt, rhs: BigUInt) -> BigUInt {
    if lhs.isZero || rhs.isZero { return .zero }
    var out = [UInt64](repeating: 0, count: lhs.limbs.count + rhs.limbs.count)
    for i in 0..<lhs.limbs.count {
      var carry: UInt64 = 0
      for j in 0..<rhs.limbs.count {
        let (hi, lo) = lhs.limbs[i].multipliedFullWidth(by: rhs.limbs[j])
        let (s1, c1) = out[i + j].addingReportingOverflow(lo)
        let (s2, c2) = s1.addingReportingOverflow(carry)
        out[i + j] = s2
        carry = hi &+ (c1 ? 1 : 0) &+ (c2 ? 1 : 0)
      }
      out[i + rhs.limbs.count] &+= carry
    }
    return BigUInt(limbs: out)
  }

  static func % (lhs: BigUInt, rhs: BigUInt) -> BigUInt {
    precondition(!rhs.isZero, "Division by zero")
    if lhs < rhs { return lhs }
    var rem = BigUInt.zero
    for i in stride(from: lhs.bitWidth - 1, through: 0, by: -1) {
      rem = rem.shiftedLeft(by: 1)
      if lhs.bit(at: i) {
        if rem.limbs.isEmpty { rem.limbs = [1] } else { rem.limbs[0] |= 1 }
      }
      if rem >= rhs {
        rem = rem - rhs
      }
    }
    return rem
  }

  func shiftedLeft(by shift: Int) -> BigUInt {
    if isZero || shift == 0 { return self }
    let limbShift = shift / 64
    let bitShift = shift % 64
    var out = [UInt64](repeating: 0, count: limbs.count + limbShift + 1)
    if bitShift == 0 {
      for i in 0..<limbs.count { out[i + limbShift] = limbs[i] }
    } else {
      var carry: UInt64 = 0
      for i in 0..<limbs.count {
        out[i + limbShift] = (limbs[i] << bitShift) | carry
        carry = limbs[i] >> (64 - bitShift)
      }
      out[limbs.count + limbShift] = carry
    }
    return BigUInt(limbs: out)
  }

  func shiftedRight(by shift: Int) -> BigUInt {
    if isZero || shift == 0 { return self }
    let limbShift = shift / 64
    guard limbShift < limbs.count else { return .zero }
    let bitShift = shift % 64
    var out = [UInt64](repeating: 0, count: limbs.count - limbShift)
    if bitShift == 0 {
      for i in 0..<out.count { out[i] = limbs[i + limbShift] }
    } else {
      for i in 0..<out.count {
        let low = limbs[i + limbShift] >> bitShift
        let high = (i + limbShift + 1 < limbs.count) ? (limbs[i + limbShift + 1] << (64 - bitShift)) : 0
        out[i] = low | high
      }
    }
    return BigUInt(limbs: out)
  }

  static func modAdd(_ a: BigUInt, _ b: BigUInt, mod m: BigUInt) -> BigUInt {
    let s = a + b
    return s >= m ? s - m : s
  }

  static func modSub(_ a: BigUInt, _ b: BigUInt, mod m: BigUInt) -> BigUInt {
    return a >= b ? (a - b) : (a + m - b)
  }

  static func modMul(_ a: BigUInt, _ b: BigUInt, mod m: BigUInt) -> BigUInt {
    return (a * b) % m
  }

  static func modPow(_ base: BigUInt, _ exp: BigUInt, mod m: BigUInt) -> BigUInt {
    var result = BigUInt.one
    var b = base % m
    var e = exp
    while !e.isZero {
      if (e.limbs[0] & 1) == 1 {
        result = modMul(result, b, mod: m)
      }
      b = modMul(b, b, mod: m)
      e = e.shiftedRight(by: 1)
    }
    return result
  }

  static func modInv(_ a: BigUInt, prime p: BigUInt) -> BigUInt {
    // Fermat's Little Theorem: a^(p-2) mod p (valid for prime p)
    return modPow(a % p, p - BigUInt(2), mod: p)
  }
}

// MARK: - Short-Weierstrass Elliptic Curve (ICAO 9303 Standardized Curves)

struct ECPoint: Equatable {
  let x: BigUInt
  let y: BigUInt
  let isInfinity: Bool

  static let infinity = ECPoint(x: .zero, y: .zero, isInfinity: true)

  init(x: BigUInt, y: BigUInt, isInfinity: Bool = false) {
    self.x = x
    self.y = y
    self.isInfinity = isInfinity
  }

  func encodedUncompressed(fieldByteLength: Int) -> Data {
    var out = Data([0x04])
    out.append(x.toBigEndianBytes(length: fieldByteLength))
    out.append(y.toBigEndianBytes(length: fieldByteLength))
    return out
  }

  static func decodeUncompressed(_ data: Data, fieldByteLength: Int) throws -> ECPoint {
    guard data.count == 1 + 2 * fieldByteLength, data[data.startIndex] == 0x04 else {
      throw NSError(
        domain: "NovaDnieSigner",
        code: 201,
        userInfo: [NSLocalizedDescriptionKey: "Punto EC recibido no válido."]
      )
    }
    let xData = data.subdata(in: 1..<(1 + fieldByteLength))
    let yData = data.subdata(in: (1 + fieldByteLength)..<(1 + 2 * fieldByteLength))
    return ECPoint(x: BigUInt(bigEndianBytes: xData), y: BigUInt(bigEndianBytes: yData))
  }
}

struct ECCurve {
  let name: String
  let p: BigUInt
  let a: BigUInt
  let b: BigUInt
  let n: BigUInt
  let g: ECPoint
  let fieldByteLength: Int

  static func forIcaoParameterId(_ id: Int) -> ECCurve? {
    switch id {
    case 12: // NIST P-256 (secp256r1)
      return ECCurve(
        name: "NIST-P256",
        p: BigUInt(hex: "FFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFF"),
        a: BigUInt(hex: "FFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFC"),
        b: BigUInt(hex: "5AC635D8AA3A93E7B3EBBD55769886BC651D06B0CC53B0F63BCE3C3E27D2604B"),
        n: BigUInt(hex: "FFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551"),
        g: ECPoint(
          x: BigUInt(hex: "6B17D1F2E12C4247F8BCE6E563A440F277037D812DEB33A0F4A13945D898C296"),
          y: BigUInt(hex: "4FE342E2FE1A7F9B8EE7EB4A7C0F9E162BCE33576B315ECECBB6406837BF51F5")
        ),
        fieldByteLength: 32
      )
    case 13: // BrainpoolP256r1
      return ECCurve(
        name: "BrainpoolP256r1",
        p: BigUInt(hex: "A9FB57DBA1EEA9BC3E660A909D838D726E3BF623D52620282013481D1F6E5377"),
        a: BigUInt(hex: "7D5A0975FC2C3057EEF67530417AFFE7FB8055C126DC5C6CE94A4B44F330B5D9"),
        b: BigUInt(hex: "26DC5C6CE94A4B44F330B5D9BBD77CBF958416295CF7E1CE6BCCDC18FF8C07B6"),
        n: BigUInt(hex: "A9FB57DBA1EEA9BC3E660A909D838D718C397AA3B561A6F7901E0E82974856A7"),
        g: ECPoint(
          x: BigUInt(hex: "8BD2AEB9CB7E57CB2C4B482FFC81B7AFB9DE27E1E3BD23C23A4453BD9ACE3262"),
          y: BigUInt(hex: "547EF835C3DAC4FD97F8461A14611DC9C27745132DED8E545C1D54C72F046997")
        ),
        fieldByteLength: 32
      )
    case 15: // NIST P-384 (secp384r1)
      return ECCurve(
        name: "NIST-P384",
        p: BigUInt(hex: "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFFFF0000000000000000FFFFFFFF"),
        a: BigUInt(hex: "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFFFF0000000000000000FFFFFFFC"),
        b: BigUInt(hex: "B3312FA7E23EE7E4988E056BE3F82D19181D9C6EFE8141120314088F5013875AC656398D8A2ED19D2A85C8EDD3EC2AEF"),
        n: BigUInt(hex: "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFC7634D81F4372DDF581A0DB248B0A77AECEC196ACCC52973"),
        g: ECPoint(
          x: BigUInt(hex: "AA87CA22BE8B05378EB1C71EF320AD746E1D3B628BA79B9859F741E082542A385502F25DBF55296C3A545E3872760AB7"),
          y: BigUInt(hex: "3617DE4A96262C6F5D9E98BF9292DC29F8F41DBD289A147CE9DA3113B5F0B8C00A60B1CE1D7E819D7A431D7C90EA0E5F")
        ),
        fieldByteLength: 48
      )
    case 16: // BrainpoolP384r1
      return ECCurve(
        name: "BrainpoolP384r1",
        p: BigUInt(hex: "8CB91E82A3386D280F5D6F7E50E641DF152F7109ED5456B412B1DA197FB71123ACD3A729901D1A71874700133107EC53"),
        a: BigUInt(hex: "7BC382C63D8C150C3C72080ACE05AFA0C2BEA28E4FB22787139165EFBA91F90F8AA5814A503AD4EB04A8C7DD22CE2826"),
        b: BigUInt(hex: "04A8C7DD22CE28268B39B55416F0447C2FB77DE107DCD2A62E880EA53EEB62D57CB4390295DBC9943AB78696FA504C11"),
        n: BigUInt(hex: "8CB91E82A3386D280F5D6F7E50E641DF152F7109ED5456B31F166E6CAC0425A7CF3AB6AF6B7CD3103B883202E9046565"),
        g: ECPoint(
          x: BigUInt(hex: "1D1C64F068CF45FFA2A63A81B7C13F6B8847A3E77EF14FE3DB7FCAFE0CBD10E8E826E03436D646AAEF87B2E247D4AF1E"),
          y: BigUInt(hex: "8ABE1D7520F9C2A45CB1EB8E95CFD55262B70B29FEEC5864E19C054FF99129280E4646217791811142820341263C5315")
        ),
        fieldByteLength: 48
      )
    default:
      return nil
    }
  }

  func isOnCurve(_ pt: ECPoint) -> Bool {
    if pt.isInfinity { return false }
    let lhs = BigUInt.modMul(pt.y, pt.y, mod: p)
    let x2 = BigUInt.modMul(pt.x, pt.x, mod: p)
    let x3 = BigUInt.modMul(x2, pt.x, mod: p)
    let ax = BigUInt.modMul(a, pt.x, mod: p)
    let rhs = BigUInt.modAdd(BigUInt.modAdd(x3, ax, mod: p), b, mod: p)
    return lhs == rhs
  }

  func add(_ P: ECPoint, _ Q: ECPoint) -> ECPoint {
    if P.isInfinity { return Q }
    if Q.isInfinity { return P }
    if P.x == Q.x {
      if BigUInt.modAdd(P.y, Q.y, mod: p).isZero {
        return .infinity
      }
      return double(P)
    }
    let dy = BigUInt.modSub(Q.y, P.y, mod: p)
    let dx = BigUInt.modSub(Q.x, P.x, mod: p)
    let lambda = BigUInt.modMul(dy, BigUInt.modInv(dx, prime: p), mod: p)
    let x3 = BigUInt.modSub(BigUInt.modSub(BigUInt.modMul(lambda, lambda, mod: p), P.x, mod: p), Q.x, mod: p)
    let y3 = BigUInt.modSub(BigUInt.modMul(lambda, BigUInt.modSub(P.x, x3, mod: p), mod: p), P.y, mod: p)
    return ECPoint(x: x3, y: y3)
  }

  func double(_ P: ECPoint) -> ECPoint {
    if P.isInfinity || P.y.isZero { return .infinity }
    let x2 = BigUInt.modMul(P.x, P.x, mod: p)
    let threeX2 = BigUInt.modAdd(BigUInt.modAdd(x2, x2, mod: p), x2, mod: p)
    let num = BigUInt.modAdd(threeX2, a, mod: p)
    let den = BigUInt.modAdd(P.y, P.y, mod: p)
    let lambda = BigUInt.modMul(num, BigUInt.modInv(den, prime: p), mod: p)
    let x3 = BigUInt.modSub(BigUInt.modMul(lambda, lambda, mod: p), BigUInt.modAdd(P.x, P.x, mod: p), mod: p)
    let y3 = BigUInt.modSub(BigUInt.modMul(lambda, BigUInt.modSub(P.x, x3, mod: p), mod: p), P.y, mod: p)
    return ECPoint(x: x3, y: y3)
  }

  private struct JacobianPoint {
    let x: BigUInt
    let y: BigUInt
    let z: BigUInt
    static let infinity = JacobianPoint(x: .one, y: .one, z: .zero)
    var isInfinity: Bool { z.isZero }
  }

  private func jacobianDouble(_ P: JacobianPoint) -> JacobianPoint {
    if P.isInfinity || P.y.isZero { return .infinity }
    let y2 = BigUInt.modMul(P.y, P.y, mod: p)
    let y4 = BigUInt.modMul(y2, y2, mod: p)
    let x_y2 = BigUInt.modMul(P.x, y2, mod: p)
    let two_x_y2 = BigUInt.modAdd(x_y2, x_y2, mod: p)
    let S = BigUInt.modAdd(two_x_y2, two_x_y2, mod: p) // 4 * X * Y^2
    let x2 = BigUInt.modMul(P.x, P.x, mod: p)
    let three_x2 = BigUInt.modAdd(BigUInt.modAdd(x2, x2, mod: p), x2, mod: p)
    let z2 = BigUInt.modMul(P.z, P.z, mod: p)
    let z4 = BigUInt.modMul(z2, z2, mod: p)
    let M = BigUInt.modAdd(three_x2, BigUInt.modMul(a, z4, mod: p), mod: p) // 3*X^2 + a*Z^4
    let twoS = BigUInt.modAdd(S, S, mod: p)
    let x3 = BigUInt.modSub(BigUInt.modMul(M, M, mod: p), twoS, mod: p)
    let twoY4 = BigUInt.modAdd(y4, y4, mod: p)
    let fourY4 = BigUInt.modAdd(twoY4, twoY4, mod: p)
    let eightY4 = BigUInt.modAdd(fourY4, fourY4, mod: p)
    let y3 = BigUInt.modSub(BigUInt.modMul(M, BigUInt.modSub(S, x3, mod: p), mod: p), eightY4, mod: p)
    let yz = BigUInt.modMul(P.y, P.z, mod: p)
    let z3 = BigUInt.modAdd(yz, yz, mod: p)
    return JacobianPoint(x: x3, y: y3, z: z3)
  }

  private func jacobianAdd(_ P: JacobianPoint, _ Q: JacobianPoint) -> JacobianPoint {
    if P.isInfinity { return Q }
    if Q.isInfinity { return P }
    let z1z1 = BigUInt.modMul(P.z, P.z, mod: p)
    let z2z2 = BigUInt.modMul(Q.z, Q.z, mod: p)
    let u1 = BigUInt.modMul(P.x, z2z2, mod: p)
    let u2 = BigUInt.modMul(Q.x, z1z1, mod: p)
    let s1 = BigUInt.modMul(P.y, BigUInt.modMul(Q.z, z2z2, mod: p), mod: p)
    let s2 = BigUInt.modMul(Q.y, BigUInt.modMul(P.z, z1z1, mod: p), mod: p)
    if u1 == u2 {
      if s1 == s2 { return jacobianDouble(P) }
      return .infinity
    }
    let H = BigUInt.modSub(u2, u1, mod: p)
    let R = BigUInt.modSub(s2, s1, mod: p)
    let h2 = BigUInt.modMul(H, H, mod: p)
    let h3 = BigUInt.modMul(H, h2, mod: p)
    let u1h2 = BigUInt.modMul(u1, h2, mod: p)
    let twoU1h2 = BigUInt.modAdd(u1h2, u1h2, mod: p)
    let x3 = BigUInt.modSub(BigUInt.modSub(BigUInt.modMul(R, R, mod: p), h3, mod: p), twoU1h2, mod: p)
    let y3 = BigUInt.modSub(BigUInt.modMul(R, BigUInt.modSub(u1h2, x3, mod: p), mod: p), BigUInt.modMul(s1, h3, mod: p), mod: p)
    let z3 = BigUInt.modMul(BigUInt.modMul(P.z, Q.z, mod: p), H, mod: p)
    return JacobianPoint(x: x3, y: y3, z: z3)
  }

  private func toAffine(_ P: JacobianPoint) -> ECPoint {
    if P.isInfinity { return .infinity }
    let zInv = BigUInt.modInv(P.z, prime: p)
    let zInv2 = BigUInt.modMul(zInv, zInv, mod: p)
    let zInv3 = BigUInt.modMul(zInv2, zInv, mod: p)
    return ECPoint(
      x: BigUInt.modMul(P.x, zInv2, mod: p),
      y: BigUInt.modMul(P.y, zInv3, mod: p)
    )
  }

  func multiply(_ k: BigUInt, _ P: ECPoint) -> ECPoint {
    if P.isInfinity { return .infinity }
    var result = JacobianPoint.infinity
    var addend = JacobianPoint(x: P.x, y: P.y, z: .one)
    var scalar = k % n
    while !scalar.isZero {
      if (scalar.limbs[0] & 1) == 1 {
        result = jacobianAdd(result, addend)
      }
      addend = jacobianDouble(addend)
      scalar = scalar.shiftedRight(by: 1)
    }
    return toAffine(result)
  }

  func randomPrivateScalar() -> BigUInt {
    var bytes = [UInt8](repeating: 0, count: fieldByteLength)
    _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
    let candidate = BigUInt(bigEndianBytes: Data(bytes)) % (n - BigUInt(2))
    return candidate + BigUInt.one
  }
}

// MARK: - Symmetric Crypto (SHA-256, AES-256-CBC, AES-256-CMAC, ISO 7816-4 Padding)

enum DnieCrypto {
  static func sha256(_ data: Data) -> Data {
    Data(SHA256.hash(data: data))
  }

  /// ICAO 9303 KDF(secret, counter) using SHA-256 -> 32-byte AES-256 key.
  /// counter: 1 = K_enc, 2 = K_mac, 3 = K_pi (PACE)
  static func kdf256(secret: Data, counter: UInt32) -> Data {
    var input = secret
    var be = counter.bigEndian
    withUnsafeBytes(of: &be) { input.append(contentsOf: $0) }
    return sha256(input)
  }

  static func aesEncryptBlock(key: Data, block: Data) throws -> Data {
    var out = Data(count: kCCBlockSizeAES128)
    var outLen = 0
    let status = out.withUnsafeMutableBytes { outPtr in
      block.withUnsafeBytes { inPtr in
        key.withUnsafeBytes { keyPtr in
          CCCrypt(
            CCOperation(kCCEncrypt),
            CCAlgorithm(kCCAlgorithmAES),
            CCOptions(kCCOptionECBMode),
            keyPtr.baseAddress, key.count,
            nil,
            inPtr.baseAddress, block.count,
            outPtr.baseAddress, kCCBlockSizeAES128,
            &outLen
          )
        }
      }
    }
    guard status == kCCSuccess else {
      throw NSError(domain: "NovaDnieSigner", code: Int(status), userInfo: [NSLocalizedDescriptionKey: "Error AES-ECB."])
    }
    return out.prefix(outLen)
  }

  static func aesCbc(encrypt: Bool, key: Data, iv: Data, data: Data) throws -> Data {
    let bufferSize = data.count + kCCBlockSizeAES128
    var out = Data(count: bufferSize)
    var outLen = 0
    let status = out.withUnsafeMutableBytes { outPtr in
      data.withUnsafeBytes { inPtr in
        key.withUnsafeBytes { keyPtr in
          iv.withUnsafeBytes { ivPtr in
            CCCrypt(
              CCOperation(encrypt ? kCCEncrypt : kCCDecrypt),
              CCAlgorithm(kCCAlgorithmAES),
              CCOptions(0), // No padding (ISO 7816-4 padding handled explicitly)
              keyPtr.baseAddress, key.count,
              ivPtr.baseAddress,
              inPtr.baseAddress, data.count,
              outPtr.baseAddress, bufferSize,
              &outLen
            )
          }
        }
      }
    }
    guard status == kCCSuccess else {
      throw NSError(domain: "NovaDnieSigner", code: Int(status), userInfo: [NSLocalizedDescriptionKey: "Error AES-CBC."])
    }
    return out.prefix(outLen)
  }

  /// RFC 4493 AES-CMAC (16-byte tag; callers truncate to 8 bytes for PACE / SM DO8E).
  static func aesCmac(key: Data, message: Data) throws -> Data {
    let zeroBlock = Data(repeating: 0, count: 16)
    let L = try aesEncryptBlock(key: key, block: zeroBlock)
    let k1 = cmacSubkey(L)
    let k2 = cmacSubkey(k1)

    let blockCount = max(1, (message.count + 15) / 16)
    let lastComplete = (message.count > 0) && (message.count % 16 == 0)

    var lastBlock = Data(count: 16)
    if lastComplete {
      let slice = message.suffix(16)
      for i in 0..<16 { lastBlock[i] = slice[slice.startIndex + i] ^ k1[i] }
    } else {
      let remStart = (blockCount - 1) * 16
      let rem = remStart < message.count ? message.subdata(in: remStart..<message.count) : Data()
      var padded = rem
      padded.append(0x80)
      while padded.count < 16 { padded.append(0x00) }
      for i in 0..<16 { lastBlock[i] = padded[i] ^ k2[i] }
    }

    var x = Data(repeating: 0, count: 16)
    for b in 0..<(blockCount - 1) {
      let block = message.subdata(in: (b * 16)..<((b + 1) * 16))
      var y = Data(count: 16)
      for i in 0..<16 { y[i] = x[i] ^ block[i] }
      x = try aesEncryptBlock(key: key, block: y)
    }
    var y = Data(count: 16)
    for i in 0..<16 { y[i] = x[i] ^ lastBlock[i] }
    return try aesEncryptBlock(key: key, block: y)
  }

  private static func cmacSubkey(_ input: Data) -> Data {
    var out = [UInt8](repeating: 0, count: 16)
    var carry: UInt8 = 0
    for i in stride(from: 15, through: 0, by: -1) {
      let b = input[i]
      out[i] = (b << 1) | carry
      carry = (b & 0x80) != 0 ? 1 : 0
    }
    if (input[0] & 0x80) != 0 {
      out[15] ^= 0x87
    }
    return Data(out)
  }

  static func padIso7816(_ data: Data, blockSize: Int = 16) -> Data {
    var out = data
    out.append(0x80)
    while out.count % blockSize != 0 {
      out.append(0x00)
    }
    return out
  }

  static func unpadIso7816(_ data: Data) throws -> Data {
    var idx = data.count - 1
    while idx >= 0 && data[idx] == 0x00 { idx -= 1 }
    guard idx >= 0 && data[idx] == 0x80 else {
      throw NSError(domain: "NovaDnieSigner", code: 204, userInfo: [NSLocalizedDescriptionKey: "Padding ISO 7816-4 inválido."])
    }
    return data.prefix(idx)
  }
}
