import { and, eq } from 'drizzle-orm';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accountTokens, users } from '../../src/server/db/schema.js';
import {
  ADMIN_EMAIL,
  createHarness,
  CSRF,
  resetDatabase,
  testDatabaseUrl,
  type Harness,
} from '../support/integration.js';

/**
 * Cuentas de cliente con correo (o usuario) y contraseña (pedido del dueño, 2026-12-01: «no
 * quiero que esté vulnerable para fines maliciosos»). Cada prueba ataca una defensa: enumeración,
 * fuerza bruta, enlaces reutilizados o vencidos, correo ajeno, spam y paso al panel. Datos ficticios.
 */
const PASSWORD = 'Frase-larga-de-prueba-27';
const NEW_PASSWORD = 'Otra-frase-larga-de-prueba-28';
let h: Harness;
let ip = 0;

beforeAll(async () => {
  await resetDatabase(testDatabaseUrl());
  h = await createHarness();
});
afterAll(async () => {
  await h?.close();
});

const inject = (options: InjectOptions) =>
  h.app.inject({ remoteAddress: `10.66.${Math.floor(++ip / 200)}.${(ip % 200) + 1}`, ...options });
const post = (url: string, payload: unknown, cookies?: Record<string, string>) =>
  inject({ method: 'POST', url, headers: CSRF, payload: payload as object, cookies });
const session = (res: LightMyRequestResponse): Record<string, string> => {
  const cookie = res.cookies.find((c) => c.name === 'tgs_session' && c.value);
  return cookie ? { tgs_session: cookie.value } : {};
};
const me = async (cookies: Record<string, string>) =>
  (await inject({ method: 'GET', url: '/api/auth/me', cookies })).json<{
    authenticated: boolean;
    user?: { email: string | null };
    admin: unknown;
  }>();
const register = (email: string, password = PASSWORD, name = 'Cliente Ficticio') =>
  post('/api/auth/password/register', { name, email, password, acceptTerms: true });
const login = (identifier: string, password = PASSWORD) =>
  post('/api/auth/password/login', { identifier, password });
const mailsTo = (email: string) => h.mailer.sent.filter((m) => m.to.includes(email));
const lastLink = (email: string, kind: 'verificar' | 'restablecer') => {
  const text = mailsTo(email).at(-1)?.text ?? '';
  return new RegExp(`#${kind}=([A-Za-z0-9_-]+)`).exec(text)?.[1] ?? '';
};
const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; message: string } }>().error;

