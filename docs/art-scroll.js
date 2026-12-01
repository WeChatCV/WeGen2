// Orthographic projection of a printed cylinder. Both picking and painting
// use the same radius, tilt and paper coordinates, including at the seam.
(() => {
  const root = document.querySelector(".art-ring");
  if (!root) return;
  const stage = root.querySelector(".art-ring-stage");
  const cpuCanvas = stage.querySelector("canvas");
  let canvas = cpuCanvas;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    root.classList.add("ring-fallback");
    root.querySelectorAll("[data-artwork]").forEach((button) => (button.tabIndex = 0));
    return;
  }
  const model = JSON.parse(root.querySelector(".ring-layout").textContent);
  let renderer = makeGraphics();
  if (renderer) {
    const surface = renderer.surface;
    surface.setAttribute("aria-hidden", "true");
    cpuCanvas.replaceWith(surface);
    canvas = surface;
    surface.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      surface.replaceWith(cpuCanvas);
      canvas = cpuCanvas;
      renderer = null;
      resize();
    });
  }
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
  let motionPixelWidth = 2800;
  let softwarePixelWidth = 1440;
  let slowFrames = 0;
  // Five impressions around the circumference keep the woven landscape near its native scale.
  const liningRepeats = 5;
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
  // The front face covers a quarter-turn of the texture. Eight slots hold
  // the visible pages and their neighbors, including across the closing seam.
  const pageCount = model.pages[0].urls.length;
  const resident = Array(8).fill(null);
  const pending = new Set();
  const failedPages = new Set();
  const retriedPages = new Set();
  let presented = false,
    openingTimer = 0;
  let tier,
    wanted = [],
    centerPage = -1;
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
    const printWidth = (right - left) * (tier ? tier.width * pageCount : texture.period);
    liftedCanvas.width = Math.min(480, Math.max(1, Math.round(printWidth)));
    const aspect = ((right - left) * model.aspect) / (bottom - top);
    liftedCanvas.height = Math.max(1, Math.round(liftedCanvas.width / aspect));
    samplePrint(liftedCanvas.getContext("2d"), left, right, top, bottom, liftedCanvas.width, liftedCanvas.height, 0);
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
  // The complete gallery takes two revolutions. Both surfaces use this
  // conversion for positive or negative travel, including across the seam.
  const turnsPerGallery = 2;
  const arc = 1 / (tau * turnsPerGallery);
  let turn = 0;
  function lift(a) {
    const local = a + (renderer ? turn : 0);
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
    position(b);
    position(f);
    pose.inner = wall(h, false);
    pose.tint = gradient(b, r, [
      [0, "#4b6859"],
      [0.42, "#95a69a"],
      [1, "#365848"],
    ]);
    b.fillStyle = pose.tint;
    b.fill(pose.inner);
    const front = wall(h, true);
    pose.front = front;
    // Underpainting also closes the subpixel joins between projected strips.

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
  function paintReverse() {
    const { r, h, inner, tint, veil } = pose;
    const c = ctx;
    c.save();
    c.clip(inner);
    if (lining) {
      const period = lining.naturalWidth;
      for (const strip of pose.reverse) {
        const { x, y, width, slope, offset, span } = strip;
        const sx = wrap((offset - turn / tau) * liningRepeats + 0.22) * period,
          sw = span * liningRepeats * period,
          first = Math.min(sw, period - sx);
        c.save();
        c.transform(1, slope, 0, 1, x, y);
        const split = (width * first) / sw;
        c.drawImage(lining, sx, 0, first, lining.height, 0, 0, split + 0.35, h);
        if (first < sw) c.drawImage(lining, 0, 0, sw - first, lining.height, split, 0, width - split + 0.35, h);
        c.restore();
      }
      c.globalAlpha = 0.1;
      c.fillStyle = tint;
      c.fill(inner);
      c.globalAlpha = 1;
    }
    // Switch to screen coordinates while preserving the projected rear clip.
    c.setTransform(pose.scale, 0, 0, pose.scale, 0, 0);
    const fog = c.createLinearGradient(0, veil - 8, 0, veil + 82);
    fog.addColorStop(0, "rgba(252,253,250,.86)");
    fog.addColorStop(1, "rgba(252,253,250,.05)");
    c.fillStyle = fog;
    c.fillRect(0, 0, pose.w, pose.ch);
    c.restore();
  }
  function resize() {
    const w = stage.clientWidth,
      height = stage.clientHeight;
    if (!w || !height) return;
    // Spend the extra pixels on close inspection. Retain the motion budget for continuous playback.
    const movingWidth = Math.max(Math.min(w, 2800), motionPixelWidth);
    const maxWidth = renderer ? (paused ? 3840 : movingWidth) : paused ? 1920 : softwarePixelWidth;
    const scale = Math.min(devicePixelRatio || 1, 2, maxWidth / w);
    const roll = -0.085;
    const tilt = (20 * Math.PI) / 180;
    const thickness = 1 / (arc * model.aspect),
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
    const r = Math.min(w * 0.489, (height * 0.95) / (high - low + 0.04));
    const h = r * projectedHeight,
      depth = r * bow;
    const lastLine = document.querySelector(matchMedia("(max-width:900px)").matches ? ".byline-names" : ".byline-notes");
    const veil = lastLine.getBoundingClientRect().bottom - stage.getBoundingClientRect().top;
    pose = { w, ch: height, scale, r, h, depth, veil, cx: w * 0.5, cy: height * 0.48 - (r * (low + high)) / 2, roll, arc };
    stage.style.setProperty("--shadow-y", pose.cy + depth + h * 0.49 + "px");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(height * scale);
    backing = null;
    if (!renderer) prepareProjection();
    paint();
    if (activePrint >= 0) positionPrint(activePrint);
    planPages();
  }
  function prepareProjection() {
    // On 2D-only browsers the paper follows a fixed curved path. Sampling
    // both printed faces every animation frame keeps their movement coupled.
    const { r, h } = pose;
    turn = 0;
    const count = Math.max(72, Math.min(112, Math.ceil(r * 0.2)));
    pose.reverse = [];
    const backCount = Math.ceil(count * 0.55);
    for (let j = 0; j < backCount; j++) {
      const a = Math.PI * (1.5 - j / backCount),
        next = a - Math.PI / backCount;
      const x = r * Math.sin(a),
        width = r * Math.sin(next) - x,
        y = centerY(a);
      pose.reverse.push({
        x,
        width,
        y: y - h / 2,
        slope: (centerY(next) - y) / width,
        offset: j / (2 * backCount),
        span: 1 / (2 * backCount),
      });
    }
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
    turn = (phase - centerOf(Math.max(0, first))) / arc;
    planPages();
    if (renderer) {
      renderer.draw();
      return;
    }
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(backing, 0, 0);
    position(ctx);
    paintReverse();
    ctx.fillStyle = "#a1aa91";
    ctx.fill(pose.front);
    const { h, scale } = pose;
    ctx.save();
    ctx.clip(pose.front);
    for (const { x, width, z, slope, u, du } of strips) {
      const start = wrap(phase + u);
      ctx.save();
      ctx.transform(1, slope, 0, 1, x, z - h / 2);
      const overlap = Math.min(0.65 / scale, width * 0.32);
      ctx.translate(0, -0.15);
      samplePrint(ctx, start, start + du, 0, 1, width, h + 0.3, overlap);
      ctx.restore();
    }
    ctx.restore();
    ctx.resetTransform();
    ctx.drawImage(finish, 0, 0);
  }
  function samplePrint(context, start, end, top, bottom, width, height, overlap) {
    for (let n = Math.floor(start * pageCount); n < Math.ceil(end * pageCount); n++) {
      const from = Math.max(start, n / pageCount),
        to = Math.min(end, (n + 1) / pageCount);
      const index = n % pageCount,
        page = resident[index % resident.length];
      const sharp = page && page.index === index;
      const source = sharp ? page.image : texture.image;
      const sx = sharp ? model.gutter + (from * pageCount - n) * tier.width : wrap(from) * texture.period;
      const sw = (to - from) * (sharp ? pageCount * tier.width : texture.period);
      const sourceHeight = sharp ? tier.height : source.height;
      context.drawImage(
        source,
        sx,
        (sharp ? model.gutter : 0) + top * sourceHeight,
        sw,
        (bottom - top) * sourceHeight,
        ((from - start) * width) / (end - start),
        0,
        ((to - from) * width) / (end - start) + overlap,
        height,
      );
    }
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
    return { image: strip, packed: image, meta, period };
  }
  async function load(meta) {
    const image = new Image();
    image.decoding = "async";
    image.src = meta.src;
    await image.decode();
    return unpack(image, meta);
  }
  function planPages() {
    if (!ready || !visible || !pose || document.hidden || navigator.connection?.saveData) return;
    const target = (pose.r * Math.min(devicePixelRatio || 1, 2) * 1.6) / pose.arc;
    let level = model.pages[0];
    for (const candidate of model.pages) {
      if (renderer && !renderer.fits(candidate)) break;
      level = candidate;
      if (target <= pageCount * level.width) break;
    }
    const center = Math.floor(wrap(phase) * pageCount);
    if (level === tier && center === centerPage) return;
    if (tier !== level) {
      tier = level;
      resident.fill(null);
      renderer?.resetPages();
    }
    centerPage = center;
    wanted = [0, 1, -1, 2, -2].map((offset) => (center + offset + pageCount) % pageCount);
    loadVisible();
  }
  function loadVisible() {
    if (!visible || document.hidden || navigator.connection?.saveData) return;
    for (const index of wanted) {
      if (pending.size >= 2) break;
      const level = tier,
        url = level.urls[index];
      if (resident[index % resident.length]?.index === index || pending.has(url) || failedPages.has(url)) continue;
      pending.add(url);
      const image = new Image();
      image.decoding = "async";
      image.src = url;
      image
        .decode()
        .then(() => {
          if (level !== tier || !wanted.includes(index)) return;
          resident[index % resident.length] = { index, image };
          renderer?.uploadPage(level, index, image);
          paint();
          if (index === centerPage) showSurface();
        })
        .catch(() => {
          failedPages.add(url);
          if (!retriedPages.has(url)) {
            retriedPages.add(url);
            setTimeout(() => {
              failedPages.delete(url);
              loadVisible();
            }, 1800);
          }
        })
        .finally(() => {
          pending.delete(url);
          loadVisible();
        });
    }
  }
  window.addEventListener("online", () => {
    failedPages.clear();
    loadVisible();
  });
  function showSurface() {
    if (!ready || presented) return;
    presented = true;
    clearTimeout(openingTimer);
    root.classList.add("is-ready");
    sync();
  }
  function canRun() {
    return (
      ready &&
      presented &&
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
    // Favor smooth playback on slower GPUs and software canvases. Pausing restores inspection resolution.
    slowFrames = dt > 38 && dt < 200 ? slowFrames + 1 : 0;
    const nativeWidth = Math.max(1440, Math.min(pose.w, 2800));
    const floorWidth = renderer ? nativeWidth : 920;
    if (!paused && slowFrames >= 8 && canvas.width > floorWidth + 1) {
      const budget = Math.max(floorWidth, Math.floor(canvas.width * 0.8));
      if (renderer) motionPixelWidth = budget;
      else softwarePixelWidth = budget;
      slowFrames = 0;
      resize();
    }
    if (dt > 0) {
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
    planPages();
  }
  function hit(event) {
    if (!pose || !ready) return -1;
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
    showSurface();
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
    if (ready) resize();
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
    if (e.pointerType === "mouse" && hit(e) >= 0) {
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
    showSurface();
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
      if (hovering !== i >= 0) {
        hovering = i >= 0;
        if (hovering) speed = 0;
        sync();
      }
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
    if (ready) resize();
    speed = 0;
    sync();
  });
  document.addEventListener("visibilitychange", () => {
    sync();
    loadVisible();
  });
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  const sizeObserver = new ResizeObserver(resize);
  sizeObserver.observe(stage);
  sizeObserver.observe(document.querySelector(".byline-names"));
  sizeObserver.observe(document.querySelector(".hero-introduction"));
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
    loadVisible();
  }).observe(stage);
  const engraving = new Image();
  engraving.decoding = "async";
  engraving.src = model.lining;
  engraving
    .decode()
    .then(() => {
      lining = engraving;
      if (pose) paint();
    })
    .catch(() => {});
  load(model.preview)
    .then((t) => {
      texture = t;
      ready = true;
      resize();
      if (navigator.connection?.saveData) showSurface();
      else openingTimer = setTimeout(showSurface, 900);
      sync();
    })
    .catch(() => {
      root.classList.add("ring-fallback");
      buttons.forEach((b) => (b.tabIndex = 0));
    });
  // Project the two paper surfaces from the same material angle. The back
  // faces the reader from the inside, so its image coordinates are mirrored.
  function makeGraphics() {
    const surface = document.createElement("canvas");
    const gl = surface.getContext("webgl", { alpha: true, antialias: true, depth: false, stencil: false });
    if (!gl) return null;
    const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const fits = (level) => Math.max(2 * (level.width + 2 * model.gutter), 4 * (level.height + 2 * model.gutter)) <= maxSize;
    if (!fits(model.pages[0]) || maxSize < 2048) return null;
    const vertex = `
      attribute vec2 edge;
      uniform vec2 view, origin, bank;
      uniform float radius, height, depth, angle, face, rim;
      varying vec2 uv;
      varying float screenY;
      void main() {
        float a = edge.x, local = a + angle;
        float wave = .049 * sin(2.0*local+.25) + .021 * cos(3.0*local-.68);
        float radial = 1.0 - rim * edge.y * .012;
        vec2 p = vec2(radius * sin(a) * radial, depth * cos(a) * radial + radius * wave + height * (mix(edge.y,0.0,rim)-.5));
        p = origin + vec2(bank.x*p.x-bank.y*p.y,bank.y*p.x+bank.x*p.y);
        screenY = p.y;
        gl_Position = vec4(2.0*p.x/view.x-1.0,1.0-2.0*p.y/view.y,0.0,1.0);
        uv = edge;
      }`;
    const fragment = `
      precision highp float;
      varying vec2 uv;
      varying float screenY;
      uniform sampler2D prints, engraving, sharpPrints;
      uniform vec2 pageSize, readyPages;
      uniform float pageCount;
      uniform vec2 tile;
      uniform float blocks, gutter, angle, phase, arc, face, rim, height, veil, ink, liningRepeats;
      const vec3 paper = vec3(.9882,.9922,.9804);
      const float tau = 6.28318530718;
      void main() {
        float a = uv.x, x = sin(a);
        vec3 col;
        if (rim > .5) {
          col = mix(vec3(.58,.51,.36), vec3(.99,.95,.79), .55+.4*cos(3.3*x-.8));
        } else if (face > .5) {
          float u = fract(phase + a*arc);
          float page = u*pageCount, id = floor(page), slot = mod(id,8.0);
          float ready = id < 8.0 ? readyPages.x : readyPages.y;
          if (mod(floor(ready/exp2(slot)),2.0) > .5) {
            vec2 pitch = pageSize + 2.0*gutter;
            vec2 origin = vec2(mod(slot,2.0),floor(slot/2.0))*pitch;
            vec2 pixel = origin + gutter + vec2(fract(page),uv.y)*pageSize;
            col = texture2D(sharpPrints,pixel/(vec2(2.0,4.0)*pitch)).rgb;
          } else {
            float block = u*blocks;
            vec2 coord = vec2(gutter+fract(block)*tile.x, floor(block)*(tile.y+2.0*gutter)+gutter+uv.y*tile.y);
            col = texture2D(prints,coord/vec2(tile.x+2.0*gutter,(tile.y+2.0*gutter)*blocks)).rgb;
          }
          col = mix(col,vec3(.065,.14,.11),smoothstep(.69,1.,abs(x))*.46);
          float hem = 1.0-smoothstep(.0,1.3,(1.0-uv.y)*height);
          col = mix(col,vec3(.59,.53,.4),.7*hem);
        } else {
          vec3 jade = mix(vec3(.22,.35,.29),vec3(.56,.65,.58),.5+.45*cos(3.5*x+.7));
          float u = (.75-(a+angle)/tau)*liningRepeats + .22;
          vec3 drawing = texture2D(engraving,vec2(u,uv.y)).rgb;
          col = mix(jade,drawing,.9*ink);
        }
        if (face < .5) {
          float mist = 1.0-smoothstep(veil-8.0,veil+82.0,screenY);
          col = mix(col,paper,.05+.81*mist);
        }
        gl_FragColor = vec4(col,1.0);
      }`;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    const uniform = Object.fromEntries(
      "view origin bank radius height depth angle face rim veil prints engraving sharpPrints pageSize readyPages pageCount tile blocks gutter phase arc ink liningRepeats"
        .split(" ")
        .map((name) => [name, gl.getUniformLocation(program, name)]),
    );
    const vertices = [],
      segments = 192;
    for (const back of [true, false]) {
      for (let i = 0; i <= segments; i++) {
        const a = back ? Math.PI * (1.5 - i / segments) : Math.PI * (i / segments - 0.5);
        vertices.push(a, 0, a, 1);
      }
    }
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    const edge = gl.getAttribLocation(program, "edge");
    gl.enableVertexAttribArray(edge);
    gl.vertexAttribPointer(edge, 2, gl.FLOAT, false, 0, 0);
    const textures = [0, 1, 2].map((unit) => {
      const image = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, image);
      for (const [p, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, p, v);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([110, 138, 122, 255]));
      return image;
    });
    gl.uniform1i(uniform.prints, 0);
    gl.uniform1i(uniform.engraving, 1);
    gl.uniform1i(uniform.sharpPrints, 2);
    gl.uniform1f(uniform.pageCount, model.pages[0].urls.length);
    gl.uniform1f(uniform.blocks, model.blocks);
    gl.uniform1f(uniform.gutter, model.gutter);
    let lastPrint, lastLining, allocatedTier;
    function upload(unit, source) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, textures[unit]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    return {
      surface,
      fits,
      resetPages() {
        gl.uniform2f(uniform.readyPages, 0, 0);
      },
      uploadPage(level, index, image) {
        const w = image.naturalWidth,
          h = image.naturalHeight;
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, textures[2]);
        if (allocatedTier !== level) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2 * w, 4 * h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          gl.uniform2f(uniform.pageSize, level.width, level.height);
          allocatedTier = level;
        }
        const slot = index % resident.length;
        gl.texSubImage2D(gl.TEXTURE_2D, 0, (slot % 2) * w, Math.floor(slot / 2) * h, gl.RGBA, gl.UNSIGNED_BYTE, image);
        const masks = [0, 0];
        for (const entry of resident) {
          if (entry) masks[Math.floor(entry.index / 8)] |= 1 << (entry.index % 8);
        }
        gl.uniform2f(uniform.readyPages, masks[0], masks[1]);
      },
      draw() {
        if (texture !== lastPrint) {
          upload(0, texture.packed);
          gl.uniform2f(uniform.tile, texture.meta.width, texture.meta.height);
          lastPrint = texture;
        }
        if (lining && lining !== lastLining) {
          upload(1, lining);
          // The lining is power-of-two. Filter across its wrap and along the far curves.
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.uniform1f(uniform.liningRepeats, liningRepeats);
          gl.uniform1f(uniform.ink, 1);
          lastLining = lining;
        }
        const { w, ch, r, cx, cy, h, depth, roll, veil, arc } = pose;
        gl.viewport(0, 0, surface.width, surface.height);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(uniform.view, w, ch);
        gl.uniform2f(uniform.origin, cx, cy);
        gl.uniform2f(uniform.bank, Math.cos(roll), Math.sin(roll));
        for (const [name, value] of Object.entries({ radius: r, height: h, depth, angle: turn, phase, arc, veil }))
          gl.uniform1f(uniform[name], value);
        const count = (segments + 1) * 2;
        for (const face of [0, 1]) {
          gl.uniform1f(uniform.face, face);
          for (const rim of [0, 1]) {
            gl.uniform1f(uniform.rim, rim);
            gl.drawArrays(gl.TRIANGLE_STRIP, face * count, count);
          }
        }
      },
    };
  }
})();
