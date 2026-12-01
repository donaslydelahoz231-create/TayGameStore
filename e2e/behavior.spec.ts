import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { totp } from '../src/server/lib/totp.js';
import { enterAsGuest, HANDLE, preparePage, unexpectedErrors } from './support/page.js';
import { ADMIN_PATH } from './support/admin-path.js';

/**
 * Comportamiento de la tienda contra el servidor real (PostgreSQL + API) con Mercado Pago
 * sustituido por un doble de pruebas. El "operador" se simula con rutas /__e2e__/.
 */

let consoleErrors: string[] = [];

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1280', 'comportamiento: un solo viewport');
  consoleErrors = await preparePage(page);
});

test.afterEach(() => {
  expect(unexpectedErrors(consoleErrors)).toEqual([]);
});

const product = (page: Page, name: string) =>
  page.locator('#products .product').filter({ hasText: name });

async function storedState(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(
    () => JSON.parse(localStorage.getItem('tgs_ui_v6') ?? '{}') as Record<string, unknown>,
  );
}

async function fillCheckout(page: Page, uid: string) {
  await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
  await page.locator('#playerUid').fill(uid);
  await page.locator('#verifyBtn').click();
  await expect(page.locator('#playerResult')).toContainText(`UID ${uid} listo`);
  await page.locator('#customerName').fill('Cliente E2E');
  await page.locator('#customerEmail').fill(`e2e-${uid}@example.com`);
  await page.locator('#payMeansCard').check();
  await page.locator('#acceptTerms').check();
}

async function createOrder(page: Page, uid: string): Promise<string> {
  await fillCheckout(page, uid);
  // Un solo botón con el total, como en las tiendas de recargas.
  await expect(page.locator('#payBtn')).toHaveText('Pagar $ 3.800 COP');
  await page.locator('#payBtn').click();
  await expect(page.locator('#invoiceRef')).toHaveText(/^TGS-[0-9A-Z]{10}$/);
  return (await page.locator('#invoiceRef').textContent()) ?? '';
}

const operator = (page: Page, path: string, data: object) =>
  page.request.post(`/__e2e__/${path}`, { data, headers: { 'x-tgs-csrf': '1' } });

test.describe('entrada y acceso', () => {
  test('la tienda arranca bloqueada y se abre como invitado con el catálogo del servidor', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('body')).toHaveClass(/entry-locked/);
    // La bienvenida ofrece datos reales del servidor: el precio «desde» y los medios activos.
    await expect(page.locator('#entryFrom')).toHaveText(/^Desde \$ [\d.]+ COP$/);
    await expect(page.locator('#entryPay')).toHaveText(/^Paga con .*Mercado Pago$/);
    const desde = await page.locator('#entryFrom').innerText();
    await enterAsGuest(page);
    await expect(page.locator('#products .product')).toHaveCount(6);
    // Espera a que las tarjetas pinten sus precios (leerlos antes daba una lista vacía).
    const valor = (t: string) => Number(t.replace(/\D/g, ''));
    const precioMinimo = async () => {
      const precios = await page
        .locator('#products .product .product-price strong')
        .allInnerTexts();
      const valores = precios.map(valor).filter((n) => n > 0);
      return valores.length ? Math.min(...valores) : null;
    };
    await expect.poll(precioMinimo).toBe(valor(desde));
    await expect(page.locator('#catalogStatus')).toHaveText('Catálogo disponible');
    // El servidor de pruebas no cobra dinero real: la tienda lo anuncia sin tecnicismos.
    await expect(page.locator('#serverState')).toContainText('Modo prueba · sin cobros reales');
    await expect(page.locator('body')).not.toContainText(/sandbox/i);
    // Pedido del dueño (2026-11-04): las tarjetas ya no dicen «Directo a tu ID» ni el precio por
    // cada 100 diamantes («≈ $ … c/100»).
    await expect(page.locator('#products .product-meta')).toHaveCount(0);
    await expect(page.locator('#products')).not.toContainText(/Directo a tu ID|c\/100/);
    // Ayuda para encontrar el ID en el perfil del juego, sin datos inventados.
    await page.locator('.id-help summary').click();
    await expect(page.locator('.id-help ol')).toContainText('Toca tu avatar');
  });

  test('el acceso solo ofrece métodos reales: correo y contraseña solo con correo configurado', async ({
    page,
  }) => {
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    // La transición «Abriendo TayGameStore…» tapa el acceso hasta que se desvanece: los clics
    // forzados de abajo deben llegar al acceso, como los de una persona que ya lo ve.
    await expect(page.locator('#tgsIntro')).toBeHidden();
    // El servidor de pruebas tiene correo (simulado): se ofrece entrar con correo y contraseña.
    await expect(page.locator('#authPassword')).toBeVisible();
    await expect(page.locator('#loginModal .oauth-btn')).toHaveCount(2);
    await expect(page.locator('[data-provider="vk"]')).toHaveCount(0);
    // Discord se retiró a pedido del dueño.
    await expect(page.locator('[data-provider="discord"]')).toHaveCount(0);
    // El servidor de pruebas configura Facebook (doble), no Google.
    await expect(page.locator('#facebookState')).toHaveText('Disponible');
    await expect(page.locator('#googleState')).toHaveText('No configurado');
    // Un acceso no configurado está deshabilitado y, aun forzando el clic, no navega: ni
    // siquiera sale la petición (la URL sola no basta: el servidor redirige de vuelta a "/").
    const intentos: string[] = [];
    page.on('request', (r) => {
      if (new URL(r.url()).pathname.startsWith('/auth/')) intentos.push(r.url());
    });
    await expect(page.locator('[data-provider="google"]')).toHaveAttribute('aria-disabled', 'true');
    await page.locator('[data-provider="google"]').click({ force: true });
    await expect(page.locator('#toastStack')).toContainText('no está disponible');
    await expect(page).toHaveURL(/\/$/);
    expect(intentos).toEqual([]);
  });

  test('pantalla baja (teléfono en horizontal): «Entrar» se ve, se pulsa y la tienda abre', async ({
    page,
  }) => {
    // Antes la entrada tenía overflow: hidden y el botón quedaba debajo del borde, sin forma de
    // desplazarse: la tienda se veía bloqueada con <body class="entry-locked lock">.
    await page.setViewportSize({ width: 740, height: 360 });
    await page.goto('/');
    await expect(page.locator('body')).toHaveClass(/entry-locked/);
    await expect(page.locator('#enterStoreBtn')).toBeInViewport({ ratio: 1 });
    await enterAsGuest(page);
    await expect(page.locator('body')).not.toHaveClass(/entry-locked/);
    await expect(page.locator('#products .product')).toHaveCount(6);
  });

  test('si un bloqueador de contenido oculta el acceso, «Entrar» abre la tienda como invitado', async ({
    page,
  }) => {
    await page.goto('/');
    // Simula un filtro cosmético (bloqueador de anuncios) que oculta el diálogo de acceso: antes
    // la entrada desaparecía y quedaba una pantalla vacía sin salida.
    await page.addStyleTag({ content: '#loginModal { display: none !important; }' });
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('body')).not.toHaveClass(/entry-locked/);
    await expect(page.locator('#entryExperience')).toBeHidden();
    await expect(page.locator('#products .product')).toHaveCount(6);
  });

  test.describe('sin JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('scripts bloqueados (p. ej. Brave Shields): un aviso explica qué hacer y no queda un botón inerte', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(page.locator('.entry-noscript')).toBeVisible();
      await expect(page.locator('.entry-noscript')).toContainText('Shields');
      await expect(page.locator('#enterStoreBtn')).toBeHidden();
      // Sin script no hay presentación ni sonido, y el contenido de la bienvenida se ve.
      await expect(page.locator('#tgsIntro')).toBeHidden();
      await expect(page.locator('.entry-sound')).toBeHidden();
      await expect(page.locator('#entryExperience h1')).toBeVisible();
    });
  });

  test('sonido de bienvenida: nada antes del primer toque, una vez por sesión y se puede silenciar', async ({
    page,
  }) => {
    // Audio de prueba: cuenta contextos y notas sin depender de altavoces del equipo.
    await page.addInitScript({
      content: `
        window.tgsAudio = { contexts: 0, notes: 0 };
        class AudioDePrueba extends OfflineAudioContext {
          constructor() { super(2, 44100, 44100); window.tgsAudio.contexts++; }
          get state() { return 'running'; }
          resume() { return Promise.resolve(); }
          suspend() { return Promise.resolve(); }
          createOscillator() { window.tgsAudio.notes++; return super.createOscillator(); }
        }
        window.AudioContext = AudioDePrueba;
      `,
    });
    const audio = () =>
      page.evaluate(
        () => (window as unknown as { tgsAudio: { contexts: number; notes: number } }).tgsAudio,
      );
    const toggle = page.locator('.entry-sound');

    await page.goto('/');
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveText('Activar sonido');
    await page.mouse.move(200, 200);
    // El navegador no deja sonar sin un toque: la tienda ni siquiera crea el audio antes.
    expect(await audio()).toEqual({ contexts: 0, notes: 0 });

    // Primer toque en cualquier parte de la bienvenida: suena una vez.
    await page.locator('.entry-copy').click();
    await expect.poll(async () => (await audio()).notes).toBeGreaterThan(0);
    await expect(toggle).toHaveText('Silenciar');
    const played = (await audio()).notes;
    await page.locator('#entryExperience h1').click();
    expect((await audio()).notes).toBe(played);

    // Silenciar: se recuerda y «Entrar» ya no suena.
    await toggle.click();
    await expect(toggle).toHaveText('Activar sonido');
    expect(await page.evaluate(() => localStorage.getItem('tgs_sonido'))).toBe('off');
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('#loginModal')).toBeVisible();
    expect((await audio()).notes).toBe(played);

    // Al volver, sigue silenciado: tocar la página no crea audio.
    await page.reload();
    await expect(toggle).toHaveText('Activar sonido');
    await page.locator('.entry-copy').click();
    expect((await audio()).contexts).toBe(0);
    // Activarlo de nuevo suena al momento.
    await toggle.click();
    await expect(toggle).toHaveText('Silenciar');
    expect((await audio()).notes).toBeGreaterThan(0);
    expect(await page.evaluate(() => localStorage.getItem('tgs_sonido'))).toBeNull();
  });

  test('mientras se comprueba el acceso, un clic en Google o Facebook no navega', async ({
    page,
  }) => {
    // Configuración lenta (servidor recién despertado): los botones arrancan deshabilitados.
    let liberar = () => {};
    const configLista = new Promise<void>((resolve) => (liberar = resolve));
    await page.route('**/api/config', async (route) => {
      await configLista;
      await route.continue();
    });
    const intentos: string[] = [];
    page.on('request', (r) => {
      if (new URL(r.url()).pathname.startsWith('/auth/')) intentos.push(r.url());
    });
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('#tgsIntro')).toBeHidden();
    await expect(page.locator('#facebookState')).toHaveText('Comprobando…');
    for (const proveedor of ['google', 'facebook']) {
      await expect(page.locator(`[data-provider="${proveedor}"]`)).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await page.locator(`[data-provider="${proveedor}"]`).click({ force: true });
    }
    await expect(page.locator('#toastStack')).toContainText('Comprobando el acceso');
    expect(intentos).toEqual([]);
    // Cuando llega la configuración, el proveedor configurado se habilita.
    liberar();
    await expect(page.locator('#facebookState')).toHaveText('Disponible');
    await expect(page.locator('[data-provider="facebook"]')).toHaveAttribute(
      'aria-disabled',
      'false',
    );
  });

  type Me = { authenticated: boolean };
  test('sin correo configurado en el servidor no se ofrece la contraseña', async ({ page }) => {
    await page.route('**/api/config', async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { auth: Record<string, boolean> };
      await route.fulfill({ response, json: { ...body, auth: { ...body.auth, password: false } } });
    });
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('#tgsIntro')).toBeHidden();
    await expect(page.locator('#facebookState')).toHaveText('Disponible');
    await expect(page.locator('#authPassword')).toBeHidden();
    await expect(page.locator('#loginModal input[type="password"]:visible')).toHaveCount(0);
  });

  test('cuenta con correo y contraseña: crear, activar con el enlace, entrar y restablecer', async ({
    page,
  }, testInfo) => {
    const email = `cuenta-${testInfo.project.name}-${Date.now()}@example.com`;
    const mailLink = async (kind: 'verificar' | 'restablecer') => {
      const res = await page.request.get(`/__e2e__/mails?to=${encodeURIComponent(email)}`);
      const { mails } = (await res.json()) as { mails: { text: string }[] };
      return new RegExp(`#${kind}=([A-Za-z0-9_-]+)`).exec(mails.at(-1)?.text ?? '')?.[1] ?? '';
    };
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('#tgsIntro')).toBeHidden();
    // Crear cuenta: la respuesta no dice si el correo ya existía; el enlace llega al correo.
    // Pestañas visibles «Entrar» y «Crear cuenta» sobre el formulario.
    await expect(page.locator('#authPassword .auth-tab[data-pw-view="login"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.locator('#authPassword .auth-tab[data-pw-view="register"]').click();
    await expect(page.locator('#authPassword .auth-tab[data-pw-view="register"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.locator('#pwRegName').fill('Cliente Ficticio');
    await page.locator('#pwRegEmail').fill(email);
    await page.locator('#pwRegPassword').fill('Frase-larga-del-cliente-1');
    await page.locator('#pwRegPassword2').fill('Frase-larga-del-cliente-1');
    await page.locator('#pwRegTerms').check();
    await page.locator('#pwRegisterForm button[type="submit"]').click();
    await expect(page.locator('#pwMsg')).toContainText('Te enviamos un enlace');
    const verify = await mailLink('verificar');
    expect(verify).toMatch(/^[A-Za-z0-9_-]{40,}$/);

    // El enlace del correo activa la cuenta y entra; el token no queda en la barra.
    await page.goto(`/#verificar=${verify}`);
    await expect(page.locator('#toastStack')).toContainText('Cuenta activada');
    await expect(page).not.toHaveURL(/verificar=/);
    await expect(page.locator('#accountBtn')).toBeVisible();
    expect(((await (await page.request.get('/api/auth/me')).json()) as Me).authenticated).toBe(
      true,
    );

    // Salir y volver a entrar con correo y contraseña; una contraseña mala da un mensaje genérico.
    await page.request.post('/api/auth/logout', { headers: { 'x-tgs-csrf': '1' } });
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('#tgsIntro')).toBeHidden();
    await page.locator('#pwIdentifier').fill(email);
    await page.locator('#pwPassword').fill('no-es-la-contraseña');
    await page.locator('#pwLoginForm button[type="submit"]').click();
    await expect(page.locator('#pwMsg')).toHaveText('Correo, usuario o contraseña incorrectos.');
    await page.locator('#pwPassword').fill('Frase-larga-del-cliente-1');
    await page.locator('[data-eye="pwPassword"]').click();
    await expect(page.locator('#pwPassword')).toHaveAttribute('type', 'text');
    await page.locator('#pwLoginForm button[type="submit"]').click();
    await expect(page.locator('#toastStack')).toContainText('Acceso completado');
    await expect(page.locator('#loginModal')).toBeHidden();

    // «¿Olvidaste tu contraseña?»: el enlace abre el paso para elegir una nueva y entra.
    await page.request.post('/api/auth/logout', { headers: { 'x-tgs-csrf': '1' } });
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('#tgsIntro')).toBeHidden();
    await page.locator('#pwLoginForm [data-pw-view="forgot"]').click();
    await page.locator('#pwForgotEmail').fill(email);
    await page.locator('#pwForgotForm button[type="submit"]').click();
    await expect(page.locator('#pwMsg')).toContainText('Si hay una cuenta con ese correo');
    const reset = await mailLink('restablecer');
    expect(reset).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    await page.goto(`/#restablecer=${reset}`);
    await expect(page.locator('#pwResetForm')).toBeVisible();
    await expect(page).not.toHaveURL(/restablecer=/);
    await page.locator('#pwNew').fill('Otra-frase-del-cliente-2');
    await page.locator('#pwNew2').fill('Otra-frase-del-cliente-2');
    await page.locator('#pwResetForm button[type="submit"]').click();
    await expect(page.locator('#toastStack')).toContainText('Contraseña cambiada');
    expect(((await (await page.request.get('/api/auth/me')).json()) as Me).authenticated).toBe(
      true,
    );
  });

  test('entrar con Facebook y ver la red vinculada en Mi cuenta', async ({ page }) => {
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await page.locator('[data-provider="facebook"]').click();
    await page.waitForURL(/\/$/);
    // La cabecera muestra el nombre de usuario de la tienda, no el nombre real de la cuenta.
    await expect(page.locator('#accountName')).toHaveText(HANDLE);
    await page.locator('#accountBtn').click();
    // «Cuentas vinculadas»: una fila por red con su logo y su estado; solo las configuradas.
    const facebook = page.locator('#menuLinksList [data-provider="facebook"]');
    await expect(facebook).toHaveClass(/is-linked/);
    await expect(facebook).toContainText('Vinculada');
    await expect(facebook.locator('img')).toHaveAttribute('src', '/brand/acceso-facebook.svg');
    await expect(page.locator('#menuLinksCount')).toHaveText(/^1 de [12]$/);
    await expect(page.locator('#menuLinksHint')).toHaveText(
      /^(Entras a tu cuenta con Facebook|Vincula otra para seguir entrando aunque pierdas el acceso a una)\.$/,
    );
    await expect(page.locator('#menuLinksList')).not.toContainText('Discord');
    // Una red sin vincular es un enlace para vincularla (exige la sesión abierta).
    const pending = page.locator('#menuLinksList a.link-row');
    for (const link of await pending.all()) {
      await expect(link).toHaveAttribute('href', /^\/auth\/[a-z]+\?vincular=1$/);
      await expect(link).toContainText('Vincular');
    }

    // Con la sesión abierta, volver a la tienda muestra primero la presentación (catálogos y
    // precios); «Entrar» abre la tienda sin pedir otra vez el acceso.
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/entry-locked/);
    await expect(page.locator('#enterStoreBtn')).toBeVisible();
    await expect(page.locator('#accountName')).toHaveText(HANDLE); // sesión ya cargada
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('body')).not.toHaveClass(/entry-locked/);
    await expect(page.locator('#loginModal')).toBeHidden();
    await expect(page.locator('#accountName')).toHaveText(HANDLE);
  });

  test('el logo de la cabecera vuelve a la presentación, no al inicio de la tienda', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await page.locator('#accountBtn').click();
    await expect(page.locator('#accountMenu')).toBeVisible();
    await page.locator('#brandHome').click();
    // La bienvenida vuelve con su vitrina (catálogos y precios), el menú se cierra y el foco
    // queda en «Entrar»; la dirección no cambia.
    await expect(page.locator('body')).toHaveClass(/entry-locked/);
    await expect(page.locator('#entryExperience')).not.toHaveClass(/\bout\b/);
    await expect(page.locator('#entryShowcase')).toBeVisible();
    await expect(page.locator('#accountMenu')).toBeHidden();
    await expect(page.locator('#enterStoreBtn')).toBeFocused();
    await expect(page).not.toHaveURL(/#inicio/);
    // Sin sesión, «Entrar» vuelve a ofrecer acceder, crear cuenta o seguir como invitado.
    await enterAsGuest(page);
    await expect(page.locator('body')).not.toHaveClass(/entry-locked/);
  });

  test('al volver de Google sin sesión, el aviso se ve encima de la bienvenida', async ({
    page,
  }) => {
    // Así vuelve el servidor cuando el cliente cancela el acceso con Google.
    await page.goto('/?acceso=error&motivo=cancelado');
    const toast = page.locator('#toastStack .toast');
    await expect(toast).toContainText('Cancelaste el acceso');
    await expect(page).toHaveURL(/\/$/);
    // El aviso se ve ENCIMA de la bienvenida (antes quedaba debajo y el cliente no lo veía).
    const onTop = await toast.evaluate((el) => {
      const stack = el.parentElement;
      if (!stack) return false;
      // La pila no recibe clics (pointer-events: none): se activan solo para medir quién está arriba.
      stack.style.pointerEvents = 'auto';
      (el as HTMLElement).style.pointerEvents = 'auto';
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      stack.style.pointerEvents = '';
      (el as HTMLElement).style.pointerEvents = '';
      return el.contains(hit);
    });
    expect(onTop).toBe(true);
  });
});

