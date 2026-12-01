import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { actorOf, requireAdmin, requireDeps } from '../../http/context.js';
import { RATE_LIMITS } from '../../plugins/security.js';
import {
  addBlock,
  addOrderNote,
  alertSummary,
  blockSchema,
  fulfillmentAction,
  fulfillmentActionSchema,
  getOrderForAdmin,
  listAudit,
  listBlocks,
  listOrdersForAdmin,
  orderFilterSchema,
  orderNoteSchema,
  removeBlock,
  resolveReview,
  resolveReviewSchema,
  verifyPlayer,
  verifySchema,
} from '../../services/admin.js';
import { changeAdminPassword, changePasswordSchema } from '../../services/admin-password.js';
import { forgetTrustedDevices } from '../../services/trusted-devices.js';
import {
  addInventory,
  addInventorySchema,
  inventoryAction,
  inventoryActionSchema,
  inventorySummary,
} from '../../services/inventory.js';
import { exportInventoryWorkbook } from '../../services/inventory-export.js';
import { XLSX_MIME } from '../../lib/xlsx.js';
import {
  adminProfilesQuerySchema,
  listProfilesForAdmin,
  readAvatarForAdmin,
  removeAvatarAsAdmin,
} from '../../services/profile-page.js';
import { sendAvatar } from '../profile/routes.js';
import {
  createProduct,
  listAllProducts,
  productSchema,
  updateProduct,
} from '../../services/catalog.js';
import type { ServiceDeps } from '../../services/context.js';
import type { AbuseShield } from '../../services/shield.js';
import { reconcileOrder } from '../../services/payments.js';
import {
  confirmNequiSchema,
  confirmNequiTransfer,
  nequiRefundSchema,
  recordNequiRefund,
  rejectNequiSchema,
  rejectNequiTransfer,
} from '../../services/nequi-manual.js';
import { integritySummary } from '../../services/integrity.js';
import { marginReport } from '../../services/margins.js';
import { verifyReceipt } from '../../services/receipts.js';
import {
  listReviewsForAdmin,
  moderateReview,
  moderateSchema,
  reviewFilterSchema,
} from '../../services/reviews.js';
import { AppError } from '../../plugins/errors.js';

export interface AdminRoutesOptions {
  deps: ServiceDeps | undefined;
  /** Se recarga tras cada cambio para que el bloqueo o desbloqueo sea inmediato. */
  shield?: AbuseShield | undefined;
}

const idParams = z.object({ id: z.uuid() });

