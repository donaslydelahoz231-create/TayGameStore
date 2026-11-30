import { api, errorMessage } from '../api.js';
import { $, setText } from '../dom.js';
import { money } from '../format.js';
import { renderAll } from '../render.js';
import { scrollToSection } from '../scroll.js';
import { runtime, state } from '../state.js';
import { toast } from '../ui.js';
import { showOrderSent } from './order-sent.js';
import { setCurrentOrder } from './orders.js';
import { orderWhatsAppText, whatsappLink } from './whatsapp-message.js';

/**
 * Pago por transferencia Nequi, independiente de Mercado Pago. El navegador solo muestra lo que
 * dice el servidor (llave Bre-B o celular, titular, total y referencia del pedido) y manda el aviso
 * «Ya transferí»; nunca decide que algo está pagado: lo confirma el dueño al ver el dinero en su
 * cuenta Nequi.
 */

const orderPath = (order, suffix) => '/api/orders/' + encodeURIComponent(order.reference) + suffix;

function showNequiBox() {
  scrollToSection('factura');
  setTimeout(() => $('nequiBox')?.focus?.({ preventScroll: true }), 450);
}

/** El pedido queda con Nequi como método y se muestran las instrucciones. */
export async function startNequi(order) {
  if (!order || runtime.paymentBusy) return;
  runtime.paymentBusy = 'nequi';
  renderAll();
  try {
    const j = await api(orderPath(order, '/nequi'), { method: 'POST' });
    setCurrentOrder(j.order);
    toast('Pedido listo para pagar por Nequi. Sigue los pasos.', 'good');
    showNequiBox();
  } catch (err) {
    toast(errorMessage(err, 'Nequi no está disponible ahora. Tu pedido sigue guardado.'), 'bad');
  } finally {
    runtime.paymentBusy = false;
    renderAll();
  }
}

/**
 * Cambio explícito de Mercado Pago a Nequi: solo si el cliente confirma que no pagó en Mercado
 * Pago. Lo contrario no se ofrece: un pedido de Nequi nunca abre Mercado Pago (para pagar con
 * Mercado Pago, el cliente empieza un pedido nuevo).
 */
export async function changePaymentMethod(order) {
  if (!order || runtime.paymentBusy) return false;
  const question =
    '¿Pagar por Nequi? Hazlo solo si NO pagaste en Mercado Pago: así no pagas dos veces.';
  if (!window.confirm(question)) return false;
  runtime.paymentBusy = 'nequi';
  renderAll();
  try {
    const j = await api(orderPath(order, '/payment-method'), {
      method: 'POST',
      body: { to: 'nequi_manual', confirm: true },
    });
    setCurrentOrder(j.order);
    return true;
  } catch (err) {
    toast(errorMessage(err, 'No se pudo cambiar el método de pago.'), 'bad');
    return false;
  } finally {
    runtime.paymentBusy = false;
    renderAll();
  }
}

/** Copia la llave Bre-B que muestra el servidor (sin escribirla a mano no hay errores de tipeo). */
export async function copyNequiKey() {
  const key = state.currentOrder?.payment?.nequi?.account?.brebKey;
  if (!key) return;
  try {
    await navigator.clipboard.writeText(key);
    toast('Llave copiada.', 'good');
  } catch {
    toast('No se pudo copiar: selecciónala y cópiala a mano.', 'bad');
  }
}

/**
 * WhatsApp con el pedido ya escrito para la tienda ('' sin número). Los datos del pago son los que
 * el cliente escribió en este navegador: el servidor no los devuelve (minimización), así que tras
 * recargar la página el mensaje sale sin ellos; el dueño ya los tiene en el panel y la hoja.
 */
export function nequiWhatsAppLink(order = state.currentOrder) {
  if (!order) return '';
  const last4 = ($('nequiLast4')?.value ?? '').trim();
  const reference = ($('nequiCustomerRef')?.value ?? '').trim();
  return whatsappLink(
    state.serverConfig?.support?.whatsapp,
    orderWhatsAppText(order, { last4, reference }, state.serverConfig?.demo === true),
  );
}

/**
 * Botón verde «Enviar por WhatsApp» junto a «Corregir mi aviso» (pedido del dueño,
 * 2026-11-30): con el aviso ya enviado, el cliente vuelve a mandar su pedido por WhatsApp sin
 * corregir nada. El enlace se arma en el mismo clic, con lo que haya escrito en ese momento.
 */
export function sendNequiWhatsApp(event) {
  const url = nequiWhatsAppLink();
  if (!url) {
    event.preventDefault();
    return;
  }
  event.currentTarget.href = url;
}

