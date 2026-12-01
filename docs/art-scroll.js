// Orthographic projection of a printed cylinder. Both picking and painting
// use the same radius, tilt and paper coordinates, including at the seam.
(() => {
  const root = document.querySelector(".art-ring");
  if (!root) return;
  const stage = root.querySelector(".art-ring-stage");
  const canvas = stage.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    root.classList.add("ring-fallback");
    root.querySelectorAll("[data-artwork]").forEach((button) => (button.tabIndex = 0));
    return;
  }
  const model = JSON.parse(root.querySelector(".ring-layout").textContent);
  const buttons = [...root.querySelectorAll("[data-artwork]")];
  const tooltip = root.querySelector(".art-ring-title");
  const lifted = root.querySelector(".ring-lift"),
    liftedCanvas = lifted.querySelector("canvas");
  let activePrint = -1,
    hoverTimer = 0;
  const toggle = root.querySelector("[data-scroll-toggle]");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const wrap = (x) => x - Math.floor(x);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const tau = 2 * Math.PI;
  let pose,
    texture,
    backing,
    finish,
    strips,
    frame = 0,
    lastTime = 0;
  let lining;
  const first = model.cells.findIndex((c) => c[0] === "a-fold-for-spring");
  let selected = Math.max(0, first);
  const centerOf = (i) => (model.cells[i][1] + model.cells[i][2]) / 2;
  let phase = centerOf(selected),
    speed = 0,
    drag = null;
  let paused = reduce.matches,
    visible = false,
    hovering = false,
    ready = false;
  let detailStarted = false,
    detailTimer = 0;
  let selectedByKeyboard = false;
  const focused = () => stage.contains(document.activeElement) && document.activeElement.matches(":focus-visible");
  function setSelected(index) {
    if (index < 0) return;
    buttons[selected].tabIndex = -1;
    selected = index;
    buttons[selected].tabIndex = 0;
  }
  function positionPrint(i) {
    const [, left, right, top, bottom] = model.cells[i];
    const a = clamp((wrap(centerOf(i) - phase + 0.5) - 0.5) / pose.arc, -1.48, 1.48);
    const { roll, r, h } = pose,
      x = r * Math.sin(a),
      y = centerY(a) + h * ((top + bottom) / 2 - 0.5);
    const naturalWidth = ((right - left) * model.aspect) / (bottom - top);
    const height = Math.min((bottom - top) * h * 1.12, stage.clientHeight * 0.69, (stage.clientWidth * 0.39) / naturalWidth);
    const width = height * naturalWidth;
    const cx = clamp(pose.cx + Math.cos(roll) * x - Math.sin(roll) * y, width * 0.52 + 5, stage.clientWidth - width * 0.52 - 5);
    const cy = clamp(pose.cy + Math.sin(roll) * x + Math.cos(roll) * y, height * 0.56 + 8, stage.clientHeight - height * 0.55 - 16);
    lifted.style.left = cx + "px";
    lifted.style.top = cy + "px";
    lifted.style.width = width + "px";
    lifted.style.setProperty("--print-ratio", naturalWidth);
    lifted.style.setProperty("--yaw", clamp(a * 24, -32, 32) + "deg");
    const tangent = (centerY(a + 0.001) - centerY(a - 0.001)) / (0.002 * r * Math.max(0.35, Math.cos(a)));
    lifted.style.setProperty("--bank", clamp(((roll + Math.atan(tangent) * 0.36) * 180) / Math.PI, -14, 14) + "deg");
  }
  function note(i) {
    if (i < 0 || !pose || !texture) {
      activePrint = -1;
      clearTimeout(hoverTimer);
      lifted.classList.remove("is-up");
      tooltip.hidden = true;
      return;
    }
    if (i === activePrint) return;
    positionPrint(i);
    activePrint = i;
    clearTimeout(hoverTimer);
    tooltip.textContent = buttons[i].textContent;
    tooltip.hidden = false;
    const [, left, right, top, bottom] = model.cells[i];
    const sx = left * texture.period,
      sy = top * texture.image.height;
    const sw = (right - left) * texture.period,
      sh = (bottom - top) * texture.image.height;
    liftedCanvas.width = Math.max(1, Math.round(sw));
    liftedCanvas.height = Math.max(1, Math.round(sh));
    liftedCanvas.getContext("2d").drawImage(texture.image, sx, sy, sw, sh, 0, 0, liftedCanvas.width, liftedCanvas.height);
    lifted.classList.add("is-up");
    const entrance = lifted.firstElementChild.getAnimations().find((animation) => animation.animationName === "ring-lift-in");
    if (entrance) entrance.currentTime = 0;
    if (navigator.connection?.saveData) return;
    hoverTimer = setTimeout(async () => {
      const image = new Image();
      image.decoding = "async";
      image.src = buttons[i].dataset.thumb;
      try {
        await image.decode();
      } catch {
        return;
      }
      if (activePrint !== i) return;
      liftedCanvas.width = image.naturalWidth;
      liftedCanvas.height = image.naturalHeight;
      liftedCanvas.getContext("2d").drawImage(image, 0, 0);
    }, 160);
  }
  // A slight rise and fall along the circumference gives the sheet a loose,
  // continuous curl. The two sides meet at exactly the same silhouette.
  let turn = 0;
  function lift(a) {
    const local = a + turn;
    return 0.049 * Math.sin(2 * local + 0.25) + 0.021 * Math.cos(3 * local - 0.68);
  }
  function centerY(a) {
    return pose.depth * Math.cos(a) + pose.r * lift(a);
  }
  function edge(path, first, last, dy, inset = 1, move = true) {
    for (let i = 0; i <= 128; i++) {
      const a = first + ((last - first) * i) / 128;
      const x = pose.r * inset * Math.sin(a),
        y = pose.depth * inset * Math.cos(a) + pose.r * lift(a) + dy;
      if (i === 0 && move) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
  }
  function wall(h, front) {
    const p = new Path2D(),
      first = front ? -Math.PI / 2 : 1.5 * Math.PI,
      last = Math.PI / 2;
    edge(p, first, last, -h / 2);
    edge(p, last, first, h / 2, 1, false);
    p.closePath();
    return p;
  }
  function layer() {
    const c = document.createElement("canvas");
    c.width = canvas.width;
    c.height = canvas.height;
    return c;
  }
  function position(c) {
    const { scale, cx, cy, roll } = pose;
    c.setTransform(scale, 0, 0, scale, cx * scale, cy * scale);
    c.rotate(roll);
  }
  function gradient(c, r, stops) {
    const g = c.createLinearGradient(-r, 0, r, 0);
    stops.forEach(([x, color]) => g.addColorStop(x, color));
    return g;
  }
  function makeMaterial() {
    const { r, depth, h, scale } = pose;
    if (!backing || backing.width !== canvas.width || backing.height !== canvas.height) {
      backing = layer();
      finish = layer();
    }
    const b = backing.getContext("2d"),
      f = finish.getContext("2d");
    for (const surface of [b, f]) {
      surface.resetTransform();
      surface.clearRect(0, 0, canvas.width, canvas.height);
    }
    // A soft footprint seats the suspended paper in the light of the page.
    b.save();
    b.scale(scale, scale);
    b.translate(pose.cx + r * 0.05, pose.cy + depth + h * 0.49);
    b.rotate(-0.04);
    b.scale(r * 0.99, r * 0.105);
    const shadow = b.createRadialGradient(0, 0, 0, 0, 0, 1);
    shadow.addColorStop(0, "rgba(25,45,32,.23)");
    shadow.addColorStop(0.52, "rgba(41,61,44,.11)");
    shadow.addColorStop(1, "rgba(54,69,42,0)");
    b.fillStyle = shadow;
    b.fillRect(-1, -1, 2, 2);
    b.restore();
    position(b);
    position(f);
    const inner = wall(h, false);
    b.save();
    b.clip(inner);
    b.fillStyle = gradient(b, r, [
      [0, "#293e34"],
      [0.09, "#47695b"],
      [0.3, "#94a899"],
      [0.48, "#638876"],
      [0.67, "#355e50"],
      [0.89, "#1c4035"],
      [1, "#587966"],
    ]);
    b.fillRect(-r, -depth - h, 2 * r, 2 * (depth + h));
    if (lining) {
      const steps = 144,
        period = lining.naturalWidth - 6;
      const tint = b.fillStyle;
      for (let j = 0; j < steps; j++) {
        const a = 1.5 * Math.PI - (j * Math.PI) / steps,
          next = a - Math.PI / steps;
        const x = r * Math.sin(a),
          width = r * Math.sin(next) - x;
        const sx = wrap(j / (2 * steps) + turn / tau) * period;
        const sw = period / (2 * steps),
          first = Math.min(sw, period - sx);
        b.save();
        b.transform(1, (centerY(next) - centerY(a)) / width, 0, 1, x, centerY(a) - h / 2);
        b.drawImage(lining, sx, 0, first, lining.height, 0, 0, (width * first) / sw + 0.45, h);
        if (first < sw) b.drawImage(lining, 0, 0, sw - first, lining.height, (width * first) / sw, 0, width * (1 - first / sw) + 0.45, h);
        b.restore();
      }
      b.globalAlpha = 0.55;
      b.fillStyle = tint;
      b.fillRect(-r, -depth - h, 2 * r, 2 * (depth + h));
      b.globalAlpha = 1;
    }
    b.restore();
    const front = wall(h, true);
    pose.front = front;
    // Underpainting also closes the subpixel joins between projected strips.
    b.fillStyle = "#a1aa91";
    b.fill(front);
    f.save();
    f.clip(front);
    f.fillStyle = gradient(f, r, [
      [0, "rgba(12,36,27,.68)"],
      [0.065, "rgba(21,41,31,.28)"],
      [0.19, "rgba(32,45,32,.05)"],
      [0.4, "rgba(252,245,213,.045)"],
      [0.58, "rgba(255,255,255,0)"],
      [0.79, "rgba(39,43,26,.035)"],
      [0.93, "rgba(21,48,36,.28)"],
      [1, "rgba(11,32,26,.65)"],
    ]);
    f.fillRect(-r, -depth - h, 2 * r, 2 * (depth + h));
    f.restore();
    // Layered cut paper is visible along the mouth and lower edge.
    const rim = new Path2D();
    edge(rim, -Math.PI / 2, 1.5 * Math.PI, -h / 2);
    rim.closePath();
    edge(rim, -Math.PI / 2, 1.5 * Math.PI, -h / 2, 0.987);
    rim.closePath();
    f.fillStyle = gradient(f, r, [
      [0, "#a68a56"],
      [0.17, "#eee2b6"],
      [0.38, "#ffffe9"],
      [0.67, "#c5b48a"],
      [0.9, "#e8dbb0"],
      [1, "#9e8354"],
    ]);
    f.fill(rim, "evenodd");
    for (const [dy, color, weight] of [
      [-h / 2, "#fbf1ce", 0.0022],
      [h / 2, "#766e55", 0.0035],
      [h / 2 - r * 0.003, "#ebdfb8", 0.0022],
    ]) {
      f.beginPath();
      edge(f, -Math.PI / 2, Math.PI / 2, dy);
      f.strokeStyle = color;
      f.lineWidth = Math.max(0.55, r * weight);
      f.stroke();
    }
  }
  function resize() {
    const w = stage.clientWidth,
      height = stage.clientHeight;
    if (!w || !height) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2, 2800 / w);
    const mobile = w < 680,
      roll = -0.105;
    const tilt = ((mobile ? 21 : 17) * Math.PI) / 180;
    const thickness = mobile ? 0.59 : 0.445,
      projectedHeight = thickness * Math.cos(tilt),
      bow = Math.sin(tilt);
    let low = Infinity,
      high = -Infinity;
    // Fit the full revolution, so browser zoom never clips the far lip.
    const previousTurn = turn;
    turn = 0;
    for (let j = 0; j <= 160; j++) {
      const a = (tau * j) / 160;
      const center = Math.sin(roll) * Math.sin(a) + Math.cos(roll) * (bow * Math.cos(a) + lift(a));
      low = Math.min(low, center - projectedHeight / 2);
      high = Math.max(high, center + projectedHeight / 2);
    }
    turn = previousTurn;
    const r = Math.min(w * (mobile ? 0.476 : 0.463), (height * 0.88) / (high - low + 0.075));
    const h = r * projectedHeight,
      depth = r * bow;
    pose = { scale, r, h, depth, cx: w * 0.5, cy: height * 0.47 - (r * (low + high)) / 2, roll, arc: 1 / (thickness * model.aspect) };
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(height * scale);
    backing = null;
    updateShape(true);
    paint();
    if (activePrint >= 0) positionPrint(activePrint);
    queueDetail();
  }
  function updateShape(force = false) {
    // Move the physical wave with the print. Within half a pixel the previous
    // geometry is indistinguishable, so reuse its light and engraving layers.
    const nextTurn = wrap(phase - centerOf(Math.max(0, first))) * tau * 2;
    const delta = Math.abs(Math.atan2(Math.sin(nextTurn - turn), Math.cos(nextTurn - turn)));
    const { r, scale } = pose;
    if (!force && delta * r * 0.16 < 0.45) return;
    turn = nextTurn;
    // Narrow affine strips project a continuous texture, with extra samples
    // near the silhouettes where a cylindrical print curves away most sharply.
    const count = Math.max(128, Math.ceil(r * scale * 0.52));
    strips = [];
    for (let j = 0; j < count; j++) {
      const a = (j / count - 0.5) * Math.PI,
        next = ((j + 1) / count - 0.5) * Math.PI;
      const x = r * Math.sin(a),
        width = r * Math.sin(next) - x;
      const z = centerY(a),
        slope = (centerY(next) - z) / width;
      strips.push({ x, width, z, slope, u: a * pose.arc, du: (next - a) * pose.arc });
    }
    makeMaterial();
  }
  function paint() {
    if (!pose || !texture) return;
    updateShape();
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(backing, 0, 0);
    position(ctx);
    const { h, scale } = pose;
    ctx.save();
    ctx.clip(pose.front);
    for (const { x, width, z, slope, u, du } of strips) {
      // The panorama has a duplicated tail for a single draw at the wrap.
      const sx = wrap(phase + u) * texture.period;
      ctx.save();
      ctx.transform(1, slope, 0, 1, x, z - h / 2);
      const overlap = Math.min(0.65 / scale, width * 0.32);
      ctx.drawImage(
        texture.image,
        sx,
        0,
        du * texture.period * (1 + overlap / width),
        texture.image.height,
        0,
        -0.15,
        width + overlap,
        h + 0.3,
      );
      ctx.restore();
    }
    ctx.restore();
    ctx.resetTransform();
    ctx.drawImage(finish, 0, 0);
  }
  function unpack(image, meta) {
    const period = meta.width * model.blocks,
      extra = Math.min(96, meta.width);
    const strip = document.createElement("canvas");
    strip.width = period + extra;
    strip.height = meta.height;
    const c = strip.getContext("2d"),
      p = model.gutter;
    for (let i = 0; i < model.blocks; i++) {
      c.drawImage(image, p, i * (meta.height + 2 * p) + p, meta.width, meta.height, i * meta.width, 0, meta.width, meta.height);
    }
    c.drawImage(image, p, p, extra, meta.height, period, 0, extra, meta.height);
    return { image: strip, period };
  }
  async function load(meta) {
    const image = new Image();
    image.decoding = "async";
    image.src = meta.src;
    await image.decode();
    return unpack(image, meta);
  }
  function queueDetail() {
    if (!ready || detailStarted || !visible || document.hidden || navigator.connection?.saveData || !pose) return;
    const texelsPerPixel = (pose.arc * model.preview.width * model.blocks) / (pose.r * pose.scale);
    if (texelsPerPixel >= 1.25) return;
    clearTimeout(detailTimer);
    detailTimer = setTimeout(async () => {
      if (!visible || document.hidden || detailStarted) return;
      detailStarted = true;
      try {
        texture = await load(model.detail);
        paint();
      } catch {
        detailStarted = false;
      }
    }, 700);
  }
  function canRun() {
    return (
      ready &&
      visible &&
      !document.hidden &&
      !document.body.classList.contains("artwork-open") &&
      !drag &&
      (Math.abs(speed) > 0.000012 || (!paused && !hovering && !focused()))
    );
  }
  function tick(now) {
    frame = 0;
    if (!canRun()) {
      lastTime = 0;
      return;
    }
    if (!lastTime) lastTime = now;
    const dt = now - lastTime;
    if (dt >= 1000 / 31) {
      const seconds = Math.min(dt, 65) / 1000;
      const glide = Math.abs(speed) > 0.000012;
      phase = wrap(phase + (glide ? speed : 0.0063) * seconds);
      if (glide) speed *= Math.exp(-seconds * 4.5);
      paint();
      lastTime = now;
    }
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    toggle.setAttribute("aria-pressed", String(paused));
    toggle.setAttribute("aria-label", paused ? "Play artwork motion" : "Pause artwork motion");
    toggle.querySelector("span").textContent = paused ? "Play" : "Pause";
    if (!canRun()) {
      cancelAnimationFrame(frame);
      frame = 0;
      lastTime = 0;
    } else if (!frame) frame = requestAnimationFrame(tick);
    queueDetail();
  }
  function hit(event) {
    if (!pose) return -1;
    const box = stage.getBoundingClientRect(),
      { r, depth, h, roll, arc } = pose;
    const x = event.clientX - box.left - pose.cx,
      y = event.clientY - box.top - pose.cy;
    const nx = (Math.cos(roll) * x + Math.sin(roll) * y) / r;
    if (Math.abs(nx) >= 1) return -1;
    const v = (-Math.sin(roll) * x + Math.cos(roll) * y - centerY(Math.asin(nx))) / h + 0.5;
    if (v < 0 || v > 1) return -1;
    const u = wrap(phase + Math.asin(nx) * arc);
    return model.cells.findIndex(([, a, b, top, bottom]) => u >= a && u < b && v >= top && v <= bottom);
  }
  function aim(index, focus) {
    index = (index + buttons.length) % buttons.length;
    setSelected(index);
    phase = centerOf(index);
    speed = 0;
    if (focus) buttons[index].focus({ preventScroll: true });
    selectedByKeyboard = true;
    paint();
    note(index);
    sync();
  }
  function step(direction, focus = false) {
    if (!selectedByKeyboard) {
      const nearest = model.cells.reduce(
        (best, c, i) => {
          const dist = Math.abs(wrap(centerOf(i) - phase + 0.5) - 0.5);
          return dist < best.dist ? { i, dist } : best;
        },
        { i: selected, dist: Infinity },
      );
      setSelected(nearest.i);
    }
    aim(selected + direction, focus);
  }
  toggle.addEventListener("click", () => {
    paused = !paused;
    speed = 0;
    note(-1);
    sync();
  });
  root.querySelectorAll("[data-ring-step]").forEach((b) => b.addEventListener("click", () => step(Number(b.dataset.ringStep), true)));
  stage.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    if (e.key === "Home" || e.key === "End") aim(e.key === "Home" ? 0 : buttons.length - 1, true);
    else step(e.key === "ArrowRight" ? 1 : -1, true);
  });
  stage.addEventListener("focusin", (e) => {
    const i = buttons.indexOf(e.target);
    if (i >= 0 && e.target.matches(":focus-visible")) aim(i, false);
  });
  root.addEventListener("focusout", () =>
    queueMicrotask(() => {
      if (!focused()) {
        note(-1);
        selectedByKeyboard = false;
      }
      sync();
    }),
  );
  stage.addEventListener("pointerenter", (e) => {
    if (e.pointerType === "mouse") {
      hovering = true;
      speed = 0;
      sync();
    }
  });
  stage.addEventListener("pointerleave", () => {
    hovering = false;
    note(-1);
    sync();
  });
  stage.addEventListener("pointerdown", (e) => {
    const downIndex = e.target.closest(".ring-lift") && activePrint >= 0 ? activePrint : hit(e);
    if (!e.isPrimary || e.button !== 0 || !ready) return;
    speed = 0;
    selectedByKeyboard = false;
    note(-1);
    drag = { downIndex, id: e.pointerId, x: e.clientX, y: e.clientY, phase, px: e.clientX, time: e.timeStamp, rate: 0, moved: false };
    stage.setPointerCapture(e.pointerId);
    sync();
  });
  stage.addEventListener("pointermove", (e) => {
    if (!drag) {
      if (e.pointerType !== "mouse") return;
      const i = e.target.closest(".ring-lift") && activePrint >= 0 ? activePrint : hit(e);
      stage.style.cursor = i >= 0 ? "pointer" : "grab";
      note(i);
      return;
    }
    if (e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) > 5 && Math.abs(dx) > Math.abs(dy)) drag.moved = true;
    if (!drag.moved) return;
    const factor = (pose.arc / pose.r) * 1.5;
    phase = wrap(drag.phase - dx * factor);
    const dt = e.timeStamp - drag.time;
    if (dt > 0) drag.rate = clamp(((drag.px - e.clientX) * factor * 1000) / dt, -0.6, 0.6);
    drag.px = e.clientX;
    drag.time = e.timeStamp;
    stage.style.cursor = "grabbing";
    paint();
  });
  function end(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    stage.style.cursor = "";
    if (stage.hasPointerCapture(e.pointerId)) stage.releasePointerCapture(e.pointerId);
    if (e.type === "pointerup") {
      if (d.moved) speed = reduce.matches || paused || e.timeStamp - d.time > 90 ? 0 : d.rate;
      else if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) {
        const i = d.downIndex;
        if (i >= 0) {
          setSelected(i);
          buttons[i].click();
        }
      }
    }
    sync();
  }
  stage.addEventListener("pointerup", end);
  stage.addEventListener("pointercancel", end);
  stage.addEventListener("lostpointercapture", end);
  reduce.addEventListener("change", () => {
    paused = reduce.matches;
    speed = 0;
    sync();
  });
  document.addEventListener("visibilitychange", sync);
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  new ResizeObserver(resize).observe(stage);
  const resolutionChanged = () => {
    resize();
    watchResolution();
  };
  function watchResolution() {
    matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", resolutionChanged, { once: true });
  }
  watchResolution();
  buttons[selected].tabIndex = 0;
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    sync();
  }).observe(stage);
  const engraving = new Image();
  engraving.decoding = "async";
  engraving.src = model.lining;
  engraving
    .decode()
    .then(() => {
      lining = engraving;
      if (pose) {
        makeMaterial();
        paint();
      }
    })
    .catch(() => {});
  load(model.preview)
    .then((t) => {
      texture = t;
      ready = true;
      resize();
      root.classList.add("is-ready");
      sync();
    })
    .catch(() => {
      root.classList.add("ring-fallback");
      buttons.forEach((b) => (b.tabIndex = 0));
    });
})();
