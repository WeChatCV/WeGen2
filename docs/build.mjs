import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
// Keep critical presentation and interactions in the HTML response.
const root = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFileSync(join(root, name), "utf8");
const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
let html = read("index.html");
function replaceBlock(name, content) {
  const pattern = new RegExp(`<!-- INLINE_${name}_START -->[\\s\\S]*?<!-- INLINE_${name}_END -->`);
  if (!pattern.test(html)) throw new Error(`Missing inline ${name} markers`);
  html = html.replace(pattern, () => `<!-- INLINE_${name}_START -->\n${content}\n<!-- INLINE_${name}_END -->`);
}
const gallery = JSON.parse(read("gallery.json"));
const ring = JSON.parse(read("ring-layout.json"));
const byId = new Map(gallery.map((item) => [item.id, item]));
const expected = [...JSON.parse(read("canopy.json")).flat(), ...JSON.parse(read("scroll.json")).flat()];
const entries = new Set(ring.cells.map(([id]) => id));
if (expected.length !== entries.size || expected.some((id) => !entries.has(id) || !byId.has(id))) {
  throw new Error("Run build-ring.py after changing the artwork selection");
}
const buttons = ring.cells
  .map(
    ([id]) =>
      `<button type="button" tabindex="-1" data-artwork="${escapeHtml(id)}" data-thumb="assets/gallery/${escapeHtml(byId.get(id).asset || id)}-480.webp">${escapeHtml(byId.get(id).title)}</button>`,
  )
  .join("");
