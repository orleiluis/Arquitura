// Projeto de exemplo: casa térrea 10 m × 8 m
import { newProject, uid } from './store.js';

export function exampleProject() {
  const p = newProject();
  p.name = 'Casa exemplo';
  const W = (ax, ay, bx, by, t = 0.15) => {
    const w = { id: uid(), a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness: t, height: 2.7 };
    p.walls.push(w);
    return w;
  };
  const front = W(0, 0, 10, 0);
  W(10, 0, 10, 8);
  const back = W(10, 8, 0, 8);
  const left = W(0, 8, 0, 0);
  const midA = W(6, 0, 6, 5, 0.12);
  W(6, 5, 6, 8, 0.12);
  const hall1 = W(0, 5, 6, 5, 0.12);
  const hall2 = W(6, 5, 10, 5, 0.12);
  W(4, 5, 4, 8, 0.12);

  const O = (wall, type, t, width, extra = {}) => p.openings.push({
    id: uid(), wallId: wall.id, type, t, width,
    height: type === 'door' ? 2.1 : 1.1, sill: type === 'door' ? 0 : 1.0,
    flip: false, hingeEnd: false, ...extra,
  });
  O(front, 'door', 3, 0.9);
  O(front, 'window', 8, 1.2);
  O(left, 'window', 5.5, 1.5);
  O(back, 'window', 8, 1.2);
  O(back, 'window', 2, 1.2);
  O(back, 'window', 5, 0.6, { sill: 1.5, height: 0.6 });
  O(hall1, 'door', 2, 0.8);
  O(hall1, 'door', 5, 0.7);
  O(hall2, 'door', 2, 0.8);
  O(midA, 'door', 2.5, 0.9);

  const R = (name, x, y, w, h, color) => p.rooms.push({ id: uid(), name, x, y, w, h, color });
  R('Sala', 0, 0, 6, 5, '#b5835a');
  R('Cozinha', 6, 0, 4, 5, '#c9c9c9');
  R('Quarto 1', 0, 5, 4, 3, '#d8c7a3');
  R('Banheiro', 4, 5, 2, 3, '#9db4c0');
  R('Quarto 2', 6, 5, 4, 3, '#d8c7a3');
  return p;
}
