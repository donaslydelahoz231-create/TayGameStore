import { eq } from 'drizzle-orm';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditEvents, profileAvatars } from '../../src/server/db/schema.js';
import {
  ADMIN_EMAIL,
  createHarness,
  CSRF,
  resetDatabase,
  sessionFor,
  testDatabaseUrl,
  type Harness,
} from '../support/integration.js';

/**
 * «Mi perfil» y la foto (pedido del dueño, 2026-12-01). Decisiones del dueño: público al inicio,
 * el cliente puede hacerlo privado; un perfil privado solo lo ven el cliente y el dueño. La foto
 * se vuelve a codificar siempre. Cada prueba ataca una defensa. Datos ficticios.
 */
let h: Harness;
let ip = 0;
let ana: { cookie: Record<string, string>; userId: string };
let beto: { cookie: Record<string, string>; userId: string };
let owner: Record<string, string>;
let anaHandle = '';

const inject = (options: InjectOptions) =>
  h.app.inject({ remoteAddress: `10.77.${Math.floor(++ip / 200)}.${(ip % 200) + 1}`, ...options });
const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; message: string } }>().error;
const put = (cookies: Record<string, string>, payload: unknown) =>
  inject({
    method: 'PUT',
    url: '/api/profile/avatar',
    headers: CSRF,
    cookies,
    payload: payload as object,
  });
const b64 = (bytes: Buffer) => bytes.toString('base64');
const solid = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } });

interface Details {
  code: string;
  handle: string;
  visibility: 'public' | 'private';
  email: string | null;
  signIn: string[];
  orders: { total: number; delivered: number };
  avatar: { version: string; animated: boolean } | null;
}
const details = async (cookies: Record<string, string>) =>
  (await inject({ method: 'GET', url: '/api/profile/details', cookies })).json<{
    profile: Details;
  }>().profile;

beforeAll(async () => {
  await resetDatabase(testDatabaseUrl());
  h = await createHarness();
  ana = await sessionFor(h, { email: 'ana-perfil@example.com', sub: 'ana-perfil' });
  beto = await sessionFor(h, { email: 'beto-perfil@example.com', sub: 'beto-perfil' });
  owner = (await sessionFor(h, { email: ADMIN_EMAIL, admin: true, mfa: true, sub: 'dueno-perfil' }))
    .cookie;
  for (const who of [ana, beto]) {
    const res = await inject({
      method: 'POST',
      url: '/api/profile',
      headers: CSRF,
      cookies: who.cookie,
    });
    expect(res.statusCode).toBe(200);
  }
  anaHandle = (await details(ana.cookie)).handle;
});
afterAll(async () => {
  await h?.close();
});

describe('Mi perfil', () => {
  it('sin sesión no hay perfil ni foto (401), y escribir exige la cabecera anti-CSRF', async () => {
    expect((await inject({ method: 'GET', url: '/api/profile/details' })).statusCode).toBe(401);
    expect((await inject({ method: 'GET', url: '/api/profile/avatar' })).statusCode).toBe(401);
    const noSession = await put({}, { kind: 'image', data: 'AAAA' });
    expect(noSession.statusCode).toBe(401);
    const noCsrf = await inject({
      method: 'PUT',
      url: '/api/profile/avatar',
      cookies: ana.cookie,
      payload: { kind: 'image', data: 'AAAA' },
    });
    expect(noCsrf.statusCode).toBe(403);
  });

  it('muestra su ID de perfil, su correo y cómo entra; nace público y sin foto', async () => {
    const p = await details(ana.cookie);
    expect(p.code).toMatch(/^U-[0-9A-Z]{8}$/);
    expect(p.email).toBe('ana-perfil@example.com');
    expect(p.signIn).toEqual(['google']);
    expect(p.visibility).toBe('public');
    expect(p.orders).toEqual({ total: 0, delivered: 0 });
    expect(p.avatar).toBeNull();
  });
});

