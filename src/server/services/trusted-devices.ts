import { and, count, eq, gt, isNull, sql } from 'drizzle-orm';
import { adminTrustedDevices, users } from '../db/schema.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { audit, type Actor, type ServiceDeps } from './context.js';

/**
 * Equipos de confianza del panel (pedido del dueño, 2026-11-30: «no quiero que me pidas huella o
 * un código demasiado complejo»). El código de la app se pide UNA vez por equipo: después, ese
 * celular o computador entra con la contraseña (o con Google) durante 30 días sin código.
 *
 * - Solo se crea tras verificar el código (o un código de recuperación): nunca con un solo factor.
 * - Se guarda solo el hash del token (como las sesiones); el token va en una cookie HttpOnly.
 * - Vale para una sola cuenta, vence a los 30 días y se revoca al cambiar la contraseña, al
 *   «Olvidar equipos de confianza» o si la cuenta ya no tiene el código activado.
 */
export const TRUSTED_DEVICE_DAYS = 30;
export const TRUSTED_DEVICE_SECONDS = TRUSTED_DEVICE_DAYS * 24 * 60 * 60;

export async function trustDevice(
  deps: ServiceDeps,
  userId: string,
  meta: { ipHash: string | undefined; userAgent: string | undefined },
  actor: Actor,
): Promise<string> {
  const token = randomToken();
  const [device] = await deps.db
    .insert(adminTrustedDevices)
    .values({
      userId,
      tokenHash: sha256(token),
      ipHash: meta.ipHash ?? null,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
      expiresAt: new Date(deps.now().getTime() + TRUSTED_DEVICE_SECONDS * 1000),
    })
    .returning({ id: adminTrustedDevices.id });
  await audit(
    deps.db,
    { ...actor, userId },
    {
      entityType: 'user',
      entityId: userId,
      action: 'admin.trusted_device_added',
      data: { deviceId: device?.id ?? null, days: TRUSTED_DEVICE_DAYS },
    },
  );
  return token;
}

/**
 * ¿Este navegador es un equipo de confianza de esta cuenta? Solo si el token coincide, no venció
 * ni fue revocado, y la cuenta sigue con el código de la app activado. Marca el uso y lo audita.
 */
export async function isTrustedDevice(
  deps: ServiceDeps,
  userId: string,
  token: string | undefined,
  actor: Actor,
): Promise<boolean> {
  if (!token || token.length > 200) return false;
  const now = deps.now();
  const [device] = await deps.db
    .select({ id: adminTrustedDevices.id })
    .from(adminTrustedDevices)
    .innerJoin(users, eq(users.id, adminTrustedDevices.userId))
    .where(
      and(
        eq(adminTrustedDevices.tokenHash, sha256(token)),
        eq(adminTrustedDevices.userId, userId),
        isNull(adminTrustedDevices.revokedAt),
        gt(adminTrustedDevices.expiresAt, now),
        sql`${users.mfaEnabledAt} is not null`,
      ),
    )
    .limit(1);
  if (!device) return false;
  await deps.db
    .update(adminTrustedDevices)
    .set({ lastUsedAt: now })
    .where(eq(adminTrustedDevices.id, device.id));
  await audit(
    deps.db,
    { ...actor, userId },
    {
      entityType: 'user',
      entityId: userId,
      action: 'admin.trusted_device_login',
      data: { deviceId: device.id },
    },
  );
  return true;
}

/** Revoca todos los equipos de confianza de la cuenta (cambio de contraseña u «Olvidar»). */
export async function forgetTrustedDevices(
  deps: ServiceDeps,
  userId: string,
  actor: Actor,
  reason: 'manual' | 'password_changed',
): Promise<number> {
  const revoked = await deps.db
    .update(adminTrustedDevices)
    .set({ revokedAt: deps.now() })
    .where(and(eq(adminTrustedDevices.userId, userId), isNull(adminTrustedDevices.revokedAt)))
    .returning({ id: adminTrustedDevices.id });
  if (revoked.length) {
    await audit(
      deps.db,
      { ...actor, userId },
      {
        entityType: 'user',
        entityId: userId,
        action: 'admin.trusted_devices_forgotten',
        data: { count: revoked.length, reason },
      },
    );
  }
  return revoked.length;
}

/** Equipos de confianza vigentes (para mostrarlo en «Seguridad de mi acceso»). */
export async function countTrustedDevices(deps: ServiceDeps, userId: string): Promise<number> {
  const [row] = await deps.db
    .select({ n: count() })
    .from(adminTrustedDevices)
    .where(
      and(
        eq(adminTrustedDevices.userId, userId),
        isNull(adminTrustedDevices.revokedAt),
        gt(adminTrustedDevices.expiresAt, deps.now()),
      ),
    );
  return row?.n ?? 0;
}
