'use strict';
/* Puntuación, certificados, informe, WiFi, conexiones e inventario. */

/* ── Puntuación global del PC (A) ─────────────────────────────────────────── */
function calculateScore() {
  const SECURITY_MODULES = new Set(['security', 'protection']);
  const STATUS_PTS = { ok: 100, warning: 60, danger: 10 };

  const entries = Object.entries(scanResults).filter(([, v]) => v && v.status);
  if (entries.length < 3) {
    // Ocultar widget si hay pocos datos
    const w = document.getElementById('score-widget');
    if (w) w.style.display = 'none';
    return;
  }

  let totalWeight = 0;
  let weightedSum = 0;
  for (const [id, result] of entries) {
    const pts    = STATUS_PTS[result.status] ?? 60;
    const weight = SECURITY_MODULES.has(id) ? 1.5 : 1;
    weightedSum += pts * weight;
    totalWeight += weight;
  }

  const score = Math.round(weightedSum / totalWeight);

  // Color según score
  let color, label;
  if (score >= 80)      { color = '#00b894'; label = 'Bueno'; }
  else if (score >= 60) { color = '#fdcb6e'; label = 'Aceptable'; }
  else                  { color = '#d63031'; label = 'Crítico'; }

  const barPct = score + '%';
  const moduleCount = entries.length;

  // Si el overview está activo, refrescar para mostrar el widget
  if (activeView === 'overview') {
    renderOverview();
    // El widget se inserta mediante _injectScoreWidget después del render
  }
  _injectScoreWidget(score, color, label, barPct, moduleCount);
}

function _injectScoreWidget(score, color, label, barPct, moduleCount) {
  const area = document.getElementById('content-area');
  if (!area) return;

  // Crear o actualizar el widget
  let widget = document.getElementById('score-widget');
  if (!widget) {
    widget = document.createElement('div');
    widget.id = 'score-widget';
    widget.className = 'score-widget';
    // Insertar antes del overview-grid si existe, si no al inicio
    const grid = area.querySelector('.overview-grid');
    if (grid) {
      area.insertBefore(widget, grid);
    } else {
      area.prepend(widget);
    }
  }

  widget.style.display = '';
  widget.innerHTML = `
    <div class="score-widget-inner">
      <div class="score-ring" style="--score-color:${color}">
        <span class="score-number" style="color:${color}">${score}</span>
        <span class="score-label-sm">/ 100</span>
      </div>
      <div class="score-details">
        <div class="score-title">Puntuación del sistema</div>
        <div class="score-bar-track">
          <div class="score-bar-fill" style="width:${barPct};background:${color}"></div>
        </div>
        <div class="score-meta">
          <span class="score-verdict" style="color:${color}">${label}</span>
          <span class="score-modules">Basado en ${moduleCount} módulo${moduleCount !== 1 ? 's' : ''} analizados</span>
        </div>
      </div>
    </div>`;
}

/* ── Certificados del sistema ────────────────────────────────────────────── */
function renderCerts(data) {
  const total = data.total ? ` (${data.total} analizados)` : '';
  if (!data.items || data.items.length === 0) {
    return `<div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:20px">
        <span class="empty-emoji">✅</span><p>Todos los certificados están vigentes${total}.</p>
      </div>`;
  }
  const rows = data.items.map((item, idx) => {
    const expColor = item.status === 'danger' ? 'var(--danger)' : 'var(--warning)';
    const deleteBtn = item.can_delete
      ? `<button class="btn-cert-delete" id="certdel-${idx}"
           data-store-path="${escHtml(item.store_path)}"
           data-thumbprint="${escHtml(item.thumbprint)}"
           onclick="doDeleteCert(this.dataset.storePath,this.dataset.thumbprint,${idx})"
           title="Eliminar certificado caducado">
           <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12">
             <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/>
             <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
           </svg> Eliminar
         </button>` : '';
    return `<div class="cert-row ${item.status}" id="cert-row-${idx}">
      <div class="cert-row-left">
        <span class="cert-status-dot" style="background:${expColor}"></span>
        <div class="cert-info">
          <div class="cert-name">${escHtml(item.name)}</div>
          <div class="cert-detail">${escHtml(item.detail)}</div>
          <div class="cert-store-path"><code>${escHtml(item.store_path || item.store || '')}</code></div>
        </div>
      </div>
      <div class="cert-row-right">
        <span class="cert-expires" style="color:${expColor}">${escHtml(item.message)}</span>
        <span class="cert-date">${escHtml(item.expires || '')}</span>
        ${deleteBtn}
      </div>
    </div>`;
  }).join('');
  return `<div class="card-summary">${escHtml(data.summary)}</div>
    <div class="cert-list">${rows}</div>`;
}