/** Panel de administración: todas las rutas exigen admin + allowlist + MFA verificada. */
export const adminRoutes: FastifyPluginAsync<AdminRoutesOptions> = async (app, options) => {
  const guarded = { config: { rateLimit: RATE_LIMITS.admin } };
  const ctx = (request: Parameters<typeof requireAdmin>[1]) => {
    const deps = requireDeps(options.deps);
    requireAdmin(deps, request);
    return { deps, actor: actorOf(request, 'admin') };
  };

  app.addHook('onSend', async (request, reply) => {
    if (request.url.startsWith('/api/admin/')) reply.header('cache-control', 'no-store');
  });

  app.get('/api/admin/alerts', guarded, async (request) => {
    const { deps } = ctx(request);
    return alertSummary(deps);
  });

  app.get('/api/admin/orders', guarded, async (request) => {
    const { deps } = ctx(request);
    return listOrdersForAdmin(deps, orderFilterSchema.parse(request.query));
  });

  app.get('/api/admin/orders/:id', guarded, async (request) => {
    const { deps } = ctx(request);
    const { id } = idParams.parse(request.params);
    return getOrderForAdmin(deps, id);
  });

  app.post('/api/admin/orders/:id/verification', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    await verifyPlayer(deps, id, verifySchema.parse(request.body), actor);
    return getOrderForAdmin(deps, id);
  });

  app.post('/api/admin/orders/:id/fulfillment', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    await fulfillmentAction(deps, id, fulfillmentActionSchema.parse(request.body), actor);
    return getOrderForAdmin(deps, id);
  });

  app.post('/api/admin/orders/:id/review', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    await resolveReview(deps, id, resolveReviewSchema.parse(request.body), actor);
    return getOrderForAdmin(deps, id);
  });

  /** Observación interna (el cliente no la ve); queda en el historial, que no se puede editar. */
  app.post('/api/admin/orders/:id/note', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    await addOrderNote(deps, id, orderNoteSchema.parse(request.body), actor);
    return getOrderForAdmin(deps, id);
  });

  // Nequi por transferencia: solo el dueño confirma, rechaza o registra la devolución.
  app.post('/api/admin/orders/:id/nequi/confirm', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    await confirmNequiTransfer(deps, id, confirmNequiSchema.parse(request.body), actor);
    return getOrderForAdmin(deps, id);
  });

  app.post('/api/admin/orders/:id/nequi/reject', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    await rejectNequiTransfer(deps, id, rejectNequiSchema.parse(request.body), actor);
    return getOrderForAdmin(deps, id);
  });

  app.post('/api/admin/orders/:id/nequi/refund', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    await recordNequiRefund(deps, id, nequiRefundSchema.parse(request.body), actor);
    return getOrderForAdmin(deps, id);
  });

  app.post('/api/admin/orders/:id/reconcile', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    const detail = await getOrderForAdmin(deps, id);
    if (!deps.gateway)
      throw new AppError('PAYMENTS_DISABLED', 503, 'Mercado Pago no está configurado.');
    // Solo pedidos de Mercado Pago (o con algún pago suyo, p. ej. uno para reembolsar).
    if (
      detail.order.payment.method !== 'mercadopago' &&
      !detail.payments.some((payment) => payment.provider === 'mercadopago')
    ) {
      throw new AppError(
        'INVALID_STATE',
        409,
        'Este pedido no se paga con Mercado Pago: no hay nada que consultarle.',
      );
    }
    await reconcileOrder(deps, detail.order.reference, actor);
    return getOrderForAdmin(deps, id);
  });

  // Integridad: cadena de sellos recalculada, último comprobante emitido y huella del catálogo.
  app.get('/api/admin/integrity', guarded, async (request) => {
    const { deps } = ctx(request);
    return integritySummary(deps);
  });

  // ¿Este comprobante es auténtico? Referencia + código de verificación impresos en él.
  app.post('/api/admin/receipts/verify', guarded, async (request) => {
    const { deps } = ctx(request);
    const body = z
      .strictObject({
        reference: z.string().trim().min(5).max(40),
        code: z.string().trim().min(5).max(60),
      })
      .parse(request.body);
    return verifyReceipt(deps, body);
  });

  // Reseñas: el dueño publica u oculta; el contenido del cliente no se edita.
  // Perfiles de los clientes con cuenta (públicos y privados): el dueño ve sus fotos y puede
  // quitar una (por ejemplo, ofensiva). Nunca el correo ni el nombre real.
  app.get('/api/admin/profiles', guarded, async (request) => {
    const { deps } = ctx(request);
    const { page } = adminProfilesQuerySchema.parse(request.query);
    return listProfilesForAdmin(deps, page);
  });

  app.get('/api/admin/profiles/:id/avatar', guarded, async (request, reply) => {
    const { deps } = ctx(request);
    const { id } = idParams.parse(request.params);
    return sendAvatar(request, reply, await readAvatarForAdmin(deps, id), 'private');
  });

  app.delete('/api/admin/profiles/:id/avatar', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    await removeAvatarAsAdmin(deps, actor, id);
    return { ok: true };
  });

  app.get('/api/admin/reviews', guarded, async (request) => {
    const { deps } = ctx(request);
    return { reviews: await listReviewsForAdmin(deps, reviewFilterSchema.parse(request.query)) };
  });

  app.post('/api/admin/reviews/:id', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    await moderateReview(deps, id, moderateSchema.parse(request.body), actor);
    return { reviews: await listReviewsForAdmin(deps, {}) };
  });

  // Rentabilidad: costo máximo, piso y ganancia por paquete (solo lectura).
  app.get('/api/admin/margins', guarded, async (request) => {
    const { deps } = ctx(request);
    return marginReport(deps);
  });

  app.get('/api/admin/products', guarded, async (request) => {
    const { deps } = ctx(request);
    return { products: await listAllProducts(deps) };
  });

  app.post('/api/admin/products', guarded, async (request, reply) => {
    const { deps, actor } = ctx(request);
    const product = await createProduct(deps, productSchema.parse(request.body), actor);
    return reply.code(201).send({ product });
  });

  app.put('/api/admin/products/:id', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    return { product: await updateProduct(deps, id, productSchema.parse(request.body), actor) };
  });

  app.post('/api/admin/password', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const admin = requireAdmin(deps, request);
    await changeAdminPassword(deps, admin, changePasswordSchema.parse(request.body), actor);
    // Contraseña nueva: los equipos de confianza vuelven a pedir el código una vez.
    await forgetTrustedDevices(deps, admin.id, actor, 'password_changed');
    return { ok: true };
  });

  app.get('/api/admin/inventory', guarded, async (request) => {
    const { deps } = ctx(request);
    return { lines: await inventorySummary(deps) };
  });

  // Excel de inventario y facturas: se arma con la base en el momento; sin datos personales ni PIN.
  app.get('/api/admin/export/inventario.xlsx', guarded, async (request, reply) => {
    const { deps, actor } = ctx(request);
    const file = await exportInventoryWorkbook(deps, actor);
    return reply
      .header('content-type', XLSX_MIME)
      .header('content-disposition', `attachment; filename="${file.name}"`)
      .send(file.data);
  });

  app.post('/api/admin/inventory', guarded, async (request, reply) => {
    const { deps, actor } = ctx(request);
    const result = await addInventory(deps, addInventorySchema.parse(request.body), actor);
    reply.code(201);
    return result;
  });

  app.post('/api/admin/inventory/:id', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    await inventoryAction(deps, id, inventoryActionSchema.parse(request.body), actor);
    return { ok: true };
  });

  app.get('/api/admin/blocklist', guarded, async (request) => {
    const { deps } = ctx(request);
    return { entries: await listBlocks(deps) };
  });

  app.post('/api/admin/blocklist', guarded, async (request, reply) => {
    const { deps, actor } = ctx(request);
    return reply
      .code(201)
      .send({ entry: await addBlock(deps, blockSchema.parse(request.body), actor) });
    await options.shield?.refresh(true);
  });

  app.delete('/api/admin/blocklist/:id', guarded, async (request) => {
    const { deps, actor } = ctx(request);
    const { id } = idParams.parse(request.params);
    await removeBlock(deps, id, actor);
    await options.shield?.refresh(true);
    return { ok: true };
  });

  app.get('/api/admin/audit', guarded, async (request) => {
    const { deps } = ctx(request);
    return { events: await listAudit(deps) };
  });
};
