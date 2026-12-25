'use strict';
/* Escaneo, tarjetas, resumen, progreso y terminal. */

/* ── Configuración de módulos ────────────────────────────────────────────── */
const MODULES = [
  { id: 'hardware',     label: 'Analizando hardware…',                   step: 'pstep-hardware'     },
  { id: 'startup',      label: 'Revisando programas de inicio…',         step: 'pstep-startup'      },
  { id: 'security',     label: 'Buscando amenazas en procesos…',         step: 'pstep-security'     },
  { id: 'drivers',      label: 'Verificando controladores…',             step: 'pstep-drivers'      },
  { id: 'protection',   label: 'Comprobando antivirus y firewall…',      step: 'pstep-protection'   },
  { id: 'network',      label: 'Analizando puertos y red…',              step: 'pstep-network'      },
  { id: 'maintenance',  label: 'Revisando disco y tareas programadas…',  step: 'pstep-maintenance'  },
  { id: 'updates',      label: 'Consultando actualizaciones (winget)…',  step: 'pstep-updates'      },
  { id: 'connectivity', label: 'Comprobando conexión a internet y latencia…', step: 'pstep-connectivity' },
  { id: 'energy',       label: 'Leyendo sensores de energía y temperatura…',  step: 'pstep-energy'       },
  { id: 'privacy',      label: 'Auditando privacidad y archivos temporales…', step: 'pstep-privacy'      },
  { id: 'services',     label: 'Inspeccionando servicios de Windows…',       step: 'pstep-services'     },
  { id: 'processes',   label: 'Analizando procesos activos…',               step: 'pstep-processes'    },
  { id: 'dns',         label: 'Comprobando configuración DNS…',             step: 'pstep-dns'          },
  { id: 'hardening',   label: 'Comprobando protecciones de Windows…',       step: 'pstep-hardening'    },
];

let scanResults = {};
let scanning    = false;

// Comandos que muestra el terminal por módulo
const MODULE_CMDS = {
  hardware:    ['psutil.cpu_percent(interval=1)', 'psutil.virtual_memory()', 'psutil.disk_usage("C:\\\\")'],
  startup:     ['winreg HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run', 'winreg HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run'],
  security:    ['psutil.process_iter(["pid","name","exe"])', 'entropy_check(process_names)', 'critical_process_count()'],
  drivers:     ['powershell Get-WmiObject Win32_PnPSignedDriver', 'winreg HKLM:\\Software\\...\\Uninstall\\*'],
  protection:  ['powershell Get-CimInstance AntiVirusProduct', 'powershell Get-NetFirewallProfile'],
  network:     ['psutil.net_connections(kind="inet")', 'open("C:\\\\Windows\\\\System32\\\\drivers\\\\etc\\\\hosts")'],
  maintenance: ['powershell Get-PhysicalDisk', 'psutil.boot_time()', 'schtasks /query /fo CSV /nh'],
  updates:     ['winget list --upgrade-available --source winget'],
  connectivity: ['ping -n 4 8.8.8.8', 'socket.gethostbyname("www.google.com")', 'route print 0.0.0.0'],
  energy:       ['powercfg /getactivescheme', 'psutil.sensors_battery()', 'wmi.WMI(namespace="root\\\\OpenHardwareMonitor").Sensor()'],
  privacy:      ['winreg HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection', 'winreg HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore', 'Get-WinEvent -FilterHashtable @{LogName="System";Level=1,2}'],
  connections:  ['psutil.net_connections(kind="tcp")', 'socket.gethostbyaddr(remote_ip)', 'psutil.Process(pid).name()'],
  processes:        ['psutil.process_iter(["pid","name","cpu_percent","memory_percent"])', 'proc.memory_info().rss', 'proc.terminate()'],
  dns:              ['Get-DnsClientServerAddress -AddressFamily IPv4', 'winreg HKLM\\SYSTEM\\...\\Dnscache\\EnableAutoDoh'],
  'firewall-rules': ['Get-NetFirewallRule -Enabled True | Where-Object {...} | ConvertTo-Json'],
  boot:             ['Get-WinEvent Microsoft-Windows-Diagnostics-Performance/Operational (ID 100-106)'],
  bios:             ['GetSystemFirmwareTable(RSMB) — tabla SMBIOS/DMI', 'GetFirmwareEnvironmentVariable — variables UEFI', 'bcdedit /enum {current}'],
  defaults:         ['winreg HKCU\...\Shell\Associations\UrlAssociations\http\UserChoice', 'winreg HKCU\...\Explorer\FileExts\.pdf\UserChoice', 'ms-settings:defaultapps'],
};

