import { api, errorMessage } from '../api.js';
import { $ } from '../dom.js';
import { modal, toast } from '../ui.js';
import { bootstrapSession } from './account.js';
import { revealStore } from './entry.js';

/**
 * Entrar con correo o usuario y contraseña, crear cuenta y «¿Olvidaste tu contraseña?» (pedido
 * del dueño, 2026-12-01). El navegador solo muestra lo que dice el servidor: los mensajes de
 * registro y de restablecer son los mismos exista o no la cuenta, y los enlaces del correo llegan
 * en el fragmento (#), que nunca sale del navegador; se borra de la barra al leerlo.
 */

const VIEWS = {
  login: 'pwLoginForm',
  register: 'pwRegisterForm',
  forgot: 'pwForgotForm',
  reset: 'pwResetForm',
};

/** Token del enlace para restablecer (solo en memoria, nunca en almacenamiento). */
let resetToken = '';

function message(text, tone = '') {
  const el = $('pwMsg');
  if (!el) return;
  el.textContent = text;
  el.dataset.tone = tone;
}

function show(view) {
  for (const [name, id] of Object.entries(VIEWS)) {
    const form = $(id);
    if (form) form.hidden = name !== view;
  }
  // Pestañas «Entrar» y «Crear cuenta»: marcadas solo en sus vistas (no al restablecer).
  document.querySelectorAll('#authPassword .auth-tab').forEach((tab) => {
    tab.setAttribute('aria-pressed', String(tab.dataset.pwView === view));
  });
  message('');
  $(VIEWS[view])?.querySelector('input')?.focus({ preventScroll: true });
}

/** Mientras se envía, el botón no admite otro clic (sin envíos dobles). */
async function busy(form, task) {
  const button = form.querySelector('button[type="submit"]');
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    await task();
  } finally {
    if (button) button.disabled = false;
  }
}

async function finishLogin(text) {
  for (const id of ['pwPassword', 'pwNew', 'pwNew2']) if ($(id)) $(id).value = '';
  modal('loginModal', false);
  await bootstrapSession();
  revealStore();
  toast(text, 'good');
}

export function bindPasswordAuth() {
  if (!$('authPassword')) return;
  document
    .querySelectorAll('[data-pw-view]')
    .forEach((button) => button.addEventListener('click', () => show(button.dataset.pwView)));
  document.querySelectorAll('[data-eye]').forEach((button) =>
    button.addEventListener('click', () => {
      const input = $(button.dataset.eye);
      if (!input) return;
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      button.textContent = visible ? 'Ocultar' : 'Ver';
      button.setAttribute('aria-pressed', String(visible));
      button.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Ver contraseña');
    }),
  );

  $('pwLoginForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const identifier = $('pwIdentifier').value.trim();
    const password = $('pwPassword').value;
    if (!identifier || !password)
      return message('Escribe tu correo o usuario y tu contraseña.', 'bad');
    return busy(e.currentTarget, async () => {
      try {
        await api('/api/auth/password/login', { method: 'POST', body: { identifier, password } });
        await finishLogin('Acceso completado.');
      } catch (err) {
        message(errorMessage(err, 'No se pudo entrar. Inténtalo de nuevo.'), 'bad');
      }
    });
  });

  $('pwRegisterForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('pwRegName').value.trim();
    const email = $('pwRegEmail').value.trim();
    const password = $('pwRegPassword').value;
    if (!name || !email || !password)
      return message('Completa tu nombre, correo y contraseña.', 'bad');
    if (password.length < 10)
      return message('La contraseña necesita al menos 10 caracteres.', 'bad');
    if (password !== $('pwRegPassword2').value)
      return message('Las contraseñas no coinciden.', 'bad');
    if (!$('pwRegTerms').checked)
      return message('Acepta los términos para crear tu cuenta.', 'bad');
    return busy(e.currentTarget, async () => {
      try {
        await api('/api/auth/password/register', {
          method: 'POST',
          body: { name, email, password, acceptTerms: true },
        });
        $('pwRegPassword').value = '';
        $('pwRegPassword2').value = '';
        message(
          `Listo. Te enviamos un enlace a ${email} para activar tu cuenta. Si no lo ves, revisa la carpeta de spam.`,
          'good',
        );
      } catch (err) {
        message(errorMessage(err, 'No se pudo crear la cuenta. Inténtalo de nuevo.'), 'bad');
      }
    });
  });

  $('pwForgotForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = $('pwForgotEmail').value.trim();
    if (!email) return message('Escribe el correo de tu cuenta.', 'bad');
    return busy(e.currentTarget, async () => {
      try {
        await api('/api/auth/password/forgot', { method: 'POST', body: { email } });
        message(
          'Si hay una cuenta con ese correo, te enviamos un enlace. Vence en 30 minutos; revisa también la carpeta de spam.',
          'good',
        );
      } catch (err) {
        message(errorMessage(err, 'No se pudo enviar el enlace. Inténtalo de nuevo.'), 'bad');
      }
    });
  });

  $('pwResetForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const password = $('pwNew').value;
    if (password.length < 10)
      return message('La contraseña necesita al menos 10 caracteres.', 'bad');
    if (password !== $('pwNew2').value) return message('Las contraseñas no coinciden.', 'bad');
    if (!resetToken) return message('Abre otra vez el enlace del correo.', 'bad');
    return busy(e.currentTarget, async () => {
      try {
        await api('/api/auth/password/reset', {
          method: 'POST',
          body: { token: resetToken, password },
        });
        resetToken = '';
        await finishLogin('Contraseña cambiada. Ya entraste.');
      } catch (err) {
        message(errorMessage(err, 'No se pudo cambiar la contraseña.'), 'bad');
      }
    });
  });
}

/**
 * Enlaces del correo: `#verificar=…` activa la cuenta y entra; `#restablecer=…` abre el paso para
 * elegir una contraseña nueva. El token se borra de la barra de direcciones al leerlo.
 */
export async function handleAccountLink() {
  const match = /^#(verificar|restablecer)=([A-Za-z0-9_-]{30,100})$/.exec(location.hash);
  if (!match) return;
  history.replaceState({}, '', location.pathname + location.search);
  const [, kind, token] = match;
  if (kind === 'verificar') {
    try {
      await api('/api/auth/password/verify', { method: 'POST', body: { token } });
      await bootstrapSession();
      revealStore();
      toast('Cuenta activada. Ya entraste.', 'good');
    } catch (err) {
      revealStore();
      toast(errorMessage(err, 'No se pudo activar la cuenta.'), 'bad');
    }
    return;
  }
  resetToken = token;
  revealStore();
  modal('loginModal', true);
  show('reset');
}
