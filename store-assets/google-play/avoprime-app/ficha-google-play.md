# Ficha de Google Play — AvoPrime App

## 1. Metadatos principales
- **Nombre de la app (≤ 30 caracteres):** `AvoPrime App` *(12 caracteres)*
- **Descripción breve (≤ 80 caracteres):**
  `App agrícola offline-first para visitas técnicas, viajes y control en campo.` *(76 caracteres)*
- **Categoría:** `Empresas` (`Business`)
- **Etiquetas sugeridas (máx. 5):** `Agricultura`, `Empresas`, `Productividad`, `Gestión de campo`, `Agroindustria`
- **Correo de soporte:** `soporte@novacoreperu.com` *(o buzón oficial de soporte AvoPrime)*
- **Sitio web:** `https://avoprime.net`
- **Política de privacidad pública:** `https://avoprime.net/privacidad` *(o `https://novacoreperu.com/privacidad`, confirmar URL pública activa antes de enviar a revisión)*
- **Países de distribución:** Perú *(y otros países de operación de AVO FRUIT EXPORT S.A.C.)*
- **Precio / Anuncios / Compras integradas:** Gratuita · Sin anuncios · Sin compras dentro de la app (acceso mediante cuenta corporativa)

> **IMPORTANTE — `applicationId` único en Google Play:**
> Actualmente `app.json` usa `com.novateam.novaapp`. Si publicas **Nova App** y **AvoPrime App** como dos fichas separadas en Google Play, cada una **debe tener su propio `android.package` único** (por ejemplo `com.novateam.novaapp` para Nova App y `com.avofruit.avoprimeapp` para AvoPrime App). No cambies un `applicationId` que ya haya sido publicado previamente.

## 2. Descripción completa (≤ 4000 caracteres)
```text
AvoPrime App es la aplicación móvil de campo de AVO FRUIT EXPORT S.A.C., impulsada por la plataforma Nova de NOVACORE DIGITAL S.A.C.S., diseñada para ingenieros agrónomos, supervisores y personal operativo en fundos y zonas agrícolas sin cobertura permanente.

OPERACIÓN AGRÍCOLA SIN CONEXIÓN (OFFLINE-FIRST)
Descarga la programación de tu campaña, fundos y lotes antes de ingresar a campo. Registra visitas técnicas y viajes incluso sin señal móvil y sincroniza tus datos de forma automática y segura al recuperar conectividad.

FUNCIONALIDADES PRINCIPALES
• Visitas técnicas en fundos y lotes: consulta programación por campaña, productor y cultivo; registra evaluaciones fitosanitarias, fenología, observaciones y estimaciones en campo.
• Registro geolocalizado (GPS): valida la ubicación exacta de cada visita técnica en el lote únicamente mientras la aplicación está en uso.
• Control de viajes de campo: gestiona desplazamientos de unidades, rutas, salidas, llegadas y kilometraje operativo.
• Sincronización bidireccional confiable: motor offline local con control de cola de envíos y resolución guiada de conflictos.
• Seguridad empresarial: autenticación corporativa, verificación offline cifrada (PBKDF2-HMAC-SHA256) y resguardo seguro de credenciales en el dispositivo.

REQUISITOS DE ACCESO
Aplicación de uso corporativo exclusiva para colaboradores y usuarios autorizados de AVO FRUIT EXPORT S.A.C. Solicita tus credenciales al administrador de sistemas de la organización.

SOPORTE Y PRIVACIDAD
• Web: https://avoprime.net
• Desarrollado por: NOVACORE DIGITAL S.A.C.S. (https://novacoreperu.com)
• Soporte: soporte@novacoreperu.com
```

## 3. Declaraciones de Google Play Console
### Seguridad de los datos (Data Safety)
- **¿Recopila o comparte datos de usuarios?** Sí recopila; **no comparte** con terceros con fines publicitarios ni vende datos.
- **Datos recopilados:**
  - *Información personal:* Nombre y usuario/correo corporativo (Funcionalidad de la app, Gestión de cuentas).
  - *Ubicación precisa:* Coordenadas GPS durante el registro de una visita técnica (Funcionalidad de la app).
  - *Actividad de la app / diagnósticos:* Bitácora técnica de sincronización y auditoría (Seguridad y cumplimiento).
- **Cifrado en tránsito:** Sí (HTTPS/TLS 1.2+ contra `https://api.avoprime.net`).
- **¿Permite solicitar eliminación de datos?** Sí, mediante el canal ARCO / privacidad del titular de los datos (`AVO FRUIT EXPORT S.A.C.` / `NOVACORE DIGITAL S.A.C.S.`), respetando obligaciones legales de conservación.

### Permisos declarados
- `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION` (*When In Use*): georreferenciación de visitas técnicas. Sin ubicación en segundo plano.
- `INTERNET` / `ACCESS_NETWORK_STATE`: sincronización con `https://api.avoprime.net`.
- Sin publicidad (`AD_ID` no utilizado), sin lectura de contactos ni SMS.

### Público objetivo y clasificación de contenido
- **Público objetivo:** Mayores de 18 años (personal corporativo y técnico agrícola).
- **Clasificación IARC:** Para todos / PEGI 3 / ESRB Everyone.

## 4. Instrucciones de acceso para revisores de Google Play
En *Contenido de la app → Acceso a la aplicación*, selecciona **"El acceso a toda o a parte de la aplicación está restringido"** y proporciona:
- **Nombre de la instrucción:** `Acceso revisor Google Play (Cuenta Demo AvoPrime)`
- **Usuario demo:** `<CREAR_USUARIO_DEMO_AVOPRIME_SIN_DATOS_REALES>`
- **Contraseña demo:** `<CREAR_CONTRASENA_DEMO_SEGURA>`
- **Notas para el revisor:** Cuenta de demostración con acceso de solo pruebas a módulos de Visitas Técnicas, Viajes y Sincronización con datos ficticios, sin requerir OTP ni QR.
