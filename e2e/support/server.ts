/**
 * Servidor para las pruebas end-to-end. SOLO PRUEBAS:
 * - base de datos PostgreSQL desechable (nombre terminado en _test), reiniciada al arrancar;
 * - catálogo de ejemplo del HTML original;
 * - Mercado Pago sustituido por el doble de pruebas, con una página local que simula el
 *   checkout y envía el webhook firmado;
 * - rutas /__e2e__/ para hacer de operador (verificar jugador, entregar).
 * Nunca se usa en producción ni se importa desde src/.
 */
import { eq, sql } from 'drizzle-orm';
import { buildAppWithDeps } from '../../src/server/app.js';
import { loadConfig } from '../../src/server/config/env.js';
import { createDatabase } from '../../src/server/db/client.js';
import { notifications, orders, products, sessions, users } from '../../src/server/db/schema.js';
import type { MailMessage, Mailer } from '../../src/server/integrations/notify/email.js';
import {
  SheetsError,
  type OrderSheetLog,
  type SheetTab,
} from '../../src/server/integrations/sheets/google-sheets.js';
import { randomToken, sha256 } from '../../src/server/lib/crypto.js';
import { EXAMPLE_FREEFIRE_PRODUCTS } from '../../src/server/db/seeds/catalog-example.js';
import { fulfillmentAction, verifyPlayer } from '../../src/server/services/admin.js';
import { confirmNequiTransfer } from '../../src/server/services/nequi-manual.js';
import { deliverNotifications } from '../../src/server/services/notifications.js';
import { addInventory, addInventorySchema } from '../../src/server/services/inventory.js';
import { listReviewsForAdmin, moderateReview } from '../../src/server/services/reviews.js';
import { FakePaymentGateway } from '../../tests/support/fake-gateway.js';
import { FakePlayerVerifier } from '../../tests/support/fake-player-verifier.js';
import { FakeSocialClient } from '../../tests/support/fake-social.js';
import { RecordingOwnerWhatsApp } from '../../tests/support/fake-owner-whatsapp.js';
import { resetDatabase } from '../../tests/support/integration.js';
import { ADMIN_PATH } from './admin-path.js';