/* ── Punto de entrada ────────────────────────────────────────────────────── */
// Modulos simultaneos durante el escaneo global. Varios se pasan segundos
// esperando a WMI, winget o la red; en serie el escaneo completo se va a
// minutos. Con 4 en vuelo el cuello de botella pasa a ser el modulo mas lento.
const SCAN_CONCURRENCY = 4;

/** Ejecuta `worker` sobre cada elemento con como mucho `limit` en vuelo. */
async function runPool(items, limit, worker) {
  let siguiente = 0;
  const carriles = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (siguiente < items.length) {
      const i = siguiente++;
      await worker(items[i], i);
    }
  });
  await Promise.all(carriles);
}

async function startScan() {
  if (scanning) return;
  scanning = true;
  scanResults = {};

  setScanningUI(true);
  showProgress(true);
  hideSummary();
  clearTerminal();

  termLog('info', '=== PC Guardian — análisis iniciado ===');

  let hechos = 0;
  const total = MODULES.length;

  await runPool(MODULES, SCAN_CONCURRENCY, async (mod) => {
    setProgress(mod.label, Math.round((hechos / total) * 100));
    setStepState(mod.step, 'active');

    const t0 = performance.now();
    const cmds = MODULE_CMDS[mod.id] || [];
    cmds.forEach(c => termLog('cmd', `> ${c}`));

    try {
      const data = await fetchModule(mod.id);
      const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
      scanResults[mod.id] = data;
      renderCard(mod.id, data);
      setStepDone(mod.step, mod.id, elapsed);
      const icon = data.status === 'ok' ? '✓' : data.status === 'danger' ? '✗' : '~';
      termLog(data.status === 'danger' ? 'error' : data.status === 'warning' ? 'warn' : 'ok',
        `${icon} ${data.title} completado en ${elapsed}s — ${data.summary}`);
    } catch (err) {
      const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
      renderCardError(mod.id, err.message);
      setStepState(mod.step, 'error');
      termLog('error', `✗ Error en ${mod.id} (${elapsed}s): ${err.message}`);
    }

    hechos++;
    setProgress(null, Math.round((hechos / total) * 100));
  });

  termLog('info', '=== Análisis completado ===');
  setScanningUI(false);
  showProgress(false);
  renderSummary();
  updateLastScan();
  calculateScore();
  scanning = false;
  _autoSaveHistory();
}

async function _autoSaveHistory() {
  try {
    const scoreEl = document.querySelector('.score-number');
    const score   = scoreEl ? parseInt(scoreEl.textContent, 10) || 0 : 0;
    await apiFetch('/api/history/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ score, results: scanResults }),
    });
  } catch (_) { /* silencioso */ }
}

/* ── Fetch ───────────────────────────────────────────────────────────────── */
async function fetchModule(id) {
  const res = await apiFetch(`/api/scan/${id}`);
  // El servidor devuelve el error en el mismo esquema JSON: mostrar su mensaje
  // es mucho mas util que un 'HTTP 500' pelado.
  let data = null;
  try { data = await res.json(); } catch (e) { /* respuesta no JSON */ }
  if (!res.ok) throw new Error((data && (data.msg || data.summary)) || `HTTP ${res.status}`);
  return data;
}

