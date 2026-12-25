'use strict';
/* Procesos, historial, programas, inicio, DNS y firewall. */

/* ── Procesos activos ─────────────────────────────────────────────────────── */
async function scanProcesses() {
  const btn  = document.getElementById('btn-processes');
  const body = document.getElementById('body-processes');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Analizando…`;
  }
  if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji spin-anim" style="display:inline-block">⚡</span><p>Obteniendo procesos activos…</p></div>`;

  try {
    const data = await fetchModule('processes');
    renderCard('processes', data);
    scanResults['processes'] = data;
    updateNavDot('processes', data.status);
  } catch (e) {
    if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji">⚠️</span><p>Error: ${escHtml(e.message)}</p></div>`;
  }

  if (btn) {
    btn.disabled = false;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> Analizar`;
  }
}

function renderProcesses(data) {
  if (!data.items || data.items.length === 0) {
    return `<div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:20px"><span class="empty-emoji">✅</span><p>Sin procesos con consumo elevado.</p></div>`;
  }

  const rows = data.items.map(item => {
    const icon     = statusIcon(item.status);
    const killBtn  = item.killable
      ? `<button class="btn-kill" onclick="killProcess(${item.pid}, ${jsAttr(item.name)})">Terminar</button>`
      : '';
    return `
      <tr class="proc-row">
        <td class="proc-icon">${icon}</td>
        <td class="proc-name">${escHtml(item.name)}</td>
        <td class="proc-stats">${escHtml(item.message)}</td>
        <td class="proc-pid">${escHtml(item.value)}</td>
        <td class="proc-user">${escHtml(item.detail || '')}</td>
        <td>${killBtn}</td>
      </tr>`;
  }).join('');

  return `
    <div class="card-summary">${escHtml(data.summary)}</div>
    <div class="proc-table-wrap">
      <table class="proc-table">
        <thead><tr><th></th><th>Proceso</th><th>CPU / RAM</th><th>PID</th><th>Usuario</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

async function killProcess(pid, name) {
  if (!confirm(`¿Terminar el proceso "${name}" (PID ${pid})?\nEsto cerrará la aplicación de forma forzada.`)) return;
  try {
    const res  = await apiFetch(`/api/processes/${pid}/kill`, { method: 'POST' });
    const data = await res.json();
    alert(data.msg || (data.ok ? 'Proceso terminado.' : 'No se pudo terminar el proceso.'));
    if (data.ok) scanProcesses();
  } catch (e) {
    alert('Error de comunicación: ' + e.message);
  }
}

/* ── Historial de escaneos ────────────────────────────────────────────────── */
async function showHistoryView() {
  const hs   = _id('history-section');
  const body = _id('history-body');
  if (!hs) return;

  hs.classList.remove('hidden');
  if (body) body.innerHTML = `<div class="empty-state" style="padding:40px 0"><span class="empty-emoji spin-anim" style="display:inline-block">⏳</span><p>Cargando…</p></div>`;

  try {
    const res   = await apiFetch('/api/history');
    const scans = await res.json();
    if (body) body.innerHTML = renderHistoryView(scans);
  } catch (e) {
    if (body) body.innerHTML = `<div class="history-empty">Error al cargar historial: ${escHtml(e.message)}</div>`;
  }
}

function renderHistoryView(scans) {
  if (!scans || scans.length === 0) {
    return `<div class="history-empty">Sin escaneos guardados aún.<br>Ejecuta "Escanear Sistema" para registrar el primer análisis.</div>`;
  }

  const MODULE_ORDER = ['hardware','security','protection','startup','drivers','network',
    'connectivity','maintenance','updates','energy','privacy','services','processes'];

  const rows = scans.map(s => {
    const ts      = s.ts ? s.ts.replace('T', ' ') : '—';
    const score   = s.score ?? '—';
    const scoreColor = s.score >= 80 ? '#2ed573' : s.score >= 60 ? '#ffa502' : '#ff4757';
    const mods    = s.modules || {};
    const dots    = MODULE_ORDER.map(id => {
      const m  = mods[id];
      const st = m ? m.status : 'unknown';
      const lbl = m ? `${id}: ${m.summary || st}` : id;
      return `<span class="hist-dot ${st}" title="${escHtml(lbl)}"></span>`;
    }).join('');

    return `
      <tr class="hist-row">
        <td class="hist-ts">${escHtml(ts)}</td>
        <td class="hist-score" style="color:${scoreColor}">${score}</td>
        <td><div class="hist-dots">${dots}</div></td>
        <td style="display:flex;gap:6px;align-items:center">
          <button class="btn-hist-compare" onclick="showCompare(${jsAttr(s)})">Comparar</button>
          <button class="btn-hist-del" onclick="deleteHistoryScan(${s.id}, this)">Borrar</button>
        </td>
      </tr>`;
  }).join('');

  return `
    <div class="hist-table-wrap">
      <table class="hist-table">
        <thead><tr><th>Fecha</th><th>Score</th><th>Módulos</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

async function deleteHistoryScan(id, btn) {
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    await apiFetch(`/api/history/${id}`, { method: 'DELETE' });
    showHistoryView();
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = 'Borrar'; }
    alert('Error: ' + e.message);
  }
}

