# Cuentas de cliente con correo o usuario y contraseña

Pedido del dueño (2026-12-01): «aparte de Gmail y Facebook, que abajo esté para ingresar usuario o
correo y contraseña y también la opción de olvidé mi contraseña», y «no quiero que esté vulnerable
para fines maliciosos». Código: `src/server/services/customer-accounts.ts`,
`src/web/js/store/features/password-auth.js`. Pruebas: `tests/integration/customer-accounts.test.ts`
y `e2e/behavior.spec.ts` («cuenta con correo y contraseña…»).

## Qué ve el cliente

En la ventana de acceso, debajo de Google y Facebook: «Correo o usuario», «Contraseña», «Entrar»,
«¿Olvidaste tu contraseña?» y «Crear cuenta». Se entra con el correo o con el nombre de usuario de
la tienda. Al crear la cuenta llega un correo con «Activar mi cuenta»; hasta abrirlo no se puede
entrar. «¿Olvidaste tu contraseña?» manda un enlace para elegir una nueva.

**Solo aparece si la tienda tiene el correo configurado** (sin correo no hay activación ni
restablecer). Hasta entonces la ventana muestra lo de siempre.

## Activarlo (lo hace el dueño, una vez)

Los correos salen del Gmail de la tienda con una «contraseña de aplicación» de Google. La
contraseña nunca pasa por el chat: la crea y la pega el dueño.

1. En la cuenta de Google de la tienda: **Seguridad → Verificación en dos pasos** (debe estar
   activa) → **Contraseñas de aplicaciones** → crea una llamada «TayGameStore» y copia las 16 letras.
2. En **Render → servicio → Environment**, agrega:
   - `SMTP_HOST` = `smtp.gmail.com`
   - `SMTP_PORT` = `465`
   - `SMTP_USER` = el Gmail de la tienda
   - `SMTP_PASS` = las 16 letras (secreta)
   - `MAIL_FROM_NAME` = `TayGameStore` (opcional)
3. Guarda: Render vuelve a desplegar. Desde ese momento aparece el acceso con contraseña.

Al activar el correo también se activan los correos al cliente que ya existían (pago confirmado,
entrega y reembolso) y los avisos por correo al dueño.

## Defensas (contra usos maliciosos)

| Ataque | Defensa |
|---|---|
| Robar contraseñas de la base | Solo se guarda la huella scrypt con sal (OWASP: N=2¹⁶, r=8, p=2); ni el dueño puede leerlas |
| Adivinar contraseñas (fuerza bruta) | Límite por IP y bloqueo de la cuenta 15 minutos tras 5 fallos; mínimo 10 caracteres y sin las más comunes |
| Saber quién tiene cuenta (enumeración) | Un solo mensaje de error; registrarse y «¿Olvidaste…?» responden igual exista o no la cuenta (lo distinto va solo al correo); scrypt se calcula aunque la cuenta no exista (mismo tiempo) |
| Registrarse con el correo de otro | La cuenta no entra hasta abrir el enlace del correo; si el dueño real se registra después, su contraseña reemplaza la del registro sin activar |
| Reusar o robar un enlace | Enlaces de un solo uso, solo su huella en la base, vencen (activar 24 h, restablecer 30 min) y viajan en el fragmento `#` (no llegan al servidor ni a los registros de Render) |
| Sesión robada tras cambiar la contraseña | Restablecer cierra todas las sesiones abiertas y avisa por correo |
| Llenar de correos a alguien (spam) | Máximo 3 correos de cuenta por hora a la misma dirección |
| Pasar al panel | Son cuentas de cliente: nunca abren el panel (ese lo autoriza solo `ADMIN_EMAILS`) |
| Tomar una cuenta de Google o Facebook | Nunca se unen cuentas por coincidir el correo: si el correo ya entra con Google o Facebook, se avisa por correo y no se crea otra |
| Falsificar peticiones (CSRF) | Cabecera anti-CSRF obligatoria en todas las escrituras, como el resto de la tienda |

Auditoría (sin contraseñas ni correos en claro): `customer.password_registered`,
`customer.email_verified`, `customer.password_login`, `customer.password_failed`,
`customer.password_locked`, `customer.password_reset` y `customer.account_mail` (con una huella
del correo, no el correo).