/* ── Render de tarjeta ───────────────────────────────────────────────────── */
function renderCard(id, data) {
  const body  = document.getElementById(`body-${id}`);
  const badge = document.getElementById(`badge-${id}`);
  const card  = document.getElementById(`card-${id}`);

  // Estado general de la tarjeta
  card.className = `card ${data.status}-card`;

  // Badge
  badge.innerHTML = badgeHTML(data.status, data.issue_count);

  // Cuerpo
  if (id === 'hardware') {
    body.innerHTML = renderHardware(data);
  } else if (id === 'drivers') {
    body.innerHTML = renderDrivers(data);
  } else if (id === 'updates') {
    renderUpdates(data, body, badge);
    return;
  } else if (id === 'connectivity') {
    body.innerHTML = renderGeneric(data);
    document.getElementById('btn-speedtest').style.display = '';
  } else if (id === 'energy') {
    body.innerHTML = renderEnergy(data);
  } else if (id === 'privacy') {
    body.innerHTML = renderPrivacy(data);
  } else if (id === 'inventory') {
    body.innerHTML = renderInventory(data);
  } else if (id === 'wupdates') {
    body.innerHTML = renderWupdates(data);
    const btnW = document.getElementById('btn-wupdates');
    if (btnW) btnW.style.display = '';
  } else if (id === 'wifi') {
    body.innerHTML = renderWifi(data);
    const btnWifi = document.getElementById('btn-wifi');
    if (btnWifi) btnWifi.style.display = '';
  } else if (id === 'certs') {
    body.innerHTML = renderCerts(data);
    const btnC = document.getElementById('btn-certs');
    if (btnC) btnC.style.display = '';
  } else if (id === 'connections') {
    body.innerHTML = renderConnections(data);
    const btnConn = document.getElementById('btn-connections');
    if (btnConn) btnConn.style.display = '';
  } else if (id === 'processes') {
    body.innerHTML = renderProcesses(data);
    const btnProc = document.getElementById('btn-processes');
    if (btnProc) btnProc.style.display = '';
  } else if (id === 'software') {
    body.innerHTML = renderSoftware(data);
    const btnSoft = document.getElementById('btn-software');
    if (btnSoft) btnSoft.style.display = '';
  } else if (id === 'dns') {
    body.innerHTML = renderDns(data);
  } else if (id === 'firewall-rules') {
    body.innerHTML = renderFirewallRules(data);
    const btnFw = document.getElementById('btn-firewall-rules');
    if (btnFw) btnFw.style.display = '';
  } else if (id === 'benchmark') {
    body.innerHTML = renderBenchmark(data);
    const btnBench = document.getElementById('btn-benchmark');
    if (btnBench) btnBench.style.display = '';
  } else if (id === 'bios') {
    body.innerHTML = renderBios(data);
    const btnBios = document.getElementById('btn-bios');
    if (btnBios) btnBios.style.display = '';
  } else if (id === 'defaults') {
    body.innerHTML = renderDefaults(data);
    const btnDef = document.getElementById('btn-defaults');
    if (btnDef) btnDef.style.display = '';
  } else if (id === 'startup') {
    body.innerHTML = renderStartup(data);
  } else {
    body.innerHTML = renderGeneric(data);
  }

  // Bind "mostrar más"
  const showBtn = body.querySelector('.show-more-btn');
  if (showBtn) {
    showBtn.addEventListener('click', () => {
      body.querySelectorAll('.item.hidden-item').forEach(el => {
        el.classList.remove('hidden-item');
        el.style.display = '';
      });
      showBtn.remove();
    });
  }
}

function renderCardError(id, msg) {
  const body = document.getElementById(`body-${id}`);
  body.innerHTML = `
    <div class="empty-state">
      <span class="empty-emoji">⚠️</span>
      <p>No se pudo completar el análisis${msg ? ': ' + msg : '.'}</p>
    </div>`;
}

/* ── HTML de hardware (con gauges) ──────────────────────────────────────── */
function renderHardware(data) {
  const summary = `<div class="card-summary">${escHtml(data.summary)}</div>`;
  const gauges = data.items.map(item => `
    <div class="gauge-row" title="${escHtml(item.detail || '')}">
      <span class="gauge-label">${escHtml(item.name)}</span>
      <div class="gauge-track">
        <div class="gauge-fill ${item.status}" style="width:${escHtml(item.value)}"></div>
      </div>
      <span class="gauge-val ${item.status}">${escHtml(item.value)}</span>
    </div>
  `).join('');

  const msgs = data.items.map(item => itemHTML(item)).join('');

  return `${summary}
    <div style="padding: 12px 0 8px;">${gauges}</div>
    <div class="items-list">${msgs}</div>`;
}

