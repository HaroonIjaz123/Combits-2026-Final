/* Live stock as a 3D shelf: one glass bin per product, filled to (stock / full level), coloured by status,
   with a dashed reorder line. Labels, hover card and change badges are HTML overlays (crisp at any zoom).
   Stock changes animate: restock = boxes drop into the bin, sale/order = boxes lift out, plus a +/- badge. */
(function () {
  const host = document.getElementById("tower");
  const noop = { setStock() {}, setFilter() {}, onPick() {}, setPaused() { return false; } };
  if (!window.THREE || !host) { window.Scene3D = noop; return; }

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const STATUS = { ok: 0x1d9e75, low: 0xef9f27, out: 0xe24b4a };
  const UP = 0x1d9e75, DOWN = 0xe24b4a;
  const BIN = { w: 1.3, h: 2.0, d: 1.0, gap: 0.8, rowGap: 2.1 };

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";  // never larger than the box at any zoom
  host.appendChild(renderer.domElement);
  const overlay = document.createElement("div"); overlay.className = "shelf-labels"; host.appendChild(overlay);
  const tip = document.createElement("div"); tip.className = "shelf-tip"; tip.hidden = true; host.appendChild(tip);

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, 2, 0.1, 200);
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const sun = new THREE.DirectionalLight(0xffffff, 0.8); sun.position.set(4, 9, 7); scene.add(sun);
  const root = new THREE.Group(); scene.add(root);

  let bins = {}, order = [], shelf = null, filter = "all", paused = reduce, pickCb = null, perRow = 6;
  let dragX = 0, dragging = false, lastX = 0, hover = null, t0 = performance.now(), sig = "";
  const particles = [];

  // shared geometry, created once (no leaks on refresh)
  const G = {
    glass: new THREE.BoxGeometry(BIN.w, BIN.h, BIN.d),
    edges: new THREE.EdgesGeometry(new THREE.BoxGeometry(BIN.w, BIN.h, BIN.d)),
    fill: new THREE.BoxGeometry(BIN.w * 0.9, 1, BIN.d * 0.9),
    cube: new THREE.BoxGeometry(0.2, 0.2, 0.2),
    ring: new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-BIN.w * 0.62, 0, BIN.d / 2 + 0.02),
                                                    new THREE.Vector3(BIN.w * 0.62, 0, BIN.d / 2 + 0.02)]),
  };
  const cubeMat = { up: new THREE.MeshStandardMaterial({ color: UP, transparent: true }), down: new THREE.MeshStandardMaterial({ color: DOWN, transparent: true }) };

  const visible = () => host.clientWidth > 0 && host.clientHeight > 0 && host.offsetParent !== null;
  const fmt = x => { x = +x; return x === Math.round(x) ? String(x) : (+x.toFixed(2)).toString(); };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const shortName = n => n.replace(/\s*\(.*?\)\s*/g, " ").trim().split(/\s+/).slice(0, 2).join(" ");

  function disposeAll() {
    Object.values(bins).forEach(b => {
      [b.glassMat, b.fillMat, b.edgeMat, b.ringMat].forEach(m => m.dispose());
      root.remove(b.group); b.labelTop.remove(); b.labelBottom.remove();
    });
    particles.splice(0).forEach(p => root.remove(p.mesh));
    if (shelf) { root.remove(shelf); shelf.traverse(o => { o.geometry && o.geometry.dispose(); o.material && o.material.dispose(); }); }
    bins = {}; shelf = null;
  }

  // one row up to 8 products (camera zooms out); wrap only for big catalogs or very narrow screens
  function rowSize(n) { return (host.clientWidth || 800) < 520 ? 4 : 8; }

  function layout(n) {
    const cols = Math.min(perRow, Math.max(1, n)), rows = Math.ceil(n / cols);
    const step = BIN.w + BIN.gap;
    return { cols, rows, step, width: cols * step,
      pos: i => new THREE.Vector3((i % cols) * step - (cols - 1) * step / 2, 0, -Math.floor(i / cols) * BIN.rowGap) };
  }

  function build(products) {
    disposeAll();
    order = products.map(p => p.sku);
    const L = layout(products.length);
    shelf = new THREE.Group();
    for (let r = 0; r < L.rows; r++) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(L.width + 0.5, 0.14, BIN.d + 0.7),
        new THREE.MeshStandardMaterial({ color: 0xb9c0de, roughness: 0.85 }));
      board.position.set(0, -0.07, -r * BIN.rowGap); shelf.add(board);
    }
    root.add(shelf);
    products.forEach((p, i) => {
      const group = new THREE.Group(); group.position.copy(L.pos(i)); group.userData.base = group.position.clone();
      const glassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, depthWrite: false, emissive: 0x000000 });
      const glass = new THREE.Mesh(G.glass, glassMat); glass.position.y = BIN.h / 2; glass.userData.sku = p.sku;
      const edgeMat = new THREE.LineDashedMaterial({ color: 0x888780, dashSize: 1000, gapSize: 0 });
      const edges = new THREE.LineSegments(G.edges, edgeMat); edges.position.y = BIN.h / 2; edges.computeLineDistances();
      const fillMat = new THREE.MeshStandardMaterial({ color: STATUS.ok, roughness: 0.45, transparent: true, opacity: 0.92, emissive: 0x000000 });
      const fill = new THREE.Mesh(G.fill, fillMat); fill.scale.y = 0.001;
      const ringMat = new THREE.LineDashedMaterial({ color: 0x444441, dashSize: 0.1, gapSize: 0.06 });
      const ring = new THREE.LineSegments(G.ring, ringMat); ring.computeLineDistances();
      group.add(glass, edges, fill, ring); root.add(group);
      const labelTop = document.createElement("div"); labelTop.className = "shelf-pct";
      const labelBottom = document.createElement("div"); labelBottom.className = "shelf-name";
      overlay.append(labelTop, labelBottom);
      bins[p.sku] = { group, glass, edges, fill, ring, glassMat, fillMat, edgeMat, ringMat, labelTop, labelBottom,
                      pct: 0, target: 0, p: null, flash: 0, flashCol: UP, lift: 0 };
    });
    fitCamera();
  }

  // Fit every bin corner, its labels and the sway range inside the view, whatever the box size or zoom.
  function fitCamera() {
    const w = host.clientWidth || 600, h = host.clientHeight || 300;
    cam.aspect = w / h;
    renderer.setSize(w, h, false);
    if (!order.length) return;
    const L = layout(order.length), depth = (L.rows - 1) * BIN.rowGap;
    const topPts = [], botPts = [];
    for (const x of [-L.width / 2 - 0.25, L.width / 2 + 0.25]) {
      for (const z of [BIN.d / 2, -depth - BIN.d / 2]) topPts.push(new THREE.Vector3(x, BIN.h + 0.14, z));  // bin tops (+hover lift)
      botPts.push(new THREE.Vector3(x, -0.14, BIN.d / 2 + 0.35));                                      // shelf front edge
    }
    const topPad = 2 * 40 / h, botPad = 2 * 92 / h, sidePad = 2 * 12 / w;  // px reserved for % badge / label block
    const target = new THREE.Vector3(0, BIN.h * 0.5, -depth / 2);
    const dir = new THREE.Vector3(0, L.rows > 1 ? 1.05 : 0.42, 1).normalize();  // look down more when rows stack
    cam.clearViewOffset();
    let dist = 4;
    for (let k = 0; k < 60; k++) {
      cam.position.copy(target).addScaledVector(dir, dist); cam.lookAt(target); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      const ok = (p, a, test) => test(p.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a).project(cam));
      const fits = [-0.1, 0, 0.1].every(a =>
        topPts.every(p => ok(p, a, q => q.y < 1 - topPad && Math.abs(q.x) < 1 - sidePad - 0.1)) &&
        botPts.every(p => ok(p, a, q => q.y > -1 + botPad && Math.abs(q.x) < 1 - sidePad)));
      if (fits) break;
      dist *= 1.08;
    }
    // centre the shelf vertically between the space kept for badges (top) and labels (bottom)
    const ys = a => p => p.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a).project(cam).y;
    const top = Math.max(...topPts.map(ys(0))), bot = Math.min(...botPts.map(ys(0)));
    const shift = ((1 - topPad) + (-1 + botPad) - (top + bot)) / 2;   // NDC units, + means move content up
    if (Math.abs(shift) > 0.01) { cam.setViewOffset(w, h, 0, shift * h / 2, w, h); cam.updateProjectionMatrix(); }
  }

  function setStock(products) {
    const want = rowSize(products.length);
    const s = products.map(p => p.sku).join(",");
    if (s !== sig || want !== perRow || Object.keys(bins).length !== products.length) { sig = s; perRow = want; build(products); }
    products.forEach(p => {
      const b = bins[p.sku]; if (!b) return;
      const prev = b.p ? +b.p.stock : null, delta = prev === null ? 0 : +p.stock - prev;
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
      const chip = st === "out" ? `<em class="chip out">Out of stock</em>`
        : st === "low" ? `<em class="chip low">Low stock</em>` : `<em class="chip ok">In stock</em>`;
      b.labelBottom.innerHTML = `<strong>${fmt(p.stock)} <i>${p.unit}</i></strong><b>${esc(shortName(p.name))}</b>${chip}<small>${p.sku}</small>`;
      b.labelBottom.dataset.st = st;
      if (Math.abs(delta) > 1e-6 && visible()) animateChange(b, delta, p);
    });
    applyFilter();
  }

  // ---- change animation: boxes drop in (stock up) or lift out (stock down), bin flashes, +/- badge floats up
  function animateChange(b, delta, p) {
    const up = delta > 0;
    b.flash = 1; b.flashCol = up ? UP : DOWN;
    const badge = document.createElement("div");
    badge.className = "shelf-delta " + (up ? "up" : "down");
    badge.textContent = `${up ? "+" : "−"}${fmt(Math.abs(delta))} ${p.unit} ${why(p.last_move, up)}`;
    overlay.appendChild(badge);
    b.badges = (b.badges || []).concat(badge);
    setTimeout(() => { badge.remove(); b.badges = (b.badges || []).filter(x => x !== badge); }, reduce ? 1600 : 2200);
    if (reduce) return;
    const n = Math.max(3, Math.min(12, Math.round(Math.abs(delta) / (p.full || 1) * 30)));
    for (let i = 0; i < n; i++) {
      const mesh = new THREE.Mesh(G.cube, (up ? cubeMat.up : cubeMat.down).clone());
      const ox = (Math.random() - 0.5) * BIN.w * 0.6, oz = (Math.random() - 0.5) * BIN.d * 0.5;
      const fillTop = BIN.h * Math.max(b.pct, 0.02);
      const from = up ? new THREE.Vector3(ox, BIN.h + 1.0 + Math.random() * 0.8, oz) : new THREE.Vector3(ox, fillTop, oz);
      const to = up ? new THREE.Vector3(ox * 0.6, fillTop, oz * 0.6) : new THREE.Vector3(ox * 2.2, BIN.h + 1.4 + Math.random(), oz + 0.6);
      mesh.position.copy(from); mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      b.group.add(mesh);
      particles.push({ mesh, group: b.group, from, to, t: -i * 0.07, dur: 0.9 + Math.random() * 0.3, up });
    }
  }

  function why(m, up) {
    const r = (m && m.reason) || "";
    if (/restock/.test(r)) return "restocked";
    if (/cancel/.test(r)) return `returned (order #${m.order_id} cancelled)`;
    if (/order #\d+ (confirmed|edit)/.test(r)) return up ? `returned (order #${m.order_id} edited)` : `sold · order #${m.order_id}`;
    if (/owner/.test(r)) return "adjusted by owner";
    return up ? "added" : "removed";
  }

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
    const r = host.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, cam);
    const hit = ray.intersectObjects(Object.values(bins).map(b => b.glass))[0];
    return hit ? bins[hit.object.userData.sku] : null;
  }
  host.addEventListener("pointerdown", e => { dragging = true; lastX = e.clientX; host.dataset.moved = ""; });
  addEventListener("pointerup", () => { dragging = false; });
  host.addEventListener("pointermove", e => {
    if (dragging) { const dx = e.clientX - lastX; if (Math.abs(dx) > 2) host.dataset.moved = "1"; dragX = Math.max(-0.5, Math.min(0.5, dragX + dx * 0.004)); lastX = e.clientX; }
    const b = pick(e); hover = b;
    host.style.cursor = b ? "pointer" : dragging ? "grabbing" : "grab";
    if (!b || !b.p) { tip.hidden = true; return; }
    const p = b.p, hr = host.getBoundingClientRect();
    tip.innerHTML = `<b>${esc(p.name)}</b>
      <span>${fmt(p.stock)} of ${fmt(p.full)} ${p.unit} left · ${b.st === "out" ? "out of stock" : Math.round(b.target * 100) + "%"}</span>
      <span>Sold today ${fmt(p.sold_today || 0)} ${p.unit}</span>
      <span>Reorder at ${fmt(p.reorder)} ${p.unit}${p.days_left != null ? ` · about ${fmt(p.days_left)} day${p.days_left === 1 ? "" : "s"} left` : ""}</span>
      <small>Click for restock and history</small>`;
    tip.hidden = false;
    const x = e.clientX - hr.left, y = e.clientY - hr.top;
    tip.style.left = Math.max(6, Math.min(x + 14, hr.width - 232)) + "px"; tip.style.top = Math.max(6, Math.min(y - 90, hr.height - 120)) + "px";
  });
  host.addEventListener("pointerleave", () => { tip.hidden = true; hover = null; });
  host.addEventListener("click", e => { if (host.dataset.moved) return; const b = pick(e); if (b && pickCb) pickCb(b.p.sku); });

  // ---- render loop (does nothing while the dashboard is hidden)
  const v = new THREE.Vector3(), white = new THREE.Color(0xffffff), tmp = new THREE.Color();
  function screen(x, y, z, group) {
    v.set(x, y, z); group.localToWorld(v); v.project(cam);
    return [(v.x * 0.5 + 0.5) * host.clientWidth, (-v.y * 0.5 + 0.5) * host.clientHeight];
  }
  let lastW = 0, lastH = 0, lastT = performance.now();
  (function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
    if (!visible() || !order.length) return;
    const w = host.clientWidth, h = host.clientHeight;
    if (w !== lastW || h !== lastH) {
      lastW = w; lastH = h;
      const want = rowSize(order.length);
      if (want !== perRow) { perRow = want; const ps = order.map(s => bins[s].p); build(ps); setStock(ps); } else fitCamera();
    }
    const t = (now - t0) / 1000;
    if (!dragging) dragX *= 0.985;
    root.rotation.y = (paused || hover ? 0 : Math.sin(t * 0.35) * 0.08) + dragX;
    Object.values(bins).forEach(b => {
      b.pct += (b.target - b.pct) * (reduce ? 1 : 0.06);
      const fh = Math.max(0.001, BIN.h * b.pct);
      b.fill.visible = b.pct > 0.004;
      b.fill.scale.y = fh; b.fill.position.y = fh / 2;
      b.lift += ((hover === b ? 0.12 : 0) - b.lift) * 0.2;
      b.group.position.y = b.group.userData.base.y + b.lift;
      b.flash = Math.max(0, b.flash - dt * 0.9);
      b.glassMat.emissive.setHex(b.flash > 0 ? b.flashCol : hover === b ? 0x334477 : 0x000000);
      b.glassMat.emissiveIntensity = b.flash > 0 ? b.flash * 0.8 : 1;
      b.fillMat.emissive.copy(tmp.setHex(b.flashCol)).multiplyScalar(b.flash * 0.35);
      let [x, y] = screen(0, b.st === "out" ? BIN.h * 0.55 : Math.max(fh, BIN.h * 0.18) + 0.14, BIN.d / 2, b.group);
      b.labelTop.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      (b.badges || []).forEach((el, i) => {
        const [bx, by] = screen(0, BIN.h + 0.25, 0, b.group);
        el.style.left = bx + "px"; el.style.top = (by - 6 - i * 24) + "px";
      });
      [x, y] = screen(0, 0, BIN.d / 2 + 0.3, b.group);
      b.labelBottom.style.transform = `translate(${x}px, ${y + 4}px) translate(-50%, 0)`;
    });
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]; p.t += dt;
      const k = Math.max(0, Math.min(1, p.t / p.dur));
      if (p.t < 0) { p.mesh.visible = false; continue; }
      p.mesh.visible = true;
      const e = p.up ? k * k : 1 - (1 - k) * (1 - k);  // drop accelerates in, lift eases out
      p.mesh.position.lerpVectors(p.from, p.to, e);
      p.mesh.rotation.x += dt * 4; p.mesh.rotation.y += dt * 3;
      p.mesh.material.opacity = p.up ? (k < 0.85 ? 1 : (1 - k) / 0.15) : 1 - k;
      if (k >= 1) { p.group.remove(p.mesh); p.mesh.material.dispose(); particles.splice(i, 1); }
    }
    renderer.render(scene, cam);
  })(performance.now());

  window.Scene3D = {
    setStock,
    setFilter(f) { filter = f; applyFilter(); },
    setPaused(p) { paused = p || reduce; return paused; },
    onPick(cb) { pickCb = cb; },
  };
})();
