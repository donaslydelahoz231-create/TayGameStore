import fastifyCookie from '@fastify/cookie';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config/env.js';
import { AppError } from './errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * ¿Hay un carácter nulo en algún texto? PostgreSQL no admite U+0000 en `text` ni `jsonb`: sin
 * este filtro, un "\u0000" en cualquier campo provocaba un 500 (lo encontró el fuzzing).
 * Recorrido iterativo: un JSON muy anidado no puede desbordar la pila.
 */
export function containsNullCharacter(value: unknown): boolean {
  const pending: unknown[] = [value];
  while (pending.length) {
    const current = pending.pop();
    if (typeof current === 'string') {
      if (current.includes('\u0000')) return true;
    } else if (current && typeof current === 'object') {
      for (const [key, item] of Object.entries(current)) {
        if (key.includes('\u0000')) return true;
        pending.push(item);
      }
    }
  }
  return false;
}
/** Rutas autenticadas por firma del proveedor en lugar de CSRF. */
const CSRF_EXEMPT_ROUTE_PREFIXES = ['/api/webhooks/'];
export const CSRF_HEADER = 'x-tgs-csrf';

export function cookieName(config: AppConfig, base: string): string {
  // `__Host-` exige Secure, sin Domain y Path=/: solo con un origen https.
  return config.secureCookies ? `__Host-${base}` : base;
}

export function setCookie(
  config: AppConfig,
  reply: FastifyReply,
  base: string,
  value: string,
  maxAgeSeconds: number,
): void {
  reply.setCookie(cookieName(config, base), value, {
    path: '/',
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: 'lax',
    maxAge: maxAgeSeconds,
  });
}

export function clearCookie(config: AppConfig, reply: FastifyReply, base: string): void {
  reply.clearCookie(cookieName(config, base), {
    path: '/',
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: 'lax',
  });
}

export function readCookie(
  config: AppConfig,
  request: FastifyRequest,
  base: string,
): string | undefined {
  const value = request.cookies[cookieName(config, base)];
  return value && value.length <= 200 ? value : undefined;
}

/**
 * Orígenes propios de la tienda: su dirección pública y, si se configuró aparte, la de las
 * llaves de acceso (en producción es la misma; en pruebas locales, localhost).
 */
function expectedOrigins(config: AppConfig, request: FastifyRequest): string[] {
  const base = config.publicBaseUrl
    ? new URL(config.publicBaseUrl).origin
    : `${request.protocol}://${request.host}`;
  return config.passkey && config.passkey.origin !== base ? [base, config.passkey.origin] : [base];
}

/**
 * CSRF para peticiones que modifican estado: cabecera personalizada obligatoria (un formulario
 * de otro sitio no puede añadirla sin CORS) + Origin y Sec-Fetch-Site del mismo origen.
 */
function assertSameOriginWrite(config: AppConfig, request: FastifyRequest): void {
  if (SAFE_METHODS.has(request.method)) return;
  const route = request.routeOptions.url;
  if (route && CSRF_EXEMPT_ROUTE_PREFIXES.some((prefix) => route.startsWith(prefix))) return;
  const reject = () =>
    new AppError('CSRF_REJECTED', 403, 'Solicitud rechazada por seguridad. Recarga la página.');
  if (request.headers[CSRF_HEADER] !== '1') throw reject();
  const origin = request.headers.origin;
  if (origin !== undefined && !expectedOrigins(config, request).includes(origin)) throw reject();
  const site = request.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') throw reject();
}

export async function registerSecurity(app: FastifyInstance, config: AppConfig): Promise<void> {
  await app.register(fastifyCookie);
  await app.register(fastifyHelmet, {
    // Fuentes de Google: hoja de estilos y archivos de fuente. Sin scripts de terceros:
    // el pago con Mercado Pago es una redirección de página completa (Checkout Pro).
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'none'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        scriptSrc: ["'self'"],
        // 'unsafe-inline' solo para estilos: el marcado heredado usa atributos style.
        styleSrc: ["'self'", "'unsafe-inline'"],
        // Fuentes propias (/fonts): ningún tercero recibe la IP del visitante al cargar la página.
        fontSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        // Video corto de la foto de perfil: el navegador lo lee en local (blob:) para tomar sus
        // fotogramas; nunca se sube ni se reproduce video de otro origen.
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        ...(config.secureCookies ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    crossOriginEmbedderPolicy: false,
    // Igual que frame-ancestors 'none': la tienda no se incrusta ni en sí misma (anti-clickjacking
    // también en navegadores que solo leen X-Frame-Options).
    xFrameOptions: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    strictTransportSecurity: config.secureCookies
      ? { maxAge: 31_536_000, includeSubDomains: true }
      : false,
  });
  app.addHook('onSend', async (_request, reply) => {
    reply.header('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  });
  // En memoria del proceso: válido para UNA instancia. Con varias instancias hace falta un
  // almacén compartido (ver docs/PLAN-ARQUITECTURA.md).
  // Límite global por IP para TODAS las rutas (estáticos y 404 incluidos); las rutas sensibles
  // tienen además su propio límite, más estricto (RATE_LIMITS).
  await app.register(fastifyRateLimit, {
    global: true,
    max: config.rateLimitGlobalPerMinute,
    timeWindow: '1 minute',
    errorResponseBuilder: (_request, context) =>
      new AppError(
        'RATE_LIMITED',
        429,
        `Demasiadas solicitudes. Espera ${Math.ceil(context.ttl / 1000)} s.`,
      ),
  });
  app.addHook('preValidation', async (request) => {
    if (
      containsNullCharacter(request.body) ||
      containsNullCharacter(request.query) ||
      containsNullCharacter(request.params)
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'La solicitud contiene caracteres no permitidos.',
      );
    }
  });
  app.addHook('preHandler', async (request) => assertSameOriginWrite(config, request));
}

/** Límites por ruta (por IP). */
export const RATE_LIMITS = {
  checkout: { max: 10, timeWindow: '10 minutes' },
  pay: { max: 20, timeWindow: '10 minutes' },
  orderRead: { max: 120, timeWindow: '1 minute' },
  orderWrite: { max: 30, timeWindow: '10 minutes' },
  auth: { max: 20, timeWindow: '10 minutes' },
  mfa: { max: 10, timeWindow: '10 minutes' },
  webhook: { max: 600, timeWindow: '1 minute' },
  admin: { max: 300, timeWindow: '1 minute' },
  catalog: { max: 120, timeWindow: '1 minute' },
  /** Bajo a propósito: frena la enumeración de UIDs ajenos. */
  playerLookup: { max: 20, timeWindow: '10 minutes' },
  /** Verificación pública de comprobantes: bajo para que nadie pruebe códigos a ciegas. */
  receiptVerify: { max: 10, timeWindow: '10 minutes' },
  /** Nombre de usuario: se pide al abrir la tienda (y lo crea al azar la primera vez). */
  profile: { max: 30, timeWindow: '10 minutes' },
  /** Cambiar el nombre de usuario, la visibilidad o quitar la foto. */
  profileWrite: { max: 10, timeWindow: '10 minutes' },
  /** Subir una foto de perfil: cada una se procesa con `sharp` (CPU). */
  avatarWrite: { max: 10, timeWindow: '10 minutes' },
  /** Ver fotos de perfil (la cabecera, el perfil y las reseñas las piden). */
  avatarRead: { max: 240, timeWindow: '1 minute' },
  /** Perfiles públicos por nombre: frena que alguien recorra nombres de usuario. */
  publicProfile: { max: 60, timeWindow: '10 minutes' },
} as const;
