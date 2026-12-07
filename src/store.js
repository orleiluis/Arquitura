// Estado do projeto, desfazer/refazer e gravação automática
import { samePoint } from './geom.js';

const KEY = 'planta3d:projeto:v1';

export function uid() {
  return Math.random().toString(36).slice(2, 10);
}

export function defaultSettings() {
  return { grid: 0.1, wallThickness: 0.15, wallHeight: 2.7, snapAngle: true, showDims: true };
}

export function newProject() {
  return { version: 1, name: 'Minha casa', walls: [], openings: [], rooms: [], settings: defaultSettings() };
}

function normalize(p) {
  const d = newProject();
  if (!p || typeof p !== 'object') return d;
  return {
    version: 1,
    name: typeof p.name === 'string' ? p.name : d.name,
    walls: Array.isArray(p.walls) ? p.walls : [],
    openings: Array.isArray(p.openings) ? p.openings : [],
    rooms: Array.isArray(p.rooms) ? p.rooms : [],
    settings: { ...d.settings, ...(p.settings || {}) },
  };
}

class Store {
  constructor() {
    this.data = newProject();
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.selection = null; // {kind:'wall'|'opening'|'room', id}
    this._saveTimer = null;
    this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.data = normalize(JSON.parse(raw));
    } catch (e) {
      console.warn('Falha ao carregar projeto', e);
    }
  }

  save() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) { console.warn(e); }
    }, 300);
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  emit(reason = 'change') {
    for (const fn of this.listeners) fn(reason);
  }

  /** Guarda o estado atual para poder desfazer. */
  checkpoint() {
    this.undoStack.push(JSON.stringify(this.data));
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  /** Aplica uma mudança com desfazer. */
  mutate(fn) {
    this.checkpoint();
    fn(this.data);
    this.commit();
  }

  commit() {
    this.cleanSelection();
    this.save();
    this.emit('change');
  }

  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(JSON.stringify(this.data));
    this.data = JSON.parse(this.undoStack.pop());
    this.commit();
  }

  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(JSON.stringify(this.data));
    this.data = JSON.parse(this.redoStack.pop());
    this.commit();
  }

  replace(project) {
    this.checkpoint();
    this.data = normalize(project);
    this.selection = null;
    this.commit();
    this.emit('replace');
  }

  select(sel) {
    this.selection = sel;
    this.emit('select');
  }

  cleanSelection() {
    const s = this.selection;
    if (s && !this.get(s.kind, s.id)) this.selection = null;
  }

  get(kind, id) {
    const list = kind === 'wall' ? this.data.walls : kind === 'opening' ? this.data.openings : this.data.rooms;
    return list.find((o) => o.id === id);
  }

  selected() {
    const s = this.selection;
    return s ? this.get(s.kind, s.id) : null;
  }

  // ---- operações ----

  addWall(a, b) {
    const s = this.data.settings;
    const w = { id: uid(), a: { ...a }, b: { ...b }, thickness: s.wallThickness, height: s.wallHeight };
    this.data.walls.push(w);
    return w;
  }

  deleteWall(id) {
    this.data.walls = this.data.walls.filter((w) => w.id !== id);
    this.data.openings = this.data.openings.filter((o) => o.wallId !== id);
  }

  deleteOpening(id) {
    this.data.openings = this.data.openings.filter((o) => o.id !== id);
  }

  deleteRoom(id) {
    this.data.rooms = this.data.rooms.filter((r) => r.id !== id);
  }

  deleteSelected() {
    const s = this.selection;
    if (!s) return;
    this.mutate(() => {
      if (s.kind === 'wall') this.deleteWall(s.id);
      else if (s.kind === 'opening') this.deleteOpening(s.id);
      else this.deleteRoom(s.id);
    });
    this.selection = null;
    this.emit('select');
  }

  /** Lista de extremidades {wall, end:'a'|'b'} coincidentes com p. */
  endpointsAt(p, tol = 0.002) {
    const out = [];
    for (const w of this.data.walls) {
      if (samePoint(w.a, p, tol)) out.push({ wall: w, end: 'a' });
      if (samePoint(w.b, p, tol)) out.push({ wall: w, end: 'b' });
    }
    return out;
  }

  /** Mantém as aberturas dentro das paredes após mudar tamanhos. */
  clampOpenings() {
    for (const o of this.data.openings) {
      const w = this.data.walls.find((x) => x.id === o.wallId);
      if (!w) continue;
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      o.width = Math.min(o.width, Math.max(0.2, L));
      o.t = Math.max(o.width / 2, Math.min(L - o.width / 2, o.t));
    }
  }
}

export const store = new Store();
