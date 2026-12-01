import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { enterAsGuest, preparePage, unexpectedErrors } from './support/page.js';
import { ADMIN_PATH } from './support/admin-path.js';

/**
 * Calidad transversal: accesibilidad (axe-core, WCAG 2.1 A/AA) y responsive real (sin
 * desbordes horizontales) en los anchos objetivo. Contra el servidor real de pruebas.
 */

const WIDTHS = [360, 390, 430, 768, 1024, 1280, 1440, 1920];
const LEGAL_PATHS = ['/terminos.html', '/privacidad.html', '/cookies.html', '/reembolsos.html'];
const OWNER_DATA_PATHS = ['/terminos.html', '/privacidad.html'];

let consoleErrors: string[] = [];
test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1280', 'se recorren los anchos dentro del test');
  consoleErrors = await preparePage(page);
});
test.afterEach(() => {
  expect(unexpectedErrors(consoleErrors)).toEqual([]);
});

async function axe(page: Page, include?: string) {
  let builder = new AxeBuilder({ page })
    // Sin precarga de CSS de terceros (la CSP de la tienda bloquea esas descargas, como debe).
    .options({ preload: false })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  if (include) builder = builder.include(include);
  const results = await builder.analyze();
  return results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.nodes
          .map((n) => n.target.join(' '))
          .slice(0, 4)
          .join(' | ')}`,
    );
}

/**
 * Contenido (texto o controles) que sale del viewport: quedaría cortado o generaría scroll
 * lateral. Las capas decorativas sin texto que su contenedor recorta a propósito se ignoran.
 */
async function horizontalOverflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const offenders: string[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const style = getComputedStyle(el);
      if (style.position === 'fixed' || style.display === 'none' || style.visibility === 'hidden')
        continue;
      if (el.closest('[hidden], .modal, #cartDrawer, #entryExperience, #bootScreen')) continue;
      const interactive = el.matches('a[href], button, input, select, textarea');
      const hasOwnText = Array.from(el.childNodes).some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
      if (!interactive && !hasOwnText) continue;
      // Parte visible: lo que sobresale de un ancestro con overflow distinto de visible
      // (p. ej. la marca de agua de la factura dentro de .invoice) está recortado y no se ve.
      const rect = el.getBoundingClientRect();
      let left = rect.left;
      let right = rect.right;
      for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
        if (getComputedStyle(up).overflowX === 'visible') continue;
        const box = up.getBoundingClientRect();
        left = Math.max(left, box.left);
        right = Math.min(right, box.right);
      }
      if (right - left > 0 && (right > width + 1 || left < -1)) {
        const id = el.id ? '#' + el.id : '';
        const cls =
          typeof el.className === 'string' && el.className
            ? '.' + el.className.trim().split(/\s+/).join('.')
            : '';
        offenders.push(
          `${el.tagName.toLowerCase()}${id}${cls} [${Math.round(left)}→${Math.round(right)} > ${width}]`,
        );
      }
    }
    return offenders.slice(0, 8);
  });
}

test('accesibilidad: sin violaciones críticas ni graves (entrada, acceso, tienda, modales)', async ({
  page,
}) => {
  await page.goto('/');
  expect(await axe(page), 'pantalla de entrada').toEqual([]);
  await page.locator('#enterStoreBtn').click();
  await expect(page.locator('#loginModal')).toBeVisible();
  expect(await axe(page, '#loginModal'), 'modal de acceso').toEqual([]);
  await page.locator('#guestBtn').click();
  await expect(page.locator('#products .product').first()).toBeVisible();
  expect(await axe(page, '#app'), 'tienda').toEqual([]);
  await page.locator('#cartBtn').click();
  expect(await axe(page, '#cartDrawer'), 'carrito').toEqual([]);
  await page.keyboard.press('Escape');
  await page.locator('#playerFinderBtn').click();
  expect(await axe(page, '#playerFinderModal'), 'buscar jugador').toEqual([]);
  await page.keyboard.press('Escape');
  for (const [button, dialog] of [
    ['#howBtn', '#howModal'],
    ['#securityBtn', '#securityModal'],
    ['#favoritesBtn', '#favoritesModal'],
  ] as const) {
    await page.locator(button).click();
    await expect(page.locator(dialog)).toBeVisible();
    expect(await axe(page, dialog), dialog).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.locator(dialog)).toBeHidden();
  }
  await page.locator('#searchBtn').click();
  await page.locator('#searchInput').fill('100');
  expect(await axe(page, '#searchPanel'), 'búsqueda').toEqual([]);
});

test('accesibilidad del panel con sesión: todas las pestañas y el detalle de un pedido', async ({
  page,
  context,
}) => {
  // Pedido de ejemplo para que la tabla y el detalle tengan contenido.
  await page.goto('/');
  await enterAsGuest(page);
  await page.locator('#products .product .add-btn').first().click();
  await page.locator('#playerUid').fill('765432555');
  await page.locator('#verifyBtn').click();
  await page.locator('#customerName').fill('Cliente Axe');
  await page.locator('#customerEmail').fill('axe-panel@example.com');
  await page.locator('#payMeansCard').check();
  await page.locator('#acceptTerms').check();
  await page.locator('#payBtn').click();
  await expect(page.locator('#invoiceRef')).toHaveText(/^TGS-/);

  const session = await page.request.post('/__e2e__/admin-session', {
    data: {},
    headers: { 'x-tgs-csrf': '1' },
  });
  const { token } = (await session.json()) as { token: string };
  await context.addCookies([{ name: 'tgs_session', value: token, url: 'http://127.0.0.1:4173' }]);
  await page.goto(ADMIN_PATH);
  await expect(page.locator('#admApp')).toBeVisible();
  await page.locator('#admOrders tr', { hasText: 'TGS-' }).first().click();
  await expect(page.locator('#admDetail h2')).toBeVisible();
  expect(await axe(page), 'pedidos y detalle').toEqual([]);
  for (const tab of ['products', 'inventory', 'blocklist', 'audit']) {
    await page.locator(`[data-tab="${tab}"]`).click();
    expect(await axe(page), tab).toEqual([]);
  }
});

test('accesibilidad del panel de administración (acceso)', async ({ page }) => {
  await page.goto(ADMIN_PATH);
  await page.locator('#admLogin').waitFor();
  expect(await axe(page)).toEqual([]);
});

test('el carrito cerrado no es alcanzable con el teclado', async ({ page }) => {
  await page.goto('/');
  await enterAsGuest(page);
  const focusableInClosedDrawer = await page.evaluate(() => {
    const drawer = document.getElementById('cartDrawer');
    if (!drawer) return -1;
    return drawer.inert || drawer.closest('[inert]')
      ? 0
      : drawer.querySelectorAll('button, a[href], input').length;
  });
  expect(focusableInClosedDrawer).toBe(0);
});

test('los modales son diálogos accesibles y devuelven el foco al cerrar', async ({ page }) => {
  await page.goto('/');
  await enterAsGuest(page);
  const opener = page.locator('#playerFinderBtn');
  await opener.click();
  const dialog = page.locator('#playerFinderModal [role="dialog"]');
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog).toHaveAttribute('aria-labelledby', /.+/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#playerFinderModal')).toBeHidden();
  await expect(opener).toBeFocused();
});

test('el menú de escritorio se ve completo con una sesión iniciada', async ({ page }) => {
  // El nombre de usuario más largo posible (20 caracteres) ocupa el máximo en la cabecera.
  await page.route('**/api/profile', (route) =>
    route.fulfill({ json: { profile: { handle: 'TiburonInvencible999', kind: 'account' } } }),
  );
  await page.goto('/');
  await page.locator('#enterStoreBtn').click();
  await page.locator('[data-provider="facebook"]').click();
  await expect(page.locator('#accountName')).toHaveText('TiburonInvencible999');
  // La píldora «TAYPULSE · Sistemas listos para operar» se quitó de la cabecera (decisión del
  // dueño, 2026-11-03): el estado de la tienda se ve en el panel del inicio.
  await expect(page.locator('#serviceText, .service-pill')).toHaveCount(0);
  await expect(page.locator('.header')).not.toContainText('TAYPULSE');
  const clipped: string[] = [];
  // Por encima de 1100 px conviven el menú y el nombre de la cuenta.
  for (const width of [1101, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const hidden = await page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('.nav');
      return nav ? nav.scrollWidth - nav.clientWidth : -1;
    });
    if (hidden !== 0) clipped.push(`${width}px: ${hidden}px del menú ocultos`);
  }
  expect(clipped).toEqual([]);
});

test('los enlaces del menú dejan cada sección justo bajo la cabecera', async ({ page }) => {
  // Con animaciones: el desplazamiento suave es el que se quedaba corto o se pasaba.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await enterAsGuest(page);
  // `soporte` queda al final de la página y no puede subir hasta la cabecera.
  for (const id of ['verificacion', 'factura', 'seguimiento', 'catalogo']) {
    await page.locator(`.nav a[href="#${id}"]`).click();
    await expect(page).toHaveURL(new RegExp(`#${id}$`));
    // scroll-padding-top de la página: 82 px (cabecera fija + aire).
    await expect
      .poll(
        () => page.evaluate((i) => document.getElementById(i)?.getBoundingClientRect().top, id),
        { message: `#${id}` },
      )
      .toBeCloseTo(82, -1);
  }
});