describe('cuentas de cliente con correo y contraseña', () => {
  it('la tienda anuncia el acceso con contraseña solo si hay correo configurado', async () => {
    const config = (await inject({ method: 'GET', url: '/api/config' })).json<{
      auth: Record<string, boolean>;
    }>();
    expect(config.auth.password).toBe(true);
    const local = await createHarness({}, { mailer: false });
    try {
      const off = (await local.app.inject({ method: 'GET', url: '/api/config' })).json<{
        auth: Record<string, boolean>;
      }>();
      expect(off.auth.password).toBe(false);
      const res = await local.app.inject({
        method: 'POST',
        url: '/api/auth/password/login',
        headers: CSRF,
        payload: { identifier: 'nadie@example.com', password: PASSWORD },
      });
      expect(res.statusCode).toBe(503);
    } finally {
      await local.close();
    }
  });

  it('registro: la cuenta no entra hasta abrir el enlace del correo; luego sí, y sin panel', async () => {
    const email = 'nuevo@example.com';
    const res = await register(email.toUpperCase());
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    const [account] = await h.database.db.select().from(users).where(eq(users.email, email));
    expect(account).toMatchObject({ role: 'customer', emailVerified: false });
    // Contraseña solo con scrypt y sal, nunca en claro.
    expect(account?.passwordHash).toMatch(/^scrypt\$65536\$8\$2\$/);
    expect(account?.passwordHash).not.toContain(PASSWORD);

    const early = await login(email);
    expect(early.statusCode).toBe(403);
    expect(errorOf(early).message).toContain('Activa tu cuenta');

    const token = lastLink(email, 'verificar');
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    // En la base solo está el hash del token.
    const tokens = await h.database.db.select().from(accountTokens);
    expect(tokens.some((t) => t.tokenHash === token)).toBe(false);

    const verified = await post('/api/auth/password/verify', { token });
    expect(verified.statusCode, verified.body).toBe(200);
    expect(await me(session(verified))).toMatchObject({
      authenticated: true,
      user: { email },
      admin: null,
    });
    // El enlace sirve una sola vez.
    expect((await post('/api/auth/password/verify', { token })).statusCode).toBe(400);

    const ok = await login(` ${email.toUpperCase()} `);
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await me(session(ok))).authenticated).toBe(true);
    const panel = await inject({ method: 'GET', url: '/api/admin/orders', cookies: session(ok) });
    expect(panel.statusCode).toBe(404);
  });

  it('también entra con su nombre de usuario de la tienda', async () => {
    const ok = await login('nuevo@example.com');
    const profile = await post('/api/profile', {}, session(ok));
    const handle = profile.json<{ profile: { handle: string } }>().profile.handle;
    const byHandle = await login(handle.toUpperCase());
    expect(byHandle.statusCode, byHandle.body).toBe(200);
    expect((await me(session(byHandle))).user?.email).toBe('nuevo@example.com');
  });

  it('sin enumeración: mismo mensaje con contraseña mala o cuenta inexistente', async () => {
    const wrong = await login('nuevo@example.com', 'no-es-la-contraseña');
    const stranger = await login('nadie@example.com', 'no-es-la-contraseña');
    expect(wrong.statusCode).toBe(401);
    expect(stranger.statusCode).toBe(401);
    expect(errorOf(wrong).message).toBe(errorOf(stranger).message);
    // Registrarse con un correo que ya tiene cuenta responde igual; el aviso va solo al correo.
    const before = mailsTo('nuevo@example.com').length;
    const again = await register('nuevo@example.com', 'Intento-de-otro-27x');
    expect(again.json()).toEqual({ ok: true });
    expect(mailsTo('nuevo@example.com').length).toBe(before + 1);
    expect(mailsTo('nuevo@example.com').at(-1)?.subject).toBe(
      'Ya tienes una cuenta en TayGameStore',
    );
    // La contraseña de la cuenta no cambió.
    expect((await login('nuevo@example.com')).statusCode).toBe(200);
    // «¿Olvidaste tu contraseña?» con un correo sin cuenta: misma respuesta y ningún correo.
    const forgot = await post('/api/auth/password/forgot', { email: 'nadie@example.com' });
    expect(forgot.json()).toEqual({ ok: true });
    expect(mailsTo('nadie@example.com')).toEqual([]);
  });

  it('fuerza bruta: 5 fallos bloquean la cuenta 15 minutos, aunque luego acierte', async () => {
    await register('bloqueo@example.com');
    await post('/api/auth/password/verify', {
      token: lastLink('bloqueo@example.com', 'verificar'),
    });
    for (let i = 0; i < 5; i += 1) await login('bloqueo@example.com', `mala-${i}-xxxxxx`);
    const locked = await login('bloqueo@example.com');
    expect(locked.statusCode).toBe(429);
    expect(errorOf(locked).code).toBe('RATE_LIMITED');
  });

  it('restablecer: enlace de un solo uso, cierra todas las sesiones y avisa por correo', async () => {
    const email = 'nuevo@example.com';
    const opened = session(await login(email));
    expect((await me(opened)).authenticated).toBe(true);

    expect((await post('/api/auth/password/forgot', { email })).json()).toEqual({ ok: true });
    const token = lastLink(email, 'restablecer');
    expect(token).not.toBe('');
    const weak = await post('/api/auth/password/reset', { token, password: '1234567890' });
    expect(weak.statusCode).toBe(400);
    const reset = await post('/api/auth/password/reset', { token, password: NEW_PASSWORD });
    expect(reset.statusCode, reset.body).toBe(200);
    expect((await me(session(reset))).authenticated).toBe(true);
    // La sesión abierta antes del cambio se cerró.
    expect((await me(opened)).authenticated).toBe(false);
    expect(mailsTo(email).at(-1)?.subject).toBe('Cambiaste la contraseña de TayGameStore');
    // El enlace no se reutiliza, la contraseña vieja ya no sirve y la nueva sí.
    expect((await post('/api/auth/password/reset', { token, password: PASSWORD })).statusCode).toBe(
      400,
    );
    expect((await login(email)).statusCode).toBe(401);
    expect((await login(email, NEW_PASSWORD)).statusCode).toBe(200);
  });

  it('el enlace de restablecer vence a los 30 minutos', async () => {
    const email = 'bloqueo@example.com';
    await post('/api/auth/password/forgot', { email });
    const token = lastLink(email, 'restablecer');
    const saved = h.clock.now;
    h.clock.now = new Date(saved.getTime() + 31 * 60_000);
    try {
      const late = await post('/api/auth/password/reset', { token, password: NEW_PASSWORD });
      expect(late.statusCode).toBe(400);
    } finally {
      h.clock.now = saved;
    }
  });

  it('antispam: como máximo 3 correos por hora a la misma dirección', async () => {
    const email = 'spam@example.com';
    for (let i = 0; i < 6; i += 1) {
      expect((await register(email)).json()).toEqual({ ok: true });
    }
    expect(mailsTo(email)).toHaveLength(3);
  });

  it('un correo ajeno no queda tomado: quien prueba ser el dueño del correo recupera la cuenta', async () => {
    const email = 'victima@example.com';
    // Alguien registra el correo de otra persona (no puede abrir su correo).
    await register(email, 'Contraseña-del-atacante-1');
    // La dueña real se registra después: su contraseña reemplaza la del registro sin activar.
    await register(email, PASSWORD, 'Dueña Real');
    const token = lastLink(email, 'verificar');
    expect((await post('/api/auth/password/verify', { token })).statusCode).toBe(200);
    expect((await login(email, 'Contraseña-del-atacante-1')).statusCode).toBe(401);
    expect((await login(email)).statusCode).toBe(200);
  });

  it('un correo con cuenta de Google no crea otra cuenta: se avisa por correo', async () => {
    const email = 'con-google@example.com';
    await h.database.db
      .insert(users)
      .values({ googleSub: 'g-cliente-1', email, emailVerified: true, role: 'customer' });
    expect((await register(email)).json()).toEqual({ ok: true });
    expect(mailsTo(email).at(-1)?.text).toContain('Google o Facebook');
    const accounts = await h.database.db.select().from(users).where(eq(users.email, email));
    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.passwordHash).toBeNull();
    await post('/api/auth/password/forgot', { email });
    expect(mailsTo(email).at(-1)?.text).toContain('no usa contraseña');
  });

  it('el correo del panel puede tener cuenta de cliente, pero nunca abre el panel', async () => {
    await register(ADMIN_EMAIL);
    await post('/api/auth/password/verify', { token: lastLink(ADMIN_EMAIL, 'verificar') });
    const ok = await login(ADMIN_EMAIL);
    expect(ok.statusCode).toBe(200);
    expect((await me(session(ok))).admin).toBeNull();
    const panel = await inject({ method: 'GET', url: '/api/admin/orders', cookies: session(ok) });
    expect(panel.statusCode).toBe(404);
    const [admin] = await h.database.db
      .select()
      .from(users)
      .where(and(eq(users.email, ADMIN_EMAIL), eq(users.role, 'admin')));
    expect(admin?.passwordHash ?? null).not.toBe(
      (
        await h.database.db
          .select()
          .from(users)
          .where(and(eq(users.email, ADMIN_EMAIL), eq(users.role, 'customer')))
      )[0]?.passwordHash,
    );
  });

  it('valida la contraseña: corta o demasiado común se rechaza', async () => {
    expect((await register('debil@example.com', 'corta')).statusCode).toBe(400);
    expect((await register('debil@example.com', 'password123')).statusCode).toBe(400);
    expect((await register('debil@example.com', 'aaaaaaaaaaaa')).statusCode).toBe(400);
    expect(
      (
        await post('/api/auth/password/register', {
          name: 'Sin términos',
          email: 'debil@example.com',
          password: PASSWORD,
        })
      ).statusCode,
    ).toBe(400);
  });
});