const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}`;
const url = process.env.E2E_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  console.error(
    'Define E2E_DATABASE_URL (o TEST_DATABASE_URL) con una base cuyo nombre termine en _test.',
  );
  process.exit(1);
}

await resetDatabase(url);
const database = createDatabase({ url, poolMax: Number(process.env.E2E_DB_POOL_MAX ?? 5) });

/**
 * Solo carga (`npm run load:server`): hoja de Google y correo simulados LENTOS, y la hoja con el
 * límite de escrituras por minuto de Google (responde 429 al pasarlo). Sirve para medir que una
 * integración lenta no frena la tienda y que la cola no pierde ni duplica filas. Apagado por
 * defecto: sin estas variables no hay hoja ni correo, como siempre.
 */
const slowMs = Number(process.env.E2E_SLOW_INTEGRATIONS_MS ?? 0);
const sheetWritesPerMinute = Number(process.env.E2E_SHEETS_WRITES_PER_MINUTE ?? 0);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
class LoadSheet implements OrderSheetLog {
  readonly tabs: Record<SheetTab, (string | number)[][]> = {
    orders: [],
    deliveries: [],
    pending: [],
    users: [],
    live: [],
  };
  writes = 0;
  rateLimited = 0;
  private window = { start: Date.now(), count: 0 };
  private async write() {
    await wait(slowMs);
    if (!sheetWritesPerMinute) return;
    if (Date.now() - this.window.start >= 60_000) this.window = { start: Date.now(), count: 0 };
    if (++this.window.count > sheetWritesPerMinute) {
      this.rateLimited += 1;
      throw new SheetsError('Google Sheets no aceptó la fila', 429);
    }
  }
  async appendRow(tab: SheetTab, values: readonly (string | number)[]) {
    await this.write();
    this.writes += 1;
    this.tabs[tab].push([...values]);
  }
  async upsertRow(tab: SheetTab, values: readonly (string | number)[]) {
    await this.write();
    this.writes += 1;
    const rows = this.tabs[tab];
    const index = rows.findIndex((row) => row[0] === values[0]);
    if (index < 0) rows.push([...values]);
    else rows[index] = [...values];
  }
}
class SlowMailer implements Mailer {
  readonly channel = 'email' as const;
  sent = 0;
  async send(message: MailMessage) {
    await wait(slowMs);
    this.sent += message.to.length;
  }
}
const loadSheet = slowMs || sheetWritesPerMinute ? new LoadSheet() : undefined;
const slowMailer = slowMs ? new SlowMailer() : undefined;
/** Correo simulado: guarda lo enviado (los enlaces de activar y restablecer la cuenta). */
class CaptureMailer implements Mailer {
  readonly channel = 'email' as const;
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage) {
    this.sent.push(message);
  }
}
const captureMailer = slowMailer ? undefined : new CaptureMailer();
await database.db.insert(products).values(EXAMPLE_FREEFIRE_PRODUCTS);
const [operator] = await database.db
  .insert(users)
  .values({
    googleSub: 'e2e-operator',
    email: 'operador@example.com',
    emailVerified: true,
    role: 'admin',
  })
  .returning();
if (!operator) throw new Error('sin operador');

const gateway = new FakePaymentGateway(`${BASE}/__e2e__/mercadopago`);
// Facebook simulado: la "página del proveedor" es /__e2e__/oauth/:provider.
const social = {
  facebook: new FakeSocialClient('facebook', `${BASE}/__e2e__/oauth/facebook`),
};
const config = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: process.env.E2E_LOG_LEVEL ?? 'warn',
  PORT: String(PORT),
  PUBLIC_BASE_URL: BASE,
  SERVE_WEB: 'true',
  WEB_DIST_DIR: 'dist/web',
  CHECKOUT_ENABLED: 'true',
  // Carga: la espera de producción (300 ms) en vez de la de pruebas (30 s).
  NOTIFY_INLINE_WAIT_MS: process.env.E2E_NOTIFY_INLINE_WAIT_MS,
  // Por defecto, la configuración de las suites. `npm run compra:cliente` las cambia por las de
  // producción (E2E_*) para recorrer la compra como un cliente.
  PROMO_SCHEDULE: process.env.E2E_PROMO_SCHEDULE ?? 'always',
  SELL_ONLY_WITH_STOCK: process.env.E2E_SELL_ONLY_WITH_STOCK ?? 'false',
  // Las pruebas de la verificación por el equipo; el modo del cliente se activa por prueba.
  PLAYER_VERIFICATION: process.env.E2E_PLAYER_VERIFICATION ?? 'operator',
  PAYMENTS_ENABLED: 'true',
  MP_MODE: 'sandbox',
  // Todas las pruebas salen de 127.0.0.1: el límite global por IP se mide en tests/integration.
  RATE_LIMIT_GLOBAL_PER_MINUTE: '100000',
  // Como en producción detrás del proxy de Vercel/Render: un salto de confianza. Las pruebas de
  // manipulación (tampering.spec.ts) se presentan con su propia IP para no consumir los límites
  // por IP del resto de pruebas.
  TRUST_PROXY: '1',
  MP_ACCESS_TOKEN: 'TEST-e2e-sin-uso',
  MP_WEBHOOK_SECRET: 'secreto-e2e-sin-uso',
  JOBS_ENABLED: 'false',
  SUPPORT_EMAIL: 'soporte@example.com',
  LEGAL_NAME: 'Tienda de Pruebas',
  // WebAuthn no acepta una IP como dominio: las llaves de acceso se prueban en localhost.
  PASSKEY_RP_ID: 'localhost',
  PASSKEY_ORIGIN: `http://localhost:${PORT}`,
  // Credenciales ficticias SOLO para habilitar la allowlist en pruebas; no hay cliente Google.
  GOOGLE_CLIENT_ID: 'e2e-sin-uso.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'e2e-sin-uso-secreto',
  ADMIN_EMAILS: 'operador@example.com',
  // Frase de activación del dueño (solo pruebas): crear su contraseña y su primera huella.
  ADMIN_SETUP_CODE: 'frase-de-activacion-e2e-del-dueno',
  ADMIN_PATH,
});
/** WhatsApp del dueño simulado (CallMeBot): guarda los textos, nada sale a la red. */
const ownerWhatsApp = new RecordingOwnerWhatsApp();
const { app, deps } = await buildAppWithDeps({
  config,
  database,
  db: database.db,
  ownerWhatsApp,
  paymentGateway: gateway,
  // Doble del proveedor: UID 9… encontrado, 8… inexistente, otro → caído (flujo manual).
  playerVerifier: new FakePlayerVerifier(),
  socialClients: social,
  orderSheet: loadSheet,
  mailer: slowMailer ?? captureMailer,
});
if (!deps) throw new Error('sin dependencias');

/** Correos de cuenta que «recibió» una dirección (solo asunto y texto, el más reciente al final). */
app.get('/__e2e__/mails', async (request) => {
  const { to } = request.query as { to?: string };
  const sent = captureMailer?.sent ?? [];
  return {
    mails: sent
      .filter((m) => !to || m.to.includes(to))
      .map((m) => ({ subject: m.subject, text: m.text })),
  };
});

