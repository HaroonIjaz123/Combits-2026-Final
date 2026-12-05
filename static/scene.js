/* Live stock as a 3D shelf: one glass bin per product, filled to (stock / full level), coloured by status,
   with a dashed reorder line. Labels and the hover card are HTML overlays (crisp, no texture leaks). */
(function () {
  const host = document.getElementById("tower");
  const noop = { setStock() {}, setFilter() {}, onPick() {} };
  if (!window.THREE || !host) { window.Scene3D = noop; return; }

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const STATUS = { ok: 0x1d9e75, low: 0xef9f27, out: 0xe24b4a };
  const BIN = { w: 1.3, h: 2.0, d: 1.0, gap: 0.75, perRow: 6, rowGap: 1.9 };

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.appendChild(renderer.domElement);
  const overlay = document.createElement("div"); overlay.className = "shelf-labels"; host.appendChild(overlay);
  const tip = document.createElement("div"); tip.className = "shelf-tip"; tip.hidden = true; host.appendChild(tip);

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, 2, 0.1, 200);
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const sun = new THREE.DirectionalLight(0xffffff, 0.8); sun.position.set(4, 9, 7); scene.add(sun);
  const root = new THREE.Group(); scene.add(root);

  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || "#888";
  let bins = {}, order = [], shelf = null, filter = "all", paused = reduce, pickCb = null;
  let dragX = 0, dragging = false, lastX = 0, hover = null, t0 = performance.now(), sig = "";

  // shared geometry (created once, never leaked)
  const G = {
    glass: new THREE.BoxGeometry(BIN.w, BIN.h, BIN.d),
    edges: new THREE.EdgesGeometry(new THREE.BoxGeometry(BIN.w, BIN.h, BIN.d)),
    fill: new THREE.BoxGeometry(BIN.w * 0.9, 1, BIN.d * 0.9),
  };
  const ringPts = (() => {
    const w = BIN.w * 0.56, d = BIN.d * 0.56;
    return [[-w, -d], [w, -d], [w, -d], [w, d], [w, d], [-w, d], [-w, d], [-w, -d]].map(([x, z]) => new THREE.Vector3(x, 0, z));
  })();
  const G_ring = new THREE.BufferGeometry().setFromPoints(ringPts);

  function disposeAll() {
    Object.values(bins).forEach(b => {
      [b.glassMat, b.fillMat, b.edgeMat, b.ringMat].forEach(m => m.dispose());
      root.remove(b.group); b.labelTop.remove(); b.labelBottom.remove();
    });
    if (shelf) { root.remove(shelf); shelf.traverse(o => { o.geometry && o.geometry.dispose(); o.material && o.material.dispose(); }); }
    bins = {}; shelf = null;
  }

  function layout(n) {
    const cols = Math.min(BIN.perRow, Math.max(1, n)), rows = Math.ceil(n / cols);
    const step = BIN.w + BIN.gap, width = cols * step;
    return { cols, rows, step, width, pos: i => new THREE.Vector3((i % cols) * step - (cols - 1) * step / 2, 0,
      -Math.floor(i / cols) * BIN.rowGap) };
  }

  function build(products) {
    disposeAll();
    order = products.map(p => p.sku);
    const L = layout(products.length);
    shelf = new THREE.Group();
    for (let r = 0; r < L.rows; r++) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(L.width + 0.6, 0.14, BIN.d + 0.7),
        new THREE.MeshStandardMaterial({ color: new THREE.Color(css("--border-strong").startsWith("rgba") ? "#9aa0b4" : css("--border-strong")), roughness: 0.8 }));
      board.position.set(0, -0.07, -r * BIN.rowGap); shelf.add(board);
    }
    root.add(shelf);
    products.forEach((p, i) => {
      const group = new THREE.Group(); group.position.copy(L.pos(i));
      const glassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, depthWrite: false });
      const glass = new THREE.Mesh(G.glass, glassMat); glass.position.y = BIN.h / 2; glass.userData.sku = p.sku;
      const edgeMat = new THREE.LineDashedMaterial({ color: 0x888780, dashSize: 1000, gapSize: 0 });
      const edges = new THREE.LineSegments(G.edges, edgeMat); edges.position.y = BIN.h / 2; edges.computeLineDistances();
      const fillMat = new THREE.MeshStandardMaterial({ color: STATUS.ok, roughness: 0.45, transparent: true, opacity: 0.92 });
      const fill = new THREE.Mesh(G.fill, fillMat); fill.scale.y = 0.001;
      const ringMat = new THREE.LineDashedMaterial({ color: 0x5f5e5a, dashSize: 0.08, gapSize: 0.06 });
      const ring = new THREE.LineSegments(G_ring, ringMat); ring.computeLineDistances();
      group.add(glass, edges, fill, ring); root.add(group);
      const labelTop = document.createElement("div"); labelTop.className = "shelf-pct";
      const labelBottom = document.createElement("div"); labelBottom.className = "shelf-name";
      overlay.append(labelTop, labelBottom);
      bins[p.sku] = { group, glass, edges, fill, ring, glassMat, fillMat, edgeMat, ringMat, labelTop, labelBottom, pct: 0, target: 0, p };
    });
    fitCamera(L);
  }

  function fitCamera(L) {
    const w = host.clientWidth || 600, h = host.clientHeight || 300;
    cam.aspect = w / h;
    const depth = (L.rows - 1) * BIN.rowGap;
    const halfW = L.width / 2 + 0.6, halfH = (BIN.h + 1.4) / 2 + depth * 0.35;
    const vfov = THREE.MathUtils.degToRad(cam.fov), hfov = 2 * Math.atan(Math.tan(vfov / 2) * cam.aspect);
    const dist = Math.max(halfW / Math.tan(hfov / 2), halfH / Math.tan(vfov / 2)) * 0.9 + depth * 0.4;
    cam.position.set(0, BIN.h * 0.8 + dist * 0.3, dist + 0.6);
    cam.lookAt(0, BIN.h * 0.3, -depth / 2);
    cam.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  function setStock(products) {
    const s = products.map(p => p.sku).join(",");
    if (s !== sig || Object.keys(bins).length !== products.length) { sig = s; build(products); }
    products.forEach(p => {
      const b = bins[p.sku]; if (!b) return;
      const st = p.alert === "out" ? "out" : p.alert === "low" ? "low" : "ok";
      b.p = p; b.st = st;
      b.target = Math.max(0, Math.min(1, p.stock / (p.full || 1)));
      if (reduce) b.pct = b.target;
      b.fillMat.color.setHex(STATUS[st]);
      b.edgeMat.color.setHex(st === "out" ? STATUS.out : 0x888780);
      b.edgeMat.dashSize = st === "out" ? 0.1 : 1000; b.edgeMat.gapSize = st === "out" ? 0.07 : 0; b.edgeMat.needsUpdate = true;
      b.ring.position.y = BIN.h * Math.min(1, (p.reorder || 0) / (p.full || 1));
      b.labelTop.textContent = st === "out" ? "OUT" : Math.round(b.target * 100) + "%";
      b.labelTop.dataset.st = st;
      b.labelBottom.innerHTML = `<b>${p.sku}</b><span>${fmt(p.stock)} ${p.unit}</span><small>${esc(shortName(p.name))}</small>`;
    });
    applyFilter();
  }

  const fmt = x => { x = +x; return x === Math.round(x) ? String(x) : x.toFixed(1); };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const shortName = n => n.replace(/\s*\(.*?\)\s*/g, " ").trim().split(/\s+/).slice(0, 2).join(" ");

  function applyFilter() {
    Object.values(bins).forEach(b => {
      const on = filter === "all" || b.st === filter;
      b.fillMat.opacity = on ? 0.92 : 0.15; b.glassMat.opacity = on ? 0.08 : 0.03;
      b.labelTop.style.opacity = b.labelBottom.style.opacity = on ? 1 : 0.3;
    });
  }

  // ---- interaction: drag to look around, hover card, click to open
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  function pick(e) {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, cam);
    const hit = ray.intersectObjects(Object.values(bins).map(b => b.glass))[0];
    return hit ? bins[hit.object.userData.sku] : null;
  }
  host.addEventListener("pointerdown", e => { dragging = true; lastX = e.clientX; host.dataset.moved = ""; });
  addEventListener("pointerup", () => { dragging = false; });
  host.addEventListener("pointermove", e => {
    if (dragging) { const dx = e.clientX - lastX; if (Math.abs(dx) > 2) host.dataset.moved = "1"; dragX = Math.max(-0.6, Math.min(0.6, dragX + dx * 0.004)); lastX = e.clientX; }
    const b = pick(e); hover = b;
    host.style.cursor = b ? "pointer" : dragging ? "grabbing" : "grab";
    if (!b) { tip.hidden = true; return; }
    const p = b.p, hr = host.getBoundingClientRect();
    tip.innerHTML = `<b>${esc(p.name)}</b>
      <span>${fmt(p.stock)} of ${fmt(p.full)} ${p.unit} left · ${b.st === "out" ? "out of stock" : Math.round(b.target * 100) + "%"}</span>
      <span>Sold today ${fmt(p.sold_today || 0)} ${p.unit}</span>
      <span>Reorder at ${fmt(p.reorder)} ${p.unit}${p.days_left != null ? ` · about ${fmt(p.days_left)} day${p.days_left === 1 ? "" : "s"} left` : ""}</span>
      <small>Click for restock and history</small>`;
    tip.hidden = false;
    const x = e.clientX - hr.left, y = e.clientY - hr.top;
    tip.style.left = Math.min(x + 14, hr.width - 230) + "px"; tip.style.top = Math.max(6, y - 90) + "px";
  });
  host.addEventListener("pointerleave", () => { tip.hidden = true; hover = null; });
  host.addEventListener("click", e => { if (host.dataset.moved) return; const b = pick(e); if (b && pickCb) pickCb(b.p.sku); });

  // ---- render loop (skips work while the dashboard is hidden)
  const v = new THREE.Vector3();
  function place(el, x, y, z, group) {
    v.set(x, y, z); group.localToWorld(v); v.project(cam);
    const w = host.clientWidth, h = host.clientHeight;
    el.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h}px) translate(-50%, -100%)`;
  }
  let lastW = 0, lastH = 0;
  (function loop(now) {
    requestAnimationFrame(loop);
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h || !order.length) return;
    if (w !== lastW || h !== lastH) { lastW = w; lastH = h; fitCamera(layout(order.length)); }
    const t = (now - t0) / 1000;
    if (!dragging) dragX *= 0.985;
    root.rotation.y = (paused || hover ? 0 : Math.sin(t * 0.35) * 0.1) + dragX;
    Object.values(bins).forEach(b => {
      b.pct += (b.target - b.pct) * (reduce ? 1 : 0.08);
      const fh = Math.max(0.001, BIN.h * b.pct);
      b.fill.scale.y = fh; b.fill.position.y = fh / 2;
      b.glassMat.emissive && b.glassMat.emissive.setHex(hover === b ? 0x334477 : 0x000000);
      place(b.labelTop, 0, b.st === "out" ? BIN.h * 0.55 : fh + 0.12, BIN.d / 2, b.group);
      b.labelBottom.style.transform = "";
      v.set(0, -0.15, BIN.d / 2); b.group.localToWorld(v); v.project(cam);
      b.labelBottom.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h + 6}px) translate(-50%, 0)`;
    });
    renderer.render(scene, cam);
  })(performance.now());

  window.Scene3D = {
    setStock,
    setFilter(f) { filter = f; applyFilter(); },
    setPaused(p) { paused = p || reduce; return paused; },
    onPick(cb) { pickCb = cb; },
  };
})();
