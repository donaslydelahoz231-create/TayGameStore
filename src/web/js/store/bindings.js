import { $ } from './dom.js';
import { scrollToSection } from './scroll.js';
import { cleanUid } from './format.js';
import { renderAll } from './render.js';
import { errorMessage } from './api.js';
import { DEFAULT_SERVER, isServer } from './servers.js';
import { state } from './state.js';
import { rememberOrder, saveLocal } from './storage.js';
import { closeAllModals, closeMenus, modal, toast, trapModalFocus } from './ui.js';
import {
  LAST_PROVIDER_KEY,
  loadProfile,
  logout,
  openAccountMenu,
  openAdminPanel,
  openProfileEditor,
  saveProfile,
  updateOAuthUI,
} from './features/account.js';
import { clearCart, closeDrawer, openDrawer, watchBuyBar } from './features/cart.js';
import { loadCatalog, selectTariff } from './features/catalog.js';
import {
  goToNextStep,
  preparePayment,
  resetCheckoutKey,
  resumeFromBackForwardCache,
} from './features/checkout.js';
import { backToLanding, revealStore, showEntryLanding } from './features/entry.js';
import { playEnterTransition } from './features/intro.js';
import { renderFavorites } from './features/favorites.js';
import { renderPromo, weekendPromo } from './features/promo.js';
import { renderTariffBoard } from './features/tariffs.js';
import { renderHistory, syncPurchaseHistory } from './features/history.js';
import { renderInvoice } from './features/invoice.js';
import { copyShareText, exportInvoice, sendReceiptToStore } from './features/invoice-export.js';
import { pollOrder, setCurrentOrder, stopPolling, syncOrder } from './features/orders.js';
import { showPins } from './features/pins.js';
import { submitReview } from './features/reviews.js';
import { copyNequiKey, reportNequi, sendNequiWhatsApp } from './features/nequi.js';
import { verifyReceipt } from './features/receipt-verify.js';
import { copyTrackLink, lookupOrder } from './features/order-access.js';
import { finderSearch, onPlayerUidInput, resetPlayer, verifyPlayer } from './features/player.js';
import { closeSearch, openSearch, search } from './features/search.js';
import { hideOrderSent } from './features/order-sent.js';
import { bindPasswordAuth } from './features/password-auth.js';
import { bindMyProfile, openProfilePage } from './features/my-profile.js';
import {
  onPayInfoClick,
  onWhatsAppSend,
  openWhatsAppReview,
  refreshWhatsAppSend,
  renderWhatsAppOrder,
} from './features/whatsapp-order.js';

const onEnter = (action) => (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    action();
  }
};

