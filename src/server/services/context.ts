import type { AppLogger } from '../lib/logger.js';
import type { AppConfig } from '../config/env.js';
import type { Db, DbOrTx } from '../db/client.js';
import { auditEvents } from '../db/schema.js';
import { AppError } from '../domain/errors.js';
import type { Mailer } from '../integrations/notify/email.js';
import type { OrderEventSink } from '../integrations/notify/events.js';
import type { OwnerWhatsApp } from '../integrations/notify/whatsapp-owner.js';
import type { PaymentGateway } from '../integrations/payments/gateway.js';
import type { TopupProvider } from '../integrations/topup/provider.js';
import type { OrderSheetLog } from '../integrations/sheets/google-sheets.js';

/** Dependencias compartidas por los servicios de dominio. */
export interface ServiceDeps {
  db: Db;
  config: AppConfig;
  now: () => Date;
  gateway: PaymentGateway | undefined;
  log: AppLogger;
  /**
   * Correo saliente (SMTP). Opcional: sin él no se envían correos y de un pedido pagado solo
   * avisa el panel abierto.
   */
  mailer?: Mailer | undefined;
  /**
   * WhatsApp del dueño (CallMeBot): un solo mensaje, «Pedido pagado», cuando el cliente paga por
   * Nequi. Opcional: sin él, el pedido le llega por correo (si hay) y siempre al panel y la hoja.
   */
  ownerWhatsApp?: OwnerWhatsApp | undefined;
  /** Eventos de pedidos hacia la automatización del dueño (n8n). Opcional. */
  events?: OrderEventSink | undefined;
  /** Registro auxiliar de pedidos en Google Sheets. Opcional; nunca decide nada. */
  sheets?: OrderSheetLog | undefined;
  /** Recarga directa al ID (UniPin). Opcional: sin ella, la entrega es con PIN o manual. */
  topup?: TopupProvider | undefined;
  /** Registra una tarea en segundo plano (las pruebas la esperan). Por defecto se suelta. */
  background?: ((task: Promise<unknown>) => void) | undefined;
}

/** Quién ejecuta una acción. Nunca se toma del cuerpo de la petición. */
export interface Actor {
  type: 'system' | 'customer' | 'admin' | 'webhook' | 'database';
  userId?: string | undefined;
  ipHash?: string | undefined;
  requestId?: string | undefined;
  /** Canal por el que actuó (p. ej. el dueño desde la hoja de Google): queda en el historial. */
  via?: 'google_sheet' | undefined;
}

export const SYSTEM_ACTOR: Actor = { type: 'system' };

export interface AuditInput {
  entityType:
    | 'order'
    | 'payment'
    | 'payment_attempt'
    | 'fulfillment'
    | 'product'
    | 'blocklist'
    | 'inventory'
    | 'review'
    | 'user'
    | 'session'
    | 'webhook'
    /** Correos de cuenta (activar, restablecer): `entityId` es una huella del correo, no el correo. */
    | 'account_mail';
  entityId: string;
  action: string;
  fromStatus?: string | null | undefined;
  toStatus?: string | null | undefined;
  /** Metadatos mínimos: nunca tokens, cookies, secretos ni datos de pago completos. */
  data?: Record<string, string | number | boolean | null | undefined>;
}

export async function audit(db: DbOrTx, actor: Actor, input: AuditInput): Promise<void> {
  const data: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(input.data ?? {})) {
    if (value !== undefined) data[key] = value;
  }
  if (actor.requestId) data.requestId = actor.requestId;
  if (actor.via) data.via = actor.via;
  await db.insert(auditEvents).values({
    entityType: input.entityType,
    entityId: input.entityId,
    action: input.action,
    fromStatus: input.fromStatus ?? null,
    toStatus: input.toStatus ?? null,
    actorType: actor.type,
    actorId: actor.userId ?? null,
    data,
    ipHash: actor.ipHash ?? null,
  });
}

export const notFound = () => new AppError('NOT_FOUND', 404, 'Recurso no encontrado.');
export const invalidState = (message: string) => new AppError('INVALID_STATE', 409, message);