replaceBlock(
  "SCROLL",
  `<style>${read("art-ring.css")}</style>
<noscript><style>.art-ring .ring-steps,.art-ring [data-scroll-toggle],.art-ring .art-scroll-hint{display:none}</style></noscript>
<section class="art-scroll art-ring" aria-label="A rotating ring of WeGen2 creations">
  <div class="art-ring-stage" role="group" aria-label="Artwork ring. Drag to rotate, or use the arrow keys and Enter to explore an artwork.">
    <picture>
      <source media="(max-width:600px)" srcset="assets/ring/masthead-phone-7034bb0822.webp" />
      <img class="art-ring-poster" src="assets/ring/masthead-desktop-b21f12c525.webp" srcset="assets/ring/masthead-desktop-b21f12c525.webp 1440w, assets/ring/masthead-wide-ee87591883.webp 2304w" sizes="(max-width:1960px) 100vw, 1960px" width="1440" height="867" alt="A ring of WeGen2 artworks with an engraved green paper lining" draggable="false" />
    </picture>
    <canvas aria-hidden="true"></canvas>
    <div class="art-ring-entries">${buttons}</div>
    <div class="ring-lift" aria-hidden="true"><div class="ring-lift-print"><canvas></canvas><span class="art-ring-title" hidden></span></div></div>
  </div>
  <div class="art-scroll-controls"><p>A collection of imagined worlds.</p><div><span class="art-scroll-hint">Drag to rotate</span><span class="ring-steps"><button type="button" data-ring-step="-1" aria-label="Previous artwork"></button><button type="button" data-ring-step="1" aria-label="Next artwork"></button></span><button type="button" data-scroll-toggle aria-pressed="false" aria-label="Pause artwork motion"><i aria-hidden="true"></i><span>Pause</span></button><a href="#gallery">Explore capabilities</a></div></div>
  <script type="application/json" class="ring-layout">${JSON.stringify(ring).replaceAll("<", "\\u003c")}</script>
</section>
<script id="canvas-controller">${read("art-scroll.js")}</script>`,
);
// A section-only rebuild preserves independent editorial changes elsewhere in the published HTML.
if (process.argv.includes("--ring-only")) {
  writeFileSync(join(root, "index.html"), html);
  process.exit(0);
}
// Browsing the canvas only needs an index. Fetch each exact, original record
// on intent/open instead of sending every prompt with the first screen.
mkdirSync(join(root, "assets/cases"), { recursive: true });
const galleryIndex = gallery.map((item) => {
  const data = JSON.stringify(item);
  const hash = createHash("sha256").update(data).digest("hex").slice(0, 12);
  const detailUrl = `assets/cases/${item.id}-${hash}.json`;
  writeFileSync(join(root, detailUrl), JSON.stringify(item, null, 2) + "\n");
  const { prompt, description, alt, frames, ...index } = item;
  if (frames) index.frames = frames.map(({ prompt, alt, ...frame }) => frame);
  return { ...index, detailUrl };
});
if (process.argv.includes("--ring-gallery")) {
  const indexTag = /(<script\b[^>]*\bid="gallery-data"[^>]*>)([\s\S]*?)(<\/script>)/;
  if (!indexTag.test(html)) throw new Error("Missing gallery index");
  html = html.replace(indexTag, (_, open, content, close) => {
    const leading = content.match(/^\s*/)[0];
    const trailing = content.match(/\s*$/)[0];
    const indent = leading.split("\n").at(-1);
    const json = JSON.stringify(galleryIndex, null, leading.includes("\n") ? 2 : 0)
      .replaceAll("<", "\\u003c")
      .replaceAll("\n", "\n" + indent);
    return open + leading + json + trailing + close;
  });
  writeFileSync(join(root, "index.html"), html);
  process.exit(0);
}
const preview = (item, width) => `assets/canvas/${escapeHtml(item.asset || item.id)}-${width}.webp`;
replaceBlock(
  "STYLE",
  `<style>\n${read("style.css")}
${read("editorial.css")}\n</style>`,
);
replaceBlock(
  "GALLERY",
  gallery
    .filter((item) => item.featured === true)
    .map((item) => {
      const id = escapeHtml(item.id);
      const asset = escapeHtml(item.asset || item.id);
      const task = escapeHtml(item.task || "Text to image");
      const capability = { "Text & layout": "Create", "Multi-turn editing": "Edit", "Reference composition": "Combine" }[item.task];
      const frames = item.frames || [];
      const miniatures =
        frames.length > 1
          ? `<span class="gallery-mini-strip" aria-hidden="true">${frames
              .slice(0, -1)
              .map(
                (frame) =>
                  `<span><img data-src="assets/gallery/${escapeHtml(frame.asset)}-160.webp" width="${frame.width}" height="${frame.height}" decoding="async" alt="" /><span>${escapeHtml(frame.label)}</span></span>`,
              )
              .join("")}<span class="gallery-result-label">${escapeHtml(frames.at(-1).label)} above</span></span>`
          : "";
      return `<figure class="gallery-card" data-category="${task}">
    <p class="gallery-capability">${escapeHtml(capability)}</p>
    <button class="gallery-open" type="button" data-artwork="${id}" aria-label="Explore ${escapeHtml(item.title)}">
      <span class="gallery-main-image"><img data-src="${preview(item, 480)}" data-srcset="${preview(item, 480)} 480w, assets/gallery/${asset}-960.webp ${Math.min(960, item.width)}w" sizes="(max-width: 600px) calc(100vw - 40px), (max-width: 1000px) 46vw, 30vw" width="${item.width}" height="${item.height}" decoding="async" alt="${escapeHtml(item.alt)}" />
      <span class="gallery-open-label" aria-hidden="true">${frames.length > 1 ? "Explore the process" : "View artwork"} <span>+</span></span></span>
      ${miniatures}
    </button>
    <figcaption><h3>${escapeHtml(item.title)}</h3><span>${task}${frames.length > 1 ? ` · ${frames.length} images` : ""}</span></figcaption>
  </figure>`;
    })
    .join("\n"),
);
replaceBlock(
  "DATA",
  [
    ["reference", "reference-map.json"],
    ["links", "links.json"],
    ["preview", "preview-map.json"],
    ["film-config", "film-config.json"],
    ["gallery", "gallery.json"],
  ]
    .map(
      ([id, file]) =>
        `<script type="application/json" id="${id}-data">${JSON.stringify(id === "gallery" ? galleryIndex : JSON.parse(read(file))).replaceAll("<", "\\u003c")}</script>`,
    )
    .join("\n"),
);
replaceBlock("APP", `<script>\n${read("app.js") + "\n" + read("film-player.js") + "\n" + read("gallery.js")}\n</script>`);
writeFileSync(join(root, "index.html"), html);
console.log("Prepared standalone WeGen2 HTML");
