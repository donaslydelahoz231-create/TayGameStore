# ADR 0005: Frontend en módulos JS sin framework

- **Estado:** vigente · **Fecha:** 2026-11-29 (registra el §6 del plan v4)

## Contexto

La tienda nació de un HTML con identidad visual propia que se debía conservar. Lo que hace es
acotado: catálogo, carrito, pedido, pago y seguimiento. La página debe cargar rápido en celulares.

## Decisión

Módulos ES nativos compilados con Vite: estado y API en `src/web/js/store/`, un módulo por función
en `features/`, CSS en capas ordenadas por prefijo. Todo texto variable pasa por `esc()` antes de
`innerHTML`. Sin React, Vue ni similares.

## Consecuencias

- Sin dependencias de framework ni su peso en el navegador.
- El estado y el render se coordinan a mano: lo sostienen las pruebas de navegador (comportamiento,
  accesibilidad, dispositivos) en tres motores.

## Revisar cuando

Trabajen varias personas en el frontend o aparezcan pantallas con mucho estado compartido (por
ejemplo, un panel con edición en vivo de varias entidades).
