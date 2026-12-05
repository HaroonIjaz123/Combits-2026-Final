/* Three.js live stock tower */
(function () {
  if (!window.THREE) { window.Scene3D = { setStock() {} }; return; }

  const host = document.getElementById("tower");
  const tr = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  tr.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.appendChild(tr.domElement);
  const ts = new THREE.Scene(), tc = new THREE.PerspectiveCamera(45, 2, .1, 100);
  tc.position.set(0, 5.2, 11); tc.lookAt(0, 2, 0);
  ts.add(new THREE.AmbientLight(0x8b8ea0, .8));
  const tl = new THREE.DirectionalLight(0xffffff, 1.1); tl.position.set(5, 10, 7); ts.add(tl);
  const root = new THREE.Group(); ts.add(root);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(6, 6.3, .3, 64), new THREE.MeshStandardMaterial({ color: 0x242735, metalness: .35, roughness: .45 }));
  base.position.y = -.15; root.add(base);
  const grid = new THREE.PolarGridHelper(6, 12, 6, 64, 0x40455b, 0x40455b); grid.position.y = .01; root.add(grid);
  const bars = {};

  function label(text, color) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 96;
    const x = c.getContext("2d"); x.font = "600 30px Inter, sans-serif"; x.textAlign = "center"; x.fillStyle = color;
    text.split("\n").forEach((l, i) => x.fillText(l, 128, 38 + i * 36));
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
    s.scale.set(2.2, .82, 1); return s;
  }

  function setStock(products) {
    const max = Math.max(1, ...products.map(p => +p.stock));
    const n = products.length;
    products.forEach((p, i) => {
      const col = p.alert === "out" ? 0xe28585 : p.alert === "low" ? 0xe1b46c : 0x899bf5;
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
      const labelColor = getComputedStyle(document.documentElement).getPropertyValue("--text").trim();
      b.lab = label(`${p.sku}\n${(+p.stock).toString()} ${p.unit}`, p.alert === "out" ? "#e28585" : labelColor);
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

  window.Scene3D = { setStock };
})();
