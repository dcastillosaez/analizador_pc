'use strict';
/* Tendencias, cambios, vigilancia y benchmark. */

/* ── Tendencias de rendimiento ───────────────────────────────────────────── */
const PERF_RANGES = [
  { hours: 24,   label: '24 h' },
  { hours: 168,  label: '7 días' },
  { hours: 720,  label: '30 días' },
  { hours: 2160, label: '90 días' },
];
let perfRange = 24;

function setPerfRange(hours) {
  perfRange = hours;
  showPerfHistoryView();
}

function renderPerfRanges(active) {
  return `<div class="perf-ranges" role="group" aria-label="Periodo">${PERF_RANGES.map(r => `
    <button class="btn-quickfix" aria-pressed="${r.hours === active}" onclick="setPerfRange(${r.hours})">${r.label}</button>`).join('')}
  </div>`;
}

async function showPerfHistoryView() {
  const sec  = _id('perf-history-section');
  const body = _id('perf-history-body');
  if (!sec) return;
  sec.classList.remove('hidden');
  if (body) body.innerHTML = `<div class="empty-state" style="padding:40px 0"><span class="empty-emoji spin-anim" style="display:inline-block">⏳</span><p>Cargando…</p></div>`;
  try {
    const hours = perfRange;
    const res  = await apiFetch(`/api/perf/history?hours=${hours}`);
    const data = await res.json();
    // Si se ha pulsado otro periodo entre tanto, esta respuesta ya no vale.
    if (body && hours === perfRange) body.innerHTML = renderPerfRanges(hours) + renderPerfHistoryView(data);
  } catch (e) {
    if (body) body.innerHTML = `<div class="history-empty">Error: ${escHtml(e.message)}</div>`;
  }
}