/* ── HTML genérico para el resto de tarjetas ─────────────────────────────── */
const STATUS_PRIORITY = { danger: 0, warning: 1, ok: 2 };

function renderGeneric(data) {
  if (!data.items || data.items.length === 0) {
    const icon = data.status === 'ok' ? '✅' : '📋';
    return `<div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:24px">
        <span class="empty-emoji">${icon}</span>
        <p>${escHtml(data.summary)}</p>
      </div>`;
  }

  const sorted = [...data.items].sort(
    (a, b) => (STATUS_PRIORITY[a.status] ?? 3) - (STATUS_PRIORITY[b.status] ?? 3)
  );
  const MAX_VISIBLE = 6;
  const visible  = sorted.slice(0, MAX_VISIBLE);
  const overflow = sorted.slice(MAX_VISIBLE);

  const visHTML  = visible.map(i => itemHTML(i)).join('');
  const ovHTML   = overflow.map(i => itemHTML(i, true)).join('');
  const showMore = overflow.length
    ? `<button class="show-more-btn">Mostrar ${overflow.length} más…</button>`
    : '';

  return `<div class="card-summary">${escHtml(data.summary)}</div>
    <div class="items-list">${visHTML}${ovHTML}${showMore}</div>`;
}

function itemHTML(item, hidden = false) {
  const icon = statusIcon(item.status);
  const detail = item.detail
    ? `<div class="item-detail">${escHtml(item.detail)}</div>`
    : '';
  return `
    <div class="item ${item.status}${hidden ? ' hidden-item' : ''}" style="${hidden ? 'display:none' : ''}">
      <div class="item-icon ${item.status}">${icon}</div>
      <div class="item-body">
        <div class="item-name">${escHtml(item.name)}</div>
        <div class="item-msg">${escHtml(item.message)}</div>
        ${detail}
      </div>
      <span class="item-value ${item.status}">${escHtml(item.value || '')}</span>
    </div>`;
}

/* ── Resumen global ──────────────────────────────────────────────────────── */
function renderSummary() {
  const bar   = document.getElementById('summary-bar');
  const pill  = document.getElementById('overall-pill');
  const title = document.getElementById('summary-title');
  const desc  = document.getElementById('summary-desc');
  const chips = document.getElementById('summary-chips');
  const icon  = document.getElementById('summary-icon-wrap');

  const results   = Object.values(scanResults);
  const dangers   = results.filter(r => r.status === 'danger').length;
  const warnings  = results.filter(r => r.status === 'warning').length;
  const totalIssues = results.reduce((acc, r) => acc + (r.issue_count || 0), 0);

  let overall, emoji, titleText, descText;

  if (dangers > 0) {
    overall   = 'danger';
    emoji     = '🚨';
    titleText = `Se encontraron problemas críticos`;
    descText  = `Hay ${dangers} categoría(s) en estado peligroso y ${warnings} con advertencias. Revisa los detalles de cada sección.`;
  } else if (warnings > 0) {
    overall   = 'warning';
    emoji     = '⚠️';
    titleText = `Tu PC puede mejorar su rendimiento`;
    descText  = `${warnings} categoría(s) con puntos de mejora. No son urgentes, pero solucionarlos notará la diferencia.`;
  } else {
    overall   = 'ok';
    emoji     = '✅';
    titleText = `¡Tu PC está en excelente estado!`;
    descText  = `No se detectaron problemas en ninguna categoría. Puedes escanear de nuevo en cualquier momento.`;
  }

  bar.className = `summary-bar ${overall}`;
  icon.textContent = emoji;
  title.textContent = titleText;
  desc.textContent  = descText;

  chips.innerHTML = [
    dangers  > 0 ? `<span class="chip danger">🔴 ${dangers} Crítico(s)</span>` : '',
    warnings > 0 ? `<span class="chip warning">🟡 ${warnings} Aviso(s)</span>` : '',
    totalIssues === 0 ? `<span class="chip ok">🟢 Sin problemas</span>` : '',
  ].join('');

  // Pill en header
  pill.className = `overall-pill ${overall}`;
  pill.querySelector('.overall-dot').style.cssText = '';
  pill.querySelector('.overall-label').textContent =
    overall === 'ok' ? 'Óptimo' : overall === 'warning' ? 'Avisos' : 'Peligro';

  bar.classList.remove('hidden');
  pill.classList.remove('hidden');
}

