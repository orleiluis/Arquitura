// Funções geométricas (unidades em metros)

export const EPS = 0.001;

export function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function samePoint(a, b, tol = EPS) {
  return Math.abs(a.x - b.x) < tol && Math.abs(a.y - b.y) < tol;
}

export function wallLength(w) {
  return dist(w.a, w.b);
}

export function wallDir(w) {
  const L = wallLength(w) || 1;
  return { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
}

/** Projeta p sobre o segmento a-b. Retorna t (0..1), distância e ponto. */
export function projectOnSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  let t = L2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  const q = { x: a.x + dx * t, y: a.y + dy * t };
  return { t, d: dist(p, q), point: q };
}

export function round(v, step) {
  return Math.round(v / step) * step;
}

const nf2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Formata metros: "3,45 m" */
export function fmtM(m) {
  return nf2.format(m) + ' m';
}

export function fmtArea(m2) {
  return nf2.format(m2) + ' m²';
}

export function fmtNum(v, digits = 2) {
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits }).format(v);
}

/** Lê número digitado com vírgula ou ponto. */
export function parseNum(s) {
  if (typeof s === 'number') return s;
  const v = parseFloat(String(s).trim().replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) ? v : NaN;
}

export function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

export function pointInRect(p, r) {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}