test.describe('catálogo y carrito', () => {
  test('agregar, sumar, restar y vaciar actualiza carrito y totales con precios del servidor', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    const card = product(page, '100 + 10 Diamantes');
    await card.locator('.add-btn').click();
    await card.locator('[data-op="plus"]').click();
    await expect(page.locator('#smartTotal')).toHaveText('$ 7.600 COP');
    await expect(page.locator('#cartBadge')).toHaveText('2');
    expect((await storedState(page)).qty).toEqual({ 'ff-110': 2 });
    await card.locator('[data-op="minus"]').click();
    await expect(page.locator('#smartTotal')).toHaveText('$ 3.800 COP');
    await page.locator('#smartClear').click();
    await expect(page.locator('#cartBadge')).toHaveText('0');
  });

  test('no permite más de 5 unidades por paquete', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    const card = product(page, '310 + 31 Diamantes');
    await card.locator('.add-btn').click();
    for (let i = 0; i < 6; i += 1) await card.locator('[data-op="plus"]').click();
    await expect(card.locator('.qty span')).toHaveText('5');
    await expect(page.locator('#toastStack')).toContainText('Máximo 5 unidades');
  });

  test('la tarifa promo muestra el ahorro sin cambiar lo que cobra el servidor', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await page.locator('.tariff-toggle button[data-tariff="promo"]').click();
    await expect(product(page, '100 + 10 Diamantes').locator('s')).toHaveText('$ 4.000 COP');
    await expect(product(page, '100 + 10 Diamantes').locator('.product-price strong')).toHaveText(
      '$ 3.800 COP',
    );
  });

  test('radar promo: horario del fin de semana en hora de Colombia, del visitante y UTC', async ({
    page,
  }) => {
    for (const active of [false, true]) {
      await page.unroute('**/api/config');
      await page.route('**/api/config', async (route) => {
        const response = await route.fetch();
        const json = (await response.json()) as Record<string, unknown>;
        await route.fulfill({
          response,
          json: {
            ...json,
            promo: {
              schedule: 'weekends',
              timeZone: 'America/Bogota',
              active,
              startsAt: '2026-10-10T05:00:00.000Z',
              endsAt: '2026-10-12T05:00:00.000Z',
            },
          },
        });
      });
      await page.goto('/');
      await enterAsGuest(page);
      // La franja anuncia el mayor ahorro real (normal − promo) y abre la tabla de tarifas.
      await expect(page.locator('#promoStrip')).toContainText(
        active ? 'Promo activa hoy' : 'Promo sáb. y dom.',
      );
      // Toda promoción dice hasta cuándo rige (Ley 1480, art. 33), en hora de Colombia.
      await expect(page.locator('#promoStrip .promo-validity')).toContainText(
        active ? 'Válida hasta el dom' : 'Del sáb',
      );
      await expect(page.locator('#promoStrip .promo-validity')).toContainText(
        '11:59 p. m. (hora de Colombia)',
      );
      await page.locator('#promoStrip').click();
      await expect(page.locator('#promoModal')).toBeVisible();
      const rows = page.locator('#tariffBoard tbody tr');
      await expect(rows).toHaveCount(6);
      // Ahorro real: $4.000 − $3.800 = $200 (nunca un «antes» inflado).
      await expect(rows.first()).toContainText('100 + 10');
      await expect(rows.first().locator('td')).toHaveText(['$4.000', '$3.800', '$200']);
      await expect(page.locator('#promoBadge')).toHaveText(active ? 'LIVE' : 'PRÓXIMA');
      await expect(page.locator('#promoStatus')).toContainText(
        active ? 'Termina el dom' : 'Empieza el sáb',
      );
      await expect(page.locator('#promoStatus')).toContainText('(hora de Colombia)');
      await expect(page.locator('#promoTimes')).toContainText('Colombia (UTC−5): sáb');
      await expect(page.locator('#promoTimes')).toContainText('Hora general (UTC): sáb');
      await page.locator('#activatePromo').click();
      await expect(page.locator('#promoModal')).toBeHidden();
    }
  });

  test('el cajón lateral lista y elimina productos', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await product(page, '520 + 52 Diamantes').locator('.add-btn').click();
    await page.locator('#cartBtn').click();
    await expect(page.locator('#drawerItems')).toContainText('520 + 52 Diamantes');
    await page.locator('#drawerItems [data-drawer-op="remove"]').click();
    await expect(page.locator('#drawerItems')).toContainText('No hay recargas');
  });

  test('favoritos: marcar, listar y agregar desde el modal', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await product(page, '1.060 + 106 Diamantes').locator('.fav-btn').click();
    await page.locator('#favoritesBtn').click();
    await expect(page.locator('#favoritesList')).toContainText('1.060 + 106 Diamantes');
    await page.locator('#favoritesList [data-fav-op="add"]').click();
    await expect(page.locator('#cartBadge')).toHaveText('1');
  });

  test('los juegos "próximamente" no cambian el catálogo', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    // aria-disabled no bloquea el clic real del usuario (Playwright sí lo trata como deshabilitado).
    await page.locator('.game-tab[data-game="roblox"]').click({ force: true });
    await expect(page.locator('#toastStack')).toContainText('próximamente');
    await expect(page.locator('#products .product')).toHaveCount(6);
  });

  test('el carrito persiste al recargar (solo preferencias, sin datos personales)', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await product(page, '2.180 + 218 Diamantes').locator('.add-btn').click();
    await page.locator('#customerName').fill('Nombre Privado');
    await page.reload();
    await enterAsGuest(page);
    await expect(page.locator('#cartBadge')).toHaveText('1');
    const all = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    expect(all).not.toContain('Nombre Privado');
  });
});

test.describe('carrito y favoritos (mejoras)', () => {
  test('vaciar el carrito se puede deshacer', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await product(page, '310 + 31 Diamantes').locator('.add-btn').click();
    await page.locator('#smartClear').click();
    await expect(page.locator('#cartBadge')).toHaveText('0');
    await page.locator('#toastStack .toast-action').click();
    await expect(page.locator('#cartBadge')).toHaveText('1');
  });

  test('el carrito lateral muestra el ahorro de la promoción', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
    await page.locator('#cartBtn').click();
    await expect(page.locator('#drawerSaving')).toHaveText(
      'Ahorras $ 200 COP con la promoción vigente',
    );
  });

  test('favoritos: quitar (con deshacer) desde el modal', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await product(page, '520 + 52 Diamantes').locator('.fav-btn').click();
    await page.locator('#favoritesBtn').click();
    await page.locator('#favoritesList [data-fav-op="remove"]').click();
    await expect(page.locator('#favoritesList')).toContainText(
      'Todavía no tienes paquetes favoritos',
    );
    await page.locator('#toastStack .toast-action').click();
    await expect(page.locator('#favoritesList')).toContainText('520 + 52 Diamantes');
  });

  test('"Revisar pedido" lleva al siguiente paso que falta', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
    await page.locator('#smartReview').click();
    await expect(page.locator('#playerUid')).toBeFocused();
  });

  test('cada paquete muestra su arte y, en el celular, la barra de compra lleva al siguiente paso', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    // Arte propio por paquete (montón, bolsa, cofre, bóveda): todas las imágenes cargan. Son
    // `loading="lazy"`: Firefox solo las pide cerca de la pantalla, así que se recorren como un
    // visitante que baja por el catálogo.
    const art = page.locator('#products .product-visual.has-art img');
    await expect(art).toHaveCount(6);
    for (const img of await art.all()) await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        page
          .locator('#products .product-visual.has-art img')
          .evaluateAll((imgs) =>
            imgs.every(
              (img) =>
                (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
            ),
          ),
      )
      .toBe(true);
    // En escritorio el carrito lateral basta: la barra no aparece.
    await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
    await expect(page.locator('#buyBar')).toBeHidden();
    // En el celular: lo elegido y el total siempre a la vista, y un toque al siguiente paso.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#buyBar')).toBeVisible();
    await expect(page.locator('#buyBarCount')).toHaveText('1 paquete');
    await expect(page.locator('#buyBarTotal')).toHaveText(/3\.800/);
    await page.locator('#buyBarGo').click();
    await expect(page.locator('#playerUid')).toBeFocused();
  });

  test('la bienvenida muestra los paquetes del catálogo en su vitrina y su botón lleva al acceso', async ({
    page,
  }) => {
    await page.goto('/');
    const tiles = page.locator('#entryShowcase .entry-tile');
    await expect(tiles).toHaveCount(6);
    await expect
      .poll(() =>
        tiles
          .locator('img')
          .evaluateAll((imgs) =>
            imgs.every(
              (img) =>
                (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
            ),
          ),
      )
      .toBe(true);
    // Cantidad y precio salen del catálogo del servidor, el mismo de las tarjetas de la tienda.
    const first = page.locator('#entryShowcase .entry-tile[data-units="110"]');
    await expect(first.locator('figcaption b')).toHaveText('110');
    await expect(first.locator('figcaption em')).toHaveText(/3\.800/);
    // El logotipo es la imagen vectorial de la marca y tiene nombre para lectores de pantalla.
    // (Hay dos: la clara del modo oscuro y la de tinta del modo claro; se ve una sola.)
    await expect(page.locator('#entryExperience .entry-logo:visible')).toHaveAttribute(
      'alt',
      'TayGameStore',
    );
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('#loginModal')).toBeVisible();
  });

  test('el carrito se sincroniza entre pestañas', async ({ page, context }) => {
    await page.goto('/');
    await enterAsGuest(page);
    const other = await context.newPage();
    await other.goto('/');
    await enterAsGuest(other);
    await product(page, '2.180 + 218 Diamantes').locator('.add-btn').click();
    await expect(other.locator('#cartBadge')).toHaveText('1');
  });
});

