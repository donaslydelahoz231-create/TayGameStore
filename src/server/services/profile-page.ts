import { createHash } from 'node:crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  customerProfiles,
  orders,
  PROFILE_VISIBILITIES,
  profileAvatars,
  reviews,
  userIdentities,
  users,
  type ProfileVisibility,
} from '../db/schema.js';
import { AppError } from '../domain/errors.js';
import {
  AVATAR_FRAME_MAX_BYTES,
  AVATAR_INPUT_MAX_BYTES,
  AVATAR_MAX_FRAMES,
  invalidImage,
  processAvatarFrames,
  processAvatarImage,
  tooLarge,
} from './avatar-image.js';
import { audit, notFound, type Actor, type ServiceDeps } from './context.js';
import { HANDLE_PATTERN } from './profiles.js';

/**
 * «Mi perfil» (pedido del dueño, 2026-12-01): con la sesión iniciada, el cliente ve sus datos y su
 * ID de perfil, pone una foto y elige si su perfil es público o privado.
 *
 * Decisiones del dueño: público al inicio; un perfil público muestra solo nombre de usuario, foto y
 * «miembro desde» (en /perfil/<nombre> y junto a sus reseñas); uno privado solo lo ven el cliente y
 * el dueño de la tienda (en su panel, donde además puede quitar una foto). El correo, el nombre
 * real, el ID y los pedidos nunca son públicos.
 */

const base64Of = (maxBytes: number) =>
  z
    .string()
    .max(Math.ceil((maxBytes * 4) / 3) + 4)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Archivo no válido.');

/** Cuerpo de `PUT /api/profile/avatar`: una imagen o los fotogramas de un video. */
export const avatarUploadSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('image'), data: base64Of(AVATAR_INPUT_MAX_BYTES) }),
  z.strictObject({
    kind: z.literal('frames'),
    frames: z.array(base64Of(AVATAR_FRAME_MAX_BYTES)).min(2).max(AVATAR_MAX_FRAMES),
    delayMs: z.number().int().min(60).max(500),
  }),
]);
export type AvatarUpload = z.infer<typeof avatarUploadSchema>;

/** Cuerpo máximo de esa ruta (base64 + JSON); el resto de la API sigue con 64 KB. */
export const AVATAR_BODY_LIMIT =
  Math.ceil(
    (Math.max(AVATAR_INPUT_MAX_BYTES, AVATAR_FRAME_MAX_BYTES * AVATAR_MAX_FRAMES) * 4) / 3,
  ) +
  64 * 1024;

export const visibilitySchema = z.strictObject({ visibility: z.enum(PROFILE_VISIBILITIES) });

/** Parámetro de `/perfil/:handle`: con otro formato no se consulta la base. */
export const publicHandleSchema = z.strictObject({ handle: z.string().regex(HANDLE_PATTERN) });

export const adminProfilesQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

const needSession = () =>
  new AppError('UNAUTHORIZED', 401, 'Inicia sesión para ver y editar tu perfil.');

/** Versión de la foto para su URL (cambia con cada foto; la caché del navegador la respeta). */
const versionOf = (sha256: string) => sha256.slice(0, 16);

function decode(data: string, maxBytes: number): Buffer {
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length) throw invalidImage();
  if (bytes.length > maxBytes) throw tooLarge();
  return bytes;
}

async function accountProfile(deps: ServiceDeps, userId: string) {
  const [row] = await deps.db
    .select()
    .from(customerProfiles)
    .where(and(eq(customerProfiles.userId, userId), eq(customerProfiles.kind, 'account')))
    .limit(1);
  return row;
}

async function requireAccountProfile(deps: ServiceDeps, userId: string | undefined) {
  if (!userId) throw needSession();
  const profile = await accountProfile(deps, userId);
  if (!profile) throw needSession();
  return profile;
}

async function avatarOf(deps: ServiceDeps, profileId: string) {
  const [row] = await deps.db
    .select({ sha256: profileAvatars.sha256, animated: profileAvatars.animated })
    .from(profileAvatars)
    .where(eq(profileAvatars.profileId, profileId))
    .limit(1);
  return row ? { version: versionOf(row.sha256), animated: row.animated } : null;
}

