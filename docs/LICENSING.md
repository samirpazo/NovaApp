# Licencia móvil y permisos offline

Estado: implementación en worktree; pendiente compilar, probar criptografía cruzada y validar en Android/iOS reales. No desplegar ni activar hasta completar esas comprobaciones.

## Activación coordinada

El build público `EXPO_PUBLIC_LICENSE_ENFORCEMENT=true` activa las comprobaciones locales. Ausente o distinto de `true` conserva el comportamiento de clientes anteriores. `EXPO_PUBLIC_LICENSE_KEYS_JSON` contiene un objeto JSON kid → PEM público del proveedor; nunca contiene claves privadas. Backend y app deben activarse coordinadamente; una app antigua desconectada no recibe retrospectivamente esta restricción. No activar backend hasta distribuir la versión compatible y cerrar el período de migración.

Con la función activa, una licencia no verificable, ausente o vencida bloquea nuevas escrituras y sincronización ordinaria. No elimina sesión, WatermelonDB, cola ni borradores. El arranque mantiene acceso de lectura a los datos y muestra un aviso. Renovar no requiere volver a escribir contraseña mientras la credencial del servidor sea recuperable. El respaldo local existente continúa disponible.

## Firmas y dispositivo

`modules/nova-license-crypto` usa Expo Modules API local sin dependencias nuevas. Android firma con una clave P-256 en AndroidKeyStore; iOS usa SecKey, Keychain `WhenUnlockedThisDeviceOnly` y Secure Enclave en dispositivo real. No expone una función para exportar la clave privada. El simulador iOS no demuestra resistencia de hardware. AndroidKeyStore no garantiza StrongBox en todos los equipos.

Las claves se separan por hash de API URL + UsrID. La licencia del proveedor se verifica únicamente contra claves públicas fijadas en el build. Luego se verifica el permiso con la clave de instalación certificada en esa licencia. El permiso exige versión, usuario, instalación, licencia, huella SHA256 de SPKI DER del dispositivo y vigencia dentro de los límites firmados. ES256 usa firmas JWS P1363 de 64 bytes; las plataformas convierten a/desde DER internamente.

POST `/SecLicense/Challenge` envía `PublicKeyPem`; devuelve `DeviceId` y un reto de un uso. POST `/SecLicense/Lease` envía `DeviceId`, `Challenge` y su firma base64 estándar. El servidor guarda el vencimiento antes de responder para no liberar una plaza cuyo permiso se entregó pese a perderse la respuesta.

Los documentos públicos firmados se conservan en un archivo privado del sandbox, separado por hash de cuenta e instalación. El ancla temporal pequeña permanece en SecureStore; no se guardan claves privadas ni tokens en el archivo. Se revalida la cadena al cargar; un archivo corrupto o un ancla ausente bloquean la licencia y permiten renovación, conservando la base de negocio. Así no se supera SecureStore con documentos grandes.

## Operación

Renovación oportunista al arrancar, volver a primer plano y cada minuto de primer plano; si el último permiso se renovó hace menos de un día no solicita otro. Después de un fallo espera al menos un minuto. Un fallo de red conserva un permiso todavía válido. Siete días antes del vencimiento el aviso muestra la fecha exacta.

Guardar programación, eliminar programación, guardar visita, conservar conflicto local y Push comprueban licencia y el módulo `OperationsAgr`. Una edición que cruza el vencimiento conserva el formulario y sus cambios en memoria; no se borra el borrador por el error. La recuperación de pendientes vencidos exige autorización acotada backend y está separada de la sincronización ordinaria.

No se ofrece reasignación inmediata de una plaza móvil cuyo permiso anterior sigue vigente offline. El administrador ve la fecha de liberación en Nova Web. No confundir licencia retirada con cuenta desactivada: esta última sigue las reglas de revocación de confianza local existentes.

## Validación pendiente

