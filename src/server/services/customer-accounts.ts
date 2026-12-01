import { and, count, desc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { accountTokens, auditEvents, customerProfiles, sessions, users } from '../db/schema.js';
import { AppError } from '../domain/errors.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { hashPassword, verifyPassword } from './admin-password.js';
import { toAuthUser, type AuthUser } from './auth.js';
import { audit, type Actor, type ServiceDeps } from './context.js';

/**
 * Cuentas de cliente con correo (o nombre de usuario) y contraseña (pedido del dueño, 2026-12-01:
 * «debajo de Google y Facebook, entrar con usuario o correo y contraseña, y olvidé mi contraseña;
 * no quiero que esté vulnerable»). Defensas:
 *
 * - Contraseña con scrypt y sal (como la del panel), mínimo 10 caracteres y sin las más comunes.
 * - Sin enumeración: registrarse y «¿Olvidaste tu contraseña?» responden lo mismo exista o no la
 *   cuenta (lo distinto va solo al correo); el inicio de sesión da un único mensaje de error y
 *   calcula scrypt aunque la cuenta no exista (mismo tiempo).
 * - Fuerza bruta: 5 intentos fallidos en 15 minutos bloquean la cuenta (además del límite por IP).
 * - Correo verificado: la cuenta solo entra tras abrir el enlace; nadie usa un correo ajeno.
 * - Enlaces de un solo uso (solo su hash en la base), activación 24 h y restablecer 30 min; al
 *   restablecer se cierran todas las sesiones y se avisa por correo.
 * - Antispam: máximo 3 correos por hora a la misma dirección.
 * - Son cuentas de cliente: nunca abren el panel. Nunca se unen a otra cuenta por coincidir el
 *   correo; si el correo ya tiene cuenta con Google o Facebook, se avisa por correo.
 */

export const CUSTOMER_PASSWORD_MIN = 10;
const VERIFY_HOURS = 24;
const RESET_MINUTES = 30;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const MAILS_PER_HOUR = 3;

/** Contraseñas demasiado comunes (las primeras de las filtraciones públicas, de 10 o más). */
const COMMON_PASSWORDS = new Set([
  '1234567890',
  '0123456789',
  '12345678910',
  '0987654321',
  '1111111111',
  '0000000000',
  '1234512345',
  'qwertyuiop',
  'asdfghjkl1',
  'contraseña',
  'contrasena',
  'contrasena1',
  'contraseña1',
  'password12',
  'password123',
  'password1234',
  'iloveyou12',
  'freefire12',
  'freefire123',
  'freefire1234',
  'garena1234',
  'teamo12345',
  'colombia123',
  'colombia1234',
  'abcdefghij',
  'abc1234567',
  'qwerty1234',
  'qwerty12345',
]);

export const customerPasswordSchema = z
  .string()
  .min(
    CUSTOMER_PASSWORD_MIN,
    `La contraseña necesita al menos ${CUSTOMER_PASSWORD_MIN} caracteres.`,
  )
  .max(128, 'La contraseña es demasiado larga.')
  .regex(/^[^\p{Cc}]+$/u, 'La contraseña tiene caracteres no válidos.')
  .refine(
    (value) => !COMMON_PASSWORDS.has(value.toLowerCase()) && new Set(value).size >= 4,
    'Esa contraseña es muy fácil de adivinar. Usa una frase o mezcla palabras y números.',
  );

const emailSchema = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email('Escribe un correo válido.'))
  .transform((value) => value.toLowerCase());

export const registerSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2, 'Escribe tu nombre.')
    .max(60)
    .regex(/^[^\p{Cc}<>]+$/u, 'El nombre tiene caracteres no válidos.'),
  email: emailSchema,
  password: customerPasswordSchema,
  acceptTerms: z.literal(true, 'Acepta los términos para crear tu cuenta.'),
});

export const loginSchema = z.strictObject({
  identifier: z.string().trim().min(3, 'Escribe tu correo o tu usuario.').max(254),
  password: z.string().min(1, 'Escribe tu contraseña.').max(128),
});