/* ── Comparar escaneos ────────────────────────────────────────────────────── */
function showCompare(historicScan) {
  const hasCurrent = Object.keys(scanResults).length > 0;
  if (!hasCurrent) {
    alert('Ejecuta primero "Escanear Sistema" para tener datos actuales con los que comparar.');
    return;
  }
  const body = _id('history-body');
  if (body) body.innerHTML = renderCompare(historicScan);
}

function renderCompare(hist) {
  const _STATUS_SCORE = { ok: 0, warning: 1, danger: 2 };
  const _STATUS_LABEL = { ok: '✓ ok', warning: '~ warning', danger: '✗ danger' };
  const _STATUS_COLOR = { ok: '#2ed573', warning: '#ffa502', danger: '#ff4757' };

  const moduleIds = Array.from(new Set([
    ...Object.keys(hist.modules || {}),
    ...Object.keys(scanResults).filter(id => scanResults[id] && scanResults[id].status),
  ]));

  const rows = moduleIds.map(id => {
    const hMod  = (hist.modules || {})[id];
    const cMod  = scanResults[id];
    if (!hMod && !cMod) return '';

    const hSt   = hMod ? hMod.status : null;
    const cSt   = cMod ? cMod.status : null;
    const hScore = hSt ? (_STATUS_SCORE[hSt] ?? 3) : 3;
    const cScore = cSt ? (_STATUS_SCORE[cSt] ?? 3) : 3;

    let change = '→', changeColor = 'var(--text-muted)';
    if (hSt && cSt) {
      if (cScore < hScore)      { change = '↑ Mejoró';    changeColor = '#2ed573'; }
      else if (cScore > hScore) { change = '↓ Empeoró';   changeColor = '#ff4757'; }
      else                      { change = '→ Sin cambio'; }
    } else if (!hSt && cSt) {
      change = '★ Nuevo'; changeColor = '#74b9ff';
    }

    const meta  = MODULE_META[id] || { label: id, emoji: '•' };
    const hCell = hSt ? `<span style="color:${_STATUS_COLOR[hSt]}">${_STATUS_LABEL[hSt]}</span>` : '<span style="color:var(--text-muted)">—</span>';
    const cCell = cSt ? `<span style="color:${_STATUS_COLOR[cSt]}">${_STATUS_LABEL[cSt]}</span>` : '<span style="color:var(--text-muted)">—</span>';

    return `
      <tr class="hist-row">
        <td style="white-space:nowrap">${meta.emoji} ${escHtml(meta.label)}</td>
        <td>${hCell}</td>
        <td>${cCell}</td>
        <td style="color:${changeColor};font-weight:600;white-space:nowrap">${change}</td>
      </tr>`;
  }).filter(Boolean).join('');

  const ts = hist.ts ? hist.ts.replace('T', ' ') : '—';
  const scoreColor = hist.score >= 80 ? '#2ed573' : hist.score >= 60 ? '#ffa502' : '#ff4757';

  return `
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px">
      <button class="module-back-btn" onclick="showHistoryView()">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
          <path d="M19 12H5"/><polyline points="12 19 5 12 12 5"/>
        </svg> Volver al historial
      </button>
      <span style="font-size:0.82rem;color:var(--text-soft)">
        Escaneo histórico del <strong>${escHtml(ts)}</strong>
        — score <strong style="color:${scoreColor}">${hist.score ?? '—'}</strong>
      </span>
    </div>
    <div class="hist-table-wrap">
      <table class="hist-table">
        <thead><tr><th>Módulo</th><th>Histórico</th><th>Actual</th><th>Cambio</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

/* ── Programas instalados ─────────────────────────────────────────────────── */
async function scanSoftware() {
  const btn  = document.getElementById('btn-software');
  const body = document.getElementById('body-software');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Cargando…`;
  }
  if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji spin-anim" style="display:inline-block">📦</span><p>Leyendo registro de Windows…</p></div>`;
  try {
    const data = await fetchModule('software');
    renderCard('software', data);
    scanResults['software'] = data;
  } catch (e) {
    if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji">⚠️</span><p>Error: ${escHtml(e.message)}</p></div>`;
  }
  if (btn) {
    btn.disabled = false;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> Analizar`;
  }
}

function renderSoftware(data) {
  if (!data.items || data.items.length === 0) {
    return `<div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:20px"><span class="empty-emoji">📭</span><p>No se encontraron programas.</p></div>`;
  }

  let filterHtml = `
    <div class="soft-filter-bar">
      <input type="text" class="soft-search" id="soft-search-input"
        placeholder="Filtrar programas…" oninput="filterSoftware(this.value)">
      <span class="soft-count" id="soft-count">${data.items.length} programas</span>
    </div>`;

  const rows = data.items.map((item, idx) => `
    <tr class="soft-row" data-name="${escHtml(item.name.toLowerCase())}">
      <td class="soft-name">${escHtml(item.name)}</td>
      <td class="soft-version">${escHtml(item.version)}</td>
      <td class="soft-pub">${escHtml(item.publisher)}</td>
      <td class="soft-date">${escHtml(item.date)}</td>
      <td class="soft-size">${item.size_mb > 0 ? item.size_mb + ' MB' : '—'}</td>
      <td><button class="btn-uninstall" onclick="uninstallSoftware(${jsAttr(item.name)}, this)">Desinstalar</button></td>
    </tr>`).join('');

  return `
    <div class="card-summary">${escHtml(data.summary)}</div>
    ${filterHtml}
    <div class="soft-table-wrap">
      <table class="soft-table" id="soft-table">
        <thead><tr><th>Nombre</th><th>Versión</th><th>Fabricante</th><th>Instalado</th><th>Tamaño</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function filterSoftware(q) {
  const rows  = document.querySelectorAll('#soft-table .soft-row');
  const lower = q.toLowerCase();
  let visible = 0;
  rows.forEach(r => {
    const match = r.dataset.name.includes(lower);
    r.style.display = match ? '' : 'none';
    if (match) visible++;
  });
  const cnt = document.getElementById('soft-count');
  if (cnt) cnt.textContent = `${visible} programas`;
}

async function uninstallSoftware(name, btn) {
  if (!confirm(`¿Desinstalar "${name}"?\nEsto ejecutará winget uninstall de forma silenciosa.`)) return;
  const conPunto = pedirPuntoDeRestauracion('desinstalar el programa');
  if (btn) { btn.disabled = true; btn.textContent = 'Desinstalando…'; }
  try {
    const res  = await apiFetch('/api/software/uninstall', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, restore_point: conPunto }),
    });
    const data = await res.json();
    alert((data.msg || (data.ok ? 'Desinstalado.' : 'No se pudo desinstalar.')) + avisoRestauracion(data));
    if (data.ok) scanSoftware();
    else if (btn) { btn.disabled = false; btn.textContent = 'Desinstalar'; }
  } catch (e) {
    alert('Error: ' + e.message);
    if (btn) { btn.disabled = false; btn.textContent = 'Desinstalar'; }
  }
}

/* ── Arranque — renderer con acciones ────────────────────────────────────── */
function renderStartup(data) {
  if (!data.items || data.items.length === 0) {
    return `<div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:20px"><span class="empty-emoji">✅</span><p>Sin entradas de arranque detectadas.</p></div>`;
  }

  const rows = data.items.map(item => {
    const icon   = statusIcon(item.status);
    const detail = item.detail ? `<span class="item-detail">${escHtml(item.detail)}</span>` : '';
    const args = `${jsAttr(item.fix_hive)},${jsAttr(item.fix_key)},${jsAttr(item.fix_name)}`;
    let disableBtn = '';
    if (item.fix_name && item.enabled === false) {
      disableBtn = `<button class="btn-quickfix" onclick="doEnableStartup(${args},this)">↺ Reactivar</button>`;
    } else if (item.fix_name && item.value !== 'Sistema') {
      disableBtn = `<button class="btn-quickfix" onclick="doDisableStartup(${args},this)">✕ Deshabilitar</button>`;
    }
    return `
      <div class="item ${escHtml(item.status)}">
        <div class="item-icon ${escHtml(item.status)}">${icon}</div>
        <div class="item-body">
          <span class="item-name">${escHtml(item.name)}</span>
          <span class="item-msg">${escHtml(item.message)}</span>
          ${detail}
          ${disableBtn}
        </div>
        <span class="item-value ${escHtml(item.status)}">${escHtml(item.value)}</span>
      </div>`;
  }).join('');

  return `<div class="card-summary">${escHtml(data.summary)}</div>${rows}`;
}