/** "Nuevo pedido": empieza un pedido nuevo (el anterior sigue guardado en el servidor). */
function startNewInvoice() {
  stopPolling();
  setCurrentOrder(null);
  rememberOrder(null);
  resetCheckoutKey();
  state.qty = {};
  state.playerUid = '';
  state.uidAccepted = false;
  state.playerLookup = null;
  state.customerName = '';
  state.customerEmail = '';
  $('playerUid').value = '';
  $('customerName').value = '';
  $('customerEmail').value = '';
  $('acceptTerms').checked = false;
  const result = $('playerResult');
  result.hidden = true;
  result.replaceChildren();
  saveLocal();
  renderAll();
  toast('Listo para un pedido nuevo.', 'good');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function selectPromoTariff() {
  selectTariff('promo');
  scrollToSection('catalogo');
}

async function copyInvoiceReference() {
  const r = state.currentOrder?.reference;
  if (!r) {
    toast('Aún no hay un pedido creado.');
    return;
  }
  try {
    await navigator.clipboard.writeText(r);
    toast('Referencia copiada.', 'good');
  } catch {
    toast('No fue posible copiar automáticamente.');
  }
}

async function refreshOrder() {
  const order = state.currentOrder;
  if (!order) {
    toast('Aún no existe un pedido.');
    return;
  }
  try {
    await syncOrder(order.reference);
    toast('Estado actualizado.', 'good');
  } catch (err) {
    toast(errorMessage(err, 'No se pudo actualizar el estado.'), 'bad');
  }
}

function bindEntryAndAccount() {
  $('enterStoreBtn').onclick = () => {
    closeMenus();
    const button = $('enterStoreBtn');
    if (button.dataset.opening) return;
    button.dataset.opening = '1';
    // Transición «Abriendo TayGameStore…» (el diamante nace del botón) y luego la ventana de
    // acceso, que no cambia. Con la sesión ya abierta no se vuelve a pedir: se entra a la tienda.
    playEnterTransition(() => {
      delete button.dataset.opening;
      if (state.session) {
        revealStore();
        return;
      }
      modal('loginModal', true);
      // Si el acceso no llega a verse (un bloqueador de contenido lo oculta, falla su hoja de
      // estilos…), no se esconde la entrada dejando la pantalla vacía y sin salida: se abre la
      // tienda como invitado. El acceso con cuenta sigue en el botón «Cuenta».
      if (!$('guestBtn')?.getClientRects().length) {
        modal('loginModal', false);
        revealStore();
        return;
      }
      $('entryExperience').classList.add('out');
      $('bootScreen')?.classList.add('out');
    }, button);
  };
  // El logo de la cabecera lleva a la presentación (catálogos y precios), no al inicio de la tienda.
  $('brandHome')?.addEventListener('click', (e) => {
    e.preventDefault();
    closeMenus();
    closeDrawer();
    closeSearch();
    closeAllModals();
    backToLanding();
  });
  $('menuInvoice').onclick = () => {
    closeMenus();
    scrollToSection('factura');
  };
  $('menuHistory').onclick = async () => {
    closeMenus();
    renderHistory();
    modal('historyModal', true);
    await syncPurchaseHistory();
  };
  $('menuAdmin').onclick = openAdminPanel;
  $('menuFavorites').onclick = () => {
    closeMenus();
    renderFavorites();
    modal('favoritesModal', true);
  };
  $('menuNew').onclick = () => {
    closeMenus();
    $('newInvoiceBtn').click();
  };
  $('menuLogin').onclick = () => {
    closeMenus();
    modal('loginModal', true);
  };
  $('menuLogout').onclick = logout;
  $('menuProfile').onclick = openProfileEditor;
  $('profileForm').onsubmit = saveProfile;
  $('accountBtn').onclick = (e) => {
    e.stopPropagation();
    // Con sesión, el ícono de la cuenta lleva a la página «Mi perfil» (pedido del dueño,
    // 2026-12-01). El invitado con nombre de usuario sigue con su menú (cambiarlo o entrar).
    if (state.session) void openProfilePage();
    else if (state.profile) openAccountMenu();
    else modal('loginModal', true);
  };
  bindPasswordAuth();
  bindMyProfile();
  // Desde «Mi perfil», cambiar el nombre de usuario abre su editor (la página sigue detrás).
  $('mpRename').onclick = () => openProfileEditor();
  $('guestBtn').onclick = () => {
    state.session = null;
    modal('loginModal', false);
    revealStore();
    toast('Compra como invitado habilitada.');
    loadProfile();
  };
  document.querySelectorAll('.oauth-btn').forEach((a) =>
    a.addEventListener('click', (e) => {
      // Hasta que /api/config confirma el proveedor, el botón no navega (antes, un clic
      // durante «Comprobando…» llegaba a /auth/* y volvía con «acceso no configurado»).
      if (a.getAttribute('aria-disabled') === 'true') {
        e.preventDefault();
        if (state.serverConfig) toast('Este acceso no está disponible por ahora.', 'bad');
        else toast('Comprobando el acceso… inténtalo en un momento.');
        return;
      }
      // Mientras el navegador va a Google o Facebook, el botón queda ocupado (sin doble clic) y
      // se recuerda el proveedor para marcarlo «Último usado» la próxima vez.
      if (a.classList.contains('is-loading')) {
        e.preventDefault();
        return;
      }
      const provider = a.dataset.provider;
      a.classList.add('is-loading');
      a.setAttribute('aria-busy', 'true');
      const label = $(provider + 'State');
      if (label)
        label.textContent = provider === 'google' ? 'Abriendo Google…' : 'Abriendo Facebook…';
      // Solo se guarda cuál de los dos proveedores fijos se usó, como texto fijo (nunca un dato de
      // la cuenta ni algo leído de la página; CodeQL marcaba el valor del botón como sensible).
      const remembered = provider === 'facebook' ? 'facebook' : 'google';
      try {
        localStorage.setItem(LAST_PROVIDER_KEY, remembered);
      } catch {
        // Sin almacenamiento: solo no se marca «Último usado».
      }
    }),
  );
  // Si el cliente vuelve atrás desde Google o Facebook, la página puede volver de la caché del
  // navegador con el botón ocupado: se restablece.
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    document
      .querySelectorAll('.oauth-btn[aria-busy]')
      .forEach((a) => a.removeAttribute('aria-busy'));
    updateOAuthUI();
  });
}

