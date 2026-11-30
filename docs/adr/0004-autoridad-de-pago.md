# ADR 0004: Solo Mercado Pago o el dueño confirman un pago

- **Estado:** vigente · **Fecha:** 2026-11-29 (registra los principios 3–5 del plan v4 y la
  decisión del dueño del 2026-11-18)

## Contexto

Un pago marcado por error se convierte en una recarga entregada sin cobrar. El navegador, el
regreso desde la pasarela o un aviso del cliente pueden mentir o repetirse.

## Decisión

- Mercado Pago: solo su webhook firmado más la consulta a su API confirman un pago.
- Nequi por transferencia: solo el dueño confirma, en el panel, después de ver el dinero en su app.
- El aviso «Ya transferí» y el mensaje de WhatsApp del cliente nunca confirman nada.
- Ante la duda, el pedido pasa a revisión; nunca se reintenta solo una operación de pago o de
  recarga cuyo resultado se desconoce.
- Hoy los pagos nuevos con Mercado Pago están apagados (`MERCADOPAGO_NEW_PAYMENTS`); la tienda
  ofrece solo Nequi (verificado en `/api/config`, 2026-11-29).

## Consecuencias

- Entrega con algo de espera mientras el dueño verifica.
- Nunca se simula un pago aprobado en producción (CLAUDE.md).

## Revisar cuando

Exista una API oficial de Nequi con credenciales (el método `nequi_push` está reservado).
