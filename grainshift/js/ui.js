"use strict";
// ============================================================
//  UI: rendering, input, toolbars, menus
// ============================================================

const VIEWS = { 1: "", 2: "thermal", 3: "basic", 4: "streak" };
// canvas size setting -> pixel size, like the original ("wide" uses medium pixels on a wider canvas)
const CANVAS_SIZES = { tiny: 12, small: 8, medium: 6, wide: 6, large: 4 };
const SLOTS = 12;

const UI = {
  current: "sand", category: "land", mouseSize: 7, preferredSize: 7, paintColor: "#ff0000", replace: false, shift: false,
  mouse: { x: -1, y: -1, down: false, pointer: null, button: 0, lastX: null, lastY: null, inside: false, lineStart: null },
  undo: [], redo: [], modalOpen: false, wasPaused: false, paused: false, hiding: false,
  dragging: null, prevElement: null, storedElement: null,
  selection: null, clipboard: null, placingStamp: null, ruler: null, lookupSet: null, editing: null, editMode: false,
};

const playground = document.getElementById("app");
const borderOptions = document.getElementById("borderOptions");
const borderTint = document.getElementById("borderTint");
const borderSpeed = document.getElementById("borderSpeed");
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const off = document.createElement("canvas");
const offCtx = off.getContext("2d");
let imageData, buf32, sky, liquidDepth;

// ---------- setup ----------
const SETTINGS_VERSION = 2;
function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem("sbx_settings") || "{}");
    if (s.version === SETTINGS_VERSION) Object.assign(settings, s);
  } catch (e) { }
}
function saveSettings() { try { localStorage.setItem("sbx_settings", JSON.stringify(Object.assign({}, settings, { version: SETTINGS_VERSION }))); } catch (e) { } }

// Fit the brush, tools and first palette rows alongside the drawing area.
function canvasDims() {
  let ps = CANVAS_SIZES[settings.canvasSize] || 6;
  const iw = window.innerWidth, ih = window.innerHeight - document.querySelector(".mode-bar").offsetHeight;
  let w, h;
  if (iw < 700) ps = Math.max(2, ps - 1);
  w = Math.min(1120, iw - (iw < 700 ? 8 : 32));
  h = Math.max(216, Math.min(580, ih - (iw < 700 ? 344 : 279)));
  if (settings.canvasSize === "wide") { h = Math.max(216, ih / 1.6); w = iw - 10; }
  w = Math.min(w, iw);
  return { ps, gw: Math.max(10, Math.floor(w / ps) - 1), gh: Math.max(10, Math.floor(h / ps) - 1) };
}
function setupCanvas(keep) {
  const { ps, gw, gh } = canvasDims();
  settings.pixelSize = ps;
  const saved = keep ? serialize() : null;
  const rim = settings.border === "destroyable" ? 2 : 0;
  initGrid(gw + rim, gh + rim);
  if (saved) deserialize(saved);
  sizeCanvasToGrid();
}
function sizeCanvasToGrid() {
  const ps = settings.pixelSize;
  canvas.width = W * ps; canvas.height = H * ps;
  canvas.style.width = W * ps + "px";
  playground.style.setProperty("--board", W * ps + "px");
  off.width = W; off.height = H;
  imageData = offCtx.createImageData(W, H);
  buf32 = new Uint32Array(imageData.data.buffer);
  // Streak reuses the previous simulation frame. Start it opaque so that
  // drawImage replaces every cursor/selection overlay, even on a fresh grid.
  buf32.fill(pack(parseColor(settings.bg)));
  liquidDepth = new Uint8Array(W * H);
  sky = new Uint32Array(W * H);
  for (let y = 0; y < H; y++) {
    sky.fill(pack(mix([10, 13, 28], [26, 35, 65], y / H)), y * W, (y + 1) * W);
  }
  for (let i = 0; i < W * H / 172; i++) {
    const index = Math.floor(Math.abs(Math.sin(i * 177.31)) * 144427) % sky.length;
    sky[index] = pack(i % 5 ? [36, 45, 73] : [55, 62, 94]);
  }
}

// ---------- rendering ----------
const pack = c => (255 << 24) | (clamp(c[2] | 0, 0, 255) << 16) | (clamp(c[1] | 0, 0, 255) << 8) | clamp(c[0] | 0, 0, 255);
function hslRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}
// thermal view: 0°C is blue, 100°C and up is red (same scale as the original)
function thermalColor(t) { return hslRgb(clamp(255 - Math.round(t / 100 * 255), 0, 225), 100, 50); }
// Water types share the same lighting, with a different tint at depth.
// A small palette per material keeps the full canvas free of per-cell color
// allocations. Rows 0..24 are the surface and pool, 25..26 are a falling jet.
const ripple = Uint8Array.from({ length: 128 }, (_, i) => Math.round(7.5 + 7.5 * Math.sin(i * Math.PI / 64)));
const waterTints = {
  water:       [[34, 158, 245], [24, 58, 159]],
  salt_water:  [[29, 188, 232], [15, 75, 155]],
  sugar_water: [[100, 171, 244], [69, 78, 171]],
  dirty_water: [[54, 144, 101], [16, 74, 70]],
  seltzer:     [[101, 201, 255], [47, 95, 180]],
};
function liquidPalette(e) {
  const base = e._colors[0];
  const [body, deep] = waterTints[e.name] || [mix(base, [255, 255, 255], .09), mix(base, [14, 22, 50], .38)];
  const light = [233, 255, 255];
  const palette = [];
  for (let row = 0; row <= 26; row++) {
    const pool = mix(body, deep, Math.min(row / 24, 1));
    for (let j = 0; j < 16; j++) {
      const wave = j / 15;
      let color;
      if (row === 0) color = mix(body, light, .18 + wave * .57);
      else if (row >= 25) color = mix(body, light, (row === 26 ? .32 : .02) + wave * .3);
      else color = mix(pool, light, wave * (e.waterBased ? .085 : .04));
      palette.push(color);
    }
  }
  return palette;
}
function liquidColor(p, palette) {
  let row = liquidDepth[p.x + p.y * W];
  const x = p.x, y = p.y;
  let light;
  if (p.drop >= 2) {
    row = isEmpty(x - 1, y) || isEmpty(x + 1, y) ? 26 : 25;
    const fall = y * 9 - tick * 17;
    light = ripple[(fall + x * 43 + ripple[(x * 31 + fall) & 127] * 2) & 127];
  } else {
    // Interference between two slow waves keeps the water moving even
    // when its surface is above the viewport.
    const bend = ripple[(x * 4 + y * 2 + tick) & 127];
    const a = ripple[(x * 8 + y * 5 - tick * 2 + bend * 3) & 127];
    const b = ripple[(x * 3 - y * 9 + tick + bend * 2) & 127];
    light = row === 0 ? a : (a * b) >> 4;
  }
  return palette[row * 16 + light];
}

