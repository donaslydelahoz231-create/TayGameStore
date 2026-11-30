# Arquitectura de TayGameStore

- **Versión:** 5 (2026-11-29). Fuente viva de la arquitectura. El
  [plan v4](PLAN-ARQUITECTURA.md) (2026-10-05) queda como historia de las decisiones de diseño.
- **Cómo se mantiene:** cada cambio que mueva una capa, agregue un proveedor o cambie una regla
  actualiza este documento y, si es una decisión, agrega un ADR en [`adr/`](adr/README.md).
- **Marcas:** `VERIFICADO` (hay prueba o evidencia), `NO VERIFICADO` (falta evidencia),
  `PROPUESTO` (no existe todavía).

## 1. Qué es

Tienda de recargas de Free Fire por ID para Colombia. El cliente elige paquetes, confirma su ID y
paga; el dueño confirma el pago y entrega. Un solo dueño opera la tienda desde un panel privado y
una hoja de Google.

Principios (vienen del plan v4 y siguen vigentes):

1. **El navegador muestra; el servidor decide** precios, totales, estados, permisos y pagos.
2. **PostgreSQL es la fuente de verdad.** El navegador solo guarda preferencias y favoritos.
3. **Ningún pago se da por hecho sin su autoridad:** Mercado Pago (webhook firmado + consulta) o
   el dueño (transferencia Nequi vista en su app). Ante la duda: revisión, nunca adivinar.
4. **Nada se inventa:** APIs, proveedores y credenciales solo con documentación oficial.
5. **Simplicidad operativa:** un proceso, mismo origen, sin colas ni servicios extra mientras no
   haga falta (ver §9, disparadores para escalar).

## 2. Contexto (nivel 1)

```mermaid
flowchart LR
  cliente([Cliente]) -- navegador --> tienda[TayGameStore]
  dueno([Dueño]) -- panel privado + hoja --> tienda
  tienda -- OAuth --> google[Google / Facebook]
  tienda -- Checkout Pro + webhook --> mp[Mercado Pago]
  tienda -- filas y órdenes del dueño --> sheets[Google Sheets]
  tienda -. aviso opcional .-> wa[WhatsApp: Green-API / CallMeBot]
  cliente -. pedido escrito .-> waCliente[WhatsApp del cliente]
  tienda -. correo opcional .-> smtp[SMTP]
```

| Sistema externo | Para qué | Estado |
|---|---|---|
| Google OAuth | Acceso de clientes y del dueño | `VERIFICADO` en producción (golive) |
| Facebook | Acceso de clientes | Sin credenciales en Render |
| Mercado Pago | Pagos con tarjeta, PSE, Efecty | Pagos nuevos apagados por decisión del dueño (`MERCADOPAGO_NEW_PAYMENTS`) |
| Nequi (manual) | Transferencia que confirma el dueño | Activo |
| Google Sheets | Pedidos en vivo, pagos pendientes y órdenes del dueño | Activo |
| WhatsApp (Green-API) | Aviso «Pedido pagado» al dueño | Programado; sin variables en Render |

## 3. Contenedores (nivel 2)

```mermaid
flowchart TB
  subgraph Navegador
    web[Tienda: módulos JS + Vite]
    admin[Panel privado: admin.js]
  end
  subgraph Render["Render (plan gratuito, 1 instancia)"]
    api[Fastify 5: API /api/* y /auth/*, sirve el frontend]
    jobs[Planificador interno: 8 tareas con bloqueo de Postgres]
  end
  db[(PostgreSQL en Neon)]
  gh[GitHub Actions: CI, CodeQL, vigilancia]
  web -- HTTPS, mismo origen --> api
  admin -- HTTPS, sesión + 2 pasos --> api
  api --> db
  jobs --> db
  gh -- pruebas y chequeos --> api
```

- **Mismo origen**: el servidor sirve el frontend compilado; no hay CORS.
- **Planificador** en el mismo proceso: vencer pedidos, conciliar pagos, enviar avisos,
  reintentar eventos, liberar reclamos, recargas, sellar la auditoría y limpiar. Cada tarea toma
  un `pg_try_advisory_lock`: aunque hubiera varias instancias, una sola la ejecuta.