test('ir a una sección no te devuelve a ella si ya te desplazaste a otra parte', async ({
  page,
}) => {
  await page.goto('/');
  await enterAsGuest(page);
  await page.locator('.nav a[href="#factura"]').click();
  await expect(page).toHaveURL(/#factura$/);
  // Enseguida la persona vuelve arriba con la barra de desplazamiento (sin rueda ni teclado):
  // las correcciones de posición posteriores no deben llevarla otra vez a la factura.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('sin desbordes horizontales en 360–1920 px (sin ocultarlos con overflow-x)', async ({
  browser,
}) => {
  const problems: string[] = [];
  for (const width of WIDTHS) {
    // Contexto limpio por ancho (como un dispositivo distinto).
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: 'reduce',
      locale: 'es-CO',
    });
    const page = await context.newPage();
    const errors = await preparePage(page);
    await page.goto('/');
    await enterAsGuest(page);
    await page.addStyleTag({ content: 'html,body{overflow-x:visible!important}' });
    const scroll = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    const offenders = await horizontalOverflow(page);
    // Texto superpuesto en las tarjetas Tay Lab (el enlace inferior tapaba la descripción).
    const overlaps = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll('.lab-card')).filter((card) => {
          const text = card.querySelector('p')?.getBoundingClientRect();
          const link = card.querySelector('span:last-child')?.getBoundingClientRect();
          return text && link && text.bottom > link.top + 1;
        }).length,
    );
    if (overlaps) problems.push(`${width}px: ${overlaps} tarjetas Tay Lab con texto superpuesto`);
    if (scroll > 0 || offenders.length)
      problems.push(`${width}px: +${scroll}px ${offenders.join(', ')}`);
    consoleErrors.push(...errors);
    await context.close();
  }
  expect(problems).toEqual([]);
});

