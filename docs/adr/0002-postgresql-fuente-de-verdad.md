# ADR 0002: PostgreSQL como fuente de verdad, con reglas en la base

- **Estado:** vigente · **Fecha:** 2026-11-29 (registra el principio 2 del plan v4)

## Contexto

Pedidos y pagos no pueden quedar en estados imposibles aunque el código tenga un error o lleguen
peticiones duplicadas.

## Decisión

PostgreSQL (Neon) guarda todo el estado. Las reglas críticas se repiten en la base: `CHECK` con el
vocabulario del dominio (`domain/vocabulary.ts`), `UNIQUE`, índices parciales, triggers (el pago es
del método del pedido) y auditoría solo de inserción. Migraciones SQL versionadas; en el plan
gratuito, solo aditivas.

## Consecuencias

- Un error del código choca con la base en vez de guardar datos inconsistentes.
- Cambiar una lista del vocabulario exige una migración.
- El navegador nunca es fuente de verdad: solo preferencias y favoritos.

## Revisar cuando

Haga falta un almacén con otro modelo (búsqueda, analítica) que no deba vivir en PostgreSQL.
