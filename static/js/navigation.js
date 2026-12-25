'use strict';
/* Sidebar, resumen y vista de módulo. */

/* ══════════════════════════════════════════════════════════════════════════
   NAVEGACIÓN — Sidebar + Overview + Module View
   (Se añade al inicio; no modifica las funciones existentes)
   ══════════════════════════════════════════════════════════════════════════ */

// ── Metadatos de módulos ─────────────────────────────────────────────────────
const MODULE_META = {
  hardware:     { label: 'Hardware',         group: 'Sistema',       emoji: '💻', color: '#4f8ef7' },
  startup:      { label: 'Arranque',         group: 'Sistema',       emoji: '🚀', color: '#f7a34f' },
  drivers:      { label: 'Controladores',    group: 'Sistema',       emoji: '⚙️', color: '#a29bfe' },
  security:     { label: 'Seguridad',        group: 'Seguridad',     emoji: '🛡️', color: '#ff4757' },
  protection:   { label: 'Protección',       group: 'Seguridad',     emoji: '🔒', color: '#fd79a8' },
  network:      { label: 'Red',              group: 'Red',           emoji: '🌐', color: '#00cec9' },
  connectivity: { label: 'Conectividad',     group: 'Red',           emoji: '📶', color: '#0984e3' },
  perf:         { label: 'Monitor vivo',     group: 'Rendimiento',   emoji: '📊', color: '#00b894' },
  energy:       { label: 'Energía y Temp.',  group: 'Rendimiento',   emoji: '⚡', color: '#e17055' },
  maintenance:  { label: 'Mantenimiento',    group: 'Mantenimiento', emoji: '🔧', color: '#fdcb6e' },
  updates:      { label: 'Actualizaciones',  group: 'Mantenimiento', emoji: '🔄', color: '#2ed573' },
  privacy:      { label: 'Privacidad',       group: 'Privacidad',    emoji: '🔐', color: '#6c5ce7' },
  inventory:    { label: 'Inventario',       group: 'Sistema',       emoji: '🖥️', color: '#636e72' },
  services:     { label: 'Servicios',        group: 'Sistema',       emoji: '⚙️', color: '#00b894' },
  wupdates:     { label: 'Updates Windows',  group: 'Mantenimiento', emoji: '🪟', color: '#0078d4' },
  wifi:         { label: 'Analizador WiFi', group: 'Red',           emoji: '📶', color: '#00cec9' },
  certs:        { label: 'Certificados',   group: 'Red',           emoji: '🏅', color: '#fdcb6e' },
  connections:  { label: 'Conexiones TCP', group: 'Red',           emoji: '🔌', color: '#e17055' },
  processes:    { label: 'Procesos',       group: 'Rendimiento',   emoji: '⚡', color: '#6c5ce7' },
  software:         { label: 'Programas',    group: 'Sistema',    emoji: '📦', color: '#00b894' },
  dns:              { label: 'DNS activo',   group: 'Red',        emoji: '🌐', color: '#0984e3' },
  'firewall-rules': { label: 'Firewall',     group: 'Seguridad',  emoji: '🛡️', color: '#d63031' },
  benchmark:        { label: 'Benchmark',    group: 'Rendimiento',emoji: '⚡', color: '#fdcb6e' },
  diskmap:          { label: 'Mapa de disco',group: 'Herramientas',emoji: '💾', color: '#6c5ce7' },
  duplicates:       { label: 'Duplicados',   group: 'Herramientas',emoji: '📋', color: '#00cec9' },
  notifications:    { label: 'Notificaciones',group:'Herramientas',emoji: '🔔', color: '#e17055' },
  hardening:        { label: 'Protecciones',  group: 'Seguridad',  emoji: '🔐', color: '#fd79a8' },
  defaults:         { label: 'Apps por defecto', group: 'Sistema', emoji: '🧩', color: '#a29bfe' },
  bios:             { label: 'BIOS / UEFI',    group: 'Sistema', emoji: '🧠', color: '#fdcb6e' },
  boot:             { label: 'Arranque lento', group: 'Sistema',     emoji: '⏱️', color: '#00b894' },
};

