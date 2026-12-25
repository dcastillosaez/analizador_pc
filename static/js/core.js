'use strict';
/* Llamadas a la API y tema claro u oscuro. */

/* Toda llamada a la API pasa por aquí: el servidor rechaza las escrituras sin
   el token de la sesión, que solo puede leer esta página. */
const API_TOKEN = document.querySelector('meta[name="api-token"]')?.content || '';
function apiFetch(url, opts = {}) {
  return fetch(url, { ...opts, headers: { ...opts.headers, 'X-PCGuardian-Token': API_TOKEN } });
}

/* ── Tema claro / oscuro ─────────────────────────────────────────────────── */
function toggleTheme() {
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  if (isLight) {
    document.documentElement.removeAttribute('data-theme');
    localStorage.setItem('pc-guardian-theme', 'dark');
  } else {
    document.documentElement.setAttribute('data-theme', 'light');
    localStorage.setItem('pc-guardian-theme', 'light');
  }
}