test.describe('estado de la tienda y soporte', () => {
  test('el panel del inicio muestra el estado real del servidor, sin cifras fijas', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    // Servidor de pruebas: catálogo cargado, consulta de jugador disponible y pagos sandbox.
    await expect(page.locator('#meterCatalog')).toHaveAttribute('data-state', 'ok');
    await expect(page.locator('#meterCatalog b')).toHaveText('Activo');
    await expect(page.locator('#meterPlayer b')).toHaveText('Al instante');
    await expect(page.locator('#meterPayment')).toHaveAttribute('data-state', 'partial');
    await expect(page.locator('#meterPayment b')).toHaveText('Prueba');
    // Precio «desde» y el aviso de modo prueba en una línea; sin notas largas por fila.
    await expect(page.locator('#operationText strong')).toContainText('Desde $');
    await expect(page.locator('#operationText')).toContainText('sin cobros reales');
    await expect(page.locator('.meter-list small')).toHaveCount(0);
    // Sin LEGAL_DELIVERY_TIME la entrega dice cómo llega la recarga (nunca un plazo inventado).
    await expect(page.locator('#meterDelivery b')).toHaveText('A tu ID');
    await expect(page.locator('#liveTag')).toHaveText('Modo prueba');
    await expect(page.locator('#heroChecked')).toHaveText(/^Actualizado \d/);
    await expect(page.locator('.meter-list')).not.toContainText('%');
    // Los accesos del pie llevan a la protección del flujo y al verificador de comprobantes.
    await page.locator('#heroSecurityBtn').click();
    await expect(page.locator('#securityModal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#securityModal')).toBeHidden();
    await expect(page.locator('.hero-panel-foot a')).toHaveAttribute(
      'href',
      '#verificar-comprobante',
    );
  });

  test('con plazo de entrega configurado, el panel lo muestra en su fila', async ({ page }) => {
    // Solo la respuesta de /api/config cambia: el resto viene del servidor de pruebas.
    await page.route('**/api/config', async (route) => {
      const response = await route.fetch();
      const json = (await response.json()) as Record<string, unknown>;
      await route.fulfill({ response, json: { ...json, deliveryTime: '24 horas' } });
    });
    await page.goto('/');
    await enterAsGuest(page);
    await expect(page.locator('#meterDelivery b')).toHaveText('24 horas');
  });

  test('el panel del inicio se lee sin textos montados, también en el celular', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/');
    await enterAsGuest(page);
    await expect(page.locator('#meterCatalog b')).toHaveText('Activo');
    const problems = await page.locator('.hero-panel').evaluate((panel) => {
      const box = panel.getBoundingClientRect();
      const found: string[] = [];
      for (const row of panel.querySelectorAll('.meter-list > div')) {
        // Etiqueta, barra y valor de cada fila: dentro del panel y sin pisarse.
        const parts = [...row.querySelectorAll('dt, i, b')].filter(
          (el) => el.tagName === 'I' || el.textContent?.trim(),
        );
        for (const el of parts) {
          const r = el.getBoundingClientRect();
          if (r.left < box.left - 0.5 || r.right > box.right + 0.5) found.push(`${row.id}: sale`);
        }
        parts.forEach((a, i) =>
          parts.slice(i + 1).forEach((b) => {
            const p = a.getBoundingClientRect();
            const q = b.getBoundingClientRect();
            const cross =
              p.left < q.right - 0.5 &&
              q.left < p.right - 0.5 &&
              p.top < q.bottom - 0.5 &&
              q.top < p.bottom - 0.5;
            if (cross) found.push(`${row.id}: ${a.tagName} sobre ${b.tagName}`);
          }),
        );
      }
      return found;
    });
    expect(problems).toEqual([]);
  });

  test('las burbujas de soporte solo muestran los canales configurados', async ({ page }) => {
    await page.goto('/');
    // En la pantalla de bienvenida no hay burbujas: solo dentro de la tienda.
    await expect(page.locator('body')).toHaveClass(/entry-locked/);
    await expect(page.locator('#supportFloat')).toBeHidden();
    await enterAsGuest(page);
    await expect(page.locator('#supportFloat')).toBeVisible();
    // El servidor de pruebas solo define SUPPORT_EMAIL.
    const email = page.locator('#floatEmail');
    await expect(email).toBeVisible();
    await expect(email).toHaveAttribute('href', /^mailto:soporte@example\.com\?subject=/);
    // Antes de comprar, el mensaje es una consulta (nunca «pedido BORRADOR»).
    await expect(email).toHaveAttribute(
      'href',
      /subject=Consulta%20TayGameStore&body=Hola%20TayGameStore/,
    );
    await expect(page.locator('#floatWhatsApp')).toBeHidden();
    await expect(page.locator('#supportWhatsappState')).toHaveText('No disponible por ahora');
    const box = await email.boundingBox();
    expect(box?.width).toBe(box?.height);
  });

  test('con WhatsApp y correo configurados, las dos burbujas flotan abajo a la derecha', async ({
    page,
  }) => {
    // Número ficticio (57 + diez ceros no existe): el servidor de pruebas no define WhatsApp.
    await page.route('**/api/config', async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { support?: Record<string, unknown> };
      await route.fulfill({
        response,
        json: { ...body, support: { ...body.support, whatsapp: '570000000000' } },
      });
    });
    await page.goto('/');
    await expect(page.locator('#supportFloat')).toBeHidden();
    await enterAsGuest(page);
    const wa = page.locator('#floatWhatsApp');
    const mail = page.locator('#floatEmail');
    await expect(wa).toBeVisible();
    await expect(mail).toBeVisible();
    await expect(wa).toHaveAttribute('href', /^https:\/\/wa\.me\/570000000000\?text=Hola/);
    await expect(page.locator('#supportWhatsappState')).toHaveText('Canal oficial disponible');
    const viewport = page.viewportSize();
    const a = await wa.boundingBox();
    const b = await mail.boundingBox();
    if (!a || !b || !viewport) throw new Error('sin medidas');
    // Una sobre otra, sin taparse, dentro de la ventana y pegadas al borde derecho.
    expect(a.y + a.height).toBeLessThanOrEqual(b.y);
    expect(Math.max(a.x + a.width, b.x + b.width)).toBeLessThanOrEqual(viewport.width);
    expect(viewport.width - (b.x + b.width)).toBeLessThan(40);
    expect(b.y + b.height).toBeLessThanOrEqual(viewport.height);
  });

  test('"Mis favoritos" en el menú de cuenta abre los favoritos guardados', async ({ page }) => {
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await page.locator('[data-provider="facebook"]').click();
    await expect(page.locator('#accountName')).toHaveText(HANDLE);
    await product(page, '520 + 52 Diamantes').locator('.fav-btn').click();
    // Con sesión, el ícono de la cuenta abre «Mi perfil»; sus accesos son los del menú.
    await page.locator('#accountBtn').click();
    await page.locator('#profilePage .pf-list button', { hasText: 'Mis favoritos' }).click();
    await expect(page.locator('#favoritesModal')).toBeVisible();
    await expect(page.locator('#favoritesList')).toContainText('520 + 52 Diamantes');
    await expect(page.locator('#favoritesList [data-fav-op="remove"]')).toHaveCSS(
      'color',
      'rgb(255, 159, 176)',
    );
  });
});

test.describe('búsqueda y navegación', () => {
  test('la búsqueda encuentra paquetes y ofrece buscar un UID', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await page.locator('#searchBtn').click();
    await page.locator('#searchInput').fill('5.600');
    await expect(page.locator('#searchResults')).toContainText('5.600 + 560 Diamantes');
    await page.locator('#searchInput').fill('123456789');
    await page.locator('#searchResults .search-result').first().click();
    await expect(page.locator('#playerFinderModal')).toBeVisible();
    await expect(page.locator('#finderResult')).toContainText('UID 123456789');
  });

  test('la tecla "/" abre la búsqueda', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await page.keyboard.press('/');
    await expect(page.locator('#searchPanel')).toBeVisible();
  });

  test('el botón de cuenta de un invitado abre su menú, con «Iniciar sesión» a un clic', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await expect(page.locator('#accountName')).toHaveText(HANDLE);
    await page.locator('#accountBtn').click();
    await expect(page.locator('#accountMenu')).toBeVisible();
    await expect(page.locator('#menuProfile')).toBeVisible();
    await page.locator('#menuLogin').click();
    await expect(page.locator('#loginModal')).toBeVisible();
  });

  test('el invitado recibe un nombre de usuario al azar y lo puede cambiar', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    const name = page.locator('#accountName');
    await expect(name).toHaveText(HANDLE);
    const assigned = (await name.textContent()) ?? '';

    await page.locator('#accountBtn').click();
    await expect(page.locator('#menuName')).toHaveText(assigned);
    await page.locator('#menuProfile').click();
    await expect(page.locator('#profileModal')).toBeVisible();
    await expect(page.locator('#profileHandle')).toHaveValue(assigned);

    // Nombres de la tienda: los rechaza el servidor, con el motivo.
    await page.locator('#profileHandle').fill('TayGameStore');
    await page.locator('#profileSaveBtn').click();
    await expect(page.locator('#profileStatus')).toContainText('reservado');
    // Formato inválido: lo avisa el navegador sin llamar al servidor.
    await page.locator('#profileHandle').fill('Lobo Feroz');
    await page.locator('#profileSaveBtn').click();
    await expect(page.locator('#profileStatus')).toContainText('3 a 20 caracteres');
    await expect(name).toHaveText(assigned);

    const chosen = `Jugador_${Date.now() % 100_000}`;
    await page.locator('#profileHandle').fill(chosen);
    await page.locator('#profileSaveBtn').click();
    await expect(page.locator('#profileModal')).toBeHidden();
    await expect(name).toHaveText(chosen);

    // El mismo navegador conserva su nombre al volver.
    await page.reload();
    await enterAsGuest(page);
    await expect(name).toHaveText(chosen);
  });
});

