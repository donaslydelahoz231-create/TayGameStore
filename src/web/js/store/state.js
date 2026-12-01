import { PREVIEW_ONLY } from './config.js';

/**
 * Estado de la interfaz. Es una vista: la fuente de verdad de precios, órdenes, pagos y
 * entregas es el servidor. Solo carrito, juego, tarifa y favoritos se guardan localmente.
 */
export const state = {
  game: 'freefire',
  tariff: 'normal',
  products: { freefire: [], roblox: [], pubg: [], 'mobile-legends': [] },
  catalogStatus: 'loading', // loading | ready | empty | error
  qty: {},
  favorites: [],
  playerUid: '',
  /** Servidor de Free Fire de la cuenta (servers.js); el operador lo confirma al entregar. */
  playerServer: 'latam',
  /** UID con formato válido aceptado por el cliente (la identidad la verifica el operador). */
  uidAccepted: false,
  /**
   * Consulta instantánea del jugador (solo con proveedor autorizado en el servidor):
   * { ref, nickname, region, uid, expiresAt, confirmed }. No se persiste.
   */
  playerLookup: null,
  /** UID que el cliente escribió dos veces y confirmó como suyo (modo `customer`). */
  uidConfirmed: null,
  customerName: '',
  customerEmail: '',
  session: null,
  /** Nombre de usuario en la tienda (invitado o cuenta): { handle, kind }. Lo da el servidor. */
  profile: null,
  /** «Mi perfil» (solo con sesión): ID, correo, visibilidad y foto. */
  profileDetails: null,
  /** Orden actual tal como la devuelve el servidor (PublicOrder). */
  currentOrder: null,
  purchaseHistory: [],
  serverConfig: null,
  serverReachable: null,
  /** Última comprobación del estado con el servidor (la muestra el panel del inicio). */
  configCheckedAt: null,
  previewOnly: PREVIEW_ONLY,
  storeUnlocked: false,
};

/** Estado transitorio de ejecución (no se persiste). */
export const runtime = {
  playerBusy: false,
  /** `false`, `true` (abriendo Mercado Pago) o `'nequi'` (paso de Nequi: nunca Mercado Pago). */
  paymentBusy: false,
  orderBusy: false,
  pollTimer: null,
  /** Sube con cada arranque o parada del sondeo: un ciclo de un sondeo ya parado no reprograma. */
  pollRun: 0,
  /** Consulta del sondeo en vuelo (promesa), para esperarla antes de salir de la tienda. */
  pollInFlight: null,
  /** Sube con cada cambio de la orden: una lectura que empezó antes llega vieja y se descarta. */
  orderGeneration: 0,
  pollStartedAt: 0,
  /** Clave de idempotencia del checkout en curso (misma clave en cada reintento). */
  checkoutKey: null,
};
