// Panel de administración de TayGameStore. Toda la autorización ocurre en el servidor:
// ocultar o mostrar un botón aquí no concede ningún permiso.
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import qrcode from 'qrcode-generator';
import { api, ApiError, errorMessage } from './js/store/api.js';
import { $, esc } from './js/store/dom.js';
import { money } from './js/store/format.js';
import { serverLabel } from './js/store/servers.js';

const STATUS_LABEL = {
  AWAITING_VERIFICATION: 'Verificar jugador',
  AWAITING_PAYMENT: 'Esperando pago',
  PAID: 'Pagado',
  DELIVERING: 'Entregando',
  // Recarga hecha y registrada por el dueño; el cliente ve «¡Envío exitoso!».
  DELIVERED: 'ENVIADO',
  NEEDS_REVIEW: 'En revisión',
  EXPIRED: 'Vencido',
  REJECTED: 'Rechazado',
  REFUNDED: 'Reembolsado',
};
const pillClass = (s) =>
  ['PAID', 'DELIVERED', 'APPROVED'].includes(s)
    ? 'ok'
    : [
          'NEEDS_REVIEW',
          'NEEDS_REFUND',
          'DISPUTED',
          'UNKNOWN',
          'REJECTED',
          'EXPIRED',
          'REFUNDED',
        ].includes(s)
      ? 'bad'
      : 'warn';
const pill = (s, label) => `<span class="adm-pill ${pillClass(s)}">${esc(label || s)}</span>`;

// Estado del pago y estado de la recarga: los calcula el servidor (domain/order-states.ts).
const PAYMENT_STATE_LABEL = {
  PENDING: 'Pendiente',
  CONFIRMED: 'Confirmado',
  DECLINED: 'Rechazado',
  EXPIRED: 'Vencido',
  IN_REVIEW: 'En revisión',
  REFUNDED: 'Reembolsado',
};
const RECHARGE_STATE_LABEL = {
  PENDING: 'Pendiente',
  IN_PROGRESS: 'En proceso',
  COMPLETED: 'Completado',
  NEEDS_REVIEW: 'Requiere revisión',
  CANCELLED: 'Cancelado',
};
const PAY_MEANS_LABEL = {
  tarjeta: 'Tarjeta',
  // Intentos antiguos: antes «Nequi» se cobraba por PSE dentro de Mercado Pago.
  nequi: 'Nequi por PSE (Mercado Pago, antiguo)',
  pse: 'PSE',
  efecty: 'Efecty',
  saldo: 'Saldo Mercado Pago',
};
const stateClass = (s) =>
  ['CONFIRMED', 'COMPLETED'].includes(s)
    ? 'ok'
    : ['DECLINED', 'EXPIRED', 'IN_REVIEW', 'NEEDS_REVIEW', 'REFUNDED', 'CANCELLED'].includes(s)
      ? 'bad'
      : 'warn';
const statePill = (s, labels) =>
  `<span class="adm-pill ${stateClass(s)}">${esc(labels[s] || s || '—')}</span>`;
const payMeansText = (m) => (m ? esc(PAY_MEANS_LABEL[m] || m) : 'Sin preferencia');
/** Método de pago del pedido: cada uno es un proveedor independiente. */
const METHOD_LABEL = {
  mercadopago: 'Mercado Pago',
  nequi_manual: 'Nequi (transferencia)',
  nequi_push: 'Nequi (app)',
};
const PROVIDER_LABEL = { ...METHOD_LABEL, nequi_manual: 'Nequi' };
const methodText = (m) => (m ? esc(METHOD_LABEL[m] || m) : 'Sin elegir');
const fmtDate = (v) =>
  v ? new Date(v).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '—';

let selectedOrderId = null;
let ordersPage = 1;

function message(text, type = '') {
  const el = $('admMessage');
  el.textContent = text;
  el.className = 'adm-message ' + type;
}

function show(id) {
  for (const section of ['admLogin', 'admMfaSetup', 'admMfaVerify', 'admApp'])
    $(section).hidden = section !== id;
}

async function call(path, options) {
  try {
    return await api(path, options);
  } catch (err) {
    // Sin sesión de administrador el servidor responde 404 (el panel no existe para otros):
    // si la sesión caducó, se vuelve a la pantalla de acceso.
    if (
      err instanceof ApiError &&
      (err.code === 'UNAUTHORIZED' || err.code === 'MFA_REQUIRED' || err.code === 'NOT_FOUND')
    ) {
      await boot();
    }
    throw err;
  }
}

async function run(action, success) {
  try {
    const result = await action();
    if (success) message(success, 'good');
    return result;
  } catch (err) {
    message(errorMessage(err), 'bad');
    return undefined;
  }
}

/** Evita el doble clic: el botón queda inactivo mientras su acción está en curso. */
async function busy(button, task) {
  if (!button || button.disabled) return undefined;
  button.disabled = true;
  try {
    return await task();
  } finally {
    button.disabled = false;
  }
}

/** Los códigos de la app se leen con espacios («123 456»): solo cuentan los dígitos. */
const digits = (value) => value.replace(/\D/g, '');

// ── Sesión y MFA ──

/** Modo de la cuenta de Mercado Pago, visible siempre para el operador. */
async function showPaymentsMode() {
  try {
    const cfg = await api('/api/config');
    // Google solo se ofrece si el servidor lo tiene configurado.
    $('admGoogleLogin').hidden = !cfg.auth?.google;
    const mode = $('admMode');
    if (!cfg.paymentsMode) return;
    mode.hidden = false;
    mode.textContent =
      cfg.paymentsMode === 'sandbox' ? 'Mercado Pago: MODO PRUEBA' : 'Mercado Pago: PRODUCCIÓN';
    mode.classList.toggle('sandbox', cfg.paymentsMode === 'sandbox');
  } catch {
    // Informativo: si falla, el resto del panel sigue funcionando.
  }
}

async function boot() {
  void showPaymentsMode();
  let me;
  try {
    me = await api('/api/auth/me');
  } catch (err) {
    message(errorMessage(err, 'No se pudo contactar al servidor.'), 'bad');
    show('admLogin');
    return;
  }
  $('admLogout').hidden = !me.authenticated;
  $('admAsCustomer').hidden = !(me.admin && me.admin.mfaVerified);
  $('admPasskeyAdd').hidden = !(me.admin && me.admin.mfaVerified && passkeySupported());
  $('admWho').textContent = me.authenticated ? me.user.email : 'Sin sesión';
  if (!me.authenticated || !me.admin) return show('admLogin');
  // Entrar con huella o llave ya es verificación en dos pasos (dispositivo + huella/PIN).
  if (!me.admin.mfaVerified) return show(me.admin.mfaEnabled ? 'admMfaVerify' : 'admMfaSetup');
  showTrustedDevices(Number(me.admin.trustedDevices) || 0);
  show('admApp');
  updateNotifyButton();
  await loadOrdersTab();
}

// Cambiar a cliente: misma cuenta, sin permisos de panel. Volver pide Google + código otra vez.
$('admAsCustomer').onclick = async () => {
  const done = await run(() => api('/api/admin/sesion/cliente', { method: 'POST' }));
  if (done) location.assign(done.redirect || '/');
};

// ── Huella o llave de acceso (solo administrador) ──

function passkeySupported() {
  try {
    return browserSupportsWebAuthn();
  } catch {
    return false;
  }
}

/** Cancelar en el diálogo del sistema no es un error. */
const cancelled = (err) => err && (err.name === 'NotAllowedError' || err.name === 'AbortError');

