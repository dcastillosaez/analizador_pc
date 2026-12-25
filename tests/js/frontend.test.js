'use strict';

/* Tests del frontend sin dependencias: `node --test "tests/js/*.test.js"`.
   Los scripts se cargan en el mismo orden que en index.html y comparten ámbito
   global, como en el navegador, con un DOM mínimo de mentira. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'templates', 'index.html'), 'utf8');
const SCRIPTS = [...HTML.matchAll(/<script src="\/static\/js\/([\w-]+\.js)/g)].map(m => m[1]);
const read = name => fs.readFileSync(path.join(ROOT, 'static', 'js', name), 'utf8');

function load() {
  const calls = [];
  const element = () => ({
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    style: {}, dataset: {}, setAttribute() {}, appendChild() {}, addEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
  });
  const context = {
    console,
    document: {
      querySelector: sel => (sel.includes('api-token') ? { content: 'secreto' } : null),
      querySelectorAll: () => [],
      getElementById: () => null,
      createElement: element,
      addEventListener() {},
      documentElement: element(),
      body: element(),
    },
    localStorage: { getItem: () => null, setItem() {} },
    addEventListener() {},
    fetch: async (url, opts) => { calls.push({ url, opts }); return {}; },
    setTimeout, clearTimeout, setInterval, clearInterval,
  };
  context.window = context;
  vm.createContext(context);
  for (const name of SCRIPTS) vm.runInContext(read(name), context, { filename: name });
  return { context, calls, run: code => vm.runInContext(code, context) };
}

test('index.html carga todos los scripts de static/js, y solo esos', () => {
  const onDisk = fs.readdirSync(path.join(ROOT, 'static', 'js')).filter(f => f.endsWith('.js'));
  assert.deepStrictEqual([...SCRIPTS].sort(), onDisk.sort());
});

test('los scripts se cargan en orden sin errores', () => {
  assert.doesNotThrow(load);
});

test('ninguna función de primer nivel está definida dos veces', () => {
  const seen = {};
  for (const name of SCRIPTS) {
    for (const [, fn] of read(name).matchAll(/^(?:async )?function (\w+)/gm)) {
      assert.ok(!seen[fn], `${fn} está en ${seen[fn]} y en ${name}`);
      seen[fn] = name;
    }
  }
});

test('las funciones que llama el HTML existen', () => {
  const { run } = load();
  const used = new Set([...HTML.matchAll(/\bon\w+="\s*([A-Za-z_]\w*)\(/g)].map(m => m[1]));
  used.delete('if');
  assert.ok(used.size > 10);
  for (const fn of used) assert.strictEqual(run(`typeof ${fn}`), 'function', fn);
});

test('escHtml neutraliza las etiquetas', () => {
  const { context } = load();
  assert.strictEqual(context.escHtml('<img src=x>"'), '&lt;img src=x&gt;&quot;');
});

test('jsAttr conserva la barra invertida dentro de un onclick', () => {
  const { context } = load();
  const attr = context.jsAttr('PCI\\VEN');
  const decoded = attr.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  assert.strictEqual(vm.runInNewContext(decoded), 'PCI\\VEN');
});

test('apiFetch añade el token de sesión', async () => {
  const { context, calls } = load();
  await context.apiFetch('/api/x', { method: 'POST' });
  assert.strictEqual(calls[0].opts.headers['X-PCGuardian-Token'], 'secreto');
});

test('el registro de cambios solo ofrece deshacer lo que se puede', () => {
  const { context } = load();
  const html = context.renderChanges([
    { id: 1, ts: '2026-01-01T10:00:00', description: 'a', can_undo: true },
    { id: 2, ts: '2026-01-01T10:00:00', description: 'b', can_undo: false, undone: true },
  ]);
  assert.match(html, /undoChange\(1, this\)/);
  assert.doesNotMatch(html, /undoChange\(2/);
});

test('la vigilancia escapa los nombres', () => {
  const { context } = load();
  const html = context.renderWatch([{ ts: '2026-01-01T10:00:00', source: 'task',
    kind: 'added', name: '<b>x</b>', detail: '', before: '' }]);
  assert.match(html, /&lt;b&gt;x/);
  assert.match(html, /Nuevo/);
});

test('tendencias usa el máximo real y no el de las medias', () => {
  const { context } = load();
  const point = (ts, cpu, cpu_max) => ({ ts, cpu, cpu_max, ram: 1, disk: 1, gpu: null });
  const html = context.renderPerfHistoryView([
    point('2026-01-01T10:00', 10, 97), point('2026-01-01T16:00', 20, 30)]);
  assert.match(html, /Máx <strong>97\.0%/);
});

test('el periodo elegido queda marcado', () => {
  const { context } = load();
  assert.match(context.renderPerfRanges(168), /aria-pressed="true" onclick="setPerfRange\(168\)"/);
});