test.describe('compra completa (invitado)', () => {
  test('una consulta vieja del pedido nunca deshace la confirmación del cliente', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    const ref = await createOrder(page, '765432555');
    expect(
      (
        await operator(page, 'verify', { ref, nickname: 'JugadorCarrera', region: 'Colombia' })
      ).ok(),
    ).toBe(true);
    await page.locator('#refreshOrderBtn').click();
    await expect(page.locator('#playerResult')).toContainText('Vas a recargar a: JugadorCarrera');

    // El sondeo automático (cada 5 s) lee el pedido ANTES de que el cliente confirme, pero su
    // respuesta llega DESPUÉS (red lenta): no debe volver a mostrar "Confirma tu cuenta".
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let held = () => {};
    const pollHeld = new Promise<void>((resolve) => (held = resolve));
    await page.route(
      `**/api/orders/${ref}`,
      async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const stale = await route.fetch();
        held();
        await gate;
        await route.fulfill({ response: stale });
      },
      { times: 1 },
    );
    await pollHeld;
    await page.locator('#confirmPlayer').click();
    await expect(page.locator('#invoiceState')).toHaveText('Pago pendiente');
    const staleDelivered = page.waitForResponse(
      (r) => r.url().endsWith(`/api/orders/${ref}`) && r.request().method() === 'GET',
    );
    release();
    await staleDelivered;
    // Sin reintentos: justo después de llegar la respuesta vieja el estado sigue siendo el nuevo.
    await page.waitForTimeout(300);
    expect(await page.locator('#invoiceState').textContent()).toBe('Pago pendiente');
    expect(await page.locator('#confirmPlayer').count()).toBe(0);
  });

  test('UID → pedido → verificación → "Sí, es mi cuenta" → Pagar → Mercado Pago → entrega', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    const ref = await createOrder(page, '765432198');
    await expect(page.locator('#invoiceState')).toHaveText('Verificando jugador');
    await expect(page.locator('#payBtn')).toBeDisabled();

    // El operador verifica el jugador con una fuente legítima.
    expect(
      (await operator(page, 'verify', { ref, nickname: 'JugadorE2E', region: 'Colombia' })).ok(),
    ).toBe(true);
    await page.locator('#refreshOrderBtn').click();
    await expect(page.locator('#playerResult')).toContainText('Vas a recargar a: JugadorE2E');
    await page.locator('#confirmPlayer').click();
    await expect(page.locator('#invoiceState')).toHaveText('Pago pendiente');
    await expect(page.locator('#invoiceNick')).toHaveText('JugadorE2E');

    // Confirmado el jugador, "Pagar" lleva directo al cobro (sin ventanas intermedias).
    await expect(page.locator('#payBtn')).toHaveText('Pagar con Mercado Pago');
    await expect(page.locator('#serverState')).toContainText('Modo prueba');
    await page.locator('#payBtn').click();

    // Vuelve de "Mercado Pago": el servidor confirma el pago (webhook + consulta).
    await page.waitForURL(/\/#seguimiento$/);
    await expect(page.locator('#invoiceState')).toHaveText('Pago confirmado');
    await expect(page.locator('#trackPayment')).toHaveClass(/done/);
    // Al volver se ve la ruta de seguimiento completa, justo bajo la cabecera.
    await expect
      .poll(() =>
        page.evaluate(() => document.getElementById('seguimiento')?.getBoundingClientRect().top),
      )
      .toBeCloseTo(82, -1);

    expect((await operator(page, 'deliver', { ref })).ok()).toBe(true);
    await page.locator('#refreshOrderBtn').click();
    await expect(page.locator('#invoiceState')).toHaveText('¡Envío exitoso!');
    await expect(page.locator('#trackingMessage')).toHaveText(
      '¡Envío exitoso! La recarga ya está en tu cuenta del juego.',
    );

    await page.locator('#accountBtn').click();
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.getElementById('menuHistory')?.click());
    await expect(page.locator('#historyList')).toContainText(ref);
    await expect(page.locator('#historyList')).toContainText('¡Envío exitoso!');
  });

  test('Nequi: llave Bre-B → aviso pendiente → el dueño confirma → ENVIADO → «¡Envío exitoso!»', async ({
    page,
  }) => {
    expect((await operator(page, 'player-verification', { mode: 'customer' })).ok()).toBe(true);
    expect((await operator(page, 'nequi', { enabled: true })).ok()).toBe(true);
    try {
      await page.goto('/');
      await enterAsGuest(page);
      // Dos grupos separados: Mercado Pago y Nequi (cada uno con su propio flujo).
      await expect(page.locator('#payProviderMp')).toBeVisible();
      await expect(page.locator('#payProviderNequi')).toBeVisible();
      await expect(page.locator('#faqNequi')).not.toHaveAttribute('hidden', '');
      await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
      await page.locator('#playerUid').fill('734567855');
      await page.locator('#verifyBtn').click();
      await page.locator('#playerUidConfirm').fill('734567855');
      await page.locator('#confirmUid').click();
      await expect(page.locator('#playerResult')).toContainText('ID 734567855 confirmado ✓');
      await page.locator('#customerName').fill('Cliente Nequi');
      await page.locator('#customerEmail').fill('nequi-e2e@example.com');
      await page.locator('#payMeansNequi').check();
      await expect(page.locator('#invoiceMethod')).toHaveText('Nequi');
      await expect(page.locator('#payMeansHint')).toContainText('Sin Mercado Pago');
      await page.locator('#acceptTerms').check();
      await expect(page.locator('#payBtn')).toHaveText('Pagar por Nequi $ 3.800 COP');
      await expect(page.locator('#paymentState')).toContainText('no pasa por Mercado Pago');
      // Ningún texto del botón habla de Mercado Pago mientras se prepara el pago por Nequi.
      const payTexts: string[] = [];
      await page.exposeFunction('tgsPayText', (text: string) => payTexts.push(text));
      await page.evaluate(() => {
        const button = document.getElementById('payBtn');
        if (!button) return;
        new MutationObserver(() =>
          (window as unknown as { tgsPayText: (t: string) => void }).tgsPayText(
            button.textContent ?? '',
          ),
        ).observe(button, { childList: true, characterData: true, subtree: true });
      });
      await page.locator('#payBtn').click();
      // Nunca se abre Mercado Pago: quedan las instrucciones de la transferencia.
      await expect(page.locator('#nequiBox')).toBeVisible();
      expect(page.url()).not.toContain('mercadopago');
      expect(payTexts.join(' | ')).not.toContain('Mercado Pago');
      // Con el pedido en Nequi, las opciones de Mercado Pago desaparecen (no hay botón para
      // abrirlo): solo Nequi.
      await expect(page.locator('#payProviderMp')).toBeHidden();
      await expect(page.locator('#payMeansNequi')).toBeChecked();
      await expect(page.locator('#nequiBox')).not.toContainText('Mercado Pago');
      const ref = (await page.locator('#invoiceRef').textContent()) ?? '';
      expect(ref).toMatch(/^TGS-[0-9A-Z]{10}$/);
      // Datos ficticios del servidor: total exacto, llave Bre-B (con «Copiar»), celular,
      // titular e ID del pedido; y el aviso de que el pedido queda pendiente.
      await expect(page.locator('#nequiAmount')).toHaveText('$ 3.800 COP');
      await expect(page.locator('#nequiKey')).toHaveText('@tiendapruebas');
      await expect(page.locator('#nequiCopyKey')).toBeVisible();
      await expect(page.locator('#nequiPhone')).toHaveText('3001234567');
      // Titular enmascarado: el nombre completo del dueño nunca llega al navegador.
      await expect(page.locator('#nequiHolder')).toHaveText('Tie*** de Pru***');
      await expect(page.locator('#nequiBox')).not.toContainText('Tienda de Pruebas');
      await expect(page.locator('#nequiHolderCheck')).toBeVisible();
      await expect(page.locator('#nequiRef')).toHaveText(ref);
      await expect(page.locator('#nequiBox')).toContainText('pendiente');
      await expect(page.locator('#trackingMessage')).toContainText(
        'Falta tu transferencia por Nequi',
      );
      // El aviso del cliente no es un pago: el pedido sigue esperando la verificación.
      await page.locator('#nequiLast4').fill('4321');
      await page.locator('#nequiCustomerRef').fill('M0000PRUEBA');
      await page.locator('#nequiReportBtn').click();
      // «Ya transferí» muestra la pestaña «Compra exitosa» con la espera (el pedido no queda pagado).
      await expect(page.locator('#orderSent')).toBeVisible();
      await expect(page.locator('#orderSentTitle')).toHaveText('Compra exitosa');
      await expect(page.locator('#orderSentWait')).toContainText('en un máximo de 30 minutos');
      await expect(page.locator('#nequiStatus')).toContainText('Recibimos tu aviso');
      await expect(page.locator('#invoiceState')).toHaveText('Transferencia Nequi por verificar');
      await expect(page.locator('#trackingMessage')).toContainText('Sigue pendiente');
      await expect(page.locator('#trackingMessage')).not.toContainText('Mercado Pago');

      // El dueño confirma solo al ver el dinero en su app y, hecha la recarga a mano, marca
      // ENVIADO (los botones del panel se prueban en «panel de administración»).
      expect((await operator(page, 'confirm-nequi', { ref })).ok()).toBe(true);
      await page.locator('#refreshOrderBtn').click();
      await expect(page.locator('#invoiceState')).toHaveText('Pago confirmado');
      await expect(page.locator('#nequiBox')).toBeHidden();
      // El medio, sin repetir el estado (que tiene su propia celda).
      await expect(page.locator('#invoiceMethod')).toHaveText('Nequi');
      await expect(page.locator('#trackingMessage')).toHaveText(
        'Pago verificado en nuestra cuenta Nequi. Preparando tu recarga.',
      );
      expect((await operator(page, 'deliver', { ref })).ok()).toBe(true);
      await page.locator('#refreshOrderBtn').click();
      await expect(page.locator('#invoiceState')).toHaveText('¡Envío exitoso!');
      await expect(page.locator('#trackDelivery small')).toHaveText('¡Envío exitoso!');
      await expect(page.locator('#trackingMessage')).toContainText('¡Envío exitoso!');
    } finally {
      await operator(page, 'nequi', { enabled: false });
      await operator(page, 'player-verification', { mode: 'operator' });
    }
  });

  test('estilo LootBar: ID → lo repito y confirmo → pedido listo → pago → entrega, sin esperar al equipo', async ({
    page,
  }) => {
    expect((await operator(page, 'player-verification', { mode: 'customer' })).ok()).toBe(true);
    try {
      await page.goto('/');
      await enterAsGuest(page);
      await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
      await page.locator('#playerUid').fill('734567812');
      await page.locator('#verifyBtn').click();
      await expect(page.locator('#playerResult')).toContainText('Vas a recargar al ID 734567812');
      await expect(page.locator('#nickState')).toHaveText('Pendiente');

      // Repetirlo mal no lo acepta; bien, sí.
      await page.locator('#playerUidConfirm').fill('734567813');
      await page.locator('#confirmUid').click();
      await expect(page.locator('#playerResult')).toContainText('Vas a recargar al ID');
      await page.locator('#playerUidConfirm').fill('734567812');
      await page.locator('#confirmUid').click();
      await expect(page.locator('#playerResult')).toContainText('ID 734567812 confirmado ✓');
      await expect(page.locator('#nickState')).toHaveText('Listo');

      // El servidor de la cuenta viaja con el pedido (la recarga se entrega allí).
      await expect(page.locator('#playerServer')).toHaveValue('latam');
      await page.locator('#playerServer').selectOption('brasil');
      await expect(page.locator('#invoiceRegion')).toHaveText('Brasil');

      await page.locator('#customerName').fill('Cliente Directo');
      await page.locator('#customerEmail').fill('directo-e2e@example.com');
      // El medio de pago se elige a la vista (como en otras tiendas de recargas).
      await expect(page.locator('#payBtn')).toBeEnabled();
      // Nequi es un método aparte (sin Mercado Pago): sin activarlo, la tienda no lo ofrece.
      await expect(page.locator('#payProviderNequi')).toBeHidden();
      await expect(page.locator('#faqNequi')).toBeHidden();
      await page.getByRole('radio', { name: /PSE/ }).check();
      await expect(page.locator('#invoiceMethod')).toHaveText('PSE');
      await expect(page.locator('#payMeansHint')).toContainText('eliges tu banco');
      await page.locator('#acceptTerms').check();
      // Un solo paso: "Pagar" crea el pedido y lleva directo a Mercado Pago, sin esperar al equipo.
      await expect(page.locator('#payBtn')).toHaveText('Pagar $ 3.800 COP');
      await page.locator('#payBtn').click();
      await page.waitForURL(/\/#seguimiento$/);
      await expect(page.locator('#invoiceRef')).toHaveText(/^TGS-[0-9A-Z]{10}$/);
      const ref = (await page.locator('#invoiceRef').textContent()) ?? '';
      await expect(page.locator('#invoiceRegion')).toHaveText('Brasil');
      await expect(page.locator('#invoiceState')).toHaveText('Pago confirmado');

      // Cualquiera comprueba que el comprobante es real (pegando la línea completa del código);
      // uno alterado en un solo carácter no pasa.
      const code = (await page.locator('#invoiceCode').textContent()) ?? '';
      expect(code).toMatch(/V1-/);
      await page.locator('#verifyRef').fill(ref.toLowerCase());
      await page.locator('#verifyCode').fill(code);
      await page.locator('#verifyReceiptBtn').click();
      await expect(page.locator('#verifyReceiptResult')).toContainText('Comprobante auténtico');
      await expect(page.locator('#verifyReceiptResult')).toContainText(
        'Pago confirmado · recarga por entregar',
      );
      await expect(page.locator('#verifyReceiptResult')).toContainText('$ 3.800 COP');
      const forged = code.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
      await page.locator('#verifyCode').fill(forged);
      await page.locator('#verifyReceiptBtn').click();
      await expect(page.locator('#verifyReceiptResult')).toContainText('No es auténtico');

      // Antes de entregar no hay formulario de reseña, y la tienda no muestra reseñas inventadas.
      await expect(page.locator('#reviewBox')).toBeHidden();
      await expect(page.locator('#reviewsCount')).toHaveText('Aún no hay reseñas publicadas');
      await expect(page.locator('#reviewsList .review-card')).toHaveCount(0);

      expect((await operator(page, 'deliver', { ref })).ok()).toBe(true);
      await page.locator('#refreshOrderBtn').click();
      await expect(page.locator('#invoiceState')).toHaveText('¡Envío exitoso!');

      // Entregado: el comprador califica su compra (estrellas + comentario opcional).
      await expect(page.locator('#reviewForm')).toBeVisible();
      await page.locator('#reviewSubmit').click();
      await expect(page.locator('#reviewMsg')).toHaveText('Elige de 1 a 5 estrellas.');
      await page.locator('label[for="rate5"]').click();
      await page.locator('#reviewComment').fill('Me llegaron los diamantes rápido. Recomendada.');
      await page.locator('#reviewSubmit').click();
      await expect(page.locator('#reviewDone')).toContainText(
        'Publicaremos tu reseña cuando la revisemos',
      );
      await expect(page.locator('#reviewForm')).toBeHidden();

      // El dueño la publica y aparece en la tienda con nombre de pila e inicial.
      expect((await operator(page, 'moderate-reviews', { action: 'publish' })).ok()).toBe(true);
      await page.reload();
      await expect(page.locator('#reviewsCount')).toHaveText('1 reseña verificada');
      await expect(page.locator('#reviewsAverage')).toHaveText('5,0');
      const card = page.locator('#reviewsList .review-card');
      await expect(card).toHaveCount(1);
      await expect(card).toContainText('Me llegaron los diamantes rápido. Recomendada.');
      await expect(card).toContainText('Cliente D.');
      await expect(card).toContainText('Compra verificada · 100 + 10 Diamantes');
      await expect(card).not.toContainText('directo-e2e@example.com');
      await expect(card).not.toContainText('734567812');
    } finally {
      await operator(page, 'moderate-reviews', { action: 'hide' });
      await operator(page, 'player-verification', { mode: 'operator' });
    }
  });

  test('entrega automática: pago aprobado → «Ver mi PIN» con instrucciones de canje', async ({
    page,
  }) => {
    expect((await operator(page, 'player-verification', { mode: 'customer' })).ok()).toBe(true);
    expect(
      (
        await operator(page, 'pin-auto', {
          on: true,
          sku: 'ff-110',
          codes: ['E2E-PIN-ABCD-0001'],
        })
      ).ok(),
    ).toBe(true);
    try {
      await page.goto('/');
      await enterAsGuest(page);
      await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
      await page.locator('#playerUid').fill('745612398');
      await page.locator('#verifyBtn').click();
      await page.locator('#playerUidConfirm').fill('745612398');
      await page.locator('#confirmUid').click();
      await page.locator('#customerName').fill('Cliente PIN');
      await page.locator('#customerEmail').fill('pin-e2e@example.com');
      await page.locator('#payMeansCard').check();
      await page.locator('#acceptTerms').check();
      await expect(page.locator('#pinBox')).toBeHidden();
      await page.locator('#payBtn').click();
      await page.waitForURL(/\/#seguimiento$/);
      // Sin que el dueño haga nada: entregado con el PIN del inventario.
      await expect(page.locator('#trackDelivery')).toContainText('PIN entregado');
      await expect(page.locator('#pinBox')).toBeVisible();
      await expect(page.locator('#pinBox')).toContainText('pagostore.com');
      await expect(page.locator('#pinList')).toBeEmpty();
      await page.locator('#showPins').click();
      await expect(page.locator('#pinList')).toContainText('E2EPINABCD0001');
      await expect(page.locator('#showPins')).toBeHidden();
    } finally {
      await operator(page, 'pin-auto', { on: false });
      await operator(page, 'player-verification', { mode: 'operator' });
    }
  });

  test('el pedido se recupera tras recargar la página', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    const ref = await createOrder(page, '765432199');
    await page.reload();
    // El último pedido se carga, pero la tienda abre con la presentación (no se la salta).
    await expect(page.locator('body')).toHaveClass(/entry-locked/);
    await enterAsGuest(page);
    await expect(page.locator('#invoiceRef')).toHaveText(ref);
    await expect(page.locator('#invoiceState')).toHaveText('Verificando jugador');
    const all = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    expect(all).not.toContain('@example.com');
  });

  test('"Nuevo pedido" empieza un pedido nuevo sin borrar el anterior del servidor', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await createOrder(page, '765432200');
    await page.locator('#newInvoiceBtn').click();
    // Sin pedido no hay factura: solo el resumen de la compra.
    await expect(page.locator('#invoiceRef')).toHaveText('RESUMEN');
    await expect(page.locator('#jpgBtn')).toBeDisabled();
    await expect(page.locator('#playerUid')).toHaveValue('');
    await expect(page.locator('#payBtn')).toHaveText('Pagar');
    await page.evaluate(() => document.getElementById('menuHistory')?.click());
    await expect(page.locator('#historyList .history-entry')).not.toHaveCount(0);
  });

  test('consulta instantánea: ID → nickname y región → "Sí, es mi cuenta" → pedido listo para pagar', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
    await page.locator('#playerUid').fill('912345678');
    await page.locator('#verifyBtn').click();
    await expect(page.locator('#playerResult')).toContainText('Vas a recargar a: Jugador5678');
    await expect(page.locator('#playerResult')).toContainText('Región: Colombia');
    // El UID ya es válido y se encontró; lo que falta es confirmar el nickname.
    await expect(page.locator('#uidState')).toHaveText('Listo');
    await expect(page.locator('#nickState')).toHaveText('Pendiente');
    // Sin confirmar, no se crea el pedido aunque todo lo demás esté completo: el botón dice qué
    // falta y lleva al jugador.
    await page.locator('#customerName').fill('Cliente E2E');
    await page.locator('#customerEmail').fill('e2e-lookup@example.com');
    await page.locator('#payMeansCard').check();
    await page.locator('#acceptTerms').check();
    await page.locator('#payBtn').click();
    await expect(page.locator('.toast').last()).toContainText('Sí, es mi cuenta');
    await expect(page.locator('#invoiceRef')).not.toHaveText(/^TGS-/);
    await page.locator('#confirmLookup').click();
    await expect(page.locator('#playerResult')).toContainText('Jugador5678 ✓');
    await expect(page.locator('#nickState')).toHaveText('Listo');
    await expect(page.locator('#invoiceNick')).toHaveText('Jugador5678');
    // Sin esperar al operador: "Pagar" crea el pedido y lleva directo a Mercado Pago.
    await page.locator('#payBtn').click();
    await page.waitForURL(/\/#seguimiento$/);
    await expect(page.locator('#invoiceRef')).toHaveText(/^TGS-[0-9A-Z]{10}$/);
    await expect(page.locator('#invoiceState')).toHaveText('Pago confirmado');
  });

  test('consulta instantánea: ID inexistente se informa y editar el UID anula la consulta', async ({
    page,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await page.locator('#playerUid').fill('812345678');
    await page.locator('#verifyBtn').click();
    await expect(page.locator('#playerResult')).toContainText('No encontramos ese ID');
    await expect(page.locator('#uidState')).toHaveText('Pendiente');

    await page.locator('#playerUid').fill('912340000');
    await page.locator('#verifyBtn').click();
    await expect(page.locator('#confirmLookup')).toBeVisible();
    await page.locator('#playerUid').fill('91234000');
    await expect(page.locator('#playerResult')).toBeHidden();
  });

  test('si el proveedor no responde, pasa a verificación manual', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await page.locator('#playerUid').fill('712345678');
    await page.locator('#verifyBtn').click();
    await expect(page.locator('#playerResult')).toContainText('UID 712345678 listo');
    await expect(page.locator('#uidState')).toHaveText('Listo');
  });

  test('el buscador por ID muestra el jugador y lo usa sin otra consulta', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    let lookups = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/api/player/lookup')) lookups += 1;
    });
    await page.locator('#playerFinderBtn').click();
    await page.locator('#finderUid').fill('923456789');
    await page.locator('#finderSearchBtn').click();
    await expect(page.locator('#finderResult')).toContainText('Jugador6789');
    await page.locator('#finderUseBtn').click();
    await expect(page.locator('#playerResult')).toContainText('Vas a recargar a: Jugador6789');
    expect(lookups).toBe(1);
  });

  test('valida el UID antes de continuar', async ({ page }) => {
    await page.goto('/');
    await enterAsGuest(page);
    await page.locator('#playerUid').fill('12a3');
    await page.locator('#verifyBtn').click();
    await expect(page.locator('#playerResult')).toContainText('entre 6 y 12 dígitos');
  });
});

