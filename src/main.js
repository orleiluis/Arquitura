import './style.css';
import { store, newProject, uid } from './store.js';
import { Editor2D } from './editor2d.js';
import { View3D } from './view3d.js';
import { wallLength, wallDir, parseNum, fmtM, fmtArea, fmtNum } from './geom.js';
import { exampleProject } from './example.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// ---------- editor 2D e vista 3D ----------
const hintEl = $('#hint');
const editor = new Editor2D($('#plan'), {
  onHint: (t) => { hintEl.textContent = t; },
  onToolChange: (t) => {
    $$('#tools [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
    updateFinish();
  },
});
const view3d = new View3D($('#pane3d'));
editor.hintForTool();

let viewMode = '2d';
function setView(mode) {
  viewMode = mode;
  const st = $('#stage');
  st.classList.remove('view-2d', 'view-3d', 'view-split');
  st.classList.add('view-' + mode);
  $$('#viewSeg button').forEach((b) => b.classList.toggle('active', b.dataset.view === mode));
  $('#tools').classList.toggle('disabled', mode === '3d');
  requestAnimationFrame(() => {
    editor.resize();
    editor.fitAll();
    view3d.setActive(mode !== '2d');
    view3d.resize();
  });
}
$$('#viewSeg button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

window.addEventListener('resize', () => { editor.resize(); view3d.resize(); });
new ResizeObserver(() => { editor.resize(); view3d.resize(); }).observe($('#stage'));

// ---------- ferramentas ----------
$$('#tools [data-tool]').forEach((b) => b.addEventListener('click', () => editor.setTool(b.dataset.tool)));
$('#btnFinish').addEventListener('click', () => { editor.finishChain(); updateFinish(); });
$('#btnFit').addEventListener('click', () => { editor.fitAll(); view3d.fit(); });
$('#btnZoomIn').addEventListener('click', () => editor.zoomAt(editor.cssW / 2, editor.cssH / 2, 1.3));
$('#btnZoomOut').addEventListener('click', () => editor.zoomAt(editor.cssW / 2, editor.cssH / 2, 1 / 1.3));
$('#btnUndo').addEventListener('click', () => store.undo());
$('#btnRedo').addEventListener('click', () => store.redo());

function updateFinish() {
  $('#btnFinish').classList.toggle('hidden', !(editor.tool === 'wall'));
}
setInterval(updateFinish, 400);

$('#cam3dIso').addEventListener('click', () => view3d.fit('iso'));
$('#cam3dTop').addEventListener('click', () => view3d.fit('top'));
$('#cam3dEye').addEventListener('click', () => { view3d.eyeLevel(); toast('Arraste com um dedo para olhar em volta.'); });
$('#cam3dShot').addEventListener('click', () => {
  const cv = view3d.screenshot();
  cv.toBlob((b) => download(b, fileBase() + '-3d.png'));
});

// teclado (útil com teclado bluetooth ou no computador)
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); store.redo(); return; }
  if (e.key === 'Escape') { editor.finishChain(); editor.setTool('select'); store.select(null); }
  if (e.key === 'Delete' || e.key === 'Backspace') store.deleteSelected();
  const map = { v: 'select', p: 'wall', c: 'room', d: 'door', j: 'window', m: 'measure', e: 'erase' };
  if (map[e.key]) editor.setTool(map[e.key]);
});

// ---------- nome do projeto ----------
const nameEl = $('#projName');
nameEl.value = store.data.name;
nameEl.addEventListener('change', () => store.mutate((d) => { d.name = nameEl.value.trim() || 'Minha casa'; }));
store.on((r) => { if (r === 'replace' || r === 'change') nameEl.value = store.data.name; });

// ---------- painel de propriedades ----------
const props = $('#props');
let propsKey = '';

function field(label, value, onCommit, { suffix = '', id = uid() } = {}) {
  return { html: `<label class="field"><span>${label}</span><div class="inp"><input id="f${id}" inputmode="decimal" value="${value}" />${suffix ? `<em>${suffix}</em>` : ''}</div></label>`, id: 'f' + id, onCommit };
}

