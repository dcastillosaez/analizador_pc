'use strict';
/* Monitor en tiempo real y utilidades de escapado. */

/* ── Monitor de Rendimiento ──────────────────────────────────────────────── */
const PERF_HISTORY = { cpu: [], ram: [], disk: [] };
const PERF_MAX_POINTS = 40;
let perfInterval = null;
let perfRunning   = false;
let prevIO = null;

function togglePerf() {
  if (perfRunning) {
    stopPerf();
  } else {
    startPerf();
  }
}

function startPerf() {
  perfRunning = true;
  const btn = document.getElementById('btn-perf-toggle');
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg> Detener`;

  document.getElementById('body-perf').innerHTML = `
    <div class="perf-grid">
      ${perfTileHTML('cpu',  'CPU',  '#4f8ef7')}
      ${perfTileHTML('ram',  'RAM',  '#a29bfe')}
      ${perfTileHTML('disk', 'Disco','#00b894')}
      <div class="perf-tile" id="perf-tile-gpu" style="display:none">
        ${perfTileInnerHTML('gpu', 'GPU', '#fd79a8')}
      </div>
    </div>`;

  fetchPerf();
  perfInterval = setInterval(fetchPerf, 2000);
}

function stopPerf() {
  perfRunning = false;
  clearInterval(perfInterval);
  perfInterval = null;
  prevIO = null;
  PERF_HISTORY.cpu = [];
  PERF_HISTORY.ram = [];
  PERF_HISTORY.disk = [];
  const btn = document.getElementById('btn-perf-toggle');
  btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg> Iniciar monitor`;
  document.getElementById('body-perf').innerHTML =
    `<div class="empty-state"><span class="empty-emoji">📊</span><p>Monitor detenido. Pulsa "Iniciar monitor" para volver a activarlo.</p></div>`;
}

function perfTileHTML(id, label, color) {
  return `<div class="perf-tile" id="perf-tile-${id}">${perfTileInnerHTML(id, label, color)}</div>`;
}

function perfTileInnerHTML(id, label, color) {
  return `
    <div class="perf-tile-header">
      <div class="perf-tile-label-wrap">
        <div class="perf-dot" style="background:${color}"></div>
        <span class="perf-tile-label">${label}</span>
      </div>
      <span class="perf-tile-value" id="pval-${id}">—</span>
    </div>
    <div class="perf-bar-track">
      <div class="perf-bar-fill" id="pbar-${id}" style="width:0%;background:${color}"></div>
    </div>
    <span class="perf-tile-sub" id="psub-${id}"></span>
    <canvas class="perf-sparkline" id="pspark-${id}"></canvas>`;
}

async function fetchPerf() {
  try {
    const res  = await apiFetch('/api/perf/snapshot');
    const data = await res.json();
    updateTile('cpu',  data.cpu.percent,  `${data.cpu.percent}%`,  '', '#4f8ef7');
    updateTile('ram',  data.ram.percent,  `${data.ram.percent}%`,
      `${data.ram.used_gb} GB / ${data.ram.total_gb} GB`, '#a29bfe');
    updateTile('disk', data.disk.percent, `${data.disk.percent}%`,
      `${data.disk.used_gb} GB / ${data.disk.total_gb} GB`, '#00b894');

    // GPU (opcional)
    if (data.gpu) {
      const gpuTile = document.getElementById('perf-tile-gpu');
      if (gpuTile) gpuTile.style.display = '';
      updateTile('gpu', data.gpu.percent, `${data.gpu.percent}%`, '', '#fd79a8');
    }
  } catch (_) { /* silenciar errores de red transitorios */ }
}

function updateTile(id, pct, valText, subText, color) {
  const hist = PERF_HISTORY[id];
  if (hist) {
    hist.push(pct);
    if (hist.length > PERF_MAX_POINTS) hist.shift();
  }

  const valEl  = document.getElementById(`pval-${id}`);
  const barEl  = document.getElementById(`pbar-${id}`);
  const subEl  = document.getElementById(`psub-${id}`);
  const canvas = document.getElementById(`pspark-${id}`);

  if (valEl) valEl.textContent = valText;
  if (barEl) { barEl.style.width = `${pct}%`; barEl.style.background = perfColor(pct, color); }
  if (subEl) subEl.textContent = subText;
  if (canvas && hist) drawSparkline(canvas, hist, perfColor(pct, color));
}

function perfColor(pct, baseColor) {
  if (pct >= 90) return '#ff4757';
  if (pct >= 70) return '#ffa502';
  return baseColor;
}

function drawSparkline(canvas, data, color) {
  const dpr = window.devicePixelRatio || 1;
  const w   = canvas.offsetWidth  || 200;
  const h   = canvas.offsetHeight || 40;
  canvas.width  = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  if (data.length < 2) return;

  const step  = w / (PERF_MAX_POINTS - 1);
  const max   = 100;

  // Área rellena
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0,   hexToRgba(color, 0.25));
  grad.addColorStop(1,   hexToRgba(color, 0.02));

  ctx.beginPath();
  data.forEach((v, i) => {
    const x = (PERF_MAX_POINTS - data.length + i) * step;
    const y = h - (v / max) * h;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  // Cerrar área
  const lastX = (PERF_MAX_POINTS - 1) * step;
  const firstX = (PERF_MAX_POINTS - data.length) * step;
  ctx.lineTo(lastX, h);
  ctx.lineTo(firstX, h);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Línea
  ctx.beginPath();
  data.forEach((v, i) => {
    const x = (PERF_MAX_POINTS - data.length + i) * step;
    const y = h - (v / max) * h;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth   = 1.5;
  ctx.lineJoin    = 'round';
  ctx.stroke();
}

function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */
function badgeHTML(status, count) {
  const labels = { ok: 'Óptimo', warning: 'Aviso', danger: 'Peligro' };
  const label  = labels[status] || status;
  const countTxt = count > 0 ? ` · ${count}` : '';
  return `<div class="badge ${status}"><div class="bdot"></div>${label}${countTxt}</div>`;
}

function statusIcon(status) {
  return status === 'ok' ? '✓' : status === 'danger' ? '!' : '~';
}


/* Serializa un valor a literal JS seguro DENTRO de un atributo HTML.
   JSON.stringify a secas mete comillas dobles que cierran el atributo
   onclick="..." y dejan el handler roto: el clic no ejecuta nada. */
function jsAttr(val) {
  return JSON.stringify(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