function pixelColor(p, e) {
  const v = settings.view;
  if (v === 2) return thermalColor(p.temp);
  if (p.element === "border") return v === 3 ? p.c : e.render(p);
  if (p.con && p.element === "fuse") return p.con.c;
  let c = p.painted ? p.c : v === 3 ? e._colors[0] : e.render ? e.render(p) : p.c;
  if (settings.fancy && v === 1 && !p.painted) {
    if (e.liquidPalette) {
      c = liquidColor(p, e.liquidPalette);
    } else if (p.element === "dye") {
      // Dye keeps the individual colors carried by its particles.
      const depth = liquidDepth[p.x + p.y * W];
      c = depth ? mix(p.c, [14, 22, 50], depth / 72) : mix(p.c, [255, 255, 255], .3);
    } else if (p.element === "magma") {
      const wave = Math.sin(p.x * .47 + tick * .11 + Math.cos(p.y * .53 + tick * .03)) +
        .67 * Math.cos(p.y * .72 - tick * .12 + Math.sin(p.x * .42));
      c = mix([211, 41, 28], [255, 192, 39], .46 + wave * .22 + (c[1] - 102) / 250);
      if (isEmpty(p.x, p.y - 1)) c = [255, 204 + 38 * wave, 80];
    } else if (p.element === "steam") {
      c = mix(c, [83, 112, 161], .32 + .16 * Math.sin(p.y + tick * .18));
    } else if (p.temp > 350 && e.state === "solid" && !p.burning) {
      c = mix(c, [255, 86, 24], clamp((p.temp - 350) / 850, 0, .82));
    }
  }
  if (p.charge && !e.render) c = mix(c, [255, 255, 0], 0.5);
  if (v !== 3 && p.burning && !e.isFire) c = mix(c, rand() < 0.5 ? [255, 120, 0] : [255, 60, 0], 0.35);
  return c;
}
function render() {
  if (UI.hiding) { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, canvas.width, canvas.height); drawCursor(); return; }
  const view = settings.view;
  if (view === 4) {
    const d = imageData.data;
    const [r, g, b] = parseColor(settings.bg);
    for (let i = 0; i < d.length; i += 4) {
      d[i] = r + Math.trunc((d[i] - r) * .88);
      d[i + 1] = g + Math.trunc((d[i + 1] - g) * .88);
      d[i + 2] = b + Math.trunc((d[i + 2] - b) * .88);
    }
  } else if (view === 1 && settings.fancy && settings.bg === "#0c1020") buf32.set(sky);
  else buf32.fill(pack(parseColor(settings.bg)));
  const fancy = settings.fancy && view === 1;
  if (fancy) {
    for (let i = W; i < grid.length; i++) {
      const above = grid[i - W];
      const material = above && E(above);
      liquidDepth[i] = material && !above.drop && (material.flowRate || material.name === "bubble" || material.category === "life")
        ? Math.min(liquidDepth[i - W] + 1, 24) : 0;
    }
  }
  const glows = [], fish = [];
  let visibleCount = 0;
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i];
    if (p.del) continue;
    const e = elements[p.element];
    visibleCount++;
    const c = pixelColor(p, e);
    buf32[p.x + p.y * W] = pack(c);
    if (fancy && p.element === "fish") fish.push(p);
    if (fancy && p.element === "magma" && isEmpty(p.x, p.y - 1)) {
      const age = (tick + p.x * 31) % 83;
      const x = p.x + Math.round(1.5 * Math.sin(age * .31));
      const y = p.y - 1 - Math.floor(age * .6);
      if (age < 17 && isEmpty(x, y)) buf32[x + y * W] = pack([255 - age * 7, 166 - age * 8, 42]);
    }
    if (fancy && e.liquidPalette && tick - p.splash < 8) {
      const age = tick - p.splash;
      const y = p.y - Math.round(1 + age * (7 - age) * .25);
      const x = p.x + (p.flow || 1) * Math.ceil(age / 2);
      if (isEmpty(x, y)) buf32[x + y * W] = pack(e.liquidPalette[12]);
    }
    if (fancy && (e.glow || (e.glowLit && tick - (p.lit ?? -99) < 8) || (e.glowCharged && (p.charge || p.chargeCD)) || (e.glowLight && c[1] > 200))) {
      if (isEmpty(p.x, p.y - 1) || isEmpty(p.x, p.y + 1) || isEmpty(p.x - 1, p.y) || isEmpty(p.x + 1, p.y)) glows.push(p, c);
    }
  }
  // soft "+" glow around glowing pixels
  for (let i = 0; i < glows.length; i += 2) {
    const p = glows[i], c = glows[i + 1];
    for (const [dx, dy] of ADJ4) {
      const x = p.x + dx, y = p.y + dy;
      if (x < 0 || y < 0 || x >= W || y >= H || grid[x + y * W]) continue;
      const j = x + y * W, o = buf32[j];
      const r = o & 255, g = (o >> 8) & 255, b = (o >> 16) & 255;
      buf32[j] = pack([r + (c[0] - r) * 0.45, g + (c[1] - g) * 0.45, b + (c[2] - b) * 0.45]);
    }
  }
  // A tail makes the direction of each swimmer visible without giving
  // it extra collision cells. Only paint over water in the normal view.
  for (const p of fish) {
    const d = p.dir || 1;
    const wave = (tick + p.y) % 12 < 6 ? -1 : 1;
    for (const [dx, dy] of [[1, 0], [2, wave]]) {
      const x = p.x - d * dx, y = p.y + dy;
      const behind = pixelAt(x, y);
      if (behind && E(behind).waterBased && !behind.painted) buf32[x + W * y] = pack(p.c);
    }
  }
  UI.visibleCount = visibleCount;
  offCtx.putImageData(imageData, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
  drawToolOverlays();
  drawCursor();
}
// brush square: odd sizes are centered, even sizes lean up-left (like the original)
function brushBounds(cx, cy, size = UI.mouseSize) {
  const lo = Math.trunc(size / 2), hi = lo - (size % 2 ? 0 : 1);
  return [cx - lo, cy - lo, cx + hi, cy + hi];
}
function drawCursor() {
  const m = UI.mouse;
  if (!m.inside) return;
  const ps = settings.pixelSize;
  const [x0, y0, x1, y1] = brushBounds(m.x, m.y);
  ctx.strokeStyle = "rgba(255,255,255,0.75)";
  ctx.lineWidth = 1;
  if (elements[UI.current].flowRate && UI.mouseSize >= 5 && !(m.down && m.button === 2)) {
    ctx.beginPath();
    ctx.arc((m.x + .5) * ps, (m.y + .5) * ps, UI.mouseSize * ps / 2, 0, 2 * Math.PI);
    ctx.stroke();
  } else ctx.strokeRect(x0 * ps + 0.5, y0 * ps + 0.5, (x1 - x0 + 1) * ps - 1, (y1 - y0 + 1) * ps - 1);
  if (UI.sizeChangedAt && performance.now() - UI.sizeChangedAt < 1000) {
    const txt = String(UI.mouseSize);
    const tx = UI.mouseSize < 5 ? x0 * ps - txt.length * 9 : (x0 + x1 + 1) / 2 * ps, ty = UI.mouseSize < 5 ? y0 * ps - 4 : (y0 + y1 + 1) / 2 * ps;
    ctx.font = "bold 16px Silkscreen, monospace";
    ctx.textAlign = UI.mouseSize < 5 ? "left" : "center"; ctx.textBaseline = "middle";
    ctx.lineWidth = 4; ctx.strokeStyle = "#000"; ctx.strokeText(txt, tx, ty);
    ctx.fillStyle = "#ffff00"; ctx.fillText(txt, tx, ty);
    ctx.lineWidth = 1;
  }
  if (m.lineStart) {
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo((m.lineStart[0] + 0.5) * ps, (m.lineStart[1] + 0.5) * ps); ctx.lineTo((m.x + 0.5) * ps, (m.y + 0.5) * ps); ctx.stroke();
    ctx.setLineDash([]);
  }
}