describe('foto de perfil', () => {
  it('una foto PNG se guarda como WebP de 256 px; la sirve con cabeceras seguras', async () => {
    const png = await solid(600, 400, '#7a3').png().toBuffer();
    const res = await put(ana.cookie, { kind: 'image', data: b64(png) });
    expect(res.statusCode, res.body).toBe(200);
    const avatar = res.json<{ avatar: { version: string; animated: boolean } }>().avatar;
    expect(avatar).toMatchObject({ animated: false });
    expect((await details(ana.cookie)).avatar?.version).toBe(avatar.version);

    const img = await inject({ method: 'GET', url: '/api/profile/avatar', cookies: ana.cookie });
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/webp');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    expect(String(img.headers['content-security-policy'])).toContain('sandbox');
    expect(img.headers['cache-control']).toContain('private');
    const meta = await sharp(img.rawPayload).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 256, 256]);

    // Misma versión: el navegador la reutiliza sin descargarla otra vez.
    const again = await inject({
      method: 'GET',
      url: '/api/profile/avatar',
      cookies: ana.cookie,
      headers: { 'if-none-match': String(img.headers.etag) },
    });
    expect(again.statusCode).toBe(304);
  });

  it('un GIF animado y los fotogramas de un video quedan animados', async () => {
    const frames = await Promise.all(
      ['#f00', '#0f0', '#00f'].map((c) => solid(200, 200, c).png().toBuffer()),
    );
    const gif = await sharp(frames, { join: { animated: true } })
      .gif({ delay: [120, 120, 120], loop: 0 })
      .toBuffer();
    const fromGif = await put(beto.cookie, { kind: 'image', data: b64(gif) });
    expect(fromGif.statusCode, fromGif.body).toBe(200);
    expect(fromGif.json<{ avatar: { animated: boolean } }>().avatar.animated).toBe(true);

    const jpegs = await Promise.all(
      ['#f00', '#ff0', '#0ff'].map((c) => solid(640, 360, c).jpeg().toBuffer()),
    );
    const fromVideo = await put(beto.cookie, {
      kind: 'frames',
      frames: jpegs.map(b64),
      delayMs: 160,
    });
    expect(fromVideo.statusCode, fromVideo.body).toBe(200);
    const [row] = await h.database.db
      .select()
      .from(profileAvatars)
      .where(eq(profileAvatars.animated, true));
    const meta = await sharp(row!.data, { animated: true }).metadata();
    expect(meta.pages).toBe(3);
    expect(meta.delay).toEqual([160, 160, 160]);
  });

  it('rechaza SVG, HTML, base64 inválido, demasiados fotogramas y fotos demasiado pesadas', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    for (const data of [b64(svg), b64(Buffer.from('<html><script>x</script>')), '%%%']) {
      const res = await put(ana.cookie, { kind: 'image', data });
      expect(res.statusCode, data).toBe(400);
    }
    const frame = b64(await solid(32, 32, '#000').jpeg().toBuffer());
    const many = await put(ana.cookie, {
      kind: 'frames',
      frames: Array.from({ length: 41 }, () => frame),
      delayMs: 100,
    });
    expect(many.statusCode).toBe(400);
    const extra = await put(ana.cookie, { kind: 'image', data: frame, url: 'https://x.test' });
    expect(extra.statusCode).toBe(400);
    // Más grande que el cuerpo permitido (≈ 5 MB): el servidor lo corta antes de leerlo.
    const huge = await put(ana.cookie, { kind: 'image', data: 'A'.repeat(6 * 1024 * 1024) });
    expect([400, 413]).toContain(huge.statusCode);
    // La foto anterior sigue intacta.
    expect((await details(ana.cookie)).avatar).not.toBeNull();
  });

  it('nadie lee la foto de otro con su sesión; quitarla deja constancia', async () => {
    const bySomeoneElse = await inject({
      method: 'GET',
      url: '/api/profile/avatar',
      cookies: (await sessionFor(h, { email: 'carla@example.com', sub: 'carla' })).cookie,
    });
    expect([401, 404]).toContain(bySomeoneElse.statusCode);

    const removed = await inject({
      method: 'DELETE',
      url: '/api/profile/avatar',
      headers: CSRF,
      cookies: beto.cookie,
    });
    expect(removed.statusCode).toBe(200);
    expect(
      (await inject({ method: 'GET', url: '/api/profile/avatar', cookies: beto.cookie }))
        .statusCode,
    ).toBe(404);
    const actions = await h.database.db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.entityId, beto.userId));
    expect(actions.map((a) => a.action)).toEqual(
      expect.arrayContaining(['customer.avatar_set', 'customer.avatar_removed']),
    );
    // El historial no guarda la imagen ni datos personales.
    expect(JSON.stringify(actions)).not.toContain('@');
  });
});