async function doDeleteCert(storePath, thumbprint, idx) {
  if (!confirm('¿Eliminar este certificado caducado?\n\nEsta acción es irreversible y requiere permisos de administrador.')) return;
  const conPunto = pedirPuntoDeRestauracion('eliminar el certificado');
  const btn = document.getElementById(`certdel-${idx}`);
  if (btn) { btn.disabled = true; btn.textContent = 'Eliminando…'; }
  try {
    const res  = await apiFetch('/api/cert/delete', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({store_path: storePath, thumbprint, restore_point: conPunto}) });
    const data = await res.json();
    if (data.success && data.restore) alert(data.message + avisoRestauracion(data));
    if (data.success) {
      const row = document.getElementById(`cert-row-${idx}`);
      if (row) row.style.opacity = '0.35';
      if (btn) { btn.textContent = '✓ Eliminado'; btn.style.color = 'var(--success)'; }
    } else {
      if (btn) { btn.disabled = false; btn.textContent = '✗ Error'; btn.title = data.message; }
      alert('No se pudo eliminar:\n\n' + data.message + avisoRestauracion(data));
    }
  } catch(e) {
    if (btn) { btn.disabled = false; btn.textContent = '✗ Error'; }
  }
}

async function scanCerts() {
  const btn  = document.getElementById('btn-certs');
  const body = document.getElementById('body-certs');
  if (btn) { btn.disabled = true; btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Analizando…`; }
  if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji spin-anim" style="display:inline-block">🏅</span><p>Revisando certificados…</p></div>`;
  try {
    const data = await fetchModule('certs');
    renderCard('certs', data);
    scanResults['certs'] = data;
    updateNavDot('certs', data.status);
  } catch(e) {
    if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji">⚠️</span><p>Error: ${escHtml(e.message)}</p></div>`;
  }
  if (btn) { btn.disabled = false; btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/></svg> Analizar`; }
}

/* ── Exportar informe HTML ────────────────────────────────────────────────── */
function exportReport() {
  const results = (typeof scanResults !== 'undefined' ? scanResults : {});
  if (!Object.keys(results).length) {
    alert('Primero ejecuta "Escanear Sistema" para tener datos que exportar.'); return;
  }

  const STATUS_LABEL = { ok: '✅ OK', warning: '⚠️ Aviso', danger: '🔴 Crítico' };
  const date = new Date().toLocaleString('es-ES');

  const sections = Object.entries(results).map(([id, data]) => {
    if (!data || !data.title) return '';
    const itemRows = (data.items || []).map(item => `
      <tr class="s-${item.status}">
        <td>${escHtml(item.name)}</td>
        <td>${STATUS_LABEL[item.status] || item.status}</td>
        <td>${escHtml(item.message)}</td>
        <td>${escHtml(item.value)}</td>
        <td>${escHtml(item.detail)}</td>
      </tr>`).join('');
    const table = itemRows ? `<table><thead><tr><th>Elemento</th><th>Estado</th><th>Mensaje</th><th>Valor</th><th>Detalle</th></tr></thead><tbody>${itemRows}</tbody></table>` : '';
    return `<section>
      <h2><span class="badge-${data.status}">${STATUS_LABEL[data.status] || ''}</span> ${data.title}</h2>
      <p class="summary">${data.summary || ''}</p>
      ${table}
    </section>`;
  }).join('');

  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>PC Guardian — Informe ${date}</title>
<style>
  body{font-family:Segoe UI,sans-serif;background:#0f1117;color:#e0e0e0;margin:0;padding:24px}
  h1{color:#4f8ef7;margin-bottom:4px}
  .meta{color:#888;font-size:13px;margin-bottom:32px}
  section{background:#1a1d27;border:1px solid #2a2d3a;border-radius:10px;padding:20px;margin-bottom:16px}
  h2{margin:0 0 8px;font-size:16px;display:flex;align-items:center;gap:10px}
  .summary{color:#aaa;font-size:13px;margin:0 0 14px}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th{text-align:left;padding:6px 10px;background:#0f1117;color:#888;border-bottom:1px solid #2a2d3a}
  td{padding:6px 10px;border-bottom:1px solid #1e2130}
  tr.s-danger td{color:#ff6b7a} tr.s-warning td{color:#ffa94d} tr.s-ok td{color:#69db7c}
  .badge-ok{color:#69db7c} .badge-warning{color:#ffa94d} .badge-danger{color:#ff6b7a}
  footer{text-align:center;color:#555;font-size:12px;margin-top:32px}
</style></head><body>
<h1>PC Guardian — Informe de diagnóstico</h1>
<p class="meta">Generado el ${date} · © 2026 David Castillo</p>
${sections}
<footer>PC Guardian · Informe generado automáticamente</footer>
</body></html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `PCGuardian_${new Date().toISOString().slice(0,10)}.html`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ── Analizador WiFi ─────────────────────────────────────────────────────── */
function _signalBars(pct) {
  const bars = 4;
  const filled = Math.round((pct / 100) * bars);
  const color  = pct >= 70 ? 'var(--success)' : pct >= 40 ? 'var(--warning)' : 'var(--danger)';
  let svg = `<svg viewBox="0 0 20 14" width="20" height="14" style="vertical-align:middle">`;
  for (let i = 0; i < bars; i++) {
    const h = 3 + i * 3;
    const y = 14 - h;
    const c = i < filled ? color : 'rgba(255,255,255,0.15)';
    svg += `<rect x="${i * 5}" y="${y}" width="4" height="${h}" rx="1" fill="${c}"/>`;
  }
  return svg + '</svg>';
}

function renderWifi(data) {
  if (!data.networks || data.networks.length === 0) {
    return `
      <div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:20px">
        <span class="empty-emoji">📶</span>
        <p>${escHtml(data.summary)}</p>
      </div>`;
  }

  // — Red conectada —
  const conn = data.connected || {};
  let connBlock = '';
  if (conn.ssid) {
    const sig = conn.signal || 0;
    const sigColor = sig >= 70 ? 'var(--success)' : sig >= 40 ? 'var(--warning)' : 'var(--danger)';
    connBlock = `
      <div class="wifi-connected-card">
        <div class="wifi-conn-header">
          <span class="wifi-conn-dot" style="background:${sigColor}"></span>
          <span class="wifi-conn-ssid">${escHtml(conn.ssid)}</span>
          <span class="wifi-conn-signal" style="color:${sigColor}">${_signalBars(sig)} ${sig}%</span>
        </div>
        <div class="wifi-conn-meta">
          ${conn.channel  ? `<span class="wifi-meta-pill">Canal ${escHtml(String(conn.channel))}</span>` : ''}
          ${conn.radio_type ? `<span class="wifi-meta-pill">${escHtml(conn.radio_type)}</span>` : ''}
          ${conn.auth     ? `<span class="wifi-meta-pill">${escHtml(conn.auth)}</span>` : ''}
          ${conn.rx_mbps  ? `<span class="wifi-meta-pill">↓ ${escHtml(conn.rx_mbps)} Mbps</span>` : ''}
          ${conn.tx_mbps  ? `<span class="wifi-meta-pill">↑ ${escHtml(conn.tx_mbps)} Mbps</span>` : ''}
          ${conn.adapter  ? `<span class="wifi-meta-pill wifi-adapter">${escHtml(conn.adapter)}</span>` : ''}
        </div>
      </div>`;
  }

  // — Diagnóstico —
  const diagBlock = (data.items && data.items.length)
    ? `<div class="wifi-diag">${data.items.map(i => itemHTML(i)).join('')}</div>`
    : '';

  // — Tabla de redes —
  const chCount = data.channel_count || {};
  const myBssid = (conn.bssid || '').toLowerCase();
  const rows = data.networks.map(net => {
    const isMe = net.bssid.toLowerCase() === myBssid;
    const sig  = net.signal;
    const sigColor = sig >= 70 ? 'var(--success)' : sig >= 40 ? 'var(--warning)' : 'var(--danger)';
    const chCnt = chCount[net.channel] || 1;
    const chClass = chCnt > 3 ? 'wifi-ch-busy' : chCnt > 1 ? 'wifi-ch-moderate' : 'wifi-ch-free';
    const openNet = ['open','abierta','abierto',''].includes((net.auth || '').toLowerCase());
    const lockIcon = openNet
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="var(--warning)" stroke-width="2" width="12" height="12" title="Red abierta"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2" width="12" height="12"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;
    return `
      <tr class="${isMe ? 'wifi-row-me' : ''}">
        <td class="wifi-td-ssid">${isMe ? '▶ ' : ''}${escHtml(net.ssid || '(oculta)')}</td>
        <td class="wifi-td-sig" style="color:${sigColor}">${_signalBars(sig)} ${sig}%</td>
        <td class="wifi-td-ch"><span class="wifi-ch-badge ${chClass}">CH ${net.channel || '?'}</span></td>
        <td class="wifi-td-band">${escHtml(net.band || '—')}</td>
        <td class="wifi-td-radio">${escHtml(net.radio || '—')}</td>
        <td class="wifi-td-lock" title="${openNet ? 'Red abierta' : escHtml(net.auth)}">${lockIcon}</td>
      </tr>`;
  }).join('');

  const table = `
    <div class="wifi-table-wrap">
      <table class="wifi-table">
        <thead>
          <tr>
            <th>Red (SSID)</th><th>Señal</th><th>Canal</th>
            <th>Banda</th><th>Protocolo</th><th>Seguridad</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;

  return `
    <div class="card-summary">${escHtml(data.summary)}</div>
    ${connBlock}
    ${diagBlock}
    <h4 class="wifi-section-title">Redes detectadas (${data.networks.length})</h4>
    ${table}`;
}

async function scanWifi() {
  const btn  = document.getElementById('btn-wifi');
  const body = document.getElementById('body-wifi');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Escaneando…`;
  }
  if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji spin-anim" style="display:inline-block">📶</span><p>Escaneando redes WiFi cercanas…</p></div>`;

  try {
    const data = await fetchModule('wifi');
    renderCard('wifi', data);
    scanResults['wifi'] = data;
    updateNavDot('wifi', data.status);
  } catch (e) {
    if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji">⚠️</span><p>Error al escanear WiFi: ${escHtml(e.message)}</p></div>`;
  }

  if (btn) {
    btn.disabled = false;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
      <path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/>
      <path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/>
    </svg> Analizar`;
  }
}

/* ── Conexiones TCP salientes ────────────────────────────────────────────── */
async function scanConnections() {
  const btn  = document.getElementById('btn-connections');
  const body = document.getElementById('body-connections');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Analizando…`;
  }
  if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji spin-anim" style="display:inline-block">🔌</span><p>Resolviendo conexiones activas…</p></div>`;

  try {
    const data = await fetchModule('connections');
    renderCard('connections', data);
    scanResults['connections'] = data;
    updateNavDot('connections', data.status);
  } catch (e) {
    if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji">⚠️</span><p>Error: ${escHtml(e.message)}</p></div>`;
  }

  if (btn) {
    btn.disabled = false;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> Analizar`;
  }
}

function renderConnections(data) {
  if (!data.items || data.items.length === 0) {
    return `<div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:20px">
        <span class="empty-emoji">✅</span>
        <p>Sin conexiones TCP externas activas en este momento.</p>
      </div>`;
  }

  const rows = data.items.map(item => {
    const icon  = statusIcon(item.status);
    const badge = `<span class="conn-port-badge ${item.status}">${escHtml(item.value)}</span>`;
    return `
      <tr class="conn-row conn-${item.status}">
        <td class="conn-icon">${icon}</td>
        <td class="conn-proc">${escHtml(item.name)}</td>
        <td class="conn-dest">${escHtml(item.message)}</td>
        <td class="conn-port">${badge}</td>
      </tr>
      ${item.detail ? `<tr class="conn-detail-row"><td colspan="4"><span class="conn-detail">${escHtml(item.detail)}</span></td></tr>` : ''}`;
  }).join('');

  return `
    <div class="card-summary">${escHtml(data.summary)}</div>
    <div class="conn-table-wrap">
      <table class="conn-table">
        <thead>
          <tr>
            <th></th>
            <th>Proceso</th>
            <th>Destino</th>
            <th>Puerto</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

/* ── Renderer de Actualizaciones Windows ─────────────────────────────────── */
function renderWupdates(data) {
  const SEVERITY_LABEL = { danger: 'Crítica / Importante', warning: 'Moderada', ok: 'Baja' };
  const SEVERITY_COLOR = { danger: '#e74c3c', warning: '#f39c12', ok: '#2ecc71' };

  if (!data.items || data.items.length === 0) {
    return `
      <div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:20px">
        <span class="empty-emoji">✅</span>
        <p>Windows está completamente actualizado.</p>
      </div>`;
  }

  const rows = data.items.map((item, idx) => {
    const color = SEVERITY_COLOR[item.status] || SEVERITY_COLOR.ok;
    const sevLabel = SEVERITY_LABEL[item.status] || 'Baja';

    const kbLinks = (item.kb_numbers || []).map(kb =>
      `<a href="https://support.microsoft.com/kb/${escHtml(kb)}" target="_blank" rel="noopener"
          class="kb-link" title="Ver detalles en soporte de Microsoft">KB${escHtml(kb)}</a>`
    ).join(' ');

    const descBlock = item.detail
      ? `<div class="wupdate-desc">${escHtml(item.detail)}</div>`
      : '';

    const hasId = !!item.update_id;
    const btnHtml = hasId
      ? `<button class="btn-wupdate" id="wupdbtn-${idx}"
              onclick="doWindowsUpdate(${jsAttr(item.update_id)}, ${idx})">
           Aplicar actualización
         </button>`
      : `<button class="btn-wupdate" disabled title="Sin ID de actualización disponible">
           Aplicar actualización
         </button>`;

    return `
      <div class="wupdate-row" id="wupdate-row-${idx}">
        <div class="wupdate-header">
          <span class="wupdate-severity-dot" style="background:${color}" title="${sevLabel}"></span>
          <span class="wupdate-title">${escHtml(item.name)}</span>
          <span class="wupdate-size">${escHtml(item.value)}</span>
        </div>
        <div class="wupdate-meta">
          <span class="wupdate-severity-badge" style="color:${color}">${sevLabel}</span>
          ${kbLinks ? `<span class="wupdate-kb">${kbLinks}</span>` : ''}
        </div>
        ${descBlock}
        <div class="wupdate-actions">${btnHtml}</div>
      </div>`;
  }).join('');

  return `
    <div class="card-summary">${escHtml(data.summary)}</div>
    <div class="wupdates-list">${rows}</div>`;
}

async function doWindowsUpdate(updateId, idx) {
  const btn = document.getElementById(`wupdbtn-${idx}`);
  if (!btn) return;

  if (!confirm('¿Instalar esta actualización de Windows ahora?\n\nEl proceso puede tardar varios minutos. Es posible que se requiera reiniciar el equipo al finalizar.')) return;

  const conPunto = pedirPuntoDeRestauracion('instalar la actualización');

  btn.disabled = true;
  btn.className = 'btn-wupdate updating';
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="13" height="13" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Instalando…`;

  try {
    const res = await apiFetch(`/api/wupdate/apply/${encodeURIComponent(updateId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restore_point: conPunto }),
    });
    const data = await res.json();
    if (data.success && data.restore) alert(data.message + avisoRestauracion(data));

    if (data.success) {
      btn.className = 'btn-wupdate done';
      btn.textContent = '✓ Instalada';
      const row = document.getElementById(`wupdate-row-${idx}`);
      if (row) row.style.opacity = '0.5';
      if (data.reboot_required) {
        const row2 = document.getElementById(`wupdate-row-${idx}`);
        if (row2) {
          const notice = document.createElement('div');
          notice.className = 'wupdate-reboot-notice';
          notice.textContent = '⚠️ Reinicia el equipo para completar la instalación.';
          row2.appendChild(notice);
        }
      }
    } else {
      btn.className = 'btn-wupdate error';
      btn.textContent = '✗ Error';
      btn.disabled = false;
      btn.title = data.message || 'Error desconocido';
      alert('No se pudo instalar la actualización:\n\n' + (data.message || 'Error desconocido') + avisoRestauracion(data));
    }
  } catch (e) {
    btn.className = 'btn-wupdate error';
    btn.textContent = '✗ Sin conexión';
    btn.disabled = false;
  }
}

/* ── Actualizaciones Windows bajo demanda (C) ─────────────────────────────── */
async function checkWindowsUpdates() {
  const btn = document.getElementById('btn-wupdates');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Consultando Windows Update…`;
  }

  const body  = document.getElementById('body-wupdates');
  if (body) {
    body.innerHTML = `
      <div class="empty-state">
        <span class="empty-emoji spin-anim" style="display:inline-block">🔄</span>
        <p>Consultando Windows Update… Esto puede tardar hasta 60 segundos.</p>
      </div>`;
  }

  try {
    const data = await fetchModule('wupdates');
    renderCard('wupdates', data);
    scanResults['wupdates'] = data;
    updateNavDot('wupdates', data.status);
  } catch (e) {
    console.warn('checkWindowsUpdates error:', e);
    if (body) {
      body.innerHTML = `
        <div class="empty-state">
          <span class="empty-emoji">⚠️</span>
          <p>No se pudo consultar Windows Update: ${escHtml(e.message)}</p>
        </div>`;
    }
  }

  if (btn) {
    btn.disabled = false;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
      <polyline points="23 4 23 10 17 10"/>
      <polyline points="1 20 1 14 7 14"/>
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
    </svg> Comprobar`;
  }
}