// IDs del escaneo general (excluye perf que es on-demand)
const SCAN_MODULE_IDS = ['hardware','startup','security','drivers','protection','network','maintenance','updates','connectivity','energy','privacy','services','hardening','boot'];

// Estado de navegación
let activeView = 'overview';

// ── Helpers de DOM ───────────────────────────────────────────────────────────
function _qs(sel) { return document.querySelector(sel); }
function _id(id)  { return document.getElementById(id); }

// ── Sidebar toggle ───────────────────────────────────────────────────────────
function toggleSidebar() {
  const shell = _id('app-shell');
  const isMobile = window.innerWidth <= 900;
  if (isMobile) {
    shell.classList.toggle('mobile-open');
  } else {
    shell.classList.toggle('collapsed');
  }
}

function closeSidebar() {
  _id('app-shell').classList.remove('mobile-open');
}

// ── Navegación principal ─────────────────────────────────────────────────────
function navigateTo(id) {
  activeView = id;

  // Breadcrumb
  const crumb = _id('breadcrumb-label');
  if (crumb) {
    crumb.textContent = id === 'overview'
      ? 'Resumen'
      : id === 'history'       ? 'Historial'
      : id === 'perf-history' ? 'Tendencias'
      : id === 'diskmap'      ? 'Mapa de disco'
      : id === 'duplicates'   ? 'Archivos duplicados'
      : id === 'notifications'? 'Notificaciones'
      : id === 'watch'        ? 'Vigilancia de cambios'
      : id === 'changes'      ? 'Registro de cambios'
      : (MODULE_META[id] ? MODULE_META[id].label : id);
  }

  // Sidebar footer — última vez escaneado
  // (actualizado en updateLastScan)

  // Marcar nav-item activo
  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
  const navItem = _id(`nav-item-${id}`);
  if (navItem) navItem.classList.add('active');

  // Render vista
  if (id === 'overview') {
    _hideHistorySection();
    renderOverview();
  } else if (_SPECIAL_VIEWS[id]) {
    // Ocultar las cinco antes de mostrar la pedida: si no, al pasar de una a
    // otra se quedaban apiladas una debajo de la anterior.
    _hideHistorySection();
    _returnCardsToPool();
    _hideContentArea();
    _SPECIAL_VIEWS[id]();
  } else {
    _hideHistorySection();
    showModuleView(id);
  }

  // En móvil cerrar sidebar al navegar
  if (window.innerWidth <= 900) closeSidebar();
}

const _SPECIAL_SECTIONS = ['history-section','perf-history-section',
  'diskmap-section','duplicates-section','notifications-section','changes-section','watch-section'];

// Vistas que no son una card: cada una vive en su propia sección del layout.
const _SPECIAL_VIEWS = {
  'history':       () => showHistoryView(),
  'perf-history':  () => showPerfHistoryView(),
  'diskmap':       () => showDiskmapSection(),
  'duplicates':    () => showDuplicatesSection(),
  'notifications': () => showNotificationsSection(),
  'changes':       () => showChangesSection(),
  'watch':         () => showWatchSection(),
};

function _hideHistorySection() {
  _SPECIAL_SECTIONS.forEach(id => { const el = _id(id); if (el) el.classList.add('hidden'); });
  const ca = _id('content-area');
  if (ca) ca.style.display = '';
}
function _hideContentArea() {
  const ca = _id('content-area');
  if (ca) ca.style.display = 'none';
}