function bindCatalogAndCart() {
  document.querySelectorAll('.game-tab').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (btn.dataset.game !== 'freefire') {
        toast('Este juego llegará próximamente.', 'bad');
        return;
      }
      state.game = 'freefire';
      state.qty = {};
      resetPlayer(true);
      renderAll();
      await loadCatalog('freefire');
      renderAll();
    }),
  );
  document.querySelectorAll('.tariff-toggle button').forEach((btn) =>
    btn.addEventListener('click', () => {
      selectTariff(btn.dataset.tariff);
      const promo = weekendPromo();
      if (btn.dataset.tariff === 'promo' && promo && !promo.active) {
        toast('La promo se activa el fin de semana (hora de Colombia). Mira el Radar promo.');
      }
    }),
  );
  $('smartReview').onclick = goToNextStep;
  $('buyBarGo').onclick = goToNextStep;
  watchBuyBar();
  $('smartClear').onclick = clearCart;
  $('drawerClose').onclick = closeDrawer;
  $('drawerOverlay').onclick = closeDrawer;
  $('drawerReview').onclick = () => {
    closeDrawer();
    goToNextStep();
  };
  $('drawerClear').onclick = clearCart;
  $('cartBtn').onclick = openDrawer;
  $('favoritesBtn').onclick = () => {
    renderFavorites();
    modal('favoritesModal', true);
  };
  // Radar promo: horario de la promo (si es de fin de semana) y tabla de tarifas reales.
  const openPromo = () => {
    renderPromo();
    renderTariffBoard();
    modal('promoModal', true);
  };
  $('promoBtn').onclick = openPromo;
  $('promoStrip').onclick = openPromo;
  $('activatePromo').onclick = () => {
    modal('promoModal', false);
    selectPromoTariff();
    toast('Tarifa promo seleccionada.', 'good');
  };
}

function bindPlayer() {
  $('playerUid').oninput = (e) => {
    e.target.value = cleanUid(e.target.value);
    onPlayerUidInput(e.target.value);
  };
  $('playerUid').onkeydown = onEnter(verifyPlayer);
  $('playerServer').onchange = (e) => {
    state.playerServer = isServer(e.target.value) ? e.target.value : DEFAULT_SERVER;
    renderAll();
  };
  $('verifyBtn').onclick = verifyPlayer;
  $('playerFinderBtn').onclick = () => {
    modal('playerFinderModal', true);
    setTimeout(() => $('finderUid').focus(), 20);
  };
  $('finderSearchBtn').onclick = finderSearch;
  $('finderUid').oninput = (e) => (e.target.value = cleanUid(e.target.value));
  $('finderUid').onkeydown = onEnter(finderSearch);
}