async function passkeyRun(task, success) {
  if (!passkeySupported()) {
    message('Este navegador no admite huella o llave de acceso.', 'bad');
    return;
  }
  try {
    await task();
    if (success) message(success, 'good');
  } catch (err) {
    if (cancelled(err)) return message('Operación cancelada.', '');
    if (err?.name === 'InvalidStateError') {
      return message('Este dispositivo ya tiene una llave de esta cuenta.', 'bad');
    }
    // Frase incorrecta o huella ya activada: el servidor responde como si no existiera (404).
    if (err instanceof ApiError && err.code === 'NOT_FOUND') {
      return message('Frase de activación incorrecta, o la huella ya estaba activada.', 'bad');
    }
    message(errorMessage(err, 'No se pudo usar la llave de acceso.'), 'bad');
  }
}

$('admPasskeyLogin').onclick = (e) =>
  busy(e.currentTarget, () =>
    passkeyRun(async () => {
      const { options } = await api('/api/auth/admin/passkey/login/options', {
        method: 'POST',
        body: {},
      });
      const response = await startAuthentication({ optionsJSON: options });
      await api('/api/auth/admin/passkey/login/verify', { method: 'POST', body: { response } });
      await boot();
    }),
  );

$('admPasswordForm').onsubmit = (e) => {
  e.preventDefault();
  busy(e.currentTarget.querySelector('button[type="submit"]'), () =>
    run(async () => {
      await api('/api/auth/admin/password/login', {
        method: 'POST',
        body: { email: $('admEmail').value.trim(), password: $('admPassword').value },
      });
      $('admPassword').value = '';
      await boot();
    }),
  );
};

$('admPasswordSetupBtn').onclick = (e) => {
  const button = e.currentTarget;
  if (!$('admSetupCode').value.trim()) return message('Escribe la frase de activación.', 'bad');
  const password = $('admNewPassword').value;
  if (password.length < 12)
    return message('La contraseña debe tener al menos 12 caracteres.', 'bad');
  if (password !== $('admNewPassword2').value) {
    return message('Las contraseñas no coinciden.', 'bad');
  }
  busy(button, () =>
    run(async () => {
      try {
        await api('/api/auth/admin/password/setup', {
          method: 'POST',
          body: { code: $('admSetupCode').value.trim(), password },
        });
      } catch (err) {
        if (err instanceof ApiError && err.code === 'NOT_FOUND') {
          throw new ApiError(
            'SETUP_REJECTED',
            'Frase de activación incorrecta, o la contraseña ya estaba creada.',
          );
        }
        throw err;
      }
      $('admNewPassword').value = '';
      $('admNewPassword2').value = '';
      await boot();
    }, 'Contraseña creada. Ahora configura Google Authenticator.'),
  );
};

$('admChangePassword').onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    await call('/api/admin/password', {
      method: 'POST',
      body: { current: $('admCurrentPassword').value, password: $('admNextPassword').value },
    });
    $('admCurrentPassword').value = '';
    $('admNextPassword').value = '';
  }, 'Contraseña cambiada.');
};

$('admPasskeySetupBtn').onclick = (e) => {
  const code = $('admSetupCode').value.trim();
  if (!code) return message('Escribe la frase de activación.', 'bad');
  busy(e.currentTarget, () =>
    passkeyRun(async () => {
      const { options } = await api('/api/auth/admin/passkey/setup/options', {
        method: 'POST',
        body: { code },
      });
      const response = await startRegistration({ optionsJSON: options });
      await api('/api/auth/admin/passkey/register/verify', { method: 'POST', body: { response } });
      $('admSetupCode').value = '';
      await boot();
    }, 'Huella activada. La próxima vez entra con «Entrar con huella o llave».'),
  );
};

$('admPasskeyAdd').onclick = () =>
  passkeyRun(async () => {
    const { options } = await api('/api/auth/admin/passkey/add/options', {
      method: 'POST',
      body: {},
    });
    const response = await startRegistration({ optionsJSON: options });
    await api('/api/auth/admin/passkey/register/verify', { method: 'POST', body: { response } });
  }, 'Huella de este equipo añadida.');

$('admLogout').onclick = async () => {
  await run(() => api('/api/auth/logout', { method: 'POST' }));
  location.reload();
};

/** QR de la clave, generado en el navegador: la clave nunca sale hacia otro servicio. */
function qrDataUrl(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createDataURL(6, 2);
}

$('admMfaStart').onclick = (e) =>
  busy(e.currentTarget, () =>
    run(async () => {
      const j = await call('/api/admin/mfa/setup', { method: 'POST' });
      $('admMfaSecret').textContent = j.secret;
      $('admMfaQr').src = qrDataUrl(j.otpauthUri);
      $('admMfaOpen').href = j.otpauthUri;
      $('admMfaSecretBox').hidden = false;
      $('admMfaEnableCode').focus();
    }),
  );

$('admMfaEnable').onclick = (e) =>
  busy(e.currentTarget, async () => {
    const code = digits($('admMfaEnableCode').value);
    if (code.length !== 6) return message('Escribe los 6 dígitos que muestra la app.', 'bad');
    try {
      const j = await call('/api/admin/mfa/enable', {
        method: 'POST',
        body: { code, remember: $('admRememberSetup').checked },
      });
      $('admRecoveryCodes').textContent = j.recoveryCodes.join('\n');
      $('admRecovery').hidden = false;
      $('admMfaSecretBox').hidden = true;
      message('Verificación en dos pasos activada.', 'good');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MFA_INVALID') {
        return message(
          'Código incorrecto. Usa la entrada «TayGameStore» de Google Authenticator añadida con ESTA clave, ' +
            'escribe el código antes de que cambie y revisa que la hora del celular sea automática.',
          'bad',
        );
      }
      message(errorMessage(err), 'bad');
    }
  });

$('admRecoveryDone').onclick = () => boot();

$('admMfaVerifyBtn').onclick = (e) =>
  busy(e.currentTarget, () =>
    run(async () => {
      await call('/api/admin/mfa/verify', {
        method: 'POST',
        body: { code: digits($('admMfaCode').value), remember: $('admRemember').checked },
      });
      await boot();
    }),
  );

$('admRecoveryBtn').onclick = (e) =>
  busy(e.currentTarget, () =>
    run(async () => {
      await call('/api/admin/mfa/verify', {
        method: 'POST',
        body: {
          recoveryCode: $('admRecoveryInput').value.trim(),
          remember: $('admRemember').checked,
        },
      });
      await boot();
    }, 'Código de recuperación usado. Genera nuevos si te quedan pocos.'),
  );

// ── Equipos de confianza (el código se pide una vez por equipo, 30 días) ──

function showTrustedDevices(n) {
  $('admTrustedInfo').textContent =
    n === 0
      ? 'Ningún equipo de confianza: el código se pedirá en el próximo acceso.'
      : `Equipos de confianza: ${n}. Entran solo con la contraseña durante 30 días.`;
  $('admForgetDevices').hidden = n === 0;
}

$('admForgetDevices').onclick = (e) => {
  const question = '¿Olvidar todos los equipos de confianza? Cada uno pedirá el código una vez.';
  if (!window.confirm(question)) return;
  void busy(e.currentTarget, () =>
    run(async () => {
      await call('/api/admin/trusted-devices/forget', { method: 'POST' });
      showTrustedDevices(0);
    }, 'Listo: los equipos de confianza volverán a pedir el código una vez.'),
  );
};