## 4. Capas del backend y reglas de dependencia

Arquitectura en capas con **puertos y adaptadores**: el núcleo no conoce HTTP, la base de datos
ni a los proveedores; los detalles dependen del núcleo.

```mermaid
flowchart TB
  modules[modules: rutas HTTP] --> services
  http[http + plugins: sesión, errores, seguridad] --> services
  services[services: casos de uso y transacciones] --> domain
  services --> db[db: esquema y migraciones]
  services -- puertos --> integrations[integrations: adaptadores externos]
  db --> domain
  integrations --> domain
  domain[domain: reglas, estados, vocabulario, errores]
```

| Capa (`src/server/…`) | Responsabilidad | Puede depender de |
|---|---|---|
| `app.ts`, `bootstrap.ts`, `index.ts`, `cli/` | Raíz de composición: arma e inyecta todo | Todas |
| `modules/` | Rutas: validan con Zod, llaman a servicios, responden | services, http, plugins, integrations (tipos de puertos), domain, config, lib, shared |
| `http/`, `plugins/` | Sesión, CSRF, límites, escudo, manejo de errores | services, domain, config, lib, shared |
| `services/` | Casos de uso, transacciones, máquinas de estado aplicadas | domain, db, integrations (puertos), config, lib, shared |
| `integrations/` | Adaptadores: Mercado Pago, Google, hoja, WhatsApp, correo | domain, config, lib, shared |
| `db/` | Tablas, CHECK, índices, cliente | domain, config, lib, shared |
| `config/` | Variables validadas al arrancar | domain, lib, shared |
| `domain/` | Reglas puras: precios, estados, transiciones, vocabulario, `AppError` | lib, shared |
| `lib/` | Utilidades sin negocio (cripto, tiempo, logger, xlsx) | shared |
| `src/shared/` | Contrato compartido con el navegador (códigos de error) | — |
| `src/web/` | Navegador | shared (nunca el servidor) |

**Verificado por** [`tests/unit/arquitectura.test.ts`](../tests/unit/arquitectura.test.ts): analiza
todas las importaciones en cada ejecución de las pruebas y de la CI; además prohíbe Fastify,
Drizzle, `pg` y Zod en el dominio, y Fastify en los servicios. Las excepciones que quedan (§12, D3)
están escritas en la prueba y solo pueden disminuir.

**Decisión consciente:** no hay capa de repositorios. Los servicios consultan con Drizzle (SQL
parametrizado y tipado) dentro de sus transacciones. Con un solo almacén y consultas propias de
cada caso de uso, un repositorio por tabla solo agregaría pasos. Se revisa si llega un segundo
almacén o consultas compartidas entre muchos servicios ([ADR 0001](adr/0001-monolito-modular.md)).

## 5. Patrones de diseño en uso (con su motivo)

| Patrón | Dónde | Por qué |
|---|---|---|
| Puertos y adaptadores | `PaymentGateway`, `PlayerVerifier`, `TopupProvider`, `Mailer`, `OwnerWhatsApp`, `OrderSheetLog`, `OrderEventSink`, `GoogleClient`, `SocialClient` | Cambiar o simular un proveedor sin tocar el dominio; dobles de prueba solo en `tests/` |
| Inyección de dependencias | `ServiceDeps` (`services/context.ts`), `buildApp()` | Pruebas con base real y proveedores simulados; sin estado global |
| Máquina de estados | `domain/state-machines.ts`, `domain/order-states.ts` | Solo transiciones permitidas, con evento de auditoría |
| Bloqueo optimista (CAS) | `UPDATE … WHERE status = <esperado>` en servicios | Dos pestañas o un webhook repetido no cobran ni entregan dos veces |
| Idempotencia | Claves en checkout y webhooks | Reintentos seguros del navegador y de Mercado Pago |
| Bandeja de salida (outbox) | Tabla de notificaciones + tarea `sendNotifications` con reintentos | Un aviso que falla (hoja, WhatsApp, correo) no tumba el pedido ni se pierde |
| Tarea única con bloqueo | `pg_try_advisory_lock` en el planificador | Lista para varias instancias sin duplicar trabajo |
| Auditoría solo de inserción | Trigger en `audit_events` + sellado | Evidencia que nadie puede reescribir |
| Interruptores de función | `CHECKOUT_ENABLED`, `PAYMENTS_ENABLED`, `MERCADOPAGO_NEW_PAYMENTS`, `ORDER_CHANNEL` | Apagar un camino sin desplegar código |