/* ── Renderer de inventario de hardware (B) ──────────────────────────────── */
function renderInventory(data) {
  if (!data || !data.sections) {
    return `<div class="card-summary">${escHtml(data && data.summary ? data.summary : '')}</div>
      <div class="empty-state"><span class="empty-emoji">🖥️</span><p>Sin datos de inventario.</p></div>`;
  }

  const SECTION_LABELS = {
    system:      { label: 'Equipo', emoji: '🏢' },
    cpu:         { label: 'Procesador (CPU)', emoji: '🔲' },
    gpu:         { label: 'Tarjeta gráfica (GPU)', emoji: '🎮' },
    ram:         { label: 'Memoria RAM', emoji: '💾' },
    motherboard: { label: 'Placa base', emoji: '🔧' },
    bios:        { label: 'BIOS / UEFI', emoji: '⚡' },
  };

  const ORDER = ['system', 'cpu', 'gpu', 'ram', 'motherboard', 'bios'];

  function renderKV(obj) {
    if (!obj || typeof obj !== 'object') return '';
    return `<table class="inv-table">
      ${Object.entries(obj).map(([k, v]) =>
        `<tr><td class="inv-key">${escHtml(k)}</td><td class="inv-val">${escHtml(String(v))}</td></tr>`
      ).join('')}
    </table>`;
  }

  function renderSection(key) {
    const meta = SECTION_LABELS[key] || { label: key, emoji: '•' };
    const val  = data.sections[key];
    if (!val || (Array.isArray(val) && val.length === 0)) return '';

    let inner = '';
    if (Array.isArray(val)) {
      inner = val.map((item, idx) =>
        `<div class="inv-subitem">
          <div class="inv-subitem-label">${escHtml(meta.label)} #${idx + 1}</div>
          ${renderKV(item)}
        </div>`
      ).join('');
    } else {
      inner = renderKV(val);
    }

    return `
      <div class="inventory-section">
        <button class="inv-section-title" onclick="this.closest('.inventory-section').classList.toggle('collapsed')">
          <span>${meta.emoji} ${escHtml(meta.label)}</span>
          <svg class="inv-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
            <polyline points="6 9 12 15 18 9"/>
          </svg>
        </button>
        <div class="inv-section-body">${inner}</div>
      </div>`;
  }

  const sections = ORDER.map(renderSection).filter(Boolean).join('');

  return `<div class="card-summary">${escHtml(data.summary || '')}</div>${sections}`;
}