function renderProps(force = false) {
  const sel = store.selected();
  const key = JSON.stringify(store.selection) + (sel ? JSON.stringify(sel) : '') + store.data.walls.length + store.data.rooms.length;
  if (!force && key === propsKey && props.contains(document.activeElement)) return;
  propsKey = key;
  const fields = [];
  let html = '';
  const d = store.data;

  if (!sel) {
    const totalWalls = d.walls.reduce((s, w) => s + wallLength(w), 0);
    const area = d.rooms.reduce((s, r) => s + r.w * r.h, 0);
    html += `<h3>Resumo</h3>
      <div class="stat"><span>Paredes</span><b>${d.walls.length} · ${fmtM(totalWalls)}</b></div>
      <div class="stat"><span>Portas</span><b>${d.openings.filter((o) => o.type === 'door').length}</b></div>
      <div class="stat"><span>Janelas</span><b>${d.openings.filter((o) => o.type === 'window').length}</b></div>
      <div class="stat"><span>Área dos cômodos</span><b>${fmtArea(area)}</b></div>
      <p class="small">Toque em um item com <b>Selecionar</b> para editar as medidas exatas.</p>`;
    if (d.rooms.length) {
      html += '<h3>Cômodos</h3>' + d.rooms.map((r) => `<button class="roomrow" data-room="${r.id}"><span>${esc(r.name)}</span><b>${fmtArea(r.w * r.h)}</b></button>`).join('');
    }
  } else if (store.selection.kind === 'wall') {
    const w = sel;
    const L = wallLength(w);
    const ang = ((Math.atan2(-(w.b.y - w.a.y), w.b.x - w.a.x) * 180) / Math.PI + 360) % 360;
    html += `<h3>Parede</h3>`;
    const fl = field('Comprimento', fmtNum(L, 3), (v) => setWallLength(w, v), { suffix: 'm' });
    const fa = field('Ângulo', fmtNum(ang, 1), (v) => setWallAngle(w, v), { suffix: '°' });
    const ft = field('Espessura', fmtNum(w.thickness * 100, 1), (v) => store.mutate(() => { w.thickness = clamp(v / 100, 0.03, 1); }), { suffix: 'cm' });
    const fh = field('Altura', fmtNum(w.height, 2), (v) => store.mutate(() => { w.height = clamp(v, 0.1, 20); }), { suffix: 'm' });
    fields.push(fl, fa, ft, fh);
    html += fields.map((f) => f.html).join('');
    html += `<div class="row"><button data-act="split">Dividir ao meio</button><button data-act="del" class="danger">Excluir</button></div>
      <p class="small">Mudar o comprimento move a ponta final. Arraste as bolinhas azuis no desenho para ajustar à mão.</p>`;
  } else if (store.selection.kind === 'opening') {
    const o = sel;
    const w = store.get('wall', o.wallId);
    const isDoor = o.type === 'door';
    html += `<h3>${isDoor ? 'Porta' : 'Janela'}</h3>`;
    fields.push(field('Largura', fmtNum(o.width, 2), (v) => store.mutate(() => { o.width = clamp(v, 0.2, wallLength(w)); store.clampOpenings(); }), { suffix: 'm' }));
    fields.push(field('Altura', fmtNum(o.height, 2), (v) => store.mutate(() => { o.height = clamp(v, 0.1, w.height); }), { suffix: 'm' }));
    if (!isDoor) fields.push(field('Peitoril', fmtNum(o.sill, 2), (v) => store.mutate(() => { o.sill = clamp(v, 0, w.height - 0.1); }), { suffix: 'm' }));
    fields.push(field('Distância do início da parede', fmtNum(o.t - o.width / 2, 2), (v) => store.mutate(() => { o.t = v + o.width / 2; store.clampOpenings(); }), { suffix: 'm' }));
    html += fields.map((f) => f.html).join('');
    if (isDoor) html += `<div class="row"><button data-act="flip">Inverter lado</button><button data-act="hinge">Trocar dobradiça</button></div>`;
    html += `<div class="row"><button data-act="del" class="danger">Excluir</button></div>`;
  } else if (store.selection.kind === 'room') {
    const r = sel;
    html += `<h3>Cômodo</h3><label class="field"><span>Nome</span><div class="inp"><input id="roomName" value="${esc(r.name)}" /></div></label>`;
    fields.push(field('Largura', fmtNum(r.w, 2), (v) => resizeRoom(r, v, r.h), { suffix: 'm' }));
    fields.push(field('Profundidade', fmtNum(r.h, 2), (v) => resizeRoom(r, r.w, v), { suffix: 'm' }));
    html += fields.map((f) => f.html).join('');
    html += `<div class="stat"><span>Área</span><b>${fmtArea(r.w * r.h)}</b></div>
      <div class="stat"><span>Perímetro</span><b>${fmtM(2 * (r.w + r.h))}</b></div>
      <label class="field"><span>Cor do piso</span><div class="swatches">${['#d8c7a3', '#b5835a', '#c9c9c9', '#e8e2d6', '#9db4c0', '#a7c4a0', '#e6b8a2'].map((c) => `<button class="sw${c === r.color ? ' on' : ''}" data-color="${c}" style="background:${c}"></button>`).join('')}</div></label>
      <div class="row"><button data-act="del" class="danger">Excluir piso</button></div>
      <p class="small">Mudar largura/profundidade também move as paredes que coincidem com as bordas do cômodo.</p>`;
  }
  props.innerHTML = html;

  for (const f of fields) {
    const el = document.getElementById(f.id);
    const commit = () => {
      const v = parseNum(el.value);
      if (Number.isFinite(v)) f.onCommit(v);
      renderProps(true);
    };
    el.addEventListener('change', commit);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.blur(); });
    el.addEventListener('focus', () => el.select());
  }
  const rn = document.getElementById('roomName');
  if (rn) rn.addEventListener('change', () => store.mutate(() => { sel.name = rn.value.trim() || 'Cômodo'; }));
  props.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', () => { store.mutate(() => { sel.color = b.dataset.color; }); renderProps(true); }));
  props.querySelectorAll('[data-room]').forEach((b) => b.addEventListener('click', () => store.select({ kind: 'room', id: b.dataset.room })));
  props.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
    const act = b.dataset.act;
    if (act === 'del') store.deleteSelected();
    if (act === 'flip') store.mutate(() => { sel.flip = !sel.flip; });
    if (act === 'hinge') store.mutate(() => { sel.hingeEnd = !sel.hingeEnd; });
    if (act === 'split') splitWall(sel);
    renderProps(true);
  }));
}
store.on(() => renderProps());

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