export interface AvatarInfo {
  version: string;
  animated: boolean;
}

export interface ProfileDetails {
  /** ID de perfil de la tienda: estable aunque cambie el nombre de usuario. */
  code: string;
  handle: string;
  visibility: ProfileVisibility;
  name: string | null;
  email: string | null;
  /** Formas de entrar: «google», «facebook» y «password». */
  signIn: string[];
  memberSince: string;
  orders: { total: number; delivered: number };
  avatar: AvatarInfo | null;
}

/** Datos del perfil para su dueño (solo con su sesión). */
export async function profileDetails(
  deps: ServiceDeps,
  userId: string | undefined,
): Promise<ProfileDetails> {
  const profile = await requireAccountProfile(deps, userId);
  const accountId = profile.userId ?? '';
  const [user] = await deps.db
    .select({
      name: users.name,
      email: users.email,
      googleSub: users.googleSub,
      passwordHash: users.passwordHash,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, accountId))
    .limit(1);
  if (!user) throw needSession();
  const identities = await deps.db
    .select({ provider: userIdentities.provider })
    .from(userIdentities)
    .where(eq(userIdentities.userId, accountId));
  const signIn = new Set<string>(identities.map((r) => r.provider));
  if (user.googleSub) signIn.add('google');
  if (user.passwordHash) signIn.add('password');
  const [counts] = await deps.db
    .select({
      total: sql<number>`count(*)::int`,
      delivered: sql<number>`(count(*) filter (where ${orders.status} = 'DELIVERED'))::int`,
    })
    .from(orders)
    .where(eq(orders.userId, accountId));
  return {
    code: profile.code,
    handle: profile.handle,
    visibility: profile.visibility,
    name: user.name,
    email: user.email,
    signIn: ['google', 'facebook', 'password'].filter((p) => signIn.has(p)),
    memberSince: user.createdAt.toISOString(),
    orders: { total: counts?.total ?? 0, delivered: counts?.delivered ?? 0 },
    avatar: await avatarOf(deps, profile.id),
  };
}

/** Guarda (o reemplaza) la foto. Llega ya validada por Zod; aquí se procesa con `sharp`. */
export async function setAvatar(
  deps: ServiceDeps,
  actor: Actor,
  input: AvatarUpload,
): Promise<AvatarInfo> {
  const profile = await requireAccountProfile(deps, actor.userId);
  const processed =
    input.kind === 'image'
      ? await processAvatarImage(decode(input.data, AVATAR_INPUT_MAX_BYTES))
      : await processAvatarFrames(
          input.frames.map((frame) => decode(frame, AVATAR_FRAME_MAX_BYTES)),
          input.delayMs,
        );
  const sha256 = createHash('sha256').update(processed.bytes).digest('hex');
  const now = deps.now();
  const values = {
    data: processed.bytes,
    sha256,
    animated: processed.animated,
    byteSize: processed.bytes.length,
    updatedAt: now,
  };
  await deps.db.transaction(async (tx) => {
    await tx
      .insert(profileAvatars)
      .values({ profileId: profile.id, createdAt: now, ...values })
      .onConflictDoUpdate({ target: profileAvatars.profileId, set: values });
    await audit(tx, actor, {
      entityType: 'user',
      entityId: profile.userId ?? profile.id,
      action: 'customer.avatar_set',
      data: {
        source: input.kind,
        animated: processed.animated,
        frames: processed.frames,
        bytes: processed.bytes.length,
      },
    });
  });
  return { version: versionOf(sha256), animated: processed.animated };
}

/** Quita la foto del propio perfil. */
export async function removeAvatar(deps: ServiceDeps, actor: Actor): Promise<void> {
  const profile = await requireAccountProfile(deps, actor.userId);
  await deps.db.transaction(async (tx) => {
    const removed = await tx
      .delete(profileAvatars)
      .where(eq(profileAvatars.profileId, profile.id))
      .returning({ profileId: profileAvatars.profileId });
    if (removed.length)
      await audit(tx, actor, {
        entityType: 'user',
        entityId: profile.userId ?? profile.id,
        action: 'customer.avatar_removed',
      });
  });
}