// ── Pestañas ──

document.querySelectorAll('.adm-tabs button').forEach((button) =>
  button.addEventListener('click', () => {
    document
      .querySelectorAll('.adm-tabs button')
      .forEach((b) => b.classList.toggle('active', b === button));
    document
      .querySelectorAll('.adm-tab')
      .forEach((tab) => (tab.hidden = tab.id !== 'tab-' + button.dataset.tab));
    const loaders = {
      orders: loadOrdersTab,
      products: loadProducts,
      inventory: loadInventory,
      reviews: loadReviews,
      profiles: () => loadProfiles(1),
      blocklist: loadBlocks,
      audit: loadAudit,
      integrity: loadIntegrity,
    };
    loaders[button.dataset.tab]?.();
  }),
);

// ── Aviso de pedidos pagados ──
// Con el panel abierto (aunque esté en segundo plano), cada pedido que Mercado Pago confirma
// suena, sale como notificación del sistema y queda contado en el título de la pestaña.

const BASE_TITLE = document.title;
const canNotify = 'Notification' in window;
const AudioCtx = window.AudioContext;
let lastPaidToDeliver = null;
let chime = null;

function updateNotifyButton() {
  const button = $('admNotify');
  // Sin notificaciones (p. ej. Safari de iPhone fuera de la app) queda el sonido.
  button.hidden = $('admApp').hidden || (!canNotify && !AudioCtx);
  const state = canNotify ? Notification.permission : 'denied';
  const done = state !== 'default' && (chime !== null || !AudioCtx);
  button.textContent = done
    ? state === 'granted'
      ? 'Avisos activados'
      : 'Sonido activado (sin notificaciones en este navegador)'
    : state === 'default'
      ? 'Activar avisos de pedidos pagados'
      : 'Activar sonido de avisos';
  button.disabled = done;
}

$('admNotify').onclick = async () => {
  // El sonido solo puede prepararse tras un gesto del usuario (política de autoplay).
  if (AudioCtx) chime ??= new AudioCtx();
  if (canNotify && Notification.permission === 'default') {
    await Notification.requestPermission().catch(() => 'denied');
  }
  updateNotifyButton();
};

function playChime() {
  if (!chime) return;
  const at = chime.currentTime;
  for (const [i, freq] of [880, 1320].entries()) {
    const osc = chime.createOscillator();
    const gain = chime.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at + i * 0.18);
    gain.gain.exponentialRampToValueAtTime(0.2, at + i * 0.18 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + i * 0.18 + 0.3);
    osc.connect(gain).connect(chime.destination);
    osc.start(at + i * 0.18);
    osc.stop(at + i * 0.18 + 0.32);
  }
}

function announcePaid(total) {
  document.title = total > 0 ? `(${total}) Pagados por entregar · ${BASE_TITLE}` : BASE_TITLE;
  const fresh = lastPaidToDeliver === null ? 0 : total - lastPaidToDeliver;
  lastPaidToDeliver = total;
  if (fresh <= 0) return;
  playChime();
  if (!canNotify || Notification.permission !== 'granted') return;
  try {
    new Notification('Pedido pagado por entregar', {
      body:
        fresh === 1
          ? 'Mercado Pago confirmó un pago. Entrega los diamantes desde el panel.'
          : `Mercado Pago confirmó ${fresh} pagos. Entrega los diamantes desde el panel.`,
      tag: 'tgs-paid',
    });
  } catch {
    // Chrome para Android no permite `new Notification` (exige Service Worker): quedan el
    // sonido, el título y la alerta del panel.
  }
}

// ── Pedidos ──

async function loadAlerts() {
  const a = await call('/api/admin/alerts');
  const items = [
    ['nequiToVerify', 'Transferencias Nequi por verificar', 'bad'],
    ['paidToDeliver', 'Pagados por entregar', 'ok'],
    ['awaitingVerification', 'Por verificar', 'warn'],
    ['paidWithoutDelivery', 'Pagados sin entregar (+30 min)', 'bad'],
    ['deliveringTooLong', 'Recargas en proceso (+2 h)', 'bad'],
    ['reviewTooLong', 'En revisión (+24 h)', 'bad'],
    ['needsReview', 'En revisión', 'bad'],
    ['needsRefund', 'Pagos por reembolsar', 'bad'],
    ['paymentsPendingTooLong', 'Pagos pendientes (+1 h)', 'warn'],
    ['invalidWebhooks24h', 'Webhooks inválidos (24 h)', 'bad'],
    ['autoBlocks24h', 'Bloqueos automáticos (24 h)', 'warn'],
    ['activeIpBlocks', 'IPs bloqueadas ahora', 'warn'],
    ['mfaLocks24h', 'Cuentas admin con MFA bloqueado (24 h)', 'bad'],
    ['notificationsFailed', 'Avisos sin enviar (correo, webhook u hoja)', 'bad'],
    ['reviewsPending', 'Reseñas por revisar', 'warn'],
  ];
  const lowStock = Array.isArray(a.lowStock) ? a.lowStock : [];
  $('admAlerts').innerHTML =
    items
      .map(
        ([key, label, level]) =>
          `<div class="adm-alert ${a[key] ? level : ''}"><b>${Number(a[key]) || 0}</b>${esc(label)}</div>`,
      )
      .join('') +
    (lowStock.length
      ? `<div class="adm-alert warn"><b>${lowStock.length}</b>Inventario bajo: ${lowStock.map(esc).join(', ')}</div>`
      : '');
  // Después de pintar: un fallo del aviso nunca deja el panel sin datos.
  announcePaid(Number(a.paidToDeliver) || 0);
}

async function loadOrders() {
  const params = new URLSearchParams();
  if ($('admStatus').value) params.set('status', $('admStatus').value);
  if ($('admGame').value) params.set('game', $('admGame').value);
  if ($('admPayment').value) params.set('payment', $('admPayment').value);
  if ($('admFrom').value) params.set('from', $('admFrom').value);
  if ($('admTo').value) params.set('to', $('admTo').value);
  if ($('admSearch').value.trim()) params.set('q', $('admSearch').value.trim());
  params.set('page', String(ordersPage));
  const j = await call('/api/admin/orders?' + params);
  const body = $('admOrders');
  body.replaceChildren();
  if (!j.orders.length) body.innerHTML = '<tr><td colspan="8">Sin pedidos.</td></tr>';
  for (const o of j.orders) {
    const tr = document.createElement('tr');
    tr.className = o.id === selectedOrderId ? 'selected' : '';
    const items = (o.items || []).map((i) => `${i.quantity}× ${esc(i.name)}`).join('<br>');
    const server = o.playerServer ? ' · ' + esc(serverLabel(o.playerServer) || o.playerServer) : '';
    tr.innerHTML = `<td>${esc(o.reference)}</td><td>${fmtDate(o.createdAt)}</td><td>${items || '—'}</td><td>${esc(o.playerUid)}${server}</td><td>${money(o.totalCop)}</td><td>${statePill(o.states?.payment, PAYMENT_STATE_LABEL)}${o.paymentMethod === 'nequi_manual' ? ' · Nequi' : ''}${o.nequiPending ? ' <span class="adm-pill bad">Verificar Nequi</span>' : ''}</td><td>${statePill(o.states?.recharge, RECHARGE_STATE_LABEL)}</td><td>${fmtDate(o.updatedAt)}</td>`;
    tr.title = STATUS_LABEL[o.status] || o.status;
    tr.onclick = () => selectOrder(o.id);
    body.appendChild(tr);
  }
  $('admPage').textContent = `Página ${j.page || ordersPage}`;
  $('admPrev').disabled = ordersPage <= 1;
  $('admNext').disabled = !j.hasMore;
}