/** Move a ponta B (e o que estiver ligado a ela) para dar o comprimento pedido. */
function setWallLength(w, L) {
  if (!(L > 0.01)) return;
  const u = wallDir(w);
  const linked = store.endpointsAt(w.b);
  store.mutate(() => {
    const nb = { x: +(w.a.x + u.x * L).toFixed(4), y: +(w.a.y + u.y * L).toFixed(4) };
    for (const l of linked) l.wall[l.end] = { ...nb };
    store.clampOpenings();
  });
}

function setWallAngle(w, deg) {
  const L = wallLength(w);
  const r = (-deg * Math.PI) / 180;
  const linked = store.endpointsAt(w.b);
  store.mutate(() => {
    const nb = { x: +(w.a.x + Math.cos(r) * L).toFixed(4), y: +(w.a.y + Math.sin(r) * L).toFixed(4) };
    for (const l of linked) l.wall[l.end] = { ...nb };
  });
}

function splitWall(w) {
  const m = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
  const L = wallLength(w);
  store.mutate((d) => {
    const w2 = { ...w, id: uid(), a: { ...m }, b: { ...w.b } };
    w.b = { ...m };
    d.walls.push(w2);
    for (const o of d.openings) if (o.wallId === w.id && o.t > L / 2) { o.wallId = w2.id; o.t -= L / 2; }
    store.clampOpenings();
  });
}

