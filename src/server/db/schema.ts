import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  ORDER_STATUSES,
  VERIFICATION_STATUSES,
  FREE_FIRE_SERVERS,
  PAYMENT_METHODS,
  NEQUI_TRANSFER_STATUSES,
  ATTEMPT_STATUSES,
  PAYMENT_STATUSES,
  FULFILLMENT_STATUSES,
  SOCIAL_PROVIDERS,
  type OrderStatus,
  type VerificationStatus,
  type FreeFireServer,
  type PaymentMethod,
  type NequiTransferStatus,
  type AttemptStatus,
  type PaymentStatus,
  type FulfillmentStatus,
  type SocialProvider,
  PAY_MEANS,
  type PayMeans,
} from '../domain/vocabulary.js';

/**
 * Esquema de TayGameStore. Dinero: enteros en pesos colombianos (COP) con moneda explícita.
 * Las reglas de negocio críticas se refuerzan con CHECK, UNIQUE e índices parciales.
 */

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const cop = (name: string) => bigint(name, { mode: 'number' });
/** Bytes (`bytea`): el controlador `pg` los entrega como Buffer. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/**
 * Vocabulario del negocio (estados, servidores, métodos de pago, redes): vive en el dominio
 * (`domain/vocabulary.ts`). El esquema lo usa para los CHECK y lo reexporta para los módulos que
 * aún lo importan desde aquí (ver docs/ARQUITECTURA.md, regla de dependencias).
 */
export {
  ORDER_STATUSES,
  VERIFICATION_STATUSES,
  FREE_FIRE_SERVERS,
  FREE_FIRE_SERVER_LABELS,
  PAYMENT_METHODS,
  NEQUI_TRANSFER_STATUSES,
  ATTEMPT_STATUSES,
  PAYMENT_STATUSES,
  FULFILLMENT_STATUSES,
  SOCIAL_PROVIDERS,
} from '../domain/vocabulary.js';
export type {
  OrderStatus,
  VerificationStatus,
  FreeFireServer,
  PaymentMethod,
  NequiTransferStatus,
  AttemptStatus,
  PaymentStatus,
  FulfillmentStatus,
  SocialProvider,
} from '../domain/vocabulary.js';

const inList = (column: string, values: readonly string[]) =>
  sql.raw(`${column} in (${values.map((value) => `'${value}'`).join(', ')})`);

export const users = pgTable(
  'users',
  {
    id: id(),
    /** Nulo en cuentas creadas con Discord o Facebook (sin Google vinculado). */
    googleSub: text('google_sub'),
    /** Solo correos verificados por el proveedor; nulo si no lo hay. */
    email: text('email'),
    emailVerified: boolean('email_verified').notNull(),
    name: text('name'),
    role: text('role').notNull().default('customer'),
    status: text('status').notNull().default('active'),
    /** Secreto TOTP cifrado (AES-256-GCM) con prefijo de versión de clave. */
    mfaSecretEnc: text('mfa_secret_enc'),
    mfaEnabledAt: timestamp('mfa_enabled_at', { withTimezone: true }),
    /** Último paso TOTP (30 s) aceptado: ese código y los anteriores ya no sirven. */
    mfaTotpLastStep: bigint('mfa_totp_last_step', { mode: 'number' }),
    /**
     * Contraseña con scrypt (`scrypt$N$r$p$sal$hash`); nunca en claro. Del dueño (panel) o de un
     * cliente que entra con correo o usuario y contraseña (pedido del dueño, 2026-12-01).
     */
    passwordHash: text('password_hash'),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('users_google_sub_key').on(t.googleSub),
    index('users_email_idx').on(t.email),
    // Una sola cuenta de cliente con contraseña por correo (el correo se guarda en minúsculas).
    uniqueIndex('users_customer_password_email_key')
      .on(t.email)
      .where(sql`role = 'customer' and password_hash is not null`),
    check('users_role_check', inList('role', ['customer', 'admin'])),
    check('users_status_check', inList('status', ['active', 'disabled'])),
  ],
);

/**
 * Enlaces de un solo uso de las cuentas con contraseña: activar la cuenta (24 h) y restablecer la
 * contraseña (30 min). Solo se guarda el hash del token; el token viaja en el correo, en el
 * fragmento (#) del enlace, que el navegador no envía al servidor ni a los registros.
 */
export const accountTokens = pgTable(
  'account_tokens',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: text('purpose').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('account_tokens_token_hash_key').on(t.tokenHash),
    index('account_tokens_user_idx').on(t.userId, t.purpose),
    check('account_tokens_purpose_check', inList('purpose', ['verify_email', 'reset_password'])),
  ],
);

export const mfaRecoveryCodes = pgTable(
  'mfa_recovery_codes',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('mfa_recovery_codes_user_code_key').on(t.userId, t.codeHash)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    tokenHash: text('token_hash').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    isAdmin: boolean('is_admin').notNull().default(false),
    mfaVerifiedAt: timestamp('mfa_verified_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ipHash: text('ip_hash'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_key').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId),
    index('sessions_expires_idx').on(t.expiresAt),
  ],
);

