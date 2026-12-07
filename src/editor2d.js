// Editor 2D da planta: desenho, cotas, toque (pinça/arrastar) e ferramentas
import { store, uid } from './store.js';
import {
  dist, samePoint, wallLength, wallDir, projectOnSegment, round,
  fmtM, fmtArea, pointInRect,
} from './geom.js';

const COLORS = {
  bg: '#fbfaf7',
  gridMinor: '#ebe8e1',
  gridMajor: '#d3cec3',
  axis: '#b9b2a3',
  wall: '#3b3f46',
  wallSel: '#1f6feb',
  dim: '#c2410c',
  room: 'rgba(214, 196, 160, 0.28)',
  roomSel: 'rgba(31, 111, 235, 0.16)',
  text: '#2b2b2b',
  snap: '#16a34a',
  preview: '#1f6feb',
  window: '#7cc4f0',
};

export class Editor2D {
  constructor(canvas, { onHint, onToolChange } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onHint = onHint || (() => {});
    this.onToolChange = onToolChange || (() => {});
    this.tool = 'select';
    this.view = { scale: 60, ox: 0, oy: 0 }; // px por metro (CSS px)
    this.pointers = new Map();
    this.gesture = null;
    this.chain = null; // último ponto da sequência de paredes
    this.preview = null;
    this.measure = null;
    this.snapInfo = null;
    this.dpr = 1;
    this._raf = 0;
    this._bind();
    this.resize();
    this.fitAll(true);
    store.on(() => this.requestDraw());
  }

