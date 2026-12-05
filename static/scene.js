/* Three.js: animated 3D background (floating groceries) + 3D live stock tower */
(function () {
  if (!window.THREE) { window.Scene3D = { setStock() {}, burst() {} }; return; }
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------------------------------------------------------------- background
  const canvas = document.getElementById("bg3d");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x070b1a, 0.045);
  const cam = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
  cam.position.set(0, 0, 16);
  scene.add(new THREE.AmbientLight(0x6070c0, 0.9));
  const key = new THREE.PointLight(0x5b8cff, 2.2, 60); key.position.set(8, 10, 10); scene.add(key);
  const rim = new THREE.PointLight(0x23d5ab, 1.8, 60); rim.position.set(-10, -6, 6); scene.add(rim);

  const mat = (c, e = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: .45, metalness: .25, emissive: c, emissiveIntensity: e });
  function sack(color) {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.8, 24, 16), mat(color, .08)); b.scale.set(1, 1.25, .75); g.add(b);
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.5, 16), mat(color, .08)); t.position.y = 1.1; g.add(t);
    return g;
  }
  function carton(color) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.4, 0.8), mat(color, .1)));
    const r = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.45, 4), mat(0xffffff, .05)); r.position.y = 0.92; r.rotation.y = Math.PI / 4; g.add(r);
    return g;
  }
  function egg() {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 18), mat(0xf5e1c0, .06)); m.scale.set(1, 1.3, 1); return m;
  }
  function crate() {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.9, 1.0), mat(0x8a5a2b, .05)));
    const w = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.32, 0.92, 1.02)), new THREE.LineBasicMaterial({ color: 0x23d5ab }));
    g.add(w); return g;
  }
  const makers = [() => sack(0xe8d7a8), () => sack(0xffffff), () => carton(0x5b8cff), () => carton(0x23d5ab), egg, egg, crate];
  const floaters = [];
  for (let i = 0; i < 26; i++) {
    const o = makers[i % makers.length]();
    o.position.set((Math.random() - .5) * 34, (Math.random() - .5) * 20, -Math.random() * 18 - 2);
    o.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    o.userData = { s: Math.random() * .6 + .2, r: (Math.random() - .5) * .01, ph: Math.random() * 6 };
    scene.add(o); floaters.push(o);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(7, 0.05, 8, 140), new THREE.MeshBasicMaterial({ color: 0x5b8cff, transparent: true, opacity: .35 }));
  ring.position.z = -8; scene.add(ring);
  const ring2 = ring.clone(); ring2.material = ring.material.clone(); ring2.material.color.set(0x23d5ab); ring2.scale.setScalar(1.3); scene.add(ring2);

  // particles
  const N = 900, pos = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) pos[i] = (Math.random() - .5) * 60;
  const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0x9fb6ff, size: .06, transparent: true, opacity: .8 }));
  scene.add(pts);

  // burst effect on events
  const bursts = [];
  function burst(color = 0x23d5ab) {
    const n = 120, p = new Float32Array(n * 3), v = [];
    for (let i = 0; i < n; i++) { v.push(new THREE.Vector3((Math.random() - .5), (Math.random() - .5), (Math.random() - .5)).multiplyScalar(.35)); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    const m = new THREE.Points(g, new THREE.PointsMaterial({ color, size: .14, transparent: true, opacity: 1 }));
    m.position.set(-4, 0, 4); scene.add(m); bursts.push({ m, v, life: 1 });
  }

  let mx = 0, my = 0;
  addEventListener("pointermove", e => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; });
  function resize() { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
  addEventListener("resize", resize); resize();

  const clock = new THREE.Clock();
  (function loop() {
    const t = clock.getElapsedTime();
    floaters.forEach(o => {
      o.rotation.x += o.userData.r + .002; o.rotation.y += o.userData.r * 1.5 + .003;
      o.position.y += Math.sin(t * o.userData.s + o.userData.ph) * .006;
    });
    ring.rotation.set(t * .1, t * .15, 0); ring2.rotation.set(-t * .08, t * .1, t * .05);
    pts.rotation.y = t * .02;
    cam.position.x += (mx * 4 - cam.position.x) * .04; cam.position.y += (-my * 3 - cam.position.y) * .04;
    cam.lookAt(0, 0, -4);
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i], a = b.m.geometry.attributes.position;
      for (let k = 0; k < b.v.length; k++) { a.array[k * 3] += b.v[k].x; a.array[k * 3 + 1] += b.v[k].y; a.array[k * 3 + 2] += b.v[k].z; }
      a.needsUpdate = true; b.life -= .02; b.m.material.opacity = b.life;
      if (b.life <= 0) { scene.remove(b.m); bursts.splice(i, 1); }
    }
    renderer.render(scene, cam);
    if (!reduce) requestAnimationFrame(loop);
  })();

  // ---------------------------------------------------------------- 3D stock tower
  const host = document.getElementById("tower");
  const tr = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  tr.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.appendChild(tr.domElement);
  const ts = new THREE.Scene(), tc = new THREE.PerspectiveCamera(45, 2, .1, 100);
  tc.position.set(0, 5.2, 11); tc.lookAt(0, 2, 0);
  ts.add(new THREE.AmbientLight(0x8090ff, .8));
  const tl = new THREE.DirectionalLight(0xffffff, 1.1); tl.position.set(5, 10, 7); ts.add(tl);
  const root = new THREE.Group(); ts.add(root);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(6, 6.3, .3, 64), new THREE.MeshStandardMaterial({ color: 0x18214a, metalness: .6, roughness: .3 }));
  base.position.y = -.15; root.add(base);
  const grid = new THREE.PolarGridHelper(6, 12, 6, 64, 0x2c3d8a, 0x2c3d8a); grid.position.y = .01; root.add(grid);
  const bars = {};

  function label(text, color) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 96;
    const x = c.getContext("2d"); x.font = "600 30px Outfit, sans-serif"; x.textAlign = "center"; x.fillStyle = color;
    text.split("\n").forEach((l, i) => x.fillText(l, 128, 38 + i * 36));
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
    s.scale.set(2.2, .82, 1); return s;
  }

  function setStock(products) {
    const max = Math.max(1, ...products.map(p => +p.stock));
    const n = products.length;
    products.forEach((p, i) => {
      const col = p.alert === "out" ? 0xff5d73 : p.alert === "low" ? 0xffb547 : 0x23d5ab;
      let b = bars[p.sku];
      if (!b) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(.9, 1, .9), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: .35, metalness: .3, roughness: .35 }));
        const ang = (i / n) * Math.PI * 2, r = 3.8;
        mesh.position.set(Math.cos(ang) * r, 0, Math.sin(ang) * r);
        mesh.scale.y = .01; root.add(mesh);
        b = bars[p.sku] = { mesh, target: .01, lab: null };
      }
      b.mesh.material.color.set(col); b.mesh.material.emissive.set(col);
      b.target = Math.max(.08, (p.stock / max) * 4.5);
      if (b.lab) b.mesh.parent.remove(b.lab);
      b.lab = label(`${p.sku}\n${(+p.stock).toString()} ${p.unit}`, p.alert === "out" ? "#ff8a9a" : "#e8ecff");
      root.add(b.lab); b.lab.userData.bar = b;
    });
  }

  let rotY = 0, drag = false, lx = 0, vel = .004;
  host.addEventListener("pointerdown", e => { drag = true; lx = e.clientX; host.setPointerCapture(e.pointerId); });
  host.addEventListener("pointerup", () => drag = false);
  host.addEventListener("pointermove", e => { if (drag) { vel = (e.clientX - lx) * .0006; rotY += (e.clientX - lx) * .01; lx = e.clientX; } });

  (function tloop() {
    const w = host.clientWidth, h = host.clientHeight;
    if (w && h && (tr.domElement.width !== Math.floor(w * tr.getPixelRatio()))) { tr.setSize(w, h, false); tc.aspect = w / h; tc.updateProjectionMatrix(); }
    if (!drag) rotY += vel; vel += (.004 - vel) * .02;
    root.rotation.y = rotY;
    Object.values(bars).forEach(b => {
      b.mesh.scale.y += (b.target - b.mesh.scale.y) * .08;
      b.mesh.position.y = b.mesh.scale.y / 2;
      if (b.lab) b.lab.position.set(b.mesh.position.x, b.mesh.scale.y + .7, b.mesh.position.z);
    });
    if (w && h) tr.render(ts, tc);
    requestAnimationFrame(tloop);
  })();

  window.Scene3D = { setStock, burst };
})();