// ── Renderiza el grid de resumen ─────────────────────────────────────────────
function renderOverview() {
  const area = _id('content-area');
  if (!area) return;

  // Devolver cualquier card que esté en content-area al pool
  _returnCardsToPool();

  const tileIDs = Object.keys(MODULE_META);
  const tiles = tileIDs.map(id => {
    const meta   = MODULE_META[id];
    // scanResults viene del código existente (declarado justo después)
    const result = (typeof scanResults !== 'undefined') ? scanResults[id] : null;
    const status = result ? result.status : 'pending';
    const issues = result ? (result.issue_count || 0) : null;

    const dotClass = `overview-tile-dot dot-${status}`;
    const tileClass = `overview-tile tile-${status}`;

    let subText = 'Pendiente de análisis';
    if (result) {
      subText = issues > 0
        ? `${issues} punto${issues > 1 ? 's' : ''} a revisar`
        : (status === 'ok' ? 'Sin problemas detectados' : result.summary || '');
    }

    return `
      <div class="${tileClass}" onclick="navigateTo('${id}')" tabindex="0" role="button" aria-label="Ver ${meta.label}">
        <div class="overview-tile-header">
          <span class="overview-tile-emoji">${meta.emoji}</span>
          <span class="${dotClass}"></span>
        </div>
        <div class="overview-tile-label">${meta.label}</div>
        <div class="overview-tile-sub">${subText}</div>
        <div class="overview-tile-footer">
          <button class="overview-tile-btn" onclick="event.stopPropagation();navigateTo('${id}')">Ver detalles</button>
        </div>
      </div>`;
  }).join('');

  area.innerHTML = `<div class="overview-grid">${tiles}</div>`;
}

// ── Muestra un módulo individual en content-area ─────────────────────────────
function showModuleView(id) {
  const area = _id('content-area');
  if (!area) return;

  _returnCardsToPool();

  const card = _id(`card-${id}`);
  if (!card) return;

  const wrapper = document.createElement('div');
  wrapper.className = 'module-view';

  // Barra superior: volver + escanear módulo
  const bar = document.createElement('div');
  bar.className = 'module-view-bar';

  const backBtn = document.createElement('button');
  backBtn.className = 'module-back-btn';
  backBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="15 18 9 12 15 6"/></svg> Resumen`;
  backBtn.onclick = () => navigateTo('overview');

  const scanBtn = document.createElement('button');
  scanBtn.className = 'module-scan-btn';
  scanBtn.id = `module-scan-btn-${id}`;
  scanBtn.innerHTML = _scanBtnIcon() + _scanBtnLabel(id);
  scanBtn.onclick = () => _triggerModuleScan(id);

  bar.appendChild(backBtn);
  bar.appendChild(scanBtn);
  wrapper.appendChild(bar);
  wrapper.appendChild(card);
  area.appendChild(wrapper);
}

function _scanBtnIcon() {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="14" height="14"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`;
}

function _scanBtnLabel(id) {
  if (id === 'perf')      return ' Iniciar monitor';
  if (id === 'updates')   return ' Analizar';
  if (id === 'inventory') return ' Escanear inventario';
  if (id === 'wupdates')  return ' Comprobar';
  if (id === 'wifi')      return ' Analizar';
  if (id === 'certs')     return ' Analizar';
  return ' Analizar módulo';
}