  // ---------- coordenadas ----------
  toWorld(sx, sy) {
    return { x: (sx - this.view.ox) / this.view.scale, y: (sy - this.view.oy) / this.view.scale };
  }
  toScreen(p) {
    return { x: p.x * this.view.scale + this.view.ox, y: p.y * this.view.scale + this.view.oy };
  }
  get tol() { return 14 / this.view.scale; } // tolerância de toque em metros

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cssW = Math.max(1, r.width);
    this.cssH = Math.max(1, r.height);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.requestDraw();
  }

  bounds() {
    const d = store.data;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const add = (p) => { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); };
    d.walls.forEach((w) => { add(w.a); add(w.b); });
    d.rooms.forEach((r) => { add(r); add({ x: r.x + r.w, y: r.y + r.h }); });
    if (minX === Infinity) return null;
    return { minX, minY, maxX, maxY };
  }

  fitAll(initial = false) {
    const b = this.bounds();
    if (!b) {
      this.view.scale = 60;
      this.view.ox = this.cssW * 0.15;
      this.view.oy = this.cssH * 0.15;
      if (!initial) this.requestDraw();
      return;
    }
    const pad = 70;
    const w = Math.max(1, b.maxX - b.minX), h = Math.max(1, b.maxY - b.minY);
    const s = Math.min((this.cssW - pad * 2) / w, (this.cssH - pad * 2) / h);
    this.view.scale = Math.max(8, Math.min(400, s));
    this.view.ox = this.cssW / 2 - ((b.minX + b.maxX) / 2) * this.view.scale;
    this.view.oy = this.cssH / 2 - ((b.minY + b.maxY) / 2) * this.view.scale;
    this.requestDraw();
  }

  zoomAt(sx, sy, factor) {
    const before = this.toWorld(sx, sy);
    this.view.scale = Math.max(5, Math.min(600, this.view.scale * factor));
    this.view.ox = sx - before.x * this.view.scale;
    this.view.oy = sy - before.y * this.view.scale;
    this.requestDraw();
  }

  setTool(t) {
    this.tool = t;
    this.chain = null;
    this.preview = null;
    this.snapInfo = null;
    if (t !== 'measure') this.measure = null;
    this.onToolChange(t);
    this.hintForTool();
    this.requestDraw();
  }

  hintForTool() {
    const h = {
      select: 'Toque para selecionar. Arraste pontas azuis para ajustar. Um dedo no vazio move a tela; dois dedos dão zoom.',
      wall: 'Toque para marcar o início e depois cada canto. Toque de novo no último ponto (ou em "Concluir") para terminar.',
      room: 'Arraste de um canto ao outro para criar um cômodo retangular com paredes.',
      door: 'Toque sobre uma parede para colocar uma porta.',
      window: 'Toque sobre uma parede para colocar uma janela.',
      measure: 'Arraste para medir a distância entre dois pontos.',
      erase: 'Toque em uma parede, porta, janela ou cômodo para apagar.',
    }[this.tool];
    this.onHint(h || '');
  }

  finishChain() {
    this.chain = null;
    this.preview = null;
    this.requestDraw();
    this.hintForTool();
  }

  // ---------- ímã (snap) ----------
  snap(p, from = null, skip = null) {
    const skipped = (w, end) => skip && skip.some((k) => k.wall === w && k.end === end);
    const d = store.data;
    const grid = d.settings.grid || 0.1;
    const tolEnd = 18 / this.view.scale;
    // 1) extremidades de paredes
    let best = null, bestD = tolEnd;
    for (const w of d.walls) {
      for (const end of ['a', 'b']) {
        if (skipped(w, end)) continue;
        const q = w[end];
        const dd = dist(p, q);
        if (dd < bestD) { bestD = dd; best = q; }
      }
    }
    if (from && dist(from, p) < bestD && dist(from, p) < tolEnd) best = null;
    if (best) return { x: best.x, y: best.y, type: 'ponto' };

    // 2) ângulo travado (0/45/90…) a partir do ponto anterior
    if (from && d.settings.snapAngle) {
      const dx = p.x - from.x, dy = p.y - from.y;
      const L = Math.hypot(dx, dy);
      if (L > 0.01) {
        const ang = Math.atan2(dy, dx);
        const step = Math.PI / 4;
        const snapped = Math.round(ang / step) * step;
        if (Math.abs(ang - snapped) < (7 * Math.PI) / 180) {
          const len = Math.max(grid, round(L, grid));
          const q = { x: from.x + Math.cos(snapped) * len, y: from.y + Math.sin(snapped) * len };
          // alinha com extremidades próximas no eixo livre
          return { x: +q.x.toFixed(4), y: +q.y.toFixed(4), type: 'angulo' };
        }
      }
    }

    // 3) sobre uma parede (para encontros em T)
    const tolWall = 12 / this.view.scale;
    for (const w of d.walls) {
      if (skip && skip.some((k) => k.wall === w)) continue;
      const pr = projectOnSegment(p, w.a, w.b);
      if (pr.d < tolWall) {
        const L = wallLength(w);
        const along = round(pr.t * L, grid);
        const u = wallDir(w);
        const a = Math.max(0, Math.min(L, along));
        return { x: w.a.x + u.x * a, y: w.a.y + u.y * a, type: 'parede' };
      }
    }

    // 4) grade
    return { x: +round(p.x, grid).toFixed(4), y: +round(p.y, grid).toFixed(4), type: 'grade' };
  }

  // ---------- seleção ----------
  hitTest(p) {
    const d = store.data;
    const tol = this.tol;
    for (const o of d.openings) {
      const w = d.walls.find((x) => x.id === o.wallId);
      if (!w) continue;
      const u = wallDir(w);
      const c = { x: w.a.x + u.x * o.t, y: w.a.y + u.y * o.t };
      const rel = { x: p.x - c.x, y: p.y - c.y };
      const along = rel.x * u.x + rel.y * u.y;
      const across = -rel.x * u.y + rel.y * u.x;
      if (Math.abs(along) <= o.width / 2 + tol * 0.3 && Math.abs(across) <= w.thickness / 2 + tol) {
        return { kind: 'opening', id: o.id };
      }
    }
    let best = null, bestD = Infinity;
    for (const w of d.walls) {
      const pr = projectOnSegment(p, w.a, w.b);
      if (pr.d < w.thickness / 2 + tol && pr.d < bestD) { bestD = pr.d; best = w; }
    }
    if (best) return { kind: 'wall', id: best.id };
    for (let i = d.rooms.length - 1; i >= 0; i--) {
      if (pointInRect(p, d.rooms[i])) return { kind: 'room', id: d.rooms[i].id };
    }
    return null;
  }

  handleAt(p) {
    const s = store.selection;
    if (!s || s.kind !== 'wall') return null;
    const w = store.get('wall', s.id);
    if (!w) return null;
    const r = 22 / this.view.scale;
    if (dist(p, w.a) < r) return { wall: w, end: 'a' };
    if (dist(p, w.b) < r) return { wall: w, end: 'b' };
    return null;
  }

  nearestWall(p, maxD) {
    let best = null, bestD = maxD;
    for (const w of store.data.walls) {
      const pr = projectOnSegment(p, w.a, w.b);
      if (pr.d < bestD) { bestD = pr.d; best = { wall: w, t: pr.t * wallLength(w) }; }
    }
    return best;
  }

  // ---------- eventos ----------
  _bind() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', (e) => this._down(e));
    c.addEventListener('pointermove', (e) => this._move(e));
    c.addEventListener('pointerup', (e) => this._up(e));
    c.addEventListener('pointercancel', (e) => this._cancel(e));
    c.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !this.pointers.size) { this.hover = null; this.requestDraw(); } });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  _down(e) {
    this.canvas.setPointerCapture?.(e.pointerId);
    const s = this._pos(e);
    this.pointers.set(e.pointerId, s);
    if (this.pointers.size === 2) {
      // começa pinça: cancela a ação de um dedo
      if (this.gesture && this.gesture.undoTaken) {
        store.undo(); // desfaz arraste iniciado
        store.redoStack.length = 0;
      }
      const [p1, p2] = [...this.pointers.values()];
      this.gesture = { type: 'pinch', d: dist(p1, p2), mid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 } };
      this.preview = this.chain ? this.preview : null;
      this.requestDraw();
      return;
    }
    if (this.pointers.size > 2) return;
    if (e.button === 1 || e.button === 2) {
      this.gesture = { type: 'pan', last: s };
      return;
    }
    const w = this.toWorld(s.x, s.y);
    this.gesture = { type: 'tool', start: s, startW: w, last: s, moved: false };
    this._toolDown(w, s);
  }

  _move(e) {
    const s = this._pos(e);
    if (!this.pointers.has(e.pointerId)) {
      // mouse sem botão: pré-visualização
      if (e.pointerType === 'mouse') this._hover(this.toWorld(s.x, s.y));
      return;
    }
    this.pointers.set(e.pointerId, s);
    const g = this.gesture;
    if (!g) return;
    if (g.type === 'pinch' && this.pointers.size >= 2) {
      const [p1, p2] = [...this.pointers.values()];
      const d = dist(p1, p2);
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      this.view.ox += mid.x - g.mid.x;
      this.view.oy += mid.y - g.mid.y;
      if (g.d > 10) this.zoomAt(mid.x, mid.y, d / g.d);
      g.d = d; g.mid = mid;
      this.requestDraw();
      return;
    }
    if (g.type === 'pan') {
      this.view.ox += s.x - g.last.x;
      this.view.oy += s.y - g.last.y;
      g.last = s;
      this.requestDraw();
      return;
    }
    if (g.type === 'tool') {
      if (!g.moved && dist(s, g.start) > 6) g.moved = true;
      g.last = s;
      this._toolMove(this.toWorld(s.x, s.y), s, g);
    }
  }

  _up(e) {
    const s = this._pos(e);
    this.pointers.delete(e.pointerId);
    const g = this.gesture;
    if (!g) return;
    if (g.type === 'pinch') {
      if (this.pointers.size === 0) this.gesture = null;
      return;
    }
    if (g.type === 'tool') this._toolUp(this.toWorld(s.x, s.y), s, g);
    this.gesture = null;
    this.requestDraw();
  }

  _cancel(e) {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0) this.gesture = null;
  }

  _hover(w) {
    if (this.tool === 'wall' && this.chain) {
      const sp = this.snap(w, this.chain);
      this.preview = { a: this.chain, b: sp };
      this.snapInfo = sp;
    } else if (this.tool === 'wall' || this.tool === 'room' || this.tool === 'measure') {
      this.snapInfo = this.snap(w);
    } else if (this.tool === 'door' || this.tool === 'window') {
      const nw = this.nearestWall(w, 0.6);
      this.ghostOpening = nw ? { wall: nw.wall, t: nw.t } : null;
    } else {
      this.snapInfo = null;
    }
    this.requestDraw();
  }

  // ---------- ferramentas ----------
  _toolDown(w, s) {
    const g = this.gesture;
    switch (this.tool) {
      case 'select': {
        const h = this.handleAt(w);
        if (h) {
          store.checkpoint(); g.undoTaken = true;
          g.mode = 'handle';
          g.linked = store.endpointsAt(h.wall[h.end]);
          g.anchor = h.end === 'a' ? h.wall.b : h.wall.a;
          return;
        }
        const hit = this.hitTest(w);
        store.select(hit);
        if (!hit) { g.mode = 'pan'; return; }
        if (hit.kind === 'opening') {
          store.checkpoint(); g.undoTaken = true;
          g.mode = 'opening';
        } else if (hit.kind === 'wall') {
          store.checkpoint(); g.undoTaken = true;
          const wall = store.get('wall', hit.id);
          g.mode = 'wall';
          g.orig = { a: { ...wall.a }, b: { ...wall.b } };
          g.linkA = store.endpointsAt(wall.a).filter((x) => x.wall !== wall).map((x) => ({ ...x, orig: { ...x.wall[x.end] } }));
          g.linkB = store.endpointsAt(wall.b).filter((x) => x.wall !== wall).map((x) => ({ ...x, orig: { ...x.wall[x.end] } }));
        } else {
          g.mode = 'pan';
        }
        return;
      }
      case 'wall': {
        const sp = this.snap(w, this.chain);
        this.snapInfo = sp;
        if (this.chain) this.preview = { a: this.chain, b: sp };
        else g.first = sp;
        this.requestDraw();
        return;
      }
      case 'room':
      case 'measure': {
        g.first = this.snap(w);
        this.snapInfo = g.first;
        if (this.tool === 'measure') this.measure = { a: g.first, b: g.first };
        this.requestDraw();
        return;
      }
      case 'door':
      case 'window':
        this._hover(w);
        return;
      default:
    }
  }

  _toolMove(w, s, g) {
    switch (this.tool) {
      case 'select': {
        if (g.mode === 'pan') {
          const prev = g.prevS || g.start;
          this.view.ox += s.x - prev.x;
          this.view.oy += s.y - prev.y;
          g.prevS = s;
          this.requestDraw();
        } else if (g.mode === 'handle') {
          const sp = this.snap(w, g.anchor, g.linked);
          // não grudar no próprio ponto
          for (const l of g.linked) { l.wall[l.end] = { x: sp.x, y: sp.y }; }
          this.snapInfo = sp;
          store.clampOpenings();
          store.emit('drag');
        } else if (g.mode === 'opening') {
          const o = store.selected();
          const wall = o && store.get('wall', o.wallId);
          if (wall) {
            const L = wallLength(wall);
            const pr = projectOnSegment(w, wall.a, wall.b);
            const grid = store.data.settings.grid;
            o.t = Math.max(o.width / 2, Math.min(L - o.width / 2, round(pr.t * L, grid / 2)));
            store.emit('drag');
          }
        } else if (g.mode === 'wall' && g.moved) {
          const grid = store.data.settings.grid;
          const dx = round(w.x - g.startW.x, grid), dy = round(w.y - g.startW.y, grid);
          const wall = store.selected();
          if (!wall) return;
          wall.a = { x: g.orig.a.x + dx, y: g.orig.a.y + dy };
          wall.b = { x: g.orig.b.x + dx, y: g.orig.b.y + dy };
          for (const l of g.linkA) l.wall[l.end] = { ...wall.a };
          for (const l of g.linkB) l.wall[l.end] = { ...wall.b };
          store.clampOpenings();
          store.emit('drag');
        }
        return;
      }
      case 'wall': {
        const sp = this.snap(w, this.chain || g.first);
        this.snapInfo = sp;
        this.preview = { a: this.chain || g.first, b: sp };
        this.requestDraw();
        return;
      }
      case 'room': {
        const sp = this.snap(w);
        this.snapInfo = sp;
        this.preview = { room: { a: g.first, b: sp } };
        this.requestDraw();
        return;
      }
      case 'measure': {
        const sp = this.snap(w, g.first);
        this.snapInfo = sp;
        this.measure = { a: g.first, b: sp };
        this.requestDraw();
        return;
      }
      case 'door':
      case 'window':
        this._hover(w);
        return;
      default:
    }
  }

  _toolUp(w, s, g) {
    switch (this.tool) {
      case 'select': {
        if (g.undoTaken) {
          // se nada mudou, descarta o ponto de desfazer
          const last = store.undoStack[store.undoStack.length - 1];
          if (last === JSON.stringify(store.data)) store.undoStack.pop();
          else store.commit();
        }
        this.snapInfo = null;
        return;
      }
      case 'wall': {
        if (!this.chain) {
          const a = g.first;
          if (g.moved) {
            const b = this.snap(w, a);
            if (dist(a, b) >= 0.05) {
              store.mutate(() => store.addWall(a, b));
              this.chain = b;
            } else this.chain = a;
          } else this.chain = a;
          this.preview = null;
          this.onHint('Agora toque no próximo canto. Toque no mesmo ponto ou em "Concluir" para terminar.');
          return;
        }
        const a = this.chain;
        const b = this.snap(w, a);
        if (dist(a, b) < 0.05) { this.finishChain(); return; }
        store.mutate(() => store.addWall(a, b));
        // fechou um contorno? termina
        const closes = store.data.walls.filter((x) => samePoint(x.a, b) || samePoint(x.b, b)).length >= 2;
        if (closes) this.finishChain();
        else { this.chain = b; this.preview = null; }
        return;
      }
      case 'room': {
        const a = g.first, b = this.snap(w);
        this.preview = null;
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        const rw = Math.abs(b.x - a.x), rh = Math.abs(b.y - a.y);
        if (rw < 0.3 || rh < 0.3) return;
        const n = store.data.rooms.length + 1;
        store.mutate(() => {
          const p = [{ x, y }, { x: x + rw, y }, { x: x + rw, y: y + rh }, { x, y: y + rh }];
          for (let i = 0; i < 4; i++) {
            const pa = p[i], pb = p[(i + 1) % 4];
            const exists = store.data.walls.some((ww) => (samePoint(ww.a, pa) && samePoint(ww.b, pb)) || (samePoint(ww.a, pb) && samePoint(ww.b, pa)));
            if (!exists) store.addWall(pa, pb);
          }
          const room = { id: uid(), name: 'Cômodo ' + n, x, y, w: rw, h: rh, color: '#d8c7a3' };
          store.data.rooms.push(room);
          store.selection = { kind: 'room', id: room.id };
        });
        store.emit('select');
        return;
      }
      case 'door':
      case 'window': {
        const nw = this.nearestWall(w, 0.6);
        this.ghostOpening = null;
        if (!nw) { this.onHint('Toque mais perto de uma parede.'); return; }
        const L = wallLength(nw.wall);
        const isDoor = this.tool === 'door';
        const width = Math.min(isDoor ? 0.8 : 1.2, L);
        const o = {
          id: uid(), wallId: nw.wall.id, type: this.tool,
          t: Math.max(width / 2, Math.min(L - width / 2, round(nw.t, store.data.settings.grid / 2))),
          width, height: isDoor ? 2.1 : 1.1, sill: isDoor ? 0 : 1.0,
          flip: false, hingeEnd: false,
        };
        store.mutate((d) => d.openings.push(o));
        store.select({ kind: 'opening', id: o.id });
        return;
      }
      case 'erase': {
        const hit = this.hitTest(w);
        if (!hit) return;
        store.mutate(() => {
          if (hit.kind === 'wall') store.deleteWall(hit.id);
          else if (hit.kind === 'opening') store.deleteOpening(hit.id);
          else store.deleteRoom(hit.id);
        });
        return;
      }
      default:
    }
  }

  // ---------- desenho ----------
  requestDraw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this.draw(); });
  }

  draw() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    renderPlan(ctx, this.cssW, this.cssH, this.view, {
      selection: store.selection,
      editor: this,
    });
  }

  /** Gera PNG da planta inteira (fundo branco). */
  exportPNG() {
    const b = this.bounds();
    if (!b) return null;
    const pad = 1.2; // metros
    const scale = 100; // px por metro
    const W = Math.min(6000, Math.ceil((b.maxX - b.minX + pad * 2) * scale));
    const H = Math.min(6000, Math.ceil((b.maxY - b.minY + pad * 2) * scale));
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const view = { scale, ox: (pad - b.minX) * scale, oy: (pad - b.minY) * scale };
    renderPlan(ctx, W, H, view, { selection: null, editor: null, print: true });
    return cv;
  }
}