test.describe('seguimiento privado (sin cuenta, desde otro dispositivo)', () => {
  test('el enlace privado abre el pedido en otro navegador y la consulta pide referencia + código', async ({
    page,
    browser,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    const ref = await createOrder(page, '765432301');
    await expect(page.locator('#trackAccess')).toBeVisible();
    const code = await page.evaluate((r) => sessionStorage.getItem('tgs_ot_' + r), ref);
    expect(code).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    const origin = new URL(page.url()).origin;

    // Otro dispositivo: el enlace con el código en el fragmento abre el pedido y se limpia.
    const other = await browser.newContext();
    const second = await other.newPage();
    const secondErrors = await preparePage(second);
    await second.goto(`${origin}/#pedido=${ref}&codigo=${code}`);
    await expect(second.locator('#trackingRef')).toHaveText(ref);
    await expect(second.locator('#trackPayment small')).toHaveText('Esperando requisitos');
    expect(second.url()).not.toContain('codigo=');
    expect(unexpectedErrors(secondErrors)).toEqual([]);
    await other.close();

    // Un tercer navegador sin enlace: la referencia sola no muestra nada; con el código, sí.
    const third = await browser.newContext();
    const lookup = await third.newPage();
    const lookupErrors = await preparePage(lookup);
    await lookup.goto(`${origin}/`);
    await enterAsGuest(lookup);
    await lookup.locator('#lookupRef').fill(ref);
    await lookup.locator('#lookupCode').fill('x'.repeat(43));
    await lookup.locator('#lookupBtn').click();
    await expect(lookup.locator('#lookupResult')).toContainText('No encontramos un pedido');
    await expect(lookup.locator('#trackingRef')).not.toHaveText(ref);
    await lookup.locator('#lookupRef').fill(`${origin}/#pedido=${ref}&codigo=${code}`);
    await lookup.locator('#lookupCode').fill('');
    await lookup.locator('#lookupBtn').click();
    await expect(lookup.locator('#lookupResult')).toContainText('Pedido encontrado');
    await expect(lookup.locator('#trackingRef')).toHaveText(ref);
    // 404 del intento con código falso: esperado en la consola del navegador.
    expect(unexpectedErrors(lookupErrors).filter((e) => !e.includes('404'))).toEqual([]);
    await third.close();
  });
});

test.describe('comprobante', () => {
  test('sin pago no hay comprobante; pagado, se descarga en JPG y PDF con su referencia real', async ({
    page,
  }) => {
    expect((await operator(page, 'player-verification', { mode: 'customer' })).ok()).toBe(true);
    // Cuenta las imágenes del comprobante que dibuja la tienda (cada una termina en toBlob).
    await page.addInitScript(() => {
      const w = window as Window & { __toBlobCalls?: number };
      type ToBlob = (
        this: HTMLCanvasElement,
        ...args: Parameters<HTMLCanvasElement['toBlob']>
      ) => void;
      const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'toBlob')
        ?.value as ToBlob;
      w.__toBlobCalls = 0;
      HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, ...args) {
        w.__toBlobCalls = (w.__toBlobCalls ?? 0) + 1;
        original.apply(this, args);
      };
    });
    const drawn = () =>
      page.evaluate(() => (window as Window & { __toBlobCalls?: number }).__toBlobCalls ?? 0);
    try {
      await page.goto('/');
      await enterAsGuest(page);
      await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
      // Antes del pedido: un resumen, nunca un «borrador» descargable.
      await expect(page.locator('#invoiceRef')).toHaveText('RESUMEN');
      await expect(page.locator('#exportMsg')).toContainText('no una factura');
      for (const id of ['#jpgBtn', '#pdfBtn', '#shareBtn'])
        await expect(page.locator(id)).toBeDisabled();
      // «Compartir» siempre está a la vista (inactivo hasta que hay comprobante).
      await expect(page.locator('#shareBtn')).toBeVisible();
      // Sin WhatsApp de la tienda configurado no se ofrece «Enviar a TayGameStore».
      await expect(page.locator('#sendStoreBtn')).toBeHidden();

      await page.locator('#playerUid').fill('734567890');
      await page.locator('#verifyBtn').click();
      await page.locator('#playerUidConfirm').fill('734567890');
      await page.locator('#confirmUid').click();
      await expect(page.locator('#playerResult')).toContainText('ID 734567890 confirmado ✓');
      await page.locator('#customerName').fill('Cliente Comprobante');
      await page.locator('#customerEmail').fill('comprobante-e2e@example.com');
      await page.locator('#payMeansCard').check();
      await page.locator('#acceptTerms').check();
      await page.locator('#payBtn').click();
      await page.waitForURL(/\/#seguimiento$/);
      await expect(page.locator('#invoiceState')).toHaveText('Pago confirmado');
      const ref = (await page.locator('#invoiceRef').textContent()) ?? '';
      expect(ref).toMatch(/^TGS-[0-9A-Z]{10}$/);
      await expect(page.locator('#invoiceCode')).toContainText(/N\.º \d{6} · V1-/);
      await expect(page.locator('#exportMsg')).toContainText('listo para descargar');
      // La imagen se prepara sola al aparecer el comprobante: en el celular, «Compartir» abre el
      // menú dentro del toque del cliente, sin dibujar nada después del toque.
      await expect.poll(drawn).toBe(1);

      const [jpg] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#jpgBtn').click(),
      ]);
      expect(jpg.suggestedFilename()).toBe(`Comprobante-${ref}.jpg`);
      const [pdf] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#pdfBtn').click(),
      ]);
      const bytes = await readFile(await pdf.path());
      expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
      // El PDF lleva la imagen con sus medidas reales (760 px de diseño × 2).
      expect(bytes.toString('latin1')).toContain('/Width 1520 /Height ');
      const code = ((await page.locator('#invoiceCode').textContent()) ?? '').split(' · ')[1];

      // Con el menú de compartir del sistema (celular): la imagen va con su texto de verificación.
      await page.evaluate(() => {
        const nav = navigator as Navigator & { __shared?: unknown };
        nav.canShare = () => true;
        nav.share = async (data?: ShareData) => {
          nav.__shared = {
            text: data?.text,
            files: (data?.files ?? []).map((f) => `${f.name}|${f.type}`),
          };
        };
      });
      await page.locator('#shareBtn').click();
      await expect
        .poll(() => page.evaluate(() => (navigator as Navigator & { __shared?: unknown }).__shared))
        .toMatchObject({ files: [`Comprobante-${ref}.jpg|image/jpeg`] });
      const shared = await page.evaluate(
        () => (navigator as Navigator & { __shared?: { text: string } }).__shared?.text ?? '',
      );
      expect(shared).toContain(ref);
      expect(shared).toContain(code);
      await expect(page.locator('#sharePanel')).toBeHidden();

      // Sin menú de compartir (computador): se descarga el JPG y se ofrecen WhatsApp, correo y
      // copiar. WhatsApp abre sin número: el cliente elige a quién enviarlo.
      await page.evaluate(() => {
        Object.assign(navigator, { canShare: undefined });
      });
      const [shareJpg] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#shareBtn').click(),
      ]);
      expect(shareJpg.suggestedFilename()).toBe(`Comprobante-${ref}.jpg`);
      await expect(page.locator('#sharePanel')).toBeVisible();
      const wa = (await page.locator('#shareWa').getAttribute('href')) ?? '';
      expect(wa.startsWith('https://wa.me/?text=')).toBe(true);
      expect(decodeURIComponent(wa)).toContain(ref);
      expect(decodeURIComponent(wa)).toContain(code);
      expect(await page.locator('#shareMail').getAttribute('href')).toMatch(/^mailto:\?subject=/);
      await expect(page.locator('#exportMsg')).toContainText('JPG descargado');
      // JPG, PDF y los dos «Compartir» usaron la misma imagen preparada.
      expect(await drawn()).toBe(1);
    } finally {
      await operator(page, 'player-verification', { mode: 'operator' });
    }
  });

  test('pagado: «Enviar a TayGameStore» manda imagen y datos por línea; comprobante e historial ordenados', async ({
    page,
    context,
  }) => {
    // Todo ficticio: número de WhatsApp inexistente (wa.me se responde en local) y nombre largo.
    const STORE = '570000000000';
    const LONG_NAME = 'María Fernanda de los Ángeles Rodríguez-Castellanos Villamizar y Ospina';
    await page.route('**/api/config', async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { support?: Record<string, unknown> };
      await route.fulfill({
        response,
        json: { ...body, support: { ...body.support, whatsapp: `+${STORE}` } },
      });
    });
    await context.route('https://wa.me/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>WhatsApp (simulado)</title>' }),
    );
    expect((await operator(page, 'player-verification', { mode: 'customer' })).ok()).toBe(true);
    try {
      await page.goto('/');
      await enterAsGuest(page);
      // Con WhatsApp de la tienda: el botón se ve, inactivo hasta que hay comprobante.
      await expect(page.locator('#sendStoreBtn')).toBeVisible();
      await expect(page.locator('#sendStoreBtn')).toBeDisabled();
      await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
      await page.locator('#playerUid').fill('734567891');
      await page.locator('#verifyBtn').click();
      await page.locator('#playerUidConfirm').fill('734567891');
      await page.locator('#confirmUid').click();
      await expect(page.locator('#playerResult')).toContainText('ID 734567891 confirmado ✓');
      await page.locator('#customerName').fill(LONG_NAME);
      await page.locator('#customerEmail').fill('enviar-tienda-e2e@example.com');
      await page.locator('#payMeansCard').check();
      await page.locator('#acceptTerms').check();
      await page.locator('#payBtn').click();
      await page.waitForURL(/\/#seguimiento$/);
      await expect(page.locator('#invoiceState')).toHaveText('Pago confirmado');
      const ref = (await page.locator('#invoiceRef').textContent()) ?? '';
      const code = ((await page.locator('#invoiceCode').textContent()) ?? '').split(' · ')[1];
      await expect(page.locator('#exportMsg')).toContainText('¡Compra exitosa!');
      await expect(page.locator('#sendStoreBtn')).toBeEnabled();

      // Celular: el menú de compartir lleva la imagen y el texto, un dato por línea.
      await page.evaluate(() => {
        const nav = navigator as Navigator & { __shared?: unknown };
        nav.canShare = () => true;
        nav.share = async (data?: ShareData) => {
          nav.__shared = {
            text: data?.text,
            files: (data?.files ?? []).map((f) => `${f.name}|${f.type}`),
          };
        };
      });
      await page.locator('#sendStoreBtn').click();
      await expect
        .poll(() => page.evaluate(() => (navigator as Navigator & { __shared?: unknown }).__shared))
        .toMatchObject({ files: [`Comprobante-${ref}.jpg|image/jpeg`] });
      const lines = (
        await page.evaluate(
          () => (navigator as Navigator & { __shared?: { text: string } }).__shared?.text ?? '',
        )
      ).split('\n');
      expect(lines).toEqual(
        expect.arrayContaining([
          `Pedido: ${ref}`,
          `Cliente: ${LONG_NAME}`,
          'ID Free Fire: 734567891',
          '• 1× 100 + 10 Diamantes',
          'Pago: Mercado Pago · Pago confirmado',
          `Código de verificación: ${code}`,
        ]),
      );
      await expect(page.locator('#exportMsg')).toContainText('Elige el chat de TayGameStore');

      // Computador: se descarga la imagen y se abre el chat de la tienda con el texto escrito.
      await page.evaluate(() => {
        Object.assign(navigator, { canShare: undefined });
      });
      const [image, chat] = await Promise.all([
        page.waitForEvent('download'),
        page.waitForEvent('popup'),
        page.locator('#sendStoreBtn').click(),
      ]);
      expect(image.suggestedFilename()).toBe(`Comprobante-${ref}.jpg`);
      await chat.waitForLoadState();
      const opened = new URL(chat.url());
      expect(opened.pathname).toBe(`/${STORE}`);
      expect(opened.searchParams.get('text')).toContain(`Pedido: ${ref}`);
      expect(opened.searchParams.get('text')).toContain(`Código de verificación: ${code}`);
      await chat.close();
      await expect(page.locator('#sharePanel')).toBeVisible();
      await expect(page.locator('#shareWaLabel')).toHaveText('WhatsApp de TayGameStore');
      expect(await page.locator('#shareWa').getAttribute('href')).toMatch(
        new RegExp(`^https://wa\\.me/${STORE}\\?text=`),
      );
      await expect(page.locator('#exportMsg')).toContainText('Se abrió el chat de TayGameStore');

      // Comprobante ordenado: el nombre completo y nada fuera de la tarjeta, en celular y computador.
      for (const width of [360, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(page.locator('#invoiceClient')).toHaveText(LONG_NAME);
        const problems = await page.evaluate(() => {
          const card = document.getElementById('invoice')!.getBoundingClientRect();
          const found: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>('#invoice *')) {
            if (el.closest('.invoice-watermark, .invoice-glow')) continue;
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            const clipped =
              el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible';
            if (r.left < card.left - 1 || r.right > card.right + 1 || clipped)
              found.push(`${el.id || el.className || el.tagName}${clipped ? ' (cortado)' : ''}`);
          }
          return found;
        });
        expect(problems, `comprobante a ${width}px`).toEqual([]);
      }

      // Historial: la compra pagada dice «Compra exitosa» con su comprobante y lleva a él.
      await page.evaluate(() => document.getElementById('menuHistory')?.click());
      const entry = page.locator('#historyList .history-entry', { hasText: ref });
      await expect(entry).toContainText('Compra exitosa');
      await expect(entry).toContainText(/Comprobante N\.º \d{6}/);
      await expect(entry.locator('.history-view')).toHaveText('Ver comprobante');
      await entry.locator('.history-view').click();
      await expect(page.locator('#historyModal')).toBeHidden();
      await expect(page.locator('#invoiceRef')).toHaveText(ref);
    } finally {
      await operator(page, 'player-verification', { mode: 'operator' });
    }
  });

  test('historial: un pedido reembolsado o en revisión conserva su comprobante, pero no dice «Compra exitosa»', async ({
    page,
  }) => {
    // El servidor conserva el número de comprobante de un pedido reembolsado (es la prueba del
    // pago original): el historial debe mostrarlo sin presentarlo como compra exitosa.
    // Respuestas simuladas con datos ficticios.
    const base = {
      createdAt: '2026-11-10T15:00:00.000Z',
      customerName: 'Cliente Ficticio',
      playerUid: '734567894',
      playerServer: 'latam',
      totalCop: 21800,
      items: [
        {
          sku: 'ff-110',
          name: '100 + 10 Diamantes',
          quantity: 2,
          unitPriceCop: 10900,
          lineTotalCop: 21800,
        },
      ],
      verification: { status: 'CONFIRMED', nickname: 'JugadorFicticio', region: 'Colombia' },
      payment: { method: 'mercadopago', status: 'APPROVED', canPay: false },
    };
    const code = 'V1-AAAA-BBBB-CCCC-DDDD';
    const orders = [
      {
        ...base,
        reference: 'TGS-AAAAAAAAA1',
        status: 'DELIVERED',
        receipt: { number: 41, verificationCode: code },
      },
      {
        ...base,
        reference: 'TGS-AAAAAAAAA2',
        status: 'REFUNDED',
        payment: { ...base.payment, status: 'REFUNDED' },
        receipt: { number: 42, verificationCode: code },
      },
      {
        ...base,
        reference: 'TGS-AAAAAAAAA3',
        status: 'NEEDS_REVIEW',
        receipt: { number: 43, verificationCode: code },
      },
      {
        ...base,
        reference: 'TGS-AAAAAAAAA4',
        status: 'AWAITING_PAYMENT',
        payment: { method: 'mercadopago', status: null, canPay: true },
        receipt: null,
      },
    ];
    await page.route(/\/api\/orders(\/TGS-[0-9A-Z]{10})?$/, (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const ref = /TGS-[0-9A-Z]{10}$/.exec(new URL(route.request().url()).pathname)?.[0];
      if (!ref) return route.fulfill({ json: { orders } });
      return route.fulfill({ json: { order: orders.find((o) => o.reference === ref) } });
    });
    await page.goto('/');
    await enterAsGuest(page);
    await page.evaluate(() => document.getElementById('menuHistory')?.click());
    const entry = (ref: string) => page.locator('#historyList .history-entry', { hasText: ref });

    await expect(entry('TGS-AAAAAAAAA1')).toContainText('Compra exitosa');
    await expect(entry('TGS-AAAAAAAAA1')).toContainText('Comprobante N.º 000041');
    await expect(entry('TGS-AAAAAAAAA1').locator('.history-view')).toHaveText('Ver comprobante');
    for (const [ref, number, status] of [
      ['TGS-AAAAAAAAA2', '000042', 'Reembolsado'],
      ['TGS-AAAAAAAAA3', '000043', 'En revisión'],
    ] as const) {
      await expect(entry(ref)).not.toContainText('Compra exitosa');
      await expect(entry(ref)).not.toHaveClass(/is-paid/);
      await expect(entry(ref).locator('.history-receipt')).toHaveText(`Comprobante N.º ${number}`);
      await expect(entry(ref).locator('.history-status')).toHaveText(status);
      await expect(entry(ref).locator('.history-view')).toHaveText('Ver comprobante');
    }
    await expect(entry('TGS-AAAAAAAAA4')).not.toContainText('Comprobante');
    await expect(entry('TGS-AAAAAAAAA4').locator('.history-view')).toHaveText('Ver');

    // El comprobante del reembolsado se puede abrir y descargar (dice su estado real), pero no
    // anuncia una compra exitosa.
    await entry('TGS-AAAAAAAAA2').locator('.history-view').click();
    await expect(page.locator('#invoiceRef')).toHaveText('TGS-AAAAAAAAA2');
    await expect(page.locator('#exportMsg')).toHaveText(
      'Comprobante N.º 000042 listo para descargar · Reembolsado.',
    );
    await expect(page.locator('#jpgBtn')).toBeEnabled();
  });
});