test('íconos claros: carrito grande con su contador entero, logos de acceso e íconos de juegos', async ({
  browser,
}) => {
  const problems: string[] = [];
  for (const width of [360, 412, 1280]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: 'reduce',
      locale: 'es-CO',
    });
    const page = await context.newPage();
    const errors = await preparePage(page);
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('#tgsIntro')).toBeHidden();
    // Acceso: los logotipos oficiales de Google y Facebook cargan (antes eran las letras G y f).
    const logos = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLImageElement>('#loginModal .oauth-brand img')).map(
        (img) => ({ alt: img.alt, loaded: img.complete && img.naturalWidth > 0, w: img.width }),
      ),
    );
    if (logos.length !== 2 || logos.some((logo) => !logo.loaded || logo.alt !== '' || logo.w < 24))
      problems.push(`${width}px: logos de acceso ${JSON.stringify(logos)}`);
    await page.locator('#guestBtn').click();
    await expect(page.locator('#loginModal')).toBeHidden();
    // Carrito: ícono de al menos 24 px, botón de al menos 44 px y el contador dentro del botón.
    const cart = await page.evaluate(() => {
      const button = document.getElementById('cartBtn')!.getBoundingClientRect();
      const icon = document.querySelector('#cartBtn svg')!.getBoundingClientRect();
      const badge = document.getElementById('cartBadge')!.getBoundingClientRect();
      return {
        icon: Math.round(icon.width),
        button: Math.round(Math.min(button.width, button.height)),
        badgeInside:
          badge.left >= button.left - 0.5 &&
          badge.right <= button.right + 0.5 &&
          badge.top >= button.top - 0.5 &&
          badge.bottom <= button.bottom + 0.5,
      };
    });
    if (cart.icon < 24 || cart.button < 44 || !cart.badgeInside)
      problems.push(`${width}px: carrito ${JSON.stringify(cart)}`);
    // Juegos: un ícono dibujado por juego (no letras sueltas).
    const games = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.game-logo')).map(
        (logo) => !!logo.querySelector('svg use') && !logo.textContent?.trim(),
      ),
    );
    if (games.length !== 4 || games.includes(false))
      problems.push(`${width}px: íconos de juegos ${JSON.stringify(games)}`);
    consoleErrors.push(...errors);
    await context.close();
  }
  expect(problems).toEqual([]);
});

