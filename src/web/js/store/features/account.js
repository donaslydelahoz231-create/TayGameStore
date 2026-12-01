import { api, errorMessage } from '../api.js';
import { countItems } from '../cart-model.js';
import { $, setText } from '../dom.js';
import { renderAll } from '../render.js';
import { state } from '../state.js';
import { closeMenus, modal, toast } from '../ui.js';
import { revealStore } from './entry.js';

// Cuenta del cliente: Google (OIDC) o invitado. El acceso con correo y contraseña no está
// habilitado (no hay recuperación segura sin proveedor de correo): el formulario no envía nada.

const OAUTH_PROVIDERS = ['google', 'facebook'];
const PROVIDER_NAMES = { google: 'Google', facebook: 'Facebook' };

/** Motivos de error del login (códigos fijos del servidor; nunca se muestra texto de la URL). */
const LOGIN_ERRORS = {
  cancelado: 'Cancelaste el acceso.',
  estado: 'La sesión de acceso caducó. Inténtalo de nuevo.',
  sin_permiso: 'Esta cuenta no puede acceder.',
  bloqueado: 'Esta cuenta no puede acceder. Contacta a soporte.',
  google: 'Google no respondió. Inténtalo de nuevo.',
  facebook: 'Facebook no respondió. Inténtalo de nuevo.',
  no_configurado: 'Ese acceso no está configurado.',
  en_uso: 'Esa cuenta ya está vinculada a otro usuario de TayGameStore.',
  sesion: 'Inicia sesión para vincular otra cuenta.',
};

/** Mismo formato que valida el servidor (3 a 20: letras sin tildes, números o _). */
const HANDLE_PATTERN = /^[A-Za-z][A-Za-z0-9_]{2,19}$/;

/** Nombre visible: el nombre de usuario de la tienda; sin él, el de la cuenta o «Invitado». */
const displayName = () => state.profile?.handle || state.session?.name || 'Invitado';

export function renderHeader() {
  const name = displayName();
  setText('accountName', name);
  setText('menuName', name);
  setText('menuMode', state.session ? 'Cuenta TayGameStore' : 'Compra como invitado');
  const items = countItems();
  setText('cartBadge', items);
  // Nombre accesible explícito: Safari/WebKit no lo deriva de los <span> con iconos SVG.
  $('accountBtn')?.setAttribute('aria-label', `Cuenta: ${name}`);
  $('cartBtn')?.setAttribute(
    'aria-label',
    `Carrito, ${items} ${items === 1 ? 'producto' : 'productos'}`,
  );
}

/** "Cuentas vinculadas": solo redes configuradas en el servidor; vincular exige la sesión. */
function renderLinkedAccounts() {
  const box = $('menuLinks'),
    list = $('menuLinksList');
  if (!box || !list) return;
  const auth = state.serverConfig?.auth || {};
  const available = OAUTH_PROVIDERS.filter((p) => auth[p]);
  box.hidden = !state.session || !available.length;
  if (box.hidden) return;
  list.replaceChildren(
    ...available.map((provider) => {
      const linked = state.session.linked?.includes(provider);
      const el = document.createElement(linked ? 'span' : 'a');
      el.className = 'menu-link' + (linked ? ' linked' : '');
      el.textContent = linked
        ? `${PROVIDER_NAMES[provider]} ✓`
        : `Vincular ${PROVIDER_NAMES[provider]}`;
      if (!linked) el.href = `/auth/${provider}?vincular=1`;
      return el;
    }),
  );
}

export function renderAccount() {
  renderLinkedAccounts();
  const guest = !state.session;
  setText('accountName', displayName());
  setText('menuName', displayName());
  setText('menuMode', state.session ? 'Cuenta TayGameStore' : 'Compra como invitado');
  $('menuLogin').hidden = !guest;
  const rename = $('menuProfile');
  if (rename) rename.hidden = !state.profile;
  const admin = $('menuAdmin');
  if (admin) admin.hidden = !state.session?.adminEntry;
  $('menuLogout').hidden = false;
  const label = $('menuLogout')?.querySelector('[data-logout-label]');
  if (label) label.textContent = state.session ? 'Cerrar sesión' : 'Salir del modo invitado';
}

export function openAccountMenu() {
  const m = $('accountMenu');
  if (!m) return;
  const open = m.hidden;
  m.hidden = !open;
  $('accountBtn').setAttribute('aria-expanded', String(open));
}

/** Último proveedor con el que entró este navegador (solo «google» o «facebook»). */
export const LAST_PROVIDER_KEY = 'tgs_ultimo_acceso';

function lastProvider() {
  try {
    return localStorage.getItem(LAST_PROVIDER_KEY);
  } catch {
    return null;
  }
}