/* ── Quickfix handlers ───────────────────────────────────────────────────── */
async function doFixEnergyHigh(btn) {
  if (!confirm('¿Cambiar el plan de energía a Alto Rendimiento?')) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Aplicando…'; }
  try {
    const res  = await apiFetch('/api/quickfix/energy-high', { method: 'POST' });
    const data = await res.json();
    alert(data.msg);
    if (data.ok) _triggerModuleScan('energy');
    else if (btn) { btn.disabled = false; btn.textContent = '⚡ Aplicar Alto Rendimiento'; }
  } catch (e) {
    alert('Error: ' + e.message);
    if (btn) { btn.disabled = false; btn.textContent = '⚡ Aplicar Alto Rendimiento'; }
  }
}

async function doFixTelemetry(btn) {
  if (!confirm('¿Desactivar la telemetría de Windows?\nSe requiere reinicio para que el cambio tenga efecto.')) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Aplicando…'; }
  try {
    const res  = await apiFetch('/api/quickfix/telemetry-off', { method: 'POST' });
    const data = await res.json();
    alert(data.msg);
    if (data.ok) _triggerModuleScan('privacy');
    else if (btn) { btn.disabled = false; btn.textContent = '🔕 Desactivar telemetría'; }
  } catch (e) {
    alert('Error: ' + e.message);
    if (btn) { btn.disabled = false; btn.textContent = '🔕 Desactivar telemetría'; }
  }
}

