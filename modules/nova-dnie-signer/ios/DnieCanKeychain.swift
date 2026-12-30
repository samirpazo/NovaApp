import Foundation
import Security

enum DnieCanKeychain {
  private static let service = "pe.novacore.novaapp.dnie.can"

  private static func validateDni(_ dni: String) throws {
    guard dni.count == 8, dni.allSatisfy({ $0.isASCII && $0.isNumber }) else {
      throw NSError(
        domain: "NovaDnieSigner",
        code: 101,
        userInfo: [NSLocalizedDescriptionKey: "El DNI debe tener 8 dígitos."]
      )
    }
  }

  private static func validateCan(_ can: String) throws {
    guard can.count == 6, can.allSatisfy({ $0.isASCII && $0.isNumber }) else {
      throw NSError(
        domain: "NovaDnieSigner",
        code: 102,
        userInfo: [NSLocalizedDescriptionKey: "El CAN debe tener 6 dígitos."]
      )
    }
  }

  static func hasSavedCan(dni: String) -> Bool {
    return getSavedCan(dni: dni) != nil
  }

  static func getSavedCan(dni: String) -> String? {
    guard dni.count == 8, dni.allSatisfy({ $0.isASCII && $0.isNumber }) else {
      return nil
    }
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: dni,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    guard status == errSecSuccess,
          let data = item as? Data,
          let value = String(data: data, encoding: .utf8),
          value.count == 6,
          value.allSatisfy({ $0.isASCII && $0.isNumber }) else {
      return nil
    }
    return value
  }

  static func saveCan(dni: String, can: String) throws {
    try validateDni(dni)
    try validateCan(can)
    let data = Data(can.utf8)

    let deleteQuery: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: dni,
    ]
    SecItemDelete(deleteQuery as CFDictionary)

    let addQuery: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: dni,
      kSecValueData as String: data,
      kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
    ]
    let status = SecItemAdd(addQuery as CFDictionary, nil)
    guard status == errSecSuccess else {
      throw NSError(
        domain: "NovaDnieSigner",
        code: Int(status),
        userInfo: [NSLocalizedDescriptionKey: "No se pudo guardar el CAN en el Llavero de iOS."]
      )
    }
  }

  static func deleteCan(dni: String) {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: dni,
    ]
    SecItemDelete(query as CFDictionary)
  }
}