function hideSummary() {
  document.getElementById('summary-bar').classList.add('hidden');
}

/* ── Progreso ────────────────────────────────────────────────────────────── */
function showProgress(show) {
  document.getElementById('progress-section').classList.toggle('hidden', !show);
  if (show) resetSteps();
}

function setProgress(label, pct) {
  if (label) document.getElementById('progress-label').textContent = label;
  document.getElementById('progress-fill').style.width = pct + '%';
  document.getElementById('progress-pct').textContent  = pct + ' %';
}

function setStepState(stepId, state) {
  const el = document.getElementById(stepId);
  if (!el) return;
  el.className = `pstep ${state}`;
}

function setStepDone(stepId, modId, elapsed) {
  setStepState(stepId, 'done');
  const t = document.getElementById(`ptime-${modId}`);
  if (t) t.textContent = `${elapsed}s`;
}

function resetSteps() {
  MODULES.forEach(m => {
    const el = document.getElementById(m.step);
    if (el) el.className = 'pstep';
    const t = document.getElementById(`ptime-${m.id}`);
    if (t) t.textContent = '';
  });
}

/* ── Terminal ────────────────────────────────────────────────────────────── */
function toggleTerminal() {
  const panel = document.getElementById('terminal-panel');
  const btn   = document.getElementById('btn-terminal');
  const hidden = panel.classList.toggle('hidden');
  btn.textContent = hidden ? 'Ver detalles ▾' : 'Ocultar ▴';
}

function termLog(type, msg) {
  const body = document.getElementById('terminal-body');
  if (!body) return;
  const now = new Date().toLocaleTimeString('es-ES');
  const span = document.createElement('div');
  span.className = `tlog-${type}`;
  span.textContent = `[${now}] ${msg}`;
  body.appendChild(span);
  body.scrollTop = body.scrollHeight;
}

function clearTerminal() {
  const body = document.getElementById('terminal-body');
  if (body) body.innerHTML = '';
}

/* ── UI de escaneo ───────────────────────────────────────────────────────── */
function setScanningUI(isScanning) {
  const btn     = document.getElementById('scan-btn');
  const scanIco = btn.querySelector('.scan-icon');
  const spinIco = btn.querySelector('.spin-icon');
  const label   = btn.querySelector('.btn-label');

  btn.disabled = isScanning;
  scanIco.classList.toggle('hidden', isScanning);
  spinIco.classList.toggle('hidden', !isScanning);
  label.textContent = isScanning ? 'Analizando…' : 'Escanear Sistema';
}

/* ── Última ejecución ────────────────────────────────────────────────────── */
function updateLastScan() {
  const el = document.getElementById('last-scan-text');
  const now = new Date();
  el.textContent = `Último análisis: ${now.toLocaleTimeString('es-ES')}`;
  // Actualizar también el footer del sidebar
  if (typeof _updateSidebarTime === 'function') _updateSidebarTime();
}

/* ── Actualizaciones (módulo independiente) ──────────────────────────────── */
async function scanUpdates() {
  const btn  = document.getElementById('btn-updates');
  const body = document.getElementById('body-updates');
  const badge = document.getElementById('badge-updates');

  btn.disabled = true;
  btn.textContent = 'Analizando…';
  body.innerHTML = `
    <div class="empty-state">
      <span class="empty-emoji">🔍</span>
      <p>Consultando winget. Esto puede tardar un momento…</p>
    </div>`;

  try {
    const data = await fetchModule('updates');
    renderUpdates(data, body, badge);
  } catch (e) {
    body.innerHTML = `<div class="empty-state"><span class="empty-emoji">⚠️</span><p>No se pudo conectar con el servidor.</p></div>`;
    badge.innerHTML = badgeHTML('warning', 0);
  }

  btn.disabled = false;
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
    <polyline points="23 4 23 10 17 10"/>
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
  </svg> Actualizar lista`;
}
