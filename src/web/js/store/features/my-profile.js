import { api, errorMessage } from '../api.js';
import { $, setText } from '../dom.js';
import { state } from '../state.js';
import { closeMenus, toast } from '../ui.js';
import { focusWhenVisible } from './entry.js';

/**
 * «Mi perfil» (pedido del dueño, 2026-12-01): con la sesión iniciada, el cliente ve sus datos y su
 * ID de perfil, pone una foto y elige si su perfil es público o privado.
 *
 * La foto puede ser JPG, PNG, WebP, GIF (también animada) o un video corto. Del video, el
 * navegador toma hasta 5 s de fotogramas (sin sonido) y el servidor los une en una imagen
 * animada. Las fotos quietas se reducen aquí antes de subirlas. En el servidor todo se vuelve a
 * codificar (sin metadatos, como la ubicación del celular): lo que se sube nunca se guarda tal cual.
 */

const SIGN_IN_NAMES = { google: 'Google', facebook: 'Facebook', password: 'Correo y contraseña' };
/** GIF o WebP (quizá animados) se suben tal cual hasta este tamaño. */
const RAW_MAX_BYTES = 3 * 1024 * 1024;
const STATIC_SIZE = 512;
const FRAME_SIZE = 256;
const VIDEO_MAX_SECONDS = 5;
const VIDEO_FPS = 6;
const VIDEO_MAX_FRAMES = 30;

let emailShown = false;

const avatarUrl = () => {
  const a = state.profileDetails?.avatar;
  return a ? `/api/profile/avatar?v=${encodeURIComponent(a.version)}` : '';
};

/** Datos del perfil (solo con sesión). Sin ellos, la tienda sigue igual. */
export async function loadProfileDetails() {
  if (!state.session || state.previewOnly) {
    state.profileDetails = null;
    renderAvatars();
    return;
  }
  try {
    const j = await api('/api/profile/details');
    state.profileDetails = j.profile && typeof j.profile.code === 'string' ? j.profile : null;
  } catch {
    state.profileDetails = null;
  }
  renderAvatars();
  if (pageOpen()) renderMyProfile();
}

/** La foto en la cabecera y en el menú de la cuenta (o el ícono si no hay foto). */
export function renderAvatars() {
  const url = state.session ? avatarUrl() : '';
  document.querySelectorAll('.avatar-photo').forEach((img) => {
    if (url) {
      if (img.getAttribute('src') !== url) img.src = url;
      img.hidden = false;
    } else {
      img.hidden = true;
      img.removeAttribute('src');
    }
    img.closest('.avatar')?.classList.toggle('has-photo', !!url);
  });
  // Sin sesión (al cerrarla) la página «Mi perfil» se cierra.
  if (!state.session && pageOpen()) closeProfilePage();
}

function maskEmail(email) {
  if (!email) return '—';
  const [user, domain] = email.split('@');
  return domain ? `${user.slice(0, 1)}•••@${domain}` : '•••';
}

function status(text, tone = '') {
  const el = $('mpStatus');
  if (!el) return;
  el.textContent = text;
  el.dataset.tone = tone;
}

function renderMyProfile() {
  const p = state.profileDetails;
  if (!p) return;
  const isPublic = p.visibility === 'public';
  setText('mpHandle', p.handle);
  setText('mpName', p.name || '');
  setText('mpCode', p.code);
  setText('mpEmail', emailShown ? p.email || '—' : maskEmail(p.email));
  const toggle = $('mpEmailToggle');
  toggle.hidden = !p.email;
  toggle.textContent = emailShown ? 'Ocultar' : 'Mostrar';
  toggle.setAttribute('aria-pressed', String(emailShown));
  setText('mpSignIn', p.signIn.map((k) => SIGN_IN_NAMES[k] || k).join(' · ') || '—');
  setText(
    'mpSince',
    new Date(p.memberSince).toLocaleDateString('es-CO', { month: 'short', year: 'numeric' }),
  );
  setText('pfOrders', p.orders.total);
  setText('pfDelivered', p.orders.delivered);
  setText('pfBadge', isPublic ? 'Público' : 'Privado');
  $('pfBadge')?.classList.toggle('is-private', !isPublic);
  const admin = $('pfAdmin');
  if (admin) admin.hidden = !state.session?.adminEntry;
  $('mpVisibility').setAttribute('aria-checked', String(isPublic));
  setText('mpVisLabel', isPublic ? 'Perfil público' : 'Perfil privado');
  setText(
    'mpVisHint',
    isPublic
      ? 'Otros ven tu nombre de usuario y tu foto (en tu enlace y tus reseñas).'
      : 'Solo tú y el dueño de la tienda lo ven.',
  );
  $('mpLinkRow').hidden = !isPublic;
  setText('mpLink', `${location.host}/perfil/${p.handle}`);
  const url = avatarUrl();
  const img = $('mpPhotoImg');
  img.hidden = !url;
  $('mpPhotoEmpty').hidden = !!url;
  if (url) img.src = url;
  else img.removeAttribute('src');
  $('mpRemove').hidden = !p.avatar;
  setText('mpPhotoHint', 'JPG, PNG, WebP, GIF o video de hasta 5 s (queda animada, sin sonido).');
}

