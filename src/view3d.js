// Visualização 3D: extrusão das paredes com portas e janelas
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { store } from './store.js';
import { samePoint, wallLength } from './geom.js';

export class View3D {
  constructor(container) {
    this.container = container;
    this.active = false;
    this.dirty = true;
    this.fitted = false;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = 'none';
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#dfe9f3');
    this.scene = scene;

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 500);
    this.camera.position.set(8, 10, 12);

    const controls = new OrbitControls(this.camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 1;
    controls.maxDistance = 200;
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.addEventListener('change', () => this.requestRender());
    this.controls = controls;

    scene.add(new THREE.HemisphereLight('#ffffff', '#b8a98c', 1.6));
    const sun = new THREE.DirectionalLight('#fff6e8', 1.8);
    sun.position.set(15, 25, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    scene.add(sun);
    scene.add(sun.target);
    this.sun = sun;

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: '#cfd8c4', roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.01;
    ground.receiveShadow = true;
    scene.add(ground);

    this.grid = new THREE.GridHelper(100, 100, '#9aa58e', '#b4bea8');
    this.grid.position.y = 0.001;
    scene.add(this.grid);

    this.model = new THREE.Group();
    scene.add(this.model);

    this.mats = {
      wall: new THREE.MeshStandardMaterial({ color: '#f3efe7', roughness: 0.9 }),
      wallTop: new THREE.MeshStandardMaterial({ color: '#8a8378', roughness: 0.9 }),
      door: new THREE.MeshStandardMaterial({ color: '#8b5a2b', roughness: 0.7 }),
      frame: new THREE.MeshStandardMaterial({ color: '#6b4423', roughness: 0.7 }),
      glass: new THREE.MeshStandardMaterial({ color: '#9fd3f5', transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.1 }),
      winFrame: new THREE.MeshStandardMaterial({ color: '#fafafa', roughness: 0.5 }),
    };

    store.on(() => { this.dirty = true; if (this.active) this.requestRender(); });
    this._loop = this._loop.bind(this);
  }

  setActive(on) {
    this.active = on;
    if (on) {
      this.resize();
      if (this.dirty) this.rebuild();
      if (!this.fitted) this.fit();
      this.requestRender();
    }
  }

  resize() {
    const r = this.container.getBoundingClientRect();
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  requestRender() {
    if (!this.active || this._raf) return;
    this._raf = requestAnimationFrame(this._loop);
  }

  _loop() {
    this._raf = 0;
    if (!this.active) return;
    if (this.dirty) this.rebuild();
    const moving = this.controls.update();
    this.renderer.render(this.scene, this.camera);
    if (moving) this.requestRender();
  }

  bounds() {
    const box = new THREE.Box3();
    for (const w of store.data.walls) {
      box.expandByPoint(new THREE.Vector3(w.a.x, 0, w.a.y));
      box.expandByPoint(new THREE.Vector3(w.b.x, w.height || 2.7, w.b.y));
    }
    for (const r of store.data.rooms) {
      box.expandByPoint(new THREE.Vector3(r.x, 0, r.y));
      box.expandByPoint(new THREE.Vector3(r.x + r.w, 0, r.y + r.h));
    }
    return box;
  }

  fit(view = 'iso') {
    this.controls.minDistance = 1;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    const box = this.bounds();
    if (box.isEmpty()) {
      this.controls.target.set(0, 0, 0);
      this.camera.position.set(8, 10, 12);
    } else {
      const c = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const r = Math.max(size.x, size.z, 3);
      c.y = 0.5;
      this.controls.target.copy(c);
      if (view === 'top') this.camera.position.set(c.x, r * 1.6 + 2, c.z + 0.01);
      else this.camera.position.set(c.x + r * 0.7, r * 0.9 + 2, c.z + r * 1.0);
      // sombra cobre o modelo
      const s = this.sun.shadow.camera;
      s.left = -r; s.right = r; s.top = r; s.bottom = -r; s.near = 1; s.far = 80;
      s.updateProjectionMatrix();
      this.sun.position.set(c.x + 12, 25, c.z + 8);
      this.sun.target.position.copy(c);
    }
    this.fitted = true;
    this.controls.update();
    this.requestRender();
  }

  /** Câmera na altura dos olhos, dentro do maior cômodo (gire para olhar em volta). */
  eyeLevel() {
    const rooms = store.data.rooms;
    let c;
    if (rooms.length) {
      const r = rooms.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a));
      c = new THREE.Vector3(r.x + r.w / 2, 1.6, r.y + r.h / 2);
    } else {
      const box = this.bounds();
      c = box.isEmpty() ? new THREE.Vector3(0, 1.6, 0) : box.getCenter(new THREE.Vector3());
      c.y = 1.6;
    }
    this.controls.minDistance = 0.05;
    this.controls.maxPolarAngle = Math.PI * 0.95;
    this.controls.target.copy(c);
    this.camera.position.set(c.x - 0.15, 1.6, c.z + 0.001);
    this.controls.update();
    this.requestRender();
  }

