/**
 * Lo que la aplicación necesita de un logger estructurado: un objeto con el contexto y un mensaje
 * fijo. Pino y el logger de Fastify lo cumplen sin adaptarlos; los servicios dependen de esta
 * interfaz y no de Fastify (inversión de dependencias, docs/ARQUITECTURA.md §4).
 */
export interface LogFn {
  (obj: object, msg?: string): void;
  (msg: string): void;
}

export interface AppLogger {
  info: LogFn;
  warn: LogFn;
  error: LogFn;
}