// ---------- drawing ----------
function brushCells(cx, cy, fn) {
  const [x0, y0, x1, y1] = brushBounds(cx, cy);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (inBounds(x, y)) fn(x, y);
}
function linePoints(x0, y0, x1, y1) {
  const pts = [];
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (let i = 0; i < 4000; i++) {
    pts.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return pts;
}
// A straight stroke of overlapping circles covers one continuous interval per
// column. Merge these first so a fast drag visits each covered cell only once.
function liquidStrokeCells(pts, visit) {
  const radius = UI.mouseSize / 2;
  const top = new Int32Array(W).fill(H), bottom = new Int32Array(W).fill(-1);
  for (const [cx, cy] of pts) {
    const [x0, y0, x1, y1] = brushBounds(cx, cy);
    for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
      const dy = Math.floor(Math.sqrt(Math.max(0, radius * radius - (x - cx) ** 2)));
      top[x] = Math.min(top[x], UI.mouseSize < 5 ? y0 : cy - dy);
      bottom[x] = Math.max(bottom[x], UI.mouseSize < 5 ? y1 : cy + dy);
    }
  }
  for (let x = 0; x < W; x++) {
    const last = Math.min(H - 1, bottom[x]);
    for (let y = Math.max(0, top[x]); y <= last; y++) visit(x, y);
  }
}
// Apply the current element along a line of brush positions (each cell only once).
function applyStroke(pts, name, first) {
  const e = elements[name];
  if (!e) return;
  const [lx, ly] = pts[pts.length - 1];
  if (name === "pick") {
    if (!first) return;
    const p = pixelAt(lx, ly);
    if (p) {
      if (p.element === "border") {
        borderTint.value = toHex(p.c);
        borderSpeed.value = String(p.borderSpeed ?? 1);
      }
      selectElement(p.element, false);
      // Shift+Pick also copies the pixel's temperature, color and other properties
      if (UI.shift) { const props = Object.assign({}, p); for (const k of ["x", "y", "element", "del", "done", "start"]) delete props[k]; props.c = p.c.slice(); UI.elementProp = props; }
    }
    UI.mouse.down = false;
    return;
  }
  if (name === "debug") { if (first) { const p = pixelAt(lx, ly); if (p) showPixelInfo(p); } UI.mouse.down = false; return; }
  if (["drag", "ruler", "select", "copy", "cut", "paste"].includes(name)) return;
  if (e.placeOnce) { if (first) e.onPlace(lx, ly); return; }
  // some elements (bombs, lightning) can only be placed every few ticks with a 1-pixel brush
  if (e.cooldown && (UI.mouseSize === 1 || e.tool) && !UI.paused) {
    if (UI.lastPlaced === name && tick >= UI.lastPlace && tick - UI.lastPlace < e.cooldown) return;
    pts = [pts[pts.length - 1]];
  }
  UI.lastPlace = tick; UI.lastPlaced = name;
  const done = !e.flowRate && pts.length > 1 ? new Set() : null;
  const chance = e.placeChance ?? 1;
  const mixList = [];
  // Per column, zero means untouched, a positive value is the first blocked
  // row plus one, and -1 means the brush already placed a pixel.
  const columns = new Int32Array(W);
  let touched = false, placed = false;
  const pour = e.behavior === "LIQUID" || e.behavior === "POWDER";
  const aquatic = e.behavior === "SWIM" || ["bubble", "kelp", "coral", "algae", "ice"].includes(name);
  const tint = name === "border" ? parseColor(borderTint.value) : null;
  const speed = tint ? Number(borderSpeed.value) : 1;
  const place = (x, y) => {
    const np = createPixel(name, x, y);
    if (!np) return;
    if (tint) { np.c = tint.slice(); np.borderSpeed = speed; }
    // Keep a held stream connected to the cells already falling below it.
    if (e.flowRate && !first && !UI.paused) {
      np.start = tick - 1;
      np.drop = e.flowRate === 1 ? 3 : 1;
    }
    if (UI.elementProp) Object.assign(np, structuredClone(UI.elementProp));
    else if (name === "plant") np.g = randInt(3, 8);
    placed = true;
    columns[x] = -1;
  };
  const visit = (x, y, cx, cy) => {
    const k = x + y * W;
    if (done) {
      if (done.has(k)) return;
      done.add(k);
    }
    const p = grid[k];
    if (p) touched = true;
    if (e.flowRate && p?.element === name && !p.burning && !UI.elementProp) {
      if (!UI.replace) {
        if (!columns[x] && (first || !p.drop)) columns[x] = y + 1;
        return;
      }
      if (!first) return;
    }
    if (name === "mix") { if (p && ((E(p).movable && !E(p).noMix) || UI.shift)) mixList.push(p); return; }
    if (name === "lookup") { if (p) UI.lookupSet.add(p.element); return; }
    if (name === "group" || name === "ungroup") { if (p) UI.editing.add(p); return; }
    // tools act on existing pixels; fire, plasma, cold fire and bless also place into empty cells
    if (e.tool || (e.canPlace && p && !UI.replace)) {
      if (p && e.toolFn) e.toolFn(p);
      return;
    }
    if (UI.mouseSize > 1 && chance < 1 && (x !== cx || y !== cy) && rand() > chance) return;
    if (!p) place(x, y);
    else if ((UI.replace && !(p.element === name && p.start >= tick - 1)) ||
        (aquatic && E(p).waterBased)) {
      removePixel(p);
      place(x, y);
    } else if (!UI.replace) {
      if (e.extinguish && p.burning && !E(p).burning) p.burning = false;
      if (e.wetsSoil && (p.element === "sand" || p.element === "dirt")) {
        changePixel(p, p.element === "sand" ? "wet_sand" : "mud");
        columns[x] = -1; placed = true;
      } else if (e.waterBased && ["seeds", "flower_seed", "sapling"].includes(p.element) && onSoil(p)) {
        sprout(p);
        columns[x] = -1; placed = true;
      } else if (pour && (!columns[x] || y + 1 < columns[x])) columns[x] = y + 1;
    }
  };
  if (e.flowRate) liquidStrokeCells(pts, visit);
  else for (const [cx, cy] of pts) brushCells(cx, cy, (x, y) => visit(x, y, cx, cy));
  // Pour onto the surface if the whole brush column is submerged. Respect
  // solid ceilings when drawing inside a pool and never delete a container.
  for (let x = 0; x < W; x++) {
    if (columns[x] <= 1) continue;
    let y = columns[x] - 1;
    const liquid = pixelAt(x, y) && E(pixelAt(x, y)).state === "liquid";
    while (y >= 0 && pixelAt(x, y)) {
      if (liquid && E(pixelAt(x, y)).state === "solid") break;
      y--;
    }
    if (isEmpty(x, y)) place(x, y);
  }
  if (first && !placed) {
    if (e.tool && !touched) showBrushMessage("Use this tool on existing pixels.");
    else if (!e.tool && !e.canPlace && touched && !UI.replace) showBrushMessage("No space here. Try Replace to paint over pixels.");
  }
  // Mix swaps random pairs of the pixels under the brush
  while (mixList.length > 1) {
    const a = mixList.splice(Math.floor(rand() * mixList.length), 1)[0];
    const b = mixList.splice(Math.floor(rand() * mixList.length), 1)[0];
    if (!a.del && !b.del) swapPixels(a, b);
  }
}
// Drag: pixels grabbed on the first tick freeze in place and each walks to whichever
// empty neighbour is closest to the cursor (more steps the further away it is).
function dragTick() {
  const m = UI.mouse;
  if (!UI.dragging) {
    UI.dragging = [];
    brushCells(m.x, m.y, (x, y) => { const p = grid[x + y * W]; if (p && !p.drag && ((elements[p.element].movable && p.element !== "fuse") || UI.shift)) { p.drag = true; UI.dragging.push(p); } });
  }
  const dist = (x, y) => Math.hypot(m.x - x, m.y - y);
  const list = shuffle(UI.dragging.filter(p => !p.del)).sort((a, b) => dist(a.x, a.y) - dist(b.x, b.y));
  for (let j = 0; j < (UI.shift ? 3 : 1); j++) for (const p of list) {
    const moves = Math.max(1, Math.round(dist(p.x, p.y) / 10));
    for (let k = 0; k < moves && !p.del; k++) {
      let best = null, bestVal = dist(p.x, p.y);
      for (const [dx, dy] of ADJ8) {
        if (!isEmpty(p.x + dx, p.y + dy)) continue;
        const d = dist(p.x + dx, p.y + dy);
        if (d < bestVal) { bestVal = d; best = [dx, dy]; }
      }
      if (best) movePixel(p, p.x + best[0], p.y + best[1]);
    }
  }
}
function endDrag() {
  if (UI.dragging) for (const p of UI.dragging) delete p.drag;
  UI.dragging = null;
}
// Runs once per tick (also while paused), like the original's mouse handling.
function strokeTick() {
  const m = UI.mouse;
  if (!m.down || m.lineStart || m.toolOnly) return;
  const name = m.button === 2 ? "erase" : UI.current;
  if (name === "drag") { dragTick(); return; }
  const first = m.lastX === null;
  if (UI.paused && !elements[name].tool && m.x === m.lastX && m.y === m.lastY) return;
  applyStroke(first ? [[m.x, m.y]] : linePoints(m.lastX, m.lastY, m.x, m.y), name, first);
  m.lastX = m.x; m.lastY = m.y;
}

// ---------- selection, clipboard and stamps ----------
function selectionRect() {
  const s = UI.selection;
  if (!s) return null;
  return [clamp(Math.min(s.sx, s.ex), 0, W - 1), clamp(Math.min(s.sy, s.ey), 0, H - 1), clamp(Math.max(s.sx, s.ex), 0, W - 1), clamp(Math.max(s.sy, s.ey), 0, H - 1)];
}
function selectionPixels() {
  const r = selectionRect(), out = [];
  if (!r) return out;
  for (let x = r[0]; x <= r[2]; x++) for (let y = r[1]; y <= r[3]; y++) { const p = grid[x + y * W]; if (p) out.push(p); }
  return out;
}
// Choosing a tool while an area is selected applies it to everything in the area once.
function applyToolToSelection(name) {
  const e = elements[name];
  const list = selectionPixels();
  if (!list.length) return false;
  pushUndo();
  if (name === "erase") list.forEach(removePixel);
  else if (name === "mix") { const l = list.filter(p => E(p).movable || UI.shift); while (l.length > 1) swapPixels(l.splice(Math.floor(rand() * l.length), 1)[0], l.splice(Math.floor(rand() * l.length), 1)[0]); }
  else if (name === "group") groupPixels(list);
  else if (name === "ungroup") list.forEach(ungroupPixel);
  else if (e.toolFn) list.forEach(p => { if (!p.del) e.toolFn(p); });
  else return false;
  return true;
}
function copySelection(cut) {
  const r = selectionRect();
  if (!r) return false;
  const stamp = [];
  for (let x = r[0]; x <= r[2]; x++) {
    const col = [];
    for (let y = r[1]; y <= r[3]; y++) {
      const p = grid[x + y * W];
      col.push(p ? { element: p.element, temp: p.temp, c: p.c.slice(), painted: p.painted, borderSpeed: p.borderSpeed } : null);
      if (p && cut) removePixel(p);
    }
    stamp.push(col);
  }
  UI.clipboard = stamp;
  return true;
}
function placeStamp(cx, cy) {
  const st = UI.placingStamp;
  if (!st) return;
  pushUndo();
  const sx = Math.round(cx - st.length / 2), sy = Math.round(cy - st[0].length / 2);
  for (let x = 0; x < st.length; x++) for (let y = 0; y < st[x].length; y++) {
    const d = st[x][y];
    if (!d || !inBounds(sx + x, sy + y)) continue;
    const old = pixelAt(sx + x, sy + y);
    if (old) removePixel(old);
    const p = createPixel(d.element, sx + x, sy + y);
    if (p) { p.temp = d.temp; p.c = d.c.slice(); p.painted = d.painted; }
    if (p && d.borderSpeed !== undefined) p.borderSpeed = d.borderSpeed;
  }
}
const flipStampX = () => { if (UI.placingStamp) UI.placingStamp.reverse(); };
const flipStampY = () => { if (UI.placingStamp) UI.placingStamp.forEach(col => col.reverse()); };
function rotateStamp(cw) {
  const st = UI.placingStamp;
  if (!st) return;
  const w = st.length, h = st[0].length, out = [];
  for (let y = 0; y < h; y++) { const col = []; for (let x = 0; x < w; x++) col.push(cw ? st[x][h - 1 - y] : st[w - 1 - x][y]); out.push(col); }
  UI.placingStamp = out;
}
function startPaste() { if (UI.clipboard) UI.placingStamp = UI.clipboard.map(col => col.slice()); }