export function updateOAuthUI() {
  const auth = state.serverConfig?.auth || {};
  const known = !!state.serverConfig || state.previewOnly;
  const last = lastProvider();
  let available = 0;
  for (const prov of OAUTH_PROVIDERS) {
    const el = $(prov + 'State'),
      link = document.querySelector(`[data-provider="${prov}"]`);
    const ok = !!auth[prov];
    if (ok) available++;
    if (el)
      el.textContent = state.previewOnly
        ? 'Servidor requerido'
        : ok
          ? 'Disponible'
          : known
            ? 'No configurado'
            : 'Comprobando…';
    if (link) {
      link.classList.toggle('disabled', !ok);
      link.classList.remove('is-loading');
      link.setAttribute('aria-disabled', String(!ok));
      // Un proveedor no disponible no recibe el foco con Tab (sigue leyéndose en la ventana).
      if (ok) link.removeAttribute('tabindex');
      else link.tabIndex = -1;
      // Punto de color del estado: disponible, comprobando (aún sin respuesta) o no disponible.
      link.dataset.state = ok ? 'ok' : known ? 'off' : 'checking';
      const badge = link.querySelector('.oauth-last');
      if (badge) badge.hidden = !(ok && last === prov);
    }
  }
  // Correo o usuario y contraseña: solo si el servidor tiene el correo configurado (activar la
  // cuenta y «¿Olvidaste tu contraseña?» llegan por correo).
  const password = !!auth.password && !state.previewOnly;
  const passwordBox = $('authPassword');
  if (passwordBox) passwordBox.hidden = !password;
  // Ningún acceso disponible: el invitado pasa a ser la opción principal y se dice por qué.
  const solo = known && available === 0 && !password;
  document.querySelector('#loginModal .auth-box')?.classList.toggle('solo-invitado', solo);
  const note = $('authUnavailable');
  if (note) note.hidden = !solo;
}

export async function bootstrapSession() {
  const q = new URLSearchParams(location.search);
  if (q.has('acceso')) {
    if (q.get('acceso') === 'ok') toast('Acceso completado.', 'good');
    else if (q.get('acceso') === 'vinculado') toast('Cuenta vinculada.', 'good');
    else toast(LOGIN_ERRORS[q.get('motivo')] || 'No se pudo completar el acceso.', 'bad');
    q.delete('acceso');
    q.delete('motivo');
    history.replaceState({}, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
  }
  if (state.previewOnly) return;
  try {
    const j = await api('/api/auth/me');
    state.session = j.authenticated
      ? {
          name: j.user.name,
          email: j.user.email,
          linked: j.linked || [],
          // Solo llega para la cuenta del dueño: dirección de su panel (entrar pide Google + código).
          adminEntry: typeof j.adminEntry === 'string' ? j.adminEntry : null,
        }
      : null;
    renderAccount();
    if (state.session) {
      revealStore();
      await loadProfile();
    }
  } catch {
    // Sin servidor: se continúa como invitado y la interfaz muestra el estado del servicio.
  }
}

/**
 * Nombre de usuario de la tienda (cuenta o invitado). La primera vez el servidor lo crea al azar.
 * Si falla, la tienda sigue igual con el nombre de la cuenta o «Invitado».
 */
export async function loadProfile() {
  if (state.previewOnly) return;
  try {
    const j = await api('/api/profile', { method: 'POST' });
    state.profile = j.profile && typeof j.profile.handle === 'string' ? j.profile : null;
  } catch {
    return;
  }
  renderHeader();
  renderAccount();
}

/** Abre el editor del nombre de usuario con el nombre actual. */
export function openProfileEditor() {
  closeMenus();
  const input = $('profileHandle');
  if (input) input.value = state.profile?.handle || '';
  setText('profileStatus', '');
  modal('profileModal', true);
}

export async function saveProfile(e) {
  e?.preventDefault();
  const input = $('profileHandle');
  const handle = (input?.value || '').trim();
  if (!HANDLE_PATTERN.test(handle)) {
    setText(
      'profileStatus',
      'Usa de 3 a 20 caracteres: letras sin tildes, números o _, y que empiece por una letra.',
    );
    input?.focus();
    return;
  }
  const button = $('profileSaveBtn');
  if (button) button.disabled = true;
  try {
    const j = await api('/api/profile', { method: 'PATCH', body: { handle } });
    state.profile = j.profile;
    modal('profileModal', false);
    renderHeader();
    renderAccount();
    toast('Nombre de usuario actualizado.', 'good');
  } catch (err) {
    setText(
      'profileStatus',
      errorMessage(err, 'No se pudo cambiar el nombre. Inténtalo de nuevo.'),
    );
  } finally {
    if (button) button.disabled = false;
  }
}

export async function logout() {
  if (state.session) {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      toast('No se pudo cerrar la sesión en el servidor. Inténtalo de nuevo.', 'bad');
      return;
    }
  }
  state.session = null;
  state.profile = null;
  closeMenus();
  renderAll();
  toast('Sesión cerrada.', 'good');
}

/** Ir al panel desde la sesión de cliente del dueño. */
export function openAdminPanel() {
  const entry = state.session?.adminEntry;
  if (entry && /^\/[A-Za-z0-9_.-]+$/.test(entry)) location.assign(entry);
}