function bindInvoiceAndCheckout() {
  $('customerName').oninput = (e) => {
    state.customerName = e.target.value;
    renderInvoice();
  };
  $('customerEmail').oninput = (e) => {
    state.customerEmail = e.target.value.trim();
  };
  $('payMeans').onchange = () => renderAll();
  $('payBtn').onclick = preparePayment;
  // El aviso «falta…» del pedido por WhatsApp sigue lo que el cliente escribe y marca.
  for (const [id, event] of [
    ['customerName', 'input'],
    ['customerEmail', 'input'],
    ['acceptTerms', 'change'],
  ])
    $(id).addEventListener(event, renderWhatsAppOrder);
  $('waOrderBtn').onclick = openWhatsAppReview;
  $('waOrderSend').onclick = onWhatsAppSend;
  $('waPayInfo').onclick = onPayInfoClick;
  // Datos del pago (Nequi): solo dígitos en la cuenta; el botón de envío dice qué falta.
  $('waPayLast4').oninput = (e) => {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4);
    refreshWhatsAppSend();
  };
  $('waPayRef').oninput = refreshWhatsAppSend;
  $('waPayDone').onchange = refreshWhatsAppSend;
  $('orderSentClose').onclick = hideOrderSent;
  $('nequiReportForm').onsubmit = reportNequi;
  $('nequiWaSend').onclick = sendNequiWhatsApp;
  $('nequiCopyKey').onclick = copyNequiKey;
  $('nequiLast4').oninput = (e) => (e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4));
  $('refreshOrderBtn').onclick = refreshOrder;
  $('copyTrackLink').onclick = copyTrackLink;
  $('consultar-pedido').onsubmit = lookupOrder;
  $('showPins').onclick = showPins;
  $('reviewForm').onsubmit = submitReview;
  $('verificar-comprobante').onsubmit = verifyReceipt;
  $('newInvoiceBtn').onclick = startNewInvoice;
  $('copyRefBtn').onclick = copyInvoiceReference;
  $('jpgBtn').onclick = () => exportInvoice('jpg');
  $('pdfBtn').onclick = () => exportInvoice('pdf');
  $('shareBtn').onclick = () => exportInvoice('share');
  $('sendStoreBtn').onclick = sendReceiptToStore;
  $('shareCopy').onclick = copyShareText;
  $('howBtn').onclick = () => modal('howModal', true);
  $('securityBtn').onclick = () => modal('securityModal', true);
  $('heroSecurityBtn').onclick = () => modal('securityModal', true);
}

function bindGlobal() {
  trapModalFocus();
  $('searchBtn').onclick = () => {
    closeMenus();
    openSearch();
  };
  $('closeSearch').onclick = closeSearch;
  $('searchInput').oninput = search;
  document.querySelectorAll('[data-close]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const target = btn.dataset.close;
      modal(target, false);
      if (target === 'loginModal' && !state.storeUnlocked) showEntryLanding();
    }),
  );
  document.querySelectorAll('.modal').forEach((m) =>
    m.addEventListener('click', (e) => {
      if (e.target === m) {
        const wasEntry = m.id === 'loginModal' && !state.storeUnlocked;
        modal(m.id, false);
        if (wasEntry) showEntryLanding();
      }
    }),
  );
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#accountMenu') && !e.target.closest('#accountBtn')) closeMenus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const wasEntry =
        !state.storeUnlocked && !!document.querySelector('#loginModal:not([hidden])');
      closeDrawer();
      closeSearch();
      // Con teclado (iPad, Surface): Escape también cierra el menú de la cuenta.
      closeMenus();
      closeAllModals();
      if (wasEntry) showEntryLanding();
      else document.body.classList.remove('lock');
    }
    if (
      e.key === '/' &&
      !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
    ) {
      e.preventDefault();
      openSearch();
    }
  });
  window.addEventListener('online', () => {
    toast('Conexión restaurada.', 'good');
    if (state.catalogStatus === 'error') loadCatalog(state.game);
    if (state.currentOrder) pollOrder();
  });
  window.addEventListener('offline', () => toast('Navegador sin conexión.', 'bad'));
  // «Atrás» desde Mercado Pago puede restaurar la página de la caché atrás/adelante (la portada
  // se sirve con no-cache, que lo permite): ver resumeFromBackForwardCache.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) resumeFromBackForwardCache();
  });
}

/** Conecta los controles de la página con sus acciones. */
export function bind() {
  bindEntryAndAccount();
  bindCatalogAndCart();
  bindPlayer();
  bindInvoiceAndCheckout();
  bindGlobal();
}
