# Seguridad de Balloon

Balloon es una demo académica pública: cualquiera puede entrar con una cuenta
ficticia, así que se diseña suponiendo que habrá visitantes malintencionados.
Este documento resume la revisión de diciembre de 2026: qué se encontró, qué se
cambió y cómo comprobarlo.

## Resumen

| Área | Antes | Ahora |
|---|---|---|
| Acceso SSH | Contraseña y `root` permitidos | Solo con clave, sin `root` |
| Subida de archivos | Hasta 50 MB en memoria, sin sesión | 5 MB, solo en las rutas de fotos y con sesión |
| Base de datos | La API usaba una cuenta con todos los permisos | La API usa una cuenta con solo `SELECT` |
| Cabeceras de la web | Ninguna | HSTS, CSP, anti-iframe y otras tres |
| Peticiones | Solo se limitaba el login | Además, 300 por minuto e IP |
| Errores internos | Se devolvía el mensaje original | Mensaje genérico; el detalle queda en el servidor |
| Registro de seguridad | No había | Accesos e incidencias, durante 30 días |
| Dependencias de producción | 6 avisos de `npm audit` | 0 |

## Capas

```text
Internet → firewall (22, 80, 443) → nginx (HTTPS, cabeceras, 6 MB) → API en 127.0.0.1 → MySQL en 127.0.0.1
```

Cada capa cubre un fallo de la anterior. Por ejemplo, si el firewall se
desactivara por error, la API y MySQL seguirían sin ser accesibles desde fuera.

## Decisiones principales

### Subidas de archivos

La API procesaba los archivos antes de comprobar la sesión y el modo demo. Unas
40 subidas simultáneas de 50 MB, sin cuenta, podían ocupar cerca de 2 GB de RAM.
Ahora el procesamiento está solo en las tres rutas de fotos y se ejecuta después
de esas comprobaciones: [middlewares/photoUpload.js](middlewares/photoUpload.js).

### Mínimo privilegio en la base de datos

La demo no escribe, así que la API se conecta con un usuario que solo puede leer.
Aunque apareciera una inyección SQL, no podría modificar ni borrar datos. Los
datos ficticios se regeneran cada mes con otra cuenta que la API no utiliza.

### Registro de seguridad propio

La API anota en `logs/` los accesos a la demo y las incidencias: logins fallidos,
tokens falsos, límites superados, orígenes rechazados, subidas excesivas, rutas
inexistentes y errores internos. Está hecho sin servicios externos en
[middlewares/securityLog.js](middlewares/securityLog.js).

- Guarda fecha, IP, ruta, motivo y navegador. Nunca el email, la contraseña, el
  token ni los parámetros de la URL.
- Se borra a los 30 días, porque las IP son datos personales.
- Tiene un máximo por IP y por día, para que un ataque no llene el disco.

### Sin bloqueo por país

Se descartó limitar el acceso a España o Europa. Se esquiva con una VPN y dejaría
fuera a visitantes legítimos.

## Cómo comprobarlo

```bash
# Cabeceras de seguridad
curl -sI https://balloon.tomcodes.dev

# Escritura bloqueada en la demo: 403
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://api.balloon.tomcodes.dev/newsletter

# Origen no autorizado: 403
curl -s -o /dev/null -w '%{http_code}\n' -H 'Origin: https://example.com' https://api.balloon.tomcodes.dev/category
```

Los límites de subida, los errores genéricos y el límite de peticiones tienen
tests en [tests/security.test.js](tests/security.test.js).

## Limitaciones conocidas

- La CSP protege frente a iframes y plugins, pero todavía no restringe los
  scripts, porque la web usa algunos en línea.
- El límite de peticiones se guarda en memoria: se reinicia con la API y no se
  compartiría entre varias instancias.
- Las contraseñas de las cuentas `@demo.com` son públicas a propósito.