Patrones que **no** se usan a propósito: microservicios, colas externas, CQRS/event sourcing,
caché distribuida. Hoy no resuelven un problema real (§9 dice cuándo sí).

## 6. SOLID en este código

| Principio | Cómo se cumple | Dónde falta (deuda, §12) |
|---|---|---|
| Responsabilidad única | Un servicio por área (pedidos, pagos, Nequi, inventario…) | `services/notifications.ts` (1.619 líneas: bandeja, correo, filas de 3 hojas, textos de WhatsApp) → D5 |
| Abierto/cerrado | Proveedor nuevo = adaptador nuevo del mismo puerto | Canales de aviso con `switch` por tipo → D5 |
| Sustitución de Liskov | Los dobles de prueba cumplen los mismos puertos que los reales | — |
| Segregación de interfaces | Puertos pequeños (`Mailer.send`, `OwnerWhatsApp.send`) | — |
| Inversión de dependencias | El dominio define el vocabulario y el error; base de datos, configuración y adaptadores dependen de él (verificado) | D3 |

## 7. Datos

- **PostgreSQL 18 en Neon**, 24 tablas, 28 migraciones SQL versionadas (`src/server/db/migrations`),
  solo aditivas en el plan gratuito (se aplican en el build). Dinero en enteros COP.
- Las reglas críticas también las impone la base: `CHECK` con el vocabulario del dominio,
  `UNIQUE`, índices parciales, trigger «el pago es del método del pedido», auditoría append-only.
- Rol de la aplicación con privilegios mínimos ([base-datos-rol-minimo.md](base-datos-rol-minimo.md)).
- Pruebas de calidad de la base: índices de claves foráneas, planes con índice y deriva entre el
  esquema y las migraciones (`tests/integration/database-quality.test.ts`).

## 8. API y frontend

- **API**: 73 rutas Fastify bajo `/api/*` y `/auth/*`, validadas con Zod. Errores con un solo
  formato `{ error: { code, message, requestId } }` y códigos estables en `src/shared/errors.ts`.
  CSRF, límites por IP, escudo anti-abuso con bloqueo escalonado, cuerpo de 64 KiB como máximo.
  Sin versión en la URL: el único cliente es el propio frontend, que se despliega junto.
- **Frontend**: módulos ES sin framework, compilados con Vite ([ADR 0005](adr/0005-frontend-sin-framework.md)).
  `src/web/js/store/` con estado, API y render; 38 módulos en `features/`; 58 capas de CSS
  ordenadas por prefijo. Panel privado aparte (`admin.html` + `admin.js`) en una dirección secreta.
  Todo texto variable pasa por `esc()` antes de `innerHTML`.

## 9. Despliegue y escalabilidad

- **Hoy:** Render plan gratuito, 1 instancia en Virginia, `healthCheckPath: /api/ready`. Cada push
  a `claude/taygamestore-production-pfctbn` despliega (`[skip render]` para documentación).
  Neon con autosuspensión.
- **Límites conocidos:** el plan gratuito duerme la tienda sin tráfico y el primer cliente espera el
  arranque; Neon suspendido tarda en responder (el 27-11 un corte de conexión hizo fallar las 8
  tareas a la vez, que se recuperaron solas); el límite de peticiones vive en memoria, así que con
  2 instancias se contaría por separado.