describe('perfil público o privado', () => {
  it('público: otros ven solo nombre de usuario, foto y «miembro desde»', async () => {
    const res = await inject({ method: 'GET', url: `/api/public/profiles/${anaHandle}` });
    expect(res.statusCode).toBe(200);
    const profile = res.json<{ profile: Record<string, unknown> }>().profile;
    expect(Object.keys(profile).sort()).toEqual(['avatar', 'handle', 'memberSince', 'reviews']);
    expect(profile.memberSince).toMatch(/^\d{4}-\d{2}$/);
    expect(res.body).not.toContain('@');
    expect(res.body).not.toMatch(/U-[0-9A-Z]{8}/);
    // El nombre no distingue mayúsculas.
    const upper = await inject({
      method: 'GET',
      url: `/api/public/profiles/${anaHandle.toUpperCase()}`,
    });
    expect(upper.statusCode).toBe(200);
    const photo = await inject({ method: 'GET', url: `/api/public/profiles/${anaHandle}/avatar` });
    expect(photo.statusCode).toBe(200);
    expect(photo.headers['content-type']).toBe('image/webp');
  });

  it('privado: el enlace responde igual que un perfil que no existe', async () => {
    const made = await inject({
      method: 'PATCH',
      url: '/api/profile/visibility',
      headers: CSRF,
      cookies: ana.cookie,
      payload: { visibility: 'private' },
    });
    expect(made.json()).toEqual({ visibility: 'private' });
    const priv = await inject({ method: 'GET', url: `/api/public/profiles/${anaHandle}` });
    const none = await inject({ method: 'GET', url: '/api/public/profiles/NoExisteNadie' });
    expect(priv.statusCode).toBe(404);
    expect(none.statusCode).toBe(404);
    expect(errorOf(priv).code).toBe(errorOf(none).code);
    expect(errorOf(priv).message).toBe(errorOf(none).message);
    expect(
      (await inject({ method: 'GET', url: `/api/public/profiles/${anaHandle}/avatar` })).statusCode,
    ).toBe(404);
    // Formatos que no son un nombre de usuario ni consultan la base.
    for (const bad of ['a', '..%2F..%2Fetc', '1abc', 'x'.repeat(40)]) {
      expect((await inject({ method: 'GET', url: `/api/public/profiles/${bad}` })).statusCode).toBe(
        404,
      );
    }
    const invalid = await inject({
      method: 'PATCH',
      url: '/api/profile/visibility',
      headers: CSRF,
      cookies: ana.cookie,
      payload: { visibility: 'everyone' },
    });
    expect(invalid.statusCode).toBe(400);
  });
});

describe('panel del dueño', () => {
  it('ve todos los perfiles (también privados) con su foto, y puede quitarla', async () => {
    const list = await inject({ method: 'GET', url: '/api/admin/profiles', cookies: owner });
    expect(list.statusCode).toBe(200);
    const body = list.json<{
      total: number;
      withPhoto: number;
      profiles: { id: string; handle: string; visibility: string; avatar: unknown }[];
    }>();
    const anaRow = body.profiles.find((p) => p.handle === anaHandle);
    expect(anaRow).toMatchObject({ visibility: 'private' });
    expect(anaRow?.avatar).not.toBeNull();
    expect(list.body).not.toContain('@');

    const photo = await inject({
      method: 'GET',
      url: `/api/admin/profiles/${anaRow!.id}/avatar`,
      cookies: owner,
    });
    expect(photo.statusCode).toBe(200);
    // Un cliente no llega al panel (no existe para él).
    const asCustomer = await inject({
      method: 'GET',
      url: '/api/admin/profiles',
      cookies: ana.cookie,
    });
    expect([401, 403, 404]).toContain(asCustomer.statusCode);

    const removed = await inject({
      method: 'DELETE',
      url: `/api/admin/profiles/${anaRow!.id}/avatar`,
      headers: CSRF,
      cookies: owner,
    });
    expect(removed.statusCode).toBe(200);
    expect((await details(ana.cookie)).avatar).toBeNull();
    const [event] = await h.database.db
      .select({ action: auditEvents.action, actor: auditEvents.actorType })
      .from(auditEvents)
      .where(eq(auditEvents.action, 'admin.avatar_removed'));
    expect(event).toEqual({ action: 'admin.avatar_removed', actor: 'admin' });
  });
});
