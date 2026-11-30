import { $, setText } from '../dom.js';

/**
 * Pestaña flotante «Compra exitosa» con el mensaje de espera debajo (pedido del dueño, 2026-11-18:
 * «que el usuario presione el botón de verificación de pago y salga la pestaña de compra exitosa y
 * el mensaje de espera»). La muestran los dos botones con los que el cliente confirma su
 * transferencia Nequi: «Enviar pedido por WhatsApp» (envío desde la tienda) y «Ya transferí» (pago
 * con «Pagar»). Los dos abren WhatsApp con el pedido ya escrito para la tienda (pedido del dueño,
 * 2026-11-23); la pestaña trae el mismo enlace por si WhatsApp no se abrió.
 *
 * Dice que la compra quedó hecha y enviada, no que el pago esté aprobado: el texto de espera lo
 * aclara y el pedido sigue «por verificar» hasta que el dueño ve el dinero en su app Nequi.
 */

/** Minutos de espera que la tienda le indica al cliente (pedido del dueño, 2026-11-18). */
export const WAIT_MINUTES = 30;
/** La pestaña se cierra sola después de este tiempo (o con su ×); con WhatsApp, más tiempo. */
const VISIBLE_MS = 15_000;
const VISIBLE_WITH_LINK_MS = 45_000;

let timer = 0;

/**
 * @param {object} order Pedido que devolvió el servidor.
 * @param {{ url: string, opened: boolean } | null} [whatsapp] Enlace con el pedido para la
 *   tienda; `opened`: ya se abrió WhatsApp con el clic del cliente.
 */
export function showOrderSent(order, whatsapp = null) {
  const box = $('orderSent');
  if (!box || !order) return;
  setText('orderSentTitle', 'Compra exitosa');
  setText(
    'orderSentWait',
    `Tu recarga llegará al ID ${order.playerUid} en un máximo de ${WAIT_MINUTES} minutos, apenas verifiquemos tu pago.`,
  );
  const link = $('orderSentWa');
  if (link) {
    link.hidden = !whatsapp?.url;
    if (whatsapp?.url) {
      link.href = whatsapp.url;
      setText(
        'orderSentWaLabel',
        whatsapp.opened ? 'Abrir WhatsApp otra vez' : 'Enviar pedido por WhatsApp',
      );
    }
  }
  box.hidden = false;
  box.classList.remove('is-in');
  // Reinicia la entrada si ya estaba visible (un segundo aviso).
  void box.offsetWidth;
  box.classList.add('is-in');
  clearTimeout(timer);
  timer = window.setTimeout(hideOrderSent, whatsapp?.url ? VISIBLE_WITH_LINK_MS : VISIBLE_MS);
}

export function hideOrderSent() {
  clearTimeout(timer);
  const box = $('orderSent');
  if (box) box.hidden = true;
}
