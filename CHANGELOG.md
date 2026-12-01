# Cambios

Formato: [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Versiones:
[SemVer](https://semver.org/lang/es/).

## [Sin publicar]

### «Mi perfil» como página propia de la tienda (2026-12-01)

- **Pedido del dueño**: «al presionar el ícono del perfil me lleva a otra pestaña, pero no quiero que
  cubra excesivamente en los dispositivos móviles; como el perfil de usuarios de otras tiendas, pero
  no igual». Eligió «Página aparte de perfil».
- **Cambio**: con sesión, tocar el ícono de la cuenta abre la página «Mi perfil» dentro de la tienda
  (ya no una ventana encima): la cabecera sigue a la vista, «Volver a la tienda», Escape o el botón
  Atrás del celular la cierran y la tienda vuelve donde estaba. Una columna compacta: tarjeta con la
  foto (botón de cámara para cambiarla), el nombre de usuario y el ID para copiar; pedidos,
  entregados y miembro desde; privacidad; correo y forma de entrar; cuentas vinculadas; y los
  accesos (Mi pedido, Historial, Favoritos, Nueva compra, Cambiar nombre, Cerrar sesión). Sin sesión,
  el ícono sigue igual.
- **Pruebas**: la del video grabado con `MediaRecorder` se omite donde el navegador de pruebas no lo
  trae (WebKit de Playwright en Linux).

### «Mi perfil» con foto (también GIF, animada o video) y perfil público o privado (2026-12-01)

- **Pedido del dueño**: «que pueda entrar en el perfil del usuario cuando esté logueado con Gmail,
  ver su información, el ID del perfil y otros detalles, y agregar una foto de diferente formato:
  GIF, foto animada o video corto» y «que la visibilidad pueda ser pública o privada, para todos
  excepto para el propietario de la web».
- **Mi perfil** (menú de la cuenta, con sesión): ID de perfil (`U-…`) con «Copiar», nombre de
  usuario, nombre de la cuenta, correo oculto con «Mostrar», cómo entra, miembro desde y pedidos.
- **Foto**: JPG, PNG, WebP, GIF (animado) o un video de hasta 5 s que se guarda como foto animada
  sin sonido. Se ve en la cabecera y en el menú. El servidor la vuelve a crear (WebP de 256 px, sin
  metadatos como la ubicación) y solo acepta imágenes reales.
- **Público o privado**: público al inicio (decisión del dueño). Público: nombre de usuario, foto y
  mes de ingreso en `/perfil/<nombre>` y junto a sus reseñas. Privado: solo lo ven el cliente y el
  dueño. Nunca se muestran a otros el correo, el nombre real, el ID ni los pedidos.
- **Panel**: pestaña «Perfiles» con todos los perfiles (también privados) y «Quitar foto».
- **Base de datos**: tabla `profile_avatars` y columna `visibility` (migración 0029). Dependencia
  nueva: `sharp` 0.35.6. Política de privacidad actualizada. Guía: `docs/perfil-y-foto.md`.

### Acceso: «Último usado» pasa a ser una luz naranja (2026-12-01)

- **Pedido del dueño** (con captura del acceso): «puedes reemplazar "Último usado" por una luz
  naranja».
- **Cambio**: en lugar de la etiqueta, el cuadro de la última red usada lleva una franja naranja
  encendida en su borde superior, con halo, y el borde entibiado. Se enciende una vez al abrir el
  acceso (sin parpadeo; quieta con movimiento reducido). «Último usado» sigue para lectores de
  pantalla y en el título al pasar el ratón. Modo claro y oscuro.

### La tienda abre con la presentación y «Cuentas vinculadas» renovadas (2026-12-01)

- **Pedido del dueño** (con capturas del menú de cuenta y del logo): «mejora el apartado de cuentas
  vinculadas», «cuando presiono el bloque del icono me lleve a los catálogos y los precios, no
  dentro de la tienda» y «cuando entro a mi tienda me va directamente sin visualizar los catálogos,
  precios y la opción de acceder o crear cuenta».
- **Presentación primero**: con la sesión abierta o con un pedido anterior guardado, la tienda ya no
  se salta la presentación (vitrina con precios que se mueve con el cursor). «Entrar» con la sesión
  abierta pasa directo a la tienda; sin sesión, ofrece acceder, crear cuenta o seguir como
  invitado. Solo se entra directo al volver de iniciar sesión, al volver de Mercado Pago, con un
  enlace de seguimiento o con un enlace del correo.
- **Logo de la cabecera**: lleva a la presentación (antes subía al inicio de la tienda). Cierra el
  menú, el carrito y la búsqueda, repite la entrada animada y deja el foco en «Entrar».
- **Cuentas vinculadas**: un recuadro con una fila por red (logo, nombre y «Vinculada» con una
  marca verde, o el botón «Vincular»), el contador «1 de 2» (con dos o más redes) y una ayuda
  breve. Solo aparecen las redes configuradas en el servidor. Modo claro y oscuro.

### Acceso: Google y Facebook como iconos, y pestañas «Entrar» / «Crear cuenta» (2026-12-01)

- **Pedido del dueño** (con imagen de referencia): «que el login sea tipo así pero no 100 %
  idéntico, sino de mi estilo», «que solo tenga el icono, no el nombre» y «que tenga también para
  acceder y crear cuenta».
- **Google y Facebook**: dos cuadros con solo el logo, lado a lado, en cristal oscuro con brillo
  violeta y cian (claros en el modo claro) y un punto de estado en la esquina. El nombre y el
  estado siguen disponibles para lectores de pantalla y como título al pasar el ratón.
- **Correo y contraseña**: dos pestañas visibles, «Entrar» y «Crear cuenta», sobre el formulario
  (antes, «Crear cuenta» era un enlace pequeño). «¿Olvidaste tu contraseña?» sigue debajo.

### Entrar con correo o usuario y contraseña, y «¿Olvidaste tu contraseña?» (2026-12-01)

- **Pedido del dueño**: «aparte de Gmail y Facebook, que abajo esté para ingresar usuario o correo
  y contraseña y también la opción de olvidé mi contraseña», «no quiero que esté vulnerable».
- **Tienda**: debajo de Google y Facebook, «Correo o usuario», «Contraseña», «Entrar»,
  «¿Olvidaste tu contraseña?» y «Crear cuenta». La cuenta se activa con un enlace al correo.
  Solo aparece con el correo configurado (`SMTP_*` en Render; guía en
  `docs/cuentas-con-contrasena.md`).
- **Seguridad**: contraseña con scrypt y sal; sin enumeración de cuentas; bloqueo tras 5 fallos;
  enlaces de un solo uso que vencen y viajan en el fragmento `#`; restablecer cierra las sesiones y
  avisa; máximo 3 correos por hora; nunca abre el panel ni une cuentas por coincidir el correo.
- **Base de datos**: tabla `account_tokens` y una sola cuenta con contraseña por correo (migración
  0028, sin cambiar datos existentes). Política de privacidad actualizada.

### Panel con contraseña y equipo de confianza: el código, una vez por equipo (2026-11-30)

- **Pedido del dueño**: «si es de admin no quiero que me pidas huella dactilar o un código
  demasiado complejo; quiero usuario o correo y contraseña con un método que asegure la
  privacidad». Elegido: «Contraseña + equipo de confianza».
- **Equipo de confianza**: al escribir el código de Google Authenticator con «Recordar este equipo
  30 días» (marcado), ese celular o computador entra después solo con el correo y la contraseña (o
  Google). Otro equipo pide el código una vez. La huella queda solo como opción.
- **Seguridad**: la contraseña sigue en scrypt con sal y siempre se pide; del equipo solo se guarda
  el hash del token (tabla `admin_trusted_devices`) y la cookie es HttpOnly; vence a los 30 días;
  cambiar la contraseña u «Olvidar equipos de confianza» los revoca todos; cada uso queda en la
  auditoría.

### Tu Gmail vuelve a entrar en la tienda; el panel, solo con el correo autorizado (2026-11-30)

- **Pedido del dueño**: «solucióname el error del login que no me registra el inicio de sesión… se
  deja en invitado» y «que reconozca el permiso general solo a usuarios y clientes y la
  autorización dashboard de mi tienda con mi correo personal».
- **Causa**: el cambio del panel del mismo día reservaba el correo de `ADMIN_EMAILS` y la tienda lo
  rechazaba («cuenta reservada»): 4 intentos de 19:43 a 19:46 UTC.
- **Dos permisos separados**: entrar con Google o Facebook en la tienda siempre abre una cuenta de
  cliente, también con los correos del dueño, y nunca da acceso al panel. El panel lo autoriza
  solo `ADMIN_EMAILS` (correo verificado y segundo paso), y reconoce su cuenta por el correo, como
  con la contraseña y la huella: ya no toma el Google de la cuenta de cliente, así que las dos
  cuentas no se mezclan y ninguna se convierte en la otra.
- **Botón verde «Enviar por WhatsApp»** junto a «Corregir mi aviso» (pago por Nequi): con el aviso
  ya enviado, el cliente vuelve a mandar su pedido por WhatsApp sin corregir nada.
- **Arquitectura**: corregidas las deudas D1 y D2 (importaciones desde el dominio).

### Arquitectura verificada: capas con reglas que comprueba la CI, documento v5 y decisiones (2026-11-29)

- **Pedido del dueño**: entender antes de codificar, aplicar SOLID y patrones con criterio, separar
  responsabilidades y respaldarlo con pruebas, documentación y monitoreo.
- **Inversión de dependencias**: el vocabulario del negocio (estados, servidores, métodos y medios
  de pago, redes) pasa de `db/schema.ts` a `domain/vocabulary.ts`; el error de aplicación, de
  `plugins/errors.ts` a `domain/errors.ts`; el llavero, a `lib/crypto.ts`; y los servicios usan la
  interfaz `AppLogger` en vez del logger de Fastify. Los imports antiguos siguen funcionando
  (reexportaciones). Sin cambios de comportamiento.
- **Reglas de capas verificadas**: `tests/unit/arquitectura.test.ts` revisa todas las importaciones
  en cada ejecución y en la CI; la deuda que queda (3 excepciones) solo puede disminuir.
- **Documentación**: `docs/ARQUITECTURA.md` v5 (contexto, contenedores, capas, patrones, SOLID,
  datos, API, frontend, escalabilidad, monitoreo y deuda con hoja de ruta) y 6 ADR en `docs/adr/`.
  El plan v4 queda como histórico.
- **Monitoreo**: medido que GitHub corrió en 24 h 3 de 144 «Mantener la tienda activa» y 4 de 48
  «Vigilancia»; se propone un monitor externo de disponibilidad.

### El panel de administración es solo para el correo del dueño (2026-11-29)

- **Pedido del dueño**: «quiero que mi sitio tenga un dashboard admin con este correo habilitado,
  no para lo demás». El panel ya existía en su dirección secreta (`ADMIN_PATH`) y solo para los
  correos de `ADMIN_EMAILS`, con segundo paso (código de Google Authenticator o huella).
- **Correo solo para el panel**: un correo de `ADMIN_EMAILS` ya no abre ni vincula cuentas de
  cliente (Google ni Facebook). La tienda muestra «Esta cuenta está reservada y no se usa para
  comprar» y queda en la auditoría (`customer.login_reserved`).
- **Una sola cuenta de administrador**: entrar al panel con Google deja Google en la cuenta del
  dueño (contraseña, código y huellas). Si ese Google tenía una cuenta de cliente de antes, la
  suelta (`admin.google_moved_to_owner`); antes esa cuenta de cliente se volvía una segunda cuenta
  de administrador.
- **Avisos del acceso visibles**: al volver de Google o Facebook sin sesión, los avisos («Cancelaste
  el acceso», cuenta reservada…) quedaban debajo de la bienvenida y no se veían; ahora salen encima.
- **Panel**: un contador que falte muestra 0 en vez de «NaN».

### El cliente envía su pedido por WhatsApp con el mensaje listo, sin bot (2026-11-23)

- **Pedido del dueño**: «no quiero un bot por el momento, sino que los usuarios me manden al
  WhatsApp con el mensaje correspondiente». El botón final del pedido por Nequi pasa a ser
  «Enviar pedido por WhatsApp»: abre WhatsApp con el pedido ya escrito para el número de la tienda
  (`SUPPORT_WHATSAPP`) y el cliente solo pulsa enviar. En el mismo clic se hace el aviso «Ya
  transferí» de siempre (panel y hoja). «Ya transferí» del pago con «Pagar» también abre WhatsApp.
- **El mensaje**: texto plano (sin asteriscos), con el pedido, a nombre de quién, servidor, el ID
  de Free Fire en su propio renglón, recargas, total y pago (4 últimos dígitos y comprobante).
  Nunca el correo del cliente. Precios y total los del pedido guardado en el servidor.
- **Sin bloqueos**: WhatsApp se abre con el propio clic del cliente; la pestaña «Compra exitosa»
  trae «Abrir WhatsApp otra vez» por si no se abrió.
- **Sin bot**: el aviso automático (Green-API o CallMeBot) sigue apagado; no se envía nada por
  cuenta de la tienda.
- **Textos coherentes**: el paso 3 de «Paga por Nequi» dice que «Ya transferí» abre WhatsApp
  (solo si la tienda tiene número), y la política de privacidad detalla qué lleva el mensaje y
  que solo llega si el cliente lo envía.

### Aviso al WhatsApp del dueño con Green-API, protegido contra spam y fugas (2026-11-19)

- **Disponible otra vez** (pedido del dueño: «que esté disponible y que me llegue»): CallMeBot no
  acepta usuarios nuevos, así que el aviso «Pedido pagado» puede salir desde un número propio de
  la tienda con Green-API (`GREENAPI_ID_INSTANCE`, `GREENAPI_API_TOKEN` y, si hace falta,
  `GREENAPI_API_URL`). Si está configurado, se usa en vez de CallMeBot; sin él, todo sigue igual.
- **Contra spam**: como máximo `OWNER_WHATSAPP_MAX_PER_HOUR` avisos por hora (20 por defecto,
  hasta 60). Los que pasan del tope no se pierden ni gastan intentos: esperan su turno en la cola
  (alerta `whatsapp_capped` en el registro). Si el tope no se puede contar, no se envía.
- **Contra fugas del token y de datos**: el token solo puede ir a los dominios oficiales de
  Green-API, por HTTPS, sin redirecciones, y nunca aparece en errores ni registros. El
  destinatario es fijo (`OWNER_WHATSAPP`), el mensaje lleva datos mínimos (nunca nombre, correo
  ni teléfono del cliente) y el arranque solo registra el nombre del servicio.
- **Contra malware**: solo texto, sin archivos, sin enlaces y sin vista previa; la tienda no
  recibe mensajes de Green-API (no hay webhook).
- Política de privacidad: Green-API y WhatsApp figuran como encargados del aviso interno, con los
  datos exactos que lleva.

### Comprobante de «Tu pedido» ligero, limpio y completo en todas las pantallas (2026-11-18)

- **Ni grande ni estirado** (pedidos del dueño): en pantallas anchas el comprobante tiene ancho de
  recibo (máximo 560 px, centrado) en vez de estirarse a toda la columna (793 px en escritorio).
  Pedido de 3 paquetes con nombre largo, alto antes → ahora: 1.137 → 661 px en un celular de
  360 px, 1.093 → 640 en 390 px y 790 → 579 en escritorio.
- **Limpio y propio, sin exagerar**: etiquetas en letra normal y suave en vez de mayúsculas
  espaciadas; los datos sin cajas ni líneas (la línea punteada de ticket solo separa secciones);
  el total en una franja lila clara con la cifra en la letra de la marca, en lugar de la banda
  oscura; banda de marca más baja y sombra más suave. Lo único que resalta es el ID de Free Fire,
  en la letra de la marca y en violeta: es adonde llegan los diamantes.
- **Todos los datos encajados**: el cliente va en su propio renglón (un nombre largo ya no se apila
  en tres líneas) y debajo el ID Free Fire (con el nickname solo si existe), el servidor y el
  estado; luego el método de pago y el código. Cada paquete muestra su descripción («110
  diamantes totales») en vez del código interno; la celda «Nickname» vacía y la de «Moneda»
  desaparecen; el método ya no repite el estado; «Pago pendiente» cabe en un renglón; la cantidad
  queda alineada bajo «Cant.» en todos los renglones.
- **El código del comprobante pagado nunca se sale del papel**: «N.º 000123 · V1-…» ocupa su
  renglón (desde 360 px, en una sola línea) y, si no cabe, el código de verificación baja entero
  tras el «·» en vez de partirse en un guion. En celulares de hasta 340 px cada paquete usa todo
  el ancho y debajo van la cantidad y el precio.
- Medido de 320 a 1.440 px en modo oscuro y claro: 0 elementos fuera del comprobante y 0
  desbordes. La descarga JPG/PDF no cambia.

### El pedido le llega solo al dueño, «Compra exitosa» y preguntas con un clic (2026-11-18)

- **El cliente ya no abre WhatsApp** (pedido del dueño: «que solo mediante mi tienda me llegue el
  pedido»). Con Nequi, «Revisar, pagar y enviar» crea el pedido real antes de mostrar la cuenta;
  el cliente transfiere, escribe los 4 últimos dígitos, marca «Ya hice la transferencia» y pulsa
  «Confirmar pago y enviar». El pedido queda en el panel y en la hoja como siempre. Con tarjeta,
  PSE, Efecty o saldo, el mismo botón lleva al pago en línea (Mercado Pago), como «Pagar».
- **Pestaña flotante «Compra exitosa»** con el mensaje de espera debajo: «Tu recarga llegará al ID
  … en un máximo de 30 minutos, apenas verifiquemos tu pago». Sale al pulsar el botón que confirma
  el pago, tanto «Confirmar pago y enviar» como «Ya transferí» (pago Nequi con «Pagar»), y en ese
  mismo momento el servidor le escribe al dueño. Pequeña, abajo a la derecha (en el celular, a lo
  ancho y sobre la barra de compra); se cierra sola o con su ×. No marca nada como pagado: el
  pedido sigue «por verificar» hasta que el dueño confirma la transferencia.
- **Aviso al WhatsApp del dueño con CallMeBot** (opcional, `CALLMEBOT_APIKEY`; sin la API de
  WhatsApp Business): un solo mensaje, «Pedido pagado en TayGameStore», cuando el cliente paga por
  Nequi y lo confirma (nunca al crear el pedido), en texto plano, sin asteriscos, con datos mínimos
  autorizados (referencia, ID, servidor, recargas, total y pago;
  nunca el nombre ni el correo del cliente). Cola con reintentos; si CallMeBot falla, el pedido
  igual queda en el panel. Migración 0026 (solo amplía la lista de canales de avisos).
- **Solo Nequi por ahora** (decisión del dueño; más adelante, link de pago): con
  `MERCADOPAGO_NEW_PAYMENTS=false` la tienda no ofrece Mercado Pago ni abre cobros nuevos, y
  oculta sus preguntas frecuentes; los pagos de Mercado Pago ya iniciados, los reembolsos y los
  contracargos se siguen procesando. Por defecto `true`: sin la variable nada cambia.
- **Titular de Nequi enmascarado** (pedido del dueño: «mantener la privacidad»): en el pedido se
  ve «Tie*** de Pru***», no el nombre completo, que nunca sale del servidor.
- **Menos exposición**: la cuenta Nequi ya no se publica en `/api/config`; solo la ve quien tiene
  un pedido Nequi abierto, como antes del 2026-11-11.
- **Preguntas frecuentes**: se abren con un solo clic en cualquier parte. Antes, junto a una
  respuesta abierta, la pregunta cerrada se estiraba (101 px) y solo su título (45 px) respondía.
  Ahora cada una mide lo suyo y lleva una flecha que indica que se despliega.
- **Pruebas**: unitarias del envío a CallMeBot (sin red) y de la configuración; integración con la
  base real (aviso con datos mínimos, reintento, sin repetir al corregir, sin aviso sin clave);
  e2e del flujo completo en Chromium, WebKit y Firefox (sin abrir WhatsApp, con el aviso al dueño
  simulado) y de las preguntas frecuentes.

### Pedido por WhatsApp y tarjetas del catálogo del mismo tamaño (2026-11-18)

- **Pedido por WhatsApp** (versión 1, elegida por el dueño; canal «WhatsApp + pago en línea» con
  `ORDER_CHANNEL=ambos`): debajo del botón de pagar aparece «Revisar, pagar y enviar». El cliente
  revisa su pedido (cliente, ID, productos, descuentos y total con una referencia `WA-XXXXXX`),
  ve cómo pagar y lo envía a WhatsApp con un mensaje ordenado. Con Nequi ve el total, la cuenta y
  la referencia, y debe escribir los 4 últimos dígitos de su cuenta y marcar «Ya hice la
  transferencia» antes de enviar; con tarjeta, PSE, Efecty o saldo pide el enlace de pago seguro.
  Este canal no crea pedidos ni cobra: el dueño confirma por WhatsApp. El pago en línea sigue
  igual. Con `ORDER_CHANNEL=checkout` (por defecto) la tienda no cambia.
- La cuenta Nequi (llave, celular y titular configurados) se publica en `/api/config` solo con
  `ORDER_CHANNEL` `whatsapp` o `ambos` y Nequi activo (decisión del dueño, docs/pagos-nequi.md).
- El pedido por WhatsApp tiene versión de día: fichas claras y avisos en ámbar legible.
- **Tarjetas del catálogo**: todas miden lo mismo en cada pantalla (antes, en un celular de
  360 px, unas medían 324 px y otras 368 px porque algunos nombres ocupan dos líneas). El precio y
  los botones quedan a la misma altura en todas, y «Disponible» (o «Ahorra …») va siempre debajo
  del precio.
- **Pruebas**: unitarias del mensaje y del canal, de API para la cuenta Nequi y e2e del flujo por
  WhatsApp (sin contactar a nadie: número y cuenta ficticios y wa.me respondido en local).

### Modo claro «Arena esports» y presentación con compuertas (2026-11-17)

- **Modo claro «Arena esports»** (el oscuro no cambia): paleta fría y propia de una tienda gamer
  (blanco azulado, tinta índigo, violeta eléctrico, cian y magenta de neón, precios en naranja),
  bloques con esquinas biseladas tipo HUD y un filo de neón en diagonal, rejilla de arena en el
  fondo, títulos con el degradado violeta→magenta y «Store» en cian→violeta→magenta. Textos
  pequeños un poco más grandes (14 px) y bloques e íconos retocados para que nada choque en
  contraste.
- **Presentación con compuertas**: la pantalla se abre en dos hojas con el corte inclinado y filos
  de neón (cian y magenta), con aurora esports, mira HUD en las esquinas y un barrido de escáner.
  Al pulsar «Entrar», las hojas se cierran sobre el botón y se abren sobre el acceso. El recorte y
  los filos se pintan juntos en cada cuadro, así nunca se separan aunque la página esté ocupada.
- **Más rápida**: la presentación pasa de ~3,6 s a ~2,1 s y «Entrar» → acceso a la vista de ~1,7 s
  a ~1,25 s (medido en Chromium, escritorio y celular). Saltar, Escape y la versión suave con
  «reducir movimiento» siguen igual.

### Modo claro y oscuro, acceso nuevo y transición de entrada (2026-11-17)

- **Modo claro y oscuro**: el oscuro es el diseño original, sin cambios. El claro es la tienda «de
  día»: la misma marca sobre papel lila, tarjetas blancas y tinta azul marino, con los acentos
  oscurecidos lo justo para leerse sobre blanco. El muro de la portada se ve encalado
  (`art/muro-ladrillo-dia.svg`), con el letrero de neón y el grafiti intactos. El nombre
  TayGameStore va en tinta con «Store» en el degradado de la marca (la bienvenida usa
  `brand/tay-logo-tinta.svg`), y las palabras de color de los títulos llevan el degradado
  violeta→azul.
- **Interruptor** luna/sol (`role="switch"`): en la bienvenida y en la cabecera; en el celular, en
  el menú de la cuenta y en el pie (en la cabecera no cabe). La elección se guarda en el navegador
  (`tgs_tema`), se sincroniza entre pestañas y `/tema.js` la aplica en `<head>` antes de pintar:
  nunca se ve el otro tema un instante. Al cambiar, el nuevo tema se abre en círculo desde el
  interruptor (View Transitions; sin animación con «reducir movimiento»).
- **Acceso**: Tay arriba con lo que gana el cliente con su cuenta (historial, comprobantes y
  favoritos); «Continuar con Google / Facebook» a todo el ancho con un punto de estado (disponible,
  comprobando, no disponible); el botón queda ocupado mientras abre el proveedor (sin doble clic) y
  la próxima vez se marca «Último usado»; «Continuar como invitado» como segunda opción clara, que
  pasa a ser la principal si no hay proveedores. «Cerrar» tiene nombre accesible, el foco empieza
  en la ventana y Tab no se escapa a la tienda de detrás (en todas las ventanas).
- **Transición de entrada**: cuando el diamante se abre, el acceso llega por partes (Tay, cuentas,
  invitado y nota) en vez de aparecer de golpe. La presentación también tiene versión de día.
- **Pruebas**: e2e nuevas del tema (cambio, recuerdo, aplicación antes de pintar y logotipo de
  tinta) y del acceso (foco, Tab, Escape, sin proveedores, botón ocupado y «Último usado»).

### Comprobante tipo ticket y alertas de CodeQL (2026-11-15)

- **Comprobante (JPG y PDF)**: tarjeta tipo ticket sobre la banda de la marca, con el estado y su
  ícono (✓ confirmado, ! en revisión, × reembolsado), el total en grande (en gris si se reembolsó),
  cliente, método de pago, jugador (nick, ID y región), pedido, detalle con precio por unidad solo
  si hay más de una, y el código de verificación con el sello «TGS ORIGINAL». Ningún dato se corta
  con «…» ni se encima: lo largo se parte en líneas, las columnas se miden con el importe más largo
  y el alto sale del contenido. Más corto (693 frente a 823 px en un pedido normal) y más liviano.
- **Seguridad (CodeQL)**: el código de usuario («U-…») y la herramienta de prueba de carga usan
  `crypto.randomInt` (sin sesgo y criptográficamente seguro) en lugar de `byte % n` y
  `Math.random()` (alertas 2, 3 y 4). La alerta 1 (SHA-256 del verificador PKCE del acceso con
  Google) es un falso positivo: es el método S256 que exige el estándar (RFC 7636), sobre un valor
  aleatorio de 48 bytes, no una contraseña.

### Firma TayGameStore y mapa del proyecto (2026-11-12)

- Los cambios del repositorio se firman a nombre de **TayGameStore**, sin la firma del asistente
  (regla en `CLAUDE.md`).
- `docs/MAPA-DEL-PROYECTO.md`: qué es lo original frente a los duplicados, cómo funciona una compra,
  cómo está organizado el código y cómo se publica.
- Solo documentos: la tienda no cambia.

### Portada en iPhone Plus y Pro Max, tabletas y Safari (2026-11-08)

- **iPhone 14, 15 y 16 Plus y Pro Max (428–440 px) y Surface Duo (540 px)**: los dos botones de
  la portada cabían en una fila y el grafiti se quedaba sin espacio a su derecha: el grafitero salía
  cortado por el borde y las letras «TayGameStore» quedaban fuera de la pantalla. Ahora los botones
  van uno debajo del otro, como en los demás celulares, y el grafiti se ve entero a su lado.
- **Celulares en horizontal y tabletas de 1024 px en horizontal (901–1060 px)**: el texto del panel
  de estado («Listo para tu próxima recarga» y el precio) salía cortado. La bóveda se achica para
  dejarle sitio; en pantallas más anchas no cambia.
- **Safari (iPhone, iPad y Mac) de 901 px en adelante**: el panel de estado tapaba «Store» del
  título (96 px en el iPhone 16 Pro Max en horizontal, 23 px en un Mac de 1280–1440 px). Ahora
  Safari reparte las columnas igual que Chrome y Firefox.
- **Galaxy Z Fold 5 cerrado (344 px)**: las letras del grafiti se salían 2 px; el grafitero se
  achica un poco, con su misma proporción.
- **JioPhone 2 (240 px)**: el texto del panel de estado salía cortado; ahora va debajo de la bóveda.
- Tay, el grafitero y el muro conservan su proporción en todos los tamaños medidos, y el muro no
  cambia de escala cuando Safari muestra u oculta sus barras.
- La prueba de dispositivos revisa ahora la portada: el grafiti dentro de la pantalla, el texto del
  panel sin cortes y la marca sin tapar.

### Dispositivos: lo que solo se veía con los datos de producción (2026-11-04)

- **JioPhone 2 en vertical**: con WhatsApp y correo configurados, los dos botones de la sección
  «Pedido» ensanchaban la página (307 px) y el celular la alejaba. Ahora van uno debajo del otro.
- **JioPhone 2 en horizontal**: con un paquete en el carrito, la burbuja de WhatsApp tapaba el
  carrito de la cabecera. En pantallas de 300 px de alto o menos las burbujas van una al lado de la
  otra, y la barra de compra muestra solo el total.
- **Celulares de 344–360 px con un total largo** («$ 150.000 COP»): la barra de compra crecía y las
  burbujas de soporte la tapaban. Ahora siguen el alto real de la barra.

### La tienda se adapta a todos los dispositivos de Chrome DevTools (2026-11-04)

- A pedido del dueño, la tienda se revisó en los 46 dispositivos de la lista de Chrome DevTools
  (74 tamaños distintos: vertical, horizontal y plegables cerrados y abiertos), y se corrigió lo que
  fallaba (`50-dispositivos.css`):
  - **Cabecera de 901 a 1100 px** (iPad mini en horizontal, iPad Pro 13 y Surface Pro en vertical,
    y celulares grandes en horizontal): «Seguimiento» y «Soporte» quedaban debajo de la búsqueda;
    la cuenta y el carrito se muestran con su ícono.
  - **Búsqueda y menú de la cuenta**: las burbujas de soporte y la barra de compra los tapaban; se
    ocultan mientras están abiertos. En celular en horizontal se salían por abajo: ahora se
    desplazan dentro de su caja. Escape también cierra el menú de la cuenta.
  - **Carrito en celular en horizontal**: la lista de paquetes quedaba en una franja diminuta; ahora
    se desplaza el panel entero.
  - **Pantallas angostas**: el Galaxy Z Fold 5 cerrado (344 px) y el JioPhone 2 (240 px) se
    desplazaban de lado o alejaban la página; ya no. En el JioPhone 2 los paquetes, los medios de
    pago y «Así llegan tus diamantes» van en una sola columna (en dos se cortaban el precio y
    palabras), el menú de la cuenta cabe en la pantalla y la barra de compra pone el total arriba y
    «Revisar pedido» debajo.
  - «Continuar como invitado» tiene un área táctil de 31 px (antes 17). Con mouse, los enlaces del
    pie y «¿Dónde encuentro mi ID?» pasan de 21 a 25 px de alto, sin mover nada.
- Prueba nueva `e2e/dispositivos.spec.ts`: los 74 tamaños, sin desplazamiento lateral (también con
  un paquete en el carrito), el menú de la cuenta dentro de la pantalla y sin controles tapados en
  el menú, la búsqueda, la barra de compra y el carrito.

### Catálogo: tarjetas sin «Directo a tu ID» ni el precio por cada 100 diamantes (2026-11-04)

- A pedido del dueño, cada paquete deja de mostrar «Directo a tu ID» y «≈ $ … c/100». Siguen el
  nombre, los diamantes totales, el precio, «Disponible» y los botones; los precios no cambian.

### Portada: el grafiti nítido y legible, y con aire en celular (2026-11-03)

- **Nítido y sin opacar**: en computador el grafiti quedaba debajo de la sombra del panel, que lo
  oscurecía; ahora va encima (sin tapar el panel ni el texto). Las letras aparecen solo con
  opacidad: con la escala animada se dibujaban borrosas. El relleno es de colores sólidos, sin la
  franja blanca translúcida.
- **Legible en celular**: los contornos crecen y se achican con la letra; fijos en píxeles tapaban
  los huecos de la «e», la «a» y la «o».
- **Con aire en celular**: «Tay» y «GameStore» ya no se montan una sobre otra, y el grafitero y el
  grafiti caben en la franja de los botones, sin pegarse al texto de arriba ni a los pasos
  «01 / 02» de abajo.

### Portada: el grafiti más nítido y pintado en bucle sin fin (2026-11-03)

- **Más nítido y con colores vivos** (el dueño lo veía «opaco»): relleno saturado (cian, violeta y
  fucsia) con un brillo blanco, contorno oscuro alrededor del blanco y una nube de fondo más suave.
  El paralaje del fondo con el puntero se mueve en píxeles enteros: con fracciones el texto se veía
  borroso.
- **Se repite sin fin, cada 14 s**: el grafitero pinta «TayGameStore» letra por letra, la pieza se
  queda, se desvanece en el mismo orden en que se pintó y vuelve a pintarla. El grafitero rocía
  mientras pinta y sacude la lata entre una pintada y otra.

### Portada: el muro del barrio con un grafitero que pinta «TayGameStore» (2026-11-03)

- **Fondo propio y hecho a mano para la portada** (el dueño vio el mapa «muy genérico y muy IA» y
  pidió «un personaje callejero grafiteando TayGameStore, estilo grafiti, frame por frame»):
  - Muro de ladrillo de noche (`art/muro-ladrillo.svg`).
  - Un grafitero (`art/grafitero.svg`, 10 cuadros dibujados) animado cuadro por cuadro: rocía la
    pared y después sacude la lata y parpadea.
  - El grafiti «TayGameStore» se pinta letra por letra con el rocío (`art/rocio.svg`): contorno
    blanco, sombra en 3D, relleno de colores, nube de color, goteras y un brillo. Letra Sedgwick Ave
    Display (OFL), recortada a esas letras (4 KB).
  - En computador va bajo el panel, con el grafitero a la izquierda; en tableta y celular, a la
    derecha de los botones. En pantallas anchas sigue el letrero «ABIERTO».
  - Empieza cuando se abre la tienda (antes estaba oculta y la animación se perdía).
  - El ícono de Tay, el texto, los botones y el panel no cambian.
- `effects/vitrina.js` copia la caja del panel y la de los botones en variables CSS; sin ese dato
  solo se ve el muro.
- Solo se anima transform y opacity; con «reducir movimiento» el grafiti queda pintado y el
  grafitero quieto. Se quitan `49-fondo-zona.css` y `art/mapa-zona.svg`.

### Portada: «mapa de la zona» en lugar del fondo giratorio (2026-11-03)

- **El fondo de la portada ya no es un barrido que gira sin parar**, sino un mapa táctico propio de
  la tienda (pedido del dueño: más profesional, creativo y de su temática):
  - curvas de nivel, cuadrícula con coordenadas y cotas que son las cantidades de los paquetes de
    diamantes (572, 1166, 2398, 6160);
  - la zona segura rodea el panel de estado y se cierra despacio, con la «tormenta» violeta por
    fuera y el aviso «ZONA 2»;
  - una ruta de salto con un marcador que la recorre;
  - drops de diamantes (el ícono de la tienda) que emiten un pulso, con su cantidad;
  - un escaneo de luz que baja por el mapa.
- Más fluido que antes: en escritorio sin tarjeta gráfica la portada pasó de ~35 a ~49 cuadros por
  segundo (de ~119 a ~50 cuadros largos en 5 s); en celular con CPU 4× más lenta sigue en ~60. Todo
  se mueve con transform y opacity, se pausa fuera de pantalla y queda quieto con «reducir
  movimiento».
- En celular y tableta la zona rodea el panel, que va abajo, sin cruzar el texto.
- Una prueba (e2e/motion) comprueba que nada del fondo gira y que solo anima transform y opacity.

### Cabecera sin la píldora «TAYPULSE» (2026-11-03)

- **Se quitó de la cabecera la píldora «TAYPULSE · Sistemas listos para operar»** (pedido del
  dueño). El estado real de la tienda sigue a la vista en el panel «Estado de operación» del
  inicio (catálogo, verificación, pagos y entrega).
- Se borraron su HTML, la línea que escribía su texto y el CSS que solo la usaba. La cabecera
  no cambia de sitio: el menú, la cuenta y el carrito quedan donde estaban.
- La prueba de la cabecera (e2e/quality) comprueba que la píldora no vuelve.

### Inicio fluido y nítido (2026-11-03)

- **La presentación, la bienvenida y «Entrar» ya no se entrecortan en computador**, sin quitar
  ninguna animación. Medido en Chromium de escritorio (4 pasadas): la presentación pasó de ~38 a
  ~53 cuadros por segundo (de ~41 a ~5 cuadros largos) y la bienvenida de ~50 a ~56. En celular
  (CPU 4× más lenta) sigue en ~60.
- Causa: filtros que el navegador recalculaba en cada cuadro (luces de fondo desenfocadas, sombra
  de Tay mientras parpadea y flota, letras con desenfoque). Ahora:
  - las luces son degradados ya difuminados;
  - el resplandor de Tay es parte de su dibujo;
  - las letras del logotipo entran nítidas;
  - el destello del logotipo es una luz de texto.
- Una prueba automática (e2e/motion) avisa si vuelve un filtro animado al inicio.
- «Entrar» mejora poco (~25 → ~29): lo que más pesa ahí es el desenfoque de fondo de la ventana
  de acceso, que no se tocó (regla del dueño).

### Hoja en tiempo real: pestaña «Pedidos en vivo» (2026-11-03)

- **Cada pedido aparece en la hoja apenas el cliente lo crea**, con cualquier método de pago
  (Mercado Pago o Nequi), en una pestaña nueva «Pedidos en vivo». Antes, un pedido de Mercado
  Pago solo llegaba a la hoja al pagarse.
- La misma fila se reescribe con cada cambio: ID verificado, método elegido, pago iniciado,
  aviso de transferencia, pago confirmado, entrega, revisión, reembolso o vencimiento.
- Sin datos personales: referencia, hora, estado, método, paquete, total, estado del pago y de la
  recarga, comprobante y plazo.
- Al publicar, la pestaña se llena sola con todos los pedidos que ya existen. En cada pasada de
  la tarea de avisos, una consulta recoge los pedidos que cambiaron sin pasar por la cola (por
  ejemplo, un pago rechazado por Mercado Pago).
- Crear un pedido no espera a Google: la fila sale en segundo plano.
- La tienda ya no puede volver a escribir una fila al final de la pestaña (fila 1001) aunque el
  dueño tenga casillas u otras columnas propias: busca la tabla solo en sus columnas
  (incidente del 2026-11-02).

### Casillas en la hoja: «✓ Pago verificado» con referencia y «✓ Enviado» (2026-11-02)

- **«Pagos pendientes»** tiene tres columnas tuyas al final:
  - U «✓ Pago verificado (tú)», una casilla;
  - V «Referencia Nequi (tú)», la referencia del movimiento que ves en tu app Nequi;
  - W «Respuesta de la tienda».
- **Marcas U con la referencia en V y la tienda confirma el pago** con las mismas reglas que el
  botón Confirmar del panel: total exacto del pedido, referencia única, solo pedidos Nequi, pedido
  vencido → revisión. Sale el comprobante numerado, el cliente ve su pedido pagado y el pedido
  pasa a «Entregas». **Sin referencia no confirma.** Rechazar sigue siendo del panel.
- **«Entregas»**: la columna T es ahora la casilla «✓ Enviado (tú)». Marcada, el pedido queda
  entregado y el cliente ve «¡Envío exitoso!». «En proceso» y «No se pudo entregar» se marcan en
  el panel.
- La confirmación desde la hoja no pide el segundo paso del panel: la protege que solo tú y la
  cuenta de servicio pueden editar la hoja (riesgo aceptado por el dueño; ver
  `docs/google-sheets.md`, «Riesgos»).
- La tienda lee las casillas sin formato (`UNFORMATTED_VALUE`), así funciona igual con la hoja en
  español o en inglés. «Léeme», «Hoy» y «Por verificar» explican el flujo nuevo.

### Método de pago y estado del comprobante en la hoja (2026-10-29)

- **«Pagos pendientes»** tiene dos columnas nuevas, junto al estado del pago:
  - «Método de pago»: «Nequi (transferencia)»;
  - «Estado del comprobante»: sale solo «🔎 Por verificar» en cuanto el cliente pulsa «Ya
    transferí». Pasa a «✅ Verificado» o «✖️ Rechazado» cuando lo confirmas o rechazas en el
    panel, y dice «Sin enviar» mientras no avise.
- **«Por verificar»** también las muestra.
- **«Entregas»**: la columna «Operación de pago» se llama ahora «Método y operación de pago».
- El comprobante del cliente en la tienda ya mostraba «Nequi · Transferencia Nequi por
  verificar»: no cambia.

### Cambiar el estado de un pedido desde la hoja, conectado de verdad con la tienda (2026-10-29)

- **«Entregas» tiene tres columnas tuyas**:
  - T «Cambiar estado (tú)», una lista con «🔄 En proceso», «✅ Entregado» y «⚠️ No se pudo
    entregar»;
  - U «Nota del cambio (tú)»;
  - V «Respuesta de la tienda».
- **Cada 30 segundos la tienda lee la columna T** y aplica el estado con las mismas reglas y el
  mismo historial que el panel:
  - el pedido cambia de estado y el cliente ve «¡Envío exitoso!»;
  - la columna B se actualiza;
  - en V responde «✔️ Aplicado…» o «✖️ No se aplicó: motivo»;
  - T y U se vacían solas.
- **Lo que no hace**:
  - nunca entrega un pedido sin pago confirmado;
  - no deshace una entrega ni salta una revisión;
  - no toca pagos: confirmar o rechazar Nequi sigue siendo solo del panel.
- El historial lo firma la cuenta del dueño, marcado `via: google_sheet`.
- **Datos del jugador en «Pagos pendientes» y «Por verificar»**: ID, nickname, cómo se confirmó,
  servidor y región (columnas N a R, al final para no mover las fórmulas). Lo pidió el dueño.
- Hoja real ampliada con copia de seguridad previa. Probada antes en la copia con datos
  ficticios. «Léeme» explica cómo usar las columnas nuevas.

### La hoja de Google ya recibe los pedidos reales (2026-10-29)

- El dueño cargó la llave de `tienda-hoja` en Render: desde las 14:39 UTC la tienda escribe en la
  hoja real.
- Puesta al día al conectar: 6 pagos Nequi que faltaban en «Pagos pendientes» y los 64 usuarios,
  todos sin error.
- Probado con un pedido real: su fila apareció 1,5 s después de crearse y «Hoy» lo contó al
  momento.
- «Léeme» de la hoja: el estado dice que ya está conectada y qué hacer si un día deja de
  actualizarse.
- Sin cambios en el código de la tienda.

### La hoja calcula sola qué hacer y los reportes: «Hoy», «Por verificar» y «Reporte mensual» (2026-10-29)

- **«Hoy»** (primera pestaña): dice si estás al día o cuántas cosas tienes por atender.
  - Qué toca: pagos Nequi por verificar, recargas por entregar, pedidos en revisión y avisos de
    LootBar, con los minutos del más antiguo.
  - Cifras de hoy, 7 días, el mes y desde el inicio: ventas, reembolsos, neto, compras de
    LootBar, ganancia, margen, Nequi frente a Mercado Pago y tiempos de entrega.
  - Si la tienda está escribiendo en la hoja.
- **«Por verificar»**: los pagos Nequi que el cliente avisó, el más antiguo primero, con lo
  necesario para buscarlos en la app Nequi.
- **«Reporte mensual»**: un mes por fila con ganancia y margen.
- Son fórmulas: se recalculan cada minuto y con cada fila nueva. No cambian ningún pedido, no
  agregan datos personales y la hoja sigue privada.
- **Make:** comprobado que no está conectado ni automatiza nada con la tienda
  (`eventosExternos: false`). La hoja hace los reportes sin Make.

### La hoja de Google se pone al día sola al conectarla (2026-10-29)

- **Antes:** los pedidos que pasaban con la hoja apagada nunca llegaban a ella.
- **Ahora:** al arrancar con la hoja conectada, la tienda escribe la fila de «Entregas» de cada
  pedido pagado y la de «Pagos pendientes» de cada pedido Nequi que no la tenían, con su estado
  actual.
- **Filas fallidas:** también reintenta las filas que quedaron fallidas (por ejemplo, con una
  llave que no servía), así que basta corregir la llave y reiniciar.
- **Sin repetidos:** no duplica las filas que ya existen.
- Guía de la hoja: estado real en producción, cada cuánto se actualiza (al momento, 1–2 s) y por
  qué no hace falta Make para esto.
- **Hoja real:** el recálculo pasa a «Al cambiar y cada minuto» («Esperando (min)» avanza sola) y
  los textos de «Por entregar» y «Léeme» mencionan Nequi y «ENVIADO».
- **Prueba corregida:** la prueba nueva borraba filas de la cola con el rol de la tienda, que no
  tiene permiso para borrar (así debe ser); ahora esa preparación la hace el dueño de la base.

### Carrito más grande, logotipos oficiales en el acceso e íconos de juegos (2026-10-28)

- **Carrito:**
  - El ícono y el botón son más grandes: 27 px y 48 px en el celular, 24 px y 44 px en el PC.
  - El contador queda entero dentro del botón; antes el borde lo cortaba.
  - La búsqueda y la cuenta crecen a la misma altura para que la cabecera quede pareja.
  - En teléfonos de 380 px o menos, los botones miden 44 px para que la fila quepa.
- **Acceso:** los botones de Google y Facebook muestran los logotipos oficiales de cada marca en
  lugar de las letras «G» y «f». Solo cambia el ícono; el flujo de acceso es el mismo.
- **Juegos:** cada juego tiene un ícono propio con sus colores en lugar de letras sueltas: llama
  con diamante (Free Fire), bloque (Roblox), caja con paracaídas (PUBG Mobile) y escudo con espada
  (Mobile Legends). No son sus logotipos; los términos siguen diciendo que la tienda no los usa.

### Presentación, bienvenida y transiciones también en celulares (2026-10-28)

- **Con «reducir movimiento»** (en muchos celulares: «Quitar animaciones» o «Reducir
  movimiento»), la tienda ya no apaga todo el inicio: muestra una **versión suave** con la misma
  presentación (Tay, el logotipo, el lema y la barra con la carga real), la bienvenida y la
  transición «Abriendo TayGameStore…» al pulsar «Entrar», solo con fundidos (sin piezas que
  vuelan, sin diamante que crece y sin zoom). Antes, en esos teléfonos no se veía nada.
- **Con el dedo:** al tocar o arrastrar sobre la vitrina de paquetes, Tay mira hacia el dedo, la
  vitrina se inclina y salen destellos de diamante; al soltar, todo vuelve al centro. En la
  presentación, Tay también se inclina hacia el dedo. Antes estos efectos solo respondían al
  ratón. El botón «Entrar» ya no se mueve bajo el dedo (el efecto magnético queda para ratón).
- Respuesta al toque en un celular simulado con la CPU 4 veces más lenta: 80–96 ms (bueno: menos
  de 200 ms). Las variables de inclinación se aplican solo a lo que se inclina, no a toda la
  bienvenida.
- La presentación sigue saliendo una vez por pestaña; en una pestaña nueva se ve otra vez.

### Panel «LIVE STORE» compacto y cómodo en el celular (2026-10-28)

- Menos texto, lo esencial intacto: estado y hora de la última comprobación, título, **«Desde
  $ 3.800»** resaltado junto a los medios de pago (o al aviso de modo prueba), y las barras de
  catálogo, verificación, pagos y entrega con un valor corto. Sin notas debajo de cada barra. La
  entrega muestra el plazo configurado (`LEGAL_DELIVERY_TIME`, si es corto, p. ej. «24 horas») o,
  si no lo hay, cómo llega la recarga: «A tu ID».
- En el celular la bóveda vuelve a la izquierda del texto, cuadrada y completa (antes se estiraba
  en una franja recortada); el panel pasa de ~700 a ~360 px de alto a 360 px de ancho.
- «Protección de flujo» y «Comprobante digital» como enlaces discretos en una línea, igual que
  en el diseño original.

### Panel «LIVE STORE» con el diseño elegido por el dueño, más claro y funcional (2026-10-28)

- Vuelve el diseño que el dueño prefirió (bóveda, «LIVE STORE», estado de operación y una barra
  por servicio), corregido y con función en cada parte:
  - Ningún texto se monta sobre una barra: las filas comparten tres columnas (etiqueta, barra,
    valor) y la de la etiqueta mide lo que la más larga («VERIFICACIÓN»).
  - Cada barra dice algo: llena si el servicio está activo, a medias si es limitado o cargando,
    casi vacía si no está disponible. Debajo, una nota con el dato útil: cuántos paquetes hay y
    desde qué precio, cómo se verifica el ID, con qué se paga y el plazo de entrega.
  - La etiqueta y el color del panel siguen el estado real («LIVE STORE» en verde, «MODO
    PRUEBA» en ámbar, «PAUSADA» o «SIN CONEXIÓN» en rosa).
  - La hora de arriba es la de la última comprobación con el servidor («Actualizado 08:32
    a. m.»), no un reloj decorativo.
  - «Protección de flujo» abre la explicación de seguridad y «Comprobante digital» lleva al
    verificador de comprobantes.
- Sin animaciones continuas ni inclinación con el puntero: la respuesta al tocar y escribir se
  mantiene (mismas capas de composición y mismos tiempos medidos).

### Respuesta más rápida al tocar y escribir y panel de estado funcional (2026-10-28)

- Panel del inicio («LIVE STORE»): ahora es una lista de estado sin barras ni imagen, que ya no
  monta el texto sobre la barra (pasaba con «VERIFICACIÓN»). Cinco filas con datos del servidor:
  catálogo (cuántos paquetes hay), verificación del ID (al instante o por el equipo), pagos (con
  qué medios), entrega (el plazo de los términos) y soporte (WhatsApp y/o correo), cada una con una
  nota corta de qué significa para el cliente. Etiqueta de estado real («Tienda abierta», «Modo
  prueba», «Compras pausadas»…) en lugar de «LIVE STORE» fijo, y dos accesos: «Consultar mi
  pedido» y «Hablar con soporte». Sin reloj, sin inclinación con el puntero.
- Teclas: el sonido de bienvenida se prepara justo después del toque, no dentro de él, y la
  preferencia de sonido se lee una vez; el procesamiento de cada tecla bajó de ~290 ms a ~0.
- Toques y escritura (medido con la CPU 4× más lenta, mediana de 4 corridas, antes → ahora):
  escribir el ID 264 → 80 ms, el nombre 232 → 88 ms, una tecla en la presentación 216 → 124 ms,
  entrar como invitado 388 → 296 ms, agregar al carrito 348 → 296 ms.
- Quitado lo decorativo que se redibujaba sin parar o retrasaba cada cuadro: las partículas de
  fondo, la aparición animada de las secciones al bajar (entraban desenfocadas durante 1 s), el
  aura que palpitaba en los botones principales y el desenfoque del fondo dentro de la tienda
  (cabecera, botones, burbujas, avisos; ahora con fondos casi opacos). La ventana de acceso y la
  bienvenida no cambian.
- El catálogo solo vuelve a dibujar la tarjeta que cambió (antes rehacía las seis con su arte en
  cada toque) y ya no se fuerza un cálculo de diseño de toda la página al cambiar el carrito o al
  pulsar un botón. Capas de composición: de 113 a 61.

### Transiciones sin cruces con forma de diamante y sonido de bienvenida (2026-10-27)

- Las animaciones ya no se cruzan: cada fase empieza cuando termina la anterior (medido cuadro a
  cuadro y con una prueba automática). Antes, al abrir se veía medio segundo la bienvenida antes
  de la presentación, el logotipo se desvanecía encima del titular y, al pulsar «Entrar», la
  bienvenida se veía a través de la capa y el acceso aparecía mientras Tay aún salía.
- Presentación: Tay se arma, luego el logotipo letra a letra (con un brillo que recorre solo las
  letras), Tay guiña, sale con el logotipo y un diamante con borde de luz se abre desde su centro
  para dejar ver la bienvenida, que entra después.
- «Entrar»: la bienvenida se va, un diamante nace del tamaño del botón y cubre la pantalla,
  «Abriendo TayGameStore…» con su barra, y el diamante se abre sobre la ventana de acceso ya lista
  (la ventana no cambia). Unos 1,5 s en total.
- Los destellos del puntero salen solo sobre la vitrina (ya no cruzan el texto).
- Sonido de bienvenida propio, sintetizado en el navegador (sin archivos ni licencias): un
  destello de cristal de 1,6 s y un sonido corto al «Entrar». Los navegadores no dejan sonar una
  página hasta que el visitante la toca, así que suena con el primer toque (durante la
  presentación espera a que se abra el diamante), una vez por visita. Botón «Activar sonido» /
  «Silenciar» en la presentación y la bienvenida; si se silencia, se recuerda.
- Política de cookies: se informan las claves `tgs_sonido`, `tgs:presentacion` y
  `tgs:bienvenida-sono`.

### Nequi en la vista previa, comprobante para compartir y burbujas de soporte (2026-10-27)

- «Compartir» del comprobante ahora se ve siempre (antes solo aparecía en navegadores que
  comparten archivos, así que en computador no estaba). Se activa con el pedido pagado. En el
  celular abre el menú de compartir con la imagen y un texto con el número, el pedido, el total y
  el código para verificarlo. Donde no hay ese menú, descarga el JPG y ofrece WhatsApp (sin
  número: el cliente elige a quién), correo o «Copiar datos».
- En la columna del comprobante, JPG y PDF van lado a lado y «Compartir» en su propia fila (antes
  se recortaba).
- Vista previa (nunca en producción): Nequi como método de pago con una llave y un titular
  **ficticios**, aviso «Ya transferí» y una revisión del dueño simulada (confirmar, rechazar o
  revisar después). La vista previa ahora emite comprobantes numerados con código de prueba
  («V0-…») que pasan «Verificar comprobante», y muestra las dos burbujas (WhatsApp con un número
  ficticio que no se marca: sale un aviso). En la tienda real, las burbujas salen con los canales
  que configura el servidor y solo dentro de la tienda.

### Inicio animado e interactivo (2026-10-27)

- Mismo recorrido del sitio publicado (abrir → bienvenida → «Entrar» → acceso), ahora con
  presentación: al abrir, Tay se arma faceta a faceta, el logotipo aparece letra a letra y la
  barra avanza con la carga real del catálogo (1,9 a 3,6 s). Se puede saltar (botón, Escape,
  Enter o espacio), sale una vez por sesión y no aparece al volver de pagar ni con un enlace de
  seguimiento.
- La bienvenida entra por partes y reacciona al puntero: la vitrina se inclina, Tay sigue el
  cursor con la mirada, destellos de diamante y botón «Entrar» magnético con brillo.
- Al pulsar «Entrar»: transición corta «Abriendo TayGameStore…» y luego la ventana de acceso,
  que no cambia.
- Con movimiento reducido no hay presentación ni animaciones de entrada; sin JavaScript tampoco.

### Marca propia: tipografía, logo, íconos, bienvenida y comprobante (2026-10-27)

- Tipografía con identidad propia y un solo sistema: Unbounded (títulos, marca, precios y
  totales) e Instrument Sans (texto e interfaz), servidas por la tienda (OFL 1.1, licencias en
  `/fonts`). Escala fluida que crece con la pantalla: el texto que se lee pasa de 12 a 13,5 px
  como mínimo y los rótulos de 11 a 12 px; de unos 28 tamaños distintos a una escala definida.
- Botones en tres alturas (38/46/54 px en escritorio, 42/48/54 px en el celular) con la misma
  forma y texto legible; en el celular la acción principal de cada tarjeta ocupa el ancho.
- Logo de Tay redibujado en alta calidad: emblema facetado con luz y sombra, símbolo
  simplificado que se lee a 16 px (cabecera, favicon), ícono de app y logotipo «TayGameStore» en
  trazos vectoriales (`brand/`, `tools/marca/logotipo.py`). Imagen social, ícono de app y favicon
  regenerados; la imagen social pesa 251 KB para que WhatsApp la muestre.
- Íconos de dos tonos (trazo del color del texto y relleno cian→violeta de la marca).
- Bienvenida nueva: promesa clara, oferta del servidor, botón grande, los 4 pasos de la compra y
  una vitrina con los 6 paquetes y Tay; cantidad y precio solo si el catálogo los trae.
- Comprobante como recibo: banda de marca, datos en celdas, total destacado, código de
  verificación en su propia fila y borde de ticket. El JPG/PDF descargable tiene el mismo diseño.
- Portada sin huecos: el panel de estado muestra la bóveda de diamantes. Páginas legales con la
  misma tipografía.
- La ventana de acceso no cambia: conserva sus fuentes e ícono (captura 02 idéntica en los 3
  tamaños).

### Tienda con acabado profesional (2026-10-27)

- Cada paquete tiene su arte en lugar de los íconos repetidos, y el valor se ve al crecer: 3
  gemas, montón, bolsa, cofre, cofre adornado y bóveda (`src/web/public/art`, WebP de 480 px,
  7–24 KB, carga diferida, sin metadatos). Imágenes generadas para la tienda, sin logos ni
  diamantes del juego; procedencia en el informe legal §4.
- La promoción es un banner con un cofre que se funde con el fondo; el texto y «Ver tarifas»
  quedan a la izquierda.
- Celular: barra de compra fija abajo con lo elegido, el total y «Revisar pedido» (lleva al
  siguiente paso). Se oculta en la bienvenida, en escritorio y con el pedido a la vista; las
  burbujas de soporte y los avisos suben para no taparse.
- La ventana de acceso no cambia (capturas 01 y 02 idénticas; solo se regeneró la 03).
- Vista previa: incluye cookies y reembolsos, y su aviso de «entorno de prueba» sube para no
  tapar la barra de compra.

### Legal y accesibilidad (2026-10-25, `docs/legal/INFORME-CUMPLIMIENTO-2026-10-25.md`)

- Páginas nuevas `cookies.html` (solo cookies técnicas, con nombre, uso y duración) y
  `reembolsos.html` (cancelación, retracto de 5 días hábiles, excepción tras la entrega,
  reversión del pago y cómo pedirlo). Términos y privacidad reescritos según la Ley 1480, el
  Decreto 587 de 2016, la Ley 1581 y el Decreto 1377 (plazos de consultas y reclamos, menores,
  datos fuera de Colombia, encargados). Las 4 con `noindex` y enlazadas desde el pie, con
  «Datos del vendedor». Las páginas nuevas no repiten datos del dueño: enlazan a esa sección.
- La franja de promoción dice hasta cuándo rige, en hora de Colombia (Ley 1480, art. 33).
- Afirmaciones sin respaldo fuera: la cifra fija «24 ms»; «Factura» pasa a «Comprobante» o
  «Pedido» (el comprobante no es factura electrónica de la DIAN, y los términos lo dicen).
- Fuentes servidas por la propia tienda (OFL 1.1, con su licencia): ningún tercero recibe la IP
  del visitante al cargar la página. CSP `font-src 'self'`. Prueba e2e nueva: 0 peticiones a
  otros dominios.
- Accesibilidad (WCAG 2.2 AA, axe con todas las gravedades: 0 avisos): el texto blanco sobre el
  degradado de los botones pasa de 3,4:1 a 4,7:1 como mínimo (contador del carrito y estrella de
  favoritos también); los 9 botones «×» dicen qué cierran; enlaces del pie de 24 px; la tabla de
  cookies se alcanza con teclado; las burbujas de soporte ya no tapan el final del pie.
- La ventana de acceso no cambia (captura 02 idéntica en los 3 tamaños).

### Seguridad (auditoría A–P del 2026-10-25, `docs/seguridad/AUDITORIA-2026-10-25.md`)

- El código de la app autenticadora del panel sirve una sola vez (RFC 6238 §5.2): ni el de la
  activación ni uno ya usado vuelven a abrir el panel dentro de su ventana de 30 s. Columna
  `users.mfa_totp_last_step` (migración 0024, solo agrega).
- Los registros de cada petición ya no guardan la IP del cliente en claro, solo su huella con
  clave (como promete la política de privacidad).
- Escudo anti-abuso: reconoce más sondeos de PHP (`.phtml`, `.phar`, `.phps`, `.inc`,
  `.user.ini`, `/phpinfo`, `%00`, `php://`, `composer.lock`, depuración de Laravel y Symfony).
  La tienda no usa PHP; quien busca esas rutas es un escáner, y con 2 intentos queda bloqueado.
- Dependencias: `fast-uri` 3.1.9 / 4.2.3 e `ip-address` 10.7.4 (avisos moderados en
  dependencias de `fastify` y `@fastify/rate-limit`); `smtp-server` 3.21.1 (solo pruebas).

### Corregido (UI/UX en celular, medido a 360 px)

- En las tarjetas de producto el «+» de la cantidad ya no queda cortado (7 px a 360 px y
  17 px a 320 px con pantalla táctil; 20 px a 320 px con ratón): si no cabe junto a «Agregar»,
  baja a su propia fila con botones de 44 px. Los botones − y + dicen a los lectores de pantalla
  qué paquete cambian. Prueba e2e nueva en 7 tamaños, táctil y ratón.
- El pedido vacío ya no ocupa media pantalla antes del formulario en celular y tableta: muestra
  la cabecera, el total y «Aquí verás tu resumen cuando agregues una recarga».
- Los 4 pasos del inicio se ven en 2 × 2 (antes 3 + 1) y «Opiniones» sin reseñas muestra un
  solo aviso (antes dos seguidos).
- Accesibilidad: axe sin avisos en la tienda (el título del panel «LIVE STORE» sigue el orden de
  títulos y la burbuja de soporte es una región con nombre).

### Cambiado (landing más clara, sin quitar secciones ni animaciones)

- La bienvenida dice qué se compra y cómo: «Escribe tu ID de Free Fire, elige tus diamantes y
  paga en línea», el precio «desde» real del catálogo y los medios de pago activos (del servidor).
- Etiquetas en español claro en vez de jerga técnica en inglés («NEXUS CATALOG», «ORDER DESK»…);
  pasos del inicio en lenguaje del cliente (ID → diamantes → pago → recarga).
- Precios en una sola línea y con cifras del mismo ancho; si no cabe, «Disponible» baja.
- Sistema de tipografía: el texto que se lee (descripciones, ayudas, formularios, pie) pasa de
  11 a 12 px con dos variables (`--fs-2xs` y `--fs-label`); los rótulos en mayúsculas e
  insignias siguen en 11 px.
- Los botones de compra (Agregar, −/+, favoritos, juegos, «Entrar») se hunden un poco al
  presionarlos (sin movimiento si el sistema lo pide) y «¿Dónde encuentro mi ID?» se toca con el
  dedo en toda su fila.
- El acceso (Google y Facebook) queda exactamente como estaba, a pedido del dueño.

### Seguridad (dependencias al día)

- `fastify` 5.12.5 → 5.12.7: incluye la versión de seguridad 5.12.6 (aviso GHSA-389g-gv7q-r4x8).
- `nodemailer` 10.1.0 → 10.1.7: quita credenciales en redirecciones a otro origen y limita el
  trabajo que un mensaje puede provocar.
- `zod` 4.6.5 → 4.6.7: comprueba el tamaño de listas y conjuntos antes de leer sus elementos.
- `@fastify/helmet` 13.2.0 (la tienda no usa opciones de helmet por ruta: sin cambio de
  comportamiento) y parches de desarrollo (`vite`, `vitest`, `prettier`, `typescript-eslint`,
  `@types/node`, `smtp-server`, `@axe-core/playwright`). `@playwright/test` sigue en 1.56.1.

### Agregado (nombre de usuario para cada cliente y pestaña «Usuarios» en la hoja)

- Pedido del dueño (2026-10-21): cada cliente, invitado o con cuenta de Google o Facebook,
  recibe un nombre de usuario al azar (p. ej. «HalconFugaz482») que ve en la cabecera y puede
  cambiar en «Cuenta → Cambiar nombre de usuario». El invitado lo conserva en su navegador. La
  cabecera ya no muestra el nombre real de la cuenta.
- Reglas: 3 a 20 caracteres (letras sin tildes, números o `_`), único sin distinguir mayúsculas,
  sin números largos (celular o documento) y sin nombres que suplanten a la tienda (admin,
  TayGameStore, soporte, Nequi…, también con números); solo el dueño puede usarlos. Tope de 20
  perfiles de invitado nuevos por conexión al día y límites por IP.
- Pestaña «Usuarios» de la hoja de Google (`GOOGLE_SHEETS_USERS_TAB`): una fila por cliente con
  código fijo, nombre de usuario, tipo (invitado o cuenta y su proveedor) y fechas. Nunca correo,
  nombre real, IP ni cookie. Tabla `customer_profiles` (migración 0023) con su propia cola de
  escritura, reintentos y una reserva para que un cambio de nombre a mitad de escritura no deje
  la hoja con el nombre viejo.
- El invitado ahora abre el menú de cuenta (con «Iniciar sesión» a un clic) en lugar del acceso.
- Política de privacidad: explica el nombre de usuario y la pestaña «Usuarios».

### Cambiado (hoja de Google más fácil de conectar y sin riesgo para la tienda)

- La llave de la cuenta de servicio se puede cargar como el archivo JSON completo en una sola
  variable (`GOOGLE_SHEETS_CREDENTIALS_JSON`): el dueño ya no copia campos sueltos.
- Una variable de la hoja incompleta o mal escrita ya no impide arrancar la tienda: la hoja queda
  apagada y el arranque dice qué falta, sin mostrar valores (como Nequi). Si la hoja está
  conectada, el arranque dice con qué cuenta de servicio.

### Agregado (hoja de Google: pestaña «Pagos pendientes»)

- Pedido del dueño (2026-10-20): ver en la hoja el pago pendiente del cliente hacia el dueño.
  Una fila por pedido **Nequi**, que se actualiza sola al elegir Nequi, al avisar «Ya
  transferí» (con los 4 últimos dígitos de la cuenta y la referencia del comprobante que dio el
  cliente), al confirmar o rechazar el dueño, al devolver y al vencer. El aviso del cliente nunca
  cuenta como pago. Sin correo, nombre ni ID del jugador. Canal propio en la cola
  (`sheets_pending`, migración 0022) y pestaña configurable (`GOOGLE_SHEETS_PENDING_TAB`).

### Corregido (Nequi no se podía encender con una llave @ + celular)

- La validación rechazaba toda llave Bre-B hecha solo de números, también `@` + celular (10
  dígitos que empiezan por 3), que es un formato válido y no puede ser una cédula colombiana (las
  de 10 dígitos empiezan por 1). Ahora se acepta; las demás llaves solo de números se siguen
  rechazando.

### Corregido (hoja de Google: fórmulas que perdían los pedidos)

- La tienda agregaba filas con `insertDataOption=INSERT_ROWS` y Google desplazaba los rangos de
  las fórmulas del dueño («Pedidos!B2:B» → «B7:B»): «Resumen», «Por entregar» y «Reporte diario»
  habrían mostrado 0 con la primera venta. Ahora `OVERWRITE` (escribe en la primera fila vacía,
  sin insertar). Encontrado con una prueba en tiempo real sobre una **copia** de la hoja real con
  datos ficticios; la hoja original no se tocó (aún no está conectada en producción).

### Cambiado (la tienda no se frena con integraciones lentas)

- Pago, webhook, «Ya transferí» y acciones del panel esperan como mucho `NOTIFY_INLINE_WAIT_MS`
  (300 ms) al correo, la hoja y el webhook; lo demás sigue en segundo plano y la cola lo
  reintenta. Medido con hoja y correo de 1,5 s: «Ya transferí» p95 3,7 s → 1,2 s, webhook de pago
  p95 5,0 s → 1,9 s, «Marcar ENVIADO» p95 5,2 s → 1,3 s.
- Cuota de Google (429): la fila vuelve a la cola en 1 a 3 min sin gastar un intento (antes un
  pico de ventas agotaba los 5 intentos y la fila quedaba fallida). Las filas de la hoja salen de
  a una y en orden; una pasada se corta a los 40 s para no superar la reserva de la fila.
- Reclamar o liberar una entrega ya no reescribe la fila de «Entregas» (no cambia nada visible).
- Simulador de carga: clientes que pagan por Nequi (`--nequi`), dueño virtual en el panel
  (`--owner`) y servidor de pruebas con hoja/correo lentos y cuota de Google.

### Seguridad

- Hoja de Google: el texto libre (nickname, región, evidencia, paquete) que empieza por `=`, `+`,
  `-` o `@` lleva un apóstrofo delante, para que no se ejecute como fórmula si la hoja se exporta
  a CSV y se abre en Excel (OWASP: inyección CSV).

### Añadido

- **Nequi con llave Bre-B** (pedido del dueño, 2026-10-20; ver `docs/pagos-nequi.md`):
  - variable nueva `NEQUI_MANUAL_BREB_KEY` (solo llaves alfanuméricas con `@`; una llave solo de
    números se rechaza porque podría ser un documento). Con llave, el celular pasa a ser opcional;
    hace falta al menos uno de los dos;
  - la caja de Nequi muestra el total exacto, la llave (con «Copiar»), el celular si existe, el
    titular y el ID del pedido, y avisa que el pedido queda **pendiente** hasta que el dueño vea el
    dinero; el cliente indica los 4 últimos dígitos de la cuenta desde la que pagó (Nequi u otro
    banco) y su referencia queda como dato sin verificar;
  - sin QR por ahora (decisión del dueño). Los valores reales los escribe el dueño en Render.
- **«Seguimiento» según el método:** los pedidos Nequi ya no dicen «Falta el pago con Mercado
  Pago» ni «Pago confirmado por Mercado Pago»; muestran «Falta tu transferencia por Nequi…»,
  «Recibimos tu aviso de pago. Sigue pendiente…» y «Pago verificado en nuestra cuenta Nequi».
- **Pedidos con recarga manual: estado del pago y estado de la recarga, separados**
  (`src/server/domain/order-states.ts`):
  - el servidor los calcula del estado guardado; no son columnas nuevas ni los puede fijar el
    navegador;
  - pago: pendiente, confirmado, rechazado, vencido, en revisión o reembolsado (este último solo
    si Mercado Pago lo informa);
  - recarga: pendiente, en proceso, completado (solo con evidencia), requiere revisión o
    cancelado;
  - se ven en el seguimiento del cliente y en el panel.
- **Panel → Pedidos:**
  - filtros por juego y por fechas (hora de Colombia), además de estado y búsqueda;
  - 50 pedidos por página;
  - columnas de paquete, pago, recarga y última actualización;
  - en el detalle: medio elegido y transacción de Mercado Pago (id y medio con que pagó);
  - **notas internas** (`POST /api/admin/orders/:id/note`), que no se pueden editar ni borrar;
  - **historial completo** (pedido, entrega, pagos e intentos) con quién hizo cada cambio y por
    qué;
  - alertas de recargas «en proceso» más de 2 h y revisiones de más de 24 h.
- **Seguimiento privado sin cuenta:**
  - enlace privado (`/#pedido=…&codigo=…`; el código no viaja al servidor en la URL) y formulario
    «Consultar un pedido» con la referencia y el código;
  - la referencia sola, un código equivocado o el de otro pedido responden igual que un pedido
    inexistente.
- **Google Sheets como registro auxiliar** (opcional, apagado sin credenciales;
  `docs/google-sheets.md`):
  - canal `sheets` en la cola de avisos, con reintentos y alerta en el panel;
  - cuenta de servicio con firma JWT RS256 propia, sin dependencias nuevas;
  - filas sin correo, nombre, UID ni PIN, escritas como texto literal.
- **Pestaña «Entregas» en la misma hoja** (pedido del dueño, 2026-10-19):
  - por cada pago, entrega o reembolso, una fila con el ID del jugador, el nickname confirmado,
    cómo se confirmó la cuenta, el servidor elegido, la región detectada, el paquete y los
    estados; nunca correo, nombre ni PIN;
  - canal propio `sheets_delivery` (migración 0019): sus reintentos no repiten filas de
    «Pedidos»;
  - `GOOGLE_SHEETS_DELIVERY_TAB` (por defecto «Entregas»); el servidor no arranca si coincide
    con la pestaña de pedidos;
  - la política de privacidad lo informa (punto 4) en lugar de n8n, que ya no se usa.
- Evaluación de Wompi y Nequi Negocios (`docs/pagos-colombia.md`), sin implementar otra
  pasarela.
- **«Entregas»: una fila por pedido con su estado en tiempo real** (migración 0020):
  - la fila aparece al confirmarse el pago y se reescribe (buscada por la referencia) al tomar,
    empezar, entregar, fallar, revisar o reembolsar: «⏳ Por entregar», «🔄 En proceso», «✅
    Entregado con éxito», «⚠️ Requiere revisión», «↩️ Reembolsado», «✖️ Cancelado»;
  - 19 columnas: pagado y entregado, minutos hasta la entrega, comprobante y código, operación
    del pago y evidencia o motivo (`docs/google-sheets.md`);
  - la cola nunca envía dos actualizaciones del mismo pedido a la vez y la última lleva el estado
    más reciente.
- **Nequi como método de pago independiente de Mercado Pago** (decisión del dueño, 2026-10-19;
  `docs/pagos-nequi.md`). Apagado por defecto (`NEQUI_MANUAL_ENABLED=false`):
  - **Nequi por transferencia**: el cliente transfiere desde su app Nequi y avisa «Ya
    transferí» con los 4 últimos dígitos; el pedido queda pendiente hasta que el dueño ve el
    movimiento en su app y lo confirma en el panel (referencia y monto exacto). Rechazo del aviso,
    devolución registrada y transferencias tardías a revisión;
  - **Nequi Push** reservado y deshabilitado: no hay acceso oficial y no se inventó ninguna API;
  - cada pedido guarda su método (`orders.payment_method`, migración 0021); un pago de un
    proveedor nunca confirma un pedido del otro (código, disparadores de la base de datos y
    restricción del proveedor). Cambio de método solo explícito, sin pagos y solo de Mercado
    Pago a Nequi: **al elegir Nequi nunca se abre Mercado Pago** (botón «Pagar por Nequi», sin
    opciones ni botones de Mercado Pago en un pedido de Nequi; el servidor lo impide con
    `PAYMENT_METHOD_LOCKED`). Antes, mientras se preparaba el pago por Nequi, el botón decía
    «Abriendo Mercado Pago…» y el cuadro de Nequi ofrecía «Pagar con Mercado Pago en su lugar»;
  - configuración propia (`NEQUI_MANUAL_*`): un valor mal escrito apaga Nequi sin impedir el
    arranque; en producción basta un método activo (Mercado Pago o Nequi) para vender;
  - correo al dueño «Transferencia Nequi por verificar», filtro y alerta en el panel; textos de
    correos, comprobante, términos y privacidad según el proveedor;
  - pruebas: 24 de aislamiento (los 8 puntos del requisito), 6 de configuración y una compra e2e;
  - corregir el aviso «Ya transferí» solo actualiza sus datos: no reenvía el correo al dueño ni
    alarga el plazo del pedido (antes, repetirlo podía inundar su correo y mantener abierto el
    pedido sin fin).

### Corregido (pantalla de entrada bloqueada)

- **«Entrar a TayGameStore» siempre se puede pulsar:** la pantalla de entrada tenía
  `overflow: hidden` y su contenido no se podía desplazar. En un teléfono en horizontal (o con
  zoom, letra grande o una ventana baja) el botón quedaba fuera de la pantalla y la tienda se veía
  bloqueada con `<body class="entry-locked lock">`. Ahora la entrada se desplaza si no cabe, se
  centra solo cuando hay espacio y en pantallas bajas se compacta (Tay más pequeño, pie en el
  flujo).
- **Sin salida si el acceso no se ve:** si un bloqueador de contenido (o un fallo de estilos)
  oculta el diálogo de acceso, «Entrar» abre la tienda como invitado en vez de dejar una pantalla
  vacía. El acceso con cuenta sigue en «Cuenta».
- **JavaScript bloqueado (p. ej. Brave Shields con «Bloquear scripts»):** un aviso explica cómo
  permitir los scripts en lugar de un botón que no responde.
- Seguridad: `X-Frame-Options: DENY`, coherente con `frame-ancestors 'none'` de la CSP.

### Corregido (accesibilidad)

- **Nombre accesible igual al texto visible** (WCAG 2.5.3, regla `label-content-name-mismatch` que
  axe-core 4.14 marca como grave): los botones «Cuenta» y «Carrito» separan sus palabras en el
  documento (sin cambio visual: son contenedores flex) y el logotipo deja su `aria-label` y lleva
  «inicio» solo para lectores de pantalla. Era la causa de las e2e rojas del PR de dependencias
  de desarrollo (Dependabot) en Chromium, Firefox y WebKit.

### Cambiado

- **ENVIADO y «¡Envío exitoso!»:** en el panel el pedido entregado se llama **ENVIADO** (filtro,
  título y botón «Marcar como ENVIADO»). El cliente ve «¡Envío exitoso!» en el estado del pedido,
  la ruta de seguimiento, el historial, el botón del comprobante y el asunto del correo
  («¡Envío exitoso! · Pedido TGS-…»). Las etiquetas de la hoja de Google («Recarga entregada» y
  «✅ Entregado con éxito») no cambian: sus fórmulas dependen de ellas.
- Correo al dueño por un aviso Nequi: «desde una cuenta terminada en …» (antes «desde un Nequi»),
  porque por Bre-B se puede pagar desde otro banco.
- Nequi ya no se ofrece como medio dentro de Mercado Pago (vía PSE): `/api/orders/:ref/pay`
  rechaza `payMeans: "nequi"` y lo indica. Los pedidos antiguos con ese medio no cambian.
- `/api/config` informa `paymentMethods` (`mercadopago`, `nequiManual`, `nequiPush`) en lugar de
  `paymentMethod`.

### Eliminado

- **Telegram**, por decisión del dueño:
  - se quitaron el aviso por Telegram, las variables `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID`
    (en `render.yaml` y `.env.example`) y el indicador `telegram` del registro de arranque;
  - la migración 0018 quita el canal `telegram` de la cola de avisos (no había filas);
  - el aviso al dueño de cada pedido pagado queda en el correo (`SMTP_*` + `ADMIN_EMAILS`) y el
    panel; `golive:check` avisa si falta el correo al dueño.

### Corregido

- **Cambio de medio de pago:** elegir otro medio (Tarjeta → Nequi) ya no reutiliza la preferencia
  anterior.
  - Se cierra el intento y se crea otro.
  - Un pago hecho en la preferencia anterior se aplica igual por la referencia del pedido.
  - Se guarda el medio elegido (`payment_attempts.pay_means`) y el medio informado por Mercado
    Pago (`payments.payment_method_id` y `payment_type_id`), en la migración aditiva 0017.
- **Reembolso parcial:** un pago aprobado con devolución parcial (`partially_refunded`) lleva el
  pedido a revisión y el pago a «en revisión».
- El seguimiento ya no dice «Factura lista» antes de crear el pedido: dice «Resumen listo».

- **Excel de inventario y facturas** (panel → Inventario → «Descargar Excel»,
  `GET /api/admin/export/inventario.xlsx`):
  - se arma con la base de datos en el momento: hojas Resumen, Inventario, Facturas y Pedidos;
  - **Facturas** solo lista pedidos pagados, con número, operación de Mercado Pago y código de
    verificación; los pedidos sin pagar van en **Pedidos** como «Sin pago (no es factura)»;
  - sin nombres, correos, ID de jugador ni PIN; hojas protegidas sin contraseña, con filtro y
    encabezado fijo; el texto nunca se interpreta como fórmula;
  - generador `.xlsx` propio (`src/server/lib/xlsx.ts`), sin dependencias nuevas;
  - cada descarga queda en la Auditoría (`inventory.exported`).
- **Verificador público de comprobantes** (tienda → Soporte → «Verificar comprobante»,
  `POST /api/receipts/verify`):
  - cualquiera (cliente, proveedor) comprueba con la referencia y el código si un comprobante lo
    emitió TayGameStore; acepta pegar la línea entera «N.º … · V1-…»;
  - si es auténtico, muestra solo número, referencia, total, fecha de pago y estado; nunca el
    correo, el UID, el nombre ni la operación de Mercado Pago;
  - un código falso, una referencia inventada o un pedido sin pago dan la misma respuesta
    («No es auténtico»), así que no revela qué pedidos existen;
  - límite de 10 intentos cada 10 minutos por conexión;
  - la factura (pantalla, JPG y PDF) indica dónde verificarla.
- **Nequi como medio de pago propio** en «Elige cómo pagar», separado de «Tarjeta»:
  - abre Mercado Pago solo con PSE, donde el cliente elige el banco «Nequi» y aprueba en su app;
  - «Tarjeta» queda para crédito y débito (Visa, Mastercard, Amex) y ya no menciona Nequi;
  - cada medio muestra debajo una pista de cómo se aprueba ese pago.
- **Reseñas verificadas** (sección «Opiniones verificadas», migración 0016):
  - solo opina quien hizo un pedido entregado, una vez por pedido, desde «Seguimiento»;
  - se publican cuando el dueño las aprueba (panel → Reseñas) y se muestran con nombre de pila e
    inicial, fecha y paquete comprado; nunca el correo, el UID ni la referencia;
  - la base de datos impide editar las estrellas o el texto y borrar reseñas, también con SQL
    directo; ocultar las retira de la tienda sin borrarlas;
  - sin reseñas publicadas, la tienda lo dice: nunca muestra reseñas de ejemplo.
- **«Así llegan tus diamantes»:** el recorrido después de pagar (pago confirmado → recarga →
  entrega → reseña) con el plazo de entrega publicado (`LEGAL_DELIVERY_TIME`, ahora en
  `/api/config`). Reemplaza la sección «Tay Lab».
- **Preguntas frecuentes:** cuánto tarda la recarga, qué pasa si el ID está mal y si las reseñas
  son reales. «Cómo funciona» suma el paso 5, «Recibe».
- **Registro al arrancar** `avisos y automatización`: qué canales de aviso al dueño están activos
  (correo, Telegram, eventos, cron, plazo de entrega), solo sí/no.
- **Prueba de producción:** informa las reseñas publicadas, si hay plazo de entrega publicado y si
  los correos al cliente están activos.
- **Informe de rentabilidad** (`npm run finanzas:margenes`, `docs/proveedor-recargas/`):
  - costo máximo del proveedor para márgenes del 5, 10 y 15 % en los 6 paquetes, en precio
    normal y TAY RADAR;
  - escenarios de comisión de Mercado Pago;
  - beneficio y equilibrio con una cotización en JSON.

  Solo calcula: no toca la base ni servicios externos.
- **TAY RADAR:**
  - cada pedido sella en el historial la regla de precio aplicada (`tay-radar`, `promo` o
    `normal`), el descuento y el fin de la promo;
  - la tienda abierta vuelve a pedir precios cuando la promo empieza o termina.

### Seguridad

- **El segundo paso del panel ya no se puede saltar activando un TOTP propio**
  (`services/auth.ts`, `modules/auth/routes.ts`):
  - antes, quien entraba solo con la contraseña del dueño (o solo con su Google) podía generar y
    activar su propia app autenticadora y abrir el panel completo, aunque la cuenta ya tuviera
    huellas o llaves registradas;
  - ahora, con una llave registrada, generar o activar el código TOTP exige una sesión que ya
    pasó el segundo paso (entrar con la huella o llave);
  - cada intento bloqueado queda en la Auditoría como alerta (`admin.mfa_enroll_blocked`);
  - el alta inicial de una cuenta sin ningún segundo factor no cambia.
- **Avisos falsos al webhook de Mercado Pago ya no llenan la auditoría**
  (`services/payments.ts`): una firma inválida queda registrada como mucho una vez por minuto y
  por conexión (máximo 30 por minuto en total). Las repeticiones se cuentan en el siguiente
  evento y el log del servidor las registra todas.

### Corregido

- **Sin facturas de borrador ni fantasma en la tienda:**
  - antes del pedido, la tarjeta es un «Resumen» (antes decía «BORRADOR») y no se descarga;
  - con pedido sin pagar tampoco hay comprobante: lo dice la tienda;
  - JPG, PDF y Compartir solo funcionan con pedido pagado, con número y código de verificación
    del servidor;
  - textos alineados: «Tu pedido», «Nuevo pedido» y «Comprobante verificable».
- **Política de ganancia:** la comisión del pago admite cargo fijo e IVA (`PAYMENT_FEE_FIXED_COP`,
  `PAYMENT_FEE_TAX_PCT`). Antes un 4 % plano subestimaba la comisión de los paquetes pequeños. En
  0, las cifras son las de antes.

- **Rol de base de datos con privilegios mínimos, listo para adoptar** (H-01,
  `docs/base-datos-rol-minimo.md`):
  - El rol de grupo `tgs_app_rw` no puede desactivar triggers, borrar pedidos ni editar el
    historial.
  - `MIGRATION_DATABASE_URL` opcional, para migrar con el rol dueño.
  - La CI corre la integración con ese rol.
  - Sin efecto en producción hasta que el dueño cree el rol.
- **Webhook de Mercado Pago:** registra la antigüedad del `ts` firmado para decidir la tolerancia
  con datos reales (H-04). No rechaza avisos.

- **Ganancia garantizada con el costo del proveedor** (`docs/estrategia-promociones.md`):
  - `UNIPIN_CATALOG` acepta el costo de cada paquete (`costCop`);
  - con la comisión del pago (`PAYMENT_FEE_PCT`, 4 %) y la ganancia mínima (`MIN_MARGIN_PCT`,
    5 %), la tienda calcula un piso por paquete;
  - ninguna promo baja de ese piso: se sube sola, o desaparece si el piso alcanza el precio
    normal;
  - un paquete cuyo precio normal no llega al piso no se vende por UniPin;
  - catálogo, checkout y entrega usan el mismo cálculo;
  - Panel → Catálogo → **Rentabilidad**: costo máximo (precio normal y promo), costo de UniPin,
    ganancia por venta y estado de cada paquete;
  - estrategia de promociones documentada (fin de semana escalonado, quincenas, eventos de Free
    Fire, temporada).

- **Protección contra borrar la tienda, alterar precios y falsificar comprobantes**
  (`docs/seguridad-tienda.md`):
  - **Comprobantes verificables**: cada pago aprobado recibe un número consecutivo y un código
    de verificación (HMAC con llave del servidor sobre número, referencia, total y operación de
    Mercado Pago). Salen en el correo y en la factura. En Panel → Integridad el dueño verifica
    cualquier comprobante: un código falso o un total cambiado no coincide.
  - **La base de datos no deja borrar** pedidos, pagos, entregas, recargas, PIN, productos ni el
    historial, ni con SQL directo. Los montos, la referencia y el número de comprobante de un
    pedido, y sus líneas, son inmutables.
  - **Todo cambio de precio queda registrado**, incluso por SQL directo (trigger, actor
    `database`).
  - **Catálogo bloqueable** (`CATALOG_LOCKED`): con él, ni una sesión robada del panel cambia
    precios. El intento queda con alerta.
  - **Sellos de integridad**: el historial se sella cada 10 minutos con una cadena de hashes.
    Panel → Integridad muestra «Intacto» o «ALTERADO», el conteo, la huella del historial, el
    último comprobante emitido y la huella del catálogo. El diagnóstico diario los publica
    fuera de la base como testigo, y queda en rojo si la cadena se rompe.
- **Recarga directa al ID con UniPin (sin PIN), lista para activar.** Con `TOPUP_PROVIDER=unipin`,
  un pago aprobado valida el ID del jugador en UniPin (distribuidor oficial), pide la recarga y
  marca el pedido «Entregado» solo cuando UniPin la confirma con su `transaction_number`.
  - Una referencia determinista por unidad e intento: UniPin rechaza las repetidas, así que nunca
    se recarga dos veces.
  - Una respuesta dudosa (tiempo agotado, 5xx) se consulta y nunca cuenta como entregada.
  - Un rechazo, o la falta de confirmación tras ~2 h, pasa el pedido a revisión con el correo
    «Recarga por revisar» al dueño. «Reanudar entrega» reintenta solo las unidades que fallaron.
  - El catálogo y el checkout usan la cobertura por servidor (`UNIPIN_CATALOG`).
  - Firma HMAC y rutas tomadas del SDK oficial de UniPin.
  - `npm run unipin:check`, con su botón en Actions, comprueba credenciales, catálogo, el campo
    del ID y una recarga de prueba en staging.
  - Apagada por defecto. Guía: `docs/recarga-directa-unipin.md`.
- **Venta solo con stock (`SELL_ONLY_WITH_STOCK`)**: un paquete se puede comprar solo si hay un
  PIN libre en el inventario; si no, la tienda lo muestra «Agotado». Mientras un cliente paga,
  su PIN queda apartado (los pedidos sin pagar y sin vencer cuentan como reservados, y las compras
  del mismo paquete se atienden una tras otra), así nadie paga algo que no se pueda entregar. Con
  `PIN_AUTO_DELIVERY` el pago aprobado entrega el PIN solo: cero entregas a mano.
- **Mercado Pago abre directo el medio elegido.** Si el cliente elige «Tarjeta», Mercado Pago
  muestra de una vez el formulario de tarjeta (crédito o débito de cualquier banco: Bancolombia,
  Davivienda, Nequi…: número, vencimiento, código de seguridad y cédula); «PSE» abre el débito
  bancario y «Efecty» el efectivo (`payment_methods.excluded_payment_types`). Si Mercado Pago
  rechazara la restricción, se abre con todos los medios y la venta no se pierde. La tienda sigue
  sin ver ni guardar datos de tarjetas.
- **Soporte por WhatsApp y correo activo**: los canales oficiales se configuraron en Render
  (`SUPPORT_WHATSAPP`, `SUPPORT_EMAIL`, nunca en el código). El mensaje que abren las burbujas se
  adapta: consulta antes de comprar, paquetes del carrito con el ID, o referencia del pedido con
  ID y servidor (antes decía «pedido BORRADOR»). La prueba de producción comprueba que ambos
  canales estén publicados, sin imprimir sus valores.
- **Tabla de tarifas propia** en «Radar promo»: precio normal, precio promo y ahorro real de
  cada paquete ($200 a $12.000), y una franja sobre el catálogo con el mayor ahorro. Todo sale de
  los precios del servidor: `/api/catalog` publica ahora `promoPriceCop` (la promo configurada
  aunque hoy no rija), pero lo cobrado sigue siendo `priceCop`.
- Inspirado en la recarga oficial y en tiendas como LootBar (sin copiarlas): ayuda «¿Dónde
  encuentro mi ID?» junto al campo del ID, y en cada paquete «Directo a tu ID» con el precio
  aproximado por cada 100 diamantes, calculado del precio vigente del servidor.

### Corregido

- **Prueba intermitente del panel** (solo pruebas): todas las pruebas compartían una IP y
  quedaban al borde del límite de 10 pedidos cada 10 minutos. Ahora cada prueba entra con su
  propia IP de cliente y la prueba se puede repetir (20 de 20 con la CPU saturada). El límite
  real de la tienda no cambió. Capturas visuales de la tienda regeneradas tras el cambio de
  textos de los medios de pago.
- **Acceso con Google funcionando en producción.** Las credenciales `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` se limpian
  (espacios o saltos de línea pegados desde el celular hacían que Google respondiera «The OAuth
  client was not found»).
- **Tienda «en blanco» cuando la hoja de estilos no llega** (el dueño la vio así en un
  teléfono: letra por defecto, fondo blanco y la mascota gigante). El servidor sí entrega el CSS
  (registros de Render sin errores en `/assets/`); el corte ocurre en la red del visitante. Ahora
  `main.js` comprueba al terminar la carga que el diseño se aplicó; si no, pide la hoja otra vez y,
  mientras tanto, muestra un aviso con la marca y el botón «Recargar» en vez de la página sin
  estilos. Dos pruebas e2e cortan la hoja (una vez y siempre). La prueba de producción con navegador
  real comprueba también «diseño cargado» y lista los métodos de acceso activos;
  `golive:check --url` informa qué accesos (Google, Facebook) faltan por credenciales.
- Textos de la tienda sobre el ID: ya no prometen una verificación «del equipo» que en el modo
  actual no existe; dicen lo real (el cliente confirma su ID antes de pagar).
- Las tareas internas arrancan en reposo: un despliegue ya no deja la base de datos despierta
  30 minutos con tareas cada minuto.
- **Consumo de Neon**: con la tienda siempre activa, las 6 tareas internas en reposo corrían cada
  30 min pero en momentos distintos y mantenían la base despierta ~87 % del tiempo (~5,5 CU-h/día,
  rumbo a superar las 100 CU-h del plan gratuito). Ahora en reposo corren juntas en una sola tanda
  por intervalo, y la vigilancia consulta la base (`/api/ready`) una vez por hora en lugar de dos.
- La tienda de prueba (artefacto) no mostraba la burbuja de WhatsApp: su configuración simulada
  tenía WhatsApp vacío. Ahora `build:preview` toma los canales de `PREVIEW_SUPPORT_WHATSAPP` y
  `PREVIEW_SUPPORT_EMAIL` al construir (nunca del repositorio) y el artefacto se republicó.
- La prueba de producción abre la tienda publicada con un navegador real
  (`tools/smoke/burbujas.mjs`) y falla si la burbuja de WhatsApp no se ve a la derecha dentro
  de la tienda o aparece en la bienvenida.
- Burbuja flotante de WhatsApp (derecha, abajo): fija en la ventana dentro de la tienda (no en
  la pantalla de bienvenida, como pidió el dueño), más grande, y en teléfonos los avisos ya no la
  tapan.
- El texto inicial del ID afirmaba que el equipo verifica «con una fuente oficial»; ahora dice
  lo que pasa de verdad según el modo de verificación, y cambiar de juego ya no lo deja mal.

- **«Elige cómo pagar»** a la vista, como en las tiendas de recargas: tarjeta, PSE, Efecty o
  saldo de Mercado Pago, en tarjetas seleccionables (radios nativos, accesibles con teclado) en
  lugar del desplegable escondido «Pendiente / Mercado Pago». El medio elegido aparece en la
  factura y en «Confirmar y pagar»; el cobro sigue ocurriendo solo en la página de Mercado Pago.
- **Servidor de Free Fire en el pedido**: junto al ID, el cliente elige el servidor de su cuenta
  (Latinoamérica por defecto, Brasil, Norteamérica, Europa, Oriente Medio, India, Asia o «No estoy
  seguro»). Se guarda en el pedido (`orders.player_server`, migración 0013, con restricción de
  valores), forma parte de la clave de idempotencia y aparece en el comprobante, el seguimiento,
  el correo, el aviso al dueño y el panel de administración («No estoy seguro» pide confirmarlo
  antes de entregar). Pedidos anteriores quedan sin servidor y siguen funcionando.

### Cambiado

- **Pago en un solo paso**, como en la recarga oficial y en las tiendas de recargas: el botón
  «Pagar $X» crea el pedido y lleva directo al cobro en Mercado Pago (si el ID ya está
  confirmado). Fuera la ventana intermedia «Confirmar y pagar»; si el pago no se completa, el
  pedido queda guardado y «Pagar con Mercado Pago» vuelve a abrir el cobro.
- Los textos para clientes ya no usan la palabra «sandbox» (p. ej. «Modo prueba · sin cobros
  reales»); con Mercado Pago en producción no aparece ningún aviso de prueba.
- **Adiós a n8n**: la automatización pasa a piezas gratuitas (servidor + GitHub Actions + rutina
  diaria de Claude), ver `docs/automatizacion.md`. Nuevo flujo **Diagnóstico diario**
  (`diagnostico.yml`): verificador de producción y navegador real, con informe en el resumen.
  Los respaldos de n8n quedan en `infra/n8n/`.
- **Tienda siempre activa**: `mantener-activa.yml` pide `/api/health` cada 10 min para que Render
  (plan gratuito) no duerma el servicio y nadie espere ~1 min al entrar. No toca la base de datos:
  Neon sigue durmiendo sin clientes. Coste cero (GitHub Actions público + 744 de 750 h de Render).
- Marca: **Tay**, personaje propio (diamante con visor, antena-destello y manos de cristal),
  sustituye al título grande de la portada y al ícono de la entrada; anima flotación, parpadeo,
  saludo, brillo y órbita solo con `transform`/`opacity` (se detiene con movimiento reducido y
  fuera de pantalla). El mismo dibujo es el favicon, el ícono de Apple, la imagen social y
  `public/brand/tay-mark.svg` para redes.
- Textos: fuera los lemas gigantes («Tu recarga. Tu jugador. Tu siguiente jugada.»); en su lugar
  una línea corta que dice qué se vende («Recargas de diamantes Free Fire por ID»), también en el
  `<title>` para los buscadores.
- Escudo anti-abuso: las sondas de salud no consultan la lista de bloqueos (la Vigilancia cada
  5 min impedía que Neon se suspendiera) y su exención es por ruta exacta, no por prefijo.
- `infra/n8n/`: copia de los flujos de n8n (sin secretos) con instrucciones de restauración.
- Tareas internas en **modo reposo** (`JOBS_IDLE_MINUTES`, 30 por defecto): sin visitas a la API
  ni trabajo pendiente, corren una vez cada 30 min en vez de cada 1-2 min, para que la base de
  datos (Neon, plan gratuito: 100 CU-horas al mes) pueda suspenderse. Antes la mantenían siempre
  encendida (~5,7 CU-horas al día: el cupo se agotaba hacia el día 17 del mes y Neon suspende la
  base hasta el mes siguiente). Cualquier petición de un cliente, del panel o de Mercado Pago
  devuelve el ritmo normal al instante.

### Corregido

- Vigilancia de GitHub: `curl --proto '=https:'` (con dos puntos) rechazaba toda URL HTTPS, así
  que cada ejecución declaraba la tienda caída y abría un incidente falso (#11). Ahora
  `--proto '=https'`, igual que `tareas.yml`.
- Guías: `LEGAL_ID` lleva solo los 4 últimos dígitos (la tabla decía «NIT o cédula»).
- Botones de Google y Facebook: arrancan deshabilitados hasta que la configuración del servidor
  confirma el proveedor. Antes, un clic durante «Comprobando…» (servidor lento o recién
  despertado) navegaba a `/auth/*` y volvía con «acceso no configurado»; Render mostraba esas
  visitas como errores. La prueba e2e ahora comprueba que no sale ninguna petición a `/auth/*`
  (antes solo miraba la URL final, que el servidor devolvía a «/»).
- Registro del servidor: «entrada rechazada por validación» en lugar de «validation error» (nivel
  info; Render lo pintaba en rojo por la palabra «error»).

### Retirado

- Acceso de clientes con Discord (a pedido del dueño): sin botón, sin rutas `/auth/discord*` ni
  variables `DISCORD_*`. La ventana de acceso ofrece Google y Facebook, lado a lado, además de
  comprar como invitado. La base de datos conserva el valor `discord` solo por compatibilidad.

### Añadido

- Eventos de pedidos hacia n8n conectados en producción: el flujo Pedidos reconoce la llave por
  su huella SHA-256 (la llave solo vive en Render) y está publicado.
- Guía `docs/puesta-en-marcha.md`: los pasos que solo hace el dueño (rotar claves expuestas,
  webhook de Mercado Pago, SMTP, credenciales de n8n, Google OAuth, privacidad en GitHub, Neon) con
  el lugar exacto donde va cada credencial.
- n8n · Vigilancia: antes de avisar de una caída, espera 90 s y confirma con una segunda consulta.
- Vista previa al compartir el enlace (WhatsApp, Facebook, X): etiquetas Open Graph y Twitter con
  imagen propia de la marca (`og-image.png`, 1200×630) y direcciones absolutas tomadas de
  `PUBLIC_BASE_URL` en el build; favicon (SVG e ICO) e ícono para iPhone; datos estructurados
  `WebSite`. Las imágenes se regeneran con `node tools/marca/generar-imagenes.mjs` (sin logos ni
  arte de terceros).
- `robots.txt` y `sitemap.xml` servidos por el servidor con la URL pública: solo la tienda; la API,
  el inicio de sesión y el panel no se anuncian; términos y privacidad siguen con `noindex`.
- Guardia de datos (`.claude/hooks/guardia-datos.sh`), skills de auditoría y despliegue seguro,
  escáner de secretos y del documento del propietario, y registro de auditoría.

- Privacidad del vendedor: términos y privacidad muestran el documento solo como «documento
  terminado en XXXX» (`LEGAL_ID` se guarda completo en el hosting, nunca en el repositorio) y
  piden a los buscadores no indexarlas (`<meta name="robots">` y cabecera `X-Robots-Tag`:
  `noindex, noarchive, nosnippet`). El documento completo se entrega solo a la autoridad o ante
  un reclamo formal por correo. Comprobantes y correos no llevan nombre ni documento del vendedor.
- Aviso de marcas visible en el pie de la tienda (y ampliado en los términos): Free Fire, Garena,
  Roblox, PUBG y Mobile Legends se nombran solo para indicar el juego; TayGameStore es
  independiente y no usa sus logos ni imágenes.
- Entrega automática con el inventario (`PIN_AUTO_DELIVERY=true`): al aprobar Mercado Pago el
  pago, si hay PIN para todas las unidades, el pedido queda entregado en la misma transacción;
  el comprador pulsa «Ver mi PIN» en su pedido (solo él: misma autorización que ver el pedido) y
  lo recibe por correo con los pasos de canje en pagostore.com. Sin PIN suficientes o con las
  entregas pausadas, sigue la entrega manual. El dueño recibe «pagado y entregado con PIN».
- Compra estilo LootBar sin proveedor de consulta (`PLAYER_VERIFICATION=customer`, por
  defecto): el cliente escribe su ID, lo **repite** y pulsa «Sí, es mi ID»; el pedido nace
  listo para pagar y paga al instante, sin esperar a que el dueño verifique el nickname. El
  servidor exige que el ID repetido coincida y deja constancia («confirmado por el cliente»).
  `operator` mantiene la verificación previa del equipo; con proveedor autorizado sigue la
  consulta instantánea de nickname y región.
- Inventario de recargas (Panel → Inventario): el dueño carga los PIN que compra a una red
  autorizada, cifrados y sin duplicados; al empezar la entrega de un pedido pagado se reserva
  el más antiguo por unidad, al entregarlo queda usado; liberar/anular, alerta de stock bajo y
  costo por PIN. Procedimiento completo: `docs/procedimiento-diamantes.md`.
- Acceso del dueño sin Google (`docs/acceso-administrador.md`): contraseña propia creada con
  la frase `ADMIN_SETUP_CODE` (scrypt, bloqueo tras 5 fallos) + código de la app autenticadora,
  o huella/llave de acceso (WebAuthn) que ya es de dos pasos. Cambiar contraseña y añadir otra
  huella desde el panel. Nada de esto se muestra al público.
- Promo de fin de semana automática (`PROMO_SCHEDULE=weekends`, por defecto): el precio
  promocional rige de sábado 00:00 a domingo 23:59, hora de Colombia, en el catálogo y en lo que
  cobra el servidor. «Radar promo» muestra el horario en hora de Colombia, del visitante y UTC.
- Comprobante de pago por correo: al confirmarse el pago el cliente recibe «Comprobante de pago ·
  Pedido …» con código, fecha y operación de Mercado Pago, jugador, detalle con precio unitario,
  descuento y total (aclara que no reemplaza una factura electrónica).
- Textos legales configurables: los datos del vendedor (`LEGAL_*`), los canales de soporte y la
  versión se ponen en `/terminos.html` y `/privacidad.html` al servirlas, sin guardarlos en Git.
  `golive:check` y el arranque dicen exactamente qué variable falta.
- Eventos de pedidos hacia n8n (`EVENTS_WEBHOOK_URL` + `EVENTS_WEBHOOK_SECRET`): pagado,
  entregado y reembolsado salen por la cola de avisos con id estable, llave Bearer, sin
  redirecciones y sin correo ni nombre del cliente. Flujos de n8n de tareas, vigilancia y
  registro de pedidos: `docs/n8n.md`.
- Pago en proceso: si un pago de Mercado Pago queda pendiente (Efecty o PSE), la tienda lo
  muestra como «Pago en proceso» y avisa antes de abrir otro pago, para no cobrar dos veces. La
  tienda informa los medios de Checkout Pro en Colombia (tarjeta, PSE, Efecty, saldo).
- n8n: Diagnóstico integral, latido de la Vigilancia, agentes especializados (infraestructura,
  pedidos, marketing) bajo el Cerebro y plan de proveedor (`docs/specs/proveedores-recargas.md`).
- Evento `order.awaiting_verification` al crear un pedido con verificación manual (con su
  plazo): el dueño recibe al momento el aviso para verificar ID, nickname y región.
- Catálogo de producción cargado con los precios del HTML original, aprobados por el
  propietario el 2026-10-06 (registro de auditoría `product.created`).
- Burbujas de soporte (WhatsApp y correo) que solo aparecen si el canal está configurado.
- "Mis favoritos" en el menú de cuenta.
- Panel "Estado de operación" con el estado real del servidor (antes, porcentajes fijos).
- Vigilancia de producción cada 30 min con reinicio por deploy hook de Render e issues de
  incidente, y pull request semanal de mantenimiento (`docs/autorreparacion.md`).
- Botón "Deploy to Render" en el README.
- Despliegue alternativo en Vercel (`docs/deployment-vercel.md`).
- Pruebas de ataque desde el navegador (`e2e/tampering.spec.ts`): precios, pagos falsos,
  CSRF, panel oculto, cookies inventadas y XSS almacenado contra el panel.

### Corregido

- Ir a una sección (menú, «Revisar factura», crear pedido) seguía corrigiendo la posición
  durante ~1 s aunque la persona ya se hubiera ido con la barra de desplazamiento o un clic: la
  devolvía a la sección y su clic caía en otro botón (p. ej. «Actualizar estado»). Ahora deja de
  corregir si algo más mueve la página o hay un clic.
- Configurar la app autenticadora del panel: el dueño no lograba activar el código (secreto
  solo en texto, que había que teclear; cada clic en «Generar clave» lo cambiaba e invalidaba
  lo ya añadido en la app; el campo cortaba «123 456» en 6 caracteres). Ahora hay **código QR**
  (generado en el navegador) y enlace «Abrir en mi app autenticadora», la clave pendiente es
  siempre la misma, los códigos se aceptan con espacios y los botones de acceso se bloquean
  mientras procesan (el doble clic mostraba «Frase incorrecta» tras crear la contraseña).
- Google: la cuenta del dueño creada con contraseña o huella se vincula a su Google (mismo correo
  verificado y en ADMIN_EMAILS) en vez de crear otra; los correos de Google se guardan en
  minúsculas.
- Panel: los botones ocultos («Cerrar sesión», «Ver tienda como cliente»…) se mostraban a
  quien no tenía sesión porque el estilo del botón anulaba `hidden`.
- Seguimiento del pedido: una consulta automática que llegaba tarde (red lenta) podía volver a
  mostrar «Confirma tu cuenta» justo después de que el cliente confirmaba; ahora una respuesta
  anterior a un cambio se descarta (prueba que reproduce la carrera).
- Safari: al volver al inicio tras un desplazamiento largo, la portada podía quedar con las
  animaciones en pausa; se recalcula la visibilidad al detenerse el desplazamiento.
- Base de datos: `sslmode=require` (y `prefer`/`verify-ca`) se fija como `verify-full`, el
  comportamiento que `pg` 8 ya aplicaba. Quita el aviso de seguridad en cada arranque de Render
  y evita que `pg` 9 debilite la verificación del certificado.

### Salida a producción

- Publicación gratuita: `render.yaml` pasa al plan Free de Render con PostgreSQL de Neon
  (la base gratuita de Render caduca); las migraciones cierran la compilación (el plan gratuito
  no tiene `preDeployCommand`). Guía `docs/despliegue-gratis.md`. Simulado con una base vacía:
  migraciones, `/api/ready`, tareas, panel oculto y segundo despliegue sin errores.
- `/api/internal/jobs` es ahora una ruta de la app (Render, Vercel o cualquier hosting), con
  `CRON_SECRET` validado (mínimo 32 caracteres): sin llave o con otra, 404; si una tarea falla,
  500 para que el flujo de GitHub quede en rojo. `tareas.yml` sirve para ambos hostings y, en
  Render Free, mantiene la tienda despierta.

- Seguridad de los correos: no incluyen el nombre que escribe el cliente (texto libre); así
  nadie puede pagar un pedido con el correo de otra persona para colarle un engaño en un
  correo legítimo de la tienda. El nombre del pedido rechaza saltos de línea y caracteres
  invisibles (ancho cero, inversión de dirección).

- Correos al cliente ("Pago confirmado", "Recarga completada", "Reembolso registrado") y al
  dueño ("Pedido pagado por entregar") por SMTP (Gmail con contraseña de aplicación u otro
  servidor). Cola `notifications` en la misma transacción que el cambio de estado, envío
  inmediato, reintentos (1/5/15/60 min) y alerta "Avisos sin enviar" tras 5 fallos; nunca
  duplicados. Al cliente solo se le escribe tras un pago confirmado. Validado contra un
  servidor SMTP real local con STARTTLS y autenticación.

- Aviso al dueño cuando Mercado Pago confirma un pago: notificación del sistema, sonido y
  contador en el título del panel (también en segundo plano), y mensaje de Telegram opcional
  (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`). Se envía una sola vez por pedido, después de
  guardar el pago; si el canal falla, el pago queda igual.
- Alerta "Pagados por entregar" en el panel.
- El aviso del panel también funciona en Chrome para Android (donde `new Notification` falla) y
  en navegadores sin notificaciones (queda el sonido); la alerta se pinta antes de avisar.
- `npm run golive:check` revisa las variables de producción y la tienda publicada
  (`docs/salir-a-produccion.md`).
- Flujo de GitHub `tareas.yml`: en Vercel dispara las tareas del servidor cada 10 minutos
  (conciliación de pagos sin webhook, vencimientos, reintentos); antes, en Hobby, una vez al día.

### Seguridad del panel

- Panel en una dirección secreta (`ADMIN_PATH`, obligatoria en producción con `ADMIN_EMAILS`):
  `/admin.html` responde 404, sin enlaces públicos, `noindex` y sin Referer. `/api/admin/*`
  responde 404 (no 401/403) a quien no es administrador. Un intento de entrada al panel sin
  permiso recibe el mensaje genérico de Google.
- "Ver tienda como cliente" en el panel y "Panel de administración" en el menú de cuenta (solo
  para el dueño); volver al panel exige Google + TOTP.

### Simulación de clientes

- `npm run load:sim` (`tools/load/simulate.mjs`, `docs/simulacion-clientes.md`): hasta 300
  clientes comprando a la vez y ataques simultáneos. 9 rondas, ≈ 210.000 peticiones, 0 errores
  del servidor, 0 clientes fallidos, memoria estable y las 9 defensas activas.
- Doble de Mercado Pago de pruebas: id de pago único aunque coincida el milisegundo.

### Accesibilidad y diseño (revisión con las guías de Apple, HIG)

- Ningún texto bajo 11 px (había 163 en móvil, el menor de 7,2 px); `--muted2` de 3,99:1 a
  5,34:1 sobre paneles; paso "02" de 1,5:1 a ≥5,5:1; pie de la entrada de 2,1:1 a 5,8:1.
- Anillo de foco cian en todos los controles con teclado (44 de 44).
- Controles táctiles de 44 px en pantallas táctiles (había 68 por debajo).
- Respuesta a "Aumentar contraste" y "Reducir transparencia" del sistema.
- La numeración 01–04 queda solo para los pasos de compra (Lab, Soporte y FAQ sin número).

### Rendimiento

- Arranque y fluidez sin quitar animaciones: las que no se ven (fuera de pantalla, tras la
  pantalla de entrada) se pausan y continúan al volver; partículas a 30 FPS en móvil; cursor,
  inclinación y barra de avance una vez por fotograma; aura y brillo sin repintar la página.
  Medido con CPU ×4 en móvil: arranque 2,1 s → 0,9 s, bloqueos 2,5 s → 0,8 s, entrada a 60 FPS;
  en escritorio el cursor pasa de 25 a 60 FPS. `e2e/motion.spec.ts` lo vigila.

### Corregido

- Enlaces del menú y vuelta de Mercado Pago: la sección quedaba bajo la cabecera o se pasaba.
- "Soporte" cortado en el menú con sesión iniciada; "Quitar" ilegible en favoritos.
- "COP COP" en el panel; pasos de compra numerados 01–05 en orden; textos de programador
  ("backend", "frontend", "checkout") retirados de la tienda.

## [1.0.0-rc.1] — 2026-10-05

Primera versión candidata a producción. **No se ha vendido todavía**: faltan los pasos del
propietario de la sección "Antes de la 1.0.0".

### Tienda

- Frontend cinematográfico original conservado (`legacy/` intacto) y separado en capas CSS y
  módulos ES; responsive sin desbordes de 360 a 1920 px y accesible (axe-core WCAG 2.1 AA).
- Catálogo y precios decididos por el servidor; carrito (deshacer, ahorro, tope por paquete,
  sincronización entre pestañas) y favoritos completos; espacios compactados.
- Pedido → verificación del jugador → "Sí, es mi cuenta" → pago → entrega manual → comprobante
  JPG/PDF y seguimiento. Búsqueda de ID estilo LootBar lista tras un proveedor autorizado, con
  verificación manual automática de respaldo.
- Panel `/admin.html`: verificación, entregas, revisión, catálogo, bloqueos, auditoría y
  alertas.

### Pagos (Mercado Pago, única pasarela)

- Checkout Pro con el SDK oficial, webhook firmado, idempotencia, conciliación, reembolsos y
  pagos duplicados o tardíos controlados.
- Sandbox seguro: `MP_MODE` contrastado con `live_mode` de cada pago, avisos de modo prueba y
  `npm run mp:sandbox`.

### Cuentas

- Clientes: Google, Discord y Facebook (OAuth oficial), vinculación explícita que nunca une por
  correo. Administración: solo Google + `ADMIN_EMAILS` + TOTP.

### Seguridad

- CSP, CSRF, cookies `__Host-`, sesiones opacas, validación estricta, auditoría inalterable,
  secretos solo por entorno con llaveros rotables.
- Escudo anti-abuso (escáneres, CSRF, ráfagas, enumeración, MFA) con bloqueo escalonado,
  límite global por IP, `requestTimeout`, bloqueo de MFA por cuenta, filtro de U+0000 y errores
  del enrutador con formato estándar.
- Sin rutas que toquen credenciales, cobros o administradores (prueba de inventario).

### Rendimiento y datos

- Listado de pedidos sin N+1 (151 → 4 consultas); estáticos precomprimidos (br/gzip) y caché
  inmutable; índices en todas las claves foráneas.

### Calidad

- 117 pruebas unitarias, 131 de integración con PostgreSQL (incluye fuzzing de toda la API con
  semillas reproducibles), 35 e2e en Chromium, Firefox y WebKit (CI) y 3 referencias visuales.
- CI: lint, formato, tipos, deriva esquema/migraciones, auditoría de dependencias (0
  vulnerabilidades), gitleaks verificado por checksum, CodeQL y Dependabot semanal.

### Despliegue y operación

- `render.yaml` validado contra la configuración; guías de despliegue, sandbox, runbook,
  incidentes, dinero y acceso; textos legales en borrador con bloqueo de ventas mientras
  queden campos `[COMPLETAR`.

### Retirado

- Wompi, el botón de VK ID (protocolo no verificable) y el formulario de contraseña que nunca
  funcionó.

### Antes de la 1.0.0 (propietario)

1. Apps de Google, Discord y Meta; claves en Render.
2. Sandbox de Mercado Pago completo (`docs/sandbox-mercadopago.md`).
3. Render + dominio + catálogo y precios reales.
4. Textos legales completos y revisados por un abogado.
5. `ADMIN_EMAILS` solo con el correo del propietario.
