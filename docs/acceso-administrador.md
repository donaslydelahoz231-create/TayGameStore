# Acceso del administrador (dueño)

El panel **no es público**: solo existe en la dirección secreta `ADMIN_PATH`; `/admin.html` y
cualquier otra dirección responden «no existe», y para quien no es administrador todas las
rutas `/api/admin/*` también. La cuenta del dueño es el primer correo de `ADMIN_EMAILS`
(`taygamerstore@gmail.com`).

## Dos permisos separados (pedido del dueño, 2026-11-30)

- **Tienda (permiso general):** entrar con Google o Facebook es para usuarios y clientes. Siempre
  abre una **cuenta de cliente**, también con los correos del dueño (por ejemplo el Gmail de la
  tienda). Una sesión de la tienda nunca da acceso al panel.
- **Panel (autorización del dashboard):** solo el correo que esté en `ADMIN_EMAILS` (el correo
  personal que elija el dueño), con correo verificado y segundo paso (código de Google
  Authenticator, o huella). Para cualquier otra cuenta el panel «no existe».
- **Sin mezclar cuentas:** el panel reconoce su cuenta por el correo (igual con contraseña, huella o
  Google) y no toma el Google de la cuenta de cliente. Con el mismo Gmail puede haber una cuenta de
  cliente (tienda) y la cuenta del panel, y ninguna se convierte en la otra. Si una cuenta del panel
  de antes guardaba un Google, entrar con él a la tienda se lo quita (`admin.google_released`): la
  sesión de la tienda queda en una cuenta de cliente.
- Antes (29 y 30-11) el correo del panel no podía entrar como cliente («cuenta reservada»); el dueño
  pidió que su Gmail vuelva a entrar en la tienda, así que esa regla se retiró.
- «Ver tienda como cliente» sigue disponible: es la misma cuenta del dueño sin permisos de panel,
  para revisar la tienda; volver al panel pide entrar otra vez.
- `ADMIN_EMAILS` debe tener **solo** los correos que pueden administrar: cualquier correo que esté
  ahí tiene acceso al panel (con su segundo paso). Lo cambia el dueño en Render → Environment (el
  valor no es legible por API). Un correo nuevo en `ADMIN_EMAILS` es una cuenta del panel nueva: se
  activa como la «Primera vez» (abajo), con su contraseña y su propio Google Authenticator; el
  primer correo de la lista es el que usa «Primera vez».

## Formas de entrar

| Método | Pasos | Nivel |
|---|---|---|
| **Correo + contraseña** | Contraseña creada por el dueño → en un equipo nuevo, código de 6 dígitos de Google Authenticator **una vez** (el equipo queda de confianza 30 días) | Dos pasos la primera vez en cada equipo |
| Huella o llave de acceso (opcional) | El dispositivo pide huella, rostro o PIN | Dos pasos (dispositivo + biometría/PIN) |
| Google | Solo si se configuran `GOOGLE_CLIENT_ID/SECRET` → en un equipo nuevo, código una vez | Igual que la contraseña |

### Equipo de confianza (pedido del dueño, 2026-11-30)

«No quiero que me pidas huella dactilar o un código demasiado complejo»: el dueño eligió
«Contraseña + equipo de confianza». Al escribir el código de la app con «Recordar este equipo 30
días» marcado (viene marcado), ese celular o computador entra después **solo con el correo y la
contraseña** (o Google) durante 30 días.

- La contraseña siempre se pide; el equipo solo se recuerda después de un código válido.
- Se guarda solo el hash del token (`admin_trusted_devices`); el token va en una cookie HttpOnly,
  Secure y `__Host-` (no la lee JavaScript ni otro sitio).
- Vence a los 30 días, y se revocan todos al **cambiar la contraseña** o con «Olvidar equipos de
  confianza» (en «Seguridad de mi acceso»). Cada uso queda en la auditoría
  (`admin.trusted_device_login`).
- Si alguien roba la contraseña, desde **otro** equipo igual le pide el código: por eso se mantiene
  el código la primera vez y no se quita del todo.

Los clientes **no** ven nada de esto: compran como invitados o con Google o Facebook
(los botones de redes se muestran siempre; cada red funciona cuando su credencial está en el
servidor).

## Primera vez (una sola vez)

1. En **Render → Environment** deben estar `ADMIN_EMAILS`, `ADMIN_PATH` y `ADMIN_SETUP_CODE`
   (frase de activación, mínimo 20 caracteres).
2. Abre `https://taygamestore.onrender.com` + `ADMIN_PATH` → «Primera vez»:
   - escribe la frase y **tu** contraseña (mínimo 12 caracteres) → «Crear contraseña»;
   - el panel te pide configurar **Google Authenticator**: «Mostrar mi clave» → en la app «+» →
     «Escanear un código QR» (o, en el mismo celular, «Abrir en Google Authenticator», o
     «Ingresar una clave de configuración») → escribe el
     código de 6 dígitos (con o sin espacio) → guarda los códigos de recuperación. La clave es la
     misma aunque pulses el botón otra vez; si la app tiene varias entradas «TayGameStore»,
     borra las viejas;
   - opcional: «Activar huella» con la misma frase en tu celular o computador.
3. La frase deja de servir para la contraseña cuando ya existe una, y para la huella cuando ya
   hay una registrada. Puedes borrarla de Render cuando termines.

Después: «Seguridad de mi acceso» → cambiar contraseña; «Añadir huella de este equipo» para
otro dispositivo.

## Si el código no funciona

- Usa la entrada «TayGameStore» añadida con la clave que muestra **ahora** el panel.
- La hora del celular debe ser automática (los códigos dependen de la hora; se aceptan ±30 s).
- Tras varios códigos erróneos el escudo anti-abuso bloquea tu IP unos minutos y la cuenta 15
  minutos: espera y vuelve a intentar con calma (o entra con la huella, si ya la activaste).

## Seguridad

- Contraseña con **scrypt** (sal aleatoria, N=2¹⁶, r=8, p=2; OWASP), nunca en claro ni en
  registros. El mensaje de error no revela si el correo existe.
- 5 contraseñas o códigos equivocados en 15 minutos bloquean la cuenta (desde cualquier IP),
  además del límite por IP; queda alerta en la auditoría (que no se puede modificar).
- Huella: estándar WebAuthn con [SimpleWebAuthn](https://simplewebauthn.dev); solo se guarda la
  clave pública; retos de un solo uso (5 min), origen exacto, verificación del usuario
  obligatoria y contador anti-clonado.
- Quitar el correo de `ADMIN_EMAILS` revoca el acceso en la siguiente petición, con cualquier
  método.

Pruebas: `tests/integration/admin-access.test.ts` (frase, contraseña, bloqueo, huella,
repetición, firma alterada, otro dominio, llave clonada, cambio de contraseña),
`tests/integration/trusted-devices.test.ts` (equipo de confianza: solo tras el código, la
contraseña sigue obligatoria, token inventado, «no recordar», vence a los 30 días, «Olvidar» y
cambio de contraseña lo revocan),
`tests/integration/auth.test.ts` y `social.test.ts` (el correo del panel entra a la tienda como
cliente y sin permisos de panel; la cuenta del panel y la de cliente no se mezclan) y
`e2e/behavior.spec.ts` (panel: contraseña → código; huella en Chromium con autenticador virtual).