test.describe('salida al cobro', () => {
  test('al ir a pagar no deja a medias la consulta del seguimiento (WebKit la registraba como error)', async ({
    page,
  }) => {
    // CI de WebKit (2026-11-11): «Fetch API cannot load …/api/orders/TGS-… due to access control
    // checks». La consulta periódica del pedido seguía en vuelo cuando la tienda navegó al cobro.
    // Se fuerza ese momento: /pay tarda 6,5 s (el sondeo sale a los 5 s) y la consulta tarda 2,5 s.
    expect((await operator(page, 'player-verification', { mode: 'customer' })).ok()).toBe(true);
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const poll = /\/api\/orders\/TGS-[0-9A-Z]{10}$/;
    let pollsStarted = 0;
    const cut: string[] = [];
    page.on('requestfailed', (request) => {
      if (poll.test(new URL(request.url()).pathname)) cut.push(request.failure()?.errorText ?? '?');
    });
    try {
      await page.route('**/api/orders/*/pay', async (route) => {
        await sleep(6_500);
        await route.continue().catch(() => {});
      });
      await page.route(poll, async (route) => {
        if (route.request().method() !== 'GET') return route.continue();
        pollsStarted += 1;
        await sleep(2_500);
        await route.continue().catch(() => {});
      });
      await page.goto('/');
      await enterAsGuest(page);
      await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
      await page.locator('#playerUid').fill('734567892');
      await page.locator('#verifyBtn').click();
      await page.locator('#playerUidConfirm').fill('734567892');
      await page.locator('#confirmUid').click();
      await page.locator('#customerName').fill('Cliente Ficticio');
      await page.locator('#customerEmail').fill('salida-cobro-e2e@example.com');
      await page.locator('#payMeansCard').check();
      await page.locator('#acceptTerms').check();
      await page.locator('#payBtn').click();
      await page.waitForURL(/\/#seguimiento$/, { timeout: 30_000 });
      await expect(page.locator('#invoiceState')).toHaveText('Pago confirmado');
      expect(pollsStarted, 'el sondeo consultó mientras /pay respondía').toBeGreaterThan(0);
      expect(cut, 'consultas del seguimiento cortadas por la navegación').toEqual([]);
    } finally {
      await operator(page, 'player-verification', { mode: 'operator' });
    }
  });

  test('al volver con «Atrás» desde el cobro (página restaurada de memoria) el botón y el seguimiento vuelven a funcionar', async ({
    page,
  }) => {
    // La portada se sirve con no-cache: el navegador puede guardarla en la caché atrás/adelante y
    // devolverla tal como quedó al irse al cobro («Abriendo Mercado Pago…», seguimiento detenido).
    // Aquí el cobro responde 204, así que el navegador no sale de la tienda y la página queda en
    // ese mismo estado; luego llega el «pageshow» restaurado que dispara el navegador.
    expect((await operator(page, 'player-verification', { mode: 'customer' })).ok()).toBe(true);
    const poll = /\/api\/orders\/TGS-[0-9A-Z]{10}$/;
    let checkoutVisits = 0;
    try {
      await page.route('**/__e2e__/mercadopago**', (route) => {
        checkoutVisits += 1;
        return route.fulfill({ status: 204 });
      });
      await page.goto('/');
      await enterAsGuest(page);
      await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
      await page.locator('#playerUid').fill('734567893');
      await page.locator('#verifyBtn').click();
      await page.locator('#playerUidConfirm').fill('734567893');
      await page.locator('#confirmUid').click();
      await page.locator('#customerName').fill('Cliente Ficticio');
      await page.locator('#customerEmail').fill('regreso-cobro-e2e@example.com');
      await page.locator('#payMeansCard').check();
      await page.locator('#acceptTerms').check();
      await page.locator('#payBtn').click();
      await expect.poll(() => checkoutVisits).toBe(1);
      await expect(page.locator('#payBtn')).toHaveText('Abriendo Mercado Pago…');
      await expect(page.locator('#payBtn')).toBeDisabled();

      const consult = page.waitForRequest(
        (r) => r.method() === 'GET' && poll.test(new URL(r.url()).pathname),
        { timeout: 3_000 },
      );
      await page.evaluate(() =>
        dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
      );
      // Consulta el pedido al instante (sin esperar los 5 s del sondeo): pudo pagarse en el cobro.
      await consult;
      await expect(page.locator('#payBtn')).toHaveText('Pagar con Mercado Pago');
      await expect(page.locator('#payBtn')).toBeEnabled();
      await expect(page.locator('#invoiceState')).toHaveText('Pago pendiente');
    } finally {
      await operator(page, 'player-verification', { mode: 'operator' });
    }
  });
});

test.describe('panel de administración', () => {
  test('sin sesión muestra el acceso: correo y contraseña, huella y Google si está activo', async ({
    page,
  }) => {
    await page.goto(ADMIN_PATH);
    await expect(page.locator('#admLogin')).toBeVisible();
    await expect(page.locator('#admApp')).toBeHidden();
    await expect(page.locator('#admEmail')).toBeVisible();
    await expect(page.locator('#admPassword')).toHaveAttribute('type', 'password');
    await expect(page.locator('#admPasskeyLogin')).toBeVisible();
    // El servidor de pruebas no tiene cliente de Google: su botón no se ofrece.
    await expect(page.locator('#admGoogleLogin')).toBeHidden();
  });

  test('el dueño crea su contraseña con la frase de activación y el panel pide el código', async ({
    page,
  }) => {
    await page.goto(ADMIN_PATH);
    await page.locator('#admFirstTime summary').click();
    await page.locator('#admSetupCode').fill('frase-equivocada-de-veinte-caracteres');
    await page.locator('#admNewPassword').fill('Contraseña-del-dueño-e2e-1');
    await page.locator('#admNewPassword2').fill('Contraseña-del-dueño-e2e-1');
    await page.locator('#admPasswordSetupBtn').click();
    await expect(page.locator('#admMessage')).toContainText('Frase de activación incorrecta');
    await page.locator('#admSetupCode').fill('frase-de-activacion-e2e-del-dueno');
    await page.locator('#admPasswordSetupBtn').click();
    // Contraseña creada: el segundo paso (app autenticadora) es obligatorio antes del panel.
    await expect(page.locator('#admMfaSetup')).toBeVisible();
    await expect(page.locator('#admApp')).toBeHidden();

    await page.locator('#admLogout').click();
    await page.locator('#admEmail').fill('operador@example.com');
    await page.locator('#admPassword').fill('contraseña-incorrecta');
    await page.locator('#admPasswordForm button[type="submit"]').click();
    await expect(page.locator('#admMessage')).toHaveText('Correo o contraseña incorrectos.');
    await page.locator('#admPassword').fill('Contraseña-del-dueño-e2e-1');
    await page.locator('#admPasswordForm button[type="submit"]').click();
    await expect(page.locator('#admMfaSetup')).toBeVisible();

    // Segundo paso: se configura la app autenticadora con la clave que muestra el panel.
    await page.locator('#admMfaStart').click();
    await expect(page.locator('#admMfaSecret')).toHaveText(/^[A-Z2-7]{16,}$/);
    const secret = (await page.locator('#admMfaSecret').textContent()) ?? '';
    // QR para escanear (generado en el navegador) y enlace directo para la app del celular.
    await expect(page.locator('#admMfaQr')).toHaveAttribute('src', /^data:image\//);
    await expect(page.locator('#admMfaOpen')).toHaveAttribute(
      'href',
      new RegExp(`^otpauth://totp/.*secret=${secret}`),
    );
    // Pedir la clave otra vez no la cambia (lo ya añadido en la app sigue sirviendo).
    await page.locator('#admMfaStart').click();
    await expect(page.locator('#admMfaSecret')).toHaveText(secret);
    await page.locator('#admMfaEnableCode').fill('000000');
    await page.locator('#admMfaEnable').click();
    await expect(page.locator('#admMessage')).toContainText('Código incorrecto');
    // Escrito tal como lo muestra la app, con espacio.
    const enrollmentCode = totp(secret, Date.now());
    await page.locator('#admMfaEnableCode').fill(enrollmentCode.replace(/^(\d{3})/, '$1 '));
    await page.locator('#admMfaEnable').click();
    // Códigos de recuperación (un solo uso) antes de entrar.
    await expect(page.locator('#admRecoveryCodes')).toContainText(/[A-Z2-7]{5}-[A-Z2-7]{5}/);
    await page.locator('#admRecoveryDone').click();
    await expect(page.locator('#admApp')).toBeVisible();

    // Equipo de confianza (pedido del dueño, 2026-11-30): «Recordar este equipo» venía marcado,
    // así que en ESTE navegador basta la contraseña para volver a entrar, sin código.
    await page.locator('#admLogout').click();
    await page.locator('#admEmail').fill('operador@example.com');
    await page.locator('#admPassword').fill('Contraseña-del-dueño-e2e-1');
    await page.locator('#admPasswordForm button[type="submit"]').click();
    await expect(page.locator('#admApp')).toBeVisible();
    await expect(page.locator('#admMfaVerify')).toBeHidden();
    await page.locator('#admSecurity summary').click();
    await expect(page.locator('#admTrustedInfo')).toContainText('Equipos de confianza: 1');
    // «Olvidar equipos de confianza»: el próximo acceso vuelve a pedir el código.
    page.once('dialog', (dialog) => void dialog.accept());
    await page.locator('#admForgetDevices').click();
    await expect(page.locator('#admMessage')).toContainText('volverán a pedir el código');

    // Siguiente acceso: contraseña y luego el código de la app; sin él no hay panel.
    await page.locator('#admLogout').click();
    await page.locator('#admEmail').fill('operador@example.com');
    await page.locator('#admPassword').fill('Contraseña-del-dueño-e2e-1');
    await page.locator('#admPasswordForm button[type="submit"]').click();
    await expect(page.locator('#admMfaVerify')).toBeVisible();
    await expect(page.locator('#admApp')).toBeHidden();
    expect((await page.request.get('/api/admin/orders')).status()).toBe(403);
    await page.locator('#admMfaCode').fill('123456');
    await page.locator('#admMfaVerifyBtn').click();
    await expect(page.locator('#admMessage')).toContainText('inválido');
    // El código con el que se activó la app ya se gastó (un solo uso, RFC 6238 §5.2): aunque
    // siga en su ventana de 30 s, no vuelve a abrir el panel.
    // El mismo código de la activación (no uno recalculado: a los 30 s ya sería otro).
    await page.locator('#admMfaCode').fill(enrollmentCode);
    await page.locator('#admMfaVerifyBtn').click();
    await expect(page.locator('#admMessage')).toContainText('ya se usó');
    await expect(page.locator('#admApp')).toBeHidden();
    // El siguiente código de la app (dentro de la tolerancia de reloj) sí entra. Con «Recordar
    // este equipo» desmarcado, este navegador no queda de confianza.
    await expect(page.locator('#admRemember')).toBeChecked();
    await page.locator('#admRemember').uncheck();
    await page.locator('#admMfaCode').fill(totp(secret, Date.now() + 30_000));
    await page.locator('#admMfaVerifyBtn').click();
    await expect(page.locator('#admApp')).toBeVisible();
    expect((await page.request.get('/api/admin/orders')).status()).toBe(200);
    const cookies = await page.context().cookies();
    expect(cookies.some((c) => c.name.endsWith('tgs_trusted'))).toBe(false);
  });

  test('el dueño activa su huella y entra al panel con ella', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'el autenticador virtual es de Chrome DevTools (CDP)');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    // WebAuthn exige un dominio: esta prueba usa localhost (el resto de la suite, 127.0.0.1).
    await page.goto(`http://localhost:4173${ADMIN_PATH}`);
    await page.locator('#admFirstTime summary').click();
    await page.locator('#admSetupCode').fill('frase-de-activacion-e2e-del-dueno');
    await page.locator('#admPasskeySetupBtn').click();
    await expect(page.locator('#admApp')).toBeVisible();
    await page.locator('#admLogout').click();
    await expect(page.locator('#admLogin')).toBeVisible();
    await page.locator('#admPasskeyLogin').click();
    await expect(page.locator('#admApp')).toBeVisible();
    await expect(page.locator('#admPasskeyAdd')).toBeVisible();
  });

  test('el dueño pasa a ver la tienda como cliente y vuelve al panel autenticándose', async ({
    page,
    context,
  }) => {
    const { token } = (await (await operator(page, 'admin-session', {})).json()) as {
      token: string;
    };
    await context.addCookies([{ name: 'tgs_session', value: token, url: 'http://127.0.0.1:4173' }]);
    await page.goto(ADMIN_PATH);
    await expect(page.locator('#admApp')).toBeVisible();

    // "Ver tienda como cliente": misma cuenta, sesión de cliente, en la tienda.
    await page.locator('#admAsCustomer').click();
    await page.waitForURL(/\/$/);
    await expect(page.locator('#accountName')).not.toHaveText('Invitado');
    const asCustomer = await page.request.get('/api/admin/orders');
    expect(asCustomer.status()).toBe(404);
    // Como cualquier visita, la tienda abre con la presentación; con la sesión abierta, «Entrar»
    // pasa directo a la tienda.
    await expect(page.locator('body')).toHaveClass(/entry-locked/);
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('body')).not.toHaveClass(/entry-locked/);
    await expect(page.locator('#loginModal')).toBeHidden();

    // Solo el dueño ve el acceso a su panel en el menú de cuenta.
    await page.locator('#accountBtn').click();
    await expect(page.locator('#profilePage')).toBeVisible();
    await expect(page.locator('#pfAdmin')).toBeVisible();
    await page.locator('#pfAdmin').click();
    await page.waitForURL((url) => url.pathname === ADMIN_PATH);
    // Volver al panel exige autenticarse otra vez (Google + código).
    await expect(page.locator('#admLogin')).toBeVisible();
    await expect(page.locator('#admApp')).toBeHidden();
  });

  test('el dueño descarga el Excel de inventario y facturas desde el panel', async ({
    page,
    context,
  }) => {
    const { token } = (await (await operator(page, 'admin-session', {})).json()) as {
      token: string;
    };
    await context.addCookies([{ name: 'tgs_session', value: token, url: 'http://127.0.0.1:4173' }]);
    await page.goto(ADMIN_PATH);
    await expect(page.locator('#admApp')).toBeVisible();
    await page.locator('.adm-tabs button[data-tab="inventory"]').click();
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#admExportExcel').click(),
    ]);
    expect(file.suggestedFilename()).toMatch(/^TayGameStore-inventario-\d{4}-\d{2}-\d{2}\.xlsx$/);
    const bytes = await readFile(await file.path());
    // Un .xlsx es un ZIP («PK»).
    expect(bytes.subarray(0, 2).toString()).toBe('PK');
    await expect(page.locator('#admMessage')).toContainText('Excel descargado');
  });

  test('el operador verifica el jugador y entrega el pedido desde el panel', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    await enterAsGuest(page);
    const ref = await createOrder(page, '765432201');

    const { token } = (await (await operator(page, 'admin-session', {})).json()) as {
      token: string;
    };
    await context.addCookies([{ name: 'tgs_session', value: token, url: 'http://127.0.0.1:4173' }]);
    const admin = await context.newPage();
    // Notificaciones observables, con permiso concedido pero como en Chrome para Android:
    // `new Notification` lanza "Illegal constructor". El panel debe seguir al día igualmente.
    await admin.addInitScript(() => {
      const notices: { title: string; body: string | undefined }[] = [];
      Object.assign(window, { __notices: notices });
      class AndroidLikeNotification {
        static permission = 'granted';
        static requestPermission = () => Promise.resolve('granted');
        constructor(title: string, options?: { body?: string }) {
          notices.push({ title, body: options?.body });
          throw new TypeError('Illegal constructor');
        }
      }
      Object.defineProperty(window, 'Notification', { value: AndroidLikeNotification });
    });
    await admin.goto(ADMIN_PATH);
    await expect(admin.locator('#admApp')).toBeVisible();
    await expect(admin.locator('#admNotify')).toHaveText('Activar sonido de avisos');
    await admin.locator('#admNotify').click();
    await expect(admin.locator('#admNotify')).toBeDisabled();
    await admin.locator('#admSearch').fill(ref);
    await admin.locator('#admReload').click();
    await admin.locator('#admOrders tr', { hasText: ref }).click();
    await admin.locator('#vNick').fill('NickPanel');
    await admin.locator('#vRegion').fill('Colombia');
    await admin.locator('#vSave').click();
    await expect(admin.locator('#admMessage')).toHaveText('Verificación guardada.');

    await page.locator('#refreshOrderBtn').click();
    await page.locator('#confirmPlayer').click();
    // Lo que hace "Pagar" depende del estado: esperar a que el servidor confirme al jugador.
    await expect(page.locator('#invoiceState')).toHaveText('Pago pendiente');
    await page.locator('#payBtn').click();
    await page.waitForURL(/\/#seguimiento$/);
    await expect(page.locator('#invoiceState')).toHaveText('Pago confirmado');

    // El panel avisa del pago nuevo: notificación del sistema y contador en el título.
    await admin.locator('#admReload').click();
    // Se espera al aviso, no al título: pedidos pagados de pruebas anteriores ya ponen el
    // contador en el título, y leer los avisos en ese momento llegaba antes que la respuesta
    // del botón «Actualizar» (CI, 13-oct).
    await expect
      .poll(
        () =>
          admin.evaluate(() =>
            (window as unknown as { __notices: { title: string }[] }).__notices.map((n) => n.title),
          ),
        { message: 'aviso del sistema del pago nuevo' },
      )
      .toContain('Pedido pagado por entregar');
    await expect(admin).toHaveTitle(/^\(\d+\) Pagados por entregar · /);
    // Aunque la notificación falle, la alerta del panel muestra la misma cifra que el título.
    const pending = Number(/^\((\d+)\)/.exec(await admin.title())?.[1]);
    await expect(
      admin.locator('.adm-alert', { hasText: 'Pagados por entregar' }).locator('b'),
    ).toHaveText(String(pending));

    // Inventario: el dueño carga un PIN del paquete; al empezar la entrega se reserva para
    // este pedido y al entregarlo queda usado.
    await admin.locator('[data-tab="inventory"]').click();
    await admin.locator('#iProduct').selectOption({ label: '100 + 10 Diamantes (ff-110)' });
    // PIN único por corrida: la prueba se puede repetir (--repeat-each) sin chocar con el anterior.
    const pin = `PINE2E${Date.now().toString(36).toUpperCase()}`;
    await admin.locator('#iCodes').fill(pin);
    await admin.locator('#admInventoryForm button[type="submit"]').click();
    await expect(admin.locator('#admMessage')).toHaveText('1 PIN cargados.');
    await expect(admin.locator('#admInventory tr', { hasText: 'ff-110' })).toContainText('1');
    await admin.locator('[data-tab="orders"]').click();
    await admin.locator('#admOrders tr', { hasText: ref }).click();

    await admin.locator('[data-f="claim"]').click();
    await admin.locator('[data-f="start"]').click();
    await expect(admin.locator('#admDetail')).toContainText('PIN reservados del inventario');
    await expect(admin.locator('#admDetail code')).toHaveText(pin);
    await admin.locator('#fEvidence').fill('PIN canjeado al UID del pedido');
    await admin.locator('[data-f="deliver"]').click();
    await expect(admin.locator('#admDetail h2')).toContainText('ENVIADO');
    await expect(admin.locator('#admDetail')).toContainText('USED');
    await page.locator('#refreshOrderBtn').click();
    await expect(page.locator('#invoiceState')).toHaveText('¡Envío exitoso!');
  });

  test('Nequi desde el panel: el aviso no es prueba; el dueño confirma con su app y marca ENVIADO', async ({
    page,
    context,
  }) => {
    expect((await operator(page, 'player-verification', { mode: 'customer' })).ok()).toBe(true);
    expect((await operator(page, 'nequi', { enabled: true })).ok()).toBe(true);
    try {
      await page.goto('/');
      await enterAsGuest(page);
      await product(page, '100 + 10 Diamantes').locator('.add-btn').click();
      await page.locator('#playerUid').fill('734567866');
      await page.locator('#verifyBtn').click();
      await page.locator('#playerUidConfirm').fill('734567866');
      await page.locator('#confirmUid').click();
      await expect(page.locator('#playerResult')).toContainText('ID 734567866 confirmado ✓');
      await page.locator('#customerName').fill('Cliente Nequi Panel');
      await page.locator('#customerEmail').fill('nequi-panel-e2e@example.com');
      await page.locator('#payMeansNequi').check();
      await page.locator('#acceptTerms').check();
      await page.locator('#payBtn').click();
      await expect(page.locator('#nequiBox')).toBeVisible();
      const ref = (await page.locator('#invoiceRef').textContent()) ?? '';
      await page.locator('#nequiLast4').fill('8765');
      await page.locator('#nequiCustomerRef').fill('M0000PANEL');
      await page.locator('#nequiReportBtn').click();
      await expect(page.locator('#invoiceState')).toHaveText('Transferencia Nequi por verificar');

      const { token } = (await (await operator(page, 'admin-session', {})).json()) as {
        token: string;
      };
      await context.addCookies([
        { name: 'tgs_session', value: token, url: 'http://127.0.0.1:4173' },
      ]);
      const admin = await context.newPage();
      await admin.goto(ADMIN_PATH);
      await admin.locator('#admSearch').fill(ref);
      await admin.locator('#admReload').click();
      await admin.locator('#admOrders tr', { hasText: ref }).click();
      // Lo que avisó el cliente se ve como dato sin verificar, nunca como pago.
      await expect(admin.locator('#admDetail')).toContainText('••••8765');
      await expect(admin.locator('#admDetail')).toContainText('M0000PANEL');
      await expect(admin.locator('#admDetail')).toContainText('El aviso del cliente NO es un pago');
      // Un monto distinto del total no se confirma.
      await admin.locator('#qRef').fill(`MNEQ${Date.now()}`);
      await admin.locator('#qAmount').fill('3000');
      admin.once('dialog', (dialog) => void dialog.accept());
      await admin.locator('#qConfirm').click();
      await expect(admin.locator('#admMessage')).toContainText('no es el total del pedido');
      await expect(admin.locator('#admDetail h2')).not.toContainText('Pagado');
      await admin.locator('#qAmount').fill('3800');
      admin.once('dialog', (dialog) => void dialog.accept());
      await admin.locator('#qConfirm').click();
      await expect(admin.locator('#admMessage')).toHaveText('Pago Nequi confirmado.');
      // Hecha la recarga manual en Free Fire, el dueño la marca ENVIADO.
      await admin.locator('[data-f="claim"]').click();
      await admin.locator('[data-f="start"]').click();
      await admin.locator('#fEvidence').fill('Recarga manual de prueba');
      await expect(admin.locator('[data-f="deliver"]')).toHaveText('Marcar como ENVIADO');
      await admin.locator('[data-f="deliver"]').click();
      await expect(admin.locator('#admDetail h2')).toContainText('ENVIADO');
      await admin.close();
      await page.locator('#refreshOrderBtn').click();
      await expect(page.locator('#invoiceState')).toHaveText('¡Envío exitoso!');
      await expect(page.locator('#trackingMessage')).toContainText('¡Envío exitoso!');
    } finally {
      await operator(page, 'nequi', { enabled: false });
      await operator(page, 'player-verification', { mode: 'operator' });
    }
  });
});

