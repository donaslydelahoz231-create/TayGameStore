# Decisiones de arquitectura (ADR)

Cada decisión que cuesta revertir queda escrita: contexto, decisión, consecuencias y cuándo
revisarla. Una decisión no se borra: si cambia, se escribe otra que la reemplaza.

| ADR | Decisión | Estado |
|---|---|---|
| [0001](0001-monolito-modular.md) | Monolito modular en un solo proceso | Vigente |
| [0002](0002-postgresql-fuente-de-verdad.md) | PostgreSQL como fuente de verdad, con reglas en la base | Vigente |
| [0003](0003-puertos-y-adaptadores.md) | Proveedores externos detrás de puertos | Vigente |
| [0004](0004-autoridad-de-pago.md) | Solo Mercado Pago o el dueño confirman un pago | Vigente |
| [0005](0005-frontend-sin-framework.md) | Frontend en módulos JS sin framework | Vigente |
| [0006](0006-reglas-de-dependencias-verificadas.md) | Reglas de dependencias verificadas por una prueba | Vigente |

Plantilla: copia un ADR, numera el siguiente y enlázalo en esta tabla y en
[ARQUITECTURA.md](../ARQUITECTURA.md).
