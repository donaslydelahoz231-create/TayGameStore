import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { actorOf, requireDeps } from '../../http/context.js';
import { RATE_LIMITS } from '../../plugins/security.js';
import { notFound, type ServiceDeps } from '../../services/context.js';
import {
  AVATAR_BODY_LIMIT,
  avatarUploadSchema,
  profileDetails,
  publicHandleSchema,
  publicProfile,
  readOwnAvatar,
  readPublicAvatar,
  removeAvatar,
  setAvatar,
  setVisibility,
  visibilitySchema,
  type StoredAvatar,
} from '../../services/profile-page.js';

export interface ProfileRoutesOptions {
  deps?: ServiceDeps | undefined;
}

/**
 * Envía la foto tal como la guardó el servidor (un WebP que él mismo codificó). Aun así, la
 * respuesta no puede interpretarse como otra cosa: tipo fijo, sin «sniffing», sin scripts ni
 * incrustación en otros sitios.
 */
export function sendAvatar(
  request: FastifyRequest,
  reply: FastifyReply,
  avatar: StoredAvatar | null,
  cache: 'private' | 'public',
) {
  if (!avatar) throw notFound();
  reply
    .header('cache-control', cache === 'public' ? 'public, max-age=300' : 'private, no-cache')
    .header('etag', avatar.etag)
    .header('x-content-type-options', 'nosniff')
    .header('content-security-policy', "default-src 'none'; sandbox")
    .header('cross-origin-resource-policy', 'same-origin')
    .header('content-disposition', 'inline; filename="foto.webp"');
  if (request.headers['if-none-match'] === avatar.etag) return reply.code(304).send();
  return reply.type('image/webp').send(avatar.bytes);
}

/**
 * «Mi perfil» (con sesión) y el perfil público (/perfil/<nombre>). Pedido del dueño, 2026-12-01;
 * ver docs/perfil-y-foto.md.
 */
export const profileRoutes: FastifyPluginAsync<ProfileRoutesOptions> = async (app, options) => {
  app.get(
    '/api/profile/details',
    { config: { rateLimit: RATE_LIMITS.profile } },
    async (request, reply) => {
      const deps = requireDeps(options.deps);
      reply.header('cache-control', 'no-store');
      return { profile: await profileDetails(deps, request.auth.user?.id) };
    },
  );

  app.patch(
    '/api/profile/visibility',
    { config: { rateLimit: RATE_LIMITS.profileWrite } },
    async (request, reply) => {
      const deps = requireDeps(options.deps);
      const { visibility } = visibilitySchema.parse(request.body);
      reply.header('cache-control', 'no-store');
      return { visibility: await setVisibility(deps, actorOf(request, 'customer'), visibility) };
    },
  );

  app.get(
    '/api/profile/avatar',
    { config: { rateLimit: RATE_LIMITS.avatarRead } },
    async (request, reply) => {
      const deps = requireDeps(options.deps);
      return sendAvatar(
        request,
        reply,
        await readOwnAvatar(deps, request.auth.user?.id),
        'private',
      );
    },
  );

  // Solo esta ruta acepta un cuerpo grande (la foto en base64); el resto de la API, 64 KB.
  app.put(
    '/api/profile/avatar',
    { bodyLimit: AVATAR_BODY_LIMIT, config: { rateLimit: RATE_LIMITS.avatarWrite } },
    async (request, reply) => {
      const deps = requireDeps(options.deps);
      const input = avatarUploadSchema.parse(request.body);
      reply.header('cache-control', 'no-store');
      return { avatar: await setAvatar(deps, actorOf(request, 'customer'), input) };
    },
  );

  app.delete(
    '/api/profile/avatar',
    { config: { rateLimit: RATE_LIMITS.profileWrite } },
    async (request, reply) => {
      const deps = requireDeps(options.deps);
      await removeAvatar(deps, actorOf(request, 'customer'));
      reply.header('cache-control', 'no-store');
      return { avatar: null };
    },
  );

  // Perfil público: el mismo 404 si no existe, es privado o es de un invitado.
  app.get(
    '/api/public/profiles/:handle',
    { config: { rateLimit: RATE_LIMITS.publicProfile } },
    async (request, reply) => {
      const deps = requireDeps(options.deps);
      const parsed = publicHandleSchema.safeParse(request.params);
      if (!parsed.success) throw notFound();
      reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex');
      return { profile: await publicProfile(deps, parsed.data.handle) };
    },
  );

  app.get(
    '/api/public/profiles/:handle/avatar',
    { config: { rateLimit: RATE_LIMITS.avatarRead } },
    async (request, reply) => {
      const deps = requireDeps(options.deps);
      const parsed = publicHandleSchema.safeParse(request.params);
      if (!parsed.success) throw notFound();
      return sendAvatar(request, reply, await readPublicAvatar(deps, parsed.data.handle), 'public');
    },
  );
};