test('las tarjetas de producto muestran completos los botones de cantidad (táctil y ratón)', async ({
  browser,
  browserName,
}) => {
  // Con 44 px por botón en pantallas táctiles, el «+» quedaba cortado 7 px a 360 px y 17 px a
  // 320 px; con ratón, 20 px a 320 px. Cada botón debe quedar entero dentro de su cantidad.
  const problems: string[] = [];
  for (const [width, touch] of [
    [320, true],
    [360, true],
    [390, true],
    [768, true],
    [320, false],
    [360, false],
    [1280, false],
  ] as const) {
    // Firefox no admite `isMobile` ni emula un puntero táctil: ahí solo se miden los de ratón.
    if (touch && browserName === 'firefox') continue;
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      ...(touch ? { isMobile: true, hasTouch: true } : {}),
      reducedMotion: 'reduce',
      locale: 'es-CO',
    });
    const page = await context.newPage();
    const errors = await preparePage(page);
    await page.goto('/');
    await enterAsGuest(page);
    await expect(page.locator('#products .product').first()).toBeVisible();
    const cut = await page.evaluate(
      (minSize) =>
        Array.from(document.querySelectorAll('#products .product .qty button')).filter((button) => {
          const box = button.getBoundingClientRect();
          const qty = button.closest('.qty')!.getBoundingClientRect();
          return (
            box.left < qty.left - 0.5 || box.right > qty.right + 0.5 || box.width < minSize - 0.5
          );
        }).length,
      touch ? 44 : 28,
    );
    if (cut) problems.push(`${width}px ${touch ? 'táctil' : 'ratón'}: ${cut} botones cortados`);
    consoleErrors.push(...errors);
    await context.close();
  }
  expect(problems).toEqual([]);
});

test('páginas legales: accesibles, sin desbordes y enlazadas desde la aceptación', async ({
  page,
  browser,
}) => {
  for (const path of LEGAL_PATHS) {
    const response = await page.goto(path);
    // Los datos del vendedor no deben aparecer en buscadores.
    expect(response?.headers()['x-robots-tag'], path).toBe('noindex, noarchive, nosnippet');
    await expect(page.locator('h1')).toBeVisible();
    // Los datos del vendedor llegan desde la configuración del servidor (LEGAL_*, SUPPORT_*).
    // El nombre del dueño solo sale donde ya estaba (términos y privacidad): cookies y
    // reembolsos enlazan a «datos del vendedor» en vez de repetirlo (docs/datos-del-propietario.md).
    if (OWNER_DATA_PATHS.includes(path)) {
      await expect(page.locator('main')).toContainText('Tienda de Pruebas');
    } else {
      await expect(page.locator('main')).not.toContainText('Tienda de Pruebas');
      await expect(page.locator('main a[href="/terminos.html#vendedor"]')).toHaveCount(1);
    }
    await expect(page.locator('main')).toContainText('soporte@example.com');
    await expect(page.locator('main')).not.toContainText('[COMPLETAR:LEGAL_NAME]');
    expect(await axe(page), path).toEqual([]);
    const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const narrow = await context.newPage();
    // Igual que el resto de contextos de la suite (preparePage): en Firefox (CI 39-40) era el
    // único contexto sin intercepción de red y su navegación no llegaba a "load".
    const narrowErrors = await preparePage(narrow);
    await narrow.goto(path);
    expect(await horizontalOverflow(narrow), `${path} a 360 px`).toEqual([]);
    expect(unexpectedErrors(narrowErrors), `${path} a 360 px`).toEqual([]);
    await context.close();
  }
  await page.goto('/');
  await enterAsGuest(page);
  // La aceptación del pedido (la de «Crear cuenta», en el acceso, se prueba aparte).
  const links = page.locator('#factura label.consent a');
  await expect(links).toHaveCount(2);
  await expect(links.nth(0)).toHaveAttribute('href', '/terminos.html');
  await expect(links.nth(1)).toHaveAttribute('href', '/privacidad.html');
  // Los cuatro documentos y los datos del vendedor, a un clic desde el pie de la tienda.
  const docs = page.locator('nav.footer-docs a');
  await expect(docs).toHaveText([
    'Términos y condiciones',
    'Política de privacidad',
    'Política de cookies',
    'Reembolsos y retracto',
    'Datos del vendedor',
  ]);
  for (const path of LEGAL_PATHS) {
    await expect(page.locator(`nav.footer-docs a[href="${path}"]`)).toHaveCount(1);
  }
});