export const forgotSchema = z.strictObject({ email: emailSchema });

const tokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{30,100}$/, 'El enlace no es válido o ya se usó.');

export const verifySchema = z.strictObject({ token: tokenSchema });
export const resetSchema = z.strictObject({ token: tokenSchema, password: customerPasswordSchema });

type Purpose = 'verify_email' | 'reset_password';
type UserRow = typeof users.$inferSelect;

const wrongCredentials = () =>
  new AppError('UNAUTHORIZED', 401, 'Correo, usuario o contraseña incorrectos.');
const badLink = () =>
  new AppError('BAD_REQUEST', 400, 'El enlace no es válido, venció o ya se usó. Pide uno nuevo.');
const mailUnavailable = () =>
  new AppError('AUTH_NOT_CONFIGURED', 503, 'El acceso con correo no está disponible ahora.');

let decoy: Promise<string> | undefined;

/** Sin correo configurado no hay registro ni enlaces: el acceso con contraseña no existe. */
export function passwordAccountsAvailable(deps: ServiceDeps): boolean {
  return deps.mailer !== undefined;
}

function requireMailer(deps: ServiceDeps) {
  if (!deps.mailer) throw mailUnavailable();
  return deps.mailer;
}

/** Identificador del correo en la auditoría (sin guardar la dirección). */
const emailRef = (email: string) => sha256('correo:' + email).slice(0, 24);

/** ¿Ya se mandaron 3 correos de cuenta a esta dirección en la última hora? */
async function mailThrottled(deps: ServiceDeps, email: string): Promise<boolean> {
  const [row] = await deps.db
    .select({ n: count() })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.action, 'customer.account_mail'),
        eq(auditEvents.entityId, emailRef(email)),
        gt(auditEvents.createdAt, sql`now() - interval '1 hour'`),
      ),
    );
  return (row?.n ?? 0) >= MAILS_PER_HOUR;
}

async function sendAccountMail(
  deps: ServiceDeps,
  email: string,
  kind: 'verify' | 'reset' | 'exists' | 'social' | 'changed',
  content: { subject: string; lines: string[]; link?: { href: string; label: string } },
  actor: Actor,
): Promise<void> {
  const mailer = requireMailer(deps);
  await audit(deps.db, actor, {
    entityType: 'account_mail',
    entityId: emailRef(email),
    action: 'customer.account_mail',
    data: { kind },
  });
  const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const text = [
    ...content.lines,
    ...(content.link ? ['', `${content.link.label}: ${content.link.href}`] : []),
    '',
    'Si no fuiste tú, ignora este correo: tu cuenta sigue segura.',
    'TayGameStore nunca te pedirá tu contraseña por WhatsApp ni por correo.',
  ].join('\n');
  const html = [
    ...content.lines.map((line) => `<p>${escape(line)}</p>`),
    ...(content.link
      ? [
          `<p><a href="${escape(content.link.href)}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#7c3aed;color:#fff;text-decoration:none;font-weight:700">${escape(content.link.label)}</a></p>`,
        ]
      : []),
    '<p style="color:#666">Si no fuiste tú, ignora este correo: tu cuenta sigue segura. TayGameStore nunca te pedirá tu contraseña por WhatsApp ni por correo.</p>',
  ].join('\n');
  await mailer.send({
    to: [email],
    subject: content.subject,
    text,
    html,
    replyTo: deps.config.support.email,
  });
}

function storeUrl(deps: ServiceDeps, fragment: string): string {
  const base = deps.config.publicBaseUrl ?? `http://${deps.config.host}:${deps.config.port}`;
  return `${base.replace(/\/$/, '')}/#${fragment}`;
}

/** Nuevo enlace de un solo uso; los anteriores del mismo tipo dejan de servir. */
async function issueToken(deps: ServiceDeps, userId: string, purpose: Purpose): Promise<string> {
  const token = randomToken(32);
  const now = deps.now();
  const ttlMs = purpose === 'verify_email' ? VERIFY_HOURS * 3_600_000 : RESET_MINUTES * 60_000;
  await deps.db.transaction(async (tx) => {
    await tx
      .update(accountTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(accountTokens.userId, userId),
          eq(accountTokens.purpose, purpose),
          isNull(accountTokens.usedAt),
        ),
      );
    await tx.insert(accountTokens).values({
      userId,
      purpose,
      tokenHash: sha256(token),
      expiresAt: new Date(now.getTime() + ttlMs),
    });
  });
  return token;
}

