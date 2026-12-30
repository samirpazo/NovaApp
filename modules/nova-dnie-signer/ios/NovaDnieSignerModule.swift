import ExpoModulesCore

public class NovaDnieSignerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NovaDnieSigner")

    Events("onStageChange")

    Function("isSupported") { () -> Bool in
      return false
    }

    AsyncFunction("getNfcStatus") { () -> [String: Bool] in
      return ["available": false, "enabled": false]
    }

    AsyncFunction("openNfcSettings") { () -> Bool in
      return false
    }

    AsyncFunction("setScreenSecure") { (_: Bool) -> Bool in
      return false
    }

    AsyncFunction("hasSavedCan") { (_: String) -> Bool in
      return false
    }

    AsyncFunction("saveCan") { (_: String, _: String) -> Bool in
      throw NSError(domain: "NovaDnieSigner", code: 1, userInfo: [NSLocalizedDescriptionKey: "Firma NFC con DNIe disponible actualmente en Android."])
    }

    AsyncFunction("deleteCan") { (_: String) -> Bool in
      return false
    }

    AsyncFunction("cancel") { () -> Bool in
      return true
    }

    AsyncFunction("signPdf") { (_: [String: Any?]) -> [String: String] in
      throw NSError(domain: "NovaDnieSigner", code: 1, userInfo: [NSLocalizedDescriptionKey: "Firma NFC con DNIe disponible actualmente en Android."])
    }
  }
}