/**
 * Equipos de confianza del panel (pedido del dueño, 2026-11-30: «no quiero que me pidas huella o
 * un código demasiado complejo»). Tras escribir el código de la app una vez en un equipo, ese
 * equipo entra solo con la contraseña (o Google) durante 30 días. Solo se guarda el hash del
 * token; el token viaja en una cookie HttpOnly. Cambiar la contraseña o «Olvidar equipos» los
 * revoca todos.
 */
export const adminTrustedDevices = pgTable(
  'admin_trusted_devices',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    userAgent: text('user_agent'),
    ipHash: text('ip_hash'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('admin_trusted_devices_token_hash_key').on(t.tokenHash),
    index('admin_trusted_devices_user_idx').on(t.userId),
  ],
);

export const oauthStates = pgTable(
  'oauth_states',
  {
    stateHash: text('state_hash').primaryKey(),
    codeVerifier: text('code_verifier').notNull(),
    nonce: text('nonce').notNull(),
    purpose: text('purpose').notNull(),
    provider: text('provider').notNull().default('google'),
    /** Vinculación: usuario con sesión que inició el flujo (la identidad se añade a él). */
    linkUserId: uuid('link_user_id').references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('oauth_states_link_user_idx')
      .on(t.linkUserId)
      .where(sql`${t.linkUserId} is not null`),
    check('oauth_states_purpose_check', inList('purpose', ['customer', 'admin', 'link'])),
    check('oauth_states_provider_check', inList('provider', ['google', ...SOCIAL_PROVIDERS])),
  ],
);

/**
 * Identidades de Discord y Facebook vinculadas a un usuario. Una identidad pertenece a un solo
 * usuario; nunca se vincula por coincidencia de correo (evita el secuestro de cuentas).
 */
export const userIdentities = pgTable(
  'user_identities',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').$type<SocialProvider>().notNull(),
    subject: text('subject').notNull(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('user_identities_provider_subject_key').on(t.provider, t.subject),
    uniqueIndex('user_identities_user_provider_key').on(t.userId, t.provider),
    check('user_identities_provider_check', inList('provider', SOCIAL_PROVIDERS)),
  ],
);

export const CUSTOMER_PROFILE_KINDS = ['guest', 'account'] as const;
export type CustomerProfileKind = (typeof CUSTOMER_PROFILE_KINDS)[number];

/**
 * Visibilidad del perfil de una cuenta (decisión del dueño, 2026-12-01: público al inicio). Público:
 * su nombre de usuario, su foto y «miembro desde» se ven en /perfil/<nombre> y junto a sus reseñas.
 * Privado: solo lo ven el propio cliente y el dueño de la tienda. Nunca el correo ni el nombre real.
 */
export const PROFILE_VISIBILITIES = ['public', 'private'] as const;
export type ProfileVisibility = (typeof PROFILE_VISIBILITIES)[number];

/**
 * Nombre de usuario (alias) de cada cliente en la tienda, invitado o con cuenta. Nace al azar y
 * el cliente lo puede cambiar. Es un alias público: nunca el nombre real ni el correo. Se registra
 * en la pestaña «Usuarios» de la hoja de Google (`sheet_version` > `sheet_synced_version` = la
 * fila de la hoja está por escribir o reescribir).
 */