// ======================================================================
// Renderização da planta (reutilizada na exportação)
// ======================================================================
function renderPlan(ctx, W, H, view, { selection, editor, print }) {
  const d = store.data;
  const S = (p) => ({ x: p.x * view.scale + view.ox, y: p.y * view.scale + view.oy });

  ctx.fillStyle = print ? '#ffffff' : COLORS.bg;
  ctx.fillRect(0, 0, W, H);

  if (!print) drawGrid(ctx, W, H, view, d.settings.grid);

  // cômodos
  for (const r of d.rooms) {
    const p = S(r);
    const sel = selection && selection.kind === 'room' && selection.id === r.id;
    ctx.fillStyle = sel ? COLORS.roomSel : hexA(r.color || '#d8c7a3', 0.32);
    ctx.fillRect(p.x, p.y, r.w * view.scale, r.h * view.scale);
  }

  // paredes
  for (const w of d.walls) {
    const sel = selection && selection.kind === 'wall' && selection.id === w.id;
    drawWall(ctx, w, view, sel ? COLORS.wallSel : COLORS.wall, d.walls);
  }

  // aberturas
  for (const o of d.openings) {
    const w = d.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const sel = selection && selection.kind === 'opening' && selection.id === o.id;
    drawOpening(ctx, w, o, view, sel, wallsCenter(d.walls));
  }

  // nomes e áreas dos cômodos
  for (const r of d.rooms) {
    const c = S({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
    if (r.w * view.scale < 50 || r.h * view.scale < 30) continue;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.text;
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText(r.name, c.x, c.y - 9);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = '#555';
    ctx.fillText(fmtArea(r.w * r.h), c.x, c.y + 9);
  }

  // cotas
  if (d.settings.showDims && d.walls.length) {
    // cotas do lado de fora: afasta do centro do desenho
    let cx = 0, cy = 0;
    for (const w of d.walls) { cx += w.a.x + w.b.x; cy += w.a.y + w.b.y; }
    const center = { x: cx / (2 * d.walls.length), y: cy / (2 * d.walls.length) };
    for (const w of d.walls) drawDimension(ctx, w, view, false, center);
  }

  if (!editor) return;
  const ed = editor;

  // pontas da parede selecionada
  if (selection && selection.kind === 'wall') {
    const w = d.walls.find((x) => x.id === selection.id);
    if (w) for (const p of [w.a, w.b]) {
      const s = S(p);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 11, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = COLORS.wallSel;
      ctx.stroke();
    }
  }

  // fantasma de porta/janela
  if (ed.ghostOpening && (ed.tool === 'door' || ed.tool === 'window')) {
    const g = ed.ghostOpening;
    const L = wallLength(g.wall);
    const width = Math.min(ed.tool === 'door' ? 0.8 : 1.2, L);
    const t = Math.max(width / 2, Math.min(L - width / 2, g.t));
    ctx.globalAlpha = 0.55;
    drawOpening(ctx, g.wall, { type: ed.tool, t, width, flip: false, hingeEnd: false }, view, true);
    ctx.globalAlpha = 1;
  }

  // pré-visualização de parede
  if (ed.preview && ed.preview.a && ed.preview.b) {
    const { a, b } = ed.preview;
    const tmp = { a, b, thickness: d.settings.wallThickness };
    ctx.globalAlpha = 0.6;
    drawWall(ctx, tmp, view, COLORS.preview, []);
    ctx.globalAlpha = 1;
    drawDimension(ctx, tmp, view, true);
    const sb = S(b);
    bubble(ctx, sb.x, sb.y - 44, fmtM(dist(a, b)));
  }
  if (ed.preview && ed.preview.room) {
    const { a, b } = ed.preview.room;
    const p = S({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) });
    const rw = Math.abs(b.x - a.x), rh = Math.abs(b.y - a.y);
    ctx.fillStyle = 'rgba(31,111,235,0.12)';
    ctx.strokeStyle = COLORS.preview;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.fillRect(p.x, p.y, rw * view.scale, rh * view.scale);
    ctx.strokeRect(p.x, p.y, rw * view.scale, rh * view.scale);
    ctx.setLineDash([]);
    const sb = S(b);
    bubble(ctx, sb.x, sb.y - 44, `${fmtM(rw)} × ${fmtM(rh)} = ${fmtArea(rw * rh)}`);
  }

  // ponto inicial da sequência
  if (ed.tool === 'wall' && ed.chain) {
    const s = S(ed.chain);
    ctx.beginPath();
    ctx.arc(s.x, s.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.preview;
    ctx.fill();
  }

  // trena
  if (ed.measure) {
    const a = S(ed.measure.a), b = S(ed.measure.b);
    ctx.strokeStyle = '#7c3aed';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 5]);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.setLineDash([]);
    for (const p of [a, b]) { ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fillStyle = '#7c3aed'; ctx.fill(); }
    const m = dist(ed.measure.a, ed.measure.b);
    if (m > 0) bubble(ctx, (a.x + b.x) / 2, (a.y + b.y) / 2 - 26, fmtM(m), '#7c3aed');
  }

  // indicador do ímã
  if (ed.snapInfo && ed.tool !== 'select' && ed.tool !== 'erase') {
    const s = S(ed.snapInfo);
    ctx.strokeStyle = ed.snapInfo.type === 'ponto' ? COLORS.snap : ed.snapInfo.type === 'parede' ? '#0891b2' : '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (ed.snapInfo.type === 'ponto') ctx.arc(s.x, s.y, 9, 0, Math.PI * 2);
    else { ctx.moveTo(s.x - 9, s.y); ctx.lineTo(s.x + 9, s.y); ctx.moveTo(s.x, s.y - 9); ctx.lineTo(s.x, s.y + 9); }
    ctx.stroke();
  }

  drawScaleBar(ctx, W, H, view);
}