test('la tienda no carga nada de terceros: ni analítica, ni fuentes de Google, ni anuncios', async ({
  page,
}) => {
  // La política de cookies y la de privacidad lo afirman; esta prueba lo comprueba.
  const thirdParty = new Set<string>();
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!['http:', 'https:'].includes(url.protocol)) return;
    if (url.origin !== 'http://127.0.0.1:4173') thirdParty.add(url.origin);
  });
  await page.goto('/');
  await enterAsGuest(page);
  await page.waitForLoadState('networkidle');
  for (const path of LEGAL_PATHS) await page.goto(path);
  expect([...thirdParty]).toEqual([]);
});

test('legibilidad: ningún texto visible bajo 11 px y foco visible con teclado', async ({
  page,
  browserName,
}) => {
  // Guías de Apple (accessibility.md › Vision): 11 pt mínimo en móvil; foco visible para teclado.
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await enterAsGuest(page);
  const tiny = await page.evaluate(() =>
    Array.from(document.querySelectorAll('body *'))
      .filter((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (!rect.width || style.visibility === 'hidden' || el.closest('[hidden]')) return false;
        if (el.closest('[aria-hidden="true"]')) return false;
        const ownText = Array.from(el.childNodes).some(
          (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim().length > 1,
        );
        return ownText && parseFloat(style.fontSize) < 11;
      })
      .map((el) => `${el.tagName.toLowerCase()}.${el.className} ${getComputedStyle(el).fontSize}`),
  );
  expect(tiny).toEqual([]);

  await page.setViewportSize({ width: 1280, height: 800 });
  // Safari, con su configuración por defecto, no lleva el foco con Tab desde la página a enlaces y
  // botones (solo lo mueve entre campos), y el WebKit de Playwright 1.65 se comporta igual. Ahí se
  // entra por un campo del formulario y se sigue con Tab, como haría una persona con teclado en
  // Safari; en los demás navegadores se empieza desde la página.
  if (browserName === 'webkit') await page.locator('#customerName').click();
  else await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const style = getComputedStyle(document.activeElement as Element);
        return style.outlineStyle !== 'none' ? parseFloat(style.outlineWidth) : 0;
      }),
    )
    .toBeGreaterThanOrEqual(2);
});

test('panel y páginas legales: texto legible y controles táctiles de 44 px', async ({
  browser,
  browserName,
}) => {
  // Misma revisión que la tienda (guías de Apple): 11 px mínimo y 44 px en pantallas táctiles.
  test.skip(browserName === 'firefox', 'Firefox no emula un puntero táctil (pointer: coarse)');
  const touch = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await touch.newPage();
  await preparePage(page);
  const audit = () =>
    page.evaluate(() => {
      const visible = (el: Element) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && !el.closest('[hidden],[aria-hidden="true"]');
      };
      const tiny = Array.from(document.querySelectorAll('body *')).filter(
        (el) =>
          visible(el) &&
          Array.from(el.childNodes).some(
            (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 1,
          ) &&
          parseFloat(getComputedStyle(el).fontSize) < 11,
      ).length;
      // Controles propios (los enlaces dentro de un párrafo quedan exentos, como en WCAG 2.5.8).
      const small = Array.from(document.querySelectorAll('button, input, select, nav a'))
        .filter(visible)
        .filter((el) => {
          const box = el.matches('input[type="checkbox"]') ? 22 : 44;
          return el.getBoundingClientRect().height < box - 0.5;
        })
        .map((el) => `${el.tagName.toLowerCase()}#${el.id}`);
      return { tiny, small };
    });
  try {
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    for (const path of [...LEGAL_PATHS, ADMIN_PATH]) {
      await page.goto(path);
      expect(await audit(), path).toEqual({ tiny: 0, small: [] });
    }
    const session = await page.request.post('/__e2e__/admin-session', {
      data: {},
      headers: { 'x-tgs-csrf': '1' },
    });
    const { token } = (await session.json()) as { token: string };
    await touch.addCookies([{ name: 'tgs_session', value: token, url: 'http://127.0.0.1:4173' }]);
    await page.goto(ADMIN_PATH);
    await expect(page.locator('#admApp')).toBeVisible();
    for (const tab of ['orders', 'products', 'inventory', 'blocklist', 'audit']) {
      await page.locator(`[data-tab="${tab}"]`).click();
      expect(await audit(), `panel: ${tab}`).toEqual({ tiny: 0, small: [] });
    }
  } finally {
    await touch.close();
  }
});

