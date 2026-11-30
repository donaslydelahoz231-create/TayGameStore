import type { ErrorCode } from '../../shared/errors.js';

/**
 * Error de aplicación con código estable (`shared/errors.ts`). Lo lanzan los servicios del
 * dominio; la capa HTTP (`plugins/errors.ts`) lo traduce a la respuesta `{ error: { code,
 * message, requestId } }`. Vive aquí para que los servicios no dependan de Fastify ni de la capa
 * HTTP (docs/ARQUITECTURA.md, regla de dependencias).
 */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly statusCode: number,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'AppError';
  }
}