function hexA(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function niceStep(minMeters) {
  const steps = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100];
  return steps.find((s) => s >= minMeters) || 100;
}

function drawGrid(ctx, W, H, view, grid) {
  const minor = grid * view.scale >= 9 ? grid : niceStep(10 / view.scale);
  const major = minor >= 1 ? minor * 5 : 1;
  const x0 = Math.floor(-view.ox / view.scale / minor) * minor;
  const y0 = Math.floor(-view.oy / view.scale / minor) * minor;
  const x1 = (W - view.ox) / view.scale, y1 = (H - view.oy) / view.scale;
  ctx.lineWidth = 1;
  for (const pass of ['minor', 'major']) {
    ctx.strokeStyle = pass === 'minor' ? COLORS.gridMinor : COLORS.gridMajor;
    ctx.beginPath();
    for (let x = x0; x <= x1; x += minor) {
      const isMajor = Math.abs(x / major - Math.round(x / major)) < 1e-6;
      if ((pass === 'major') !== isMajor) continue;
      const sx = Math.round(x * view.scale + view.ox) + 0.5;
      ctx.moveTo(sx, 0); ctx.lineTo(sx, H);
    }
    for (let y = y0; y <= y1; y += minor) {
      const isMajor = Math.abs(y / major - Math.round(y / major)) < 1e-6;
      if ((pass === 'major') !== isMajor) continue;
      const sy = Math.round(y * view.scale + view.oy) + 0.5;
      ctx.moveTo(0, sy); ctx.lineTo(W, sy);
    }
    ctx.stroke();
  }
  // eixos
  ctx.strokeStyle = COLORS.axis;
  ctx.beginPath();
  ctx.moveTo(view.ox + 0.5, 0); ctx.lineTo(view.ox + 0.5, H);
  ctx.moveTo(0, view.oy + 0.5); ctx.lineTo(W, view.oy + 0.5);
  ctx.stroke();
}

