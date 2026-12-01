/**
 * Perfil público de un cliente (/perfil/<nombre>), pedido del dueño (2026-12-01). Solo existe si
 * el cliente lo tiene público: nombre de usuario, foto, «miembro desde» y sus reseñas publicadas.
 * Nunca el correo, el nombre real, el ID ni los pedidos. Todo se pinta con textContent (sin HTML
 * de terceros).
 */
const box = document.getElementById('perfil');
const HANDLE = /^\/perfil\/([A-Za-z][A-Za-z0-9_]{2,19})\/?$/;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function note(text) {
  box.replaceChildren(el('p', 'perfil-note', text));
}

function monthYear(value) {
  const [year, month] = String(value).split('-').map(Number);
  if (!year || !month) return '';
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString('es-CO', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function render(profile) {
  document.title = `${profile.handle} · TayGameStore`;
  const head = el('section', 'perfil-head');
  if (profile.avatar) {
    const img = el('img', 'perfil-photo');
    img.src = `/api/public/profiles/${encodeURIComponent(profile.handle)}/avatar?v=${encodeURIComponent(profile.avatar.version)}`;
    img.alt = `Foto de ${profile.handle}`;
    img.width = 96;
    img.height = 96;
    head.append(img);
  } else {
    head.append(
      el('span', 'perfil-photo perfil-initial', profile.handle.slice(0, 1).toUpperCase()),
    );
  }
  const who = el('div', 'perfil-who');
  who.append(el('h1', '', profile.handle));
  const since = monthYear(profile.memberSince);
  if (since) who.append(el('p', 'perfil-since', `Cliente de TayGameStore desde ${since}`));
  head.append(who);

  const reviews = el('section', 'perfil-reviews');
  reviews.append(el('h2', '', 'Reseñas'));
  if (!profile.reviews.length) {
    reviews.append(el('p', 'perfil-note', 'Todavía no ha publicado reseñas.'));
  } else {
    for (const r of profile.reviews) {
      const card = el('article', 'perfil-review');
      const stars = el('span', 'perfil-stars', '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating));
      stars.setAttribute('aria-label', `${r.rating} de 5 estrellas`);
      const time = el(
        'time',
        '',
        new Date(r.createdAt).toLocaleDateString('es-CO', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }),
      );
      time.dateTime = r.createdAt;
      card.append(stars, time);
      if (r.comment) card.append(el('p', '', r.comment));
      reviews.append(card);
    }
  }
  const cta = el('a', 'perfil-cta', 'Recargar diamantes en TayGameStore');
  cta.href = '/';
  box.replaceChildren(head, reviews, cta);
}

async function main() {
  const match = HANDLE.exec(location.pathname);
  if (!match) return note('Este perfil no existe o es privado.');
  let res;
  try {
    res = await fetch(`/api/public/profiles/${encodeURIComponent(match[1])}`, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return note('No pudimos cargar el perfil. Revisa tu conexión y recarga la página.');
  }
  if (res.status === 404) return note('Este perfil no existe o es privado.');
  if (!res.ok) return note('No pudimos cargar el perfil ahora. Inténtalo en unos minutos.');
  const data = await res.json().catch(() => null);
  if (!data?.profile) return note('Este perfil no existe o es privado.');
  render(data.profile);
}

void main();