/** Textos que recibió el WhatsApp simulado del dueño (el más reciente al final). */
app.get('/__e2e__/owner-whatsapp', async () => ({ sent: ownerWhatsApp.sent }));

/** Una pasada de la tarea programada que reenvía la cola de avisos (solo carga). */
app.post('/__e2e__/run-notifications', async () => {
  void deliverNotifications(deps, { limit: 50 });
  return { started: true };
});

/** Estado de la hoja simulada y de la cola de avisos (solo carga). */
app.get('/__e2e__/sheet-stats', async () => {
  const queue = await database.db
    .select({
      channel: notifications.channel,
      status: notifications.status,
      n: sql<number>`count(*)::int`,
    })
    .from(notifications)
    .groupBy(notifications.channel, notifications.status);
  const [paid] = await database.db
    .select({ n: sql<number>`count(*)::int` })
    .from(orders)
    .where(sql`${orders.receiptNumber} is not null`);
  const ids = (loadSheet?.tabs.orders ?? []).map((row) => row[9]);
  return {
    writes: loadSheet?.writes ?? 0,
    rateLimited: loadSheet?.rateLimited ?? 0,
    pedidosRows: ids.length,
    pedidosDuplicated: ids.length - new Set(ids).size,
    entregasRows: loadSheet?.tabs.deliveries.length ?? 0,
    paidOrders: paid?.n ?? 0,
    mails: slowMailer?.sent ?? 0,
    queue,
  };
});

async function orderIdByRef(ref: string): Promise<string> {
  const [row] = await database.db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.publicRef, ref));
  if (!row) throw new Error('orden no encontrada');
  return row.id;
}

/** Página que hace de checkout de Mercado Pago: aprueba el pago, envía el webhook y vuelve. */
/** El "proveedor" autoriza a un usuario fijo por red y vuelve al callback real de la tienda. */
app.get('/__e2e__/oauth/:provider', async (request, reply) => {
  const { provider } = request.params as { provider: 'facebook' };
  const { state, redirect_uri: redirectUri } = request.query as Record<string, string>;
  const client = social[provider];
  if (!client || !state || !redirectUri?.startsWith(BASE))
    return reply.code(400).send('petición inválida');
  const code = client.issueCode({
    subject: '10224678912345',
    email: undefined,
    name: 'Gamer Facebook',
  });
  const back = new URL(redirectUri);
  back.searchParams.set('code', code);
  back.searchParams.set('state', state);
  return reply.redirect(back.toString());
});

let paymentSeq = 0;
app.get('/__e2e__/mercadopago', async (request, reply) => {
  const { pref_id: preferenceId, status } = request.query as { pref_id?: string; status?: string };
  const preference = preferenceId ? gateway.findPreference(preferenceId) : undefined;
  if (!preference) return reply.code(404).send('preferencia desconocida');
  // Único aunque lleguen varios pagos en el mismo milisegundo (Date.now() se repetía bajo carga
  // y un pago pisaba a otro en el doble).
  const paymentId = `${Date.now()}${String(++paymentSeq).padStart(6, '0')}`;
  gateway.setPayment({
    id: paymentId,
    externalReference: preference.input.orderRef,
    amount: preference.input.totalCop,
    status: status ?? 'approved',
  });
  await app.inject({
    method: 'POST',
    url: `/api/webhooks/mercadopago?data.id=${paymentId}&type=payment`,
    headers: { 'x-signature': 'firma-valida', 'x-request-id': `e2e-${paymentId}` },
    payload: { type: 'payment', data: { id: paymentId } },
  });
  return reply.redirect(preference.input.returnUrl);
});

app.post('/__e2e__/verify', async (request) => {
  const { ref, nickname, region } = request.body as {
    ref: string;
    nickname: string;
    region: string;
  };
  await verifyPlayer(
    deps,
    await orderIdByRef(ref),
    { result: 'VERIFIED', nickname, region },
    { type: 'admin', userId: operator.id },
  );
  return { ok: true };
});

app.post('/__e2e__/deliver', async (request) => {
  const { ref } = request.body as { ref: string };
  const id = await orderIdByRef(ref);
  const actor = { type: 'admin' as const, userId: operator.id };
  for (const action of [{ action: 'claim' as const }, { action: 'start' as const }]) {
    await fulfillmentAction(deps, id, action, actor);
  }
  await fulfillmentAction(deps, id, { action: 'deliver', evidence: 'Entrega e2e' }, actor);
  return { ok: true };
});

/**
 * El dueño publica u oculta todas las reseñas (como los botones del panel). Las pruebas las
 * ocultan al terminar para que la captura visual siga mostrando la tienda sin reseñas.
 */