function drawScaleBar(ctx, W, H, view) {
  const m = niceStep(90 / view.scale);
  const px = m * view.scale;
  const x = 16, y = H - 22;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(x - 8, y - 22, px + 70, 34);
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y - 6); ctx.lineTo(x, y); ctx.lineTo(x + px, y); ctx.lineTo(x + px, y - 6);
  ctx.stroke();
  ctx.fillStyle = '#222';
  ctx.font = '12px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(m >= 1 ? `${m} m` : `${Math.round(m * 100)} cm`, x + px + 8, y);
  ctx.fillText(`grade: ${Math.round(store.data.settings.grid * 100)} cm`, x, y - 10);
}

function wallPolygon(w) {
  const u = wallDir(w);
  const n = { x: -u.y, y: u.x };
  const h = (w.thickness || 0.15) / 2;
  return [
    { x: w.a.x + n.x * h, y: w.a.y + n.y * h },
    { x: w.b.x + n.x * h, y: w.b.y + n.y * h },
    { x: w.b.x - n.x * h, y: w.b.y - n.y * h },
    { x: w.a.x - n.x * h, y: w.a.y - n.y * h },
  ];
}

function drawWall(ctx, w, view, color, walls) {
  const S = (p) => ({ x: p.x * view.scale + view.ox, y: p.y * view.scale + view.oy });
  const poly = wallPolygon(w).map(S);
  ctx.fillStyle = color;
  ctx.beginPath();
  poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fill();
  // cantos: círculo para unir paredes conectadas
  const r = ((w.thickness || 0.15) / 2) * view.scale;
  for (const p of [w.a, w.b]) {
    const connected = walls.some((o) => o !== w && (samePoint(o.a, p) || samePoint(o.b, p)));
    if (!connected) continue;
    const s = S(p);
    ctx.fillRect(s.x - r, s.y - r, r * 2, r * 2);
  }
}