export const customerProfiles = pgTable(
  'customer_profiles',
  {
    id: id(),
    /** Código estable de la fila en la hoja (el nombre cambia; el código no). */
    code: text('code').notNull(),
    kind: text('kind').$type<CustomerProfileKind>().notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    /** Hash de la cookie del navegador invitado (nunca la cookie). */
    guestHash: text('guest_hash'),
    handle: text('handle').notNull(),
    /** `handle` en minúsculas: dos clientes no pueden tener el mismo nombre. */
    handleKey: text('handle_key').notNull(),
    renames: integer('renames').notNull().default(0),
    renamedAt: timestamp('renamed_at', { withTimezone: true }),
    visibility: text('visibility').$type<ProfileVisibility>().notNull().default('public'),
    /** Hash de la IP que creó el perfil invitado (tope de perfiles por IP; nunca la IP). */
    createdIpHash: text('created_ip_hash'),
    sheetVersion: integer('sheet_version').notNull().default(1),
    sheetSyncedVersion: integer('sheet_synced_version').notNull().default(0),
    sheetAttempts: integer('sheet_attempts').notNull().default(0),
    sheetNextAttemptAt: timestamp('sheet_next_attempt_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Mientras una pasada escribe la fila, nadie más la toma (aunque el cliente la cambie). */
    sheetLeaseUntil: timestamp('sheet_lease_until', { withTimezone: true }),
    sheetLastError: text('sheet_last_error'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('customer_profiles_code_key').on(t.code),
    uniqueIndex('customer_profiles_handle_key').on(t.handleKey),
    uniqueIndex('customer_profiles_user_key')
      .on(t.userId)
      .where(sql`${t.userId} is not null`),
    uniqueIndex('customer_profiles_guest_key')
      .on(t.guestHash)
      .where(sql`${t.guestHash} is not null`),
    index('customer_profiles_guest_ip_idx')
      .on(t.createdIpHash, t.createdAt)
      .where(sql`${t.createdIpHash} is not null`),
    index('customer_profiles_sheet_due_idx')
      .on(t.sheetNextAttemptAt)
      .where(sql`${t.sheetSyncedVersion} < ${t.sheetVersion}`),
    check('customer_profiles_kind_check', inList('kind', CUSTOMER_PROFILE_KINDS)),
    check('customer_profiles_visibility_check', inList('visibility', PROFILE_VISIBILITIES)),
    check(
      'customer_profiles_owner_check',
      sql`(${t.kind} = 'account' and ${t.userId} is not null and ${t.guestHash} is null) or (${t.kind} = 'guest' and ${t.guestHash} is not null and ${t.userId} is null)`,
    ),
    check(
      'customer_profiles_handle_check',
      sql`${t.handle} ~ '^[A-Za-z][A-Za-z0-9_]{2,19}$' and ${t.handleKey} = lower(${t.handle})`,
    ),
    check('customer_profiles_code_check', sql`${t.code} ~ '^U-[0-9A-Z]{8}$'`),
    check(
      'customer_profiles_counters_check',
      sql`${t.renames} >= 0 and ${t.sheetAttempts} >= 0 and ${t.sheetSyncedVersion} >= 0 and ${t.sheetSyncedVersion} <= ${t.sheetVersion}`,
    ),
  ],
);

/** Tope de la foto ya procesada (WebP de 256 px): el servicio la reduce antes de guardarla. */
export const PROFILE_AVATAR_MAX_BYTES = 900 * 1024;

/**
 * Foto del perfil de una cuenta (pedido del dueño, 2026-12-01): imagen, GIF, foto animada o video
 * corto convertido en imagen animada. Siempre un WebP de 256 px vuelto a codificar por el
 * servidor (sin metadatos). Solo la ve su dueño. Se borra con el perfil.
 */
export const profileAvatars = pgTable(
  'profile_avatars',
  {
    profileId: uuid('profile_id')
      .primaryKey()
      .references(() => customerProfiles.id, { onDelete: 'cascade' }),
    data: bytea('data').notNull(),
    sha256: text('sha256').notNull(),
    animated: boolean('animated').notNull().default(false),
    byteSize: integer('byte_size').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      'profile_avatars_size_check',
      sql`${t.byteSize} > 0 and ${t.byteSize} <= ${sql.raw(String(PROFILE_AVATAR_MAX_BYTES))} and octet_length(${t.data}) = ${t.byteSize}`,
    ),
    check('profile_avatars_sha_check', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
  ],
);

/**
 * Llaves de acceso (passkeys, WebAuthn) del ADMINISTRADOR: huella, rostro o PIN del dispositivo,
 * sin contraseña ni proveedor externo. Solo se guarda la clave PÚBLICA de cada credencial.
 */
export const passkeys = pgTable(
  'passkeys',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Id de la credencial (base64url), tal como lo envía el navegador. */
    credentialId: text('credential_id').notNull(),
    /** Clave pública COSE (base64url). */
    publicKey: text('public_key').notNull(),
    /** Contador de firmas del autenticador (detecta clones si retrocede). */
    counter: bigint('counter', { mode: 'number' }).notNull().default(0),
    transports: text('transports'),
    deviceType: text('device_type').notNull(),
    backedUp: boolean('backed_up').notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('passkeys_credential_id_key').on(t.credentialId),
    index('passkeys_user_idx').on(t.userId),
    check('passkeys_device_type_check', inList('device_type', ['singleDevice', 'multiDevice'])),
    check('passkeys_counter_check', sql`${t.counter} >= 0`),
  ],
);

/** Reto de un solo uso (5 minutos) para registrar o usar una llave de acceso. */
export const webauthnChallenges = pgTable(
  'webauthn_challenges',
  {
    idHash: text('id_hash').primaryKey(),
    challenge: text('challenge').notNull(),
    purpose: text('purpose').notNull(),
    /** Cuenta a la que se añade la llave (activación inicial o sesión de administrador). */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    /** Id WebAuthn (base64url) de la cuenta nueva que se está creando. */
    webauthnUserId: text('webauthn_user_id'),
    displayName: text('display_name'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('webauthn_challenges_user_idx')
      .on(t.userId)
      .where(sql`${t.userId} is not null`),
    index('webauthn_challenges_expires_idx').on(t.expiresAt),
    check('webauthn_challenges_purpose_check', inList('purpose', ['setup', 'register', 'login'])),
  ],
);

/**
 * Consultas automáticas de jugador (UID → nickname/región) con un proveedor legítimo.
 * Solo vale para quien la hizo (`owner_key`) y caduca pronto: el checkout la exige vigente.
 */
export const playerLookups = pgTable(
  'player_lookups',
  {
    id: id(),
    ownerKey: text('owner_key').notNull(),
    game: text('game').notNull(),
    playerUid: text('player_uid').notNull(),
    provider: text('provider').notNull(),
    nickname: text('nickname').notNull(),
    region: text('region').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('player_lookups_owner_idx').on(t.ownerKey, t.createdAt),
    index('player_lookups_expires_idx').on(t.expiresAt),
    check('player_lookups_game_check', inList('game', ['freefire'])),
    check('player_lookups_uid_check', sql`${t.playerUid} ~ '^[0-9]{6,12}$'`),
  ],
);

export const products = pgTable(
  'products',
  {
    id: id(),
    sku: text('sku').notNull(),
    game: text('game').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    tag: text('tag').notNull().default(''),
    units: integer('units').notNull(),
    priceCop: cop('price_cop').notNull(),
    promoPriceCop: cop('promo_price_cop'),
    promoEndsAt: timestamp('promo_ends_at', { withTimezone: true }),
    active: boolean('active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('products_sku_key').on(t.sku),
    index('products_game_idx').on(t.game, t.active, t.sortOrder),
    check('products_game_check', inList('game', ['freefire'])),
    check('products_units_check', sql`${t.units} > 0`),
    check('products_price_check', sql`${t.priceCop} > 0 and ${t.priceCop} <= 1000000`),
    check(
      'products_promo_check',
      sql`${t.promoPriceCop} is null or (${t.promoPriceCop} > 0 and ${t.promoPriceCop} < ${t.priceCop})`,
    ),
  ],
);

export const orders = pgTable(
  'orders',
  {
    id: id(),
    publicRef: text('public_ref').notNull(),
    checkoutKey: text('checkout_key').notNull(),
    requestHash: text('request_hash').notNull(),
    status: text('status').$type<OrderStatus>().notNull(),
    game: text('game').notNull(),
    playerUid: text('player_uid').notNull(),
    /** Servidor declarado por el cliente (FREE_FIRE_SERVERS); null en pedidos anteriores. */
    playerServer: text('player_server').$type<FreeFireServer>(),
    customerName: text('customer_name').notNull(),
    customerEmail: text('customer_email').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    guestHash: text('guest_hash'),
    accessTokenHash: text('access_token_hash').notNull(),
    accessTokenKeyVersion: integer('access_token_key_version').notNull(),
    subtotalCop: cop('subtotal_cop').notNull(),
    discountCop: cop('discount_cop').notNull(),
    totalCop: cop('total_cop').notNull(),
    currency: text('currency').notNull().default('COP'),
    termsVersion: text('terms_version').notNull(),
    termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }).notNull(),
    verificationStatus: text('verification_status').$type<VerificationStatus>().notNull(),
    verifiedNickname: text('verified_nickname'),
    verifiedRegion: text('verified_region'),
    verificationNote: text('verification_note'),
    verifiedBy: uuid('verified_by').references(() => users.id, { onDelete: 'set null' }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    receiptCode: text('receipt_code').notNull(),
    /**
     * Número consecutivo del comprobante (1, 2, 3…), asignado cuando Mercado Pago aprueba el pago.
     * Junto con el código de verificación permite al dueño comprobar que un comprobante es real.
     */
    receiptNumber: integer('receipt_number'),
    /** Método de pago elegido (PAYMENT_METHODS); null mientras el cliente no elige. */
    paymentMethod: text('payment_method').$type<PaymentMethod>(),
    ipHash: text('ip_hash'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('orders_verified_by_idx')
      .on(t.verifiedBy)
      .where(sql`${t.verifiedBy} is not null`),
    uniqueIndex('orders_public_ref_key').on(t.publicRef),
    uniqueIndex('orders_checkout_key_key').on(t.checkoutKey),
    uniqueIndex('orders_receipt_number_key').on(t.receiptNumber),
    index('orders_status_expires_idx').on(t.status, t.expiresAt),
    index('orders_user_idx').on(t.userId, t.createdAt),
    index('orders_guest_idx').on(t.guestHash, t.createdAt),
    index('orders_email_idx').on(t.customerEmail, t.status),
    index('orders_uid_idx').on(t.playerUid, t.status),
    check('orders_status_check', inList('status', ORDER_STATUSES)),
    check('orders_verification_status_check', inList('verification_status', VERIFICATION_STATUSES)),
    check('orders_game_check', inList('game', ['freefire'])),
    check('orders_uid_check', sql`${t.playerUid} ~ '^[0-9]{6,12}$'`),
    check(
      'orders_player_server_check',
      sql`${t.playerServer} is null or ${inList('player_server', FREE_FIRE_SERVERS)}`,
    ),
    check('orders_currency_check', sql`${t.currency} = 'COP'`),
    check(
      'orders_payment_method_check',
      sql`${t.paymentMethod} is null or ${inList('payment_method', PAYMENT_METHODS)}`,
    ),
    check(
      'orders_totals_check',
      sql`${t.subtotalCop} > 0 and ${t.discountCop} >= 0 and ${t.totalCop} = ${t.subtotalCop} - ${t.discountCop} and ${t.totalCop} > 0 and ${t.totalCop} <= 1000000`,
    ),
    // Solo puede esperar pago una orden cuya identidad de jugador confirmó el cliente.
    check(
      'orders_payment_requires_confirmation_check',
      sql`${t.status} not in ('AWAITING_PAYMENT', 'PAID', 'DELIVERING', 'DELIVERED') or ${t.confirmedAt} is not null`,
    ),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    sku: text('sku').notNull(),
    name: text('name').notNull(),
    units: integer('units').notNull(),
    listPriceCop: cop('list_price_cop').notNull(),
    unitPriceCop: cop('unit_price_cop').notNull(),
    quantity: integer('quantity').notNull(),
    lineTotalCop: cop('line_total_cop').notNull(),
  },
  (t) => [
    index('order_items_product_idx').on(t.productId),
    uniqueIndex('order_items_order_product_key').on(t.orderId, t.productId),
    check('order_items_quantity_check', sql`${t.quantity} between 1 and 5`),
    check(
      'order_items_price_check',
      sql`${t.unitPriceCop} > 0 and ${t.unitPriceCop} <= ${t.listPriceCop}`,
    ),
    check('order_items_line_check', sql`${t.lineTotalCop} = ${t.unitPriceCop} * ${t.quantity}`),
  ],
);

export const paymentAttempts = pgTable(
  'payment_attempts',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    provider: text('provider').notNull().default('mercadopago'),
    status: text('status').$type<AttemptStatus>().notNull(),
    /**
     * Medio que eligió el cliente para este intento (null: sin preferencia). Si elige otro, se
     * cierra este intento y se crea otra preferencia: nunca se reutiliza la del medio anterior.
     */
    payMeans: text('pay_means').$type<PayMeans>(),
    idempotencyKey: text('idempotency_key').notNull(),
    preferenceId: text('preference_id'),
    checkoutUrl: text('checkout_url'),
    amountCop: cop('amount_cop').notNull(),
    currency: text('currency').notNull().default('COP'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastError: text('last_error'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('payment_attempts_idempotency_key').on(t.idempotencyKey),
    uniqueIndex('payment_attempts_preference_key').on(t.provider, t.preferenceId),
    // Máximo un intento de pago abierto por orden.
    uniqueIndex('payment_attempts_one_open_per_order')
      .on(t.orderId)
      .where(sql`${t.status} in ('CREATING', 'OPEN')`),
    check('payment_attempts_status_check', inList('status', ATTEMPT_STATUSES)),
    check(
      'payment_attempts_pay_means_check',
      sql`${t.payMeans} is null or ${inList('pay_means', PAY_MEANS)}`,
    ),
    check('payment_attempts_amount_check', sql`${t.amountCop} > 0`),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    attemptId: uuid('attempt_id').references(() => paymentAttempts.id),
    provider: text('provider').notNull().default('mercadopago'),
    providerPaymentId: text('provider_payment_id').notNull(),
    status: text('status').$type<PaymentStatus>().notNull(),
    providerStatus: text('provider_status').notNull(),
    providerStatusDetail: text('provider_status_detail'),
    /** Medio con el que se pagó según Mercado Pago (`payment_method_id`, p. ej. «pse», «visa»). */
    paymentMethodId: text('payment_method_id'),
    /** Tipo de medio según Mercado Pago (`payment_type_id`, p. ej. «bank_transfer», «credit_card»). */
    paymentTypeId: text('payment_type_id'),
    amountCop: cop('amount_cop').notNull(),
    currency: text('currency').notNull(),
    amountMatches: boolean('amount_matches').notNull(),
    /** true solo para el pago que pagó la orden (como mucho uno por orden). */
    isOrderPayment: boolean('is_order_payment').notNull().default(false),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('payments_attempt_idx')
      .on(t.attemptId)
      .where(sql`${t.attemptId} is not null`),
    uniqueIndex('payments_provider_payment_key').on(t.provider, t.providerPaymentId),
    uniqueIndex('payments_one_order_payment')
      .on(t.orderId)
      .where(sql`${t.isOrderPayment}`),
    index('payments_order_idx').on(t.orderId),
    index('payments_status_idx').on(t.status),
    check('payments_status_check', inList('status', PAYMENT_STATUSES)),
    check('payments_provider_check', inList('provider', PAYMENT_METHODS)),
  ],
);

/**
 * Transferencias a la cuenta Nequi del dueño (método `nequi_manual`), separadas de los pagos de
 * Mercado Pago. El cliente puede avisar que transfirió (4 últimos dígitos de su Nequi y, si
 * quiere, la referencia de su comprobante); solo el dueño confirma, después de ver el movimiento
 * en su app Nequi, con la referencia de ese movimiento. Confirmar crea el pago `nequi_manual` del
 * pedido. Una referencia de Nequi confirma un solo pedido. Nunca se guarda el celular completo.
 */
export const nequiTransfers = pgTable(
  'nequi_transfers',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    status: text('status').$type<NequiTransferStatus>().notNull(),
    /** 4 últimos dígitos del Nequi desde el que el cliente dice que transfirió. */
    senderLast4: text('sender_last4'),
    /** Referencia del comprobante que vio el cliente (opcional, solo ayuda a buscar). */
    customerReference: text('customer_reference'),
    reportedAt: timestamp('reported_at', { withTimezone: true }),
    /** Referencia del movimiento que el dueño vio en su app Nequi (al confirmar). */
    nequiReference: text('nequi_reference'),
    /** Monto que el dueño vio recibido (al confirmar). */
    amountCop: cop('amount_cop'),
    paymentId: uuid('payment_id').references(() => payments.id),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('nequi_transfers_order_idx').on(t.orderId),
    index('nequi_transfers_status_idx').on(t.status, t.reportedAt),
    index('nequi_transfers_payment_idx')
      .on(t.paymentId)
      .where(sql`${t.paymentId} is not null`),
    index('nequi_transfers_reviewed_by_idx')
      .on(t.reviewedBy)
      .where(sql`${t.reviewedBy} is not null`),
    // Un solo aviso abierto por pedido; una referencia de Nequi confirma un solo pedido.
    uniqueIndex('nequi_transfers_one_open_per_order')
      .on(t.orderId)
      .where(sql`${t.status} = 'REPORTED'`),
    uniqueIndex('nequi_transfers_reference_key')
      .on(t.nequiReference)
      .where(sql`${t.status} = 'CONFIRMED'`),
    check('nequi_transfers_status_check', inList('status', NEQUI_TRANSFER_STATUSES)),
    check(
      'nequi_transfers_last4_check',
      sql`${t.senderLast4} is null or ${t.senderLast4} ~ '^[0-9]{4}$'`,
    ),
    check(
      'nequi_transfers_references_check',
      sql`(${t.customerReference} is null or ${t.customerReference} ~ '^[A-Za-z0-9-]{4,40}$') and (${t.nequiReference} is null or ${t.nequiReference} ~ '^[A-Za-z0-9-]{4,40}$')`,
    ),
    check(
      'nequi_transfers_confirmed_check',
      sql`${t.status} <> 'CONFIRMED' or (${t.nequiReference} is not null and ${t.amountCop} > 0 and ${t.paymentId} is not null and ${t.reviewedAt} is not null)`,
    ),
    check(
      'nequi_transfers_rejected_check',
      sql`${t.status} <> 'REJECTED' or (${t.rejectionReason} is not null and ${t.reviewedAt} is not null)`,
    ),
  ],
);

export const paymentEvents = pgTable(
  'payment_events',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    provider: text('provider').notNull().default('mercadopago'),
    dedupeKey: text('dedupe_key').notNull(),
    requestId: text('request_id'),
    topic: text('topic').notNull(),
    resourceId: text('resource_id').notNull(),
    status: text('status').notNull().default('RECEIVED'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('payment_events_dedupe_key').on(t.provider, t.dedupeKey),
    index('payment_events_status_idx').on(t.status, t.receivedAt),
    check(
      'payment_events_status_check',
      inList('status', ['RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED']),
    ),
  ],
);

export const INVENTORY_STATUSES = ['AVAILABLE', 'ASSIGNED', 'USED', 'VOID'] as const;
export type InventoryStatus = (typeof INVENTORY_STATUSES)[number];

/**
 * Inventario de recargas: PIN comprados por el dueño a una red autorizada, uno por unidad de un
 * paquete. El código va cifrado (AES-256-GCM); `code_hash` (HMAC) evita cargar dos veces el
 * mismo PIN sin guardarlo en claro. Al empezar una entrega se asigna al pedido; al entregarla
 * queda usado.
 */
export const inventoryCodes = pgTable(
  'inventory_codes',
  {
    id: id(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    codeEnc: text('code_enc').notNull(),
    codeHash: text('code_hash').notNull(),
    status: text('status').$type<InventoryStatus>().notNull().default('AVAILABLE'),
    orderId: uuid('order_id').references(() => orders.id),
    costCop: cop('cost_cop'),
    source: text('source'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('inventory_codes_hash_key').on(t.codeHash),
    index('inventory_codes_stock_idx').on(t.productId, t.status, t.createdAt),
    index('inventory_codes_order_idx')
      .on(t.orderId)
      .where(sql`${t.orderId} is not null`),
    index('inventory_codes_created_by_idx')
      .on(t.createdBy)
      .where(sql`${t.createdBy} is not null`),
    check('inventory_codes_status_check', inList('status', INVENTORY_STATUSES)),
    check('inventory_codes_cost_check', sql`${t.costCop} is null or ${t.costCop} > 0`),
    // Asignado o usado ⇔ ligado a un pedido.
    check(
      'inventory_codes_order_check',
      sql`(${t.status} in ('ASSIGNED', 'USED')) = (${t.orderId} is not null)`,
    ),
  ],
);

export const fulfillments = pgTable(
  'fulfillments',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    mode: text('mode').notNull().default('manual'),
    status: text('status').$type<FulfillmentStatus>().notNull(),
    claimedBy: uuid('claimed_by').references(() => users.id, { onDelete: 'set null' }),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    deliveredBy: uuid('delivered_by').references(() => users.id, { onDelete: 'set null' }),
    evidence: text('evidence'),
    failureReason: text('failure_reason'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('fulfillments_claimed_by_idx')
      .on(t.claimedBy)
      .where(sql`${t.claimedBy} is not null`),
    index('fulfillments_delivered_by_idx')
      .on(t.deliveredBy)
      .where(sql`${t.deliveredBy} is not null`),
    uniqueIndex('fulfillments_order_key').on(t.orderId),
    index('fulfillments_status_idx').on(t.status, t.claimedAt),
    check('fulfillments_status_check', inList('status', FULFILLMENT_STATUSES)),
    check('fulfillments_mode_check', inList('mode', ['manual', 'provider'])),
    check(
      'fulfillments_claim_check',
      // La recarga directa (modo provider) la hace la tienda, sin operador que la reclame.
      sql`${t.status} not in ('CLAIMED', 'DELIVERING') or ${t.mode} = 'provider' or (${t.claimedBy} is not null and ${t.claimedAt} is not null)`,
    ),
    check(
      'fulfillments_delivered_check',
      sql`${t.status} <> 'DELIVERED' or (${t.evidence} is not null and ${t.deliveredAt} is not null)`,
    ),
  ],
);

export const TOPUP_STATUSES = ['PENDING', 'SENT', 'SUCCESS', 'FAILED', 'UNCERTAIN'] as const;
export type TopupStatus = (typeof TOPUP_STATUSES)[number];

/**
 * Recargas directas al ID con el distribuidor (UniPin): una fila por unidad y por intento.
 * `reference_no` es determinista (pedido-unidad-intento) y UniPin rechaza una referencia
 * repetida: reintentar la misma fila nunca recarga dos veces.
 * - SENT: se envió y no hay respuesta guardada (p. ej. el proceso se reinició) → se consulta.
 * - UNCERTAIN: sin respuesta clara (tiempo agotado, error del servidor) → se consulta; nunca
 *   cuenta como entregada ni se reenvía con otra referencia mientras no se aclare.
 * - FAILED: UniPin respondió con un error explícito; un reintento crea el intento siguiente.
 */
export const topups = pgTable(
  'topups',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    orderItemId: uuid('order_item_id')
      .notNull()
      .references(() => orderItems.id),
    unitIndex: integer('unit_index').notNull(),
    attempt: integer('attempt').notNull().default(1),
    provider: text('provider').notNull().default('unipin'),
    referenceNo: text('reference_no').notNull(),
    gameCode: text('game_code').notNull(),
    denominationId: text('denomination_id').notNull(),
    status: text('status').$type<TopupStatus>().notNull().default('PENDING'),
    providerTransaction: text('provider_transaction'),
    errorCode: text('error_code'),
    checks: integer('checks').notNull().default(0),
    nextCheckAt: timestamp('next_check_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('topups_reference_key').on(t.provider, t.referenceNo),
    uniqueIndex('topups_unit_attempt_key').on(t.orderItemId, t.unitIndex, t.attempt),
    index('topups_order_idx').on(t.orderId),
    index('topups_check_idx')
      .on(t.nextCheckAt)
      .where(sql`${t.status} in ('PENDING', 'SENT', 'UNCERTAIN')`),
    check('topups_status_check', inList('status', TOPUP_STATUSES)),
    check('topups_provider_check', inList('provider', ['unipin'])),
    check(
      'topups_unit_check',
      sql`${t.unitIndex} between 1 and 5 and ${t.attempt} between 1 and 20`,
    ),
    check(
      'topups_success_check',
      sql`${t.status} <> 'SUCCESS' or ${t.providerTransaction} is not null`,
    ),
  ],
);

export const blocklist = pgTable(
  'blocklist',
  {
    id: id(),
    kind: text('kind').notNull(),
    value: text('value').notNull(),
    reason: text('reason').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('blocklist_created_by_idx')
      .on(t.createdBy)
      .where(sql`${t.createdBy} is not null`),
    uniqueIndex('blocklist_kind_value_key').on(t.kind, t.value),
    check(
      'blocklist_kind_check',
      inList('kind', ['email', 'uid', 'ip_hash', 'google_sub', 'discord_id', 'facebook_id']),
    ),
  ],
);

export const REVIEW_STATUSES = ['PENDING', 'PUBLISHED', 'HIDDEN'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/**
 * Reseñas de compras verificadas: una por pedido entregado, escrita por quien hizo el pedido.
 * Se publican solo cuando el dueño las aprueba; ocultar no borra (queda el registro).
 */
export const reviews = pgTable(
  'reviews',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    game: text('game').notNull(),
    rating: integer('rating').notNull(),
    comment: text('comment'),
    /** Nombre público: el primer nombre del pedido y la inicial del segundo («Laura M.»). */
    authorName: text('author_name').notNull(),
    status: text('status').$type<ReviewStatus>().notNull().default('PENDING'),
    moderatedBy: uuid('moderated_by').references(() => users.id, { onDelete: 'set null' }),
    moderatedAt: timestamp('moderated_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('reviews_order_key').on(t.orderId),
    index('reviews_status_idx').on(t.status, t.createdAt),
    index('reviews_moderated_by_idx')
      .on(t.moderatedBy)
      .where(sql`${t.moderatedBy} is not null`),
    check('reviews_status_check', inList('status', REVIEW_STATUSES)),
    check('reviews_game_check', inList('game', ['freefire'])),
    check('reviews_rating_check', sql`${t.rating} between 1 and 5`),
    check(
      'reviews_comment_check',
      sql`${t.comment} is null or char_length(${t.comment}) between 1 and 400`,
    ),
    check('reviews_author_check', sql`char_length(${t.authorName}) between 1 and 40`),
  ],
);

/** Registro de auditoría append-only. */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    action: text('action').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status'),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id'),
    data: jsonb('data')
      .notNull()
      .default(sql`'{}'::jsonb`),
    ipHash: text('ip_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_events_entity_idx').on(table.entityType, table.entityId, table.createdAt),
    check(
      'audit_events_actor_type_check',
      // `database`: cambio hecho directamente en la base (lo registra un trigger, no la app).
      sql`${table.actorType} in ('system', 'customer', 'admin', 'webhook', 'database')`,
    ),
  ],
);

/**
 * Sellos de integridad del historial (cadena de hashes). Cada sello cubre los eventos de
 * auditoría desde el sello anterior y encadena su hash con el del sello previo:
 *   hash = sha256(hash_anterior · número · último_evento · huellas de los eventos)
 * Borrar, cambiar o insertar un evento antiguo rompe la cadena y la verificación lo detecta.
 * Append-only (trigger), como audit_events.
 */
export const auditSeals = pgTable(
  'audit_seals',
  {
    seq: integer('seq').primaryKey(),
    fromEventId: bigint('from_event_id', { mode: 'number' }).notNull(),
    uptoEventId: bigint('upto_event_id', { mode: 'number' }).notNull(),
    events: integer('events').notNull(),
    totalEvents: bigint('total_events', { mode: 'number' }).notNull(),
    prevHash: text('prev_hash').notNull(),
    hash: text('hash').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('audit_seals_upto_key').on(t.uptoEventId),
    check('audit_seals_seq_check', sql`${t.seq} >= 1`),
    check('audit_seals_range_check', sql`${t.uptoEventId} >= ${t.fromEventId}`),
    check('audit_seals_hash_check', sql`${t.hash} ~ '^[0-9a-f]{64}$'`),
  ],
);

export const NOTIFICATION_KINDS = [
  'order_paid_owner',
  'order_paid_customer',
  'order_delivered_customer',
  'order_refunded_customer',
  'order_paid_event',
  'order_delivered_event',
  'order_refunded_event',
  'order_verification_event',
  /** Al dueño: una recarga directa falló o quedó sin confirmar (revisar en el panel). */
  'topup_problem_owner',
  /**
   * Fila del pedido en la pestaña «Entregas» (canal `sheets_delivery`): una sola por pedido, se
   * vuelve a encolar con cada cambio de estado y se reescribe con el estado actual (migración 0020).
   */
  'order_sheet_sync',
  /** Al dueño: un cliente avisa que transfirió por Nequi; hay que verificarlo en la app Nequi. */
  'nequi_reported_owner',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
/**
 * `sheets`: registro auxiliar en Google Sheets (opcional; nunca es la fuente de verdad), pestaña
 * «Pedidos» sin datos personales. `sheets_delivery`: pestaña «Entregas» de la misma hoja, con los
 * datos del jugador para recargar (migración 0019; una fila por pedido desde la 0020).
 * `sheets_pending`: pestaña «Pagos pendientes», una fila por pedido Nequi con lo que el cliente
 * debe al dueño y lo que avisó al transferir (migración 0022).
 * `sheets_live`: pestaña «Pedidos en vivo», una fila por pedido de cualquier método desde que se
 * crea, sin datos personales; se reescribe con cada cambio (migración 0025).
 * `telegram` se quitó en la migración 0018: el dueño decidió no usarlo (sin filas guardadas).
 * `whatsapp`: el WhatsApp del dueño por CallMeBot, con datos mínimos del pedido (migración 0026).
 */
export const NOTIFICATION_CHANNELS = [
  'email',
  'webhook',
  'sheets',
  'sheets_delivery',
  'sheets_pending',
  'sheets_live',
  'whatsapp',
] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];
export const NOTIFICATION_STATUSES = ['PENDING', 'SENT', 'FAILED'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/**
 * Cola de avisos (outbox). Se inserta en la misma transacción que el cambio de estado del
 * pedido: si el pedido quedó pagado, su aviso existe. Se envía enseguida y, si falla, el
 * scheduler lo reintenta con espera creciente. Un aviso por pedido, tipo y canal.
 * El destinatario no se copia aquí: se lee del pedido (cliente) o de ADMIN_EMAILS (dueño).
 */
export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<NotificationKind>().notNull(),
    channel: text('channel').$type<NotificationChannel>().notNull(),
    status: text('status').$type<NotificationStatus>().notNull().default('PENDING'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('notifications_order_kind_channel_key').on(t.orderId, t.kind, t.channel),
    index('notifications_pending_idx')
      .on(t.nextAttemptAt)
      .where(sql`${t.status} = 'PENDING'`),
    check('notifications_kind_check', inList('kind', NOTIFICATION_KINDS)),
    check('notifications_channel_check', inList('channel', NOTIFICATION_CHANNELS)),
    check('notifications_status_check', inList('status', NOTIFICATION_STATUSES)),
    check('notifications_attempts_check', sql`${t.attempts} >= 0`),
  ],
);