// ---------- mouse down / up hooks for the edit tools ----------
function toolMouseDown(x, y) {
  const name = UI.current;
  if (name === "ruler") { UI.ruler = { sx: x, sy: y }; return true; }
  if (name === "select") { UI.selection = { sx: x, sy: y, ex: x, ey: y, dragging: true }; return true; }
  if (name === "paste") { if (UI.placingStamp) placeStamp(x, y); return true; }
  if (name === "lookup") UI.lookupSet = new Set();
  if (name === "group" || name === "ungroup") UI.editing = new Set();
  return false;
}
function toolMouseUp() {
  const name = UI.current;
  if (name === "ruler") UI.ruler = null;
  if (name === "select" && UI.selection) {
    UI.selection.ex = UI.mouse.x; UI.selection.ey = UI.mouse.y;
    UI.selection.dragging = false;
    if (UI.selection.sx === UI.selection.ex && UI.selection.sy === UI.selection.ey) UI.selection = null;
    updateEditButtons();
  }
  if (name === "lookup" && UI.lookupSet?.size) {
    const list = [...UI.lookupSet];
    UI.lookupSet = null;
    if (list.length === 1) showElementInfo(list[0]);
    else showElementList(list);
  }
  if ((name === "group" || name === "ungroup") && UI.editing?.size) {
    const list = [...UI.editing];
    UI.editing = null;
    name === "group" ? groupPixels(list) : list.forEach(ungroupPixel);
  }
}
function drawToolOverlays() {
  const ps = settings.pixelSize, m = UI.mouse;
  ctx.save();
  // selection rectangle
  if (UI.selection) {
    if (UI.selection.dragging) { UI.selection.ex = m.x; UI.selection.ey = m.y; }
    const [x0, y0, x1, y1] = selectionRect();
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(x0 * ps, y0 * ps, (x1 - x0 + 1) * ps, (y1 - y0 + 1) * ps);
    ctx.strokeStyle = "#ffffff"; ctx.setLineDash([4, 3]); ctx.lineWidth = 1;
    ctx.strokeRect(x0 * ps + 0.5, y0 * ps + 0.5, (x1 - x0 + 1) * ps - 1, (y1 - y0 + 1) * ps - 1);
    ctx.setLineDash([]);
  }
  // ruler: right triangle with leg lengths, hypotenuse and angle
  if (UI.ruler && m.down) {
    let { sx, sy } = UI.ruler, nx = m.x, ny = m.y;
    if (UI.shift) { if (Math.abs(nx - sx) > Math.abs(ny - sy)) ny = sy; else nx = sx; }
    const c = v => (v + 0.5) * ps;
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(c(sx), c(sy)); ctx.lineTo(c(nx), c(sy)); ctx.lineTo(c(nx), c(ny)); ctx.closePath(); ctx.stroke();
    const w = Math.abs(nx - sx) + 1, h = Math.abs(ny - sy) + 1, hyp = Math.hypot(w, h);
    const deg = Math.round(Math.atan2(Math.abs(ny - sy), Math.abs(nx - sx)) * 180 / Math.PI);
    const label = (t, x, y) => { ctx.font = "bold 14px Silkscreen, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineWidth = 4; ctx.strokeStyle = "#000"; ctx.strokeText(t, x, y); ctx.fillStyle = "#ffff00"; ctx.fillText(t, x, y); };
    if (w > 1) label(String(w), c((sx + nx) / 2), c(sy) + (ny >= sy ? -12 : 12));
    if (h > 1) label(String(h), c(nx) + (nx >= sx ? 16 : -16), c((sy + ny) / 2));
    if (w > 1 && h > 1) { label(hyp.toFixed(1), c((sx + nx) / 2) + (nx >= sx ? -14 : 14), c((sy + ny) / 2) + (ny >= sy ? 12 : -12)); label(deg + "°", c(sx) + (nx >= sx ? 22 : -22), c(sy) + (ny >= sy ? 12 : -12)); }
  }
  // stamp preview
  if (UI.placingStamp && UI.current === "paste" && m.inside) {
    const st = UI.placingStamp, sx = Math.round(m.x - st.length / 2), sy = Math.round(m.y - st[0].length / 2);
    ctx.fillStyle = "rgba(0,0,0,0.2)"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const pulse = Math.abs(Math.sin(Date.now() / 500) + 0.1) * 0.4;
    for (let x = 0; x < st.length; x++) for (let y = 0; y < st[x].length; y++) {
      const d = st[x][y];
      if (!d) continue;
      ctx.globalAlpha = 0.75; ctx.fillStyle = toHex(d.c); ctx.fillRect((sx + x) * ps, (sy + y) * ps, ps, ps);
      ctx.globalAlpha = pulse; ctx.fillStyle = "#fff"; ctx.fillRect((sx + x) * ps, (sy + y) * ps, ps, ps);
    }
    ctx.globalAlpha = 1;
  }
  // highlight the structure under the cursor for group/ungroup
  if ((UI.current === "group" || UI.current === "ungroup") && !m.down && m.inside) {
    const p = pixelAt(m.x, m.y);
    if (p && p._r !== undefined && relations.get(p._r)) {
      ctx.fillStyle = "rgba(255,255,255,0.5)";
      for (const q of relations.get(p._r)) ctx.fillRect(q.x * ps, q.y * ps, ps, ps);
    }
  }
  // dragged pixels are highlighted while paused
  if (UI.paused && UI.dragging) { ctx.fillStyle = "rgba(255,255,255,0.5)"; for (const p of UI.dragging) if (!p.del) ctx.fillRect(p.x * ps, p.y * ps, ps, ps); }
  ctx.restore();
}
function updateEditButtons() {
  const has = !!UI.selection;
  for (const [n, on] of [["copy", has], ["cut", has], ["paste", !!UI.clipboard]]) {
    const b = document.getElementById("elementButton-" + n);
    if (b) b.disabled = !on;
  }
}

// ---------- input ----------
function gridPos(ev) {
  const r = canvas.getBoundingClientRect();
  return [clamp(Math.floor((ev.clientX - r.left) * W / r.width), 0, W - 1),
          clamp(Math.floor((ev.clientY - r.top) * H / r.height), 0, H - 1)];
}
canvas.addEventListener("contextmenu", ev => ev.preventDefault());
canvas.addEventListener("pointerdown", ev => {
  ev.preventDefault();
  if (!ev.isPrimary || UI.mouse.down || ![0, 1, 2].includes(ev.button)) return;
  if (borderOptions.contains(document.activeElement)) document.activeElement.blur();
  UI.hiding = false;
  hideStarters();
  const [x, y] = gridPos(ev);
  const m = UI.mouse;
  Object.assign(m, { x, y, inside: true });
  if (ev.button === 1) { const p = pixelAt(x, y); if (p) elements.pick && applyStroke([[x, y]], "pick", true); return; }
  // right click cancels a pending paste
  if (ev.button === 2 && UI.placingStamp) { UI.placingStamp = null; if (UI.current === "paste") selectElement(UI.prevElement || "sand"); return; }
  canvas.setPointerCapture(ev.pointerId);
  m.pointer = ev.pointerId;
  if (ev.button === 0 && toolMouseDown(x, y)) { m.down = true; m.button = 0; m.lastX = x; m.lastY = y; m.toolOnly = true; return; }
  if (ev.button === 2 || !["pick", "lookup", "debug"].includes(UI.current)) pushUndo();
  m.down = true; m.button = ev.button; m.lastX = null; m.lastY = null; m.toolOnly = false;
  if (ev.shiftKey && ev.button === 0 && !elements[UI.current].tool) m.lineStart = [x, y];
  strokeTick();
});
canvas.addEventListener("pointermove", ev => {
  const m = UI.mouse;
  if (!ev.isPrimary || (m.down && ev.pointerId !== m.pointer)) return;
  // A release outside the window can arrive as a hover with no pointerup.
  // End at the last pressed position, before reading the hover coordinates.
  if (m.down && !(ev.buttons & (m.button === 2 ? 2 : 1))) cancelStroke();
  const [x, y] = gridPos(ev);
  const moved = x !== m.x || y !== m.y;
  Object.assign(m, { x, y, inside: true });
  if (m.down && moved && !m.toolOnly && UI.current !== "drag") strokeTick();
});
function cancelStroke(ev) {
  const m = UI.mouse;
  if (!m.down || (ev && ev.pointerId !== m.pointer)) return;
  m.lineStart = null;
  m.inside = false;
  endStroke();
}
function endStroke(ev) {
  const m = UI.mouse;
  if (ev && ev.pointerId !== m.pointer) return;
  if (ev && ev.clientX !== undefined && m.down) {
    const [x, y] = gridPos(ev); m.x = x; m.y = y;
    if ((x !== m.lastX || y !== m.lastY) && !m.lineStart && !m.toolOnly && UI.current !== "drag") strokeTick();
  }
  if (m.down && m.lineStart) applyStroke(linePoints(m.lineStart[0], m.lineStart[1], m.x, m.y), UI.current, true);
  const wasDown = m.down;
  m.down = false; m.pointer = null; m.lineStart = null; m.lastX = null; m.toolOnly = false;
  endDrag();
  if (wasDown && m.button === 0) toolMouseUp();
}
canvas.addEventListener("pointerup", endStroke);
canvas.addEventListener("pointercancel", cancelStroke);
canvas.addEventListener("lostpointercapture", cancelStroke);
canvas.addEventListener("pointerleave", () => { if (!UI.mouse.down) UI.mouse.inside = false; });
let lastScroll = 0;
canvas.addEventListener("wheel", ev => {
  ev.preventDefault();
  if (performance.now() - lastScroll < 25) return;
  lastScroll = performance.now();
  let d = ev.deltaY < 0 ? 1 : -1;
  // A trackpad pinch arrives with ctrlKey. Pinching out always grows the brush.
  if (settings.invertScroll && !ev.ctrlKey) d = -d;
  UI.mouseSize += d * (UI.shift ? 3 : 1);
  checkMouseSize(d);
}, { passive: false });

// Sizes go 1, 2, 3, 4, then odd numbers only; capped by the canvas size.
function checkMouseSize(dir) {
  const before = UI.sizeShown;
  if (!dir) UI.mouseSize = UI.preferredSize;
  if (UI.mouseSize < 1) UI.mouseSize = 1;
  if (UI.mouseSize % 2 === 0 && UI.mouseSize !== 2 && UI.mouseSize !== 4) UI.mouseSize += dir >= 0 ? 1 : -1;
  // lightning, tornado etc. are limited to a small brush unless "Limitless" is on (tools always are)
  const e = elements[UI.current];
  if (e?.maxSize && UI.mouseSize > e.maxSize && !(settings.limitless && !e.tool)) UI.mouseSize = e.maxSize;
  const cap = Math.max(W, H) + (Math.max(W, H) % 2);
  if (UI.mouseSize > cap) UI.mouseSize = cap;
  if (dir && UI.mouseSize !== before) UI.preferredSize = UI.mouseSize;
  // show the size on the cursor for a second whenever it changes
  if (dir && UI.mouseSize !== before) UI.sizeChangedAt = performance.now();
  UI.sizeShown = UI.mouseSize;
  document.getElementById("brushSize").textContent = UI.mouseSize;
}
function changeSize(d) {
  if (d < 0) UI.mouseSize = UI.shift ? 1 : UI.mouseSize - 1;
  else UI.mouseSize = UI.shift ? (UI.mouseSize + 15) - ((UI.mouseSize + 15) % 15) : UI.mouseSize + 1;
  checkMouseSize(d);
}
function setTps(v) { settings.tps = clamp(parseInt(v) || 30, 1, 1000); saveSettings(); }

document.addEventListener("keyup", ev => { if (ev.key === "Shift") UI.shift = false; });
window.addEventListener("blur", () => { UI.shift = false; UI.mouse.inside = false; cancelStroke(); });
document.addEventListener("visibilitychange", () => { if (document.hidden) cancelStroke(); });
document.addEventListener("keydown", ev => {
  if (playground.hidden || ev.target.closest?.("article")) return;
  if (ev.key === "Shift") UI.shift = true;
  if (ev.target.tagName === "INPUT" || ev.target.tagName === "SELECT" || ev.target.tagName === "TEXTAREA") { if (ev.key === "Escape") closeModal(); return; }
  const k = ev.key, code = ev.code, ctrl = ev.ctrlKey || ev.metaKey;
  if (k === "Escape") { closeModal(); hideStarters(); return; }
  if (UI.modalOpen) return;
  if (ctrl) {
    const lk = k.toLowerCase();
    if (lk === "z") { ev.preventDefault(); ev.shiftKey ? doRedo() : doUndo(); }
    else if (lk === "y") { ev.preventDefault(); doRedo(); }
    else if (lk === "s") { ev.preventDefault(); exportSave(); }
    else if (lk === "o") { ev.preventDefault(); document.getElementById("fileInput").click(); }
    else if (lk === "c" && UI.current === "select" && UI.selection) { ev.preventDefault(); selectElement("copy"); }
    else if (lk === "x" && UI.current === "select" && UI.selection) { ev.preventDefault(); selectElement("cut"); }
    else if (lk === "backspace" && UI.current === "select" && UI.selection) { ev.preventDefault(); selectElement("erase"); }
    else if (lk === "v" && UI.clipboard) { ev.preventDefault(); selectElement("paste"); }
    else if (lk === "d" && (UI.selection || UI.clipboard)) { ev.preventDefault(); if (UI.current === "select" && UI.selection) selectElement("copy"); selectElement("paste"); }
    else if (k === "," && UI.placingStamp) { ev.preventDefault(); rotateStamp(false); }
    else if (k === "." && UI.placingStamp) { ev.preventDefault(); rotateStamp(true); }
    return;
  }
  if (k === " " || code === "KeyP" || code === "KeyK" || code === "Backquote") { ev.preventDefault(); togglePause(); }
  else if (k === ".") stepFrame();
  else if (k === ">") setTps(Math.min(Math.max(settings.tps, 100), settings.tps + 10));
  else if (k === "<") setTps(Math.max(Math.min(settings.tps, 10), settings.tps - 10));
  else if (code === "Minus" || code === "BracketLeft") changeSize(-1);
  else if (code === "Equal" || code === "BracketRight") changeSize(1);
  else if (["1", "2", "3", "4"].includes(k)) setView(+k);
  else if (k === "0") setView(1);
  else if (code === "KeyE" || code === "KeyI" || k === "/") { ev.preventDefault(); openSearch(); }
  else if (code === "KeyR") resetPrompt();
  else if (k === ";") toggleReplace();
  else if (code === "KeyF") { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }
  else if (k === "\\") openSettings();
  else if (code === "KeyL") openSaves();
  else if (code === "KeyC" || k === "F2") screenshot();
  else if (code === "KeyH") UI.hiding = !UI.hiding;
  else if (code === "KeyT") { const v = prompt("Ticks per second (1-1000):", settings.tps); if (v !== null) setTps(v); }
  else if (code === "KeyX" && UI.placingStamp) flipStampX();
  else if (code === "KeyY" && UI.placingStamp) flipStampY();
  else if (k === "'") toggleEditMode();
  else if (code === "KeyZ") swapStoredElement();
  else if (k === "Backspace") { if (UI.prevElement) selectElement(UI.prevElement); }
  else if (k === "ArrowRight" || k === "ArrowLeft") cycleCategory(k === "ArrowRight" ? 1 : -1);
});

// ---------- state controls ----------
function togglePause(force) {
  UI.paused = force ?? !UI.paused;
  const b = document.getElementById("pauseButton");
  b.title = (UI.paused ? "Resume" : "Pause") + " (Space)";
  b.setAttribute("aria-label", b.title);
  b.classList.toggle("on", UI.paused);
}
function stepFrame() { if (!UI.paused) togglePause(true); step(); }
function setView(v) { settings.view = v; saveSettings(); }
function toggleEditMode() {
  UI.editMode = !UI.editMode;
  if (!UI.editMode && elements[UI.current].category === "edit") {
    UI.selection = null;
    selectElement(UI.prevElement && elements[UI.prevElement].category !== "edit" ? UI.prevElement : "sand");
  }
  document.getElementById("editControls").hidden = !UI.editMode;
  document.getElementById("editModeButton").classList.toggle("on", UI.editMode);
}
function toggleReplace() { UI.replace = !UI.replace; document.getElementById("replaceButton").classList.toggle("on", UI.replace); }
function pushUndo() {
  UI.undo.push(serialize());
  if (UI.undo.length > 30) UI.undo.shift();
  UI.redo.length = 0;
}
function doUndo() { if (!UI.undo.length) return; UI.redo.push(serialize()); loadSave(UI.undo.pop()); }
function doRedo() { if (!UI.redo.length) return; UI.undo.push(serialize()); loadSave(UI.redo.pop()); }
function resetCanvas() { pushUndo(); setupCanvas(false); clearInteraction(); }
function emptyCanvas() {
  let remaining = settings.border === "destroyable" ? 2 * (W + H) - 4 : 0;
  for (const p of pixels) {
    if (p.del) continue;
    if (p.element !== "canvas_edge" || !onEdge(p)) return false;
    remaining--;
  }
  // Rotating the screen must not repair an opening that was just cut.
  return remaining === 0;
}
function resetPrompt() {
  if (!settings.resetWarning || emptyCanvas()) { resetCanvas(); return; }
  const body = openModal("Clear Canvas", `<p>Are you sure you want to clear the whole scene?</p><button class="mbtn danger" id="resetYes">Clear</button> <button class="mbtn" id="resetNo">Cancel</button>`);
  body.querySelector("#resetYes").onclick = () => { closeModal(); resetCanvas(); };
  body.querySelector("#resetNo").onclick = closeModal;
}
function screenshot() {
  render();
  const a = Object.assign(document.createElement("a"), { href: canvas.toDataURL("image/png"), download: "sandbox-screenshot.png" });
  a.click();
}
function swapStoredElement() {
  if (UI.storedElement === null) { UI.storedElement = UI.current; selectElement("sand"); }
  else { const t = UI.storedElement; UI.storedElement = UI.current; selectElement(t); }
}

// ---------- toolbars ----------
function buttonStyle(e) {
  if (e.name === "border") return `repeating-linear-gradient(45deg, #164054 0 4px, ${borderTint.value} 4px 8px)`;
  const cols = [].concat(e.buttonColor || e.color).map(c => toHex(parseColor(c)));
  if (cols.length === 1) return cols[0];
  return `linear-gradient(to bottom right, ${cols.join(",")})`;
}
function makeElementButton(e, onclick) {
  const b = document.createElement("button");
  b.className = "elementButton";
  if (!onclick) b.id = "elementButton-" + e.name;
  b.dataset.element = e.name;
  b.textContent = e.label || pretty(e.name);
  b.style.setProperty("--swatch", buttonStyle(e));
  b.title = brushHints[e.name] || e.desc || pretty(e.name);
  b.onclick = onclick || (ev => { hideStarters(); selectElement(e.name, ev.shiftKey || UI.shift); });
  return b;
}
const visibleIn = cat => Object.values(elements).filter(e => e.category === cat && !e.hidden);
function buildToolbars() {
  const tools = document.getElementById("toolControls");
  tools.innerHTML = "";
  for (const e of visibleIn("tools")) tools.appendChild(makeElementButton(e));
  // edit tools live in their own row, shown with the Edit button
  const edit = document.getElementById("editControls");
  edit.innerHTML = "";
  for (const e of visibleIn("edit")) edit.appendChild(makeElementButton(e));
  edit.hidden = !UI.editMode;
  updateEditButtons();
  const cats = document.getElementById("categoryControls");
  cats.innerHTML = "";
  for (const c of CATEGORIES) {
    const b = document.createElement("button");
    b.className = "categoryButton";
    b.id = "categoryButton-" + c;
    b.textContent = pretty(c);
    b.onclick = () => { hideStarters(); showCategory(c); };
    cats.appendChild(b);
  }
  document.getElementById("elementCount").textContent = Object.keys(elements).length;
}
function showCategory(c) {
  UI.category = c;
  for (const b of document.querySelectorAll(".categoryButton")) {
    const active = b.id === "categoryButton-" + c;
    b.classList.toggle("selected", active);
    b.setAttribute("aria-pressed", active);
  }
  const box = document.getElementById("elementControls");
  box.innerHTML = "";
  for (const e of visibleIn(c)) box.appendChild(makeElementButton(e));
  markSelected();
}
function markSelected() {
  for (const b of playground.querySelectorAll(".elementButton")) {
    const active = b.id === "elementButton-" + UI.current;
    b.classList.toggle("selected", active);
    b.setAttribute("aria-pressed", active);
  }
}
function selectElement(name, shiftSelect = UI.shift) {
  const e = elements[name];
  if (!e) return;
  // with an area selected, choosing a tool applies it to the whole area and keeps Select active
  if (UI.current === "select" && UI.selection && name !== "select") {
    if (name === "copy" || name === "cut") { if (name === "cut") pushUndo(); copySelection(name === "cut"); updateEditButtons(); return; }
    if ((e.tool || e.toolFn) && !["paste", "ruler", "lookup", "pick", "debug", "drag"].includes(name) && applyToolToSelection(name)) return;
    UI.selection = null;
  }
  if (name === "copy" || name === "cut") return;
  if (name === "paste") { if (!UI.clipboard) return; startPaste(); }
  else if (UI.current === "paste") UI.placingStamp = null;
  if (name !== "select" && UI.current === "select") UI.selection = null;
  endDrag();
  if (name !== UI.current) { UI.prevElement = UI.current; UI.elementProp = null; }
  UI.current = name;
  if (shiftSelect && e.onShiftSelect) e.onShiftSelect(name);
  if (e.onSelect) e.onSelect(name);
  updateEditButtons();
  if (!["tools", "edit", "states"].includes(e.category) && e.category !== UI.category) showCategory(e.category);
  markSelected();
  checkMouseSize(0);
  describeBrush(e);
  borderOptions.hidden = name !== "border";
  if (name === "border") updateBorderSwatch();
  if (name === "border" && shiftSelect) {
    borderSpeed.focus();
    if (navigator.userActivation?.isActive) borderSpeed.showPicker?.();
  }
  if (["paint", "art", "spray_paint"].includes(name)) {
    const cp = document.getElementById("colorPicker");
    cp.value = UI.paintColor;
    cp.click();
  }
}
function updateBorderSwatch() {
  document.getElementById("elementButton-border")?.style.setProperty("--swatch", buttonStyle(elements.border));
}
for (const control of [borderTint, borderSpeed]) control.addEventListener("input", () => {
  // A changed brush setting takes precedence over a Shift-picked pixel.
  if (UI.elementProp) { delete UI.elementProp.c; delete UI.elementProp.borderSpeed; }
  describeBrush(elements.border);
  updateBorderSwatch();
});
document.getElementById("colorPicker").addEventListener("input", ev => { UI.paintColor = ev.target.value; });
function cycleCategory(d) {
  let i = CATEGORIES.indexOf(UI.category);
  i = (i + d + CATEGORIES.length) % CATEGORIES.length;
  showCategory(CATEGORIES[i]);
}

// ---------- stats ----------
function updateStats() {
  const m = UI.mouse;
  const left = [];
  const undo = document.getElementById("undoButton"), redo = document.getElementById("redoButton");
  if (undo.disabled !== !UI.undo.length) undo.disabled = !UI.undo.length;
  if (redo.disabled !== !UI.redo.length) redo.disabled = !UI.redo.length;
  if (m.inside) left.push(`x ${m.x} · y ${m.y}`);
  left.push(`${UI.visibleCount || 0} px`);
  if (!UI.paused) left.push(`${settings.tps} tps`);
  if (settings.showTicks) left.push(`${tick}t`);
  if (UI.paused) left.push(`<span class="statTag">PAUSED</span>`);
  if (VIEWS[settings.view]) left.push(`<span class="statTag">${VIEWS[settings.view].toUpperCase()}</span>`);
  if (UI.replace) left.push(`<span class="statTag">REPLACE</span>`);
  if (UI.hiding) left.push(`<span class="statTag">HIDDEN (H)</span>`);
  const status = left.map(s => `<span>${s}</span>`).join("");
  if (UI.status !== status) {
    document.getElementById("statsLeft").innerHTML = status;
    UI.status = status;
  }
  const p = m.inside ? pixelAt(m.x, m.y) : null;
  let right = "";
  if (p) {
    right = `<span>${pretty(p.element)} · ${tempStr(p.temp)}</span>`;
    if (p.burning) right += `<span class="statTag">BURNING</span>`;
    if (p.charge || p.chargeCD) right += `<span class="statTag">CHARGED</span>`;
  }
  if (UI.pixelStatus !== right) {
    document.getElementById("statsRight").innerHTML = right;
    UI.pixelStatus = right;
  }
}

// ---------- modals ----------
function openModal(title, bodyHTML) {
  if (!UI.modalOpen) { UI.wasPaused = UI.paused; togglePause(true); }
  UI.modalOpen = true;
  document.getElementById("modalTitle").textContent = title;
  const body = document.getElementById("modalBody");
  body.innerHTML = bodyHTML;
  document.getElementById("modalBg").hidden = false;
  return body;
}
function closeModal() {
  if (!UI.modalOpen) return;
  UI.modalOpen = false;
  document.getElementById("modalBg").hidden = true;
  togglePause(UI.wasPaused);
}
document.getElementById("modalClose").onclick = closeModal;
document.getElementById("modalBg").addEventListener("pointerdown", ev => { if (ev.target.id === "modalBg") closeModal(); });

function openSearch(query = "") {
  const body = openModal("Search", `<input type="text" id="searchInput" placeholder="Search ${Object.keys(elements).length} elements..." value="${query}"><div class="searchResults" id="searchResults"></div>`);
  const input = body.querySelector("#searchInput");
  const results = body.querySelector("#searchResults");
  const run = () => {
    const q = input.value.trim().toLowerCase().replace(/ /g, "_");
    results.innerHTML = "";
    if (!q) { results.innerHTML = `<span class="muted">Type to search. Hidden states like molten metals are included.</span>`; return; }
    const list = Object.values(elements).filter(e => e.name.includes(q) || e.alias?.includes(q) || pretty(e.name).toLowerCase().includes(q.replace(/_/g, " "))).slice(0, 80);
    for (const e of list) results.appendChild(makeElementButton(e, () => showElementInfo(e.name)));
    if (!list.length) results.innerHTML = `<span class="muted">No elements found.</span>`;
  };
  input.addEventListener("input", run);
  input.addEventListener("keydown", ev => { if (ev.key === "Enter") { const first = results.querySelector(".elementButton"); if (first) { selectElement(first.dataset.element); closeModal(); } } });
  run();
  input.focus();
}
function elementInfoRows(e) {
  const rows = [];
  const link = n => n === null ? "nothing" : n === "explosion" ? "explosion" : [].concat(n).map(x => x === null ? "nothing" : `<a href="#" data-el="${x}">${pretty(x)}</a>`).join(", ");
  rows.push(["Category", pretty(e.category)]);
  rows.push(["State", pretty(e.state)]);
  if (e.density !== undefined) rows.push(["Density", e.density + " kg/m³"]);
  if (e.viscosity !== undefined) rows.push(["Viscosity", Math.round(e.viscosity)]);
  if (e.temp !== undefined) rows.push(["Default temp", tempStr(e.temp)]);
  if (e.tempHigh !== undefined) rows.push(["Above " + tempStr(e.tempHigh), link(e.stateHigh)]);
  if (e.tempLow !== undefined) rows.push(["Below " + tempStr(e.tempLow), link(e.stateLow)]);
  if (e.burn) rows.push(["Flammability", e.burn + "%" + (e.burnInto !== undefined ? " → " + link(e.burnInto) : "")]);
  if (e.conduct) rows.push(["Conductivity", Math.round(e.conduct * 100) + "%"]);
  if (e.hardness) rows.push(["Hardness", Math.round(e.hardness * 100) + "%"]);
  if (e.explosionRadius) rows.push(["Blast radius", e.explosionRadius]);
  if (e.breakInto !== undefined) rows.push(["Breaks into", link(e.breakInto)]);
  if (e.insulate) rows.push(["Insulates", "Yes"]);
  if (e.reactions) {
    const rs = Object.entries(e.reactions).filter(([, r]) => "elem1" in r || "elem2" in r)
      .map(([o, r]) => `+ ${link(o)} → ${"elem1" in r ? link(r.elem1) : pretty(e.name)}${"elem2" in r ? " & " + link(r.elem2) : ""}`);
    if (rs.length) rows.push(["Reactions", rs.join("<br>")]);
  }
  return rows;
}
function showElementInfo(name) {
  const e = elements[name];
  const body = openModal(pretty(name), `
    <div style="display:flex;gap:10px;align-items:center;margin-bottom:6px"><span id="infoBtn"></span><span class="muted">${e.desc || ""}</span></div>
    <table class="infoTable">${elementInfoRows(e).map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table>
    <button class="mbtn primary" id="infoSelect">Select</button> <button class="mbtn" id="infoBack">Back to search</button>`);
  const choose = () => { selectElement(name); closeModal(); };
  body.querySelector("#infoBtn").appendChild(makeElementButton(e, choose));
  body.querySelector("#infoSelect").onclick = choose;
  body.querySelector("#infoBack").onclick = () => openSearch(name);
  body.querySelectorAll("a[data-el]").forEach(a => a.onclick = ev => { ev.preventDefault(); showElementInfo(a.dataset.el); });
}
// Debug: every property of one pixel
function showPixelInfo(p) {
  const fmt = v => Array.isArray(v) ? (v.length === 3 && typeof v[0] === "number" ? toHex(v) : JSON.stringify(v)) : typeof v === "number" ? String(Math.round(v * 100) / 100) : typeof v === "object" && v ? (v.element ? pretty(v.element) : JSON.stringify(v)) : String(v);
  const rows = [["element", pretty(p.element)], ["position", `x${p.x}, y${p.y}`], ["tick", String(tick)], ["temp", tempStr(p.temp)]];
  for (const [k, v] of Object.entries(p)) if (!["element", "x", "y", "temp", "done", "del"].includes(k) && v !== undefined && v !== false) rows.push([k === "c" ? "color" : k, fmt(v)]);
  const body = openModal("Debug", `<table class="infoTable">${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table><button class="mbtn" id="pxInfo">Element info</button>`);
  body.querySelector("#pxInfo").onclick = () => showElementInfo(p.element);
}
// Lookup over several elements lists them all
function showElementList(names) {
  const body = openModal("Lookup", `<p class="muted">Elements under the brush:</p><div class="searchResults" id="lookupList"></div>`);
  const box = body.querySelector("#lookupList");
  for (const n of names) box.appendChild(makeElementButton(elements[n], () => showElementInfo(n)));
}

// ---------- saves ----------
function readSlot(i) { try { const s = JSON.parse(localStorage.getItem("sbx_save_" + i)); return isSave(s) ? s : null; } catch (e) { return null; } }
function thumbFor(save) {
  const c = document.createElement("canvas");
  c.width = save.W; c.height = save.H;
  const x = c.getContext("2d");
  x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height);
  for (const p of save.p) {
    if (!isColor(p?.c)) continue;
    x.fillStyle = toHex(p.element === "border" ? borderColor(p, save.tick || 0) : p.c);
    x.fillRect(p.x, p.y, 1, 1);
  }
  c.style.width = "96px"; c.style.height = Math.round(96 * save.H / save.W) + "px";
  return c;
}
function exportSave() {
  const blob = new Blob([JSON.stringify(Object.assign(serialize(), { time: Date.now() }))], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "sandbox-save.json" });
  a.click(); URL.revokeObjectURL(a.href);
}
function openSaves() {
  const body = openModal("Saves", `<div id="slots"></div><div style="margin-top:12px"><button class="mbtn" id="exportBtn">Save to file (Ctrl+S)</button><button class="mbtn" id="importBtn">Load from file (Ctrl+O)</button></div>`);
  const box = body.querySelector("#slots");
  for (let i = 1; i <= SLOTS; i++) {
    const s = readSlot(i);
    const row = document.createElement("div");
    row.className = "slot";
    const info = document.createElement("div");
    info.className = "slotInfo";
    info.innerHTML = s ? `Slot ${i} · ${s.p.length} pixels<br><span class="muted">${new Date(s.time).toLocaleString()}</span>` : `Slot ${i} <span class="muted">· empty</span>`;
    if (s) row.appendChild(thumbFor(s));
    row.appendChild(info);
    const btns = document.createElement("div");
    const save = Object.assign(document.createElement("button"), { className: "mbtn primary", textContent: "Save" });
    save.onclick = () => {
      if (s && !confirm(`Overwrite slot ${i}?`)) return;
      const data = Object.assign(serialize(), { time: Date.now() });
      try { localStorage.setItem("sbx_save_" + i, JSON.stringify(data)); } catch (e) { alert("Couldn't save: storage is full or unavailable."); }
      openSaves();
    };
    btns.appendChild(save);
    if (s) {
      const load = Object.assign(document.createElement("button"), { className: "mbtn", textContent: "Load" });
      load.onclick = () => { pushUndo(); loadSave(s); closeModal(); };
      const del = Object.assign(document.createElement("button"), { className: "mbtn danger", textContent: "Delete" });
      del.onclick = () => { if (confirm(`Delete slot ${i}?`)) { localStorage.removeItem("sbx_save_" + i); openSaves(); } };
      btns.append(load, del);
    }
    row.appendChild(btns);
    box.appendChild(row);
  }
  body.querySelector("#exportBtn").onclick = exportSave;
  body.querySelector("#importBtn").onclick = () => document.getElementById("fileInput").click();
}
function clearInteraction() {
  endDrag();
  UI.selection = null;
  UI.lastPlaced = null;
  UI.hiding = false;
  hideStarters();
  updateEditButtons();
  checkMouseSize(0);
}
function loadSave(s) {
  const previous = settings.border;
  deserialize(s);
  if (previous !== settings.border) saveSettings();
  sizeCanvasToGrid();
  clearInteraction();
}
document.getElementById("fileInput").addEventListener("change", async ev => {
  const f = ev.target.files[0];
  if (!f) return;
  try {
    const s = JSON.parse(await f.text());
    if (!isSave(s)) throw new Error("Not a save");
    pushUndo(); loadSave(s); closeModal();
  }
  catch (e) { alert("That file isn't a valid save."); }
  ev.target.value = "";
});

