/**
 * Vocabulario del negocio: los valores que el dominio, la base de datos, la configuración y los
 * adaptadores comparten. Vive en el dominio para que las capas de detalle (base de datos,
 * integraciones) dependan de él y no al revés (inversión de dependencias, docs/ARQUITECTURA.md).
 * Cambiar una lista exige una migración: la base la refuerza con CHECK (db/schema.ts).
 */

export const ORDER_STATUSES = [
  'AWAITING_VERIFICATION',
  'REJECTED',
  'AWAITING_PAYMENT',
  'PAID',
  'DELIVERING',
  'DELIVERED',
  'NEEDS_REVIEW',
  'EXPIRED',
  'REFUNDED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const VERIFICATION_STATUSES = [
  'PENDING',
  'VERIFIED',
  'NOT_FOUND',
  'AMBIGUOUS',
  'BLOCKED_ACCOUNT',
  'CONFIRMED',
  'DECLINED_BY_CUSTOMER',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

/**
 * Servidor (región) de la cuenta de Free Fire que declara el cliente. Los paquetes y códigos de
 * recarga dependen de la región de la cuenta: el equipo lo usa para entregar en el servidor
 * correcto. Códigos propios de la tienda (no de Garena); los nombres están en
 * FREE_FIRE_SERVER_LABELS y en el frontend (`store/features/player.js`).
 */
export const FREE_FIRE_SERVERS = [
  'latam',
  'brasil',
  'norteamerica',
  'europa',
  'oriente_medio',
  'india',
  'asia',
  'no_seguro',
] as const;
export type FreeFireServer = (typeof FREE_FIRE_SERVERS)[number];
export const FREE_FIRE_SERVER_LABELS: Record<FreeFireServer, string> = {
  latam: 'Latinoamérica',
  brasil: 'Brasil',
  norteamerica: 'Norteamérica',
  europa: 'Europa',
  oriente_medio: 'Oriente Medio',
  india: 'India',
  asia: 'Asia',
  no_seguro: 'No está seguro (confirmar antes de entregar)',
};

/**
 * Método de pago de un pedido. Cada uno es un proveedor independiente, con su propio flujo, su
 * propia configuración y su propia confirmación; solo comparten el pedido:
 * - `mercadopago`: Checkout Pro; lo confirma Mercado Pago (webhook firmado + consulta a su API).
 * - `nequi_manual`: transferencia a la cuenta Nequi del dueño; la confirma solo el dueño en el
 *   panel, después de ver el movimiento en su app Nequi.
 * - `nequi_push`: API oficial de Nequi. Deshabilitado: no hay acceso oficial ni credenciales.
 * Se fija al elegir cómo pagar y no cambia en silencio (`changePaymentMethod`). Un pago solo
 * puede ser el pago del pedido si su proveedor es el método del pedido (trigger
 * `payments_provider_matches_order`, migración 0021).
 */
export const PAYMENT_METHODS = ['mercadopago', 'nequi_manual', 'nequi_push'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const NEQUI_TRANSFER_STATUSES = ['REPORTED', 'CONFIRMED', 'REJECTED'] as const;
export type NequiTransferStatus = (typeof NEQUI_TRANSFER_STATUSES)[number];

export const ATTEMPT_STATUSES = ['CREATING', 'OPEN', 'CLOSED', 'EXPIRED', 'FAILED'] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'PENDING',
  'APPROVED',
  'DECLINED',
  'REFUNDED',
  'DISPUTED',
  'NEEDS_REFUND',
  'UNKNOWN',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const FULFILLMENT_STATUSES = [
  'READY_FOR_FULFILLMENT',
  'CLAIMED',
  'DELIVERING',
  'DELIVERED',
  'FAILED',
  'CANCELLED',
] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];

/**
 * Redes sociales de clientes además de Google (que vive en users.google_sub). El acceso con
 * Discord ya no se ofrece; el valor se conserva solo para que la base de datos siga aceptando
 * las identidades y bloqueos que ya existan (cambiarlo exigiría una migración).
 */
export const SOCIAL_PROVIDERS = ['discord', 'facebook'] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

/**
 * Medio que el cliente eligió en la tienda; Mercado Pago abre directo ese formulario. `nequi`
 * solo queda para los intentos antiguos guardados en la base: Nequi ya no se cobra por Mercado
 * Pago, es un método de pago propio e independiente (services/nequi-manual.ts).
 */
export const PAY_MEANS = ['tarjeta', 'nequi', 'pse', 'efecty', 'saldo'] as const;
export type PayMeans = (typeof PAY_MEANS)[number];
