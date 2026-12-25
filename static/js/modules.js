'use strict';
/* Controladores, conectividad, privacidad y energía. */

/* ── Renderer de Controladores ───────────────────────────────────────────── */
function renderDrivers(data) {
  if (!data.items || data.items.length === 0) {
    return `
      <div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:20px">
        <span class="empty-emoji">✅</span>
        <p>Todos los controladores están firmados y con versión registrada.</p>
      </div>`;
  }

  const rows = data.items.map((item, idx) => {
    const hasDevice = !!item.device_id;
    const statusColor = item.status === 'danger' ? '#e74c3c' : item.status === 'warning' ? '#f39c12' : '#2ecc71';

    const categoryBadge = item.devmgr_category
      ? `<span class="drv-category-badge" title="Ubicación en Administrador de dispositivos">${escHtml(item.devmgr_category)}</span>`
      : '';
    const classBadge = item.class_label
      ? `<span class="drv-class-label">${escHtml(item.class_label)}</span>`
      : '';

    const actionBtns = hasDevice ? `
      <button class="btn-drv btn-drv-update" id="drvupd-${idx}"
              onclick="doDriverUpdate(${jsAttr(item.device_id)}, ${idx})">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12">
          <path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/>
          <path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/>
        </svg>
        Actualizar
      </button>
      <button class="btn-drv btn-drv-uninstall" id="drvunin-${idx}"
              onclick="doDriverUninstall(${jsAttr(item.device_id)}, ${jsAttr(item.name || '')}, ${idx})">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12">
          <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/>
          <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
        </svg>
        Desinstalar
      </button>` : '';

    return `
      <div class="drv-row" id="drv-row-${idx}">
        <div class="drv-header">
          <span class="drv-dot" style="background:${statusColor}"></span>
          <span class="drv-name">${escHtml(item.name)}</span>
          <span class="drv-value ${item.status}">${escHtml(item.value)}</span>
        </div>
        <div class="drv-meta">
          ${classBadge}
          ${categoryBadge}
        </div>
        <div class="drv-msg">${escHtml(item.message)}</div>
        ${item.detail ? `<div class="drv-detail">${escHtml(item.detail)}</div>` : ''}
        ${actionBtns ? `<div class="drv-actions">${actionBtns}</div>` : ''}
      </div>`;
  }).join('');

  return `
    <div class="card-summary">${escHtml(data.summary)}</div>
    <div class="drv-list">${rows}</div>`;
}

async function doDriverUpdate(deviceId, idx) {
  const btn = document.getElementById(`drvupd-${idx}`);
  if (!btn) return;
  btn.disabled = true;
  btn.className = 'btn-drv btn-drv-update updating';
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="12" height="12" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Buscando…`;

  try {
    const res = await apiFetch('/api/driver/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_id: deviceId }),
    });
    const data = await res.json();
    if (data.success) {
      btn.className = 'btn-drv btn-drv-update done';
      btn.textContent = '✓ Buscado';
      btn.title = data.message;
    } else {
      btn.className = 'btn-drv btn-drv-update error';
      btn.textContent = '✗ Error';
      btn.disabled = false;
      alert('No se pudo actualizar el controlador:\n\n' + (data.message || 'Error desconocido'));
    }
  } catch (e) {
    btn.className = 'btn-drv btn-drv-update error';
    btn.textContent = '✗ Error';
    btn.disabled = false;
  }
}

async function doDriverUninstall(deviceId, deviceName, idx) {
  if (!confirm(`¿Desinstalar el dispositivo "${deviceName}"?\n\nEl controlador se eliminará del árbol de dispositivos. Si Windows lo redetecta al reiniciar, puede volver a instalarse automáticamente.\n\nEsta acción requiere permisos de administrador.`)) return;

  const conPunto = pedirPuntoDeRestauracion('desinstalar el controlador');

  const btn = document.getElementById(`drvunin-${idx}`);
  if (!btn) return;
  btn.disabled = true;
  btn.className = 'btn-drv btn-drv-uninstall updating';
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="12" height="12" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Desinstalando…`;

  try {
    const res = await apiFetch('/api/driver/uninstall', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_id: deviceId, restore_point: conPunto }),
    });
    const data = await res.json();
    if (data.success) {
      btn.className = 'btn-drv btn-drv-uninstall done';
      btn.textContent = '✓ Desinstalado';
      const row = document.getElementById(`drv-row-${idx}`);
      if (row) row.style.opacity = '0.4';
      alert(data.message);
    } else {
      btn.className = 'btn-drv btn-drv-uninstall error';
      btn.textContent = '✗ Error';
      btn.disabled = false;
      alert('No se pudo desinstalar:\n\n' + (data.message || 'Error desconocido'));
    }
  } catch (e) {
    btn.className = 'btn-drv btn-drv-uninstall error';
    btn.textContent = '✗ Error';
    btn.disabled = false;
  }
}

