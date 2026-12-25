# Ficha de Google Play — Nova App

## 1. Metadatos principales
- **Nombre de la app (≤ 30 caracteres):** `Nova App` *(8 caracteres)*
- **Descripción breve (≤ 80 caracteres):**
  `App móvil offline-first para visitas técnicas, viajes y operación en campo.` *(75 caracteres)*
- **Categoría:** `Empresas` (`Business`)
- **Etiquetas sugeridas (máx. 5):** `Empresas`, `Productividad`, `Agricultura`, `Gestión de campo`, `ERP`
- **Correo de soporte:** `soporte@novacoreperu.com`
- **Sitio web:** `https://novacoreperu.com`
- **Política de privacidad pública:** `https://novacoreperu.com/privacidad` *(confirmar URL publicada antes de enviar a revisión)*
- **Países de distribución:** Perú *(y otros países donde operen clientes Nova)*
- **Precio / Anuncios / Compras integradas:** Gratuita · Sin anuncios · Sin compras dentro de la app (acceso mediante cuenta corporativa)

## 2. Descripción completa (≤ 4000 caracteres)
```text
Nova App es la aplicación móvil oficial de campo del ecosistema Nova ERP, diseñada por NOVACORE DIGITAL S.A.C.S. para equipos técnicos, supervisores y operadores que trabajan en zonas rurales o sin cobertura permanente de internet.

TRABAJA EN CAMPO INCLUSO SIN CONEXIÓN (OFFLINE-FIRST)
Sincroniza tus catálogos, programaciones y registros antes de salir a campo y continúa registrando información sin depender de señal móvil. Al recuperar conexión, Nova App sincroniza de forma bidireccional, incremental e idempotente con tu servidor Nova.

FUNCIONALIDADES PRINCIPALES
• Programación y ejecución de visitas técnicas: consulta fundos, lotes, productores y campañas; registra evaluaciones fitosanitarias, fenología, observaciones y evidencias en campo.
• Geolocalización de visitas: captura coordenadas GPS verificadas únicamente mientras registras una visita técnica (permiso "mientras se usa la app").
• Control de viajes de campo: gestiona unidades, conductores, rutas, salidas, llegadas y kilometraje operativo.
• Sincronización inteligente y control de conflictos: motor local sobre WatermelonDB con detección y resolución guiada de cambios concurrentes.
• Seguridad corporativa: inicio de sesión con cuenta empresarial, verificación offline cifrada (PBKDF2-HMAC-SHA256), almacenamiento seguro de credenciales en el llavero del dispositivo y cierre de sesión limpio que protege tus envíos pendientes.

REQUISITOS DE ACCESO
Nova App es una aplicación corporativa destinada a organizaciones clientes de Nova ERP. Para iniciar sesión necesitas una cuenta activa provista por el administrador de tu empresa.

SOPORTE Y PRIVACIDAD
• Web: https://novacoreperu.com
• Soporte: soporte@novacoreperu.com
```

## 3. Declaraciones de Google Play Console
### Seguridad de los datos (Data Safety)
- **¿Recopila o comparte datos de usuarios?** Sí recopila; **no comparte** con terceros con fines publicitarios ni vende datos.
- **Datos recopilados:**
  - *Información personal:* Nombre y correo/usuario corporativo (Funcionalidad de la app, Gestión de cuentas).
  - *Ubicación precisa:* Coordenadas GPS capturadas al registrar una visita técnica (Funcionalidad de la app, opcional según flujo).
  - *Actividad de la app / diagnósticos:* Registros técnicos de sincronización y auditoría operativa (Seguridad, prevención de fraude y cumplimiento).
- **Cifrado en tránsito:** Sí (HTTPS/TLS 1.2+).
- **¿Permite solicitar eliminación de datos?** Sí, a través del administrador de la organización cliente y el canal ARCO / privacidad publicado en `novacoreperu.com` (sujeto a conservación legal laboral/tributaria cuando corresponda).

### Permisos declarados
- `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION` (*solo en primer plano / When In Use*): para georreferenciar la visita técnica en el lote. **No** solicita ubicación en segundo plano.
- `INTERNET` / `ACCESS_NETWORK_STATE`: sincronización con el servidor Nova.
- Sin permisos de contactos, SMS, llamadas ni publicidad (`AD_ID` no utilizado).

### Público objetivo y clasificación de contenido
- **Público objetivo:** Mayores de 18 años (uso corporativo/empresarial).
- **Clasificación IARC:** Para todos / PEGI 3 / ESRB Everyone (software de gestión empresarial sin contenido sensible ni interacción social pública).

## 4. Instrucciones de acceso para revisores de Google Play
En *Contenido de la app → Acceso a la aplicación*, selecciona **"El acceso a toda o a parte de la aplicación está restringido"** y proporciona:
- **Nombre de la instrucción:** `Acceso revisor Google Play (Entorno Demo)`
- **URL del servidor (si aplica):** `https://api.test.novacoreperu.com` *(o cuenta demo dedicada en producción con datos sintéticos)*
- **Usuario demo:** `<CREAR_USUARIO_DEMO_SIN_DATOS_REALES>`
- **Contraseña demo:** `<CREAR_CONTRASENA_DEMO_SEGURA>`
- **Notas para el revisor:** Indicar que la cuenta demo tiene acceso a Visitas Técnicas, Viajes y Sincronización con fundos y registros ficticios, y que no requiere OTP ni QR para iniciar sesión.