/** Público o privado (lo elige el cliente). */
export async function setVisibility(
  deps: ServiceDeps,
  actor: Actor,
  visibility: ProfileVisibility,
): Promise<ProfileVisibility> {
  const profile = await requireAccountProfile(deps, actor.userId);
  if (profile.visibility === visibility) return visibility;
  await deps.db.transaction(async (tx) => {
    await tx
      .update(customerProfiles)
      .set({ visibility, updatedAt: deps.now() })
      .where(eq(customerProfiles.id, profile.id));
    await audit(tx, actor, {
      entityType: 'user',
      entityId: profile.userId ?? profile.id,
      action: 'customer.profile_visibility',
      fromStatus: profile.visibility,
      toStatus: visibility,
    });
  });
  return visibility;
}

export interface StoredAvatar {
  bytes: Buffer;
  etag: string;
}

async function avatarBytes(deps: ServiceDeps, profileId: string): Promise<StoredAvatar | null> {
  const [row] = await deps.db
    .select({ data: profileAvatars.data, sha256: profileAvatars.sha256 })
    .from(profileAvatars)
    .where(eq(profileAvatars.profileId, profileId))
    .limit(1);
  return row ? { bytes: row.data, etag: `"${versionOf(row.sha256)}"` } : null;
}

/** La propia foto (con la sesión de esa cuenta). */
export async function readOwnAvatar(
  deps: ServiceDeps,
  userId: string | undefined,
): Promise<StoredAvatar | null> {
  const profile = await requireAccountProfile(deps, userId);
  return avatarBytes(deps, profile.id);
}

/**
 * Perfil público por nombre de usuario. Un perfil privado, de invitado o inexistente responde lo
 * mismo (404): desde fuera no se sabe si existe.
 */
async function publicProfileRow(deps: ServiceDeps, handle: string) {
  const [row] = await deps.db
    .select()
    .from(customerProfiles)
    .where(
      and(
        eq(customerProfiles.handleKey, handle.toLowerCase()),
        eq(customerProfiles.kind, 'account'),
        eq(customerProfiles.visibility, 'public'),
      ),
    )
    .limit(1);
  if (!row) throw notFound();
  return row;
}

export interface PublicProfileView {
  handle: string;
  memberSince: string;
  avatar: AvatarInfo | null;
  reviews: { rating: number; comment: string | null; createdAt: string }[];
}