// ---------- settings (same options as the original) ----------
function openSettings() {
  const sel = (id, opts, val) => `<select id="${id}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(val) ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  const onOff = (id, val) => sel(id, [[1, "On"], [0, "Off"]], val ? 1 : 0);
  const row = (label, input) => `<div class="setRow"><span>${label}</span>${input}</div>`;
  const body = openModal("Settings", [
    row("Background", `<input type="color" id="setBg" value="${settings.bg}">`),
    row("Units", sel("setUnits", [["C", "Metric"], ["F", "Imperial"], ["K", "SI"]], settings.units)),
    row("Default View", sel("setView", [[1, "Unset"], [2, "Thermal"], [3, "Basic"], [4, "Streak"]], settings.view)),
    row("Canvas Size", sel("setCanvas", [["tiny", "Tiny"], ["small", "Small"], ["medium", "Medium"], ["wide", "Wide"], ["large", "Large"]], settings.canvasSize)),
    row("Border", sel("setBorder", [["solid", "Solid"], ["void", "Void"], ["loop", "Loop All"], ["loopx", "Loop Horizontal"], ["destroyable", "Destroyable"]], settings.border)),
    `<div id="borderHelp" class="muted" ${settings.border === "destroyable" ? "" : "hidden"}>Erase or smash the frame to let material escape. Clear the canvas to rebuild it.</div>`,
    row("Speed", `<input type="number" id="setTps" min="1" max="1000" value="${settings.tps}">`),
    row("Air Temp", `<input type="number" id="setAir" value="${settings.airTemp}">`),
    row("Air Density", `<input type="number" id="setAirDensity" step="0.001" value="${settings.airDensity}">`),
    row("Abs Zero", `<input type="number" id="setAbsZero" step="0.01" value="${settings.absZero}">`),
    row("Burning", onOff("setBurning", settings.burning)),
    row("Heat Loss", onOff("setHeatLoss", settings.heatLoss)),
    row("Fancy Pixels", onOff("setFancy", settings.fancy)),
    row("Reset Warning", onOff("setResetWarning", settings.resetWarning)),
    row("Invert Scroll", onOff("setInvertScroll", settings.invertScroll)),
    row("Tick Count", onOff("setShowTicks", settings.showTicks)),
    row("Limitless", onOff("setLimitless", settings.limitless)),
    `<p class="muted">Changing the canvas size clears the canvas when it's empty, otherwise it applies on the next reset.</p>`,
    `<button class="mbtn danger" id="setReset">Reset All</button>`,
  ].join(""));
  const on = (id, fn) => body.querySelector("#" + id).addEventListener("change", ev => { fn(ev.target.value); saveSettings(); });
  const bool = v => v === "1";
  on("setBg", v => settings.bg = v);
  on("setUnits", v => settings.units = v);
  on("setView", v => settings.view = +v);
  on("setCanvas", v => { settings.canvasSize = v; if (emptyCanvas()) setupCanvas(false); });
  on("setBorder", v => {
    pushUndo();
    const resize = v === "destroyable" || settings.border === "destroyable";
    setBorderMode(v);
    if (resize) { sizeCanvasToGrid(); clearInteraction(); }
    body.querySelector("#borderHelp").hidden = v !== "destroyable";
  });
  on("setTps", v => setTps(Math.abs(parseInt(v)) || 30));
  on("setAir", v => settings.airTemp = v === "" ? 20 : parseFloat(v));
  on("setAirDensity", v => settings.airDensity = v === "" ? 1.225 : parseFloat(v));
  on("setAbsZero", v => settings.absZero = v === "" ? -273.15 : parseFloat(v));
  on("setBurning", v => settings.burning = bool(v));
  on("setHeatLoss", v => settings.heatLoss = bool(v));
  on("setFancy", v => settings.fancy = bool(v));
  on("setResetWarning", v => settings.resetWarning = bool(v));
  on("setInvertScroll", v => settings.invertScroll = bool(v));
  on("setShowTicks", v => settings.showTicks = bool(v));
  on("setLimitless", v => { settings.limitless = bool(v); checkMouseSize(0); });
  body.querySelector("#setReset").onclick = () => { if (confirm("Reset all settings and reload?")) { localStorage.removeItem("sbx_settings"); location.reload(); } };
}
function openHelp() {
  const keys = [["Space / P / K", "Pause / resume"], [".", "Step one frame"], ["< / >", "Slower / faster (±10 tps)"], ["T", "Set speed"],
    ["- / +  or  [ / ]", "Brush size (Shift: 1 / next 15)"], ["Scroll wheel", "Brush size (Shift: ×3)"], ["1 2 3 4", "Normal / Thermal / Basic / Streak view"],
    ["E / I / /", "Search elements"], [";", "Toggle replace mode"], ["R", "Clear canvas"], ["Ctrl+Z / Ctrl+Y", "Undo / redo"], ["Ctrl+S / Ctrl+O", "Save / load file"],
    ["L", "Saves"], ["\\", "Settings"], ["← →", "Previous / next category"], ["Backspace", "Previous element"], ["Z", "Swap with stored element"],
    ["C", "Screenshot"], ["H", "Hide canvas"], ["F", "Fullscreen"], ["Shift + drag", "Draw a straight line"], ["Shift + tool", "Stronger heat, cool, shock, smash"],
    ["Right click", "Erase"], ["Middle click", "Pick element"]];
  openModal("Help", `<p>Pick an element below the canvas and draw with it. Elements fall, flow, burn, melt, freeze, conduct electricity and react with each other.</p>
    <table class="infoTable">${keys.map(([a, b]) => `<tr><td><kbd>${a}</kbd></td><td>${b}</td></tr>`).join("")}</table>`);
}