test.describe('mi perfil y foto', () => {
  /** Entra con el Facebook simulado y deja la tienda abierta. */
  async function signIn(page: Page) {
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await page.locator('[data-provider="facebook"]').click();
    await page.waitForURL(/\/$/);
    await expect(page.locator('#accountName')).toHaveText(HANDLE);
  }
  async function openMyProfile(page: Page) {
    // Con sesión, el ícono de la cuenta abre la página «Mi perfil» (no una ventana encima).
    await page.locator('#accountBtn').click();
    await expect(page.locator('#profilePage')).toBeVisible();
    await expect(page.locator('#app > main')).toBeHidden();
  }
  const png = async () => {
    const { default: sharp } = await import('sharp');
    return sharp({ create: { width: 300, height: 200, channels: 3, background: '#7a3fff' } })
      .png()
      .toBuffer();
  };

  test('ve su ID y su correo oculto, sube una foto y la ve en la cabecera', async ({ page }) => {
    await signIn(page);
    // Invitado: sin «Mi perfil». Con sesión, sí.
    await openMyProfile(page);
    await expect(page.locator('#mpCode')).toHaveText(/^U-[0-9A-Z]{8}$/);
    // Facebook (simulado) no entrega correo: se ve «—» y sin «Mostrar». Con correo, sale oculto
    // («a•••@dominio») hasta tocar «Mostrar» (prueba de integración y de la página).
    await expect(page.locator('#mpEmail')).toHaveText('—');
    await expect(page.locator('#mpEmailToggle')).toBeHidden();
    await expect(page.locator('#mpSignIn')).toHaveText('Facebook');
    await expect(page.locator('#mpVisibility')).toHaveAttribute('aria-checked', 'true');

    await page.locator('#mpFile').setInputFiles({
      name: 'foto.png',
      mimeType: 'image/png',
      buffer: await png(),
    });
    await expect(page.locator('#toastStack')).toContainText('Foto guardada');
    await expect(page.locator('#mpPhotoImg')).toBeVisible();
    await expect(page.locator('#mpRemove')).toBeVisible();
    const header = page.locator('#accountBtn .avatar-photo');
    await expect(header).toBeVisible();
    await expect(header).toHaveAttribute('src', /^\/api\/profile\/avatar\?v=[0-9a-f]{16}$/);
    expect(await header.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(256);

    // Un archivo que no es imagen se rechaza con un mensaje claro.
    await page.locator('#mpFile').setInputFiles({
      name: 'foto.png',
      mimeType: 'image/png',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'),
    });
    await expect(page.locator('#mpStatus')).toContainText('No pudimos leer ese archivo');
  });

  test('la página «Mi perfil» vuelve a la tienda con su botón, con Atrás y con Escape', async ({
    page,
  }) => {
    await signIn(page);
    // Abrir y cerrar con clics del propio navegador (sin que Playwright desplace la página para
    // mostrar el botón): la tienda vuelve exactamente donde estaba.
    await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' }));
    const before = await page.evaluate(() => Math.round(window.scrollY));
    expect(before).toBeGreaterThan(800);
    await page.evaluate(() => document.getElementById('accountBtn')?.click());
    await expect(page.locator('#profilePage')).toBeVisible();
    await expect(page.locator('#app > main')).toBeHidden();
    await expect(page).toHaveURL(/#mi-perfil$/);
    await expect(page.locator('.header')).toBeVisible();
    await expect(page.locator('#pfTitle')).toBeFocused();
    // Accesos: los mismos del menú de la cuenta; el panel solo para el dueño.
    await expect(page.locator('#profilePage .pf-list button:visible')).toHaveText([
      'Mi pedido',
      'Historial de compras',
      'Mis favoritos',
      'Nueva compra',
      'Cambiar nombre de usuario',
      'Cerrar sesión',
    ]);
    await expect(page.locator('#pfAdmin')).toBeHidden();
    await page.evaluate(() => document.getElementById('pfBack')?.click());
    await expect(page.locator('#profilePage')).toBeHidden();
    await expect(page.locator('#app > main')).toBeVisible();
    await expect(page).not.toHaveURL(/#mi-perfil/);
    expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(before);

    await openMyProfile(page);
    await page.goBack();
    await expect(page.locator('#profilePage')).toBeHidden();
    await openMyProfile(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#profilePage')).toBeHidden();

    // «Historial de compras» desde el perfil abre el historial de la tienda.
    await openMyProfile(page);
    await page.locator('#profilePage .pf-list button', { hasText: 'Historial' }).click();
    await expect(page.locator('#historyModal')).toBeVisible();
  });

  test('en el celular la página es compacta y no queda una capa encima de la tienda', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page);
    await openMyProfile(page);
    // Es parte de la página (no una ventana fija encima) y su tarjeta cabe en la pantalla.
    const position = await page
      .locator('#profilePage')
      .evaluate((el) => getComputedStyle(el).position);
    expect(position).not.toBe('fixed');
    const card = await page.locator('#profilePage .pf-card').boundingBox();
    expect(card!.height).toBeLessThan(140);
    const stats = await page.locator('#profilePage .pf-stats').boundingBox();
    expect(stats!.y + stats!.height).toBeLessThan(844);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });

  test('un video corto se guarda como foto animada', async ({ page }) => {
    await signIn(page);
    // El video de prueba se graba en el propio navegador con MediaRecorder. La WebKit de
    // Playwright en Linux no lo trae (Safari sí): ahí se omite y se cubre en Chromium y Firefox.
    test.skip(
      !(await page.evaluate(() => 'MediaRecorder' in window)),
      'Este navegador de pruebas no puede grabar el video de ejemplo (sin MediaRecorder).',
    );
    // Video WebM de 1 s grabado en el propio navegador (colores que cambian).
    const webm = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 120;
      const ctx = canvas.getContext('2d')!;
      const stream = canvas.captureStream(12);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise((resolve) => (recorder.onstop = resolve));
      recorder.start(100);
      const colors = ['#f00', '#0f0', '#00f', '#ff0'];
      for (let i = 0; i < 12; i += 1) {
        ctx.fillStyle = colors[i % colors.length]!;
        ctx.fillRect(0, 0, 160, 120);
        await new Promise((r) => setTimeout(r, 90));
      }
      recorder.stop();
      await stopped;
      return [...new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer())];
    });
    await openMyProfile(page);
    await page.locator('#mpFile').setInputFiles({
      name: 'clip.webm',
      mimeType: 'video/webm',
      buffer: Buffer.from(webm),
    });
    await expect(page.locator('#toastStack')).toContainText('Foto animada guardada', {
      timeout: 30_000,
    });
    const details = await page.request.get('/api/profile/details');
    const body = (await details.json()) as { profile: { avatar: { animated: boolean } } };
    expect(body.profile.avatar.animated).toBe(true);
  });

  test('público o privado: el enlace del perfil y las reseñas lo respetan', async ({ page }) => {
    await signIn(page);
    await openMyProfile(page);
    await page.locator('#mpFile').setInputFiles({
      name: 'foto.png',
      mimeType: 'image/png',
      buffer: await png(),
    });
    await expect(page.locator('#toastStack')).toContainText('Foto guardada');
    const handle = (await page.locator('#mpHandle').textContent())!.trim();
    await expect(page.locator('#mpLink')).toContainText(`/perfil/${handle}`);

    // Público (al inicio): la página muestra nombre y foto, nunca el correo ni el ID.
    const visitor = await page.context().browser()!.newPage();
    await visitor.goto(`/perfil/${handle}`);
    await expect(visitor.locator('h1')).toHaveText(handle);
    await expect(visitor.locator('.perfil-photo')).toBeVisible();
    await expect(visitor.locator('body')).not.toContainText('@');
    await expect(visitor.locator('body')).not.toContainText(/U-[0-9A-Z]{8}/);

    // Privado: el mismo enlace dice que no existe o es privado.
    await page.locator('#mpVisibility').click();
    await expect(page.locator('#mpVisibility')).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('#mpLinkRow')).toBeHidden();
    await visitor.reload();
    await expect(visitor.locator('.perfil-note')).toHaveText('Este perfil no existe o es privado.');
    await visitor.close();
  });

  test('el dueño ve los perfiles con foto en su panel y puede quitar una', async ({
    page,
    context,
  }) => {
    await signIn(page);
    await openMyProfile(page);
    await page.locator('#mpFile').setInputFiles({
      name: 'foto.png',
      mimeType: 'image/png',
      buffer: await png(),
    });
    await expect(page.locator('#toastStack')).toContainText('Foto guardada');
    const handle = (await page.locator('#mpHandle').textContent())!.trim();

    const { token } = (await (await operator(page, 'admin-session', {})).json()) as {
      token: string;
    };
    const admin = await context.browser()!.newContext();
    await admin.addCookies([{ name: 'tgs_session', value: token, url: 'http://127.0.0.1:4173' }]);
    const panel = await admin.newPage();
    await panel.goto(ADMIN_PATH);
    await panel.locator('.adm-tabs button[data-tab="profiles"]').click();
    const card = panel.locator('.adm-profile', { hasText: handle });
    await expect(card.locator('img')).toBeVisible();
    panel.once('dialog', (dialog) => void dialog.accept());
    await card.getByRole('button', { name: 'Quitar foto' }).click();
    await expect(panel.locator('.adm-profile', { hasText: handle }).locator('img')).toHaveCount(0);
    await admin.close();
    const details = await page.request.get('/api/profile/details');
    const body = (await details.json()) as { profile: { avatar: unknown } };
    expect(body.profile.avatar).toBeNull();
  });
});