| Señal (cuándo escalar) | Acción |
|---|---|
| Clientes reales esperan el arranque o hay ventas diarias | Plan `starter` de Render (no duerme, despliegue sin corte, migraciones en `preDeployCommand`) |
| Más de 1 instancia | Límite de peticiones con almacén compartido (Postgres) antes de subir `numInstances` |
| Consultas lentas en Neon (`list_slow_queries`) | Índices o plan de cómputo mayor; nunca caché antes de medir |
| Más de un operador | Roles en el panel (hoy hay un solo dueño) |

## 10. Calidad: pruebas y CI

| Nivel | Qué cubre | Cifra (2026-11-29) |
|---|---|---|
| Unitarias y API | Dominio, configuración, textos, reglas de arquitectura | 447 |
| Integración (PostgreSQL real) | Pedidos, pagos, Nequi, seguridad, acceso, fuzzing de la API, calidad de la base | 338 |
| Navegador (Playwright) | Comportamiento, accesibilidad (axe), dispositivos, manipulación | 183 Chromium, 181 WebKit, Firefox en CI |

CI (`.github/workflows/ci.yml`): formato, ESLint, TypeScript, unitarias, integración, e2e en los
tres motores, `npm audit`, gitleaks y CodeQL. La cobertura de líneas **no se mide** todavía (§12, D6).

## 11. Observabilidad y monitoreo

Lo que hay: registros JSON (pino) con datos sensibles redactados y un campo `alert` para lo que
importa; auditoría en la base; `/api/health` y `/api/ready` (con la base); `golive:check` y la prueba
de humo; chequeos programados en GitHub Actions; avisos al dueño (hoja y, si se configura, WhatsApp).

**Hueco medido (29-11):** GitHub retrasa y salta los flujos programados de este repositorio. En 24 h
«Mantener la tienda activa» (cada 10 min) corrió 3 de 144 veces y «Vigilancia» (cada 30 min) 4 de
48. Una caída puede pasar horas sin detectarse por esa vía.

## 12. Deuda técnica y hoja de ruta

| ID | Deuda | Impacto | Fase |
|---|---|---|---|
| D1 | ~~`services/auth.ts` y `social.ts` importaban `AppError` desde la capa HTTP~~ | Corregido el 2026-11-30 (`domain/errors.ts`) | — |
| D2 | ~~`modules/auth/routes.ts` tomaba `SocialProvider` de `db/`~~ | Corregido el 2026-11-30 (`domain/vocabulary.ts`) | — |
| D3 | `config/env.ts` usa la función del adaptador de Green-API | Bajo | 2 |
| D4 | ~~Los servicios usaban el logger de Fastify~~ | Corregido: interfaz `AppLogger` (`lib/logger.ts`) | — |
| D5 | `notifications.ts` concentra 4 responsabilidades | Medio: cambios riesgosos en avisos | 2 |
| D6 | Sin medición de cobertura | Medio: no se ve qué queda sin probar | 2 |
| D7 | Monitoreo externo que no dependa de GitHub | Alto: caídas sin detectar | 1 |

**Fase 1 (ahora):** reglas de arquitectura verificadas (hecho), vocabulario y errores en el dominio
(hecho), monitor externo de disponibilidad sobre `/api/health` cada 5 minutos (lo crea el dueño:
UptimeRobot o Better Stack, gratis, con aviso al correo o a Telegram), D1 y D2 (hecho).

**Fase 2:** dividir `notifications.ts` con el patrón Estrategia (un remitente por canal: correo, hoja,
WhatsApp y webhook, más una bandeja común) sin cambiar su comportamiento, protegido por las pruebas
actuales; cobertura con umbral mínimo (después de los PR de Dependabot); D3.

**Fase 3 (cuando haya ventas reales):** plan `starter`, límite de peticiones en Postgres, métricas
de negocio en el panel (pedidos por estado y tiempo hasta la entrega) y alertas por tiempo de entrega.

## 13. Decisiones (ADR)

Índice en [`adr/README.md`](adr/README.md).