async function loadOrdersTab() {
  await run(async () => {
    await Promise.all([loadAlerts(), loadOrders()]);
    if (selectedOrderId) await selectOrder(selectedOrderId);
  });
}

/** Un filtro nuevo vuelve a la primera página. */
const reloadFromFirstPage = () => {
  ordersPage = 1;
  return loadOrdersTab();
};
$('admReload').onclick = reloadFromFirstPage;
$('admStatus').onchange = reloadFromFirstPage;
$('admGame').onchange = reloadFromFirstPage;
$('admPayment').onchange = reloadFromFirstPage;
$('admFrom').onchange = reloadFromFirstPage;
$('admTo').onchange = reloadFromFirstPage;
$('admSearch').onkeydown = (e) => {
  if (e.key === 'Enter') reloadFromFirstPage();
};
$('admPrev').onclick = () => {
  if (ordersPage <= 1) return;
  ordersPage -= 1;
  run(loadOrders);
};
$('admNext').onclick = () => {
  ordersPage += 1;
  run(loadOrders);
};

async function orderAction(path, body, success) {
  const detail = await run(
    () => call(`/api/admin/orders/${selectedOrderId}/${path}`, { method: 'POST', body }),
    success,
  );
  if (detail) {
    renderDetail(detail);
    await run(() => Promise.all([loadAlerts(), loadOrders()]));
  }
}

async function selectOrder(id) {
  selectedOrderId = id;
  const detail = await run(() => call('/api/admin/orders/' + id));
  if (detail) renderDetail(detail);
}

/** Servidor de Free Fire que declaró el cliente: la recarga se entrega en ese servidor. */
function serverText(server) {
  if (!server) return '— (pedido anterior a la elección de servidor)';
  if (server === 'no_seguro')
    return 'El cliente no está seguro: confírmalo con él antes de entregar';
  return esc(serverLabel(server) || server);
}

/** Recargas directas con UniPin: una fila por unidad e intento. */
function topupBlock(d) {
  if (!d.topups || !d.topups.length) return '';
  return `<h3>Recarga directa (UniPin)</h3>
    <div class="adm-table-wrap" tabindex="0" role="region" aria-label="Tabla: recargas con UniPin"><table class="adm-table"><thead><tr><th>Referencia</th><th>Estado</th><th>Transacción UniPin</th><th>Detalle</th></tr></thead><tbody>${d.topups
      .map(
        (t) =>
          `<tr><td>${esc(t.referenceNo)}</td><td>${pill(t.status)}</td><td>${esc(t.providerTransaction || '—')}</td><td>${esc(t.errorCode || '')}${t.checks ? ` · ${t.checks} consultas` : ''}</td></tr>`,
      )
      .join('')}</tbody></table></div>`;
}

function renderDetail(d) {
  const o = d.order;
  const v = d.verification;
  const f = d.fulfillment;
  const box = $('admDetail');
  const orderPayment = d.payments.find((p) => p.isOrderPayment);
  const lastAttempt = d.attempts[0];
  box.innerHTML = `<h2>${esc(o.reference)} ${pill(o.status, STATUS_LABEL[o.status])}</h2>
    <dl>
      <dt>Pago</dt><dd>${statePill(o.states?.payment, PAYMENT_STATE_LABEL)}</dd>
      <dt>Recarga</dt><dd>${statePill(o.states?.recharge, RECHARGE_STATE_LABEL)}</dd>
      <dt>Creado</dt><dd>${fmtDate(o.createdAt)}</dd>
      <dt>Cliente</dt><dd>${esc(o.customerName)} · ${esc(o.customerEmail)}</dd>
      <dt>UID</dt><dd>${esc(o.playerUid)}</dd>
      <dt>Servidor</dt><dd>${serverText(o.playerServer)}</dd>
      <dt>Jugador</dt><dd>${pill(v.status)} ${esc(v.nickname || '')} ${esc(v.region || '')}${v.note === 'cliente' ? ' · ID confirmado por el cliente (escrito dos veces): entrégalo a este UID' : ''}</dd>
      <dt>Productos</dt><dd>${o.items.map((i) => `${i.quantity}× ${esc(i.name)} (${money(i.lineTotalCop)})`).join('<br>')}</dd>
      <dt>Total</dt><dd>${money(o.totalCop)} ${esc(o.currency)}</dd>
      <dt>Método de pago</dt><dd>${methodText(d.paymentMethod)}</dd>
      ${d.paymentMethod === 'nequi_manual' ? '' : `<dt>Medio elegido</dt><dd>${lastAttempt ? payMeansText(lastAttempt.payMeans) : '—'}</dd>`}
      <dt>Operación de pago</dt><dd>${orderPayment ? esc(PROVIDER_LABEL[orderPayment.provider] || orderPayment.provider) + ' · ' + esc(orderPayment.providerPaymentId) + (orderPayment.paymentMethodId ? ' · ' + esc(orderPayment.paymentMethodId) : '') + (orderPayment.paymentTypeId ? ' (' + esc(orderPayment.paymentTypeId) + ')' : '') : '—'}</dd>
      <dt>Vence</dt><dd>${fmtDate(o.expiresAt)}</dd>
      <dt>Entrega</dt><dd>${f ? pill(f.status) + (f.mode === 'provider' ? ' · recarga directa UniPin' : '') + (f.evidence ? ' · ' + esc(f.evidence) : '') + (f.failureReason ? ' · ' + esc(f.failureReason) : '') : '—'}</dd>
    </dl>
    <div id="admDetailActions"></div>
    ${inventoryBlock(d)}
    ${topupBlock(d)}
    ${nequiBlock(d)}
    <h3>Pagos</h3>
    <p class="adm-small">Cada pago es de un solo proveedor y solo puede pagar un pedido de su mismo método.</p>
    <div class="adm-table-wrap" tabindex="0" role="region" aria-label="Tabla: pagos del pedido"><table class="adm-table"><thead><tr><th>Proveedor</th><th>Operación</th><th>Estado</th><th>Detalle</th><th>Importe</th><th>Correcto</th></tr></thead><tbody>${
      d.payments
        .map(
          (p) =>
            `<tr><td>${esc(PROVIDER_LABEL[p.provider] || p.provider)}</td><td>${esc(p.providerPaymentId)}</td><td>${pill(p.status)}${p.isOrderPayment ? ' ★' : ''}</td><td>${esc(p.providerStatus)} ${esc(p.providerStatusDetail || '')}</td><td>${money(p.amountCop)} ${esc(p.currency)}</td><td>${p.amountMatches ? 'Sí' : 'NO'}</td></tr>`,
        )
        .join('') || '<tr><td colspan="6">Sin pagos.</td></tr>'
    }</tbody></table></div>
    <h3>Notas internas</h3>
    <p class="adm-small">Solo las ves tú. Quedan en el historial y no se pueden editar ni borrar.</p>
    <label for="nText">Nueva nota</label><textarea id="nText" rows="2" maxlength="500"></textarea>
    <div class="adm-actions"><button class="adm-btn ghost" id="nSave" type="button">Guardar nota</button></div>
    <h3>Historial</h3>
    <div class="adm-table-wrap" tabindex="0" role="region" aria-label="Tabla: historial del pedido"><table class="adm-table"><thead><tr><th>Fecha</th><th>Acción</th><th>Cambio</th><th>Quién</th><th>Nota o motivo</th></tr></thead><tbody>${d.history
      .map(
        (h) =>
          `<tr><td>${fmtDate(h.createdAt)}</td><td>${esc(h.action)}</td><td>${h.fromStatus || h.toStatus ? `${esc(h.fromStatus || '')} → ${esc(h.toStatus || '')}` : ''}</td><td>${esc(h.actorEmail || h.actorType)}</td><td class="adm-history-note">${esc(h.note || '')}</td></tr>`,
      )
      .join('')}</tbody></table></div>`;
  $('nSave').addEventListener('click', () => {
    const note = $('nText').value.trim();
    if (note.length < 3) return message('Escribe al menos 3 caracteres.', 'bad');
    orderAction('note', { note }, 'Nota guardada.');
  });
  renderActions(d);
  bindInventoryBlock();
}