function renderUpdates(data, body, badge) {
  const card = document.getElementById('card-updates');
  card.className = `card card-wide ${data.status}-card`;
  badge.innerHTML = badgeHTML(data.status, data.issue_count);

  if (!data.winget_available) {
    body.innerHTML = `
      <div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:20px">
        <span class="empty-emoji">ℹ️</span>
        <p>winget no está disponible. Actualiza Windows o instala el <strong>Instalador de aplicaciones</strong> desde la Microsoft Store.</p>
      </div>`;
    return;
  }

  if (data.items.length === 0) {
    body.innerHTML = `
      <div class="card-summary">${escHtml(data.summary)}</div>
      <div class="empty-state" style="padding-top:20px">
        <span class="empty-emoji">✅</span><p>Todo actualizado. ¡Bien hecho!</p>
      </div>`;
    return;
  }

  const rows = data.items.map((item, idx) => `
    <div class="item-update-row" id="update-row-${idx}">
      <div class="item warning" style="border-left:3px solid rgba(255,165,2,0.5); flex:1">
        <div class="item-icon warning">↑</div>
        <div class="item-body">
          <div class="item-name">${escHtml(item.name)}</div>
          <div class="item-msg">${escHtml(item.message)}</div>
          <div class="item-detail">${escHtml(item.detail)}</div>
        </div>
        <span class="item-value warning">${escHtml(item.value)}</span>
      </div>
      <button class="btn-update" id="updbtn-${idx}"
              onclick="doUpdate(${jsAttr(item.package_id || '')}, ${idx})">
        Actualizar
      </button>
    </div>
    <div class="update-error-msg" id="update-err-${idx}" style="display:none"></div>
  `).join('');

  // Guardar la lista de package_ids para "Actualizar todo"
  window._updateAllIds = data.items.map(i => i.package_id);

  body.innerHTML = `
    <div class="card-summary">${escHtml(data.summary)}</div>
    <div class="updates-toolbar">
      <button class="btn-update-all" id="btn-update-all" onclick="doUpdateAll()">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
          <path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/>
          <path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/>
        </svg>
        Actualizar todo (${data.items.length})
      </button>
    </div>
    <div class="updates-grid">${rows}</div>`;
}

async function doUpdate(packageId, idx) {
  const btn    = document.getElementById(`updbtn-${idx}`);
  const errDiv = document.getElementById(`update-err-${idx}`);
  if (!btn) return;

  btn.disabled = true;
  btn.className = 'btn-update updating';
  btn.textContent = 'Actualizando…';
  if (errDiv) errDiv.style.display = 'none';

  try {
    const res  = await apiFetch(`/api/update/${encodeURIComponent(packageId)}`, { method: 'POST' });
    const data = await res.json();

    if (data.success) {
      btn.className = 'btn-update done';
      btn.textContent = '✓ Actualizado';
      const row = document.getElementById(`update-row-${idx}`);
      if (row) row.style.opacity = '0.5';
      return true;
    } else {
      btn.className = 'btn-update error';
      btn.textContent = '✗ Error';
      btn.disabled = false;
      if (errDiv) {
        errDiv.textContent = data.message || 'Error desconocido';
        errDiv.style.display = 'block';
      }
      return false;
    }
  } catch (e) {
    btn.className = 'btn-update error';
    btn.textContent = '✗ Sin conexión';
    btn.disabled = false;
    if (errDiv) {
      errDiv.textContent = 'No se pudo conectar con el servidor.';
      errDiv.style.display = 'block';
    }
    return false;
  }
}