function _svgSparkline(values, color, h = 70) {
  if (!values || values.length < 2) return `<div class="perf-hist-empty">Sin datos</div>`;
  const w    = 600;
  const max  = Math.max(...values, 1);
  const pts  = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - (v / max) * (h - 4) - 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const areaClose = `${w},${h} 0,${h}`;
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none" class="perf-spark-svg">
    <polygon points="${pts} ${areaClose}" fill="${color}" fill-opacity="0.12" stroke="none"/>
    <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
  </svg>`;
}

function renderPerfHistoryView(snaps) {
  if (!snaps || snaps.length === 0) {
    return `<div class="history-empty">Sin snapshots en este periodo.<br>PC Guardian guarda uno cada 5 minutos mientras está en ejecución.</div>`;
  }

  const cpu  = snaps.map(s => s.cpu  ?? 0);
  const ram  = snaps.map(s => s.ram  ?? 0);
  const disk = snaps.map(s => s.disk ?? 0);
  const gpu  = snaps.map(s => s.gpu  ?? null).filter(v => v !== null);

  const tsFirst = snaps[0]?.ts?.replace('T',' ') || '';
  const tsLast  = snaps[snaps.length - 1]?.ts?.replace('T',' ') || '';

  const avgOf = arr => arr.length ? (arr.reduce((a,b) => a+b, 0) / arr.length).toFixed(1) : '—';
  const maxOf = arr => arr.length ? Math.max(...arr).toFixed(1) : '—';
  // En periodos largos cada punto es una media: el máximo real viene aparte.
  const peaks = key => snaps.map(s => s[`${key}_max`] ?? s[key]).filter(v => v != null);

  const charts = [
    { key: 'cpu',  label: 'CPU',    values: cpu,  color: '#4f8ef7' },
    { key: 'ram',  label: 'RAM',    values: ram,  color: '#a29bfe' },
    { key: 'disk', label: 'Disco',  values: disk, color: '#fdcb6e' },
  ];
  if (gpu.length > 1) charts.push({ key: 'gpu', label: 'GPU', values: gpu, color: '#00cec9' });

  const chartHtml = charts.map(c => `
    <div class="perf-chart-block">
      <div class="perf-chart-header">
        <span class="perf-chart-label">${c.label}</span>
        <span class="perf-chart-stats">
          Promedio <strong>${avgOf(c.values)}%</strong> · Máx <strong>${maxOf(peaks(c.key))}%</strong>
        </span>
      </div>
      <div class="perf-chart-body">${_svgSparkline(c.values, c.color)}</div>
      <div class="perf-chart-axis">
        <span>${escHtml(tsFirst)}</span>
        <span>${snaps.length} puntos</span>
        <span>${escHtml(tsLast)}</span>
      </div>
    </div>`).join('');

  return `
    <p class="perf-hist-meta">${snaps.length} puntos · solo se registra mientras PC Guardian está abierto</p>
    <div class="perf-charts-grid">${chartHtml}</div>`;
}

async function doDisableStartup(hive, key, name, btn) {
  if (!confirm(`¿Deshabilitar "${name}" del arranque automático?\nNo se borra: puedes reactivarlo cuando quieras.`)) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Deshabilitando…'; }
  try {
    const res  = await apiFetch('/api/quickfix/disable-startup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hive, key, name }),
    });
    const data = await res.json();
    alert(data.msg);
    if (data.ok) _triggerModuleScan('startup');
    else if (btn) { btn.disabled = false; btn.textContent = '✕ Deshabilitar'; }
  } catch (e) {
    alert('Error: ' + e.message);
    if (btn) { btn.disabled = false; btn.textContent = '✕ Deshabilitar'; }
  }
}

async function doEnableStartup(hive, key, name, btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Reactivando…'; }
  try {
    const res  = await apiFetch('/api/quickfix/enable-startup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hive, key, name }),
    });
    const data = await res.json();
    alert(data.msg);
    if (data.ok) _triggerModuleScan('startup');
    else if (btn) { btn.disabled = false; btn.textContent = '↺ Reactivar'; }
  } catch (e) {
    alert('Error: ' + e.message);
    if (btn) { btn.disabled = false; btn.textContent = '↺ Reactivar'; }
  }
}

/* ── Registro de cambios ─────────────────────────────────────────────────── */
async function showChangesSection() {
  const body = _id('changes-body');
  _id('changes-section')?.classList.remove('hidden');
  try {
    const changes = await (await apiFetch('/api/changes')).json();
    body.innerHTML = renderChanges(changes);
  } catch (e) {
    body.innerHTML = `<div class="history-empty">Error: ${escHtml(e.message)}</div>`;
  }
}

function renderChanges(changes) {
  if (!changes.length) {
    return '<div class="history-empty">Todavía no has hecho ningún cambio desde PC Guardian.</div>';
  }
  const rows = changes.map(c => `
    <tr>
      <td>${escHtml(c.ts.replace('T', ' '))}</td>
      <td>${escHtml(c.description)}</td>
      <td>${c.can_undo
        ? `<button class="btn-quickfix" onclick="undoChange(${Number(c.id)}, this)">↺ Deshacer</button>`
        : c.undone ? 'Deshecho' : '—'}</td>
    </tr>`).join('');
  return `<table class="hist-table">
    <thead><tr><th>Fecha</th><th>Cambio</th><th></th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

async function undoChange(id, btn) {
  if (!confirm('¿Deshacer este cambio?')) return;
  btn.disabled = true;
  try {
    const data = await (await apiFetch(`/api/changes/${id}/undo`, { method: 'POST' })).json();
    alert(data.msg);
  } catch (e) {
    alert('Error: ' + e.message);
  }
  showChangesSection();
}

/* ── Vigilancia de cambios ───────────────────────────────────────────────── */
const WATCH_SOURCES = { startup: 'Inicio', service: 'Servicio', task: 'Tarea' };
const WATCH_KINDS = {
  added: 'Nuevo', removed: 'Eliminado', changed: 'Modificado',
  enabled: 'Activado', disabled: 'Desactivado',
};

async function showWatchSection() {
  const body = _id('watch-body');
  _id('watch-section')?.classList.remove('hidden');
  try {
    const events = await (await apiFetch('/api/watch/events')).json();
    body.innerHTML = renderWatch(events);
  } catch (e) {
    body.innerHTML = `<div class="history-empty">Error: ${escHtml(e.message)}</div>`;
  }
}

function renderWatch(events) {
  if (!events.length) {
    return '<div class="history-empty">No hay cambios anotados. La primera comprobación solo guarda el punto de partida.</div>';
  }
  const rows = events.map(e => `
    <tr>
      <td>${escHtml(e.ts.replace('T', ' '))}</td>
      <td>${escHtml(WATCH_SOURCES[e.source] || e.source)}</td>
      <td>${escHtml(WATCH_KINDS[e.kind] || e.kind)}</td>
      <td>${escHtml(e.name)}
        ${e.before ? `<div class="notif-desc">Antes: ${escHtml(e.before)}</div>` : ''}
        ${e.detail ? `<div class="notif-desc">${escHtml(e.detail)}</div>` : ''}</td>
    </tr>`).join('');
  return `<table class="hist-table">
    <thead><tr><th>Fecha</th><th>Tipo</th><th>Cambio</th><th>Elemento</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

async function checkWatch() {
  const btn = _id('btn-watch-check');
  const status = _id('watch-status');
  btn.disabled = true;
  status.textContent = 'Comprobando…';
  try {
    const res = await apiFetch('/api/watch/check', { method: 'POST' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const parts = [data.events.length ? `${data.events.length} cambio(s) nuevos.` : 'Sin cambios nuevos.'];
    if (data.baseline.length) parts.push(`Punto de partida guardado: ${data.baseline.join(', ')}.`);
    if (data.failed.length) parts.push(`No se pudo consultar: ${data.failed.join(', ')}.`);
    status.textContent = parts.join(' ');
  } catch (e) {
    status.textContent = 'Error: ' + e.message;
  }
  btn.disabled = false;
  showWatchSection();
}

/* ── Benchmark rápido ────────────────────────────────────────────────────── */
async function runBenchmark() {
  const btn  = document.getElementById('btn-benchmark');
  const body = document.getElementById('body-benchmark');

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14" class="spin-anim"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Ejecutando…`;
  }
  if (body) body.innerHTML = `
    <div class="bench-running">
      <div class="bench-phase">
        <span class="spin-anim" style="display:inline-block;font-size:1.4rem">⚡</span>
        <span>Ejecutando benchmark… esto puede tardar hasta 10 segundos.</span>
      </div>
      <div class="bench-steps">
        <div class="bench-step">🔢 CPU: criba de Eratóstenes hasta 10 000 000</div>
        <div class="bench-step">💾 Disco: escritura + lectura de 32 MB</div>
      </div>
    </div>`;

  try {
    const res  = await apiFetch('/api/benchmark/run', { method: 'POST' });
    const data = await res.json();
    body.innerHTML = renderBenchmark(data);
    const btnB = document.getElementById('btn-benchmark');
    if (btnB) btnB.style.display = '';
  } catch (e) {
    if (body) body.innerHTML = `<div class="empty-state"><span class="empty-emoji">⚠️</span><p>Error: ${escHtml(e.message)}</p></div>`;
  }

  if (btn) {
    btn.disabled = false;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg> Ejecutar`;
  }
}