- Pruebas de política preparadas en `__tests__/licensing-policy-test.ts`.
- Typecheck ejecutado correctamente después de la auditoría. Cinco suites Jest focalizadas de licenciamiento: 22 pruebas correctas. No equivale a la suite completa ni a validación nativa.
- El resolver de Expo Modules detectó NovaLicenseCrypto para Android e iOS. Falta compilar nativo y comprobar el flujo P-256 de extremo a extremo contra .NET; Expo Go no contiene este módulo.
- Validar permisos/reinstalación/cambio de cuenta, almacenamiento por tamaño, reloj atrasado, reinicios y arranque sin red.
- NovaApp web usa WebCrypto ES256 y conserva una CryptoKey privada no exportable en IndexedDB por cuenta. Solo exporta la clave pública SPKI. Requiere HTTPS, SubtleCrypto e IndexedDB; sin ellos falla cerrado. Probar persistencia real, pestañas concurrentes y limpieza de datos del navegador antes de activar. Limpiar IndexedDB pierde la identidad de dispositivo y exige nuevo enrolamiento; no libera automáticamente la reserva offline anterior.
- No se promete protección absoluta ante cliente modificado, backups/claves del servidor clonados o reloj manipulado; un móvil offline no recibe revocación inmediata.

Fuentes oficiales consultadas: [Expo Crypto SDK55](https://docs.expo.dev/versions/v55.0.0/sdk/crypto/), [módulos locales Expo](https://docs.expo.dev/modules/get-started/), [autolinking](https://docs.expo.dev/modules/autolinking/). Crypto SDK55 ofrece hashes/AES y no sustituye firma ECDSA con clave de dispositivo.

### Recuperación asistida de pendientes

El operador puede emitir un permiso backend mediante `/SecLicense/Recovery`, acotado a usuario, ruta, hash SHA256 del cuerpo y vencimiento corto. El header es `X-Nova-License-Recovery`. Esta versión móvil no acepta tokens sueltos ni abre Push vencido: el operador usa el respaldo de pendientes para preparar y autorizar el lote exacto, manteniendo permisos y conflictos. Recuperación multipart de evidencias necesita el procedimiento del backend; el respaldo local se conserva aunque no se haya autorizado todavía la carga. La UI no debe afirmar que un respaldo equivale a una sincronización completada.

Comprobaciones ligeras realizadas: sintaxis de 19 archivos TS/TSX con TypeScript transpileModule, nueve asserts ejecutables de política e identidad, ocho asserts JSON estricto, seis asserts WebCrypto ES256 y `git diff --check`. No equivalen a typecheck, Jest completo ni validación nativa.

## Adaptador de navegador

`src/licensing/crypto.web.ts` usa ECDSA P-256/SHA-256 y firmas P1363, igual al backend. La clave privada se genera con `extractable:false` y se conserva mediante structured clone de CryptoKey en IndexedDB; no se convierte en PEM, JWK ni localStorage. Una segunda lectura bajo transacción de escritura evita que dos pestañas sustituyan la misma identidad. Los documentos firmados sí son públicos y pueden estar en el almacenamiento local de la cuenta.

La no exportabilidad limita exportKey, pero no impide que un script del mismo origen use la clave para firmar: mantener las defensas XSS y tratar al navegador como cliente controlable, no como hardware atestado. No existe fallback a una clave privada en texto si IndexedDB no puede clonar CryptoKey.

El parser `parseLicenseJson` rechaza propiedades repetidas, incluso nombres escapados, antes de Zod; se aplica a header y payload de ambos documentos. El adaptador web también exige codificación base64url canónica. Las pruebas pequeñas de ES256 están en `__tests__/licensing-web-crypto-test.ts`; IndexedDB real y navegador siguen pendientes.

Referencias: [WebCrypto sign](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/sign), [generateKey](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/generateKey), [CryptoKey](https://developer.mozilla.org/en-US/docs/Web/API/CryptoKey).

## Manifiesto asistido implementado

En **Sincronización → Recuperación asistida de pendientes**, el propietario autenticado puede leer su cola y preparar un único lote de hasta 500 cambios sin licencia vigente. Se reutiliza la proyección de Push en `src/sync/push-changes.ts`, excluyendo catálogos de solo lectura y respetando una decisión KeepLocal ya existente. La acción no ejecuta Pull, carga de archivos, HTTP Push ni marcación de sincronizado.

El archivo exportado contiene `UsrID`, `Path=/sync/push?contractVersion=2`, `Body` como string JSON exacta, SHA256 uppercase, `IdempotencyKey=license-recovery:` + hash y `RequiresReconciliation=true`. El hash se calcula sobre los bytes UTF-8 de esa string; el operador debe enviar exactamente `manifest.Body` como string con `Content-Type: application/json`, `X-Nova-License-Recovery` e Idempotency-Key indicados, sin pretty-print, nueva serialización ni salto de línea añadido. El permiso debe corresponder a la identidad autenticada propietaria; no usar la cookie de otro usuario para suplantarlo.

La pantalla deja seleccionar el hash/ruta y exportar/compartir el manifiesto. Contiene información de negocio y debe compartirse solo con el operador autorizado. Ni preparar ni exportar significa que el servidor haya aplicado los cambios. Guardar la respuesta del envío operativo para conciliación y reintentos del mismo cuerpo.

Con más de 500 cambios, conflictos sin decisión o firmas/evidencias pendientes, solicita soporte y conserva el respaldo completo. No fragmenta automáticamente dependencias padre/hijo ni crea nuevos FilID. Cada archivo requiere una autorización de multipart exacto independiente y su procedimiento backend.

### Motivo del alcance de recuperación

El flujo normal depende de un segundo Pull para reconciliar IDs, versiones y relaciones de las programaciones con sus visitas. Sin permiso ordinario y sin probar esos remapeos no se puede demostrar una marcación local segura. Por ello esta entrega implementa el fallback aprobado de exportación asistida; no ofrece un botón que finja haber sincronizado ni usa APIs internas de Watermelon para limpiar pendientes. Tras renovación/autorización ordinaria debe reconciliarse la respuesta y los UUID con el servidor, conservando la cola hasta confirmar cada resultado. Resolver conflictos y no forzar silenciosamente U/D.

Pruebas ejecutadas en `__tests__/licensing-recovery-test.ts`: cuerpo determinista sin mutar snapshot, límites, catálogos y archivos pendientes. Validación del envío y conciliación requiere prueba real autorizada posterior a la auditoría.

## Contrato maestro v2 y menús contratados

La licencia maestra exige `Version=2` y `AllowedOptions` explícito (máximo 2000 OptCodes únicos, cada uno de 1–128 caracteres y sin comodines). No se acepta una maestra v1 para dar acceso implícito a todos los menús. El permiso offline conserva `Version=1` y queda certificado por la maestra v2.

Para capturar visitas, el contrato debe incluir módulo `OperationsAgr` y OptCode `OAG_TECHNICAL_VISIT`; el permiso del usuario sigue siendo necesario. El menú móvil filtra la caché de opciones contra los códigos de la licencia verificada, conservando solo ancestros necesarios. Al faltar/vencer el permiso los destinos licenciados se ocultan, pero los datos, diagnóstico y recuperación no se borran. MyOptions también viene filtrado por el backend; ocultar menús no sustituye controles API.

La activación central se gestiona por NovaApi, no por conexiones directas de NovaApp al proveedor. Los documentos y la cadena firmada permiten verificar el período offline sin señal.

El módulo Expo local no necesita package.json adicional: el escáner de Expo Autolinking instalado acepta módulos de `nativeModulesDir` con nombre de directorio cuando no hay package.json (`dependencies/scanning.js`), y `expo-module.config.json` declara las implementaciones nativas. Confirmar autolinking en los builds pendientes.

Última comprobación ligera tras maestra v2: 17 casos de las suites de política, JSON, menús y recuperación ejecutados con harness assert (no Jest), seis asserts reales WebCrypto ES256, sintaxis de 28 archivos TS/TSX y `git diff --check` correctos. No se contactó API/BD ni se arrancó servidor. Los builds, typecheck completo, Jest de integración, persistencia IndexedDB en navegador real y Android/iOS siguen pendientes.

## Caída de la autoridad central sin revocar captura offline

`/SecLicense/MyStatus` exige el campo booleano `OfflineMayContinue`. Si `Allowed=false` pero `OfflineMayContinue=true` y el canal es app, NovaApp conserva únicamente el permiso local firmado que siga vigente. No intenta emitir otro Lease ni interpreta ese estado como retirada de licencia. El aviso explica que no se puede renovar/sincronizar mientras la autoridad no esté disponible; el backend continúa rechazando operaciones online hasta restaurarla.

El estado no amplía `ExpiresAtUtc` ni convierte en válido un permiso ausente, vencido o no verificable. Tampoco restaura una denegación explícita ya conocida. Retiro, Revoked, Suspended y Pending no permiten esta excepción: el servidor debe responder `OfflineMayContinue=false`. Se distingue la continuidad de captura local del acceso online y se mantiene la cola intacta. Una licencia offline de 30 días sigue autorizando captura hasta su fecha firmada aunque la concesión central del servidor caduque entretanto.