export async function publicProfile(deps: ServiceDeps, handle: string): Promise<PublicProfileView> {
  const profile = await publicProfileRow(deps, handle);
  const published = profile.userId
    ? await deps.db
        .select({
          rating: reviews.rating,
          comment: reviews.comment,
          createdAt: reviews.createdAt,
        })
        .from(reviews)
        .innerJoin(orders, eq(orders.id, reviews.orderId))
        .where(and(eq(orders.userId, profile.userId), eq(reviews.status, 'PUBLISHED')))
        .orderBy(desc(reviews.createdAt))
        .limit(12)
    : [];
  return {
    handle: profile.handle,
    // Solo mes y año: «miembro desde» no necesita el día exacto.
    memberSince: profile.createdAt.toISOString().slice(0, 7),
    avatar: await avatarOf(deps, profile.id),
    reviews: published.map((r) => ({
      rating: r.rating,
      comment: r.comment,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function readPublicAvatar(
  deps: ServiceDeps,
  handle: string,
): Promise<StoredAvatar | null> {
  const profile = await publicProfileRow(deps, handle);
  return avatarBytes(deps, profile.id);
}

/** Autores públicos de reseñas: pedido → perfil de cuenta público (nombre y foto). */
export async function publicAuthorsByOrder(
  deps: ServiceDeps,
  orderIds: string[],
): Promise<Map<string, { handle: string; avatar: string | null }>> {
  const authors = new Map<string, { handle: string; avatar: string | null }>();
  if (!orderIds.length) return authors;
  const rows = await deps.db
    .select({
      orderId: orders.id,
      handle: customerProfiles.handle,
      sha256: profileAvatars.sha256,
    })
    .from(orders)
    .innerJoin(customerProfiles, eq(customerProfiles.userId, orders.userId))
    .leftJoin(profileAvatars, eq(profileAvatars.profileId, customerProfiles.id))
    .where(
      and(
        inArray(orders.id, orderIds),
        eq(customerProfiles.kind, 'account'),
        eq(customerProfiles.visibility, 'public'),
      ),
    );
  for (const row of rows) {
    authors.set(row.orderId, {
      handle: row.handle,
      avatar: row.sha256 ? versionOf(row.sha256) : null,
    });
  }
  return authors;
}

// ── Panel del dueño ─────────────────────────────────────────────────────────

export const ADMIN_PROFILES_PAGE_SIZE = 24;

export interface AdminProfileRow {
  id: string;
  code: string;
  handle: string;
  visibility: ProfileVisibility;
  memberSince: string;
  avatar: AvatarInfo | null;
}

/** Todos los perfiles de cuenta (públicos y privados), los más recientes primero. */
export async function listProfilesForAdmin(
  deps: ServiceDeps,
  page: number,
): Promise<{ profiles: AdminProfileRow[]; total: number; withPhoto: number; page: number }> {
  const [totals] = await deps.db
    .select({
      total: sql<number>`count(*)::int`,
      withPhoto: sql<number>`(count(${profileAvatars.profileId}))::int`,
    })
    .from(customerProfiles)
    .leftJoin(profileAvatars, eq(profileAvatars.profileId, customerProfiles.id))
    .where(eq(customerProfiles.kind, 'account'));
  const rows = await deps.db
    .select({
      id: customerProfiles.id,
      code: customerProfiles.code,
      handle: customerProfiles.handle,
      visibility: customerProfiles.visibility,
      createdAt: customerProfiles.createdAt,
      sha256: profileAvatars.sha256,
      animated: profileAvatars.animated,
    })
    .from(customerProfiles)
    .leftJoin(profileAvatars, eq(profileAvatars.profileId, customerProfiles.id))
    .where(eq(customerProfiles.kind, 'account'))
    // Primero los que tienen foto (lo que el dueño revisa), luego por fecha.
    .orderBy(sql`${profileAvatars.updatedAt} desc nulls last`, desc(customerProfiles.createdAt))
    .limit(ADMIN_PROFILES_PAGE_SIZE)
    .offset((page - 1) * ADMIN_PROFILES_PAGE_SIZE);
  return {
    total: totals?.total ?? 0,
    withPhoto: totals?.withPhoto ?? 0,
    page,
    profiles: rows.map((row) => ({
      id: row.id,
      code: row.code,
      handle: row.handle,
      visibility: row.visibility,
      memberSince: row.createdAt.toISOString(),
      avatar: row.sha256 ? { version: versionOf(row.sha256), animated: !!row.animated } : null,
    })),
  };
}

async function adminProfile(deps: ServiceDeps, id: string) {
  const [row] = await deps.db
    .select({ id: customerProfiles.id, userId: customerProfiles.userId })
    .from(customerProfiles)
    .where(and(eq(customerProfiles.id, id), eq(customerProfiles.kind, 'account')))
    .limit(1);
  if (!row) throw notFound();
  return row;
}

/** El dueño ve cualquier foto (también la de un perfil privado). */
export async function readAvatarForAdmin(
  deps: ServiceDeps,
  id: string,
): Promise<StoredAvatar | null> {
  const profile = await adminProfile(deps, id);
  return avatarBytes(deps, profile.id);
}

/** El dueño quita una foto (por ejemplo, ofensiva). Queda en el historial. */
export async function removeAvatarAsAdmin(deps: ServiceDeps, actor: Actor, id: string) {
  const profile = await adminProfile(deps, id);
  await deps.db.transaction(async (tx) => {
    const removed = await tx
      .delete(profileAvatars)
      .where(eq(profileAvatars.profileId, profile.id))
      .returning({ profileId: profileAvatars.profileId });
    if (removed.length)
      await audit(tx, actor, {
        entityType: 'user',
        entityId: profile.userId ?? profile.id,
        action: 'admin.avatar_removed',
      });
  });
}