const NEQUI_STATUS_LABEL = {
  REPORTED: 'Avisada por el cliente',
  CONFIRMED: 'Confirmada por ti',
  REJECTED: 'Rechazada',
};

/** Transferencias Nequi del pedido: avisos del cliente y revisiones del dueño. */
function nequiBlock(d) {
  if (d.paymentMethod !== 'nequi_manual') return '';
  const rows = d.nequiTransfers || [];
  return `<h3>Transferencia Nequi</h3>
    <p class="adm-note">El aviso del cliente NO es un pago. Confirma solo lo que veas en tu app Nequi: el total exacto (${money(d.order.totalCop)}) con la referencia ${esc(d.order.reference)}.</p>
    <div class="adm-table-wrap" tabindex="0" role="region" aria-label="Tabla: transferencias Nequi"><table class="adm-table"><thead><tr><th>Estado</th><th>Cuenta del cliente</th><th>Referencia del cliente (sin verificar)</th><th>Avisada</th><th>Referencia Nequi</th><th>Monto</th><th>Motivo</th></tr></thead><tbody>${
      rows
        .map(
          (t) =>
            `<tr><td>${esc(NEQUI_STATUS_LABEL[t.status] || t.status)}</td><td>${t.senderLast4 ? '••••' + esc(t.senderLast4) : '—'}</td><td>${esc(t.customerReference || '—')}</td><td>${fmtDate(t.reportedAt)}</td><td>${esc(t.nequiReference || '—')}</td><td>${t.amountCop ? money(t.amountCop) : '—'}</td><td>${esc(t.rejectionReason || '')}</td></tr>`,
        )
        .join('') || '<tr><td colspan="7">El cliente aún no avisa ninguna transferencia.</td></tr>'
    }</tbody></table></div>`;
}

/** PIN del inventario reservados para el pedido: copiar, liberar (sin usar) o anular. */
function inventoryBlock(d) {
  const codes = d.inventory || [];
  if (!codes.length) return '';
  return `<h3>PIN reservados del inventario</h3>
    <p class="adm-note">Canjéalos en el canal oficial al UID del pedido y luego marca «Entregar».</p>
    <div class="adm-table-wrap" tabindex="0" role="region" aria-label="Tabla: PIN del pedido"><table class="adm-table"><tbody>${codes
      .map(
        (c) =>
          `<tr><td>${esc(c.sku)}</td><td><code>${esc(c.code)}</code></td><td>${pill(c.status)}</td><td>${
            c.status === 'ASSIGNED'
              ? `<button class="adm-btn ghost" type="button" data-copy="${esc(c.code)}">Copiar</button> <button class="adm-btn ghost" type="button" data-inv="${esc(c.id)}" data-inv-action="release">Liberar</button> <button class="adm-btn ghost" type="button" data-inv="${esc(c.id)}" data-inv-action="void">Anular</button>`
              : ''
          }</td></tr>`,
      )
      .join('')}</tbody></table></div>`;
}

function bindInventoryBlock() {
  document.querySelectorAll('#admDetail [data-copy]').forEach((button) => {
    button.onclick = () =>
      navigator.clipboard?.writeText(button.dataset.copy).then(
        () => message('PIN copiado.', 'good'),
        () => message('No se pudo copiar; selecciónalo a mano.', 'bad'),
      );
  });
  document.querySelectorAll('#admDetail [data-inv]').forEach((button) => {
    button.onclick = () => {
      const action = button.dataset.invAction;
      const question =
        action === 'void'
          ? '¿Anular este PIN? Úsalo solo si ya no sirve (canjeado o ilegible).'
          : '¿Devolver este PIN al inventario? Solo si NO lo canjeaste.';
      if (!confirm(question)) return;
      run(
        async () => {
          await call('/api/admin/inventory/' + button.dataset.inv, {
            method: 'POST',
            body: { action },
          });
          await selectOrder(selectedOrderId);
        },
        action === 'void' ? 'PIN anulado.' : 'PIN devuelto al inventario.',
      );
    };
  });
}

function input(id, label, attrs = '') {
  return `<label for="${id}">${esc(label)}</label><input id="${id}" ${attrs}>`;
}

