# ADR 0006: Reglas de dependencias verificadas por una prueba

- **Estado:** vigente · **Fecha:** 2026-11-29

## Contexto

La arquitectura escrita se degrada si nada la vigila. El 29-11 el dominio dependía de la base de
datos (el vocabulario vivía en `db/schema.ts`) y 17 servicios dependían de la capa HTTP (el error de
aplicación vivía en `plugins/errors.ts`).

## Decisión

- El vocabulario del negocio vive en `domain/vocabulary.ts`; el esquema lo usa y lo reexporta.
- `AppError` vive en `domain/errors.ts`; la capa HTTP lo traduce y lo reexporta.
- Los servicios dependen de `AppLogger` (`lib/logger.ts`), no del logger de Fastify.
- `tests/unit/arquitectura.test.ts` revisa todas las importaciones contra la tabla de capas de
  [ARQUITECTURA.md §4](../ARQUITECTURA.md) en cada ejecución de pruebas y en la CI. Las excepciones
  que quedan están en la prueba, con su motivo, y la lista solo puede disminuir.

## Consecuencias

- Una dependencia prohibida falla la CI con el archivo y la capa.
- Las reexportaciones mantienen funcionando los imports antiguos mientras se migran.

## Revisar cuando

Se agregue una capa nueva: primero la tabla de este documento y la prueba, después el código.
