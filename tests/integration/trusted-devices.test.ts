import { and, eq, isNull } from 'drizzle-orm';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminTrustedDevices, auditEvents } from '../../src/server/db/schema.js';
import { totp } from '../../src/server/lib/totp.js';
import {
  ADMIN_EMAIL,
  createHarness,
  CSRF,
  resetDatabase,
  testDatabaseUrl,
  type Harness,
} from '../support/integration.js';

/**
 * Equipo de confianza del panel (pedido del dueño, 2026-11-30: «no quiero que me pidas huella o
 * un código demasiado complejo»): el código de la app se pide UNA vez por equipo; después ese
 * equipo entra con la contraseña durante 30 días. La contraseña sigue siendo obligatoria y el
 * equipo solo se recuerda tras un código válido. Datos ficticios.
 */
const CODE = 'frase-de-activacion-de-prueba-equipos';
const PASSWORD = 'Contraseña-larga-de-prueba-2026';
const NEW_PASSWORD = 'Otra-contraseña-larga-de-prueba-27';
let h: Harness;
let ip = 0;
let secret = '';
/** Cookie del equipo de confianza que recibió el navegador del dueño. */
let trusted: Record<string, string> = {};

beforeAll(async () => {
  await resetDatabase(testDatabaseUrl());
  h = await createHarness({ ADMIN_SETUP_CODE: CODE });
});
afterAll(async () => {
  await h?.close();
});

const inject = (options: InjectOptions) =>
  h.app.inject({ remoteAddress: `10.77.${Math.floor(++ip / 200)}.${(ip % 200) + 1}`, ...options });
const post = (url: string, payload: unknown, cookies?: Record<string, string>) =>
  inject({ method: 'POST', url, headers: CSRF, payload: payload as object, cookies });
const cookieOf = (res: LightMyRequestResponse, name: string) =>
  res.cookies.find((c) => c.name === name && c.value);
const session = (res: LightMyRequestResponse): Record<string, string> => {
  const cookie = cookieOf(res, 'tgs_session');
  return cookie ? { tgs_session: cookie.value } : {};
};
const me = async (cookies: Record<string, string>) =>
  (await inject({ method: 'GET', url: '/api/auth/me', cookies })).json<{
    admin: { mfaEnabled: boolean; mfaVerified: boolean; trustedDevices: number } | null;
  }>();
const orders = (cookies: Record<string, string>) =>
  inject({ method: 'GET', url: '/api/admin/orders', cookies });
const login = (password: string, cookies: Record<string, string> = {}) =>
  post('/api/auth/admin/password/login', { email: ADMIN_EMAIL, password }, cookies);
/** Código de la app en un paso de 30 s nuevo (cada código sirve una sola vez). */
const nextCode = () => {
  h.clock.now = new Date(h.clock.now.getTime() + 31_000);
  return totp(secret, h.clock.now.getTime());
};

describe('equipo de confianza del panel', () => {
  it('al activar el código, este equipo queda de confianza 30 días (cookie HttpOnly)', async () => {
    const setup = await post('/api/auth/admin/password/setup', { code: CODE, password: PASSWORD });
    expect(setup.statusCode, setup.body).toBe(200);
    const pending = session(setup);
    const start = await post('/api/admin/mfa/setup', {}, pending);
    secret = start.json<{ secret: string }>().secret;
    const enabled = await post('/api/admin/mfa/enable', { code: nextCode() }, pending);
    expect(enabled.statusCode, enabled.body).toBe(200);
    const cookie = cookieOf(enabled, 'tgs_trusted');
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    expect(cookie?.maxAge).toBe(30 * 24 * 60 * 60);
    trusted = { tgs_trusted: cookie?.value ?? '' };
    // En la base solo está el hash del token, nunca el token.
    const [device] = await h.database.db.select().from(adminTrustedDevices);
    expect(device?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(device?.tokenHash).not.toBe(cookie?.value);
  });

  it('en el equipo de confianza basta la contraseña: entra al panel sin código', async () => {
    const res = await login(PASSWORD, trusted);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ ok: true, trusted: true });
    const cookies = session(res);
    expect((await me(cookies)).admin).toEqual({
      mfaEnabled: true,
      mfaVerified: true,
      trustedDevices: 1,
    });
    expect((await orders(cookies)).statusCode).toBe(200);
    const [used] = await h.database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, 'admin.trusted_device_login'));
    expect(used).toBeDefined();
  });

  it('la contraseña sigue siendo obligatoria, y otro equipo pide el código', async () => {
    expect((await login('no-es-la-contraseña', trusted)).statusCode).toBe(401);
    const other = await login(PASSWORD);
    expect(other.json()).toEqual({ ok: true, trusted: false });
    expect((await orders(session(other))).statusCode).toBe(403);
    // Un token inventado tampoco sirve.
    const forged = await login(PASSWORD, { tgs_trusted: 'token-inventado-por-alguien' });
    expect(forged.json()).toEqual({ ok: true, trusted: false });
  });

  it('con «no recordar» el código no deja el equipo de confianza', async () => {
    const res = await login(PASSWORD);
    const verified = await post(
      '/api/admin/mfa/verify',
      { code: nextCode(), remember: false },
      session(res),
    );
    expect(verified.statusCode, verified.body).toBe(200);
    expect(cookieOf(verified, 'tgs_trusted')).toBeUndefined();
    expect((await orders(session(verified))).statusCode).toBe(200);
  });

  it('a los 30 días el equipo vuelve a pedir el código una vez', async () => {
    const saved = h.clock.now;
    h.clock.now = new Date(saved.getTime() + 31 * 24 * 60 * 60 * 1000);
    try {
      const res = await login(PASSWORD, trusted);
      expect(res.json()).toEqual({ ok: true, trusted: false });
    } finally {
      h.clock.now = saved;
    }
  });

  it('«Olvidar equipos de confianza» y cambiar la contraseña revocan todos los equipos', async () => {
    // Olvidar: desde una sesión completa del panel.
    const full = await login(PASSWORD, trusted);
    const forget = await post('/api/admin/trusted-devices/forget', {}, session(full));
    expect(forget.json()).toEqual({ ok: true, forgotten: 1 });
    expect((await login(PASSWORD, trusted)).json()).toEqual({ ok: true, trusted: false });

    // Nuevo equipo de confianza con el código; luego cambio de contraseña.
    const res = await login(PASSWORD);
    const verified = await post('/api/admin/mfa/verify', { code: nextCode() }, session(res));
    const again = { tgs_trusted: cookieOf(verified, 'tgs_trusted')?.value ?? '' };
    expect((await login(PASSWORD, again)).json()).toEqual({ ok: true, trusted: true });
    const changed = await post(
      '/api/admin/password',
      { current: PASSWORD, password: NEW_PASSWORD },
      session(verified),
    );
    expect(changed.statusCode, changed.body).toBe(200);
    expect((await login(NEW_PASSWORD, again)).json()).toEqual({ ok: true, trusted: false });
    const active = await h.database.db
      .select()
      .from(adminTrustedDevices)
      .where(and(isNull(adminTrustedDevices.revokedAt)));
    expect(active).toEqual([]);
  });

  it('una sesión de la tienda nunca usa el equipo de confianza para abrir el panel', async () => {
    const res = await inject({ method: 'GET', url: '/api/admin/orders', cookies: trusted });
    expect(res.statusCode).toBe(404);
  });
});