// ---------- text element ----------
UI.placeText = function (x, y) {
  UI.mouse.down = false;
  const t = prompt("Text to write:");
  if (!t) return;
  const c = document.createElement("canvas");
  const cx = c.getContext("2d");
  cx.font = "bold 10px monospace";
  const w = Math.ceil(cx.measureText(t).width) + 2;
  c.width = w; c.height = 12;
  cx.font = "bold 10px monospace"; cx.fillStyle = "#fff"; cx.textBaseline = "top";
  cx.fillText(t, 1, 1);
  const d = cx.getImageData(0, 0, w, 12).data;
  for (let i = 0; i < w; i++) for (let j = 0; j < 12; j++) if (d[(i + j * w) * 4 + 3] > 128) createPixel("art", x + i, y + j);
};

// ---------- wiring ----------
document.getElementById("pauseButton").onclick = () => togglePause();
document.getElementById("frameButton").onclick = stepFrame;
document.getElementById("sizeDownButton").onclick = () => changeSize(-1);
document.getElementById("sizeUpButton").onclick = () => changeSize(1);
document.getElementById("undoButton").onclick = doUndo;
document.getElementById("redoButton").onclick = doRedo;
document.getElementById("resetButton").onclick = resetPrompt;
document.getElementById("replaceButton").onclick = toggleReplace;
document.getElementById("editModeButton").onclick = toggleEditMode;
document.getElementById("viewButton").onclick = () => setView(settings.view % 4 + 1);
document.getElementById("infoButton").onclick = () => openSearch();
document.getElementById("savesButton").onclick = openSaves;
document.getElementById("settingsButton").onclick = openSettings;
document.getElementById("helpButton").onclick = openHelp;