test.describe('modo claro y oscuro', () => {
  test('el interruptor cambia el tema, se recuerda al volver y se aplica antes de pintar', async ({
    page,
  }) => {
    await page.goto('/');
    const html = page.locator('html');
    // El oscuro es el original.
    await expect(html).toHaveAttribute('data-theme', 'dark');
    const entrySwitch = page.locator('#entryExperience .entry-theme');
    await expect(entrySwitch).toHaveAttribute('role', 'switch');
    await expect(entrySwitch).toHaveAttribute('aria-checked', 'false');

    await entrySwitch.click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    // Todos los interruptores (bienvenida y cabecera) dicen lo mismo.
    for (const sw of await page.locator('[data-theme-toggle]').all()) {
      await expect(sw).toHaveAttribute('aria-checked', 'true');
    }
    expect(await page.evaluate(() => localStorage.getItem('tgs_tema'))).toBe('light');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f5f7fc');
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe('rgb(245, 247, 252)');

    // /tema.js va en <head> antes de la hoja de estilos: el tema guardado se aplica sin destello.
    expect(
      await page.evaluate(() => {
        const nodes = [...document.head.children];
        const script = nodes.findIndex((n) => n.getAttribute('src') === '/tema.js');
        const css = nodes.findIndex((n) => n.matches('link[rel="stylesheet"]'));
        return script >= 0 && css >= 0 && script < css;
      }),
    ).toBe(true);
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'light');

    // Dentro de la tienda, el de la cabecera vuelve al original y lo olvida.
    await enterAsGuest(page);
    const headerSwitch = page.locator('.header .header-theme');
    await expect(headerSwitch).toHaveAttribute('aria-checked', 'true');
    await headerSwitch.click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(headerSwitch).toHaveAttribute('aria-checked', 'false');
    expect(await page.evaluate(() => localStorage.getItem('tgs_tema'))).toBeNull();
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#050815');
  });

  test('en modo claro, el logotipo de la bienvenida es el de tinta', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('tgs_tema', 'light'));
    await page.goto('/');
    await expect(page.locator('#entryExperience .entry-logo-tinta')).toBeVisible();
    await expect(page.locator('#entryExperience .entry-logo:not(.entry-logo-tinta)')).toBeHidden();
  });
});

test.describe('acceso a la cuenta', () => {
  test('el foco empieza en la ventana, Tab da la vuelta dentro y Escape vuelve a la bienvenida', async ({
    page,
  }) => {
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('#tgsIntro')).toBeHidden();
    await expect(page.locator('#loginModal')).toBeVisible();
    await expect(page.locator('#loginModal .auth-box')).toBeFocused();
    await expect(page.locator('#loginModal .auth-close')).toHaveAttribute(
      'aria-label',
      'Cerrar el acceso',
    );
    // Facebook está disponible en el servidor de pruebas: el primer Tab llega a él (Google no).
    await expect(page.locator('#facebookState')).toHaveText('Disponible');
    await expect(page.locator('[data-provider="facebook"]')).toHaveAttribute('data-state', 'ok');
    await expect(page.locator('[data-provider="google"]')).toHaveAttribute('data-state', 'off');
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-provider="facebook"]')).toBeFocused();
    // Después de las redes, las pestañas «Entrar» / «Crear cuenta» y el formulario del correo
    // (servidor con correo).
    await page.keyboard.press('Tab');
    await expect(page.locator('#authPassword .auth-tab[data-pw-view="login"]')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#authPassword .auth-tab[data-pw-view="register"]')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#pwIdentifier')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#pwPassword')).toBeFocused();
    // El invitado sigue en la ventana; tras él, cerrar.
    await page.locator('#guestBtn').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#loginModal .auth-close')).toBeFocused();
    // El foco no se escapa a la tienda de detrás.
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-provider="facebook"]')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('#loginModal .auth-close')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#loginModal')).toBeHidden();
    await expect(page.locator('#entryExperience')).toBeVisible();
  });

  test('sin proveedores disponibles, el invitado es la opción principal y se explica', async ({
    page,
  }) => {
    await page.route('**/api/config', async (route) => {
      const response = await route.fetch();
      // json() devuelve `any`: se recibe como `unknown` y se comprueba que sea un objeto.
      const config: unknown = await response.json();
      if (typeof config !== 'object' || config === null || Array.isArray(config)) {
        throw new Error('/api/config no devolvió un objeto JSON');
      }
      await route.fulfill({
        response,
        json: { ...config, auth: { google: false, facebook: false } },
      });
    });
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('#loginModal')).toBeVisible();
    await expect(page.locator('#loginModal .auth-box')).toHaveClass(/solo-invitado/);
    await expect(page.locator('#authUnavailable')).toBeVisible();
    await page.locator('#guestBtn').click();
    await expect(page.locator('#loginModal')).toBeHidden();
  });

  test('al elegir Facebook el botón queda ocupado y la próxima vez se marca «Último usado»', async ({
    page,
  }) => {
    // 204 = el navegador no cambia de página: el botón queda como lo ve quien espera a Facebook.
    await page.route('**/auth/facebook', (route) => route.fulfill({ status: 204 }));
    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('#tgsIntro')).toBeHidden();
    const facebook = page.locator('[data-provider="facebook"]');
    await expect(facebook).toHaveAttribute('aria-disabled', 'false');
    await facebook.click();
    await expect(facebook).toHaveClass(/is-loading/);
    await expect(facebook).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#facebookState')).toHaveText('Abriendo Facebook…');
    expect(await page.evaluate(() => localStorage.getItem('tgs_ultimo_acceso'))).toBe('facebook');
    // Un segundo clic mientras está ocupado no hace nada.
    await facebook.click({ force: true });
    await expect(facebook).toHaveClass(/is-loading/);

    await page.goto('/');
    await page.locator('#enterStoreBtn').click();
    await expect(page.locator('#tgsIntro')).toBeHidden();
    await expect(facebook).not.toHaveClass(/is-loading/);
    // «Último usado» es una luz naranja (sin etiqueta a la vista); el texto queda para lectores de
    // pantalla y en el título.
    const light = facebook.locator('.oauth-last');
    await expect(light).toBeVisible();
    await expect(light).toHaveText('Último usado');
    await expect(light).toHaveCSS('background-color', 'rgb(255, 154, 46)');
    await expect(light).toHaveCSS('font-size', '0px');
    await expect(facebook).toHaveAttribute('title', 'Continuar con Facebook (último usado)');
    await expect(page.locator('[data-provider="google"] .oauth-last')).toBeHidden();
  });
});