/** Gasta un enlace válido (una sola vez) y devuelve su cuenta de cliente. */
async function consumeToken(deps: ServiceDeps, token: string, purpose: Purpose): Promise<UserRow> {
  const now = deps.now();
  const [used] = await deps.db
    .update(accountTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(accountTokens.tokenHash, sha256(token)),
        eq(accountTokens.purpose, purpose),
        isNull(accountTokens.usedAt),
        gt(accountTokens.expiresAt, now),
      ),
    )
    .returning({ userId: accountTokens.userId });
  if (!used) throw badLink();
  const [user] = await deps.db
    .select()
    .from(users)
    .where(and(eq(users.id, used.userId), eq(users.role, 'customer')))
    .limit(1);
  if (!user || user.status !== 'active') throw badLink();
  return user;
}

async function customersByEmail(deps: ServiceDeps, email: string): Promise<UserRow[]> {
  return deps.db
    .select()
    .from(users)
    .where(and(eq(users.email, email), eq(users.role, 'customer'), eq(users.status, 'active')));
}

/**
 * Crear cuenta. La respuesta es siempre la misma («revisa tu correo»): si el correo ya tiene
 * cuenta, el aviso va solo al correo. La contraseña se calcula siempre (mismo tiempo).
 */
export async function registerCustomer(
  deps: ServiceDeps,
  input: z.infer<typeof registerSchema>,
  actor: Actor,
): Promise<void> {
  requireMailer(deps);
  const passwordHash = await hashPassword(input.password);
  if (await mailThrottled(deps, input.email)) return;
  const existing = await customersByEmail(deps, input.email);
  const withPassword = existing.find((u) => u.passwordHash);
  const verifiedOther = existing.find((u) => !u.passwordHash && u.emailVerified);

  if (withPassword?.emailVerified) {
    await sendAccountMail(
      deps,
      input.email,
      'exists',
      {
        subject: 'Ya tienes una cuenta en TayGameStore',
        lines: [
          'Alguien intentó crear una cuenta con este correo, pero ya tienes una.',
          'Entra con tu correo y tu contraseña. Si no la recuerdas, usa «¿Olvidaste tu contraseña?».',
        ],
      },
      actor,
    );
    return;
  }
  if (!withPassword && verifiedOther) {
    await sendAccountMail(
      deps,
      input.email,
      'social',
      {
        subject: 'Ya tienes una cuenta en TayGameStore',
        lines: [
          'Este correo ya tiene una cuenta en TayGameStore que entra con Google o Facebook.',
          'Para entrar, usa el mismo botón con el que la creaste.',
        ],
      },
      actor,
    );
    return;
  }

  // Cuenta nueva, o una registrada antes y nunca activada (quien la creó no probó ser el dueño
  // del correo: se reemplazan su nombre y su contraseña).
  let userId = withPassword?.id;
  if (userId) {
    await deps.db
      .update(users)
      .set({ name: input.name, passwordHash, passwordChangedAt: deps.now(), updatedAt: sql`now()` })
      .where(and(eq(users.id, userId), eq(users.emailVerified, false)));
  } else {
    const [created] = await deps.db
      .insert(users)
      .values({
        email: input.email,
        emailVerified: false,
        name: input.name,
        role: 'customer',
        passwordHash,
        passwordChangedAt: deps.now(),
      })
      .onConflictDoNothing()
      .returning({ id: users.id });
    if (!created) return; // Otro registro simultáneo con el mismo correo: su correo ya va en camino.
    userId = created.id;
    await audit(
      deps.db,
      { ...actor, userId },
      { entityType: 'user', entityId: userId, action: 'customer.password_registered' },
    );
  }
  const token = await issueToken(deps, userId, 'verify_email');
  await sendAccountMail(
    deps,
    input.email,
    'verify',
    {
      subject: 'Activa tu cuenta de TayGameStore',
      lines: [
        `Hola ${input.name}:`,
        `Para activar tu cuenta abre este enlace. Vence en ${VERIFY_HOURS} horas y sirve una sola vez.`,
      ],
      link: { href: storeUrl(deps, `verificar=${token}`), label: 'Activar mi cuenta' },
    },
    actor,
  );
}