// ── La página «Mi perfil» ──────────────────────────────────────────────────
// Pedido del dueño (2026-12-01): al tocar el ícono de la cuenta, una página propia de la tienda
// (no una ventana que tape todo en el celular). La cabecera sigue a la vista; «Volver a la tienda»,
// Escape o el botón Atrás del celular la cierran y la tienda vuelve donde estaba.

const PAGE_HASH = '#mi-perfil';
let storeScroll = 0;

const pageOpen = () => !$('profilePage')?.hidden;

function hidePage() {
  const page = $('profilePage');
  if (!page || page.hidden) return;
  page.hidden = true;
  document.body.classList.remove('profile-open');
  window.scrollTo({ top: storeScroll, behavior: 'instant' });
}

export async function openProfilePage() {
  closeMenus();
  if (!state.session) return;
  emailShown = false;
  status('');
  if (!state.profileDetails) await loadProfileDetails();
  if (!state.profileDetails) {
    toast('No pudimos cargar tu perfil. Inténtalo de nuevo.', 'bad');
    return;
  }
  renderMyProfile();
  const page = $('profilePage');
  if (!pageOpen()) storeScroll = window.scrollY;
  page.hidden = false;
  document.body.classList.add('profile-open');
  window.scrollTo({ top: 0, behavior: 'instant' });
  // Atrás en el celular cierra la página (sin recargar la tienda).
  if (location.hash !== PAGE_HASH) history.pushState({ tgsProfile: true }, '', PAGE_HASH);
  // Recién abierta la tienda (transición de visibilidad), el foco puede tardar unos cuadros.
  focusWhenVisible($('pfTitle'));
}

/** Vuelve a pintar la página si está abierta (por ejemplo, tras cambiar el nombre de usuario). */
export function refreshProfilePage() {
  if (pageOpen()) renderMyProfile();
}

export function closeProfilePage() {
  hidePage();
  if (location.hash === PAGE_HASH)
    history.replaceState(history.state, '', location.pathname + location.search);
}

/** Abre la página si la dirección ya la pide (por ejemplo, al recargar en /#mi-perfil). */
export function profilePageRequested() {
  return location.hash === PAGE_HASH;
}

// ── Preparar la foto en el navegador ───────────────────────────────────────

async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

const canvasBlob = (canvas, type, quality) =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/** Recorta al centro para llenar el cuadrado (como hará el servidor). */
function drawCover(ctx, source, width, height, size) {
  const scale = Math.max(size / width, size / height);
  const w = width * scale;
  const h = height * scale;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(source, (size - w) / 2, (size - h) / 2, w, h);
}

const unsupported = () =>
  new Error('No pudimos leer ese archivo. Usa una foto JPG, PNG, WebP o GIF, o un video corto.');

async function prepareImage(file) {
  const animatedCapable = file.type === 'image/gif' || file.type === 'image/webp';
  if (animatedCapable && file.size <= RAW_MAX_BYTES)
    return { kind: 'image', data: await toBase64(file) };
  if (file.type === 'image/gif')
    throw new Error('El GIF pesa más de 3 MB. Prueba con uno más corto o más pequeño.');
  // Foto quieta: se reduce aquí (sube rápido y sin los datos ocultos de la cámara).
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw unsupported();
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = STATIC_SIZE;
  drawCover(canvas.getContext('2d'), bitmap, bitmap.width, bitmap.height, STATIC_SIZE);
  bitmap.close?.();
  const png = file.type === 'image/png';
  const blob = await canvasBlob(canvas, png ? 'image/png' : 'image/jpeg', 0.9);
  if (!blob) throw unsupported();
  return { kind: 'image', data: await toBase64(blob) };
}

function waitFor(el, event, ms = 10_000) {
  return new Promise((resolve, reject) => {
    const done = (fn) => () => {
      clearTimeout(timer);
      el.removeEventListener(event, ok);
      el.removeEventListener('error', bad);
      fn();
    };
    const ok = done(resolve);
    const bad = done(() => reject(unsupported()));
    const timer = setTimeout(
      done(() => reject(unsupported())),
      ms,
    );
    el.addEventListener(event, ok);
    el.addEventListener('error', bad);
  });
}

/**
 * Duración del video. Muchas grabaciones (MediaRecorder, algunos celulares) no la traen y el
 * navegador dice «infinita»: saltar al final le hace calcularla.
 */
