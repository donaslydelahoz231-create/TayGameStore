import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createHarness,
  resetDatabase,
  sessionFor,
  testDatabaseUrl,
  type Harness,
} from '../support/integration.js';

/**
 * Garantías de propiedad: solo el dueño administra y nadie puede desviar el dinero desde la
 * plataforma. Las credenciales de Mercado Pago y la lista de administradores viven SOLO en
 * variables de entorno del servidor; ninguna ruta las lee ni las cambia.
 */
let h: Harness;

beforeAll(async () => {
  await resetDatabase(testDatabaseUrl());
  h = await createHarness();
});
afterAll(async () => {
  await h?.close();
});

/** Rutas de administración aprobadas. Añadir una exige revisarla y actualizar esta lista. */
const APPROVED_ADMIN_ROUTES = [
  'DELETE /api/admin/blocklist/:id',
  // Perfiles de clientes (pedido del dueño, 2026-12-01): ver todos (también los privados) y
  // quitar una foto ofensiva. Sin correos ni nombres reales.
  'DELETE /api/admin/profiles/:id/avatar',
  'GET /api/admin/alerts',
  'GET /api/admin/audit',
  'GET /api/admin/blocklist',
  // Excel de inventario y facturas: solo lectura, sin datos personales ni PIN (pedido del dueño
  // el 2026-10-14).
  'GET /api/admin/export/inventario.xlsx',
  // Integridad: solo lectura (cadena de sellos, último comprobante, huella del catálogo).
  'GET /api/admin/integrity',
  // Inventario de PIN de recargas (aprobado por el dueño el 2026-10-06).
  'GET /api/admin/inventory',
  // Rentabilidad por paquete: solo lectura (costo máximo, piso, ganancia).
  'GET /api/admin/margins',
  'GET /api/admin/orders',
  'GET /api/admin/orders/:id',
  'GET /api/admin/products',
  'GET /api/admin/profiles',
  'GET /api/admin/profiles/:id/avatar',
  // Reseñas de clientes: listar y publicar u ocultar (no edita el texto ni toca dinero).
  'GET /api/admin/reviews',
  'POST /api/admin/blocklist',
  'POST /api/admin/inventory',
  'POST /api/admin/inventory/:id',
  'POST /api/admin/mfa/enable',
  'POST /api/admin/mfa/setup',
  'POST /api/admin/mfa/verify',
  'POST /api/admin/orders/:id/fulfillment',
  // Nequi por transferencia (pedido del dueño, 2026-10-19): confirmar lo que el dueño ve en su app
  // Nequi, rechazar un aviso o registrar una devolución. Ninguna cambia la cuenta que recibe.
  'POST /api/admin/orders/:id/nequi/confirm',
  'POST /api/admin/orders/:id/nequi/refund',
  'POST /api/admin/orders/:id/nequi/reject',
  // Notas internas del dueño (misión de pedidos manuales, 2026-10-18): solo agregan historial.
  'POST /api/admin/orders/:id/note',
  'POST /api/admin/orders/:id/reconcile',
  'POST /api/admin/orders/:id/review',
  'POST /api/admin/orders/:id/verification',
  // Cambiar la contraseña del dueño (exige la contraseña actual y sesión verificada).
  'POST /api/admin/password',
  'POST /api/admin/products',
  // Verificar un comprobante (solo lectura: recalcula el código, no cambia nada).
  'POST /api/admin/receipts/verify',
  'POST /api/admin/reviews/:id',
  // Baja la propia sesión a cliente ("Ver tienda como cliente"); nunca sube privilegios.
  'POST /api/admin/sesion/cliente',
  // «Olvidar equipos de confianza»: solo revoca (todos vuelven a pedir el código una vez).
  'POST /api/admin/trusted-devices/forget',
  'PUT /api/admin/products/:id',
];

function adminRoutes(): string[] {
  return [...new Set(h.routes.filter((r) => r.includes(' /api/admin')))].sort();
}

describe('solo el propietario administra; el dinero no se puede desviar', () => {
  it('las rutas de administración son exactamente las aprobadas', () => {
    expect(adminRoutes()).toEqual(APPROVED_ADMIN_ROUTES);
  });

  it('ninguna ruta expone ni modifica credenciales, cuentas de cobro o administradores', () => {
    const tree = h.routes.join('\n').toLowerCase();
    for (const word of [
      'credential',
      'token',
      'secret',
      'payout',
      'withdraw',
      'retiro',
      'bank',
      'account',
      'cuenta',
      'phone',
      'celular',
      'admins',
      'users',
      'roles',
      'config/',
    ]) {
      expect(tree, word).not.toContain(word);
    }
    // Nequi solo tiene estas rutas: elegirlo, avisar una transferencia, y que el dueño confirme,
    // rechace o registre una devolución. La cuenta Nequi que recibe el dinero solo se configura
    // en el hosting (NEQUI_MANUAL_PHONE): ninguna ruta la lee aparte ni la cambia.
    expect([...new Set(h.routes.filter((r) => r.toLowerCase().includes('nequi')))].sort()).toEqual([
      'POST /api/admin/orders/:id/nequi/confirm',
      'POST /api/admin/orders/:id/nequi/refund',
      'POST /api/admin/orders/:id/nequi/reject',
      'POST /api/orders/:ref/nequi',
      'POST /api/orders/:ref/nequi/report',
    ]);
  });

  it('las respuestas públicas nunca incluyen las credenciales de Mercado Pago', async () => {
    const config = await h.app.inject({ method: 'GET', url: '/api/config' });
    const mp = h.deps.config.mercadoPago;
    expect(config.body).not.toContain(mp?.accessToken ?? 'sin-token');
    expect(config.body).not.toContain(mp?.webhookSecret ?? 'sin-secreto');
  });

  it('un usuario con sesión normal, aunque su correo esté en la lista, no es administrador', async () => {
    const { cookie } = await sessionFor(h, { email: 'admin@example.com', admin: false });
    const res = await h.app.inject({ method: 'GET', url: '/api/admin/orders', cookies: cookie });
    // Para quien no es administrador el panel no existe (404).
    expect(res.statusCode).toBe(404);
  });
});