app.post('/__e2e__/moderate-reviews', async (request) => {
  const { action } = request.body as { action: 'publish' | 'hide' };
  const all = await listReviewsForAdmin(deps, {});
  for (const review of all) {
    await moderateReview(deps, review.id, { action }, { type: 'admin', userId: operator.id });
  }
  return { moderated: all.length };
});

/**
 * Enciende o apaga Nequi por transferencia (datos ficticios). Apagado por defecto: así el resto de
 * pruebas y las capturas siguen viendo la tienda en «modo prueba» de Mercado Pago.
 */
app.post('/__e2e__/nequi', async (request) => {
  const { enabled } = request.body as { enabled: boolean };
  config.nequi.manual = enabled
    ? {
        phone: '3001234567',
        brebKey: '@tiendapruebas',
        holder: 'Tienda de Pruebas',
        reviewHours: 24,
      }
    : undefined;
  return { ok: true };
});

/** El dueño confirma la transferencia Nequi del pedido (como el botón del panel). */
app.post('/__e2e__/confirm-nequi', async (request) => {
  const { ref } = request.body as { ref: string };
  const id = await orderIdByRef(ref);
  const [row] = await database.db
    .select({ total: orders.totalCop })
    .from(orders)
    .where(eq(orders.id, id));
  await confirmNequiTransfer(
    deps,
    id,
    { nequiReference: `ME2E${Date.now()}`, amountCop: row?.total ?? 0 },
    { type: 'admin', userId: operator.id },
  );
  return { ok: true };
});

/** Cambia el modo de verificación del jugador (los workers de Playwright van de uno en uno). */
app.post('/__e2e__/player-verification', async (request) => {
  const { mode } = request.body as { mode: 'customer' | 'operator' };
  config.orders.playerVerification = mode;
  return { ok: true };
});

/**
 * Los interruptores que cambian las pruebas (Nequi, modo de verificación, entrega con PIN), como
 * al arrancar. preparePage los restaura antes de cada prueba: si una prueba agota su tiempo antes
 * de restaurarlos en su `finally` (Firefox en CI), las siguientes no heredan su modo ni fallan en
 * cascada por eso.
 */
const startup = {
  nequi: config.nequi.manual,
  playerVerification: config.orders.playerVerification,
  pinAutoDelivery: config.orders.pinAutoDelivery,
};
app.post('/__e2e__/reset', async () => {
  config.nequi.manual = startup.nequi;
  config.orders.playerVerification = startup.playerVerification;
  config.orders.pinAutoDelivery = startup.pinAutoDelivery;
  return { ok: true };
});

/** Entrega automática con PIN del inventario (y carga de PIN de prueba para un paquete). */
app.post('/__e2e__/pin-auto', async (request) => {
  const { on, sku, codes } = request.body as { on: boolean; sku?: string; codes?: string[] };
  config.orders.pinAutoDelivery = on;
  if (sku && codes?.length) {
    const [product] = await database.db.select().from(products).where(eq(products.sku, sku));
    if (!product) throw new Error('paquete inexistente');
    await addInventory(deps, addInventorySchema.parse({ productId: product.id, codes }), {
      type: 'admin',
      userId: operator.id,
    });
  }
  return { ok: true };
});

/** Sesión de administración ya verificada con MFA (simula Google + TOTP). */
app.post('/__e2e__/admin-session', async () => {
  const token = randomToken();
  await database.db.insert(sessions).values({
    tokenHash: sha256(token),
    userId: operator.id,
    isAdmin: true,
    mfaVerifiedAt: new Date(),
    expiresAt: new Date(Date.now() + 3_600_000),
  });
  await database.db
    .update(users)
    .set({ mfaEnabledAt: new Date() })
    .where(eq(users.id, operator.id));
  return { token };
});

// Diagnóstico: peticiones que el servidor tarda más de 10 s en responder (nunca deberían).
const inFlight = new Map<string, { url: string; method: string; started: number }>();
app.addHook('onRequest', async (request) => {
  inFlight.set(request.id, { url: request.url, method: request.method, started: Date.now() });
});
app.addHook('onResponse', async (request) => {
  inFlight.delete(request.id);
});
setInterval(() => {
  const now = Date.now();
  for (const [id, r] of inFlight) {
    if (now - r.started > 10_000) {
      console.warn(
        `[e2e-server] ${r.method} ${r.url} sin responder hace ${Math.round((now - r.started) / 1000)} s (${id})`,
      );
    }
  }
}, 10_000).unref();

await app.listen({ host: '127.0.0.1', port: PORT });
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app
      .close()
      .then(() => database.close())
      .then(() => process.exit(0));
  });
}