async function knownDuration(video) {
  if (Number.isFinite(video.duration)) return video.duration;
  video.currentTime = 1e101;
  await waitFor(video, 'seeked').catch(() => undefined);
  return Number.isFinite(video.duration) ? video.duration : 0;
}

/** Video corto → hasta 30 fotogramas de 256 px de sus primeros 5 s (sin sonido). */
async function videoFrames(file) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    video.src = url;
    await waitFor(video, 'loadeddata');
    const duration = Math.min(await knownDuration(video), VIDEO_MAX_SECONDS);
    if (!(duration > 0.2) || !video.videoWidth) throw unsupported();
    const count = Math.max(2, Math.min(VIDEO_MAX_FRAMES, Math.round(duration * VIDEO_FPS)));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = FRAME_SIZE;
    const ctx = canvas.getContext('2d');
    const frames = [];
    for (let i = 0; i < count; i += 1) {
      status(`Preparando tu foto animada… ${Math.round((i / count) * 100)} %`);
      video.currentTime = ((i + 0.5) * duration) / count;
      await waitFor(video, 'seeked');
      drawCover(ctx, video, video.videoWidth, video.videoHeight, FRAME_SIZE);
      const blob = await canvasBlob(canvas, 'image/jpeg', 0.8);
      if (!blob) throw unsupported();
      frames.push(await toBase64(blob));
    }
    const delayMs = Math.max(60, Math.min(500, Math.round((duration * 1000) / count)));
    return { kind: 'frames', frames, delayMs };
  } finally {
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
    video.load();
  }
}

async function uploadAvatar(file) {
  const button = $('mpChoose');
  if (button.disabled) return;
  button.disabled = true;
  try {
    status('Preparando tu foto…');
    const body = file.type.startsWith('video/')
      ? await videoFrames(file)
      : await prepareImage(file);
    status('Subiendo tu foto…');
    const j = await api('/api/profile/avatar', { method: 'PUT', body, timeoutMs: 60_000 });
    state.profileDetails = { ...state.profileDetails, avatar: j.avatar };
    renderAvatars();
    renderMyProfile();
    status('');
    toast(j.avatar?.animated ? 'Foto animada guardada.' : 'Foto guardada.', 'good');
  } catch (err) {
    status(err instanceof Error && !('code' in err) ? err.message : errorMessage(err), 'bad');
  } finally {
    button.disabled = false;
  }
}

async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done, 'good');
  } catch {
    toast('No fue posible copiar automáticamente.');
  }
}

export function bindMyProfile() {
  if (!$('profilePage')) return;
  $('pfBack').onclick = () => closeProfilePage();
  // Los accesos usan las mismas acciones que el menú de la cuenta.
  document.querySelectorAll('#profilePage [data-pf]').forEach((button) => {
    button.addEventListener('click', () => {
      closeProfilePage();
      $(button.dataset.pf)?.click();
    });
  });
  window.addEventListener('popstate', () => {
    if (location.hash === PAGE_HASH) void openProfilePage();
    else hidePage();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pageOpen() && !document.querySelector('.modal:not([hidden])'))
      closeProfilePage();
  });
  $('mpChoose').onclick = () => $('mpFile').click();
  $('mpFile').onchange = (e) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (file) void uploadAvatar(file);
  };
  $('mpRemove').onclick = async () => {
    try {
      await api('/api/profile/avatar', { method: 'DELETE' });
      state.profileDetails = { ...state.profileDetails, avatar: null };
      renderAvatars();
      renderMyProfile();
      toast('Foto quitada.', 'good');
    } catch (err) {
      status(errorMessage(err, 'No se pudo quitar la foto.'), 'bad');
    }
  };
  $('mpVisibility').onclick = async () => {
    const next = state.profileDetails?.visibility === 'public' ? 'private' : 'public';
    try {
      const j = await api('/api/profile/visibility', {
        method: 'PATCH',
        body: { visibility: next },
      });
      state.profileDetails = { ...state.profileDetails, visibility: j.visibility };
      renderMyProfile();
      toast(
        j.visibility === 'public' ? 'Tu perfil ahora es público.' : 'Tu perfil ahora es privado.',
        'good',
      );
    } catch (err) {
      status(errorMessage(err, 'No se pudo cambiar la visibilidad.'), 'bad');
    }
  };
  $('mpEmailToggle').onclick = () => {
    emailShown = !emailShown;
    renderMyProfile();
  };
  $('mpCopyCode').onclick = () =>
    void copy(state.profileDetails?.code || '', 'ID de perfil copiado.');
  $('mpCopyLink').onclick = () =>
    void copy(
      `${location.origin}/perfil/${state.profileDetails?.handle || ''}`,
      'Enlace de tu perfil copiado.',
    );
}