/**
 * «Ya transferí»: avisa al dueño para que verifique (no confirma ningún pago) y abre WhatsApp con
 * el pedido ya escrito para la tienda (pedido del dueño, 2026-11-23): el cliente solo pulsa
 * enviar. WhatsApp se abre en este mismo clic (antes de esperar al servidor), así el navegador no
 * lo bloquea; la pestaña «Compra exitosa» trae el mismo enlace por si no se abrió.
 */
export async function reportNequi(event) {
  event.preventDefault();
  const order = state.currentOrder;
  if (!order || runtime.paymentBusy) return;
  const last4 = ($('nequiLast4')?.value ?? '').trim();
  const reference = ($('nequiCustomerRef')?.value ?? '').trim();
  if (!/^\d{4}$/.test(last4)) {
    toast('Escribe los 4 últimos dígitos de la cuenta desde la que pagaste.', 'bad');
    $('nequiLast4')?.focus();
    return;
  }
  if (reference && !/^[A-Za-z0-9-]{4,40}$/.test(reference)) {
    toast('La referencia solo lleva letras, números o guiones (4 a 40).', 'bad');
    return;
  }
  const url = nequiWhatsAppLink(order);
  // Abierto por el clic del cliente: ningún navegador lo bloquea. Sin referencia a esta página.
  if (url) window.open(url, '_blank', 'noopener');
  runtime.paymentBusy = 'nequi';
  renderAll();
  try {
    const j = await api(orderPath(order, '/nequi/report'), {
      method: 'POST',
      body: { senderLast4: last4, ...(reference ? { reference } : {}) },
    });
    setCurrentOrder(j.order);
    showOrderSent(j.order, url ? { url, opened: true } : null);
  } catch (err) {
    toast(errorMessage(err, 'No se pudo enviar el aviso. Inténtalo de nuevo.'), 'bad');
  } finally {
    runtime.paymentBusy = false;
    renderAll();
  }
}

function statusText(nequi) {
  const transfer = nequi.transfer;
  if (!nequi.account && (!transfer || transfer.status !== 'REPORTED')) {
    return 'Nequi no está disponible ahora. Si ya transferiste, avísanos con los 4 dígitos o escríbenos con el ID del pedido.';
  }
  if (transfer?.status === 'REPORTED') {
    return `Recibimos tu aviso: estamos verificando la transferencia en nuestra cuenta Nequi (hasta ${nequi.reviewHours} h). No transfieras de nuevo.`;
  }
  if (transfer?.status === 'REJECTED') {
    return `No encontramos tu transferencia${transfer.rejectionReason ? `: ${transfer.rejectionReason}` : ''}. Revisa la llave o el número, el monto y el ID del pedido, o escríbenos.`;
  }
  return 'Solo confirmamos el pago cuando vemos el dinero en nuestra cuenta Nequi. Nunca te pediremos claves ni códigos.';
}

/** Caja de Nequi del pedido actual (oculta en pedidos de Mercado Pago o ya pagados). */
export function renderNequi() {
  const box = $('nequiBox');
  if (!box) return;
  const order = state.currentOrder;
  const nequi = order?.payment?.nequi;
  const visible = Boolean(nequi) && order.status === 'AWAITING_PAYMENT';
  box.hidden = !visible;
  if (!visible) return;
  const account = nequi.account;
  $('nequiSteps').hidden = !account;
  setText('nequiAmount', money(nequi.amountCop));
  $('nequiKeyRow').hidden = !account?.brebKey;
  setText('nequiKey', account?.brebKey ?? '—');
  $('nequiPhoneRow').hidden = !account?.phone;
  setText('nequiPhone', account?.phone ?? '—');
  setText(
    'nequiTarget',
    account?.brebKey && account?.phone
      ? 'la llave Bre-B o al celular Nequi'
      : account?.brebKey
        ? 'la llave Bre-B'
        : 'el celular Nequi',
  );
  setText('nequiRef', nequi.reference);
  $('nequiHolderWrap').hidden = !account?.holder;
  $('nequiHolderCheck').hidden = !account?.holder;
  setText('nequiHolder', account?.holder ?? '');
  // El paso 3 solo promete WhatsApp si la tienda tiene un número válido para abrirlo.
  $('nequiStepWa').hidden = !whatsappLink(state.serverConfig?.support?.whatsapp, nequi.reference);
  setText('nequiStatus', statusText(nequi));
  const reported = nequi.transfer?.status === 'REPORTED';
  setText('nequiReportBtn', reported ? 'Corregir mi aviso' : 'Ya transferí');
  $('nequiReportBtn').disabled = Boolean(runtime.paymentBusy);
  const waSend = $('nequiWaSend');
  if (waSend) {
    const url = reported ? nequiWhatsAppLink(order) : '';
    waSend.hidden = !url;
    waSend.href = url || '#';
  }
}
