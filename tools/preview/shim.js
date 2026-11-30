/*
 * TayGameStore · ENTORNO DE PRUEBA EN EL NAVEGADOR (solo vista previa).
 *
 * Nunca se sirve en producción: solo lo incluye `npm run build:preview` (dist/preview/).
 * Sustituye al servidor respondiendo en el propio navegador a las mismas rutas /api/* con las
 * mismas formas de respuesta y reglas principales (precios del catálogo, estados del pedido,
 * verificación del jugador, entrega por el operador). Los datos viven en localStorage de este
 * navegador. No hay dinero, cuentas ni proveedores reales:
 *   - el pago es una pasarela de PRUEBA propia (no es Mercado Pago; nada se cobra);
 *   - el acceso con Google/Discord/Facebook crea una sesión de prueba sin salir de la página;
 *   - la consulta de ID usa reglas fijas: 9… se encuentra, 8… no existe, otro → manual.
 */
(function () {
  'use strict';

  var KEY = 'tgs_preview_db_v1';
  var TERMS_VERSION = '2026-10-05';
  var VERIFY_TTL_MS = 12 * 3600 * 1000;
  var PAY_TTL_MS = 3600 * 1000;
  var LOOKUP_TTL_MS = 30 * 60 * 1000;
  // Canales de soporte de la vista previa. build.mjs los reemplaza con PREVIEW_SUPPORT_WHATSAPP y
  // PREVIEW_SUPPORT_EMAIL al construir (nunca se escriben en el repositorio).
  // Sin variables, un número ficticio (57 + diez ceros no existe en Colombia): las burbujas se ven
  // igual que en la tienda y los clics a WhatsApp se interceptan con un aviso (no se contacta a nadie).
  var PREVIEW_SUPPORT = /*__PREVIEW_SUPPORT__*/ {
    whatsapp: '570000000000',
    email: 'soporte@example.com',
  };
  // Canal para cerrar el pedido en la vista previa: build.mjs lo reemplaza con
  // PREVIEW_ORDER_CHANNEL (checkout, whatsapp o ambos). Sin variable, la tienda de siempre.
  var PREVIEW_ORDER_CHANNEL = /*__PREVIEW_ORDER_CHANNEL__*/ 'checkout';
  var WHATSAPP_DEMO = PREVIEW_ORDER_CHANNEL !== 'checkout';
  // Mercado Pago para pagos nuevos: build.mjs lo apaga con PREVIEW_MERCADOPAGO=off (solo Nequi).
  var PREVIEW_MERCADOPAGO = /*__PREVIEW_MERCADOPAGO__*/ true;
  // Cuenta Nequi FICTICIA de la vista previa: nunca la real del dueño (esa solo vive en Render).
  // El titular ya va enmascarado, como lo entrega el servidor (nequi-view.ts → maskHolder).
  var PREVIEW_NEQUI = { brebKey: '@tay-demo', phone: null, holder: 'Tit*** de eje***' };
  var NEQUI_REVIEW_HOURS = 24;
  var IS_ADMIN_PAGE = /admin\.html$/.test(location.pathname);

  var SEED_PRODUCTS = [
    ['ff-110', '100 + 10 Diamantes', '110 diamantes totales', '+10% Extra', 110, 4000, 3800],
    ['ff-341', '310 + 31 Diamantes', '341 diamantes totales', 'Popular', 341, 11000, 10500],
    ['ff-572', '520 + 52 Diamantes', '572 diamantes totales', 'Top ventas', 572, 18000, 17000],
    [
      'ff-1166',
      '1.060 + 106 Diamantes',
      '1.166 diamantes totales',
      '+10% Extra',
      1166,
      33000,
      31000,
    ],
    ['ff-2398', '2.180 + 218 Diamantes', '2.398 diamantes totales', 'Ahorro', 2398, 65000, 60000],
    ['ff-6160', '5.600 + 560 Diamantes', '6.160 diamantes totales', 'Elite', 6160, 150000, 138000],
  ];

  // ── Utilidades ──
  function now() {
    return new Date().toISOString();
  }
  function uuid() {
    if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
  }
  function randomChars(alphabet, n) {
    var out = '';
    for (var i = 0; i < n; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
    return out;
  }
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  // ── Base de datos local ──
  var memory = null;
  function freshDb() {
    return {
      products: SEED_PRODUCTS.map(function (p, i) {
        return {
          id: uuid(),
          sku: p[0],
          game: 'freefire',
          name: p[1],
          description: p[2],
          tag: p[3],
          units: p[4],
          priceCop: p[5],
          promoPriceCop: p[6],
          promoEndsAt: null,
          active: true,
          sortOrder: i + 1,
          createdAt: now(),
          updatedAt: now(),
        };
      }),
      orders: [],
      lookups: {},
      checkoutKeys: {},
      session: null,
      blocks: [],
      audit: [],
      auditSeq: 0,
    };
  }
  // Se relee en cada petición: la tienda y el panel (otra pestaña) comparten los datos.
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      memory = raw ? JSON.parse(raw) : memory || freshDb();
    } catch (e) {
      memory = memory || freshDb();
    }
    return memory;
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(memory));
    } catch (e) {
      /* sin almacenamiento: los datos viven solo en esta pestaña */
    }
  }
  function audit(db, entityType, entityId, action, fromStatus, toStatus, actorType, data) {
    db.auditSeq += 1;
    db.audit.unshift({
      id: db.auditSeq,
      entityType: entityType,
      entityId: entityId,
      action: action,
      fromStatus: fromStatus || null,
      toStatus: toStatus || null,
      actorType: actorType,
      actorId: null,
      data: data || {},
      createdAt: now(),
    });
    db.audit = db.audit.slice(0, 300);
  }
  function transition(db, order, to, actor, data) {
    var from = order.status;
    order.status = to;
    audit(db, 'order', order.id, 'order.transition', from, to, actor, data);
  }

  // ── Respuestas ──
  function json(status, body) {
    return new Response(JSON.stringify(body), {
      status: status,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }
  function fail(status, code, message) {
    return json(status, { error: { code: code, message: message, requestId: uuid() } });
  }

  // ── Catálogo ──
  // Promo de fin de semana como en producción (PROMO_SCHEDULE=weekends, domain/pricing.ts): de
  // sábado 00:00 a lunes 00:00, hora de Colombia (UTC-5 todo el año). La vista previa muestra y
  // calcula los mismos precios que la tienda ese día.
  var COLOMBIA_OFFSET_MS = -5 * 60 * 60 * 1000;
  var DAY_MS = 24 * 60 * 60 * 1000;
  function weekendWindow(nowMs) {
    var local = new Date(nowMs + COLOMBIA_OFFSET_MS);
    var midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
    var daysSinceSaturday = (local.getUTCDay() + 1) % 7; // sábado 0, domingo 1, lunes 2…
    var start = midnight - daysSinceSaturday * DAY_MS;
    if (daysSinceSaturday >= 2) start += 7 * DAY_MS; // ya pasó: el próximo sábado
    var startsAt = start - COLOMBIA_OFFSET_MS;
    return { startsAt: startsAt, endsAt: startsAt + 2 * DAY_MS, active: false };
  }
  function promoWindow() {
    var now = Date.now();
    var w = weekendWindow(now);
    w.active = now >= w.startsAt && now < w.endsAt;
    return w;
  }
  /** Promo configurada y vigente (sin contar el horario de fin de semana). */
  function promoConfigured(p) {
    return (
      p.promoPriceCop !== null &&
      p.promoPriceCop !== undefined &&
      p.promoPriceCop < p.priceCop &&
      (!p.promoEndsAt || new Date(p.promoEndsAt).getTime() > Date.now())
    );
  }
  function promoActive(p) {
    return promoConfigured(p) && promoWindow().active;
  }
  function unitPrice(p) {
    return promoActive(p) ? p.promoPriceCop : p.priceCop;
  }
  function publicProduct(p) {
    return {
      sku: p.sku,
      name: p.name,
      description: p.description,
      tag: p.tag,
      units: p.units,
      listPriceCop: p.priceCop,
      priceCop: unitPrice(p),
      promoEndsAt: promoActive(p)
        ? new Date(
            Math.min(
              promoWindow().endsAt,
              p.promoEndsAt ? new Date(p.promoEndsAt).getTime() : Infinity,
            ),
          ).toISOString()
        : null,
      // Igual que el servidor: la promo configurada (rija hoy o el próximo fin de semana), para la
      // tabla de tarifas. Lo que se cobra es `priceCop`.
      promoPriceCop: promoConfigured(p) ? p.promoPriceCop : null,
    };
  }
  function activeProducts(db) {
    return db.products
      .filter(function (p) {
        return p.active;
      })
      .sort(function (a, b) {
        return a.sortOrder - b.sortOrder;
      });
  }

  // ── Pedidos ──
  function publicOrder(o) {
    return {
      reference: o.reference,
      status: o.status,
      createdAt: o.createdAt,
      expiresAt: o.expiresAt,
      game: o.game,
      playerUid: o.playerUid,
      playerServer: o.playerServer || null,
      customerName: o.customerName,
      customerEmail: o.customerEmail,
      items: clone(o.items),
      subtotalCop: o.subtotalCop,
      discountCop: o.discountCop,
      totalCop: o.totalCop,
      currency: 'COP',
      termsVersion: o.termsVersion,
      receiptCode: o.receiptCode,
      verification: {
        status: o.verification.status,
        nickname: o.verification.nickname,
        region: o.verification.region,
      },
      payment: publicPayment(o),
      // Comprobante numerado: solo existe con el pago confirmado (como en el servidor).
      receipt: o.receipt ? clone(o.receipt) : null,
      fulfillment: {
        status: o.fulfillment ? o.fulfillment.status : null,
        deliveredAt: o.fulfillment ? o.fulfillment.deliveredAt : null,
      },
    };
  }
  // Igual que el servidor (orders.ts): un pedido de Nequi nunca abre Mercado Pago.
  function publicPayment(o) {
    var awaiting = o.status === 'AWAITING_PAYMENT';
    var method = o.payment.method || null;
    var transfers = o.nequiTransfers || [];
    var latest = transfers[0];
    return {
      status: o.payment.status,
      method: method,
      canPay: awaiting && (method === null || method === 'mercadopago'),
      checkoutAvailable: true,
      methods: { mercadopago: true, nequi_manual: true, nequi_push: false },
      canChangeMethod:
        awaiting &&
        method === 'mercadopago' &&
        !o.payment.id &&
        !transfers.some(function (t) {
          return t.status === 'REPORTED';
        }),
      nequi:
        method === 'nequi_manual'
          ? {
              account: awaiting ? clone(PREVIEW_NEQUI) : null,
              amountCop: o.totalCop,
              reference: o.reference,
              reviewHours: NEQUI_REVIEW_HOURS,
              transfer: latest
                ? {
                    status: latest.status,
                    reportedAt: latest.reportedAt,
                    rejectionReason: latest.status === 'REJECTED' ? latest.rejectionReason : null,
                  }
                : null,
            }
          : null,
    };
  }
  function expireOld(db) {
    db.orders.forEach(function (o) {
      var open = o.status === 'AWAITING_VERIFICATION' || o.status === 'AWAITING_PAYMENT';
      if (open && new Date(o.expiresAt).getTime() <= Date.now())
        transition(db, o, 'EXPIRED', 'system');
    });
  }
  function findOrder(db, ref) {
    for (var i = 0; i < db.orders.length; i++)
      if (db.orders[i].reference === ref) return db.orders[i];
    return null;
  }
  function blockedBy(db, kind, value) {
    return db.blocks.some(function (b) {
      var active = !b.expiresAt || new Date(b.expiresAt).getTime() > Date.now();
      return active && b.kind === kind && b.value === value;
    });
  }

  function checkout(db, body) {
    if (!body || body.acceptTerms !== true)
      return fail(400, 'VALIDATION_ERROR', 'Debes aceptar los términos.');
    if (!/^\d{6,12}$/.test(String(body.playerUid || '')))
      return fail(400, 'VALIDATION_ERROR', 'El UID debe contener entre 6 y 12 dígitos.');
    var email = String(body.customerEmail || '')
      .trim()
      .toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      return fail(400, 'VALIDATION_ERROR', 'Revisa el correo del pedido.');
    var name = String(body.customerName || '').trim();
    if (name.length < 2)
      return fail(400, 'VALIDATION_ERROR', 'Escribe tu nombre (mínimo 2 letras).');
    if (blockedBy(db, 'email', email) || blockedBy(db, 'uid', body.playerUid))
      return fail(403, 'BLOCKED', 'No podemos procesar este pedido. Escríbenos a soporte.');
    if (body.checkoutKey && db.checkoutKeys[body.checkoutKey]) {
      var existing = findOrder(db, db.checkoutKeys[body.checkoutKey]);
      if (existing) return json(200, { order: publicOrder(existing), created: false });
    }
    var items = [];
    var subtotal = 0;
    var total = 0;
    var list = Array.isArray(body.items) ? body.items : [];
    if (!list.length) return fail(400, 'VALIDATION_ERROR', 'El carrito está vacío.');
    for (var i = 0; i < list.length; i++) {
      var p = activeProducts(db).find(function (x) {
        return x.sku === list[i].sku;
      });
      var qty = Number(list[i].quantity);
      if (!p) return fail(409, 'PRODUCT_UNAVAILABLE', 'Un paquete ya no está disponible.');
      if (!(qty >= 1 && qty <= 5))
        return fail(400, 'VALIDATION_ERROR', 'Máximo 5 unidades por paquete.');
      var unit = unitPrice(p);
      items.push({
        sku: p.sku,
        name: p.name,
        quantity: qty,
        listPriceCop: p.priceCop,
        unitPriceCop: unit,
        lineTotalCop: unit * qty,
      });
      subtotal += p.priceCop * qty;
      total += unit * qty;
    }
    if (
      body.expectedTotalCop !== null &&
      body.expectedTotalCop !== undefined &&
      Number(body.expectedTotalCop) !== total
    )
      return fail(
        409,
        'PRICE_CHANGED',
        'Los precios cambiaron. Revisa el total y vuelve a intentarlo.',
      );

    var lookup = body.playerLookup ? db.lookups[body.playerLookup.ref] : null;
    var lookupOk =
      lookup &&
      lookup.uid === body.playerUid &&
      lookup.nickname === body.playerLookup.nickname &&
      new Date(lookup.expiresAt).getTime() > Date.now();
    // Como el servidor con PLAYER_VERIFICATION=customer (el de la tienda real): el cliente
    // escribió su ID dos veces y lo confirmó, así que el pedido queda listo para pagar.
    var selfConfirmed =
      WHATSAPP_DEMO && !lookupOk && String(body.confirmedPlayerUid || '') === body.playerUid;
    var ready = lookupOk || selfConfirmed;
    var created = now();
    var order = {
      id: uuid(),
      reference: 'TGS-' + randomChars('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ', 10),
      status: ready ? 'AWAITING_PAYMENT' : 'AWAITING_VERIFICATION',
      createdAt: created,
      expiresAt: new Date(Date.now() + (ready ? PAY_TTL_MS : VERIFY_TTL_MS)).toISOString(),
      game: 'freefire',
      playerUid: body.playerUid,
      playerServer: body.playerServer || null,
      customerName: name,
      customerEmail: email,
      items: items,
      subtotalCop: subtotal,
      discountCop: subtotal - total,
      totalCop: total,
      termsVersion: TERMS_VERSION,
      receiptCode: randomChars('0123456789', 8),
      verification: lookupOk
        ? {
            status: 'CONFIRMED',
            nickname: lookup.nickname,
            region: lookup.region,
            note: 'proveedor:prueba',
            verifiedAt: created,
            confirmedAt: created,
          }
        : selfConfirmed
          ? {
              status: 'CONFIRMED',
              nickname: null,
              region: null,
              note: 'cliente',
              verifiedAt: created,
              confirmedAt: created,
            }
          : {
              status: 'PENDING',
              nickname: null,
              region: null,
              note: null,
              verifiedAt: null,
              confirmedAt: null,
            },
      payment: { status: null, id: null, approvedAt: null, method: null },
      nequiTransfers: [],
      attempts: [],
      fulfillment: null,
      owner: db.session ? db.session.email : 'invitado',
    };
    db.orders.unshift(order);
    if (body.checkoutKey) db.checkoutKeys[body.checkoutKey] = order.reference;
    audit(db, 'order', order.id, 'order.created', null, order.status, 'customer', {
      totalCop: total,
    });
    return json(201, { order: publicOrder(order), accessToken: uuid(), created: true });
  }

  // ── Pasarela de pago de PRUEBA (no es Mercado Pago) ──
  /**
   * Código de verificación de PRUEBA («V0-…»): una huella simple del comprobante, no la firma real
   * (la real es HMAC con una llave que solo tiene el servidor y empieza por V1 o más).
   */
  function previewReceiptCode(number, o, paymentId) {
    var text = 'tgs-receipt|' + number + '|' + o.reference + '|' + o.totalCop + '|' + paymentId;
    var alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    var h = 2166136261;
    var out = '';
    for (var round = 0; out.length < 16; round++) {
      for (var i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i) + round;
        h = Math.imul(h, 16777619) >>> 0;
      }
      out += alphabet[h % alphabet.length] + alphabet[(h >>> 8) % alphabet.length];
    }
    return 'V0-' + out.slice(0, 16).match(/.{4}/g).join('-');
  }
  function settlePayment(ref, approved) {
    var db = load();
    var o = findOrder(db, ref);
    if (!o || o.status !== 'AWAITING_PAYMENT') return;
    var method = o.payment.method || 'mercadopago';
    // Mercado Pago lo confirma por webhook; Nequi, el dueño desde su panel al ver el dinero.
    var actor = method === 'nequi_manual' ? 'admin' : 'webhook';
    var attempt = o.attempts[o.attempts.length - 1];
    if (attempt) attempt.status = 'CLOSED';
    if (approved) {
      o.payment = { status: 'APPROVED', id: uuid(), approvedAt: now(), method: method };
      if (method === 'nequi_manual' && o.nequiTransfers && o.nequiTransfers[0])
        o.nequiTransfers[0].status = 'CONFIRMED';
      audit(db, 'payment', o.payment.id, 'payment.synced', null, 'APPROVED', actor, {
        orderId: o.id,
        liveMode: false,
      });
      transition(db, o, 'PAID', actor);
      db.receiptSeq = (db.receiptSeq || 0) + 1;
      o.receipt = {
        number: db.receiptSeq,
        verificationCode: previewReceiptCode(db.receiptSeq, o, o.payment.id),
      };
      o.fulfillment = {
        id: uuid(),
        orderId: o.id,
        mode: 'manual',
        status: 'READY_FOR_FULFILLMENT',
        claimedBy: null,
        claimedAt: null,
        startedAt: null,
        deliveredAt: null,
        deliveredBy: null,
        evidence: null,
        failureReason: null,
        createdAt: now(),
        updatedAt: now(),
      };
      audit(
        db,
        'fulfillment',
        o.fulfillment.id,
        'fulfillment.ready',
        null,
        'READY_FOR_FULFILLMENT',
        actor,
      );
    } else if (method === 'nequi_manual') {
      // El dueño no encontró la transferencia: el pedido sigue esperando pago.
      if (o.nequiTransfers && o.nequiTransfers[0]) {
        o.nequiTransfers[0].status = 'REJECTED';
        o.nequiTransfers[0].rejectionReason = 'el monto no coincide (prueba)';
      }
      audit(db, 'nequi_transfer', o.id, 'nequi.rejected', 'REPORTED', 'REJECTED', actor);
    } else {
      o.payment = { status: 'REJECTED', id: uuid(), approvedAt: null, method: method };
      audit(db, 'payment', o.payment.id, 'payment.synced', null, 'REJECTED', actor, {
        orderId: o.id,
      });
    }
    save();
  }

  function openTestGateway(order) {
    var old = document.getElementById('tgsPreviewPay');
    if (old) old.remove();
    var box = document.createElement('div');
    box.id = 'tgsPreviewPay';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'tgsPreviewPayTitle');
    box.innerHTML =
      '<div class="tgsp-card">' +
      '<div class="tgsp-eyebrow">PASARELA DE PRUEBA · SIN COBRO</div>' +
      '<h2 id="tgsPreviewPayTitle">Simular el resultado del pago</h2>' +
      '<p>En tu tienda real este paso abre <b>Mercado Pago</b> y es Mercado Pago quien confirma el pago al servidor. ' +
      'Esto <b>no es Mercado Pago</b>: es una prueba local y no se cobra nada.</p>' +
      '<div class="tgsp-sum"><span>Pedido</span><b>' +
      order.reference +
      '</b><span>Total</span><b>$ ' +
      order.totalCop.toLocaleString('es-CO') +
      ' COP</b></div>' +
      '<div class="tgsp-actions"><button type="button" data-r="ok">Aprobar pago de prueba</button>' +
      '<button type="button" data-r="no" class="ghost">Rechazar</button></div></div>';
    document.body.appendChild(box);
    var finish = function (approved) {
      settlePayment(order.reference, approved);
      box.remove();
      history.replaceState(null, '', location.pathname + location.search + '#seguimiento');
      var close = document.querySelector('[data-close="paymentModal"]');
      if (close) close.click();
      var start = document.getElementById('startPayment');
      if (start) {
        start.disabled = false;
        start.textContent = 'Confirmar y pagar';
      }
      var refresh = document.getElementById('refreshOrderBtn');
      if (refresh) refresh.click();
      var tracking = document.getElementById('seguimiento');
      if (tracking) tracking.scrollIntoView({ behavior: 'smooth' });
    };
    box.querySelector('[data-r="ok"]').onclick = function () {
      finish(true);
    };
    box.querySelector('[data-r="no"]').onclick = function () {
      finish(false);
    };
    box.querySelector('[data-r="ok"]').focus();
  }

  /**
   * Revisión del dueño, SIMULADA. En la tienda real nadie la ve: el dueño confirma desde su panel
   * solo cuando ve el dinero en su cuenta Nequi. Aquí se simula para recorrer el flujo completo.
   */
  function openNequiReview(order) {
    var old = document.getElementById('tgsPreviewPay');
    if (old) old.remove();
    var box = document.createElement('div');
    box.id = 'tgsPreviewPay';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'tgsPreviewPayTitle');
    box.innerHTML =
      '<div class="tgsp-card">' +
      '<div class="tgsp-eyebrow">REVISIÓN DEL DUEÑO · SIMULADA</div>' +
      '<h2 id="tgsPreviewPayTitle">¿Llegó la transferencia Nequi?</h2>' +
      '<p>En tu tienda real <b>tú</b> haces este paso desde el panel, solo cuando ves el dinero en tu cuenta Nequi. ' +
      'Aquí la cuenta es <b>ficticia</b> y no se cobra nada.</p>' +
      '<div class="tgsp-sum"><span>Pedido</span><b>' +
      order.reference +
      '</b><span>Total</span><b>$ ' +
      order.totalCop.toLocaleString('es-CO') +
      ' COP</b></div>' +
      '<div class="tgsp-actions"><button type="button" data-r="ok">Confirmar: llegó el dinero</button>' +
      '<button type="button" data-r="no" class="ghost">No la encontré</button>' +
      '<button type="button" data-r="later" class="ghost">Revisar después</button></div></div>';
    document.body.appendChild(box);
    var finish = function (result) {
      if (result !== 'later') settlePayment(order.reference, result === 'ok');
      box.remove();
      var refresh = document.getElementById('refreshOrderBtn');
      if (refresh) refresh.click();
      var target = document.getElementById(result === 'ok' ? 'seguimiento' : 'factura');
      if (target) target.scrollIntoView({ behavior: 'smooth' });
    };
    ['ok', 'no', 'later'].forEach(function (r) {
      box.querySelector('[data-r="' + r + '"]').onclick = function () {
        finish(r);
      };
    });
    box.querySelector('[data-r="ok"]').focus();
  }

  // ── Administración ──
  function adminDetail(db, o) {
    return {
      id: o.id,
      order: publicOrder(o),
      verification: clone(o.verification),
      payments: o.payment.id
        ? [
            {
              id: o.payment.id,
              providerPaymentId: 'prueba-' + o.payment.id.slice(0, 8),
              status: o.payment.status,
              providerStatus: o.payment.status === 'APPROVED' ? 'approved' : 'rejected',
              providerStatusDetail:
                o.payment.status === 'APPROVED' ? 'accredited' : 'cc_rejected_other_reason',
              amountCop: o.totalCop,
              currency: 'COP',
              amountMatches: true,
              isOrderPayment: o.payment.status === 'APPROVED',
              approvedAt: o.payment.approvedAt,
              lastSyncedAt: now(),
            },
          ]
        : [],
      attempts: clone(o.attempts),
      fulfillment: o.fulfillment ? clone(o.fulfillment) : null,
      history: db.audit.filter(function (e) {
        return e.entityId === o.id || (e.data && e.data.orderId === o.id);
      }),
    };
  }
  function findById(db, id) {
    return db.orders.find(function (o) {
      return o.id === id;
    });
  }
  function adminVerification(db, o, body) {
    if (o.status !== 'AWAITING_VERIFICATION')
      return fail(409, 'INVALID_STATE', 'El pedido ya no espera verificación.');
    if (body.result === 'VERIFIED') {
      if (!body.nickname || !body.region)
        return fail(400, 'VALIDATION_ERROR', 'Escribe nickname y región.');
      o.verification = {
        status: 'VERIFIED',
        nickname: body.nickname,
        region: body.region,
        note: body.note || null,
        verifiedAt: now(),
        confirmedAt: null,
      };
      audit(db, 'order', o.id, 'verification', 'PENDING', 'VERIFIED', 'admin');
    } else {
      o.verification.status = body.result;
      o.verification.note = body.note || null;
      transition(db, o, 'REJECTED', 'admin', { verification: body.result });
    }
    return null;
  }
  function adminFulfillment(db, o, body) {
    var f = o.fulfillment;
    if (!f) return fail(409, 'INVALID_STATE', 'Este pedido aún no está pagado.');
    var from = f.status;
    var to;
    if (body.action === 'claim' && from === 'READY_FOR_FULFILLMENT') {
      to = 'CLAIMED';
      f.claimedAt = now();
      f.claimedBy = 'operador';
    } else if (body.action === 'release' && from === 'CLAIMED') {
      to = 'READY_FOR_FULFILLMENT';
      f.claimedAt = null;
      f.claimedBy = null;
    } else if (body.action === 'start' && from === 'CLAIMED') {
      to = 'DELIVERING';
      f.startedAt = now();
      if (o.status === 'PAID') transition(db, o, 'DELIVERING', 'admin');
    } else if (body.action === 'deliver' && from === 'DELIVERING') {
      if (!body.evidence || body.evidence.length < 3)
        return fail(400, 'VALIDATION_ERROR', 'Escribe la evidencia de la entrega.');
      to = 'DELIVERED';
      f.deliveredAt = now();
      f.deliveredBy = 'operador';
      f.evidence = body.evidence;
      transition(db, o, 'DELIVERED', 'admin');
    } else if (body.action === 'fail' && from === 'DELIVERING') {
      if (!body.reason || body.reason.length < 3)
        return fail(400, 'VALIDATION_ERROR', 'Escribe el motivo del fallo.');
      to = 'FAILED';
      f.failureReason = body.reason;
      transition(db, o, 'NEEDS_REVIEW', 'admin', { reason: 'fulfillment_failed' });
    } else {
      return fail(409, 'INVALID_STATE', 'Esa acción no corresponde al estado de la entrega.');
    }
    f.status = to;
    f.updatedAt = now();
    audit(db, 'fulfillment', f.id, 'fulfillment.' + body.action, from, to, 'admin');
    return null;
  }

  // ── Enrutador ──
  function route(method, url, body) {
    var db = load();
    expireOld(db);
    var path = url.pathname;
    var m;
    var session = db.session;

    if (path === '/api/config' && method === 'GET')
      return json(200, {
        maintenanceMode: false,
        checkoutEnabled: true,
        paymentsEnabled: true,
        paymentsMode: 'sandbox',
        paymentMethod: 'mercadopago',
        paymentMethods: { mercadopago: PREVIEW_MERCADOPAGO, nequiManual: true, nequiPush: false },
        auth: { google: true, discord: true, facebook: true },
        // Pedido por WhatsApp: el ID como en producción (el cliente lo escribe dos veces y lo
        // confirma, sin proveedor de consulta). La tienda de siempre conserva su simulación.
        playerLookup: !WHATSAPP_DEMO,
        playerVerification: WHATSAPP_DEMO ? 'customer' : undefined,
        support: PREVIEW_SUPPORT,
        termsVersion: TERMS_VERSION,
        limits: { maxUnitsPerProduct: 5, maxOrderTotalCop: 1000000 },
        // Demostración del envío del pedido desde la tienda (ORDER_CHANNEL en el servidor). `demo`
        // marca el pedido como DEMO: la cuenta Nequi es la ficticia y no se cobra nada.
        orderChannel: PREVIEW_ORDER_CHANNEL,
        demo: true,
        promo: (function () {
          var w = promoWindow();
          return {
            schedule: 'weekends',
            timeZone: 'America/Bogota',
            active: w.active,
            startsAt: new Date(w.startsAt).toISOString(),
            endsAt: new Date(w.endsAt).toISOString(),
          };
        })(),
      });
    if (path === '/api/catalog' && method === 'GET')
      return json(200, { game: 'freefire', products: activeProducts(db).map(publicProduct) });
    if (path === '/api/auth/me' && method === 'GET') {
      if (!session) return json(200, { authenticated: false });
      return json(200, {
        authenticated: true,
        user: { name: session.name, email: session.email },
        linked: session.linked,
        admin: session.admin ? { mfaEnabled: true, mfaVerified: true } : null,
      });
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      db.session = null;
      save();
      return json(200, { ok: true });
    }
    if (path === '/api/player/lookup' && method === 'POST') {
      var uid = String((body && body.uid) || '');
      if (!/^\d{6,12}$/.test(uid))
        return fail(400, 'VALIDATION_ERROR', 'El UID debe contener entre 6 y 12 dígitos.');
      if (uid[0] === '8')
        return fail(422, 'PLAYER_NOT_FOUND', 'No encontramos ese ID de jugador. Revísalo.');
      if (uid[0] !== '9')
        return fail(
          503,
          'PLAYER_LOOKUP_UNAVAILABLE',
          'No pudimos consultar el ID ahora. Nuestro equipo lo verificará al crear tu pedido.',
        );
      var ref = uuid();
      db.lookups[ref] = {
        uid: uid,
        nickname: 'Jugador' + uid.slice(-4),
        region: 'Colombia',
        expiresAt: new Date(Date.now() + LOOKUP_TTL_MS).toISOString(),
      };
      save();
      return json(200, {
        lookupRef: ref,
        nickname: db.lookups[ref].nickname,
        region: 'Colombia',
        expiresAt: db.lookups[ref].expiresAt,
      });
    }
    if (path === '/api/checkout' && method === 'POST') {
      var res = checkout(db, body);
      save();
      return res;
    }
    if (path === '/api/orders' && method === 'GET') {
      var owner = session ? session.email : 'invitado';
      return json(200, {
        orders: db.orders
          .filter(function (o) {
            return o.owner === owner || owner === 'invitado';
          })
          .map(publicOrder),
      });
    }
    if (path === '/api/receipts/verify' && method === 'POST') {
      var asked = findOrder(db, String((body && body.reference) || '').toUpperCase());
      var code = String((body && body.code) || '')
        .toUpperCase()
        .replace(/\s+/g, '');
      // Igual que el servidor: si no es auténtico, la respuesta no revela si el pedido existe.
      if (!asked || !asked.receipt || asked.receipt.verificationCode !== code)
        return json(200, { authentic: false });
      return json(200, {
        authentic: true,
        number: asked.receipt.number,
        reference: asked.reference,
        totalCop: asked.totalCop,
        status: asked.status,
        paidAt: asked.payment.approvedAt,
      });
    }
    if ((m = path.match(/^\/api\/orders\/(TGS-[0-9A-Z]{10})(\/[a-z-]+(?:\/[a-z-]+)?)?$/))) {
      var order = findOrder(db, m[1]);
      if (!order) return fail(404, 'NOT_FOUND', 'No encontramos ese pedido.');
      var action = m[2];
      if (!action && method === 'GET') return json(200, { order: publicOrder(order) });
      if (action === '/sync' && method === 'POST') return json(200, { order: publicOrder(order) });
      if (action === '/confirm-player' && method === 'POST') {
        if (order.status !== 'AWAITING_VERIFICATION' || order.verification.status !== 'VERIFIED')
          return fail(409, 'INVALID_STATE', 'El jugador aún no está verificado.');
        if (body && body.confirm) {
          order.verification.status = 'CONFIRMED';
          order.verification.confirmedAt = now();
          order.expiresAt = new Date(Date.now() + PAY_TTL_MS).toISOString();
          transition(db, order, 'AWAITING_PAYMENT', 'customer');
        } else {
          order.verification.status = 'REJECTED_BY_CUSTOMER';
          transition(db, order, 'REJECTED', 'customer');
        }
        save();
        return json(200, { order: publicOrder(order) });
      }
      if (action === '/pay' && method === 'POST') {
        if (order.status !== 'AWAITING_PAYMENT')
          return fail(409, 'INVALID_STATE', 'Este pedido no está pendiente de pago.');
        if (order.payment.method === 'nequi_manual')
          return fail(
            400,
            'BAD_REQUEST',
            'Nequi no se paga con Mercado Pago: elige «Nequi (transferencia)».',
          );
        order.payment.method = 'mercadopago';
        order.attempts.push({
          id: uuid(),
          status: 'OPEN',
          preferenceId: 'prueba-' + order.attempts.length,
          createdAt: now(),
          expiresAt: order.expiresAt,
        });
        audit(db, 'payment_attempt', order.id, 'payment_attempt.opened', null, 'OPEN', 'customer');
        save();
        var snapshot = publicOrder(order);
        setTimeout(function () {
          openTestGateway(snapshot);
        }, 0);
        return json(200, {
          checkoutUrl: location.origin + location.pathname + location.search + '#pago-prueba',
        });
      }
      // ── Nequi por transferencia (vista previa: cuenta ficticia, nada se cobra) ──
      if (action === '/nequi' && method === 'POST') {
        if (order.status !== 'AWAITING_PAYMENT')
          return fail(409, 'INVALID_STATE', 'Este pedido no está pendiente de pago.');
        if (order.payment.method === 'mercadopago')
          return fail(
            409,
            'METHOD_LOCKED',
            'Este pedido va por Mercado Pago. Cámbialo a Nequi primero.',
          );
        if (order.payment.method !== 'nequi_manual') {
          order.payment.method = 'nequi_manual';
          audit(db, 'order', order.id, 'payment.method_chosen', null, 'nequi_manual', 'customer');
          save();
        }
        return json(200, { order: publicOrder(order) });
      }
      if (action === '/payment-method' && method === 'POST') {
        if (!body || body.to !== 'nequi_manual' || body.confirm !== true)
          return fail(400, 'VALIDATION_ERROR', 'Confirma el cambio a Nequi.');
        if (!publicPayment(order).canChangeMethod)
          return fail(409, 'INVALID_STATE', 'Este pedido ya no puede cambiar de método de pago.');
        order.payment.method = 'nequi_manual';
        audit(
          db,
          'order',
          order.id,
          'payment.method_changed',
          'mercadopago',
          'nequi_manual',
          'customer',
        );
        save();
        return json(200, { order: publicOrder(order) });
      }
      if (action === '/nequi/report' && method === 'POST') {
        if (order.status !== 'AWAITING_PAYMENT' || order.payment.method !== 'nequi_manual')
          return fail(409, 'INVALID_STATE', 'Este pedido no espera una transferencia Nequi.');
        var last4 = String((body && body.senderLast4) || '');
        var customerRef = body && body.reference ? String(body.reference) : null;
        if (!/^\d{4}$/.test(last4))
          return fail(400, 'VALIDATION_ERROR', 'Escribe los 4 últimos dígitos de tu cuenta.');
        if (customerRef && !/^[A-Za-z0-9-]{4,40}$/.test(customerRef))
          return fail(
            400,
            'VALIDATION_ERROR',
            'La referencia solo lleva letras, números o guiones.',
          );
        order.nequiTransfers = order.nequiTransfers || [];
        var open = order.nequiTransfers[0];
        if (open && open.status === 'REPORTED') {
          open.senderLast4 = last4;
          open.customerReference = customerRef;
          open.reportedAt = now();
        } else {
          order.nequiTransfers.unshift({
            status: 'REPORTED',
            senderLast4: last4,
            customerReference: customerRef,
            reportedAt: now(),
            rejectionReason: null,
          });
        }
        audit(db, 'nequi_transfer', order.id, 'nequi.reported', null, 'REPORTED', 'customer');
        save();
        var reported = publicOrder(order);
        setTimeout(function () {
          openNequiReview(reported);
        }, 900);
        return json(200, { order: reported });
      }
    }

    // Panel de administración (sesión de prueba con verificación en dos pasos ya hecha).
    if (path.indexOf('/api/admin/') === 0) {
      if (!session || !session.admin)
        return fail(401, 'UNAUTHORIZED', 'Inicia sesión como administrador.');
      if (path === '/api/admin/alerts') {
        var count = function (fn) {
          return db.orders.filter(fn).length;
        };
        return json(200, {
          needsReview: count(function (o) {
            return o.status === 'NEEDS_REVIEW';
          }),
          needsRefund: 0,
          paidWithoutDelivery: count(function (o) {
            return (
              o.status === 'PAID' &&
              Date.now() - new Date(o.payment.approvedAt).getTime() > 30 * 60000
            );
          }),
          paymentsPendingTooLong: 0,
          awaitingVerification: count(function (o) {
            return o.status === 'AWAITING_VERIFICATION' && o.verification.status === 'PENDING';
          }),
          invalidWebhooks24h: 0,
          autoBlocks24h: 0,
          mfaLocks24h: 0,
          activeIpBlocks: 0,
        });
      }
      if (path === '/api/admin/orders' && method === 'GET') {
        var status = url.searchParams.get('status');
        var q = (url.searchParams.get('q') || '').toLowerCase();
        return json(200, {
          orders: db.orders
            .filter(function (o) {
              return (
                (!status || o.status === status) &&
                (!q ||
                  (o.reference + ' ' + o.playerUid + ' ' + o.customerEmail)
                    .toLowerCase()
                    .indexOf(q) >= 0)
              );
            })
            .map(function (o) {
              return {
                id: o.id,
                reference: o.reference,
                status: o.status,
                verificationStatus: o.verification.status,
                playerUid: o.playerUid,
                customerEmail: o.customerEmail,
                totalCop: o.totalCop,
                createdAt: o.createdAt,
                expiresAt: o.expiresAt,
              };
            }),
        });
      }
      if ((m = path.match(/^\/api\/admin\/orders\/([0-9a-f-]{36})(\/[a-z]+)?$/))) {
        var target = findById(db, m[1]);
        if (!target) return fail(404, 'NOT_FOUND', 'No encontramos ese pedido.');
        var problem = null;
        if (m[2] === '/verification') problem = adminVerification(db, target, body || {});
        else if (m[2] === '/fulfillment') problem = adminFulfillment(db, target, body || {});
        else if (m[2] === '/review') {
          if (target.status !== 'NEEDS_REVIEW')
            problem = fail(409, 'INVALID_STATE', 'La orden no está en revisión.');
          else if (body && body.resolution === 'resume_fulfillment') {
            transition(db, target, 'PAID', 'admin', { note: body.note });
            if (target.fulfillment) target.fulfillment.status = 'READY_FOR_FULFILLMENT';
          } else transition(db, target, 'REJECTED', 'admin', { note: body && body.note });
        }
        if (problem) return problem;
        save();
        return json(200, adminDetail(db, target));
      }
      if (path === '/api/admin/products' && method === 'GET')
        return json(200, { products: clone(db.products) });
      if (
        (path === '/api/admin/products' && method === 'POST') ||
        (m = path.match(/^\/api\/admin\/products\/([0-9a-f-]{36})$/))
      ) {
        var input = body || {};
        if (!input.sku || !input.name || !(input.priceCop > 0))
          return fail(400, 'VALIDATION_ERROR', 'Completa SKU, nombre y precio.');
        var product =
          method === 'POST'
            ? { id: uuid(), createdAt: now() }
            : db.products.find(function (p) {
                return p.id === m[1];
              });
        if (!product) return fail(404, 'NOT_FOUND', 'Producto no encontrado.');
        [
          'sku',
          'game',
          'name',
          'description',
          'tag',
          'units',
          'priceCop',
          'promoPriceCop',
          'promoEndsAt',
          'active',
          'sortOrder',
        ].forEach(function (k) {
          product[k] = input[k];
        });
        product.updatedAt = now();
        if (method === 'POST') db.products.push(product);
        audit(
          db,
          'product',
          product.id,
          method === 'POST' ? 'product.created' : 'product.updated',
          null,
          null,
          'admin',
          { sku: product.sku },
        );
        save();
        return json(method === 'POST' ? 201 : 200, { product: clone(product) });
      }
      if (path === '/api/admin/blocklist' && method === 'GET')
        return json(200, { entries: clone(db.blocks) });
      if (path === '/api/admin/blocklist' && method === 'POST') {
        var entry = {
          id: uuid(),
          kind: body.kind,
          value: body.kind === 'email' ? String(body.value).toLowerCase() : body.value,
          reason: body.reason,
          createdAt: now(),
          expiresAt: null,
        };
        db.blocks.unshift(entry);
        audit(db, 'blocklist', entry.id, 'blocklist.added', null, null, 'admin', {
          kind: entry.kind,
        });
        save();
        return json(201, { entry: entry });
      }
      if ((m = path.match(/^\/api\/admin\/blocklist\/([0-9a-f-]{36})$/)) && method === 'DELETE') {
        db.blocks = db.blocks.filter(function (b) {
          return b.id !== m[1];
        });
        save();
        return json(200, { ok: true });
      }
      if (path === '/api/admin/audit') return json(200, { events: db.audit.slice(0, 100) });
    }
    return fail(404, 'NOT_FOUND', 'Ruta no disponible en el entorno de prueba.');
  }

  // ── Intercepción de fetch (solo rutas de la propia API) ──
  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var raw = typeof input === 'string' ? input : input && input.url;
    var url;
    try {
      url = new URL(raw, location.href);
    } catch (e) {
      url = null;
    }
    if (!url || url.origin !== location.origin || url.pathname.indexOf('/api/') !== 0)
      return realFetch ? realFetch(input, init) : Promise.reject(new TypeError('fetch'));
    var method = ((init && init.method) || 'GET').toUpperCase();
    var body;
    try {
      body = init && init.body ? JSON.parse(init.body) : undefined;
    } catch (e) {
      return Promise.resolve(fail(400, 'VALIDATION_ERROR', 'Cuerpo inválido.'));
    }
    // Una pequeña espera para que la interfaz muestre sus estados de carga como en el servidor.
    return new Promise(function (resolve) {
      setTimeout(function () {
        resolve(route(method, url, body));
      }, 120);
    });
  };

  // ── Acceso con Google / Discord / Facebook: sesión de prueba sin salir de la página ──
  var NAMES = { google: 'Cliente Google', discord: 'Gamer Discord', facebook: 'Gamer Facebook' };
  document.addEventListener(
    'click',
    function (event) {
      var link = event.target instanceof Element ? event.target.closest('a[href^="/auth/"]') : null;
      if (!link) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (link.getAttribute('aria-disabled') === 'true') return;
      var u = new URL(link.getAttribute('href'), location.href);
      var provider = u.pathname.split('/')[2];
      var db = load();
      if (u.searchParams.get('vincular') && db.session) {
        if (db.session.linked.indexOf(provider) < 0) db.session.linked.push(provider);
      } else if (IS_ADMIN_PAGE) {
        db.session = {
          name: 'propietario@example.com',
          email: 'propietario@example.com',
          linked: ['google'],
          admin: true,
        };
      } else {
        db.session = {
          name: NAMES[provider] || 'Cliente',
          email: provider + '.prueba@example.com',
          linked: [provider],
          admin: false,
        };
      }
      save();
      location.reload();
    },
    true,
  );

  // ── Aviso permanente de entorno de prueba ──
  var STYLE =
    '#tgsPreviewBadge{position:fixed;left:12px;bottom:12px;z-index:2147483000;display:flex;align-items:center;gap:8px;max-width:calc(100vw - 96px);padding:8px 10px;border:1px solid #ffb52e;border-radius:12px;background:#140f02ee;color:#ffe2a6;font:700 12px/1.3 system-ui,sans-serif;box-shadow:0 10px 28px #0008}' +
    // Con la barra de compra del celular a la vista, el aviso sube para no tapar su botón.
    '@media (max-width:760px){body.has-buy-bar:not(.in-checkout):not(.entry-locked) #tgsPreviewBadge{bottom:84px}}' +
    '#tgsPreviewBadge button,#tgsPreviewBadge a{font:inherit;color:#140f02;background:#ffb52e;border:0;border-radius:8px;padding:5px 8px;cursor:pointer;text-decoration:none;white-space:nowrap}' +
    '#tgsPreviewBadge .tgsp-txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '#tgsPreviewHelp,#tgsPreviewPay{position:fixed;inset:0;z-index:2147483001;display:grid;place-items:center;padding:16px;background:#03050fcc}' +
    '.tgsp-card{width:min(520px,100%);max-height:90vh;overflow:auto;padding:20px;border:1px solid #ffb52e;border-radius:16px;background:#0b1233;color:#eef1ff;font:400 14px/1.5 system-ui,sans-serif}' +
    '.tgsp-card h2{margin:6px 0 10px;font:800 20px/1.2 system-ui,sans-serif}.tgsp-card ul{padding-left:18px;margin:8px 0}.tgsp-card li+li{margin-top:5px}' +
    '.tgsp-eyebrow{color:#ffb52e;font:800 11px system-ui,sans-serif;letter-spacing:.12em}' +
    '.tgsp-sum{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:12px 0;padding:10px;border:1px solid #26305f;border-radius:10px}.tgsp-sum b{text-align:right}' +
    '.tgsp-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.tgsp-actions button{flex:1;min-width:150px;padding:11px;border:0;border-radius:10px;background:#3fbf8f;color:#03170b;font:800 14px system-ui,sans-serif;cursor:pointer}' +
    '.tgsp-actions button.ghost{background:transparent;color:#ff9fb0;border:1px solid #ff6b81}.tgsp-card code{color:#37d6ff}' +
    '#tgsPreviewNote{position:fixed;left:50%;top:16px;z-index:2147483002;transform:translateX(-50%);width:min(440px,calc(100vw - 32px));padding:12px 14px;border:1px solid #ffb52e;border-radius:12px;background:#140f02f2;color:#ffe2a6;font:600 13px/1.45 system-ui,sans-serif;box-shadow:0 12px 30px #000a}';
  // Aviso breve en lugar de abrir WhatsApp (el número de la vista previa es ficticio).
  var noteTimer = 0;
  function note(text) {
    var el = document.getElementById('tgsPreviewNote');
    if (!el) {
      el = document.createElement('div');
      el.id = 'tgsPreviewNote';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = text;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(function () {
      el.remove();
    }, 5200);
  }
  document.addEventListener(
    'click',
    function (event) {
      var link =
        event.target.closest &&
        event.target.closest('a[href^="https://wa.me/"]:not([href^="https://wa.me/?"])');
      if (!link) return;
      event.preventDefault();
      note(
        'Vista previa: aquí se abriría WhatsApp con el mensaje listo. En tu tienda real abre tu número oficial; en esta prueba el número es ficticio y no se contacta a nadie.',
      );
    },
    true,
  );
  function help() {
    var box = document.createElement('div');
    box.id = 'tgsPreviewHelp';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML =
      '<div class="tgsp-card"><div class="tgsp-eyebrow">ENTORNO DE PRUEBA</div><h2>Cómo probar tu tienda</h2>' +
      '<p>Es tu tienda real (misma interfaz y mismas reglas de pedido), funcionando dentro de tu navegador. No hay servidor, dinero ni cuentas reales; los datos se guardan solo en este navegador.</p>' +
      (WHATSAPP_DEMO
        ? '<ul><li><b>Envío del pedido desde la tienda (DEMO):</b> eliges paquetes, escribes tu ID dos veces y pulsas «Sí, es mi ID», completas tus datos y eliges cómo pagar.</li>' +
          '<li>«Revisar, pagar y enviar» con <b>Nequi</b>: se crea el pedido y ves una cuenta <b>ficticia</b>. Escribe 4 dígitos cualquiera, marca «Ya hice la transferencia» y pulsa «Enviar pedido por WhatsApp»: en tu tienda real se abre WhatsApp con el pedido ya escrito para tu número (el cliente solo pulsa enviar) y el pedido queda en tu panel y tu hoja. Aquí verás el aviso de la vista previa y «Compra exitosa» con la espera.</li>' +
          '<li>Con tarjeta, PSE, Efecty o saldo se paga en línea, como con «Pagar». Nada se cobra: todo es de prueba.</li>'
        : '<ul><li>ID de jugador que empieza por <code>9</code>: aparece nickname y región. Por <code>8</code>: "no existe". Otro: verificación manual por el equipo.</li>') +
      '<li>El pago abre una <b>pasarela de prueba</b> (no es Mercado Pago): eliges aprobar o rechazar.</li>' +
      '<li><b>Nequi</b> muestra una llave <b>ficticia</b>. Tras «Ya transferí» simulas la revisión del dueño: confirmar, rechazar o revisar después.</li>' +
      '<li>WhatsApp no se abre: el número es ficticio y verás un aviso. En tu tienda abre tu canal oficial.</li>' +
      '<li>Google, Discord y Facebook crean una sesión de prueba al instante.</li>' +
      '<li>En el <b>Panel</b> haces de operador: verificas jugadores y marcas entregas. El cliente lo ve con "Actualizar estado".</li></ul>' +
      '<div class="tgsp-actions"><button type="button" data-a="close">Entendido</button><button type="button" data-a="reset" class="ghost">Borrar datos de prueba</button></div></div>';
    document.body.appendChild(box);
    box.querySelector('[data-a="close"]').onclick = function () {
      box.remove();
    };
    box.querySelector('[data-a="reset"]').onclick = function () {
      memory = freshDb();
      save();
      try {
        Object.keys(localStorage).forEach(function (k) {
          if (k.indexOf('tgs_') === 0 && k !== KEY) localStorage.removeItem(k);
        });
        sessionStorage.clear();
      } catch (e) {
        /* nada que borrar */
      }
      location.reload();
    };
    box.querySelector('[data-a="close"]').focus();
  }
  function badge() {
    var style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);
    var el = document.createElement('div');
    el.id = 'tgsPreviewBadge';
    el.setAttribute('role', 'note');
    el.innerHTML =
      '<span class="tgsp-txt">ENTORNO DE PRUEBA · nada se cobra</span>' +
      '<button type="button" id="tgsPreviewHelpBtn">Cómo probar</button>' +
      (IS_ADMIN_PAGE ? '<a href="index.html">Tienda</a>' : '<a href="admin.html">Panel</a>');
    document.body.appendChild(el);
    document.getElementById('tgsPreviewHelpBtn').onclick = help;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', badge);
  else badge();
})();