async function doUpdateAll() {
  const btn = document.getElementById('btn-update-all');
  const ids = window._updateAllIds || [];
  if (!ids.length || !btn) return;

  btn.disabled = true;
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Actualizando…`;

  let ok = 0, fail = 0;
  for (let idx = 0; idx < ids.length; idx++) {
    const rowBtn = document.getElementById(`updbtn-${idx}`);
    // Saltar los que ya están actualizados o en error previo
    if (rowBtn && rowBtn.classList.contains('done')) { ok++; continue; }
    const success = await doUpdate(ids[idx], idx);
    if (success) ok++; else fail++;
  }

  btn.disabled = false;
  if (fail === 0) {
    btn.innerHTML = `✓ Todo actualizado (${ok})`;
    btn.className = 'btn-update-all done';
  } else {
    btn.innerHTML = `✓ ${ok} actualizados · ✗ ${fail} con error`;
    btn.className = 'btn-update-all partial';
  }
}

/* ── Conectividad — test de velocidad ────────────────────────────────────── */
async function runSpeedtest() {
  const btn  = document.getElementById('btn-speedtest');
  const body = document.getElementById('body-connectivity');

  btn.disabled = true;
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Midiendo…`;

  // Añadir fila de estado al cuerpo existente
  let stRow = document.getElementById('speedtest-row');
  if (!stRow) {
    stRow = document.createElement('div');
    stRow.id = 'speedtest-row';
    stRow.className = 'item warning';
    stRow.innerHTML = `
      <div class="item-icon warning">↓</div>
      <div class="item-body">
        <span class="item-name">Test de velocidad</span>
        <span class="item-msg" id="speedtest-msg">Descargando ~10 MB desde servidor de prueba…</span>
      </div>
      <span class="item-value warning" id="speedtest-val">…</span>`;
    body.appendChild(stRow);
  }

  try {
    const res  = await apiFetch('/api/connectivity/speedtest');
    const data = await res.json();

    if (!data.success) {
      stRow.className = 'item danger';
      stRow.querySelector('.item-icon').className = 'item-icon danger';
      stRow.querySelector('#speedtest-val').textContent = '—';
      stRow.querySelector('#speedtest-val').className   = 'item-value danger';
      const detail = data.error_detail ? `\n\nDetalle: ${data.error_detail}` : '';
      stRow.querySelector('#speedtest-msg').textContent = `${data.error}${detail}`;
      stRow.querySelector('#speedtest-msg').style.whiteSpace = 'pre-wrap';
    } else {
      const s = data.speed_status;
      stRow.className = `item ${s}`;
      stRow.querySelector('.item-icon').className = `item-icon ${s}`;
      const lat = data.latency_ms != null ? ` · Latencia ${data.latency_ms} ms` : '';
      const srv = data.server ? ` (vía ${data.server})` : '';
      stRow.querySelector('#speedtest-msg').textContent =
        `${data.speed_label} — ${data.download_mbps} Mbps de bajada${lat}${srv}`;
      stRow.querySelector('#speedtest-val').textContent = `${data.download_mbps} Mbps`;
      stRow.querySelector('#speedtest-val').className   = `item-value ${s}`;
    }
  } catch (e) {
    stRow.querySelector('#speedtest-msg').textContent = 'No se pudo conectar con el servidor de prueba.';
  }

  btn.disabled = false;
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg> Test velocidad`;
}

/* ── Privacidad y Limpieza ───────────────────────────────────────────────── */
function renderPrivacy(data) {
  const summary = `<div class="card-summary">${escHtml(data.summary)}</div>`;

  const rows = data.items.map(item => {
    const detail = item.detail ? `<span class="item-detail">${escHtml(item.detail)}</span>` : '';
    const isTelemetry = item.name === 'Telemetría de Windows';
    const telemetryBtn = isTelemetry && item.status !== 'ok' ? `
      <button class="btn-quickfix" onclick="doFixTelemetry(this)">🔕 Desactivar telemetría</button>` : '';

    const isTemp = item.name === 'Archivos temporales';
    const cleanBtn = isTemp && item.status !== 'ok' ? `
      <button class="btn-clean-temp" id="btn-clean-temp" onclick="doCleanTemp(this)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13" stroke-linecap="round">
          <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/>
          <path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/>
        </svg>
        Limpiar ahora
      </button>` : '';

    return `
      <div class="item ${escHtml(item.status)}">
        <div class="item-icon ${escHtml(item.status)}">${privacyIcon(item)}</div>
        <div class="item-body">
          <span class="item-name">${escHtml(item.name)}</span>
          <span class="item-msg">${escHtml(item.message)}</span>
          ${detail}
        </div>
        <div class="item-right">
          <span class="item-value ${escHtml(item.status)}">${escHtml(item.value)}</span>
          ${cleanBtn}
          ${telemetryBtn}
        </div>
      </div>`;
  }).join('');

  return summary + rows;
}

function privacyIcon(item) {
  const icons = {
    'Telemetría de Windows':        '📡',
    'Micrófono':                    '🎤',
    'Cámara':                       '📷',
    'Ubicación':                    '📍',
    'Archivos temporales':          '🗑️',
    'Pantallazos azules (BSOD)':    '💀',
    'Errores críticos del sistema': '⚠️',
  };
  if (icons[item.name]) return icons[item.name];
  // Eventos del Visor (nombre = proveedor dinámico)
  if (item.value === 'Critical' || item.value === 'Crítico') return '🔴';
  if (item.status === 'warning') return '🟡';
  return item.status === 'ok' ? '✓' : '!';
}

async function doCleanTemp(btn) {
  btn.disabled = true;
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="13" height="13" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Limpiando…`;
  try {
    const res  = await apiFetch('/api/privacy/clean-temp', { method: 'POST' });
    const data = await res.json();
    if (!data.success) throw new Error(data.message);
    btn.closest('.item').querySelector('.item-msg').textContent = data.message;
    btn.closest('.item').querySelector('.item-value').textContent = `−${data.deleted_size}`;
    btn.remove();
  } catch(e) {
    btn.disabled = false;
    btn.textContent = 'Error — reintentar';
  }
}