test('vista previa al compartir, íconos y robots.txt salen del build real', async ({ page }) => {
  await page.goto('/');
  const meta = (selector: string) => page.locator(selector).getAttribute('content');
  expect(await meta('meta[property="og:title"]')).toContain('TayGameStore');
  expect(await meta('meta[name="twitter:card"]')).toBe('summary_large_image');
  // Sin PUBLIC_BASE_URL en el build, las direcciones quedan relativas (nunca el marcador).
  const imagen = await meta('meta[property="og:image"]');
  expect(imagen).toBe('/og-image.png');
  expect(await page.content()).not.toContain('__TGS_SITE_URL__');
  const datos = await page.locator('script[type="application/ld+json"]').textContent();
  expect(JSON.parse(datos ?? '{}')).toMatchObject({ '@type': 'WebSite', name: 'TayGameStore' });

  for (const [ruta, tipo] of [
    ['/og-image.png', 'image/png'],
    ['/favicon.svg', 'image/svg+xml'],
    ['/favicon.ico', 'image/'],
    ['/apple-touch-icon.png', 'image/png'],
    ['/robots.txt', 'text/plain'],
  ] as const) {
    const res = await page.request.get(ruta);
    expect(res.status(), ruta).toBe(200);
    expect(res.headers()['content-type'], ruta).toContain(tipo);
  }
});

/** Hoja principal del build (con hash); el reintento añade ?r=… */
const HOJA_PRINCIPAL = /\/assets\/main-[^/?]*\.css/;
const sinCortesDeRed = (errors: string[]) =>
  errors.filter((text) => !/net::ERR_FAILED|Failed to load resource/.test(text));

test('si la red corta la hoja de estilos, se pide otra vez y la tienda queda con su diseño', async ({
  page,
}) => {
  let pedidos = 0;
  await page.route(HOJA_PRINCIPAL, (route) => (pedidos++ === 0 ? route.abort() : route.continue()));
  await page.goto('/');
  await expect.poll(() => pedidos).toBe(2);
  await expect(page.locator('html')).not.toHaveClass(/css-respaldo/);
  await expect(page.locator('#estilosCaidos')).toHaveCount(0);
  const fondo = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
  );
  expect(fondo).toBe('#050815');
  await expect(page.locator('#enterStoreBtn')).toBeVisible();
  consoleErrors = sinCortesDeRed(consoleErrors);
});

test('si la hoja de estilos nunca llega, se ve un aviso con la marca y el botón Recargar', async ({
  page,
}) => {
  await page.route(HOJA_PRINCIPAL, (route) => route.abort());
  await page.goto('/');
  const aviso = page.locator('#estilosCaidos');
  await expect(aviso).toBeVisible();
  await expect(aviso.getByRole('button', { name: 'Recargar' })).toBeVisible();
  await expect(aviso).toContainText('Tu conexión cortó la carga de la tienda');
  // Nada de la página sin estilos (mascota gigante, textos sueltos) queda a la vista.
  await expect(page.locator('#entryExperience')).toBeHidden();
  const fondo = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(fondo).toBe('rgb(5, 8, 21)');
  consoleErrors = sinCortesDeRed(consoleErrors);
});