async function _triggerModuleScan(id) {
  const btn = _id(`module-scan-btn-${id}`);

  if (id === 'perf')     { if (typeof togglePerf   === 'function') togglePerf();   return; }
  if (id === 'updates')  { if (typeof scanUpdates  === 'function') scanUpdates();  return; }
  if (id === 'wupdates')    { if (typeof checkWindowsUpdates === 'function') checkWindowsUpdates(); return; }
  if (id === 'wifi')        { if (typeof scanWifi  === 'function') scanWifi();  return; }
  if (id === 'certs')       { if (typeof scanCerts === 'function') scanCerts(); return; }
  if (id === 'connections') { if (typeof scanConnections === 'function') scanConnections(); return; }
  if (id === 'processes')  { if (typeof scanProcesses  === 'function') scanProcesses();  return; }
  if (id === 'software')       { if (typeof scanSoftware      === 'function') scanSoftware();      return; }
  if (id === 'firewall-rules') { if (typeof scanFirewallRules === 'function') scanFirewallRules(); return; }
  if (id === 'benchmark')      { if (typeof runBenchmark     === 'function') runBenchmark();      return; }
  if (id === 'defaults')       { if (typeof scanDefaults     === 'function') scanDefaults();      return; }
  if (id === 'bios')           { if (typeof scanBios         === 'function') scanBios();          return; }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Analizando…`;
  }
  try {
    const data = await fetchModule(id);
    if (typeof renderCard === 'function') renderCard(id, data);
    if (typeof scanResults !== 'undefined') scanResults[id] = data;
    calculateScore();
  } catch(e) {
    console.warn('_triggerModuleScan error:', id, e);
  }
  if (btn) {
    btn.disabled = false;
    btn.innerHTML = _scanBtnIcon() + _scanBtnLabel(id);
  }
}

// ── Devuelve todos los cards del content-area al pool ────────────────────────
function _returnCardsToPool() {
  const area = _id('content-area');
  const pool = _id('cards-pool');
  if (!area || !pool) return;

  // Mover de vuelta al pool los cards que estén en content-area
  const ids = Object.keys(MODULE_META).concat(['perf', 'inventory', 'wupdates', 'services', 'connections', 'processes', 'software', 'dns', 'firewall-rules', 'benchmark', 'hardening', 'defaults', 'bios']);
  ids.forEach(id => {
    const card = _id(`card-${id}`);
    if (card && area.contains(card)) {
      pool.appendChild(card);
    }
  });

  area.innerHTML = '';
}

// ── Actualiza el dot del nav sidebar ─────────────────────────────────────────
function updateNavDot(id, status) {
  const dot = _id(`nav-dot-${id}`);
  if (!dot) return;
  dot.className = `nav-dot dot-${status}`;
}

// ── Escaneo individual desde overview ────────────────────────────────────────
async function scanSingleModule(id) {
  if (id === 'perf') {
    navigateTo('perf');
    if (typeof togglePerf === 'function') togglePerf();
    return;
  }
  try {
    const data = await fetchModule(id);
    if (typeof renderCard === 'function') renderCard(id, data);
    updateNavDot(id, data.status);
    if (typeof scanResults !== 'undefined') scanResults[id] = data;
    if (activeView === 'overview') renderOverview();
  } catch (e) {
    console.warn('scanSingleModule error:', id, e);
  }
}

// ── Inicialización ────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  navigateTo('overview');
});

/* ─────────────────────────────────────────────────────────────────────────────
   Patch de renderCard: después del render original actualiza nav dots y overview
   ───────────────────────────────────────────────────────────────────────────── */
// Se ejecuta después de que el código legacy defina renderCard,
// por lo que usamos un MutationObserver diferido o simplemente lo aplicamos
// al final de DOMContentLoaded cuando las funciones ya existen.
// Alternativa limpia: wrappear renderCard una vez que exista.
(function patchRenderCard() {
  // Esperamos a que renderCard esté definida (está en el mismo archivo, más abajo)
  // La estrategia más fiable: sobreescribimos en DOMContentLoaded, cuando todo está parsado.
  window.addEventListener('DOMContentLoaded', () => {
    const _origRenderCard = window.renderCard || renderCard;
    if (typeof _origRenderCard !== 'function') return;

    // renderCard ya es la función global del código legacy; la envolvemos
    // usando una variable local para no crear recursión.
    const _wrapped = function(id, data) {
      _origRenderCard(id, data);
      // Actualizar dot del sidebar
      if (data && data.status) updateNavDot(id, data.status);
      // Refrescar overview si está activo
      if (activeView === 'overview') renderOverview();
      // Actualizar sidebar footer con hora
      _updateSidebarTime();
    };

    // Solo asignar si renderCard es una función global accesible
    try { window.renderCard = _wrapped; } catch(e) { /* strict mode */ }
  });
})();

function _updateSidebarTime() {
  const el = _id('sidebar-last-scan');
  if (!el) return;
  const now = new Date();
  el.textContent = `Último: ${now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`;
}

/* ══════════════════════════════════════════════════════════════════════════ */
