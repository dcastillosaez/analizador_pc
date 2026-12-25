'use strict';
/* Restauración, privilegios, predeterminadas y BIOS. */

/* ── Punto de restauración antes de un cambio irreversible ────────────────── */
// Desinstalar un controlador cuesta deshacerlo. Se ofrece la red de seguridad
// que Windows ya trae, en vez de dar por hecho que saldrá bien.
function pedirPuntoDeRestauracion(accion) {
  return confirm(
    `¿Crear un punto de restauración antes de ${accion}?\n\n` +
    `Tarda entre 30 segundos y un par de minutos, y permite deshacer el cambio ` +
    `desde Windows si algo va mal.\n\n` +
    `Aceptar = crear el punto primero · Cancelar = continuar sin él.`
  );
}

/** Añade al mensaje de resultado lo que pasó con el punto de restauración. */
function avisoRestauracion(data) {
  if (!data || !data.restore) return '';
  return data.restore.success
    ? '\n\nPunto de restauración creado antes del cambio.'
    : `\n\nNo se creó el punto de restauración: ${data.restore.message}`;
}

/* ── Privilegios de administrador ─────────────────────────────────────────── */
// Sin elevación, media docena de módulos devuelven datos parciales y antes se
// descubría módulo a módulo. Se avisa una sola vez, arriba del todo.
let isAdmin = null;

async function checkAdmin() {
  try {
    isAdmin = !!(await (await apiFetch('/api/status/admin')).json()).admin;
  } catch (e) {
    isAdmin = true;   // ante la duda no molestamos con el aviso
  }
  const banner = _id('admin-banner');
  if (!banner) return;
  let oculto = false;
  try { oculto = localStorage.getItem('pcg-admin-banner-dismissed') === '1'; } catch (e) {}
  banner.classList.toggle('hidden', isAdmin || oculto);
}

function dismissAdminBanner() {
  try { localStorage.setItem('pcg-admin-banner-dismissed', '1'); } catch (e) {}
  const banner = _id('admin-banner');
  if (banner) banner.classList.add('hidden');
}

async function elevateApp() {
  if (!confirm('Se cerrará PC Guardian y se volverá a abrir pidiendo permisos de administrador.\n\n¿Continuar?')) return;
  try {
    const data = await (await apiFetch('/api/admin/elevate', { method: 'POST' })).json();
    if (data.ok) {
      document.body.innerHTML =
        '<div style="display:flex;height:100vh;align-items:center;justify-content:center;' +
        'font-family:Inter,system-ui,sans-serif;color:#8a94b4;text-align:center;padding:24px">' +
        'Reiniciando con permisos de administrador…<br><small>Acepta el aviso de Windows. ' +
        'Puedes cerrar esta pestaña.</small></div>';
    } else {
      alert(data.msg || 'No se pudo reiniciar con permisos de administrador.');
    }
  } catch (e) {
    alert('No se pudo contactar con la aplicación: ' + e.message);
  }
}

document.addEventListener('DOMContentLoaded', checkAdmin);

/* ── Aplicaciones predeterminadas ────────────────────────────────────────── */
async function scanDefaults() {
  const btn  = document.getElementById('btn-defaults');
  const body = document.getElementById('body-defaults');
  if (btn)  { btn.disabled = true; btn.textContent = 'Leyendo…'; }
  if (body) body.innerHTML = `<div class="loading-state"><span class="spin-anim">🧩</span> Leyendo asociaciones del registro…</div>`;
  try {
    const data = await fetchModule('defaults');
    renderCard('defaults', data);
    scanResults['defaults'] = data;
    updateNavDot('defaults', data.status);
  } catch (e) {
    if (body) body.innerHTML = `<div class="empty-state"><p>Error: ${escHtml(e.message)}</p></div>`;
  }
  if (btn) { btn.disabled = false; btn.textContent = 'Analizar'; }
}

function renderDefaults(data) {
  if (!data.items || data.items.length === 0) {
    return `<div class="card-summary">${escHtml(data.summary)}</div>`;
  }

  const rows = data.items.map(item => {
    const btn = `<button class="btn-quickfix" onclick="openDefaultApps(${jsAttr(item.app || '')},this)">Cambiar en Configuración</button>`;
    const detail = item.detail
      ? `<span class="item-detail">${escHtml(item.detail)}</span>` : '';
    return `
      <div class="item ${escHtml(item.status)}">
        <div class="item-icon ${escHtml(item.status)}">${statusIcon(item.status)}</div>
        <div class="item-body">
          <span class="item-name">${escHtml(item.name)}</span>
          <span class="item-msg">${escHtml(item.message)}</span>
          ${detail}
          ${btn}
        </div>
        <span class="item-value ${escHtml(item.status)}">${escHtml(item.value)}</span>
      </div>`;
  }).join('');

  const nota = `
    <p class="module-note">
      Windows firma cada asociación con un hash que solo él sabe calcular, así que
      ningún programa externo puede cambiarla sin que el sistema la revierta.
      El botón abre la pantalla de Configuración donde sí puedes hacerlo en dos clics.
    </p>`;

  return `<div class="card-summary">${escHtml(data.summary)}</div>${rows}${nota}`;
}

async function openDefaultApps(app, btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Abriendo…'; }
  try {
    const res  = await apiFetch('/api/defaults/open-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app }),
    });
    const data = await res.json();
    if (!data.ok) alert(data.msg);
  } catch (e) {
    alert('Error: ' + e.message);
  }
  if (btn) { btn.disabled = false; btn.textContent = 'Cambiar en Configuración'; }
}

/* ── BIOS / UEFI ─────────────────────────────────────────────────────────── */
async function scanBios() {
  const btn  = document.getElementById('btn-bios');
  const body = document.getElementById('body-bios');
  if (btn)  { btn.disabled = true; btn.textContent = 'Leyendo…'; }
  if (body) body.innerHTML = `<div class="loading-state"><span class="spin-anim">🧠</span> Leyendo la tabla SMBIOS del firmware…</div>`;
  try {
    const data = await fetchModule('bios');
    renderCard('bios', data);
    scanResults['bios'] = data;
    updateNavDot('bios', data.status);
  } catch (e) {
    if (body) body.innerHTML = `<div class="empty-state"><p>Error: ${escHtml(e.message)}</p></div>`;
  }
  if (btn) { btn.disabled = false; btn.textContent = 'Analizar'; }
}

function renderBios(data) {
  if (!data.items || data.items.length === 0) {
    return `<div class="card-summary">${escHtml(data.summary)}</div>`;
  }

  const rows = data.items.map(item => {
    const detail = item.detail
      ? `<span class="item-detail">${escHtml(item.detail)}</span>` : '';
    return `
      <div class="item ${escHtml(item.status)}">
        <div class="item-icon ${escHtml(item.status)}">${statusIcon(item.status)}</div>
        <div class="item-body">
          <span class="item-name">${escHtml(item.name)}</span>
          <span class="item-msg">${escHtml(item.message)}</span>
          ${detail}
        </div>
        <span class="item-value ${escHtml(item.status)}">${escHtml(item.value)}</span>
      </div>`;
  }).join('');

  const nota = `
    <p class="module-note">
      Todo esto se lee del firmware, no se toca. Las opciones del menú de la BIOS
      se guardan cifradas en formato propietario de cada fabricante, así que no
      hay forma de cambiarlas desde Windows: los ajustes que veas marcados se
      corrigen entrando en la BIOS al arrancar (Supr o F2 según la placa).
    </p>`;

  return `<div class="card-summary">${escHtml(data.summary)}</div>${rows}${nota}`;
}