function renderActions(d) {
  const o = d.order;
  const f = d.fulfillment;
  const box = $('admDetailActions');
  const parts = [];
  if (
    o.status === 'AWAITING_VERIFICATION' &&
    ['PENDING', 'VERIFIED'].includes(d.verification.status)
  ) {
    parts.push(`<h3>Verificar jugador</h3><p class="adm-small">Consulta el UID en una fuente oficial o legítima. Nunca inventes el nickname.</p>
      <label for="vResult">Resultado</label><select id="vResult"><option value="VERIFIED">Verificado</option><option value="NOT_FOUND">No existe</option><option value="AMBIGUOUS">Ambiguo</option><option value="BLOCKED_ACCOUNT">Cuenta bloqueada</option></select>
      ${input('vNick', 'Nickname', 'maxlength="40"')}${input('vRegion', 'Región', 'maxlength="40"')}${input('vNote', 'Nota (opcional)', 'maxlength="200"')}
      <div class="adm-actions"><button class="adm-btn" id="vSave" type="button">Guardar verificación</button></div>`);
  }
  if (f && f.status === 'READY_FOR_FULFILLMENT')
    parts.push(
      '<div class="adm-actions"><button class="adm-btn" data-f="claim" type="button">Reclamar entrega</button></div>',
    );
  if (f && f.status === 'CLAIMED')
    parts.push(
      '<div class="adm-actions"><button class="adm-btn" data-f="start" type="button">Iniciar entrega</button><button class="adm-btn ghost" data-f="release" type="button">Liberar</button></div>',
    );
  if (f && f.status === 'DELIVERING') {
    parts.push(`${input('fEvidence', 'Evidencia de entrega (ID de transacción del proveedor, captura…)', 'maxlength="500"')}
      <div class="adm-actions"><button class="adm-btn" data-f="deliver" type="button">Marcar como ENVIADO</button></div>
      ${input('fReason', 'Motivo del fallo', 'maxlength="300"')}<div class="adm-actions"><button class="adm-btn danger" data-f="fail" type="button">Marcar fallida</button></div>`);
  }
  const nequi = d.paymentMethod === 'nequi_manual';
  const nequiReported = (d.nequiTransfers || []).some((t) => t.status === 'REPORTED');
  if (nequi && ['AWAITING_PAYMENT', 'EXPIRED'].includes(o.status)) {
    parts.push(`<h3>Confirmar transferencia Nequi</h3><p class="adm-small">Abre tu app Nequi y busca el movimiento. Escribe su referencia y el monto que llegó; si no es el total exacto no se confirma.</p>
      ${input('qRef', 'Referencia del movimiento en tu app Nequi', 'maxlength="40" autocomplete="off"')}${input('qAmount', 'Monto recibido (COP)', 'inputmode="numeric" autocomplete="off"')}
      <div class="adm-actions"><button class="adm-btn" id="qConfirm" type="button">Confirmar pago Nequi</button></div>
      ${nequiReported ? `${input('qReason', 'Motivo si no llegó', 'maxlength="200"')}<div class="adm-actions"><button class="adm-btn danger" id="qReject" type="button">No llegó: rechazar aviso</button></div>` : ''}`);
  }
  if (nequi && ['PAID', 'DELIVERING', 'DELIVERED', 'NEEDS_REVIEW'].includes(o.status)) {
    parts.push(`<h3>Devolución por Nequi</h3><p class="adm-small">Primero devuélvele el dinero al cliente desde tu app Nequi; después regístralo aquí. El pedido queda reembolsado.</p>
      ${input('qRefundRef', 'Referencia de la devolución en tu app Nequi', 'maxlength="40" autocomplete="off"')}${input('qRefundNote', 'Motivo', 'maxlength="200"')}
      <div class="adm-actions"><button class="adm-btn danger" id="qRefund" type="button">Registrar devolución Nequi</button></div>`);
  }
  if (o.status === 'NEEDS_REVIEW') {
    parts.push(`<h3>Resolver revisión</h3><p class="adm-small">${nequi ? 'Pedido de Nequi: si devolviste el dinero, usa «Registrar devolución Nequi».' : 'Los reembolsos se hacen en el panel de Mercado Pago; después pulsa "Conciliar".'}</p>
      <label for="rRes">Resolución</label><select id="rRes"><option value="resume_fulfillment">Reanudar entrega (pago válido)</option><option value="close">Cerrar (sin cobro vigente)</option></select>
      ${input('rNote', 'Nota', 'maxlength="300"')}<div class="adm-actions"><button class="adm-btn" id="rSave" type="button">Resolver</button></div>`);
  }
  // Solo pedidos de Mercado Pago (o con algún pago suyo): un pedido Nequi nunca se le consulta.
  if (d.paymentMethod === 'mercadopago' || d.payments.some((p) => p.provider === 'mercadopago'))
    parts.push(
      '<div class="adm-actions"><button class="adm-btn ghost" id="cRec" type="button">Conciliar con Mercado Pago</button></div>',
    );
  box.innerHTML = parts.join('');
  $('vSave')?.addEventListener('click', () => {
    const result = $('vResult').value;
    const body =
      result === 'VERIFIED'
        ? {
            result,
            nickname: $('vNick').value.trim(),
            region: $('vRegion').value.trim(),
            ...(($('vNote').value.trim() && { note: $('vNote').value.trim() }) || {}),
          }
        : { result, ...(($('vNote').value.trim() && { note: $('vNote').value.trim() }) || {}) };
    orderAction('verification', body, 'Verificación guardada.');
  });
  box.querySelectorAll('[data-f]').forEach((button) =>
    button.addEventListener('click', () => {
      const action = button.dataset.f;
      const body = { action };
      if (action === 'deliver') body.evidence = $('fEvidence').value.trim();
      if (action === 'fail') body.reason = $('fReason').value.trim();
      orderAction('fulfillment', body, 'Entrega actualizada.');
    }),
  );
  $('rSave')?.addEventListener('click', () =>
    orderAction(
      'review',
      { resolution: $('rRes').value, note: $('rNote').value.trim() },
      'Revisión resuelta.',
    ),
  );
  $('qConfirm')?.addEventListener('click', () => {
    const nequiReference = $('qRef').value.trim();
    const amountCop = Number($('qAmount').value.replace(/\D/g, ''));
    if (!/^[A-Za-z0-9-]{4,40}$/.test(nequiReference))
      return message(
        'Escribe la referencia del movimiento (4 a 40 letras, números o guiones).',
        'bad',
      );
    if (!amountCop) return message('Escribe el monto que llegó.', 'bad');
    if (
      !confirm(`¿Confirmar el pago Nequi de ${money(amountCop)}? Hazlo solo si lo ves en tu app.`)
    )
      return;
    orderAction('nequi/confirm', { nequiReference, amountCop }, 'Pago Nequi confirmado.');
  });
  $('qReject')?.addEventListener('click', () => {
    const reason = $('qReason').value.trim();
    if (reason.length < 3) return message('Escribe el motivo (al menos 3 caracteres).', 'bad');
    orderAction('nequi/reject', { reason }, 'Aviso Nequi rechazado.');
  });
  $('qRefund')?.addEventListener('click', () => {
    const refundReference = $('qRefundRef').value.trim();
    const note = $('qRefundNote').value.trim();
    if (!/^[A-Za-z0-9-]{4,40}$/.test(refundReference))
      return message('Escribe la referencia de la devolución en tu app Nequi.', 'bad');
    if (note.length < 3) return message('Escribe el motivo (al menos 3 caracteres).', 'bad');
    if (!confirm('¿Registrar la devolución? Hazlo solo si ya devolviste el dinero por Nequi.'))
      return;
    orderAction('nequi/refund', { refundReference, note }, 'Devolución Nequi registrada.');
  });
  $('cRec')?.addEventListener('click', () =>
    orderAction('reconcile', undefined, 'Conciliado con Mercado Pago.'),
  );
}

// ── Catálogo ──

const toLocalInput = (iso) => (iso ? new Date(iso).toISOString().slice(0, 16) : '');

function fillProduct(p) {
  $('admProductTitle').textContent = p ? 'Editar ' + p.sku : 'Nuevo producto';
  $('pId').value = p?.id || '';
  $('pSku').value = p?.sku || '';
  $('pName').value = p?.name || '';
  $('pDesc').value = p?.description || '';
  $('pTag').value = p?.tag || '';
  $('pUnits').value = p?.units || '';
  $('pPrice').value = p?.priceCop || '';
  $('pPromo').value = p?.promoPriceCop || '';
  $('pPromoEnd').value = toLocalInput(p?.promoEndsAt);
  $('pSort').value = p?.sortOrder ?? 0;
  $('pActive').checked = p ? p.active : true;
}