/* ── DNS activo ──────────────────────────────────────────────────────────── */
function renderDns(data) {
  if (!data.items || data.items.length === 0) {
    return `<div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:20px"><span class="empty-emoji">🌐</span><p>Sin información DNS disponible.</p></div>`;
  }

  const rows = data.items.map(item => {
    const icon   = statusIcon(item.status);
    const detail = item.detail ? `<span class="item-detail">${escHtml(item.detail)}</span>` : '';
    let fixBtns  = '';
    if (item.fix_available && item.servers && item.servers.length > 0) {
      const iface = item.interface;
      fixBtns = `
        <div class="dns-fix-bar">
          <button class="btn-quickfix" onclick="doSetDns(${jsAttr(iface)},'1.1.1.1','1.0.0.1',this)">
            🔒 Cloudflare (1.1.1.1)
          </button>
          <button class="btn-quickfix" onclick="doSetDns(${jsAttr(iface)},'8.8.8.8','8.8.4.4',this)">
            🔍 Google (8.8.8.8)
          </button>
        </div>`;
    }
    return `
      <div class="item ${escHtml(item.status)}">
        <div class="item-icon ${escHtml(item.status)}">${icon}</div>
        <div class="item-body">
          <span class="item-name">${escHtml(item.name)}</span>
          <span class="item-msg">${escHtml(item.message)}</span>
          ${detail}
          ${fixBtns}
        </div>
        <span class="item-value ${escHtml(item.status)}">${escHtml(item.value)}</span>
      </div>`;
  }).join('');

  return `<div class="card-summary">${escHtml(data.summary)}</div>${rows}`;
}