  clearModel() {
    for (const child of [...this.model.children]) {
      this.model.remove(child);
      child.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    for (const k of Object.keys(this._roomMats || {})) this._roomMats[k].dispose();
    this._roomMats = {};
  }

  rebuild() {
    this.dirty = false;
    this.clearModel();
    const d = store.data;

    // pisos dos cômodos
    for (const r of d.rooms) {
      const color = r.color || '#d8c7a3';
      if (!this._roomMats[color]) this._roomMats[color] = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
      const floor = new THREE.Mesh(new THREE.BoxGeometry(r.w, 0.02, r.h), this._roomMats[color]);
      floor.position.set(r.x + r.w / 2, 0.01, r.y + r.h / 2);
      floor.receiveShadow = true;
      this.model.add(floor);
    }

    for (const w of d.walls) this.model.add(this.buildWall(w, d));
    this.renderer.shadowMap.needsUpdate = true;
  }

  buildWall(w, d) {
    const g = new THREE.Group();
    const L = wallLength(w);
    if (L < 0.01) return g;
    const T = w.thickness || 0.15;
    const H = w.height || 2.7;
    const connected = (p) => d.walls.some((o) => o !== w && (samePoint(o.a, p) || samePoint(o.b, p)));
    const extA = connected(w.a) ? T / 2 : 0;
    const extB = connected(w.b) ? T / 2 : 0;

    g.position.set(w.a.x, 0, w.a.y);
    g.rotation.y = -Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);

    const box = (x0, x1, y0, y1, mat, depth = T, z = 0) => {
      if (x1 - x0 < 0.001 || y1 - y0 < 0.001) return null;
      const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, depth), mat);
      m.position.set((x0 + x1) / 2, (y0 + y1) / 2, z);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };

    const ops = d.openings
      .filter((o) => o.wallId === w.id)
      .map((o) => ({ ...o, s0: Math.max(0, o.t - o.width / 2), s1: Math.min(L, o.t + o.width / 2) }))
      .sort((a, b) => a.s0 - b.s0);

    let cursor = -extA;
    for (const o of ops) {
      const s0 = Math.max(cursor, o.s0);
      box(cursor, s0, 0, H, this.mats.wall);
      const sill = o.type === 'door' ? 0 : Math.max(0, o.sill ?? 1);
      const top = Math.min(H, sill + (o.height || (o.type === 'door' ? 2.1 : 1.1)));
      box(s0, o.s1, 0, sill, this.mats.wall);
      box(s0, o.s1, top, H, this.mats.wall);
      const ow = o.s1 - s0;
      if (o.type === 'door') {
        // folha entreaberta
        const leafW = ow - 0.02;
        const pivot = new THREE.Group();
        const hingeAtEnd = !!o.hingeEnd;
        const side = o.flip ? -1 : 1; // lado de abertura (z local = normal da parede)
        pivot.position.set(hingeAtEnd ? o.s1 - 0.01 : s0 + 0.01, 0, side * (T / 2));
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, top - 0.01, 0.04), this.mats.door);
        leaf.position.set((hingeAtEnd ? -1 : 1) * leafW / 2, (top - 0.01) / 2, 0);
        leaf.castShadow = true;
        pivot.add(leaf);
        pivot.rotation.y = -side * (hingeAtEnd ? -1 : 1) * (Math.PI / 180) * 65;
        g.add(pivot);
        // batente
        box(s0, s0 + 0.04, 0, top, this.mats.frame, T + 0.02);
        box(o.s1 - 0.04, o.s1, 0, top, this.mats.frame, T + 0.02);
        box(s0, o.s1, top - 0.04, top, this.mats.frame, T + 0.02);
      } else {
        box(s0, o.s1, sill, top, this.mats.glass, 0.02);
        const f = 0.05;
        box(s0, s0 + f, sill, top, this.mats.winFrame, T * 0.6);
        box(o.s1 - f, o.s1, sill, top, this.mats.winFrame, T * 0.6);
        box(s0, o.s1, sill, sill + f, this.mats.winFrame, T + 0.04);
        box(s0, o.s1, top - f, top, this.mats.winFrame, T * 0.6);
        box((s0 + o.s1) / 2 - f / 2, (s0 + o.s1) / 2 + f / 2, sill, top, this.mats.winFrame, T * 0.4);
      }
      cursor = o.s1;
    }
    box(cursor, L + extB, 0, H, this.mats.wall);
    return g;
  }

  screenshot() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement;
  }
}