function resizeRoom(r, nw, nh) {
  nw = clamp(nw, 0.3, 200); nh = clamp(nh, 0.3, 200);
  const x1 = r.x + r.w, y1 = r.y + r.h;
  const nx1 = r.x + nw, ny1 = r.y + nh;
  store.mutate((d) => {
    const near = (a, b) => Math.abs(a - b) < 0.002;
    for (const w of d.walls) {
      for (const end of ['a', 'b']) {
        const p = w[end];
        const inY = p.y >= r.y - 0.002 && p.y <= y1 + 0.002;
        const inX = p.x >= r.x - 0.002 && p.x <= x1 + 0.002;
        if (near(p.x, x1) && inY) p.x = nx1;
        if (near(p.y, y1) && inX) p.y = ny1;
      }
    }
    r.w = nw; r.h = nh;
    store.clampOpenings();
  });
}

// ---------- menu ----------
const menu = $('#menu');
$('#btnMenu').addEventListener('click', () => { syncSettings(); menu.classList.remove('hidden'); });
menu.addEventListener('click', (e) => { if (e.target === menu) menu.classList.add('hidden'); });

function syncSettings() {
  const s = store.data.settings;
  $('#setGrid').value = String(s.grid);
  $('#setThick').value = fmtNum(s.wallThickness * 100, 1);
  $('#setHeight').value = fmtNum(s.wallHeight, 2);
  $('#setAngle').checked = !!s.snapAngle;
  $('#setDims').checked = !!s.showDims;
}
const setS = (fn) => { store.data.settings = { ...store.data.settings }; fn(store.data.settings); store.commit(); };
$('#setGrid').addEventListener('change', (e) => setS((s) => { s.grid = parseFloat(e.target.value); }));
$('#setThick').addEventListener('change', (e) => { const v = parseNum(e.target.value); if (v > 0) setS((s) => { s.wallThickness = clamp(v / 100, 0.03, 1); }); });
$('#setHeight').addEventListener('change', (e) => { const v = parseNum(e.target.value); if (v > 0) setS((s) => { s.wallHeight = clamp(v, 0.5, 20); }); });
$('#setAngle').addEventListener('change', (e) => setS((s) => { s.snapAngle = e.target.checked; }));
$('#setDims').addEventListener('change', (e) => setS((s) => { s.showDims = e.target.checked; }));

menu.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
  const act = b.dataset.act;
  if (act === 'close') menu.classList.add('hidden');
  if (act === 'new') {
    if (store.data.walls.length && !confirm('Começar um projeto novo? (o atual pode ser recuperado com Desfazer)')) return;
    store.replace(newProject());
    editor.fitAll(); view3d.fitted = false; view3d.fit();
    menu.classList.add('hidden');
  }
  if (act === 'example') {
    store.replace(exampleProject());
    editor.fitAll(); view3d.fitted = false; view3d.fit();
    menu.classList.add('hidden');
    toast('Exemplo carregado. Use Desfazer para voltar.');
  }
  if (act === 'save') {
    const blob = new Blob([JSON.stringify(store.data, null, 2)], { type: 'application/json' });
    download(blob, fileBase() + '.json');
  }
  if (act === 'open') $('#fileInput').click();
  if (act === 'png') {
    const cv = editor.exportPNG();
    if (!cv) { toast('Desenhe algo primeiro.'); return; }
    cv.toBlob((bl) => download(bl, fileBase() + '-planta.png'));
  }
}));

$('#fileInput').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.walls)) throw new Error('formato');
    store.replace(data);
    editor.fitAll(); view3d.fitted = false; view3d.fit();
    menu.classList.add('hidden');
    toast('Projeto aberto.');
  } catch (err) {
    toast('Arquivo inválido.');
  }
});

function fileBase() {
  return (store.data.name || 'planta').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').toLowerCase();
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('Arquivo salvo em Downloads: ' + name);
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2800);
}

// ---------- primeira abertura ----------
renderProps(true);
if (!store.data.walls.length && !localStorage.getItem('planta3d:visto')) {
  localStorage.setItem('planta3d:visto', '1');
  toast('Bem-vindo! Escolha "Parede" ou "Cômodo" e comece a desenhar.');
}
requestAnimationFrame(() => { editor.resize(); editor.fitAll(); });

// ---------- modo offline (PWA) ----------
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