function wallsCenter(walls) {
  if (!walls.length) return null;
  let cx = 0, cy = 0;
  for (const w of walls) { cx += w.a.x + w.b.x; cy += w.a.y + w.b.y; }
  return { x: cx / (2 * walls.length), y: cy / (2 * walls.length) };
}

function drawOpening(ctx, w, o, view, sel, center = null) {
  const S = (p) => ({ x: p.x * view.scale + view.ox, y: p.y * view.scale + view.oy });
  const u = wallDir(w);
  const n = { x: -u.y, y: u.x };
  const h = (w.thickness || 0.15) / 2 + 0.01;
  const s0 = o.t - o.width / 2, s1 = o.t + o.width / 2;
  const P = (along, across) => S({ x: w.a.x + u.x * along + n.x * across, y: w.a.y + u.y * along + n.y * across });
  // recorte
  const c = [P(s0, h), P(s1, h), P(s1, -h), P(s0, -h)];
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  c.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fill();
  const stroke = sel ? COLORS.wallSel : '#333';
  ctx.strokeStyle = stroke;
  ctx.lineWidth = sel ? 2.5 : 1.5;
  if (o.type === 'window') {
    ctx.fillStyle = sel ? 'rgba(31,111,235,0.25)' : hexA(COLORS.window, 0.5);
    ctx.fill();
    ctx.stroke();
    const m0 = P(s0, 0), m1 = P(s1, 0);
    ctx.beginPath(); ctx.moveTo(m0.x, m0.y); ctx.lineTo(m1.x, m1.y); ctx.stroke();
  } else {
    // batentes
    ctx.beginPath();
    let a = P(s0, h), b = P(s0, -h); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    a = P(s1, h); b = P(s1, -h); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.stroke();
    // folha e arco de abertura
    const side = o.flip ? -1 : 1;
    const hingeAlong = o.hingeEnd ? s1 : s0;
    const freeAlong = o.hingeEnd ? s0 : s1;
    const hinge = P(hingeAlong, side * h);
    const leafEnd = P(hingeAlong, side * (h + o.width));
    const free = P(freeAlong, side * h);
    ctx.beginPath();
    ctx.moveTo(hinge.x, hinge.y); ctx.lineTo(leafEnd.x, leafEnd.y);
    ctx.lineWidth = sel ? 3 : 2;
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    const r = o.width * view.scale;
    const a1 = Math.atan2(leafEnd.y - hinge.y, leafEnd.x - hinge.x);
    const a2 = Math.atan2(free.y - hinge.y, free.x - hinge.x);
    let diff = a2 - a1;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    ctx.arc(hinge.x, hinge.y, r, a1, a2, diff < 0);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // largura da abertura
  if (o.width * view.scale > 40 && o.id) {
    // rótulo do lado de dentro (as cotas ficam do lado de fora)
    let sideSign = -1;
    if (center) {
      const mx = w.a.x + u.x * o.t - center.x, my = w.a.y + u.y * o.t - center.y;
      sideSign = mx * n.x + my * n.y > 0 ? -1 : 1;
    }
    const mid = P(o.t, sideSign * (h + 12 / view.scale));
    ctx.save();
    ctx.translate(mid.x, mid.y);
    let ang = Math.atan2(u.y, u.x);
    if (ang > Math.PI / 2 || ang <= -Math.PI / 2) ang += Math.PI;
    ctx.rotate(ang);
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0e7490';
    ctx.fillText(`${o.type === 'door' ? 'P' : 'J'} ${Math.round(o.width * 100)}`, 0, 0);
    ctx.restore();
  }
}

function drawDimension(ctx, w, view, live = false, center = null) {
  const L = wallLength(w);
  if (L * view.scale < 34) return;
  const u = wallDir(w);
  let n = { x: -u.y, y: u.x };
  if (center) {
    const mx = (w.a.x + w.b.x) / 2 - center.x, my = (w.a.y + w.b.y) / 2 - center.y;
    if (mx * n.x + my * n.y < 0) n = { x: -n.x, y: -n.y };
  }
  const off = ((w.thickness || 0.15) / 2) * view.scale + 16;
  const a = { x: w.a.x * view.scale + view.ox + n.x * off, y: w.a.y * view.scale + view.oy + n.y * off };
  const b = { x: w.b.x * view.scale + view.ox + n.x * off, y: w.b.y * view.scale + view.oy + n.y * off };
  ctx.strokeStyle = live ? COLORS.preview : COLORS.dim;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
  // marcas a 45°
  for (const p of [a, b]) {
    ctx.moveTo(p.x - (u.x - n.x) * 5, p.y - (u.y - n.y) * 5);
    ctx.lineTo(p.x + (u.x - n.x) * 5, p.y + (u.y - n.y) * 5);
    ctx.moveTo(p.x - n.x * 8, p.y - n.y * 8);
    ctx.lineTo(p.x + n.x * 3, p.y + n.y * 3);
  }
  ctx.stroke();
  const txt = fmtM(L);
  ctx.save();
  ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
  let ang = Math.atan2(u.y, u.x);
  if (ang > Math.PI / 2 || ang <= -Math.PI / 2) ang += Math.PI;
  ctx.rotate(ang);
  ctx.font = '600 12px system-ui, sans-serif';
  const tw = ctx.measureText(txt).width;
  ctx.fillStyle = live ? 'rgba(255,255,255,0.95)' : 'rgba(251,250,247,0.92)';
  ctx.fillRect(-tw / 2 - 3, -8, tw + 6, 16);
  ctx.fillStyle = live ? COLORS.preview : COLORS.dim;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(txt, 0, 0);
  ctx.restore();
}

function bubble(ctx, x, y, text, color = COLORS.preview) {
  ctx.font = '600 15px system-ui, sans-serif';
  const tw = ctx.measureText(text).width;
  const w = tw + 18, h = 28;
  ctx.fillStyle = color;
  roundRect(ctx, x - w / 2, y - h / 2, w, h, 8);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 1);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