// ---------- main loop ----------
// Each tick handles the mouse first (even while paused), then steps the world.
let acc = 0;
function playgroundFrame(elapsed) {
  acc += elapsed;
  const stepMs = 1000 / settings.tps;
  const start = performance.now();
  let n = 0;
  while (acc >= stepMs) {
    strokeTick();
    if (!UI.paused) step();
    acc -= stepMs; n++;
    // A slow frame should not force a backlog of expensive catch-up ticks
    // before the next paint or pointer event can run.
    if (n === 10 || performance.now() - start >= 10) { acc %= stepMs; break; }
  }
  render();
  updateStats();
}

loadSettings();
finalizeElements();
for (const e of Object.values(elements)) {
  if (e.flowRate && !e.glow && e.name !== "dye") e.liquidPalette = liquidPalette(e);
}
const badRefs = checkElementRefs();
if (badRefs.length) console.warn("Missing element references:", badRefs);
setupCanvas(false);
// An empty canvas can follow rotation. Keep an existing drawing at its saved
// resolution and let CSS scale it so no edge pixels are lost.
window.addEventListener("resize", () => {
  if (emptyCanvas() && !UI.mouse.down && !UI.modalOpen) setupCanvas(false);
});
buildToolbars();
setupStarters();
showCategory("land");
selectElement("sand");
