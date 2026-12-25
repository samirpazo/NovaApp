# Paquete de Publicación en Google Play — Nova App y AvoPrime App

Todos los recursos gráficos, fichas de tienda y requisitos técnicos para subir **Nova App**, **AvoPrime App** y configurar el perfil de desarrollador de **NovaCore Digital Perú** en Google Play Console.

## 1. Estructura del paquete
```text
store-assets/google-play/
├── README.md                              ← Esta guía y checklist técnico
├── novacore-developer/                    ← Perfil público NovaCore Digital Perú
│   ├── logo-corporativo-512x512.png       (512×512, PNG 32-bit RGBA)
│   ├── portada-corporativa-4096x2304.png  (4096×2304, PNG 24-bit RGB, sin alfa)
│   └── perfil-desarrollador.md
├── nova-app/                              ← Ficha y recursos Nova App (#002aff)
│   ├── icon-512x512.png                   (512×512, PNG 32-bit RGBA, sin redondeo ni sombra)
│   ├── feature-graphic-1024x500.png       (1024×500, PNG 24-bit RGB, centrado)
│   ├── phone/                             (6 capturas 1080×1920, PNG 24-bit RGB)
│   ├── tablet-7/                          (4 capturas 1920×1080, PNG 24-bit RGB)
│   ├── tablet-10/                         (4 capturas 1920×1080, PNG 24-bit RGB)
│   └── ficha-google-play.md
└── avoprime-app/                          ← Ficha y recursos AvoPrime App (#073E1E)
    ├── icon-512x512.png                   (512×512, PNG 32-bit RGBA, sin redondeo ni sombra)
    ├── feature-graphic-1024x500.png       (1024×500, PNG 24-bit RGB, centrado)
    ├── phone/                             (6 capturas 1080×1920, PNG 24-bit RGB)
    ├── tablet-7/                          (4 capturas 1920×1080, PNG 24-bit RGB)
    ├── tablet-10/                         (4 capturas 1920×1080, PNG 24-bit RGB)
    └── ficha-google-play.md
```

> Para regenerar todas las imágenes si cambias un color, logo o texto:
> ```bash
> node scripts/generate-play-store-assets.mjs
> ```

---

## 2. Checklist técnico de compilación `.aab` (Android 16 / 16 KB / Play App Signing)

### A. Estado actual de `NovaApp`
- **Expo SDK:** `~55.0.31` · **React Native:** `0.83.10` · **NDK / 16 KB:** React Native 0.83 + Expo 55 ya soportan alineación de páginas de memoria de **16 KB** en arquitecturas 64 bits (`arm64-v8a`, `x86_64`).
- **Configuración recomendada en `app.json` → `expo-build-properties`:**
  Asegurar explícitamente antes del build de producción:
  ```json
  [
    "expo-build-properties",
    {
      "android": {
        "compileSdkVersion": 36,
        "targetSdkVersion": 36,
        "minSdkVersion": 24
      },
      "ios": {
        "deploymentTarget": "16.0"
      }
    }
  ]
  ```
- **Paquete Android (`applicationId`) único por app:**
  - `Nova App`: `com.novateam.novaapp` (actual en `app.json`).
  - `AvoPrime App`: definir un `package` propio y exclusivo (ej. `com.avofruit.avoprimeapp`) antes de subir su primer `.aab`, ya que Google Play no permite dos apps con el mismo `applicationId`.
- **Verificación de alineación de 16 KB en el `.aab` generado:**
  Tras compilar el `.aab` (`./gradlew bundleRelease` o `eas build -p android --profile production`), verificar las librerías nativas `.so` de `arm64-v8a` con `llvm-objdump -p <lib>.so | grep LOAD` o el **APK Analyzer** de Android Studio (deben mostrar `align 2**14` = `16384`).
- **Play App Signing:**
  Habilitar **Play App Signing** en Google Play Console al crear cada app y firmar los `.aab` locales con la *upload key* (keystore de subida resguardado fuera del repositorio).

### B. Checklist previo al envío a revisión (Cuenta empresarial)
- [ ] Subir `.aab` a **Prueba interna (Internal testing)** y verificar instalación, login, GPS en visita técnica y sincronización offline en un dispositivo físico Android.
- [ ] Confirmar URL pública de **Política de privacidad** accesible sin iniciar sesión (y enlazada desde Perfil en la app).
- [ ] Completar **Seguridad de los datos (Data Safety)**, **Permisos**, **Sin anuncios**, **Clasificación de contenido IARC** y **Público objetivo (+18)**.
- [ ] Crear **cuenta demo dedicada** con datos ficticios (sin DNI ni datos reales de clientes) y cargarla en *Acceso a la aplicación* para los revisores.
- [ ] *(Cuando se publique Nova Connect)*: mantener habilitada la solicitud de eliminación de cuenta dentro de la app y la página web pública correspondiente.