/* ── Energía y Temperatura ───────────────────────────────────────────────── */
function renderEnergy(data) {
  const summary = `<div class="card-summary">${escHtml(data.summary)}</div>`;

  const rows = data.items.map(item => {
    const isThermal = item.value && item.value.includes('°C');
    const isPercent = item.value && item.value.endsWith('%') && item.name !== 'Batería';
    const pct = isThermal
      ? Math.min(100, parseFloat(item.value) * 100 / 110)   // escala 0–110 °C
      : isPercent
        ? parseFloat(item.value)
        : null;

    const gauge = pct !== null ? `
      <div class="energy-gauge-track">
        <div class="energy-gauge-fill ${escHtml(item.status)}" style="width:${pct.toFixed(1)}%"></div>
      </div>` : '';

    const detail = item.detail ? `<span class="item-detail">${escHtml(item.detail)}</span>` : '';
    const fixBtn = (item.name === 'Plan de energía' && item.status !== 'ok')
      ? `<button class="btn-quickfix" onclick="doFixEnergyHigh(this)">⚡ Aplicar Alto Rendimiento</button>`
      : '';

    return `
      <div class="item ${escHtml(item.status)}">
        <div class="item-icon ${escHtml(item.status)}">${itemIcon(item)}</div>
        <div class="item-body">
          <span class="item-name">${escHtml(item.name)}</span>
          <span class="item-msg">${escHtml(item.message)}</span>
          ${detail}
          ${gauge}
          ${fixBtn}
        </div>
        <span class="item-value ${escHtml(item.status)}">${escHtml(item.value)}</span>
      </div>`;
  }).join('');

  return summary + rows;
}

function itemIcon(item) {
  if (item.name === 'Plan de energía')    return '⚡';
  if (item.name === 'Batería')             return '🔋';
  if (item.name === 'Salud de la batería') return '❤️';
  if (item.value && item.value.includes('°C')) {
    const v = parseFloat(item.value);
    return v >= 90 ? '🔴' : v >= 75 ? '🟡' : '🌡️';
  }
  return item.status === 'ok' ? '✓' : item.status === 'danger' ? '!' : '~';
}
