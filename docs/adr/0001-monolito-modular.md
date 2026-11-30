# ADR 0001: Monolito modular en un solo proceso

- **Estado:** vigente · **Fecha:** 2026-11-29 (registra la decisión del plan v4, 2026-10-05)

## Contexto

Un solo dueño opera la tienda; el volumen es bajo y el hosting es el plan gratuito de Render
(1 instancia, se duerme sin tráfico). Cada servicio extra (cola, worker, caché) agrega costo,
configuración y puntos de falla.

## Decisión

Un proceso Node (Fastify) sirve el frontend, la API y el planificador interno. El código se separa
por capas y módulos (ver [ARQUITECTURA.md §4](../ARQUITECTURA.md)), no por servicios desplegados.
Sin capa de repositorios: los servicios consultan con Drizzle dentro de sus transacciones.

## Consecuencias

- Un despliegue, un registro de logs, transacciones locales sin coordinación distribuida.
- El planificador usa `pg_try_advisory_lock`: varias instancias no duplicarían tareas.
- Límite: el límite de peticiones vive en memoria; con más de una instancia hay que moverlo a un
  almacén compartido.

## Revisar cuando

Haya más de una instancia, una tarea que bloquee las peticiones (CPU alta sostenida) o un segundo
almacén de datos.
