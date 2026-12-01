# «Mi perfil», foto y perfil público

Pedido del dueño (2026-12-01): «que pueda entrar en el perfil del usuario cuando esté logueado con
Gmail, ver su información, el ID del perfil de la cuenta y otros detalles, y agregar una foto de
diferente formato: GIF, foto animada o video corto», y «que la visibilidad del perfil pueda ser
pública o privada, para todos excepto para el propietario de la web».

Código: `src/server/services/avatar-image.ts` (procesar la foto),
`src/server/services/profile-page.ts` (datos, visibilidad, perfil público y panel),
`src/server/modules/profile/routes.ts`, `src/web/js/store/features/my-profile.js`,
`src/web/perfil.html` y `src/web/js/perfil.js`. Migración `0029_perfil_y_foto.sql`.
Pruebas: `tests/unit/avatar-image.test.ts`, `tests/integration/profile-photo.test.ts`,
`tests/integration/reviews.test.ts` y `e2e/behavior.spec.ts` («mi perfil y foto»).

## Dónde está

Con la sesión iniciada, el ícono de la cuenta (cabecera) abre la página «Mi perfil» dentro de la
tienda (`#mi-perfil`): la cabecera sigue visible y «Volver a la tienda», Escape o el botón Atrás la
cierran. Al recargar en `/#mi-perfil`, la tienda abre como siempre con la presentación. Sin sesión,
el ícono abre el menú o el acceso, como antes.

## Decisiones del dueño

| Pregunta | Decisión |
|---|---|
| Video como foto | Se convierte en imagen animada (hasta 5 s, sin sonido) |
| Correo en el perfil | Oculto (`a•••@dominio`) con el botón «Mostrar» |
| Dónde se ve un perfil público | Su enlace `/perfil/<nombre>` y junto a sus reseñas |
| Visibilidad al inicio | Pública; el cliente la cambia a privada cuando quiera |
| Cómo se abre el perfil | Página propia de la tienda, compacta (no una ventana encima) |
| Perfil privado | Solo lo ven el cliente y el dueño de la tienda (panel) |

## Qué ve cada quien

| Dato | El cliente | Otros (perfil público) | El dueño (panel) |
|---|---|---|---|
| Nombre de usuario | Sí | Sí | Sí |
| Foto | Sí | Sí | Sí, también de perfiles privados |
| Miembro desde | Fecha completa | Mes y año | Fecha |
| ID de perfil (`U-…`) | Sí | No | Sí |
| Correo | Oculto con «Mostrar» | Nunca | No (no se muestra en esta pestaña) |
| Nombre real de la cuenta | Sí | Nunca | No |
| Pedidos | Totales y entregados | Nunca | No (están en «Pedidos») |

Un perfil privado, de invitado o inexistente responde lo mismo desde fuera (404): no se puede saber
si existe. Los perfiles públicos no se ofrecen a buscadores (`noindex`).

## Defensas de la foto

| Riesgo | Defensa |
|---|---|
| Archivo disfrazado (SVG con código, HTML, otro formato con extensión de imagen) | Se aceptan solo JPEG, PNG, GIF y WebP por sus primeros bytes; además `sharp` tiene bloqueados todos los demás lectores (SVG, TIFF, PDF, HEIF…) |
| Datos ocultos (ubicación GPS, cámara, EXIF, XMP) | La foto se vuelve a crear como WebP de 256 px: los metadatos no pasan |
| Archivo «políglota» o malicioso | Nunca se guarda lo que llega: solo la imagen que codificó el servidor |
| Imágenes enormes o «bombas» de descompresión | Límites de bytes (3 MB; 96 KB por fotograma), de píxeles (40 millones) y de fotogramas (150 en GIF, 40 en video); la foto final no pasa de 900 KB (lo comprueba también la base) |
| Que el navegador la interprete como otra cosa | Se sirve con tipo fijo `image/webp`, `nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` y solo para este sitio |
| Ver la foto de otro cliente | La foto propia solo se pide con la sesión de esa cuenta; la de otros, solo si su perfil es público |
| Abuso (subir muchas, recorrer nombres) | Límite de 10 fotos cada 10 minutos y de 60 consultas de perfiles públicos cada 10 minutos |
| Foto ofensiva en un perfil público | El dueño la quita desde «Perfiles» en su panel (queda en el historial) |
| Peticiones falsificadas (CSRF) | Cabecera anti-CSRF obligatoria en todas las escrituras |

Auditoría (sin la imagen ni datos personales): `customer.avatar_set`, `customer.avatar_removed`,
`customer.profile_visibility` y `admin.avatar_removed`.

## Video

El navegador del cliente lee el video en su propio equipo (nunca se sube el video): toma hasta 30
fotogramas de los primeros 5 segundos, sin sonido, y envía esas imágenes. El servidor las une en una
imagen animada. Por eso la política de seguridad de la página permite `media-src blob:` (videos
locales del propio navegador) y nada más.
