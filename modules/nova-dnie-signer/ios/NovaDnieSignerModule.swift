import CoreNFC
import ExpoModulesCore
import Foundation
import UIKit

private final class CoreNfcIso7816Transport: DnieApduTransport {
  private let tag: NFCISO7816Tag

  init(tag: NFCISO7816Tag) {
    self.tag = tag
  }

  func transmit(_ command: Data) async throws -> Data {
    guard let apdu = NFCISO7816APDU(data: command) else {
      throw NSError(
        domain: "NovaDnieSigner",
        code: 701,
        userInfo: [NSLocalizedDescriptionKey: "Comando APDU mal formado."]
      )
    }
    return try await withCheckedThrowingContinuation { continuation in
      tag.sendCommand(apdu: apdu) { responseData, sw1, sw2, error in
        if let error = error {
          continuation.resume(throwing: error)
          return
        }
        var combined = responseData
        combined.append(sw1)
        combined.append(sw2)
        continuation.resume(returning: combined)
      }
    }
  }
}

private final class DnieNfcSessionCoordinator: NSObject, NFCTagReaderSessionDelegate {
  private var session: NFCTagReaderSession?
  private var pendingContinuation: CheckedContinuation<[String: String], Error>?
  private var completed = false
  private let lock = NSLock()

  private let inputPdf: Data
  private let outputUrl: URL
  private let expectedDni: String
  private let placement: PdfSignaturePlacement
  private let maxInputBytes: Int
  private let maxOutputBytes: Int
  private let can: String
  private let pin: String
  private let onStage: (Int, String) -> Void

  init(
    inputPdf: Data,
    outputUrl: URL,
    expectedDni: String,
    placement: PdfSignaturePlacement,
    maxInputBytes: Int,
    maxOutputBytes: Int,
    can: String,
    pin: String,
    onStage: @escaping (Int, String) -> Void
  ) {
    self.inputPdf = inputPdf
    self.outputUrl = outputUrl
    self.expectedDni = expectedDni
    self.placement = placement
    self.maxInputBytes = maxInputBytes
    self.maxOutputBytes = maxOutputBytes
    self.can = can
    self.pin = pin
    self.onStage = onStage
  }

  func start() async throws -> [String: String] {
    guard NFCTagReaderSession.readingAvailable else {
      throw NSError(
        domain: "NovaDnieSigner",
        code: 702,
        userInfo: [NSLocalizedDescriptionKey: "Este dispositivo iOS no cuenta con lectura NFC disponible."]
      )
    }
    return try await withCheckedThrowingContinuation { continuation in
      self.pendingContinuation = continuation
      let readerSession = NFCTagReaderSession(pollingOption: .iso14443, delegate: self, queue: nil)
      readerSession?.alertMessage = "Acerca tu DNIe a la parte superior del iPhone y mantenlo quieto."
      self.session = readerSession
      self.onStage(0, "Acerca tu DNIe a la parte superior del iPhone y mantenlo quieto")
      readerSession?.begin()
    }
  }

  func cancel() {
    session?.invalidate()
    finish(with: .failure(NSError(
      domain: "NovaDnieSigner",
      code: 703,
      userInfo: [NSLocalizedDescriptionKey: "Firma cancelada por el usuario."]
    )))
  }

  private func finish(with result: Result<[String: String], Error>) {
    lock.lock()
    guard !completed else {
      lock.unlock()
      return
    }
    completed = true
    let cont = pendingContinuation
    pendingContinuation = nil
    session = nil
    lock.unlock()
    cont?.resume(with: result)
  }

  func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {}

  func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: Error) {
    finish(with: .failure(error))
  }

  func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
    guard let firstTag = tags.first, case let .iso7816(isoTag) = firstTag else {
      session.invalidate(errorMessage: "Tarjeta no compatible. Acerca tu DNIe peruano.")
      return
    }

    session.connect(to: firstTag) { [weak self] connectError in
      guard let self = self else { return }
      if let connectError = connectError {
        session.invalidate(errorMessage: "No se pudo conectar con el DNIe.")
        self.finish(with: .failure(connectError))
        return
      }

      Task {
        do {
          let transport = CoreNfcIso7816Transport(tag: isoTag)
          let signed = try await DniePaceEngine.signPdf(
            transport: transport,
            inputPdf: self.inputPdf,
            outputPath: self.outputUrl,
            expectedDni: self.expectedDni,
            placement: self.placement,
            maxInputBytes: self.maxInputBytes,
            maxOutputBytes: self.maxOutputBytes,
            can: self.can,
            pin: self.pin,
            onStage: { stage, label in
              session.alertMessage = label
              self.onStage(stage, label)
            }
          )
          session.alertMessage = "Documento firmado correctamente."
          session.invalidate()
          self.finish(with: .success([
            "outputPath": signed.outputPath,
            "sha256": signed.sha256,
            "message": signed.message,
          ]))
        } catch {
          session.invalidate(errorMessage: error.localizedDescription)
          self.finish(with: .failure(error))
        }
      }
    }
  }
}

