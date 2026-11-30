# ADR 0003: Proveedores externos detrás de puertos

- **Estado:** vigente · **Fecha:** 2026-11-29 (registra el §5 del plan v4)

## Contexto

Los proveedores cambian (CallMeBot dejó de aceptar usuarios y llegó Green-API; Mercado Pago se
apagó para pagos nuevos) y no se pueden llamar en las pruebas.

## Decisión

Cada proveedor es un adaptador de un puerto pequeño: `PaymentGateway`, `PlayerVerifier`,
`TopupProvider`, `Mailer`, `OwnerWhatsApp`, `OrderSheetLog`, `OrderEventSink`, `GoogleClient`,
`SocialClient`. Los servicios reciben el puerto por `ServiceDeps`; la raíz de composición elige el
adaptador según la configuración. Los dobles de prueba viven solo en `tests/`.

## Consecuencias

- Cambiar de proveedor no toca el dominio ni las máquinas de estado.
- Las pruebas de integración usan la base real y proveedores simulados.
- Cada adaptador valida su propia configuración y nunca registra credenciales.

## Revisar cuando

Un proveedor obligue a un flujo que no cabe en su puerto: se amplía el puerto, no se salta.