async function doSetDns(iface, dns1, dns2, btn) {
  if (!confirm(`¿Cambiar el DNS de "${iface}" a ${dns1}?`)) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Aplicando…'; }
  try {
    const res  = await apiFetch('/api/dns/set', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ interface: iface, dns1, dns2 }),
    });
    const data = await res.json();
    alert(data.msg);
    if (data.ok) _triggerModuleScan('dns');
    else if (btn) { btn.disabled = false; btn.textContent = btn.textContent.replace('…', ''); }
  } catch (e) {
    alert('Error: ' + e.message);
    if (btn) { btn.disabled = false; }
  }
}

/* ── Reglas de firewall ──────────────────────────────────────────────────── */
async function scanFirewallRules() {
  const btn  = document.getElementById('btn-firewall-rules');
  const body = document.getElementById('body-firewall-rules');
  if (btn) { btn.disabled = true; btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Analizando…`; }
  if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji spin-anim" style="display:inline-block">🛡️</span><p>Obteniendo reglas del firewall…</p></div>`;
  try {
    const data = await fetchModule('firewall-rules');
    renderCard('firewall-rules', data);
    scanResults['firewall-rules'] = data;
    updateNavDot('firewall-rules', data.status);
  } catch (e) {
    if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji">⚠️</span><p>Error: ${escHtml(e.message)}</p></div>`;
  }
  if (btn) { btn.disabled = false; btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> Analizar`; }
}

function renderFirewallRules(data) {
  if (!data.items || data.items.length === 0) {
    return `<div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:20px"><span class="empty-emoji">✅</span><p>Sin reglas no estándar habilitadas.</p></div>`;
  }

  const rows = data.items.map(item => {
    const icon = statusIcon(item.status);
    const delBtn = `<button class="btn-kill" onclick="deleteFirewallRule(${jsAttr(item.rule_name)},this)">Eliminar</button>`;
    return `
      <tr class="proc-row">
        <td class="proc-icon">${icon}</td>
        <td class="proc-name" style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(item.name)}</td>
        <td class="proc-stats">${escHtml(item.message)}</td>
        <td>${delBtn}</td>
      </tr>`;
  }).join('');

  return `
    <div class="card-summary">${escHtml(data.summary)}</div>
    <div class="proc-table-wrap">
      <table class="proc-table">
        <thead><tr><th></th><th>Regla</th><th>Detalles</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

async function deleteFirewallRule(name, btn) {
  if (!confirm(`¿Eliminar la regla de firewall "${name}"?`)) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Eliminando…'; }
  try {
    const res  = await apiFetch('/api/firewall-rules/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    const data = await res.json();
    alert(data.msg);
    if (data.ok) scanFirewallRules();
    else if (btn) { btn.disabled = false; btn.textContent = 'Eliminar'; }
  } catch (e) {
    alert('Error: ' + e.message);
    if (btn) { btn.disabled = false; btn.textContent = 'Eliminar'; }
  }
}
