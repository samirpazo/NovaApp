package expo.modules.novadniesigner

import android.app.Activity
import android.content.Intent
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.nfc.tech.IsoDep
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.WindowManager
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.novadniesigner.core.DnieSignerFacade
import java.io.File
import java.nio.charset.StandardCharsets
import java.util.Arrays
import java.util.concurrent.atomic.AtomicBoolean

class NovaDnieSignerModule : Module() {
  private val active = AtomicBoolean(false)
  private val busy = AtomicBoolean(false)
  private val mainHandler = Handler(Looper.getMainLooper())
  private var pdfBoxInitialized = false
  private var pendingPromise: Promise? = null
  private var activeIsoDep: IsoDep? = null
  private var timeoutRunnable: Runnable? = null

  private fun ensurePdfBox() {
    if (!pdfBoxInitialized) {
      appContext.reactContext?.let {
        PDFBoxResourceLoader.init(it.applicationContext)
        pdfBoxInitialized = true
      }
    }
  }

  private fun cleanupNfc(activity: Activity?) {
    timeoutRunnable?.let { mainHandler.removeCallbacks(it) }
    timeoutRunnable = null
    active.set(false)
    try {
      activeIsoDep?.close()
    } catch (_: Exception) {}
    activeIsoDep = null
    if (activity != null) {
      mainHandler.post {
        try {
          NfcAdapter.getDefaultAdapter(activity)?.disableReaderMode(activity)
        } catch (_: Exception) {}
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("NovaDnieSigner")

    Events("onStageChange")

    OnActivityEntersBackground {
      if (active.get()) {
        val promise = pendingPromise
        pendingPromise = null
        cleanupNfc(appContext.currentActivity)
        promise?.reject("ERR_CANCELLED", "Operación cancelada al cambiar de pantalla.", null)
      }
    }

    Function("isSupported") {
      val ctx = appContext.reactContext ?: return@Function false
      NfcAdapter.getDefaultAdapter(ctx) != null
    }

    AsyncFunction("getNfcStatus") {
      val ctx = appContext.reactContext
      val adapter = ctx?.let { NfcAdapter.getDefaultAdapter(it) }
      mapOf(
        "available" to (adapter != null),
        "enabled" to (adapter?.isEnabled == true)
      )
    }

    AsyncFunction("openNfcSettings") {
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      activity.startActivity(Intent(Settings.ACTION_NFC_SETTINGS))
      true
    }

    AsyncFunction("setScreenSecure") { secure: Boolean ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      mainHandler.post {
        if (secure) {
          activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
          activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
      }
      true
    }

    AsyncFunction("hasSavedCan") { dni: String ->
      val ctx = appContext.reactContext ?: throw IllegalStateException("Contexto Android no disponible.")
      DnieSignerFacade.hasSavedCan(ctx, dni)
    }

    AsyncFunction("saveCan") { dni: String, can: String ->
      val ctx = appContext.reactContext ?: throw IllegalStateException("Contexto Android no disponible.")
      DnieSignerFacade.saveCan(ctx, dni, can)
      true
    }

    AsyncFunction("deleteCan") { dni: String ->
      val ctx = appContext.reactContext ?: throw IllegalStateException("Contexto Android no disponible.")
      DnieSignerFacade.deleteCan(ctx, dni)
      true
    }

    AsyncFunction("cancel") {
      val promise = pendingPromise
      pendingPromise = null
      cleanupNfc(appContext.currentActivity)
      promise?.reject("ERR_CANCELLED", "Firma cancelada por el usuario.", null)
      true
    }

    AsyncFunction("signPdf") { options: Map<String, Any?>, promise: Promise ->
      val activity = appContext.currentActivity
      val ctx = appContext.reactContext
      if (activity == null || ctx == null) {
        promise.reject("ERR_NO_ACTIVITY", "Actividad Android no disponible.", null)
        return@AsyncFunction
      }
      val adapter = NfcAdapter.getDefaultAdapter(activity)
      if (adapter == null) {
        promise.reject("ERR_NO_NFC", "Este dispositivo no cuenta con NFC.", null)
        return@AsyncFunction
      }
      if (!adapter.isEnabled) {
        promise.reject("ERR_NFC_DISABLED", "Activa NFC en los ajustes del teléfono antes de firmar.", null)
        return@AsyncFunction
      }
      if (!active.compareAndSet(false, true)) {
        promise.reject("ERR_BUSY", "Ya existe una lectura NFC en curso.", null)
        return@AsyncFunction
      }

      ensurePdfBox()

      val inputPath = (options["inputPath"] as? String)?.removePrefix("file://") ?: ""
      val outputPath = (options["outputPath"] as? String)?.removePrefix("file://") ?: ""
      val expectedDni = (options["expectedDni"] as? String)?.trim() ?: ""
      val providedCan = (options["can"] as? String)?.trim()
      val pin = (options["pin"] as? String)?.trim() ?: ""
      val page = (options["page"] as? Number)?.toInt() ?: 0
      val x = (options["x"] as? Number)?.toFloat() ?: 0f
      val y = (options["y"] as? Number)?.toFloat() ?: 0f
      val width = (options["width"] as? Number)?.toFloat() ?: 0.3f
      val height = (options["height"] as? Number)?.toFloat() ?: 0.1f
      val angle = (options["angle"] as? Number)?.toInt() ?: 0
      val maxInputBytes = (options["maxInputBytes"] as? Number)?.toInt() ?: (10 * 1024 * 1024)
      val maxOutputBytes = (options["maxOutputBytes"] as? Number)?.toInt() ?: (12 * 1024 * 1024)

      val resolvedCan = try {
        if (!providedCan.isNullOrEmpty()) providedCan else DnieSignerFacade.getSavedCan(ctx, expectedDni)
      } catch (e: Exception) {
        active.set(false)
        promise.reject("ERR_CAN", "No se pudo leer el CAN guardado.", e)
        return@AsyncFunction
      }

      if (resolvedCan.isNullOrEmpty() || !resolvedCan.matches(Regex("[0-9]{6}"))) {
        active.set(false)
        promise.reject("ERR_CAN", "Ingresa o guarda el CAN de 6 dígitos de tu DNIe.", null)
        return@AsyncFunction
      }
      if (!pin.matches(Regex("[0-9]{6}"))) {
        active.set(false)
        promise.reject("ERR_PIN", "El PIN debe tener 6 dígitos.", null)
        return@AsyncFunction
      }

      val inputFile = File(inputPath)
      val outputFile = File(outputPath)
      if (!inputFile.exists() || inputFile.length() == 0L) {
        active.set(false)
        promise.reject("ERR_FILE", "El PDF de entrada no existe o está vacío.", null)
        return@AsyncFunction
      }

      val canBytes = resolvedCan.toByteArray(StandardCharsets.US_ASCII)
      val pinBytes = pin.toByteArray(StandardCharsets.US_ASCII)
      pendingPromise = promise
      busy.set(false)

      val timeout = Runnable {
        if (active.get() && !busy.get()) {
          val p = pendingPromise
          pendingPromise = null
          Arrays.fill(canBytes, 0)
          Arrays.fill(pinBytes, 0)
          cleanupNfc(activity)
          p?.reject("ERR_TIMEOUT", "Tiempo de espera NFC agotado. Acerca tu DNIe e inténtalo de nuevo.", null)
        }
      }
      timeoutRunnable = timeout
      mainHandler.postDelayed(timeout, 60_000L)

      sendEvent("onStageChange", mapOf("stage" to 0, "label" to "Acerca tu DNIe a la parte posterior del teléfono"))

      val callback = NfcAdapter.ReaderCallback { tag: Tag ->
        if (!active.get() || !busy.compareAndSet(false, true)) return@ReaderCallback
        timeoutRunnable?.let { mainHandler.removeCallbacks(it) }
        val isoDep = IsoDep.get(tag)
        if (isoDep == null) {
          busy.set(false)
          return@ReaderCallback
        }
        activeIsoDep = isoDep
        try {
          isoDep.timeout = 8_000
          isoDep.connect()
          val result = DnieSignerFacade.signPdfWithIsoDep(
            isoDep,
            inputFile,
            outputFile,
            expectedDni,
            page,
            x,
            y,
            width,
            height,
            angle,
            maxInputBytes,
            maxOutputBytes,
            canBytes,
            pinBytes,
            { stage ->
              val label = when (stage) {
                1 -> "Estableciendo canal seguro PACE..."
                2 -> "Leyendo certificado del DNIe..."
                3 -> "Verificando PIN y firmando documento..."
                4 -> "Verificando integridad y guardando PDF..."
                else -> "Procesando..."
              }
              sendEvent("onStageChange", mapOf("stage" to stage, "label" to label))
            },
            { active.get() }
          )

          val p = pendingPromise
          pendingPromise = null
          cleanupNfc(activity)

          if (result.success) {
            p?.resolve(
              mapOf(
                "outputPath" to outputFile.absolutePath,
                "sha256" to (result.outputSha256 ?: ""),
                "message" to result.message
              )
            )
          } else {
            p?.reject("ERR_SIGN_FAILED", result.message, null)
          }
        } catch (e: Exception) {
          val p = pendingPromise
          pendingPromise = null
          cleanupNfc(activity)
          p?.reject("ERR_NFC", e.message ?: "Error durante la lectura NFC del DNIe.", e)
        } finally {
          Arrays.fill(canBytes, 0)
          Arrays.fill(pinBytes, 0)
          busy.set(false)
        }
      }

      mainHandler.post {
        try {
          adapter.enableReaderMode(
            activity,
            callback,
            NfcAdapter.FLAG_READER_NFC_A or
              NfcAdapter.FLAG_READER_NFC_B or
              NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK,
            null
          )
        } catch (e: Exception) {
          Arrays.fill(canBytes, 0)
          Arrays.fill(pinBytes, 0)
          val p = pendingPromise
          pendingPromise = null
          cleanupNfc(activity)
          p?.reject("ERR_NFC_INIT", "No se pudo iniciar el lector NFC.", e)
        }
      }
    }
  }
}