async function loadProducts() {
  await run(async () => {
    const j = await call('/api/admin/products');
    const body = $('admProducts');
    body.replaceChildren();
    for (const p of j.products) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${esc(p.sku)}</td><td>${esc(p.name)}</td><td>${money(p.priceCop)}</td><td>${p.promoPriceCop ? money(p.promoPriceCop) : '—'}</td><td>${p.active ? 'Sí' : 'No'}</td><td><button class="adm-btn ghost" type="button">Editar</button></td>`;
      tr.querySelector('button').onclick = () => fillProduct(p);
      body.appendChild(tr);
    }
    await loadMargins();
  });
}

// ── Rentabilidad: costo máximo, piso y ganancia por paquete ──

const MARGIN_STATUS = {
  sin_costo: ['Falta el costo de UniPin', ''],
  rentable: ['Deja ganancia', 'adm-ok'],
  promo_ajustada: ['Promo subida al piso', 'adm-ok'],
  no_rentable: ['No deja ganancia: no se vende por UniPin', 'adm-bad'],
};

async function loadMargins() {
  const j = await call('/api/admin/margins');
  $('admMarginPolicy').textContent =
    `Comisión del pago ${j.policy.feePct} %` +
    (j.policy.feeFixedCop ? ` + ${money(j.policy.feeFixedCop)}` : '') +
    (j.policy.feeTaxPct ? ` + IVA ${j.policy.feeTaxPct} %` : '') +
    ` · ganancia mínima ${j.policy.minMarginPct} % sobre el costo. ` +
    '«Costo máximo» es lo más que puedes pagarle a UniPin por ese paquete sin perder. ' +
    (j.providerActive
      ? 'Con el costo de UniPin, la tienda nunca vende por debajo del piso: sube la promo o no vende por UniPin.'
      : 'UniPin aún no está activo: compara su lista de precios de socio con «Costo máximo».');
  $('admMargins').innerHTML = j.products
    .map((p) => {
      const [label, cls] = MARGIN_STATUS[p.status] || [p.status, ''];
      const promo =
        p.promoPriceCop === null
          ? '—'
          : p.promoEffectiveCop === p.promoPriceCop
            ? money(p.promoPriceCop)
            : `${money(p.promoPriceCop)} → ${p.promoEffectiveCop === null ? 'sin promo' : money(p.promoEffectiveCop)}`;
      const gain =
        p.profitListCop === null
          ? '—'
          : money(p.profitListCop) +
            (p.profitPromoCop === null ? '' : ` / promo ${money(p.profitPromoCop)}`);
      return `<tr><td>${esc(p.name)}</td><td>${money(p.listPriceCop)}</td><td>${promo}</td><td>${money(p.maxCostListCop)}${p.maxCostPromoCop === null ? '' : ' / ' + money(p.maxCostPromoCop)}</td><td>${p.costCop === null ? '—' : money(p.costCop)}</td><td>${gain}</td><td class="${cls}">${label}</td></tr>`;
    })
    .join('');
}

$('pReset').onclick = () => fillProduct(null);
$('admProductForm').onsubmit = (e) => {
  e.preventDefault();
  const promo = $('pPromo').value ? Number($('pPromo').value) : null;
  const body = {
    sku: $('pSku').value.trim(),
    game: 'freefire',
    name: $('pName').value.trim(),
    description: $('pDesc').value.trim(),
    tag: $('pTag').value.trim(),
    units: Number($('pUnits').value),
    priceCop: Number($('pPrice').value),
    promoPriceCop: promo,
    promoEndsAt:
      promo && $('pPromoEnd').value ? new Date($('pPromoEnd').value).toISOString() : null,
    active: $('pActive').checked,
    sortOrder: Number($('pSort').value || 0),
  };
  const id = $('pId').value;
  run(async () => {
    await call(id ? '/api/admin/products/' + id : '/api/admin/products', {
      method: id ? 'PUT' : 'POST',
      body,
    });
    fillProduct(null);
    await loadProducts();
  }, 'Producto guardado.');
};

// ── Inventario ──

async function loadInventory() {
  await run(async () => {
    const j = await call('/api/admin/inventory');
    $('admInventory').innerHTML =
      j.lines
        .map(
          (l) =>
            `<tr><td>${esc(l.name)} <small>${esc(l.sku)}</small></td><td>${l.lowStock ? pill('LOW', `${l.available} · reponer`) : Number(l.available)}</td><td>${Number(l.assigned)}</td><td>${Number(l.used)}</td><td>${Number(l.void)}</td></tr>`,
        )
        .join('') || '<tr><td colspan="5">Sin paquetes activos.</td></tr>';
    const select = $('iProduct');
    const current = select.value;
    select.innerHTML = j.lines
      .map((l) => `<option value="${esc(l.productId)}">${esc(l.name)} (${esc(l.sku)})</option>`)
      .join('');
    if (current) select.value = current;
  });
}

$('admExportExcel').onclick = () =>
  busy($('admExportExcel'), () =>
    run(async () => {
      const { blob, filename } = await call('/api/admin/export/inventario.xlsx', {
        as: 'file',
        headers: { Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
        timeoutMs: 60000,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        URL.revokeObjectURL(url);
        link.remove();
      }, 1000);
    }, 'Excel descargado: inventario, facturas y pedidos al día.'),
  );

$('admInventoryForm').onsubmit = (e) => {
  e.preventDefault();
  const codes = $('iCodes')
    .value.split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const cost = Number($('iCost').value);
  const source = $('iSource').value.trim();
  run(async () => {
    const r = await call('/api/admin/inventory', {
      method: 'POST',
      body: {
        productId: $('iProduct').value,
        codes,
        ...(cost > 0 ? { costCop: cost } : {}),
        ...(source ? { source } : {}),
      },
    });
    $('iCodes').value = '';
    message(
      `${r.added} PIN cargados${r.duplicates ? `, ${r.duplicates} repetidos ignorados` : ''}.`,
      'good',
    );
    await loadInventory();
  });
};

// ── Reseñas ──

const REVIEW_STATES = { PENDING: 'Por revisar', PUBLISHED: 'Publicada', HIDDEN: 'Oculta' };

async function loadReviews() {
  await run(async () => {
    const status = $('rStatus').value;
    const j = await call('/api/admin/reviews' + (status ? '?status=' + status : ''));
    const body = $('admReviews');
    body.replaceChildren();
    if (!j.reviews.length) {
      body.innerHTML = '<tr><td colspan="6">No hay reseñas en esta lista.</td></tr>';
      return;
    }
    for (const r of j.reviews) {
      const tr = document.createElement('tr');
      const stars = '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating);
      const actions = [
        r.status !== 'PUBLISHED' ? ['publish', 'Publicar'] : null,
        r.status !== 'HIDDEN' ? ['hide', 'Ocultar'] : null,
      ].filter(Boolean);
      tr.innerHTML = `<td>${fmtDate(r.createdAt)}</td><td title="${r.rating} de 5">${stars}</td><td>${r.comment ? esc(r.comment) : '<em>Sin comentario</em>'}</td><td>${esc(r.author)}<br><small>${esc(r.purchase)}</small></td><td>${esc(REVIEW_STATES[r.status] || r.status)}</td><td>${actions.map(([action, label]) => `<button class="adm-btn${action === 'hide' ? ' ghost' : ''}" type="button" data-action="${action}">${label}</button>`).join(' ')}</td>`;
      tr.querySelectorAll('button').forEach((button) => {
        button.onclick = () =>
          run(
            async () => {
              await call('/api/admin/reviews/' + r.id, {
                method: 'POST',
                body: { action: button.dataset.action },
              });
              await Promise.all([loadReviews(), loadAlerts()]);
            },
            button.dataset.action === 'publish'
              ? 'Reseña publicada en la tienda.'
              : 'Reseña oculta.',
          );
      });
      body.appendChild(tr);
    }
  });
}

$('rStatus').onchange = loadReviews;

// ── Perfiles ──
// Perfiles con cuenta (públicos y privados) y sus fotos; el dueño puede quitar una foto.

const PROFILE_PAGE_SIZE = 24;
let profilePage = 1;

async function loadProfiles(page = profilePage) {
  await run(async () => {
    const j = await call('/api/admin/profiles?page=' + page);
    profilePage = j.page;
    const pages = Math.max(1, Math.ceil(j.total / PROFILE_PAGE_SIZE));
    $('pfSummary').textContent =
      `${j.total} perfiles con cuenta · ${j.withPhoto} con foto. Primero los que cambiaron de foto.`;
    $('pfPage').textContent = `Página ${profilePage} de ${pages}`;
    $('pfPrev').disabled = profilePage <= 1;
    $('pfNext').disabled = profilePage >= pages;
    const box = $('admProfiles');
    box.replaceChildren();
    if (!j.profiles.length) {
      box.textContent = 'Todavía no hay perfiles con cuenta.';
      return;
    }
    for (const p of j.profiles) {
      const card = document.createElement('article');
      card.className = 'adm-profile';
      const photo = p.avatar
        ? `<img src="/api/admin/profiles/${encodeURIComponent(p.id)}/avatar?v=${encodeURIComponent(p.avatar.version)}" alt="Foto de ${esc(p.handle)}" width="96" height="96" loading="lazy">`
        : '<span class="adm-profile-empty" aria-hidden="true">Sin foto</span>';
      const visibility = p.visibility === 'public' ? 'Público' : 'Privado';
      card.innerHTML = `${photo}<div><b>${esc(p.handle)}</b><small>${esc(p.code)} · ${visibility}${p.avatar?.animated ? ' · animada' : ''}</small><small>Desde ${fmtDate(p.memberSince)}</small></div>${p.avatar ? '<button class="adm-btn ghost" type="button">Quitar foto</button>' : ''}`;
      const remove = card.querySelector('button');
      if (remove)
        remove.onclick = () => {
          if (!confirm(`¿Quitar la foto de ${p.handle}? El cliente podrá subir otra.`)) return;
          run(async () => {
            await call('/api/admin/profiles/' + encodeURIComponent(p.id) + '/avatar', {
              method: 'DELETE',
            });
            await loadProfiles(profilePage);
          }, 'Foto quitada.');
        };
      box.appendChild(card);
    }
  });
}

$('pfPrev').onclick = () => loadProfiles(Math.max(1, profilePage - 1));
$('pfNext').onclick = () => loadProfiles(profilePage + 1);

// ── Bloqueos ──

async function loadBlocks() {
  await run(async () => {
    const j = await call('/api/admin/blocklist');
    const body = $('admBlocks');
    body.replaceChildren();
    for (const b of j.entries) {
      const tr = document.createElement('tr');
      const expired = b.expiresAt && new Date(b.expiresAt).getTime() <= Date.now();
      const until = !b.expiresAt ? 'Permanente' : (expired ? 'Venció ' : '') + fmtDate(b.expiresAt);
      // Huella de IP abreviada: es un hash irreversible, no la IP.
      const value = b.kind === 'ip_hash' ? `${b.value.slice(0, 16)}…` : b.value;
      tr.innerHTML = `<td>${esc(b.kind)}</td><td title="${esc(b.value)}">${esc(value)}</td><td>${esc(b.reason)}</td><td>${fmtDate(b.createdAt)}</td><td>${esc(until)}</td><td><button class="adm-btn ghost" type="button">Quitar</button></td>`;
      tr.querySelector('button').onclick = () => {
        if (!confirm('¿Quitar este bloqueo?')) return;
        run(async () => {
          await call('/api/admin/blocklist/' + b.id, { method: 'DELETE' });
          await loadBlocks();
        }, 'Bloqueo eliminado.');
      };
      body.appendChild(tr);
    }
  });
}

$('admBlockForm').onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    await call('/api/admin/blocklist', {
      method: 'POST',
      body: {
        kind: $('bKind').value,
        value: $('bValue').value.trim(),
        reason: $('bReason').value.trim(),
      },
    });
    $('bValue').value = '';
    $('bReason').value = '';
    await loadBlocks();
  }, 'Bloqueo añadido.');
};

// ── Auditoría ──

async function loadAudit() {
  await run(async () => {
    const j = await call('/api/admin/audit');
    $('admAudit').innerHTML = j.events
      .map(
        (e) =>
          `<tr><td>${fmtDate(e.createdAt)}</td><td>${esc(e.action)}</td><td>${esc(e.entityType)} ${esc(String(e.entityId).slice(0, 8))}</td><td>${esc(e.fromStatus || '')} → ${esc(e.toStatus || '')}</td><td>${esc(e.actorType)}</td></tr>`,
      )
      .join('');
  });
}

// ── Integridad ──

const RECEIPT_REASONS = {
  no_existe: 'No existe ningún pedido con esa referencia.',
  sin_comprobante: 'Ese pedido no tiene un pago aprobado: no puede tener comprobante.',
  codigo_no_coincide: 'El código NO coincide: el comprobante es falso o lo alteraron.',
};
const receiptNo = (n) => 'N.º ' + String(n).padStart(6, '0');

async function loadIntegrity() {
  await run(async () => {
    const j = await call('/api/admin/integrity');
    const c = j.chain;
    const rows = [
      [
        'Historial',
        c.ok
          ? `<b class="adm-ok">Intacto</b> · ${c.sealedEvents} eventos sellados en ${c.seals} sellos` +
            (j.unsealedEvents ? ` · ${j.unsealedEvents} por sellar (se sellan cada 10 min)` : '')
          : `<b class="adm-bad">ALTERADO</b> en el sello N.º ${c.brokenAt}: ${esc(c.reason || '')}`,
      ],
      [
        'Huella del historial',
        c.head
          ? `<code>${esc(c.head.fingerprint)}</code> (sello N.º ${c.head.seq}, ${fmtDate(c.head.at)})`
          : 'Aún sin sellos',
      ],
      ['Último comprobante emitido', j.lastReceipt ? receiptNo(j.lastReceipt) : 'Ninguno todavía'],
      [
        'Huella del catálogo',
        `<code>${esc(j.catalog.fingerprint)}</code> · ${j.catalog.products} paquetes activos · ` +
          (j.catalog.locked
            ? '<b class="adm-ok">bloqueado</b> (los precios no se cambian desde el panel)'
            : '<b class="adm-bad">desbloqueado</b> (CATALOG_LOCKED=false)'),
      ],
      ['Verificado', fmtDate(j.checkedAt)],
    ];
    $('admIntegrity').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  });
}

$('admIntegrityRefresh').onclick = () => loadIntegrity();

$('admReceiptForm').onsubmit = (e) => {
  e.preventDefault();
  const out = $('admReceiptResult');
  out.textContent = '';
  run(async () => {
    const j = await call('/api/admin/receipts/verify', {
      method: 'POST',
      body: { reference: $('rcRef').value.trim(), code: $('rcCode').value.trim() },
    });
    out.className = 'adm-receipt-result ' + (j.valid ? 'adm-ok' : 'adm-bad');
    out.textContent = j.valid
      ? `AUTÉNTICO · ${receiptNo(j.number)} · ${j.reference} · ${money(j.totalCop)} · pago Mercado Pago ${j.paymentId}${j.paidAt ? ' · ' + fmtDate(j.paidAt) : ''} · estado actual: ${STATUS_LABEL[j.status] || j.status}`
      : `${RECEIPT_REASONS[j.reason] || 'No coincide.'} (Último comprobante emitido: ${j.lastIssued ? receiptNo(j.lastIssued) : 'ninguno'}.)`;
  });
};

boot();
// Refresco automático de alertas y pedidos cada minuto (sin solapamiento).
setInterval(() => {
  if ($('admApp').hidden) return;
  // En segundo plano solo se consultan las alertas: bastan para avisar de pagos nuevos.
  if (document.hidden) void loadAlerts().catch(() => {});
  else loadOrdersTab();
}, 60_000);