/** Abrir el enlace de activación: la cuenta queda verificada y entra. */
export async function verifyCustomerEmail(
  deps: ServiceDeps,
  token: string,
  actor: Actor,
): Promise<AuthUser> {
  const user = await consumeToken(deps, token, 'verify_email');
  const [saved] = await deps.db
    .update(users)
    .set({ emailVerified: true, lastLoginAt: deps.now(), updatedAt: sql`now()` })
    .where(eq(users.id, user.id))
    .returning();
  await audit(
    deps.db,
    { ...actor, userId: user.id },
    { entityType: 'user', entityId: user.id, action: 'customer.email_verified' },
  );
  return toAuthUser(saved ?? user);
}

async function assertNotLocked(deps: ServiceDeps, userId: string, actor: Actor) {
  const ofUser = (action: string) =>
    and(
      eq(auditEvents.entityType, 'user'),
      eq(auditEvents.entityId, userId),
      eq(auditEvents.action, action),
    );
  const [lastSuccess] = await deps.db
    .select({ at: auditEvents.createdAt })
    .from(auditEvents)
    .where(ofUser('customer.password_login'))
    .orderBy(desc(auditEvents.createdAt))
    .limit(1);
  const [failures] = await deps.db
    .select({ n: count() })
    .from(auditEvents)
    .where(
      and(
        ofUser('customer.password_failed'),
        gt(auditEvents.createdAt, sql`now() - make_interval(mins => ${LOCK_MINUTES})`),
        lastSuccess ? gt(auditEvents.createdAt, lastSuccess.at) : undefined,
      ),
    );
  if ((failures?.n ?? 0) < MAX_FAILURES) return;
  await audit(deps.db, actor, {
    entityType: 'user',
    entityId: userId,
    action: 'customer.password_locked',
    data: { alert: true },
  });
  throw new AppError(
    'RATE_LIMITED',
    429,
    `Demasiados intentos. Espera ${LOCK_MINUTES} minutos o usa «¿Olvidaste tu contraseña?».`,
  );
}

/** Cuenta de cliente con contraseña por correo o por nombre de usuario de la tienda. */
async function findPasswordCustomer(
  deps: ServiceDeps,
  identifier: string,
): Promise<UserRow | undefined> {
  const value = identifier.trim().toLowerCase();
  if (value.includes('@')) {
    const [user] = await deps.db
      .select()
      .from(users)
      .where(and(eq(users.email, value), eq(users.role, 'customer'), isNotNull(users.passwordHash)))
      .limit(1);
    return user;
  }
  const [row] = await deps.db
    .select({ user: users })
    .from(customerProfiles)
    .innerJoin(users, eq(users.id, customerProfiles.userId))
    .where(
      and(
        eq(customerProfiles.handleKey, value),
        eq(users.role, 'customer'),
        isNotNull(users.passwordHash),
      ),
    )
    .limit(1);
  return row?.user;
}