public class NovaDnieSignerModule: Module {
  private var activeCoordinator: DnieNfcSessionCoordinator?

  public func definition() -> ModuleDefinition {
    Name("NovaDnieSigner")

    Events("onStageChange")

    Function("isSupported") { () -> Bool in
      return NFCTagReaderSession.readingAvailable
    }

    AsyncFunction("getNfcStatus") { () -> [String: Bool] in
      let available = NFCTagReaderSession.readingAvailable
      return ["available": available, "enabled": available]
    }

    AsyncFunction("openNfcSettings") { () -> Bool in
      await MainActor.run {
        if let url = URL(string: UIApplication.openSettingsURLString) {
          UIApplication.shared.open(url)
        }
      }
      return true
    }

    AsyncFunction("setScreenSecure") { (_: Bool) -> Bool in
      // iOS does not expose FLAG_SECURE; screen recording protection is handled at OS level.
      return true
    }

    AsyncFunction("hasSavedCan") { (dni: String) -> Bool in
      return DnieCanKeychain.hasSavedCan(dni: dni)
    }

    AsyncFunction("saveCan") { (dni: String, can: String) -> Bool in
      try DnieCanKeychain.saveCan(dni: dni, can: can)
      return true
    }

    AsyncFunction("deleteCan") { (dni: String) -> Bool in
      DnieCanKeychain.deleteCan(dni: dni)
      return true
    }

    AsyncFunction("cancel") { () -> Bool in
      self.activeCoordinator?.cancel()
      self.activeCoordinator = nil
      return true
    }

    AsyncFunction("signPdf") { (options: [String: Any?]) async throws -> [String: String] in
      let inputPath = ((options["inputPath"] as? String) ?? "").replacingOccurrences(of: "file://", with: "")
      let outputPath = ((options["outputPath"] as? String) ?? "").replacingOccurrences(of: "file://", with: "")
      let expectedDni = ((options["expectedDni"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      let providedCan = (options["can"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
      let pin = ((options["pin"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)

      let page = (options["page"] as? NSNumber)?.intValue ?? 0
      let x = (options["x"] as? NSNumber)?.floatValue ?? 0
      let y = (options["y"] as? NSNumber)?.floatValue ?? 0
      let width = (options["width"] as? NSNumber)?.floatValue ?? 0.36
      let height = (options["height"] as? NSNumber)?.floatValue ?? 0.1
      let angle = (options["angle"] as? NSNumber)?.intValue ?? 0
      let maxInputBytes = (options["maxInputBytes"] as? NSNumber)?.intValue ?? (10 * 1024 * 1024)
      let maxOutputBytes = (options["maxOutputBytes"] as? NSNumber)?.intValue ?? (12 * 1024 * 1024)

      let resolvedCan: String
      if let c = providedCan, !c.isEmpty {
        resolvedCan = c
      } else if let saved = DnieCanKeychain.getSavedCan(dni: expectedDni) {
        resolvedCan = saved
      } else {
        throw NSError(
          domain: "NovaDnieSigner",
          code: 704,
          userInfo: [NSLocalizedDescriptionKey: "Ingresa o guarda el CAN de 6 dígitos de tu DNIe."]
        )
      }

      let inputUrl = URL(fileURLWithPath: inputPath)
      let outputUrl = URL(fileURLWithPath: outputPath)
      let inputPdf = try Data(contentsOf: inputUrl)

      let placement = PdfSignaturePlacement(
        page: page,
        x: x,
        y: y,
        width: width,
        height: height,
        angle: angle
      )

      let coordinator = DnieNfcSessionCoordinator(
        inputPdf: inputPdf,
        outputUrl: outputUrl,
        expectedDni: expectedDni,
        placement: placement,
        maxInputBytes: maxInputBytes,
        maxOutputBytes: maxOutputBytes,
        can: resolvedCan,
        pin: pin,
        onStage: { [weak self] stage, label in
          self?.sendEvent("onStageChange", ["stage": stage, "label": label])
        }
      )

      self.activeCoordinator = coordinator
      defer { self.activeCoordinator = nil }
      return try await coordinator.start()
    }
  }
}
