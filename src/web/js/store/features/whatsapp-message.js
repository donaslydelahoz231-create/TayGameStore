import { money } from '../format.js';
import { serverLabel } from '../servers.js';
import { storeWhatsAppDigits } from './receipt-text.js';

/**
 * Mensaje de WhatsApp con el que el cliente le envía su pedido a TayGameStore (pedido del dueño,
 * 2026-11-23: «no quiero un bot por el momento, sino que los usuarios me manden al WhatsApp con el
 * mensaje correspondiente»). Lo arma la tienda con el pedido que guardó el servidor (referencia,
 * paquetes y total reales) y lo envía el propio cliente desde su WhatsApp: la tienda no manda nada.
 *
 * Texto plano, sin asteriscos ni otras marcas de formato (como pidió el dueño para sus avisos), y
 * el ID de Free Fire solo en su renglón para copiarlo con un toque. Sin el correo del cliente: ese
 * queda en el panel. Funciones puras (sin DOM ni red): se prueban solas.
 */

/** Texto de una línea, sin caracteres de control ni marcas de formato de WhatsApp. */
function plain(value, max = 80) {
  return String(value ?? '')
    .replace(/[\p{Cc}\u2028\u2029]/gu, ' ')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * @param {{ reference: string, customerName?: string, playerUid: string, playerServer?: string | null,
 *   totalCop: number, items?: { name: string, quantity: number }[] } | null | undefined} order
 * @param {{ last4?: string, reference?: string }} [payment] Lo que el cliente escribió del pago.
 * @param {boolean} [demo]
 */
export function orderWhatsAppText(order, payment = {}, demo = false) {
  if (!order) return '';
  const last4 = /^\d{4}$/.test(payment.last4 ?? '') ? payment.last4 : '';
  const reference = /^[A-Za-z0-9-]{4,40}$/.test(payment.reference ?? '') ? payment.reference : '';
  const server = serverLabel(order.playerServer);
  const name = plain(order.customerName);
  return [
    ...(demo ? ['PEDIDO DE PRUEBA (DEMO): no es una compra real.', ''] : []),
    'Hola TayGameStore, ya pagué mi pedido por Nequi.',
    '',
    `Pedido: ${plain(order.reference, 40)}`,
    ...(name ? [`A nombre de: ${name}`] : []),
    ...(server ? [`Servidor: ${server}`] : []),
    '',
    'ID Free Fire:',
    plain(order.playerUid, 12),
    '',
    'Recargas:',
    ...(order.items ?? []).map((item) => `- ${plain(item.name)} x${item.quantity}`),
    `Total: ${money(order.totalCop)}`,
    '',
    `Pago: Nequi${last4 ? `, desde la cuenta terminada en ${last4}` : ''}.`,
    ...(reference ? [`Comprobante: ${reference}.`] : []),
  ].join('\n');
}

/** Enlace que abre WhatsApp con el mensaje listo para el número de la tienda; '' sin número. */
export function whatsappLink(number, text) {
  const digits = storeWhatsAppDigits(number);
  return digits && text ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : '';
}