export async function loginCustomerPassword(
  deps: ServiceDeps,
  input: z.infer<typeof loginSchema>,
  actor: Actor,
): Promise<AuthUser> {
  requireMailer(deps);
  const user = await findPasswordCustomer(deps, input.identifier);
  if (!user?.passwordHash || user.status !== 'active') {
    decoy ??= hashPassword('referencia-para-igualar-tiempos');
    await verifyPassword(input.password, await decoy);
    throw wrongCredentials();
  }
  await assertNotLocked(deps, user.id, actor);
  if (!(await verifyPassword(input.password, user.passwordHash))) {
    await audit(deps.db, actor, {
      entityType: 'user',
      entityId: user.id,
      action: 'customer.password_failed',
    });
    throw wrongCredentials();
  }
  // La contraseña era correcta: decir que falta activar no revela nada a un extraño.
  if (!user.emailVerified)
    throw new AppError(
      'FORBIDDEN',
      403,
      'Activa tu cuenta con el enlace que te enviamos al correo. ¿No te llegó? Usa «¿Olvidaste tu contraseña?».',
    );
  await deps.db.update(users).set({ lastLoginAt: deps.now() }).where(eq(users.id, user.id));
  await audit(
    deps.db,
    { ...actor, userId: user.id },
    { entityType: 'user', entityId: user.id, action: 'customer.password_login' },
  );
  return toAuthUser(user);
}

/** «¿Olvidaste tu contraseña?»: misma respuesta siempre; el enlace (30 min) va solo al correo. */
export async function requestPasswordReset(
  deps: ServiceDeps,
  email: string,
  actor: Actor,
): Promise<void> {
  requireMailer(deps);
  if (await mailThrottled(deps, email)) return;
  const existing = await customersByEmail(deps, email);
  const withPassword = existing.find((u) => u.passwordHash);
  if (withPassword) {
    const token = await issueToken(deps, withPassword.id, 'reset_password');
    await sendAccountMail(
      deps,
      email,
      'reset',
      {
        subject: 'Restablece tu contraseña de TayGameStore',
        lines: [
          'Pediste restablecer la contraseña de tu cuenta de TayGameStore.',
          `Abre este enlace para elegir una nueva. Vence en ${RESET_MINUTES} minutos y sirve una sola vez.`,
        ],
        link: {
          href: storeUrl(deps, `restablecer=${token}`),
          label: 'Elegir una contraseña nueva',
        },
      },
      actor,
    );
    return;
  }
  if (existing.some((u) => u.emailVerified)) {
    await sendAccountMail(
      deps,
      email,
      'social',
      {
        subject: 'Tu cuenta de TayGameStore entra con Google o Facebook',
        lines: [
          'Pediste restablecer una contraseña, pero tu cuenta de TayGameStore no usa contraseña:',
          'entra con el botón de Google o de Facebook con el que la creaste.',
        ],
      },
      actor,
    );
  }
}

/** Contraseña nueva con el enlace: verifica el correo, cierra todas las sesiones y avisa. */
export async function resetCustomerPassword(
  deps: ServiceDeps,
  input: z.infer<typeof resetSchema>,
  actor: Actor,
): Promise<AuthUser> {
  requireMailer(deps);
  const passwordHash = await hashPassword(input.password);
  const user = await consumeToken(deps, input.token, 'reset_password');
  const now = deps.now();
  const saved = await deps.db.transaction(async (tx) => {
    const [row] = await tx
      .update(users)
      .set({ passwordHash, passwordChangedAt: now, emailVerified: true, updatedAt: sql`now()` })
      .where(eq(users.id, user.id))
      .returning();
    await tx
      .update(sessions)
      .set({ revokedAt: now })
      .where(and(eq(sessions.userId, user.id), isNull(sessions.revokedAt)));
    await tx
      .update(accountTokens)
      .set({ usedAt: now })
      .where(and(eq(accountTokens.userId, user.id), isNull(accountTokens.usedAt)));
    return row;
  });
  await audit(
    deps.db,
    { ...actor, userId: user.id },
    { entityType: 'user', entityId: user.id, action: 'customer.password_reset' },
  );
  if (user.email) {
    // Aviso de seguridad: si no fue el dueño de la cuenta, lo sabe de inmediato.
    await sendAccountMail(
      deps,
      user.email,
      'changed',
      {
        subject: 'Cambiaste la contraseña de TayGameStore',
        lines: [
          'La contraseña de tu cuenta de TayGameStore se cambió y se cerraron las sesiones abiertas.',
          'Si no fuiste tú, usa «¿Olvidaste tu contraseña?» de inmediato y escríbenos.',
        ],
      },
      actor,
    ).catch(() => undefined);
  }
  return toAuthUser(saved ?? user);
}
