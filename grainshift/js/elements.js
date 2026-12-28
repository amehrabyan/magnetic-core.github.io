"use strict";
// ============================================================
//  Element definitions
// ============================================================

// ---------- shared helpers ----------
const fade = ch => p => { if (rand() < ch) removePixel(p); };
const life = (min, max, into = null) => p => {
  if (p.life === undefined) p.life = randInt(min, max);
  if (--p.life <= 0) { if (into === null) removePixel(p); else changePixel(p, into, false); }
};
const SOILS = new Set(["dirt", "mud", "grass", "clay_soil", "mulch", "wet_sand", "mycelium"]);
const onSoil = p => SOILS.has(elemAt(p.x, p.y + 1));
const neighbors4 = p => ADJ4.map(([dx, dy]) => pixelAt(p.x + dx, p.y + dy)).filter(Boolean);
const neighbors8 = p => ADJ8.map(([dx, dy]) => pixelAt(p.x + dx, p.y + dy)).filter(Boolean);
const randomEmptyNeighbor = (p, dirs = ADJ8) => {
  const opts = dirs.filter(([dx, dy]) => isEmpty(p.x + dx, p.y + dy));
  return opts.length ? pick(opts) : null;
};
function eatNeighbor(p, foods, chance = 0.1, grow) {
  for (const n of neighbors4(p)) {
    if (foods.has(n.element) && rand() < chance) {
      if (grow && rand() < grow) changePixel(n, p.element);
      else removePixel(n);
      return true;
    }
  }
  return false;
}
// Spawn element into a random empty neighbour cell
function emit(p, name, chance = 1, dirs = ADJ8) {
  if (rand() > chance) return null;
  const d = randomEmptyNeighbor(p, dirs);
  return d ? createPixel(name, p.x + d[0], p.y + d[1]) : null;
}
function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
// flames start a little yellower than their base color and redden over ~30 ticks
function flameRender(p) {
  const [h0, sat, lum] = rgbToHsl(p.c);
  const h = Math.max(0.025, h0 + 0.05 - Math.min(60, (tick - p.start) / 0.5) / 360);
  return hsl(h * 360, sat * 100, lum * 100);
}

// ---------- creatures ----------
const DANGER = new Set(["fire", "plasma", "acid", "acid_gas", "magma", "radiation", "electric", "lightning", "cold_fire", "plague", "explosion", "tnt", "bomb", "greek_fire", "lava", "poison", "chlorine", "bee", "spider"]);

// Move the body+head pair one step; both cells must be open.
function moveHuman(p, head, dx, dy) {
  const bx = p.x + dx, by = p.y + dy;
  if (!isOpen(bx, by) || !(isOpen(bx, by - 1) || pixelAt(bx, by - 1) === p)) return false;
  if (dy < 0) { tryWalk(head, bx, by - 1); tryWalk(p, bx, by); }
  else { tryWalk(p, bx, by); tryWalk(head, bx, by - 1); }
  return true;
}
function humanBody(p, e) {
  if (p.dir === undefined) p.dir = rand() < 0.5 ? -1 : 1;
  p.panic = p.panic || 0;
  let head = pixelAt(p.x, p.y - 1);
  if (head && head.element !== "head") head = null;
  // fall when there's nothing solid underneath (sinks slowly through liquids)
  const ground = pixelAt(p.x, p.y + 1);
  if (ground === null || (ground && (E(ground).state === "gas" || (E(ground).state === "liquid" && rand() < 0.1)))) {
    const ox = p.x, oy = p.y;
    if (tryMove(p, p.x, p.y + 1) && head && !head.del) {
      const t = pixelAt(ox, oy);
      if (!t) movePixel(head, ox, oy); else if (isFluid(E(t))) swapPixels(head, t);
    }
  }
  if (p.dead) { if (tick - p.dead > 200 && rand() < 0.1) changePixel(p, "rotten_meat"); return; }
  if (head) {
    if (head.dead) p.dead = head.dead;
    else if (head.panic > 0) { p.panic = Math.max(p.panic, head.panic); head.panic = 0; }
  }
  // look ahead for danger, run the other way
  if (head && rand() < 0.25) {
    const y = p.y + (rand() < 0.5 ? 0 : -1);
    for (let i = 1; i < 10; i++) {
      const s = pixelAt(p.x + i * p.dir, y);
      if (s === undefined) break;
      if (!s) continue;
      if (DANGER.has(s.element) || s.burning) { p.panic += 5; p.dir *= -1; break; }
      if (s.dead || s.temp > 200) { p.panic += 5; p.dir *= -1; break; }
      if (s.element !== "body" && s.element !== "head") break;
    }
  }
  if (p.burning) p.panic += 0.1;
  if (p.charge) p.panic += 1;
  else if (p.panic > 0) p.panic = clamp(p.panic - 0.1, 0, 50);
  if (isEmpty(p.x, p.y - 1)) {
    // decapitated: bleed, and usually die
    if (rand() < 0.1 && !p.charge) { createPixel("blood", p.x, p.y - 1); if (rand() < 0.15) p.dead = tick; }
    return;
  }
  if (!head) return;
  if (rand() < 0.1 * (isEmpty(p.x, p.y + 1) ? 1 : p.panic + 1)) {
    let moved = moveHuman(p, head, p.dir, rand() < 0.5 ? 0 : -1) || moveHuman(p, head, p.dir, -1);
    if (!moved) { const hit = pixelAt(p.x + p.dir, p.y); if (hit && (hit.element === "body" || hit.element === "head") && (hit.panic || 0) < p.panic) hit.panic = p.panic; }
    if (rand() < 0.15 || !moved) p.dir *= -1;
    if (p.temp > 37) p.temp -= 1; else if (p.temp < 37) p.temp += 1;
  }
}
function humanHead(p) {
  const body = pixelAt(p.x, p.y + 1);
  if (p.dead) { if (tick - p.dead > 200 && rand() < 0.1) changePixel(p, "rotten_meat"); }
  if (!body || body.element !== "body") {
    // detached head falls like a powder
    BEHAVIORS.POWDER(p);
    if (!p.dead && rand() < 0.05) p.dead = tick;
    return;
  }
  if (body.dead) p.dead = body.dead;
  // eat food it bumps into
  if (!p.dead && rand() < 0.1) {
    for (const [dx, dy] of shuffle(ADJ8.slice())) {
      const f = pixelAt(p.x + dx, p.y + dy);
      if (f && E(f).category === "food" && E(f).state !== "liquid") { removePixel(f); break; }
    }
  }
}

// ---------- plant growth ----------
function growPlant(p) {
  if (!p.g) return;
  if (rand() > 0.24) return;
  const dx = rand() < 0.2 ? pick([-1, 1]) : 0;
  if (p.g <= 1) {
    // bloom
    const col = pick(["#ff5b8a", "#ffd23f", "#b48cff", "#ff7b39", "#ffffff", "#ff3333", "#59c3ff"]);
    for (const [ddx, ddy] of [[0, -1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, -2]]) {
      const f = createPixel("petal", p.x + ddx, p.y + ddy);
      if (f) f.c = parseColor(col).map(v => clamp(v + (rand() - 0.5) * 30, 0, 255));
    }
    p.g = 0; return;
  }
  // Let a watered shoot push through a shallow puddle.
  let x = p.x + dx;
  if (!isEmpty(x, p.y - 1)) x = p.x;
  const above = pixelAt(x, p.y - 1);
  if (above?.element === "water") removePixel(above);
  if (isEmpty(x, p.y - 1)) createPixel(p.element, x, p.y - 1, { g: p.g - 1 });
  if (rand() < 0.25 && p.g > 2) {
    const s = pick([-1, 1]);
    if (isEmpty(p.x + s, p.y)) createPixel("plant", p.x + s, p.y);
  }
  p.g = 0;
}
function growTree(p, leaf) {
  if (!p.g || rand() > 0.12) return;
  if (p.g <= 1) {
    const r = randInt(2, 4);
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= 1; dy++) {
      if (dx * dx + dy * dy <= r * r + 1 && rand() < 0.85) createPixel(leaf, p.x + dx, p.y + dy - 1);
    }
    p.g = 0; return;
  }
  const dx = p.br ? p.br : (rand() < 0.1 ? pick([-1, 1]) : 0);
  if (isOpen(p.x + dx, p.y - 1) && !pixelAt(p.x + dx, p.y - 1)) createPixel(p.element, p.x + dx, p.y - 1, { g: p.g - 1, br: p.br });
  if (!p.br && p.g > 3 && p.g < 12 && rand() < 0.3) {
    const s = pick([-1, 1]);
    createPixel(p.element, p.x + s, p.y - 1, { g: Math.floor(p.g / 2), br: s });
  }
  p.g = 0;
}

// ============================================================
//  TOOLS  (behaviour follows the original game's tool code)
// ============================================================
// Shift-selecting erase, paint or smash asks for a filter: only those elements (or states) are affected.
const filterPrompt = (verb) => () => {
  const r = prompt(`Enter an element to only ${verb}. Enter multiple separated by commas.`, UI.elementProp?.filter || "");
  if (r === null) return;
  const list = r.split(",").map(s => s.trim().toLowerCase().replace(/ /g, "_")).filter(s => elements[s] || ["solid", "liquid", "gas"].includes(s));
  UI.elementProp = list.length ? { filter: list } : null;
};
const passesFilter = p => !UI.elementProp?.filter || UI.elementProp.filter.includes(p.element) || UI.elementProp.filter.includes(E(p).state);

def("erase", { color: "#fdb5ff", category: "tools", tool: true, onShiftSelect: filterPrompt("delete"),
  toolFn(p) { if (UI.mouse.button !== 2 && !passesFilter(p)) return; removePixel(p); }, desc: "Use on pixels to delete them. Shift-select to only erase certain elements." });
def("drag", { color: "#c1cfb6", category: "tools", tool: true, desc: "Use on pixels to move them around. Hold Shift to also grab walls." });
def("pick", { color: ["#fa9b9b", "#fae99b", "#9bfab7", "#9b9dfa"], category: "tools", tool: true, maxSize: 1, desc: "Use on a pixel to select its element. Hold Shift to also copy its temperature and color." });
def("mix", { color: ["#fff4b5", "#a6a6a6"], category: "tools", tool: true, desc: "Use on pixels to randomize their position." });
// +2..5 degrees per tick; holding Shift makes the random part 20x stronger
def("heat", { color: "#ff0000", category: "tools", tool: true, insulate: true,
  onShiftSelect() { const r = parseFloat(prompt("Enter a maximum temperature (Celsius).")); UI.elementProp = isNaN(r) ? null : { max: r }; },
  toolFn(p) {
    const max = UI.elementProp?.max;
    if (max !== undefined && p.temp >= max) return;
    p.temp += 2 + rand() * 3 * (UI.shift ? 20 : 1);
    tempCheck(p);
    if (max !== undefined && p.temp > max) p.temp = max;
  }, desc: "Use on pixels to increase temperature. Shift-select to set a maximum." });
def("cool", { color: "#0000ff", category: "tools", tool: true, insulate: true,
  onShiftSelect() { const r = parseFloat(prompt("Enter a minimum temperature (Celsius).")); UI.elementProp = isNaN(r) ? null : { min: r }; },
  toolFn(p) {
    const min = UI.elementProp?.min;
    if (min !== undefined && p.temp <= min) return;
    p.temp -= 2 + rand() * 3 * (UI.shift ? 20 : 1);
    tempCheck(p);
    if (min !== undefined && p.temp < min) p.temp = min;
  }, desc: "Use on pixels to decrease temperature. Shift-select to set a minimum." });
def("lookup", { color: ["#5e807d", "#5e807d", "#679e99", "#5e807d", "#5e807d"], category: "tools", tool: true, maxSize: 5, desc: "Use on a pixel to display its element info." });
def("shock", { color: "#ffff00", category: "tools", tool: true, desc: "Use on pixels to increase electric charge.",
  toolFn(p) {
    const con = E(p).conduct;
    if (con === undefined) return;
    for (let j = 0; j < (UI.shift ? 5 : 1); j++) {
      if (rand() < con) { if (!p.charge && !p.chargeCD) { p.charge = 1; p.chargeTick = tick; } }
      else if (!E(p).insulate) { p.temp += 0.25; tempCheck(p); }
    }
  } });
def("paint", { color: ["#c27070", "#c29c70", "#c2c270", "#70c270", "#70c2c2", "#7070c2", "#c270c2"], category: "tools", tool: true, onShiftSelect: filterPrompt("paint"),
  toolFn(p) {
    if (!passesFilter(p)) return;
    const c = parseColor(UI.paintColor);
    // Keep the stripe tint uniform so a repainted Border shares one palette.
    p.c = UI.shift || p.element === "border" ? c : c.map(v => clamp(v + (rand() - 0.5) * 14, 0, 255));
    p.painted = true;
  }, desc: "Use on pixels to change color. Hold Shift for the exact color." });
def("smash", { color: ["#666666", "#888888", "#666666"], category: "tools", tool: true, onShiftSelect: filterPrompt("break"),
  toolFn(p) {
    if (!passesFilter(p)) return;
    const e = E(p), old = p.element;
    if (e.breakInto !== undefined || e.onBreak) { if (rand() < (1 - (e.hardness || 0)) / (UI.shift ? 1 : 4)) breakPixel(p); }
    else if (old === p.element && e.movable && !isEmpty(p.x, p.y + 1) && !UI.paused) {
      // unbreakable loose pixels get knocked around instead
      const x = rand() < 0.66 ? (rand() < 0.5 ? 1 : -1) : 0, y = rand() < 0.66 ? (rand() < 0.5 ? 1 : -1) : 0;
      tryMove(p, p.x + x, p.y + y);
    }
    if (!p.del && p._r !== undefined && E(p).movable) ungroupPixel(p);
  }, desc: "Use on pixels to break them, if possible." });

// ---------- edit tools (shown with the Edit button) ----------
def("ruler", { color: ["#c99255", "#b6894c"], category: "edit", tool: true, maxSize: 1, desc: "Use to measure lengths and angles on the canvas." });
def("select", { color: "#f2fa7b", category: "edit", tool: true, maxSize: 1, desc: "Drag to select an area, then pick a tool to apply it to everything inside, or Copy/Cut it." });
def("copy", { color: "#c4ff86", category: "edit", tool: true, desc: "Copies the selected area." });
def("cut", { color: "#ffb778", category: "edit", tool: true, desc: "Cuts the selected area." });
def("paste", { color: "#d0b6ff", category: "edit", tool: true, desc: "Click to place what you copied. X / Y flip it, Ctrl+, and Ctrl+. rotate it." });
def("group", { color: "#75ffef", category: "edit", tool: true, desc: "Use to combine pixels into a single structure that moves as one." });
def("ungroup", { color: "#8a0010", category: "edit", tool: true, desc: "Use to remove pixels from a structure." });
def("mask", { color: ["#8a6c3f", "#6b4e29"], category: "edit", tool: true,
  toolFn(p) { if (p.element === "fuse") return; const x = p.x, y = p.y, inner = Object.assign({}, p); removePixel(p); const f = createPixel("fuse", x, y); if (f) f.con = inner; },
  desc: "Turns pixels into fuse that still looks like them." });
def("unpaint", { color: ["#ffffff", "#000000"], category: "edit", tool: true,
  reactions: { color_sand: { elem2: "sand" }, stained_glass: { elem2: "glass" }, rainbow: { elem2: "art" }, static: { elem2: "art" }, border: { elem2: "wall" }, color_smoke: { elem2: "smoke" }, spray_paint: { elem2: "smoke" }, dye: { elem2: "ink" } },
  toolFn(p) { const r = elements.unpaint.reactions[p.element]; if (r?.elem2) changePixel(p, r.elem2); p.c = pickColor(E(p)); p.painted = false; }, desc: "Use on pixels to return their original color." });
def("uncharge", { color: "#0000ff", category: "edit", tool: true,
  reactions: { electric: { elem2: null }, lightning: { elem2: null }, proton: { elem2: "neutron" } },
  toolFn(p) {
    if (p.charge) { p.charge = 0; p.chargeCD = 16; }
    const r = elements.uncharge.reactions[p.element];
    if (r) r.elem2 ? changePixel(p, r.elem2) : removePixel(p);
  }, desc: "Use on pixels to remove electric charge." });
def("unburn", { color: "#383645", category: "edit", tool: true,
  reactions: { fire: { elem2: "smoke" }, plasma: { elem2: "smoke" }, torch: { elem2: "wood" } },
  toolFn(p) {
    if (p.burning) { p.burning = false; delete p.burnStart; }
    const r = elements.unburn.reactions[p.element];
    if (r) r.elem2 ? changePixel(p, r.elem2) : removePixel(p);
  }, desc: "Use on pixels to stop burning." });
def("debug", { color: ["#b150d4", "#d1b74f"], category: "edit", tool: true, maxSize: 1, desc: "Shows every property of a pixel." });
def("prop", { color: ["#d46f50", "#d4aa50"], category: "edit", tool: true,
  onSelect() {
    const key = prompt("Warning - This tool may break things if used incorrectly.\n\nEnter a pixel attribute to modify (e.g. temp, element, color, burning, charge):", UI.prop?.key || "");
    if (!key) { UI.prop = null; return; }
    let v = prompt(`Now, enter a value for ${key}:`, UI.prop?.raw ?? "");
    if (v === null) { UI.prop = null; return; }
    const raw = v, lv = v.toLowerCase();
    if (lv === "true") v = true; else if (lv === "false") v = false; else if (lv === "null") v = null;
    else if (key === "color" && v[0] === "#") v = parseColor(v);
    else if (!isNaN(parseFloat(v))) v = parseFloat(v);
    UI.prop = { key, value: v, raw };
  },
  toolFn(p) {
    const pr = UI.prop;
    if (!pr) return;
    if (pr.key === "element") { if (elements[pr.value]) changePixel(p, pr.value); return; }
    if (pr.key === "color") { if (Array.isArray(pr.value)) { p.c = pr.value.slice(); p.painted = true; } return; }
    if (pr.key === "x" || pr.key === "y") { const nx = pr.key === "x" ? pr.value : p.x, ny = pr.key === "y" ? pr.value : p.y; if (!inBounds(nx, ny)) removePixel(p); else if (isEmpty(nx, ny)) movePixel(p, nx, ny); return; }
    if (pr.key === "burning") { if (pr.value) { p.burning = true; p.burnStart = tick; } else p.burning = false; return; }
    p[pr.key] = pr.value;
    if (pr.key === "temp") tempCheck(p);
  }, desc: "Sets any property of the pixels you draw over." });

// ---------- groups: pixels that move together as one rigid structure ----------
const relations = new Map();
let nextRelation = 1;
function groupPixels(list) {
  let id = list.find(p => p._r !== undefined)?._r;
  if (id === undefined) id = nextRelation++;
  if (!relations.has(id)) relations.set(id, new Set());
  for (const p of list) { if (p._r !== undefined && p._r !== id) ungroupPixel(p); p._r = id; relations.get(id).add(p); }
}
function ungroupPixel(p) { const s = relations.get(p._r); if (s) s.delete(p); delete p._r; }
// Called once per tick: every group falls as a block if the whole block fits one cell lower.
function moveRelations() {
  for (const [id, set] of relations) {
    for (const p of set) if (p.del || p._r !== id) set.delete(p);
    if (!set.size) { relations.delete(id); continue; }
    const members = [...set];
    if (!members.some(p => E(p).movable)) continue;
    const fits = members.every(p => { const t = pixelAt(p.x, p.y + 1); return t === null || (t && (t._r === id || (E(t).state === "gas" && !t.drag))); });
    if (!fits) continue;
    members.sort((a, b) => b.y - a.y);
    for (const p of members) {
      const t = pixelAt(p.x, p.y + 1);
      if (t && t._r !== id) { // push gas out of the way
        swapPixels(p, t);
      } else movePixel(p, p.x, p.y + 1);
    }
  }
}

// ============================================================
//  LAND
// ============================================================
def("sand", { color: "#e6d577", behavior: "POWDER", category: "land", density: 1602, tempHigh: 1700, stateHigh: "molten_glass", desc: "Sand. Melts into glass." });
def("wet_sand", { color: ["#a19348", "#b5a85e"], behavior: "STURDY", category: "states", density: 1905, tempHigh: 100, stateHigh: "sand", tempLow: -10, stateLow: "packed_sand",
  reactions: { sand: { elem1: "sand", elem2: "wet_sand", chance: 0.0005 } } });
def("packed_sand", { color: "#a1975f", behavior: "STURDY", category: "states", density: 1950, tempHigh: 1700, stateHigh: "molten_glass" });
def("dirt", { color: ["#76552b", "#5c4221", "#573c1a", "#6b481e"], behavior: "POWDER", category: "land", density: 1220, tempHigh: 1200, stateHigh: "molten_dirt", tempLow: -50, stateLow: "permafrost", desc: "Dirt. Plants grow in it." });
def("molten_dirt", { color: ["#e8a349", "#d17828", "#c45a14"], behavior: "LIQUID", viscosity: 0.7, temp: 1300, tempLow: 1100, stateLow: "rock", density: 1600, glow: true });
def("mud", { color: "#382417", behavior: "STURDY", category: "land", density: 1730, tempHigh: 100, stateHigh: "mudstone", tempLow: -20, stateLow: "permafrost",
  reactions: { dirt: { elem1: "dirt", elem2: "mud", chance: 0.002 }, sand: { elem1: "dirt", elem2: "wet_sand", chance: 0.002 } }, desc: "Wet dirt." });
def("rock", { color: ["#808080", "#4f4f4f", "#949494"], behavior: "POWDER", category: "land", density: 2550, tempHigh: 950, stateHigh: "magma", hardness: 0.5, breakInto: ["sand", "gravel"], desc: "A heavy powder. Melts into magma." });
def("rock_wall", { color: ["#666666", "#363636", "#7a7a7a"], behavior: "WALL", category: "land", density: 2550, tempHigh: 950, stateHigh: "magma", hardness: 0.6, breakInto: "rock", desc: "Rock that doesn't fall." });
def("sandstone", { color: ["#bf9d6b", "#d6b787", "#b38e58"], behavior: "SUPPORT", category: "land", density: 2323, tempHigh: 1700, stateHigh: "molten_glass", hardness: 0.4, breakInto: "sand" });
def("mudstone", { color: "#4a341e", behavior: "SUPPORT", category: "land", density: 1800, tempHigh: 1200, stateHigh: "molten_dirt", hardness: 0.3, breakInto: "dirt" });
def("snow", { color: "#e1f8fc", behavior: "POWDER", category: "land", density: 100, temp: -5, tempHigh: 18, stateHigh: "water", heatConduct: 0.5,
  reactions: { water: { elem1: "water", chance: 0.02 }, salt: { elem1: "salt_water", elem2: null, chance: 0.1 } }, breakInto: "packed_snow", desc: "Melts into water." });
def("packed_snow", { color: "#bcdde3", behavior: "STURDY", temp: -5, tempHigh: 20, stateHigh: "water", density: 400 });
def("gravel", { color: ["#e3e0df", "#b1aba3", "#74736d", "#524b47"], behavior: "POWDER", category: "land", density: 1680, tempHigh: 950, stateHigh: "magma", breakInto: "sand" });
def("clay", { color: "#d4c59c", behavior: "SUPPORT", category: "land", density: 1760, tempHigh: 800, stateHigh: "baked_clay", reactions: { water: { elem1: "clay_soil", elem2: null, chance: 0.05 } } });
def("clay_soil", { color: ["#e89f6f", "#b67d59", "#965e43"], behavior: "POWDER", category: "land", density: 1600, tempHigh: 800, stateHigh: "baked_clay" });
def("baked_clay", { color: "#b85c43", behavior: "STURDY", density: 2000, tempHigh: 1300, stateHigh: "molten_dirt", hardness: 0.4, breakInto: "clay" });
def("permafrost", { color: ["#54443a", "#4f4a46", "#3b3530"], behavior: "STURDY", category: "land", density: 700, temp: -50, tempHigh: 10, stateHigh: "mud" });
def("mycelium", { color: ["#734d5e", "#b5949e", "#866373"], behavior: "POWDER", category: "land", density: 600, burn: 20, burnTime: 40, burnInto: "dirt",
  tick(p) { if (rand() < 0.003) { const n = pixelAt(p.x + randInt(-1, 1), p.y + randInt(-1, 1)); if (n && n.element === "dirt") changePixel(n, "mycelium"); }
    if (rand() < 0.0005 && isEmpty(p.x, p.y - 1)) createPixel("mushroom_stalk", p.x, p.y - 1, { g: randInt(2, 5) }); } });
def("mulch", { color: ["#ab7834", "#8a5b28", "#5e3b1b"], behavior: "POWDER", category: "land", density: 380, burn: 20, burnTime: 100, burnInto: "ash" });
def("basalt", { color: ["#2e2e2e", "#262626", "#3a3a3a"], behavior: "STURDY", category: "land", density: 3000, tempHigh: 1262, stateHigh: "magma", hardness: 0.65, breakInto: "gravel" });
def("tuff", { color: ["#7a6b5c", "#827364", "#6e5f4f"], behavior: "STURDY", category: "land", density: 1630, tempHigh: 1200, stateHigh: "magma", hardness: 0.3, breakInto: "dust" });
def("cinnabar", { color: ["#c23a33", "#a14f48", "#8a2c27"], behavior: "STURDY", category: "land", density: 8100, tempHigh: 580, stateHigh: "mercury", hardness: 0.3 });
def("limestone", { color: ["#c4c4a7", "#d1d1b4", "#bababa"], behavior: "STURDY", category: "land", density: 2600, tempHigh: 825, stateHigh: "quicklime", hardness: 0.35, breakInto: "dust",
  reactions: { acid: { elem1: "carbon_dioxide", elem2: "water", chance: 0.05 }, vinegar: { elem1: "carbon_dioxide", chance: 0.01 } } });
def("quicklime", { color: "#e6e6dc", behavior: "POWDER", density: 3340, tempHigh: 2600, reactions: { water: { elem1: "slaked_lime", elem2: null, temp1: 80 } } });
def("slaked_lime", { color: "#f0f0eb", behavior: "POWDER", density: 2210, tempHigh: 580, stateHigh: "quicklime" });

// ============================================================
//  LIQUIDS
// ============================================================
def("water", { color: "#2167ff", behavior: "LIQUID", category: "liquids", density: 997, heatConduct: 0.8, tempHigh: 100, stateHigh: "steam", tempLow: 0, stateLow: "ice", extinguish: true, conduct: 0.02,
  reactions: {
    salt: { elem1: "salt_water", elem2: null }, sugar: { elem1: "sugar_water", elem2: null }, dust: { elem1: "dirty_water", elem2: null }, ash: { elem1: "dirty_water", elem2: null },
    carbon_dioxide: { elem1: "seltzer", elem2: null }, honey: { elem1: "sugar_water" }, uranium: { elem1: "dirty_water", chance: 0.25 },
    rust: { elem1: "dirty_water", chance: 0.005 }, oil: { elem1: "dirty_water", chance: 0.002 }, coffee_ground: { elem1: "coffee", elem2: null, tempMin: 70 }, plague: { elem1: "dirty_water", elem2: null },
    iron: { elem1: ["hydrogen", "hydrogen", "oxygen"], charged: true, chance: 0.01 }, copper: { elem1: ["hydrogen", "hydrogen", "oxygen"], charged: true, chance: 0.01 },
    radiation: { elem1: "dirty_water", chance: 0.25 }, flour: { elem1: "dough", elem2: null, chance: 0.5, swap: true }, rock: { elem2: "wet_sand", chance: 0.00035 },
  }, desc: "Water. Freezes at 0°C, boils at 100°C." });
def("steam", { color: "#abd6ff", behavior: "GAS", rise: 0.5, category: "gases", density: 0.6, temp: 150, tempLow: 95, stateLow: "water", extinguish: true,
  tick(p) { if (rand() < 0.0008 && p.y < H * 0.3) changePixel(p, "rain_cloud"); }, desc: "Water vapor." });
def("ice", { color: "#b2daeb", behavior: "POWDER", category: "solids", density: 917, temp: -5, tempHigh: 5, stateHigh: "water", breakInto: "snow", transparent: true, heatConduct: 0.8,
  reactions: { salt: { elem1: "salt_water", elem2: null, chance: 0.05 } }, desc: "Frozen water." });
def("salt_water", { color: "#4d85ff", behavior: "LIQUID", category: "liquids", density: 1026, tempHigh: 102, stateHigh: ["steam", "salt"], tempLow: -2, stateLow: "ice", extinguish: true, conduct: 0.1,
  reactions: { dirt: { elem1: "water", elem2: "mud", chance: 0.01 }, iron: { elem2: "rust", chance: 0.004 } } });
def("sugar_water", { color: "#8eaef5", behavior: "LIQUID", category: "liquids", density: 1026, tempHigh: 105, stateHigh: ["steam", "sugar"], tempLow: -5, stateLow: "ice", extinguish: true,
  reactions: { yeast: { elem1: "alcohol", chance: 0.01 } } });
def("dirty_water", { color: ["#0e824e", "#07755a", "#0c6934"], behavior: "LIQUID", category: "states", density: 1005, tempHigh: 105, stateHigh: ["steam", "steam", "dust"], tempLow: -5, stateLow: "ice", extinguish: true,
  reactions: { water: { elem2: "dirty_water", chance: 0.005 }, sand: { elem1: "water", chance: 0.01 } } });
def("seltzer", { color: "#8fc0ff", behavior: "LIQUID", category: "states", density: 1026, tempHigh: 98, stateHigh: ["steam", "carbon_dioxide"], tempLow: -2, stateLow: "ice", extinguish: true,
  tick(p) { if (rand() < 0.003) emit(p, "bubble", 1, [[0, -1]]); } });
// Quenching must also cool the crust, or it immediately melts again.
function quench(crust, steam) {
  crust.temp = 540;
  steam.temp = 180;
}
def("magma", { alias: "lava", color: ["#ff6f00", "#ff8c00", "#ff4d00"], behavior: "LIQUID", category: "liquids", density: 2725, viscosity: 0.8, temp: 1200, tempLow: 800, stateLow: ["basalt", "basalt", "rock", "tuff"], glow: true,
  reactions: { water: { elem1: "basalt", elem2: "steam", func: quench }, ice: { elem1: "basalt", elem2: "steam", func: quench } }, desc: "Molten rock." });
def("slime", { color: "#81cf63", behavior: "LIQUID", category: "liquids", viscosity: 0.9, density: 1450, tempHigh: 120, stateHigh: "steam", tempLow: 0, stateLow: "frozen_slime", stain: true });
def("frozen_slime", { color: "#9ae0d4", behavior: "WALL", temp: -5, tempHigh: 2, stateHigh: "slime" });
def("cement", { color: "#b5b5b5", behavior: "LIQUID", category: "liquids", viscosity: 0.85, density: 1440, tempHigh: 1550, stateHigh: "magma", tempLow: -10, stateLow: "concrete",
  tick(p) { if (tick - p.start > 300 && rand() < 0.01) changePixel(p, "concrete"); }, desc: "Hardens into concrete over time." });
def("concrete", { color: "#ababab", behavior: "SUPPORT", category: "powders", density: 2400, tempHigh: 1500, stateHigh: "magma", hardness: 0.5, breakInto: "dust" });
def("oil", { color: "#470e00", behavior: "LIQUID", category: "liquids", density: 825, viscosity: 0.3, burn: 40, burnTime: 300, burnInto: "smoke", tempHigh: 500, stateHigh: "fire", desc: "Flammable. Floats on water." });
def("lamp_oil", { color: "#b3b38b", behavior: "LIQUID", category: "liquids", density: 850, burn: 70, burnTime: 400, burnInto: "smoke", tempHigh: 220, stateHigh: "fire", fireColor: ["#ffbb00", "#ff9900"] });
def("foam", { color: ["#cad2e3", "#bcc6db", "#a5b1c9"], behavior: "LIQUID", viscosity: 45, category: "liquids", density: 40, extinguish: true, tick: fade(0.002), desc: "Flows over surfaces, floats on water and gradually pops." });
def("acid", { color: ["#aedf80", "#a8ef6f", "#a1ff5e", "#79da4d"], behavior: "LIQUID", category: "liquids", density: 1049, tempHigh: 110, stateHigh: "acid_gas", acid: 0.06,
  tick: acidTick, desc: "Dissolves most things, except glass." });
function acidTick(p, e) {
  const [dx, dy] = pick(ADJ4);
  const n = pixelAt(p.x + dx, p.y + dy);
  if (!n) return;
  const ne = E(n);
  if (ne.acidproof || ne.acid || (ne.hardness ?? 0) >= 1 || ne.isFire) return;
  if (rand() < e.acid) {
    if (ne.category === "life" && ["body", "head"].includes(n.element)) n.panic = 20;
    removePixel(n);
    p.temp += 5;
    if (rand() < 0.2) changePixel(p, rand() < 0.5 ? "acid_gas" : null);
  }
}
def("glue", { color: "#f0f0f0", behavior: "LIQUID", category: "liquids", viscosity: 0.95, density: 1300, tempHigh: 475, stateHigh: "smoke",
  tick(p) { if (tick - p.start > 500 && rand() < 0.002) changePixel(p, "dried_glue"); } });
def("dried_glue", { color: "#e3e3d3", behavior: "WALL", density: 1300, tempHigh: 475, stateHigh: "smoke" });
def("soda", { color: "#422016", behavior: "LIQUID", category: "liquids", density: 1030, tempHigh: 100, stateHigh: ["steam", "carbon_dioxide", "sugar"], tempLow: -1, stateLow: "ice", extinguish: true,
  tick(p) { if (rand() < 0.004) emit(p, "bubble", 1, [[0, -1]]); }, reactions: { candy: { elem1: "foam", elem2: "foam", chance: 0.3 } } });
def("juice", { color: "#f0bf3d", behavior: "LIQUID", category: "liquids", density: 1054, tempHigh: 100, stateHigh: ["steam", "sugar"], tempLow: -1, stateLow: "ice", extinguish: true });
def("milk", { color: "#fafafa", behavior: "LIQUID", category: "liquids", density: 1036, tempHigh: 100, stateHigh: "steam", tempLow: 0, stateLow: "ice_cream", extinguish: true,
  reactions: { chocolate: { elem1: "chocolate_milk", elem2: null }, vinegar: { elem1: "cheese", elem2: null, chance: 0.1 }, yeast: { elem1: "yogurt", chance: 0.01 } },
  tick(p) { if (tick - p.start > 6000 && rand() < 0.0005) changePixel(p, "cheese"); } });
def("chocolate_milk", { color: "#664934", behavior: "LIQUID", density: 1040, tempHigh: 100, stateHigh: "steam", tempLow: 0, stateLow: "ice_cream" });
def("cream", { color: "#fff8e6", behavior: "LIQUID", density: 959, tempHigh: 100, stateHigh: "steam", tempLow: 0, stateLow: "ice_cream", viscosity: 0.3 });
def("vinegar", { color: "#ffe9b5", behavior: "LIQUID", category: "liquids", density: 1006, tempHigh: 100.6, stateHigh: "steam", tempLow: -2, stateLow: "ice",
  reactions: { baking_soda: { elem1: "carbon_dioxide", elem2: "foam" }, rust: { elem2: "iron", chance: 0.01 }, cucumber: { elem2: "pickle" } } });
def("alcohol", { color: "#c9e8ff", behavior: "LIQUID", category: "liquids", density: 785, burn: 100, burnTime: 3, burnInto: ["fire", "carbon_dioxide"], tempHigh: 78, stateHigh: "alcohol_gas", fireColor: ["#3c8cff", "#5a9bff"], tempLow: -114, stateLow: "ice" });
def("alcohol_gas", { color: "#d6eeff", behavior: "GAS", rise: 0.3, density: 1.6, burn: 100, burnTime: 2, burnInto: "fire", tempLow: 70, stateLow: "alcohol" });
def("soap", { color: "#f2f2f2", behavior: "LIQUID", category: "liquids", density: 1055, viscosity: 0.4, tempHigh: 100, stateHigh: "bubble",
  reactions: { dirty_water: { elem2: "water" }, water: { elem2: "bubble", chance: 0.002, elem1: "foam" }, stench: { elem2: null }, plague: { elem2: null }, rotten_meat: { elem2: "meat" } } });
def("bleach", { color: "#ffffcf", behavior: "LIQUID", category: "liquids", density: 1210, tempHigh: 111, stateHigh: "chlorine",
  reactions: { dirty_water: { elem2: "water" }, plant: { elem2: "dead_plant", chance: 0.05 }, cell: { elem2: null }, plague: { elem2: null }, ammonia: { elem1: "chlorine", elem2: "chlorine" } } });
def("dye", { color: ["#ff0000", "#ff8800", "#ffff00", "#00ff00", "#0000ff", "#ff00ff"], behavior: "LIQUID", category: "liquids", density: 998, tempHigh: 100, stateHigh: "steam",
  tick(p) { const n = pixelAt(p.x + randInt(-1, 1), p.y + randInt(-1, 1)); if (n && n !== p && n.element !== "dye" && E(n).state !== "gas" && rand() < 0.05) { n.c = mix(n.c, p.c, 0.4); n.painted = true; if (rand() < 0.1) removePixel(p); } } });
def("ink", { color: "#171717", behavior: "LIQUID", category: "liquids", density: 1074, tempHigh: 100, stateHigh: "steam", tempLow: 0, stateLow: "ice",
  tick(p) { const n = pixelAt(p.x + randInt(-1, 1), p.y + randInt(-1, 1)); if (n && n !== p && E(n).state === "liquid" && n.element !== "ink" && rand() < 0.03) { n.c = mix(n.c, [23, 23, 23], 0.5); n.painted = true; } } });
def("mercury", { color: ["#b3b3b3", "#d0d0d0", "#8c8c8c"], behavior: "LIQUID", category: "liquids", density: 13534, conduct: 0.6, reflect: true, tempHigh: 357, stateHigh: "mercury_gas", tempLow: -39, stateLow: "solid_mercury",
  reactions: { plant: { elem1: null, elem2: "dead_plant", chance: 0.01 } } });
def("mercury_gas", { color: "#d6d6d6", behavior: "GAS", rise: 0.2, density: 7, tempLow: 340, stateLow: "mercury" });
def("solid_mercury", { color: "#c2c2c2", behavior: "WALL", density: 14000, temp: -50, tempHigh: -38, stateHigh: "mercury", conduct: 0.6 });
def("blood", { color: "#ff0000", behavior: "LIQUID", category: "liquids", density: 1060, tempHigh: 124, stateHigh: ["steam", "salt"], tempLow: -1, stateLow: "ice", extinguish: true,
  reactions: { vaccine: { elem2: null }, plague: { elem1: "infection" }, poison: { elem1: "infection", elem2: null } } });
def("infection", { color: "#cfad2f", behavior: "LIQUID", density: 1060, tempHigh: 124, stateHigh: ["steam", "salt"], reactions: { blood: { elem2: "infection", chance: 0.02 }, vaccine: { elem1: "blood", elem2: null }, antidote: { elem1: "blood" } } });
def("vaccine", { color: "#e0d0ad", behavior: "LIQUID", category: "liquids", density: 1125, tempHigh: 124, stateHigh: "steam", reactions: { infection: { elem2: "blood" }, plague: { elem2: null } } });
def("poison", { color: "#00ff00", behavior: "LIQUID", category: "liquids", density: 1060, tempHigh: 110, stateHigh: "poison_gas",
  reactions: { antidote: { elem1: "water", elem2: null }, plant: { elem2: "dead_plant" }, body: { elem2: "rotten_meat", chance: 0.02 }, head: { elem2: "rotten_meat", chance: 0.02 },
    fish: { elem2: "rotten_meat" }, bird: { elem2: "rotten_meat" }, rat: { elem2: "rotten_meat" }, frog: { elem2: "rotten_meat" }, bee: { elem2: "dead_bug" }, fly: { elem2: "dead_bug" }, ant: { elem2: "dead_bug" }, worm: { elem2: "dead_bug" }, grass: { elem2: "dead_plant" } } });
def("poison_gas", { color: "#5aff5a", behavior: "GAS", rise: 0.1, density: 1.5, tempLow: 100, stateLow: "poison", tick: fade(0.002),
  reactions: { body: { elem2: "rotten_meat", chance: 0.01 }, head: { elem2: "rotten_meat", chance: 0.01 }, plant: { elem2: "dead_plant", chance: 0.05 } } });
def("antidote", { color: "#c9b836", behavior: "LIQUID", category: "liquids", density: 1060, tempHigh: 124, stateHigh: "steam", reactions: { poison: { elem2: null }, infection: { elem2: "blood" }, poison_gas: { elem2: null } } });
def("honey", { color: "#ffbf00", behavior: "LIQUID", category: "liquids", viscosity: 0.97, density: 1420, tempHigh: 71, stateHigh: "caramel", tempLow: 0, stateLow: "candy" });
def("sap", { color: ["#b67c18", "#c86305", "#ce8a12"], behavior: "LIQUID", category: "liquids", viscosity: 0.95, density: 1400, tempHigh: 104, stateHigh: ["caramel", "steam"], tempLow: -2, stateLow: "amber", burn: 10 });
def("amber", { color: "#ffc000", behavior: "WALL", density: 1100, tempHigh: 345, stateHigh: "sap", hardness: 0.2, breakInto: "sap" });
def("caramel", { color: "#e89a51", behavior: "LIQUID", category: "liquids", viscosity: 0.98, density: 850, tempHigh: 400, stateHigh: "smoke", tempLow: -20, stateLow: "candy", burn: 5 });
def("molasses", { color: "#4c1f00", behavior: "LIQUID", category: "liquids", viscosity: 0.99, density: 1600, tempHigh: 1000, stateHigh: ["steam", "carbon_dioxide", "caramel"] });
def("ketchup", { color: "#ff3119", behavior: "LIQUID", category: "liquids", viscosity: 0.9, density: 1235, tempHigh: 260, stateHigh: ["smoke", "salt"], tempLow: -2, stateLow: "frozen_ketchup", stain: true });
def("frozen_ketchup", { color: "#d12a17", behavior: "WALL", temp: -5, tempHigh: 0, stateHigh: "ketchup" });
def("mayo", { color: "#fcffbd", behavior: "LIQUID", category: "liquids", viscosity: 0.95, density: 910, tempHigh: 100, stateHigh: ["oil", "yolk"] });
def("liquid_hydrogen", { color: "#97afcf", behavior: "LIQUID", category: "liquids", density: 71, temp: -255, tempHigh: -252, stateHigh: "hydrogen", tempLow: -259, stateLow: "solid_hydrogen" });
def("solid_hydrogen", { color: "#bcd0eb", behavior: "WALL", density: 86, temp: -262, tempHigh: -259, stateHigh: "liquid_hydrogen" });
def("liquid_nitrogen", { color: "#d3e1e3", behavior: "LIQUID", category: "liquids", density: 804, temp: -200, tempHigh: -195, stateHigh: "nitrogen", tempLow: -210, stateLow: "solid_nitrogen", heatConduct: 1 });
def("solid_nitrogen", { color: "#e6ecec", behavior: "WALL", density: 1026, temp: -215, tempHigh: -210, stateHigh: "liquid_nitrogen" });
def("liquid_oxygen", { color: "#00ffff", behavior: "LIQUID", category: "liquids", density: 1141, temp: -190, tempHigh: -183, stateHigh: "oxygen", burn: 50, burnTime: 10, burnInto: "fire" });

// ============================================================
//  LIFE
// ============================================================
def("plant", { color: "#00bf00", behavior: "WALL", category: "life", density: 1050, tempHigh: 100, stateHigh: "dead_plant", tempLow: -2, stateLow: "frozen_plant", burn: 15, burnTime: 60, burnInto: "dead_plant", breakInto: "dead_plant",
  tick: growPlant, reactions: { salt: { elem1: "dead_plant", elem2: null, chance: 0.001 }, vinegar: { elem1: "dead_plant", elem2: null, chance: 0.035 }, alcohol: { elem1: "dead_plant", elem2: null, chance: 0.035 }, stench: { elem2: null, chance: 0.25 }, carbon_dioxide: { elem2: "oxygen", chance: 0.05 } },
  desc: "Plant matter." });
def("dead_plant", { color: ["#826521", "#6e5c26", "#9a7429"], behavior: "POWDER", density: 1050, tempHigh: 300, stateHigh: "fire", burn: 60, burnTime: 40, burnInto: "ash", tempLow: -2, stateLow: "frozen_plant" });
def("frozen_plant", { color: "#00bf8c", behavior: "WALL", temp: -5, tempHigh: 2, stateHigh: "dead_plant", breakInto: "dead_plant" });
def("grass", { color: ["#439809", "#258b08", "#118511", "#127b12", "#136d14"], behavior: "STURDY", category: "life", density: 1400, tempHigh: 100, stateHigh: "dead_plant", tempLow: -2, stateLow: "frozen_plant", burn: 50, burnTime: 20, burnInto: "ash",
  tick(p) {
    if (p.h === undefined) p.h = randInt(0, 3);
    if (p.h > 0 && rand() < 0.02 && isEmpty(p.x, p.y - 1) && elemAt(p.x, p.y + 1) !== null) { createPixel("grass", p.x, p.y - 1, { h: p.h - 1 }); p.h = 0; }
    if (rand() < 0.002) { const [dx, dy] = pick(ADJ8); const n = pixelAt(p.x + dx, p.y + dy); if (n && n.element === "dirt" && isEmpty(n.x, n.y - 1)) changePixel(n, "grass"); }
  }, desc: "Spreads over dirt." });
def("algae", { color: ["#395706", "#6f9315", "#9dca19"], behavior: "LIQUID", category: "life", density: 920, viscosity: 0.5, tempHigh: 225, stateHigh: "fire", burn: 95, burnTime: 20, burnInto: "ash",
  reactions: { water: { elem2: "algae", chance: 0.004 }, sugar_water: { elem2: "algae", chance: 0.03 } } });
def("cell", { color: ["#00ee00", "#7ac943", "#97d4b4"], behavior: "SWIM", category: "life", density: 1000, speed: 0.3, tempHigh: 102, stateHigh: "steam", tempLow: -2, stateLow: "ice",
  reactions: { sugar_water: { elem2: "cell", chance: 0.05 }, water: { elem2: "cell", chance: 0.0005 }, radiation: { elem1: "cancer", chance: 0.3 }, blood: { elem2: "cell", chance: 0.01 } } });
def("cancer", { color: ["#300b29", "#5c114e", "#541c48"], behavior: "STURDY", category: "states", density: 1000, tempHigh: 202, stateHigh: "plague",
  reactions: { cell: { elem2: "cancer", chance: 0.05 }, meat: { elem2: "cancer", chance: 0.005 }, body: { elem2: "cancer", chance: 0.001 }, bless: { elem1: "cell" } } });
def("plague", { color: "#36005c", behavior: "GAS", rise: 0, category: "life", density: 600, tick: fade(0.004),
  reactions: { body: { elem2: "plague", chance: 0.05 }, head: { elem2: "plague", chance: 0.05 }, bird: { elem2: "plague", chance: 0.1 }, rat: { elem2: "plague", chance: 0.1 }, frog: { elem2: "plague", chance: 0.1 }, fish: { elem2: "plague", chance: 0.1 }, meat: { elem2: "rotten_meat", chance: 0.1 } },
  desc: "Spreads to living things." });
def("worm", { color: "#d34c37", behavior: "CRAWL", category: "life", density: 1050, speed: 0.15, tempHigh: 100, stateHigh: "dead_bug", tempLow: -2, stateLow: "dead_bug",
  tick(p) { // burrow through soil
    if (rand() > 0.15) return;
    const [dx, dy] = pick(ADJ8); const n = pixelAt(p.x + dx, p.y + dy);
    if (n && ["dirt", "mud", "sand", "wet_sand", "mulch", "clay_soil", "grass"].includes(n.element)) { swapPixels(p, n); if (rand() < 0.002) createPixel("worm", n.x, n.y); }
  }, reactions: { dead_plant: { elem2: "dirt", chance: 0.1 }, salt: { elem1: "dead_bug", chance: 0.1 }, rotten_meat: { elem2: "dirt", chance: 0.05 } } });
def("flea", { color: "#9e4732", behavior: "CRAWL", category: "life", density: 400, speed: 0.4, tempHigh: 100, stateHigh: "dead_bug", tempLow: -2, stateLow: "dead_bug",
  tick(p) { if (rand() < 0.03 && pixelAt(p.x, p.y + 1) !== null) { for (let i = 0; i < 4; i++) if (!tryWalk(p, p.x + (p.dir || 1), p.y - 1)) break; } },
  reactions: { body: { elem2: "body", chance: 0.01, func(p, n) { n.panic = 10; } }, blood: { elem2: null, chance: 0.1 } } });
def("termite", { color: "#f5a056", behavior: "CRAWL", category: "life", density: 550, speed: 0.4, climb: true, tempHigh: 100, stateHigh: "dead_bug", tempLow: -2, stateLow: "dead_bug",
  reactions: { wood: { elem2: "sawdust", chance: 0.03 }, sawdust: { elem2: null, chance: 0.01 }, paper: { elem2: null, chance: 0.05 }, tree_branch: { elem2: "sawdust", chance: 0.03 } } });
def("ant", { color: "#5e0b04", behavior: "CRAWL", category: "life", density: 500, speed: 0.4, climb: true, tempHigh: 100, stateHigh: "dead_bug", tempLow: -2, stateLow: "dead_bug",
  tick(p) { if (rand() < 0.01) { const [dx, dy] = pick(ADJ8); const n = pixelAt(p.x + dx, p.y + dy); if (n && ["dirt", "sand", "mud"].includes(n.element)) swapPixels(p, n); } },
  reactions: { sugar: { elem2: null, chance: 0.05 }, candy: { elem2: null, chance: 0.05 }, honey: { elem2: null, chance: 0.05 }, dead_bug: { elem2: null, chance: 0.05 } } });
def("spider", { color: "#2e2e2e", behavior: "CRAWL", category: "life", density: 800, speed: 0.3, climb: true, tempHigh: 100, stateHigh: "dead_bug", tempLow: -2, stateLow: "dead_bug",
  tick(p) { if (rand() < 0.002) emit(p, "web", 1); },
  reactions: { fly: { elem2: "dead_bug", chance: 0.2 }, ant: { elem2: "dead_bug", chance: 0.2 }, bee: { elem2: "dead_bug", chance: 0.1 }, firefly: { elem2: "dead_bug", chance: 0.2 }, flea: { elem2: "dead_bug", chance: 0.2 } } });
def("web", { color: "#dddddd", behavior: "WALL", density: 50, burn: 80, burnTime: 5, transparent: true, hardness: 0 });
def("fly", { color: "#4b4b42", behavior: "FLY", category: "life", density: 600, speed: 0.6, tempHigh: 100, stateHigh: "dead_bug", tempLow: -2, stateLow: "dead_bug",
  reactions: { rotten_meat: { elem2: null, chance: 0.05, func(p, n) { if (rand() < 0.3) emit(p, "fly"); else removePixel(n); } }, dead_bug: { elem2: null, chance: 0.05 } } });
def("firefly", { placeChance: 0.25, color: ["#684841", "#d9d950", "#d9d950"], behavior: "FLY", category: "life", density: 600, speed: 0.4, tempHigh: 100, stateHigh: "dead_bug", tempLow: -2, stateLow: "dead_bug",
  glowLight: true, onCreate(p) { p.phase = randInt(0, 59); }, render(p) { const on = ((tick + (p.phase ?? 0)) % 60) < 25; return on ? [240, 255, 110] : [104, 72, 65]; } });
def("bee", { color: "#c4b100", behavior: "FLY", category: "life", density: 600, speed: 0.5, tempHigh: 100, stateHigh: "dead_bug", tempLow: -2, stateLow: "dead_bug",
  render(p) { return (p.x + p.y) % 2 ? [196, 177, 0] : [50, 40, 0]; },
  tick(p) { if (p.pollen && rand() < 0.01) { if (emit(p, "honey", 1, [[0, 1]])) p.pollen = false; } },
  reactions: { petal: { func(p) { p.pollen = true; }, chance: 0.1 }, flower_seed: { elem2: "pollen", chance: 0.01 }, body: { func(p, n) { n.panic = 20; }, chance: 0.05 } } });
def("stink_bug", { color: ["#56482d", "#52472c", "#635443"], behavior: "FLY", category: "life", density: 600, speed: 0.3, tempHigh: 100, stateHigh: ["dead_bug", "stench"], tempLow: -2, stateLow: "dead_bug",
  tick(p) { if (rand() < 0.005) emit(p, "stench"); }, breakInto: ["stench", "dead_bug"] });
def("dead_bug", { color: ["#38302a", "#403732", "#453a2e"], behavior: "POWDER", category: "states", density: 600, tempHigh: 100, stateHigh: "ash", burn: 10, burnTime: 20, burnInto: "ash" });
def("human", { color: ["#f3e7db", "#f7ead0", "#eadaba", "#d7bd96", "#a07e56", "#825c43", "#604134", "#3a312a"], category: "life", density: 1000, placeChance: 0.05,
  onCreate(p) {
    if (isEmpty(p.x, p.y + 1)) { changePixel(p, "head"); createPixel("body", p.x, p.y + 1); }
    else if (isEmpty(p.x, p.y - 1)) { changePixel(p, "body"); createPixel("head", p.x, p.y - 1); }
    else changePixel(p, "body");
  }, desc: "A two-pixel person. Walks around and panics near danger." });
def("body", { color: ["#069469", "#047e99", "#7f5fb0", "#b03a3a", "#c9a227"], category: "states", density: 1500, temp: 37, tempHigh: 150, stateHigh: "cooked_meat", tempLow: -30, stateLow: "frozen_meat", burn: 10, burnTime: 250, burnInto: "cooked_meat", breakInto: "blood", conduct: 0.05,
  tick: humanBody, noVariance: true, reactions: { plague: { elem1: "plague", chance: 0.02 } } });
def("head", { color: ["#f3e7db", "#f7ead0", "#eadaba", "#d7bd96", "#a07e56", "#825c43", "#604134", "#3a312a"], category: "states", density: 1080, temp: 37, tempHigh: 150, stateHigh: "cooked_meat", tempLow: -30, stateLow: "frozen_meat", burn: 10, burnTime: 250, burnInto: "cooked_meat", breakInto: "blood", conduct: 0.05,
  tick: humanHead, noVariance: true });
def("bird", { color: "#997457", behavior: "FLY", category: "life", density: 400, speed: 0.7, tempHigh: 120, stateHigh: "cooked_meat", tempLow: -18, stateLow: "frozen_meat", breakInto: ["feather", "blood"], burn: 20, burnTime: 100, burnInto: "cooked_meat",
  reactions: { fly: { elem2: null, chance: 0.3 }, bee: { elem2: null, chance: 0.1 }, firefly: { elem2: null, chance: 0.3 }, seeds: { elem2: null, chance: 0.3 }, worm: { elem2: null, chance: 0.3 }, ant: { elem2: null, chance: 0.3 }, petal: { elem2: null, chance: 0.05 } } });
def("rat", { color: ["#a698a9", "#8c7d82", "#ccc3cf"], behavior: "CRAWL", category: "life", density: 1450, speed: 0.4, tempHigh: 120, stateHigh: "cooked_meat", tempLow: -18, stateLow: "frozen_meat", breakInto: "blood", burn: 20, burnTime: 100, burnInto: "cooked_meat",
  tick(p) { if (rand() < 0.0005) emit(p, "plague"); },
  reactions: { cheese: { elem2: null, chance: 0.2 }, bread: { elem2: null, chance: 0.2 }, meat: { elem2: null, chance: 0.1 }, sugar: { elem2: null, chance: 0.1 }, corn: { elem2: null, chance: 0.1 }, rotten_meat: { elem2: null, chance: 0.2 }, grape: { elem2: null, chance: 0.1 } } });
def("frog", { color: "#607300", behavior: "CRAWL", category: "life", density: 1450, speed: 0.15, tempHigh: 100, stateHigh: "cooked_meat", tempLow: -18, stateLow: "frozen_meat", breakInto: "slime",
  tick(p) { if (rand() < 0.02 && pixelAt(p.x, p.y + 1) !== null) { for (let i = 0; i < 4; i++) if (!tryWalk(p, p.x + (p.dir || 1), p.y - 1)) break; } },
  reactions: { fly: { elem2: null, chance: 0.5 }, firefly: { elem2: null, chance: 0.5 }, ant: { elem2: null, chance: 0.3 }, bee: { elem2: null, chance: 0.3 }, worm: { elem2: null, chance: 0.2 } } });
def("fish", { placeChance: 0.065, color: ["#ffa83f", "#fff179", "#ff5985"], behavior: "SWIM", category: "life", density: 1080, speed: 0.5, dryInto: "meat", tempHigh: 120, stateHigh: "cooked_meat", tempLow: -20, stateLow: "frozen_meat", breakInto: "blood",
  reactions: { algae: { elem2: null, chance: 0.2 }, worm: { elem2: null, chance: 0.3 }, fly: { elem2: null, chance: 0.3 }, cell: { elem2: null, chance: 0.2 }, dirty_water: { elem1: "rotten_meat", chance: 0.0005 } } });
def("slug", { color: ["#997e12", "#403314", "#124a44"], behavior: "CRAWL", category: "life", density: 1450, speed: 0.04, climb: true, tempHigh: 90, stateHigh: "slime", tempLow: 5, stateLow: "slime", breakInto: "slime",
  reactions: { salt: { elem1: "slime", chance: 0.2 }, plant: { elem2: null, chance: 0.01 }, lettuce: { elem2: null, chance: 0.05 } } });
def("snail", { color: ["#5c3104", "#7a4a1f", "#3d2a14"], behavior: "CRAWL", category: "life", density: 1500, speed: 0.04, climb: true, tempHigh: 90, stateHigh: "slime", breakInto: ["slime", "limestone"],
  reactions: { salt: { elem1: "limestone", chance: 0.1 }, plant: { elem2: null, chance: 0.01 } } });
def("bone", { color: "#d9d9d9", behavior: "SUPPORT", category: "life", density: 1900, hardness: 0.5, tempHigh: 760, stateHigh: "quicklime", breakInto: ["quicklime", "dust"] });
def("sapling", { placeChance: 0.07, color: "#3e9c3e", behavior: "STURDY", category: "life", density: 1500, tempHigh: 100, stateHigh: "dead_plant", burn: 50, burnTime: 20,
  tick: seedTick, desc: "Grows into a tree on soil." });
def("tree_branch", { color: ["#a0522d", "#8b4513"], behavior: "WALL", category: "states", density: 1500, tempHigh: 400, stateHigh: "fire", burn: 3, burnTime: 300, burnInto: ["charcoal", "ash"], breakInto: "sawdust", tick: p => growTree(p, "leaves") });
def("leaves", { color: ["#00bf00", "#009900", "#00a600"], behavior: "WALL", density: 500, tempHigh: 100, stateHigh: "dead_plant", tempLow: -2, stateLow: "frozen_plant", burn: 30, burnTime: 30, burnInto: "dead_plant", breakInto: "dead_plant" });
def("pinecone", { color: ["#5c3e33", "#472f27", "#31211b"], behavior: "POWDER", category: "life", density: 500, burn: 20, burnTime: 100, burnInto: "ash",
  tick(p) { if (onSoil(p) && rand() < 0.008) { changePixel(p, "pine_trunk", false); p.g = randInt(16, 28); } } });
def("pine_trunk", { color: "#4a2f1e", behavior: "WALL", density: 1500, tempHigh: 400, stateHigh: "fire", burn: 3, burnTime: 300, burnInto: ["charcoal", "ash"], breakInto: "sawdust",
  tick(p) {
    if (!p.g || rand() > 0.12) return;
    if (isEmpty(p.x, p.y - 1)) createPixel("pine_trunk", p.x, p.y - 1, { g: p.g - 1 });
    const w = Math.min(5, Math.floor((p.g % 6) * 0.8));
    if (p.g < 22) for (let dx = -w; dx <= w; dx++) if (dx) createPixel("pine_needles", p.x + dx, p.y);
    p.g = 0;
  } });
def("pine_needles", { color: ["#0e5c2b", "#0b4a22", "#126b32"], behavior: "WALL", density: 500, tempHigh: 100, stateHigh: "dead_plant", burn: 40, burnTime: 30, burnInto: "dead_plant" });
def("cactus", { color: ["#248c00", "#1e7900", "#277d00"], behavior: "WALL", category: "life", density: 1000, tempHigh: 250, stateHigh: "dead_plant", burn: 10, burnTime: 100, burnInto: "dead_plant", breakInto: "juice",
  onCreate(p) { if (p.g === undefined) p.g = randInt(4, 9); },
  tick(p) {
    if (!p.g || rand() > 0.03) return;
    const below = elemAt(p.x, p.y + 1);
    if (below === null && p.g > 3) { BEHAVIORS.STURDY(p); return; }
    if (isEmpty(p.x, p.y - 1)) createPixel("cactus", p.x, p.y - 1, { g: p.g - 1 });
    if (p.g === 4 && rand() < 0.6) { const s = pick([-1, 1]); if (isEmpty(p.x + s, p.y)) createPixel("cactus", p.x + s, p.y, { g: 0 }); if (isEmpty(p.x + s, p.y - 1)) createPixel("cactus", p.x + s, p.y - 1, { g: 0 }); }
    p.g = 0;
  } });
def("kelp", { color: ["#0c540c", "#127a2f", "#13692a"], behavior: "WALL", category: "life", density: 1000, tempHigh: 100, stateHigh: "dead_plant", burn: 5,
  tick(p) {
    if (p.g === undefined) p.g = randInt(5, 18);
    if (elemAt(p.x, p.y + 1) === null) { BEHAVIORS.POWDER(p); return; }
    const up = pixelAt(p.x, p.y - 1);
    if (p.g > 0 && up && (up.element === "water" || up.element === "salt_water") && rand() < 0.03) { changePixel(up, "kelp"); up.g = p.g - 1; p.g = 0; }
  } });
def("coral", { color: ["#ff7f50", "#ff6f91", "#ffbe4f", "#c86bff"], behavior: "WALL", category: "life", density: 1500, tempHigh: 40, stateHigh: "dead_coral", tempLow: -2, stateLow: "dead_coral",
  tick(p) { if (rand() < 0.003) { const [dx, dy] = pick([[0, -1], [1, -1], [-1, -1], [1, 0], [-1, 0]]); const n = pixelAt(p.x + dx, p.y + dy); if (n && (n.element === "salt_water" || n.element === "water")) { changePixel(n, "coral"); n.c = p.c.slice(); } } } });
def("dead_coral", { color: "#dacfc4", behavior: "WALL", density: 1500, hardness: 0.3, breakInto: "limestone" });
function sprout(p) {
  const tree = p.element === "sapling";
  const length = tree ? randInt(14, 24) : p.element === "flower_seed" ? randInt(3, 7) : randInt(5, 12);
  changePixel(p, tree ? "tree_branch" : "plant", false);
  p.g = length;
}
function seedTick(p) {
  if (!onSoil(p)) return;
  const drop = neighbors4(p).find(q => q.element === "water");
  if (drop) removePixel(drop);
  if (drop || rand() < (p.element === "sapling" ? 0.018 : 0.04)) sprout(p);
}
def("seeds", { placeChance: 0.2, color: ["#359100", "#74b332", "#b9d461", "#dede7a"], behavior: "POWDER", category: "life", density: 1400, tempHigh: 400, stateHigh: "fire", burn: 50, burnTime: 20,
  tick: seedTick, desc: "Plant them in dirt." });
def("flower_seed", { placeChance: 0.2, color: "#0e990e", behavior: "POWDER", category: "life", density: 1400, tempHigh: 400, stateHigh: "fire", burn: 50, burnTime: 20,
  tick: seedTick });
def("petal", { color: ["#ff5b8a", "#ffd23f", "#b48cff"], behavior: "WALL", category: "states", density: 900, tempHigh: 100, stateHigh: "dead_plant", burn: 50, burnTime: 20, breakInto: "dead_plant",
  tick(p) { if (elemAt(p.x, p.y + 1) === null && !neighbors4(p).some(n => n.element === "plant" || n.element === "petal")) BEHAVIORS.POWDER(p); if (rand() < 0.00005) emit(p, "pollen"); } });
def("pollen", { color: "#ffffa8", behavior: "POWDER", category: "life", density: 100, tempHigh: 400, stateHigh: "fire", burn: 50, burnTime: 20,
  tick(p) { if (rand() < 0.4) BEHAVIORS.GAS(p, { rise: 0 }); if (p.del) return; if (onSoil(p) && rand() < 0.003) changePixel(p, "flower_seed"); } });
def("vine", { color: "#005900", behavior: "WALL", category: "life", density: 1050, tempHigh: 100, stateHigh: "dead_plant", burn: 35, burnTime: 40, burnInto: "dead_plant",
  tick(p) {
    if (p.g === undefined) p.g = randInt(10, 30);
    if (p.g <= 0 || rand() > 0.03) return;
    const opts = [[0, 1], [1, 1], [-1, 1], [1, 0], [-1, 0], [0, -1]].filter(([dx, dy]) => isEmpty(p.x + dx, p.y + dy) && neighbors4({ x: p.x + dx, y: p.y + dy }).some(n => E(n).state === "solid" && n !== p));
    const d = opts.length ? pick(opts) : (isEmpty(p.x, p.y + 1) ? [0, 1] : null);
    if (d) createPixel("vine", p.x + d[0], p.y + d[1], { g: p.g - 1 });
    p.g = 0;
  } });
def("bamboo_plant", { color: ["#d1e388", "#a5c94c"], behavior: "STURDY", category: "life", density: 1500, burn: 20,
  tick(p) { if (onSoil(p) && rand() < 0.02) { changePixel(p, "bamboo", false); p.g = randInt(12, 30); } } });
def("mushroom_spore", { color: ["#d1d1d1", "#a3a3a3"], behavior: "POWDER", category: "life", density: 120, tempHigh: 225, stateHigh: "fire", burn: 10,
  tick(p) { if (rand() < 0.3) BEHAVIORS.GAS(p, { rise: -0.2 }); if (p.del) return; const b = elemAt(p.x, p.y + 1); if ((SOILS.has(b) || b === "wood") && rand() < 0.01) { changePixel(p, "mushroom_stalk", false); p.g = randInt(2, 6); if (b === "dirt") changePixel(pixelAt(p.x, p.y + 1), "mycelium"); } } });
def("mushroom_stalk", { color: "#d1d1d1", behavior: "WALL", density: 90, tempHigh: 225, stateHigh: "fire", burn: 10, burnTime: 60, burnInto: "ash",
  tick(p) {
    if (!p.g || rand() > 0.05) return;
    if (p.g === 1) { const col = pick(["#c73b3b", "#9e6b3f", "#d9c27a"]); for (const [dx, dy] of [[0, -1], [-1, -1], [1, -1], [-2, 0], [2, 0], [-1, -2], [0, -2], [1, -2]]) { const c = createPixel("mushroom_cap", p.x + dx, p.y + dy); if (c) c.c = parseColor(col); } }
    else if (isEmpty(p.x, p.y - 1)) createPixel("mushroom_stalk", p.x, p.y - 1, { g: p.g - 1 });
    p.g = 0;
  } });
def("mushroom_cap", { color: "#c73b3b", behavior: "WALL", density: 90, tempHigh: 225, stateHigh: "fire", burn: 10, tick(p) { if (rand() < 0.0003) emit(p, "mushroom_spore"); } });
def("lichen", { color: ["#b6d6c3", "#769482"], behavior: "WALL", category: "life", density: 1.5, burn: 10, burnTime: 20,
  tick(p) { if (rand() < 0.002) { const [dx, dy] = pick(ADJ8); const n = pixelAt(p.x + dx, p.y + dy); if (!n && neighbors4({ x: p.x + dx, y: p.y + dy }).some(q => ["rock", "rock_wall", "basalt", "wood", "tree_branch"].includes(q.element))) createPixel("lichen", p.x + dx, p.y + dy); } } });
def("primordial_soup", { color: ["#501f24", "#6b3b2b", "#38211e"], behavior: "LIQUID", category: "life", density: 1010, tempHigh: 100, stateHigh: "steam",
  tick(p) { if ((p.charge || rand() < 0.00005) && rand() < 0.2) changePixel(p, pick(["cell", "cell", "algae", "worm", "fish", "plant"])); }, conduct: 0.5, desc: "Shock it and life may emerge." });

// ============================================================
//  POWDERS
// ============================================================
def("dust", { color: "#666666", behavior: "POWDER", category: "powders", density: 1490, tempHigh: 425, stateHigh: "fire", burn: 10, burnTime: 1, tick(p) { if (rand() < 0.3) BEHAVIORS.GAS(p, { rise: -0.4 }); } });
def("ash", { color: ["#8c8c8c", "#9c9c9c", "#7a7a7a"], behavior: "POWDER", category: "powders", density: 700, tempHigh: 2000, stateHigh: "molten_glass", reactions: { water: { elem1: "dirty_water", elem2: null } } });
def("charcoal", { color: "#2b2b2b", behavior: "POWDER", category: "powders", density: 208, burn: 25, burnTime: 1000, burnInto: ["fire", "ash", "smoke"], burnTemp: 900, hardness: 0.1, breakInto: "ash", tempHigh: 700, stateHigh: "fire" });
def("tinder", { color: ["#917256", "#6e5b4a"], behavior: "STURDY", category: "powders", density: 50, burn: 100, burnTime: 30, burnInto: "ash", tempHigh: 200, stateHigh: "fire" });
def("sawdust", { color: ["#dec150", "#c7b153"], behavior: "POWDER", category: "powders", density: 393, burn: 40, burnTime: 150, burnInto: ["ash", "fire"], tempHigh: 400, stateHigh: "fire" });
def("wax", { color: "#fff3d6", behavior: "STURDY", category: "powders", density: 900, tempHigh: 57, stateHigh: "molten_wax", burn: 5, burnTime: 500 });
def("molten_wax", { color: "#ffe8b0", behavior: "LIQUID", viscosity: 0.6, density: 850, temp: 70, tempLow: 54, stateLow: "wax", burn: 25, burnTime: 25, tempHigh: 370, stateHigh: "fire" });
def("incense", { color: "#361f19", behavior: "STURDY", category: "powders", density: 686, burn: 10, burnTime: 2000, burnInto: "ash", tempHigh: 260, stateHigh: "fire", fireElement: "fragrance" });
def("sodium", { color: ["#c7c7c7", "#a1a1a1"], behavior: "POWDER", category: "powders", density: 968, conduct: 0.85, tempHigh: 98, stateHigh: "molten_sodium",
  reactions: { water: { elem1: "explosion", elem2: "hydrogen", chance: 0.2 }, salt_water: { elem1: "explosion", chance: 0.2 }, chlorine: { elem1: "salt", elem2: null } }, explosionRadius: 3, noChain: true });
def("calcium", { color: "#f0f0f0", behavior: "POWDER", category: "powders", density: 1550, conduct: 0.4, tempHigh: 842, reactions: { water: { elem1: "hydrogen", elem2: "slaked_lime", chance: 0.05 } } });
def("potassium", { color: "#d9d9cc", behavior: "POWDER", category: "powders", density: 890, conduct: 0.6, tempHigh: 63.5, fireColor: "#c87fff",
  reactions: { water: { elem1: "explosion", elem2: "hydrogen", chance: 0.4 }, salt_water: { elem1: "explosion", chance: 0.4 } }, explosionRadius: 4, noChain: true });
def("magnesium", { color: "#bebebe", behavior: "POWDER", category: "powders", density: 1738, conduct: 0.3, tempHigh: 650, stateHigh: "fire", burn: 80, burnTime: 200, burnTemp: 2500, burnInto: "ash", fireColor: ["#ffffff", "#f0f0ff"] });
def("lye", { color: "#f7f7f7", behavior: "POWDER", category: "powders", density: 2130, tempHigh: 323, reactions: { water: { elem1: null, elem2: "soap", chance: 0.01 }, oil: { elem1: "soap", elem2: "soap", chance: 0.05 } } });
def("thermite", { color: ["#5c4a49", "#6e5a58", "#3d302f"], behavior: "POWDER", category: "powders", density: 4100, conduct: 0.2, burn: 100, burnTime: 120, burnTemp: 2800, burnInto: ["molten_iron", "slag"], tempHigh: 600, stateHigh: "fire", fireColor: ["#ffffff", "#ffe8b0"], desc: "Burns extremely hot." });
def("slag", { color: ["#4a4a4a", "#6e6e64", "#55554f"], behavior: "POWDER", category: "powders", density: 2400, tempHigh: 1380 });
def("sulfur", { color: "#e1e800", behavior: "POWDER", category: "powders", density: 2070, burn: 25, burnTime: 150, burnInto: "smoke", fireColor: ["#4d6bff", "#2f53ff"], tempHigh: 115, stateHigh: "molten_sulfur" });
def("molten_sulfur", { color: "#e88d00", behavior: "LIQUID", density: 1800, temp: 150, tempLow: 110, stateLow: "sulfur", burn: 40, fireColor: ["#4d6bff"], glow: true });
def("uranium", { color: ["#599e61", "#364d3c", "#494d4a", "#6c8a42"], behavior: "POWDER", category: "powders", density: 19100, conduct: 0.235, hardness: 0.6, tempHigh: 1132,
  tick(p) { if (rand() < 0.01) emit(p, "radiation"); p.temp += 0.01; }, reactions: { neutron: { elem1: "explosion", elem2: ["neutron", "neutron"], chance: 0.15 } }, explosionRadius: 5, explosionFire: "plasma", desc: "Radioactive. Emits radiation." });
def("diamond", { color: ["#03fcec", "#03c6fc", "#b8fff9"], behavior: "POWDER", category: "powders", density: 3515, hardness: 0.99, tempHigh: 3550, stateHigh: "carbon_dioxide", transparent: true, acidproof: true });
def("gold_coin", { color: ["#fff0b5", "#986a1a", "#f0bb62"], behavior: "POWDER", category: "powders", density: 19300, conduct: 0.78, hardness: 0.25, tempHigh: 1064, stateHigh: "molten_gold" });
def("rust", { color: ["#ae551c", "#bc6e39", "#925f49"], behavior: "SUPPORT", category: "powders", density: 5250, tempHigh: 1538, stateHigh: "molten_iron", hardness: 0.1, conduct: 0.1 });
def("metal_scrap", { color: ["#b0afb4", "#8c8f98", "#cbcdcd"], behavior: "POWDER", category: "powders", density: 2720, conduct: 0.7, tempHigh: 1538, stateHigh: "molten_iron", hardness: 0.6 });
def("glass_shard", { color: ["#5e807d", "#679e99", "#596b6e"], behavior: "POWDER", category: "powders", density: 2500, tempHigh: 1500, stateHigh: "molten_glass", transparent: true, acidproof: true });
def("feather", { color: ["#ffffff", "#e3e3e3"], behavior: "POWDER", category: "powders", density: 500, burn: 50, burnTime: 20, burnInto: "smoke", tick(p) { if (rand() < 0.6) BEHAVIORS.GAS(p, { rise: -0.4 }); } });
def("confetti", { color: ["#dc2c37", "#edce66", "#0dbf62", "#0679ea", "#7144b2", "#d92097"], behavior: "POWDER", category: "powders", density: 1201, burn: 50, burnTime: 15, burnInto: "ash", tick(p) { if (rand() < 0.5) BEHAVIORS.GAS(p, { rise: -0.5 }); } });
def("glitter", { color: ["#ff2e9e", "#ffd92e", "#2eecff", "#c38cff"], behavior: "POWDER", category: "powders", density: 1450, tempHigh: 100, stateHigh: "plastic",
  render(p) { return rand() < 0.1 ? [255, 255, 255] : p.c; } });
def("bead", { color: ["#ff5e5e", "#5effa4", "#5e83ff", "#ffe35e"], behavior: "POWDER", category: "powders", density: 1052, tempHigh: 185, stateHigh: "molten_plastic", noVariance: true });
def("color_sand", { color: ["#ff4d4d", "#ffa64d", "#ffff4d", "#4dff4d", "#4dffff", "#4d4dff", "#ff4dff"], behavior: "POWDER", category: "powders", density: 1602, tempHigh: 1700, stateHigh: "molten_glass" });
def("borax", { color: "#ffffff", behavior: "POWDER", category: "powders", density: 1730, tempHigh: 743, reactions: { glue: { elem2: "slime", elem1: null, chance: 0.1 } } });
def("salt", { color: ["#f2f2f2", "#e0e0e0"], behavior: "POWDER", category: "food", density: 2160, tempHigh: 801,
  reactions: { ice: { elem1: "salt_water", elem2: "salt_water", chance: 0.05 }, snow: { elem1: "salt_water", elem2: "salt_water", chance: 0.1 }, meat: { elem2: "cured_meat", elem1: null, chance: 0.05 } } });
def("sugar", { color: "#ffffff", behavior: "POWDER", category: "food", density: 1590, tempHigh: 186, stateHigh: "caramel" });

// ============================================================
//  SOLIDS
// ============================================================
def("wall", { color: "#808080", behavior: "WALL", category: "solids", hardness: 1, noVariance: true, insulate: false, desc: "An indestructible wall." });
def("canvas_edge", { color: "#8fadb8", behavior: "WALL", hidden: true, insulate: true, noVariance: true,
  hardness: .3, breakInto: null, desc: "Erase or smash this edge to let material escape." });
def("wood", { color: "#a0522d", behavior: "WALL", category: "solids", density: 600, heatConduct: 0.15, tempHigh: 400, stateHigh: "fire", burn: 5, burnTime: 300, burnInto: ["charcoal", "charcoal", "ash", "fire"], hardness: 0.15, breakInto: "sawdust",
  tick: p => growTree(p, "leaves"), desc: "Burns into charcoal." });
def("glass", { color: ["#5e807d", "#679e99"], behavior: "WALL", category: "solids", density: 2500, tempHigh: 1500, stateHigh: "molten_glass", breakInto: "glass_shard", hardness: 0.2, transparent: true, acidproof: true, noVariance: true });
def("molten_glass", { color: ["#ff8f2e", "#ffad5c"], behavior: "LIQUID", viscosity: 0.9, density: 2400, temp: 1600, tempLow: 1400, stateLow: "glass", glow: true });
def("stained_glass", { color: ["#c22000", "#d68c00", "#d0d000", "#00a000", "#0048e8", "#a000d6"], behavior: "WALL", category: "solids", density: 2500, tempHigh: 1500, stateHigh: "molten_glass", breakInto: "glass_shard", hardness: 0.2, transparent: true, acidproof: true });
def("brick", { color: ["#cb4141", "#ab3d3d", "#b54a39"], behavior: "WALL", category: "solids", density: 1650, tempHigh: 1540, stateHigh: "molten_dirt", hardness: 0.5, breakInto: ["dust", "baked_clay"],
  onCreate(p) { if (p.y % 4 === 0 || (((p.x + (Math.floor(p.y / 4) % 2) * 4) % 8) === 0)) p.c = [200, 190, 180]; } });
def("ruins", { color: ["#5c5c5c", "#828282", "#9c9c9c"], behavior: "WALL", category: "solids", density: 2000, hardness: 0.3, breakInto: ["rock", "dust"], tempHigh: 1500, stateHigh: "magma" });
def("adobe", { color: "#c2875b", behavior: "WALL", category: "solids", density: 1900, hardness: 0.3, breakInto: "dirt", tempHigh: 1200, stateHigh: "molten_dirt" });
def("straw", { color: ["#e9d391", "#a3835e"], behavior: "WALL", category: "solids", density: 70, burn: 60, burnTime: 40, burnInto: "ash", tempHigh: 250, stateHigh: "fire", breakInto: "dead_plant" });
def("porcelain", { color: "#e1e4dd", behavior: "WALL", category: "solids", density: 2403, hardness: 0.3, breakInto: "porcelain_shard", tempHigh: 1700, acidproof: true });
def("porcelain_shard", { color: ["#e1e4dd", "#d1d4cd"], behavior: "POWDER", density: 2403, tempHigh: 1700, stateHigh: "molten_porcelain" });
def("paper", { color: "#f0f0f0", behavior: "WALL", category: "solids", density: 1201, burn: 70, burnTime: 20, burnInto: "ash", tempHigh: 248, stateHigh: "fire", reactions: { water: { elem1: "wet_paper", chance: 0.1 } } });
def("wet_paper", { color: "#d6d6d6", behavior: "STURDY", density: 1300, tempHigh: 100, stateHigh: "paper" });
def("plastic", { color: "#c5dede", behavior: "WALL", category: "solids", density: 1052, tempHigh: 250, stateHigh: "molten_plastic", burn: 10, burnTime: 200, burnInto: ["dioxin", "smoke"], acidproof: true });
def("molten_plastic", { color: "#a4b3b3", behavior: "LIQUID", viscosity: 0.7, density: 1000, temp: 270, tempLow: 240, stateLow: "plastic", burn: 15, burnInto: ["dioxin", "smoke"] });
def("cloth", { color: ["#ffffff", "#e0e0e0"], behavior: "WALL", category: "solids", density: 1000, burn: 30, burnTime: 100, burnInto: "ash", tempHigh: 412, stateHigh: "fire" });
def("insulation", { color: "#b8aea5", behavior: "WALL", category: "solids", density: 50, insulate: true, desc: "Blocks heat." });
def("sponge", { color: "#ffd96b", behavior: "WALL", category: "solids", density: 65, burn: 30, burnTime: 40, tempHigh: 200, stateHigh: "fire",
  tick(p) {
    const n = pixelAt(p.x + randInt(-1, 1), p.y + randInt(-1, 1));
    if (n && E(n).state === "liquid" && !E(n).glow && (p.soak || 0) < 6 && rand() < 0.3) { removePixel(n); p.soak = (p.soak || 0) + 1; p.c = mix(pickColor(E(p)), [120, 100, 40], p.soak / 8); }
    if (p.soak && isEmpty(p.x, p.y + 1) && rand() < 0.01 && p.temp > 60) { createPixel("steam", p.x, p.y + 1); p.soak--; }
  } });
def("bamboo", { color: ["#7cc00c", "#77a012"], behavior: "WALL", category: "solids", density: 686, burn: 10, burnTime: 200, burnInto: ["charcoal", "ash"], tempHigh: 380, stateHigh: "fire", breakInto: "sawdust",
  tick(p) { if (p.g && rand() < 0.15) { if (isEmpty(p.x, p.y - 1)) createPixel("bamboo", p.x, p.y - 1, { g: p.g - 1 }); p.g = 0; } } });
const METALS = [
  // name, color, density, melt, conduct, hardness
  ["iron", ["#cbcdcd", "#bdbdbd"], 7860, 1538, 0.47, 0.5],
  ["copper", ["#a95232", "#be4322", "#c76035"], 8960, 1085, 0.95, 0.3],
  ["gold", ["#ffe680", "#e6c34d", "#fff2b0"], 19300, 1064, 0.81, 0.25],
  ["steel", ["#71797e", "#838b90"], 7850, 1455, 0.42, 0.8],
  ["zinc", ["#cbd4d9", "#b8c3c9"], 7068, 419, 0.53, 0.3],
  ["silver", ["#d7dce0", "#c0c5c9"], 10497, 961, 0.99, 0.3],
  ["tin", ["#9e9d98", "#aaa9a3"], 7260, 231, 0.45, 0.2],
  ["lead", ["#6c6c6a", "#838381"], 11343, 327, 0.41, 0.2],
  ["nickel", ["#727472", "#888a88"], 8900, 1455, 0.52, 0.45],
  ["aluminum", ["#d1c6be", "#b5ada4"], 2710, 660, 0.73, 0.3],
  ["tungsten", ["#d4d3cd", "#bcbbb6"], 19300, 3422, 0.65, 0.9],
];
for (const [n, c, d, m, cond, hard] of METALS) def(n, { color: c, behavior: "WALL", category: "solids", density: d, tempHigh: m, conduct: cond, hardness: hard, reflect: true, breakInto: "metal_scrap", desc: "A conductive metal. Melts at " + m + "°C." });
elements.iron.reactions = { water: { elem1: "rust", chance: 0.0005 }, salt_water: { elem1: "rust", chance: 0.003 }, oxygen: { elem1: "rust", chance: 0.0005 } };
elements.copper.reactions = { water: { color1: "#3a9e7a", chance: 0.0003 } };
def("gallium", { color: ["#b3b3b3", "#c5c5c5"], behavior: "WALL", category: "solids", density: 5904, tempHigh: 29.8, conduct: 0.7, reactions: { aluminum: { elem2: "molten_aluminum", chance: 0.01 } } });
def("dry_ice", { color: "#e6e6e6", behavior: "WALL", category: "solids", density: 1562, temp: -80, tempHigh: -78, stateHigh: "carbon_dioxide", breakInto: "carbon_dioxide",
  tick(p) { if (rand() < 0.003) emit(p, "carbon_dioxide"); } });

// ============================================================
//  ENERGY  (behaviour follows the original game's code)
// ============================================================
// Brushing these over existing pixels heats/cools them toward the element's own temperature.
const towardTemp = name => p => {
  const t = elements[name].temp, e = E(p);
  if (e.insulate || (t > 0 ? p.temp >= t : p.temp <= t)) return;
  p.temp += t / (e.extinguish ? 240 : 60);
  tempCheck(p);
};
def("fire", { color: ["#ff6b21", "#ffa600", "#ff4000"], behavior: "GAS", category: "energy", state: "gas", density: 0.1, temp: 600, burning: true, isFire: true, burnTime: 25, burnInto: "smoke",
  tempLow: 100, stateLow: "smoke", tempHigh: 7000, stateHigh: "plasma", render: flameRender, glow: true, canPlace: true, toolFn: towardTemp("fire"), desc: "Burns things. Brush it over pixels to heat them.",
  tick(p) { // newer flames swallow older ones they bump into
    for (const n of neighbors4(p)) if (n.element === "fire" && p.start < n.start && rand() < 0.1) { removePixel(p); return; }
    if (!settings.burning && tick - p.start > 70 && rand() < 0.1) changePixel(p, "smoke");
  } });
def("plasma", { color: ["#8800ff", "#b184d9", "#8800ff"], behavior: "GAS", category: "energy", density: 1, temp: 7065, tempLow: 5000, stateLow: "fire", conduct: 1, glow: true,
  canPlace: true, toolFn: towardTemp("plasma"), tick: fade(0.05), desc: "Extremely hot gas." });
def("cold_fire", { color: ["#21cbff", "#006aff", "#00ffff"], behavior: "GAS", category: "energy", density: 0.1, temp: -200, tempHigh: 0, stateHigh: "smoke", glow: true, render: flameRender,
  canPlace: true, toolFn: towardTemp("cold_fire"),
  reactions: { fire: { elem1: "smoke", elem2: "smoke" }, plasma: { elem1: "light", elem2: "light" }, smoke: { elem2: null, chance: 0.1 } },
  tick(p) { if (rand() < 0.08) changePixel(p, "smoke"); } });

// Light: moves one step on each axis per tick and bounces off anything it can't enter,
// warming it by 1°. Glass, water, ice and a few others tint it; otherwise it takes the
// color of what it hit.
const RAINBOW = ["#ff0000", "#ff8800", "#ffff00", "#00ff00", "#00ffff", "#0000ff", "#ff00ff"];
const DIM_RAINBOW = ["#9f6060", "#9f8260", "#9f9f60", "#609f60", "#609f9f", "#60609f", "#9f609f"];
function startDirection(p) {
  if (p.dx !== undefined) return;
  p.dx = rand() < 0.5 ? 1 : rand() < 0.5 ? 0 : -1;
  p.dy = rand() < 0.5 ? 1 : rand() < 0.5 ? 0 : -1;
  if (!p.dx && !p.dy) { if (rand() < 0.5) p.dx = rand() < 0.5 ? 1 : -1; else p.dy = rand() < 0.5 ? 1 : -1; }
}
// moves of laser, neutron and proton: straight lines that reverse on contact
function bouncy(p) {
  startDirection(p);
  if (!p.del && p.dx && !tryMove(p, p.x + p.dx, p.y)) p.dx = -p.dx;
  if (!p.del && p.dy && !tryMove(p, p.x, p.y + p.dy)) p.dy = -p.dy;
}
def("light", { color: "#fffdcf", category: "energy", state: "gas", density: 0.00001, temp: 35, glow: true, insulate: true, ignoreAir: true, movable: true,
  reactions: {
    glass: { color1: RAINBOW }, glass_shard: { color1: RAINBOW }, stained_glass: { color1: RAINBOW }, steam: { color1: RAINBOW }, rain_cloud: { color1: RAINBOW }, cloud: { color1: RAINBOW }, rainbow: { color1: RAINBOW },
    rad_glass: { color1: DIM_RAINBOW }, rad_shard: { color1: DIM_RAINBOW }, smog: { color1: DIM_RAINBOW },
    ice: { color1: "#c2fff9" }, seltzer: { color1: "#c2fff9" }, water: { color1: "#a1bac9" }, salt_water: { color1: "#a1bac9" }, sugar_water: { color1: "#a1bac9" }, dirty_water: { color1: "#a1c9a8" },
    diamond: { color1: ["#c2c5ff", "#c2d9ff"] }, static: { color1: ["#ffffff", "#bdbdbd", "#808080", "#424242", "#1c1c1c"] }, pipe: {}, wall: {},
  },
  tick(p) {
    if (rand() < 0.02) { removePixel(p); return; }
    startDirection(p);
    const hit = (x, y) => {
      const t = pixelAt(x, y);
      if (!t) return;
      if (!E(t).insulate) { t.temp += 1; tempCheck(t); }
      if (!elements.light.reactions[t.element] && !t.del) p.c = t.c.slice();
    };
    if (p.dx && !tryMove(p, p.x + p.dx, p.y)) { hit(p.x + p.dx, p.y); p.dx = -p.dx; }
    if (!p.del && p.dy && !tryMove(p, p.x, p.y + p.dy)) { hit(p.x, p.y + p.dy); p.dy = -p.dy; }
  }, desc: "Bounces off everything. Glass splits it into colors." });
def("laser", { color: "#ff0000", category: "energy", state: "gas", density: 0.00001, temp: 35, glow: true, ignoreAir: true, movable: true, breakInto: "light",
  tick(p) { bouncy(p); if (!p.del && rand() < 0.0025) removePixel(p); }, desc: "A beam of light that bounces around." });
def("neutron", { color: "#a6ffff", category: "energy", state: "gas", density: 0.00003, temp: 35, glow: true, ignoreAir: true, movable: true,
  reactions: { uranium: { temp2: 100 }, plant: { elem2: "wood", chance: 0.05 }, gunpowder: { elem2: "dust", chance: 0.05 }, yeast: { elem2: "bread", chance: 0.05 },
    silver: { elem1: ["radiation", null, null], chance: 0.25 }, glass: { elem1: null, elem2: "rad_glass" }, glass_shard: { elem1: null, elem2: "rad_shard" },
    cloud: { elem1: null, elem2: "rad_cloud" }, rain_cloud: { elem1: null, elem2: "rad_cloud" } },
  tick(p) {
    bouncy(p);
    if (p.del) return;
    if (rand() < 0.0025) { changePixel(p, "proton"); return; }
    if (rand() < 0.0025) removePixel(p);
  } });
def("proton", { color: "#ffa6a6", category: "energy", state: "gas", density: 0.00002, temp: 40, glow: true, ignoreAir: true, movable: true, conduct: 1,
  reactions: { electric: { elem1: null, elem2: "hydrogen", temp2: 200 },
    nitrogen: { elem1: "flash", elem2: "flash", color1: "#5a9fdb", color2: "#5a9fdb", chance: 0.05, y: [10, 20] },
    oxygen: { elem1: "flash", elem2: "flash", color1: "#5adb63", color2: "#5adb63", chance: 0.05, y: [10, 20] },
    ozone: { elem1: "flash", elem2: "flash", color1: "#5adb63", color2: "#5adb63", chance: 0.05, y: [10, 20] } },
  tick(p) {
    if (p.charge) { changePixel(p, "hydrogen"); return; }
    bouncy(p);
    if (!p.del && rand() < 0.005) removePixel(p);
  } });
// Radiation drifts mostly sideways, warms what it brushes past and fades 3% per tick.
def("radiation", { color: ["#00ff00", "#6fff00"], category: "energy", state: "gas", density: 1.5, glow: true, movable: true,
  tick(p) {
    const spots = [];
    for (const [dx, dy, ch] of [[0, -1, 0.005], [-1, 0, 0.07], [1, 0, 0.07], [0, 1, 0.01]]) {
      if (rand() >= ch) continue;
      const t = pixelAt(p.x + dx, p.y + dy);
      if (t && t.element !== "radiation" && !E(t).insulate) { t.temp += 1; tempCheck(t); }
      spots.push([dx, dy]);
    }
    if (rand() < 0.03) { removePixel(p); return; }
    for (const [dx, dy] of shuffle(spots)) if (tryMove(p, p.x + dx, p.y + dy)) break;
  },
  reactions: Object.assign({
    plant: { elem2: "dead_plant", chance: 0.4 }, frozen_plant: { elem2: "dead_plant", chance: 0.4 }, herb: { elem2: "dead_plant", chance: 0.4 },
    cactus: { elem2: ["dead_plant", "plant", "cactus"], chance: 0.4 }, grass: { elem2: ["dead_plant", "straw", "lettuce", "herb", "rice", "bamboo"], chance: 0.4 },
    algae: { elem2: ["mushroom_spore", "lichen", "yeast", "kelp"], chance: 0.4 }, kelp: { elem2: ["mushroom_spore", "lichen", "yeast", "algae", "coral"], chance: 0.4 },
    coral: { elem2: ["kelp", "algae"], chance: 0.4 }, mushroom_spore: { elem2: ["lichen", "yeast"], chance: 0.4 },
    permafrost: { elem1: "rad_steam", elem2: "dirt", chance: 0.4 }, mud: { elem1: "rad_steam", elem2: "dirt", chance: 0.4 }, wet_sand: { elem1: "rad_steam", elem2: "sand", chance: 0.4 },
    clay: { elem1: "rad_steam", elem2: "clay_soil", chance: 0.4 }, slaked_lime: { elem1: "rad_steam", elem2: "limestone", chance: 0.4 },
    rain_cloud: { elem2: "rad_cloud", chance: 0.4 }, snow_cloud: { elem2: "rad_cloud", chance: 0.4 }, hail_cloud: { elem2: "rad_cloud", chance: 0.4 }, thunder_cloud: { elem2: "rad_cloud", chance: 0.4 },
    cell: { elem2: "cancer", chance: 0.4 }, meat: { elem2: "rotten_meat", chance: 0.4 },
  }, Object.fromEntries([["water", 0.4], ["steam", 0.4], ["salt_water", 0.4], ["sugar_water", 0.4], ["dirty_water", 0.4], ["seltzer", 0.3], ["ice", 0.4], ["soda", 0.25], ["juice", 0.25],
    ["coffee", 0.25], ["bubble", 0.4], ["foam", 0.4], ["snow", 0.4], ["packed_snow", 0.4], ["slime", 0.4]].map(([n, c]) => [n, { elem2: "rad_steam", chance: c }]))) });
def("rad_steam", { color: ["#abffe4", "#89f5c8"], behavior: "GAS", category: "states", density: 0.7, temp: 100, tempLow: 10, stateLow: ["dirty_water", "dirty_water", "radiation"], glow: false,
  tick(p) { if (rand() < 0.005) emit(p, "radiation"); }, desc: "Radioactive steam." });
def("rad_cloud", { color: ["#5d7a5a", "#4d6b4a"], category: "states", state: "gas", movable: true, density: 0.5, temp: 70,
  tick(p) { cloudTick("dirty_water", 0.008)(p); if (!p.del && rand() < 0.003) emit(p, "radiation"); } });
def("rad_glass", { color: ["#648c64", "#6e9c6e"], behavior: "WALL", category: "states", density: 2500, tempHigh: 1500, stateHigh: "molten_glass", breakInto: "rad_shard", hardness: 0.2,
  tick(p) { if (rand() < 0.002) emit(p, "radiation"); } });
def("rad_shard", { color: ["#648c64", "#5a7f5a"], behavior: "POWDER", category: "states", density: 2500, tempHigh: 1500, stateHigh: "molten_glass",
  tick(p) { if (rand() < 0.002) emit(p, "radiation"); } });

// Electric sparks clone themselves around, charge what they touch and drift downward.
def("electric", { color: "#dddd00", category: "energy", state: "gas", density: 2.1, glow: true, insulate: true, ignoreAir: true, movable: true, properties: { charge: 3 },
  tick(p) {
    const at = (dx, dy) => pixelAt(p.x + dx, p.y + dy);
    const clone = (dx, dy, ch) => { if (rand() < ch && isEmpty(p.x + dx, p.y + dy)) createPixel("electric", p.x + dx, p.y + dy); };
    const shock = (dx, dy) => { const t = at(dx, dy); if (t) chargePixel(t); };
    clone(-1, -1, 0.05); clone(1, -1, 0.05); clone(0, -1, 0.05); shock(0, -1);
    clone(-1, 0, 0.05); shock(-1, 0); clone(1, 0, 0.05); shock(1, 0);
    clone(-1, 1, 0.06); clone(1, 1, 0.06); clone(0, 1, 0.13); shock(0, 1);
    if (rand() < 0.5) { removePixel(p); return; }
    const moves = [];
    if (rand() < 0.15) moves.push([-1, 1]);
    if (rand() < 0.5) moves.push([0, 1]);
    if (rand() < 0.15) moves.push([1, 1]);
    for (const [dx, dy] of shuffle(moves)) if (tryMove(p, p.x + dx, p.y + dy)) break;
  }, desc: "Electric sparks. Charges conductors." });

// Lightning: a one-pixel bolt zig-zags down from the cursor and blasts what it hits.
def("lightning", { runsWhenNew: true, color: "#ffffed", category: "energy", state: "gas", density: 1000, temp: 27760, hardness: 1, glow: true, movable: true, maxSize: 1, cooldown: 8,
  tick(p) {
    if (!p.stage) {
      let xo = 0, last = [p.x, p.y];
      for (let y = p.y + 1; y <= H; y++) {
        xo += rand() > 0.5 ? 1 : -1;
        const x = p.x + xo;
        if (isEmpty(x, y)) { const b = createPixel("lightning", x, y); if (b) b.stage = 1; last = [x, y]; }
        else if (!inBounds(x, y) || E(pixelAt(x, y)).state !== "gas") {
          if (rand() < 0.01) { const lp = pixelAt(last[0], last[1]); if (lp && lp.element === "lightning") lp.stage = 9; }
          const t = pixelAt(x, y);
          if (t && !E(t).insulate) t.temp = 27760;
          explodeAt(x, y, 13, ["plasma", "plasma", "plasma", "electric"]);
          break;
        }
      }
      removePixel(p);
    } else if (p.stage === 9) { // ball lightning
      tryMove(p, p.x + (rand() > 0.5 ? 1 : -1), p.y);
      for (let x = p.x - 1; x <= p.x + 1; x++) for (let y = p.y - 1; y <= p.y + 1; y++) if (isEmpty(x, y)) createPixel("electric", x, y);
      if (tick - p.start >= 250) removePixel(p);
    } else if (tick - p.start >= 4) changePixel(p, "electric");
    else p.alpha = (p.alpha || 1) / 1.5;
  },
  render(p) { const a = p.alpha ?? 1; return p.c.map(v => v * a); }, desc: "Strikes down from where you click." });

// Bless: drifts like a gas and fades fast. Brushed over pixels it cools the very hot,
// warms the very cold, puts out fires, removes charge and sometimes purifies them.
def("bless", { color: ["#ffffff", "#ffffcc", "#fffbe0"], behavior: "GAS", category: "energy", density: 0.001, temp: 20, glow: true, canPlace: true,
  tick(p) { if (rand() < 0.25) removePixel(p); },
  toolFn(p) {
    if (p.element === "sun") return;
    const e = E(p);
    if (p.burning && !e.burning) p.burning = false;
    if (!e.insulate) {
      if (p.temp > 100) { p.temp = (p.temp + 100) / 2; tempCheck(p); if (p.del) return; }
      if (p.temp < -200) { p.temp = (p.temp - 200) / 2; tempCheck(p); if (p.del) return; }
    }
    if (p.painted) { p.c = pickColor(E(p)); p.painted = false; }
    if (p.charge) { p.charge = 0; p.chargeCD = 16; }
    const r = elements.bless.reactions[p.element];
    if (r && "elem2" in r && rand() < 0.25) setElem(p, r.elem2);
  },
  reactions: Object.fromEntries(Object.entries({
    cancer: null, rust: "iron", blood: null, dirty_water: "water", plague: null, filler: null, lattice: null, gray_goo: "malware", infection: null,
    poison: "antidote", poison_gas: null, rotten_meat: "meat", rotten_cheese: "cheese", carbon_dioxide: "oxygen", acid: "hydrogen", acid_gas: "hydrogen",
    acid_cloud: "rain_cloud", fire_cloud: "cloud", ash: null, ammonia: null, dioxin: null, stench: null, fragrance: null, chlorine: null,
  }).map(([k, v]) => [k, { elem2: v }])), desc: "Heals and purifies." });

// Rays: each placed pixel casts a beam downward (Shift+select to pick a direction),
// leaving a fading flash along empty cells.
const RAY_DIRS = { right: [1, 0], down: [0, 1], left: [-1, 0], up: [0, -1] };
function castRay(p, onEmpty, onHit, onEdge) {
  const [dx, dy] = RAY_DIRS[p.dir || "down"] || [0, 1];
  let x = p.x - dx, y = p.y - dy;
  for (let i = 0; i < W + H + 2; i++) {
    x += dx; y += dy;
    if (!inBounds(x, y)) { onEdge(x, y); break; }
    const t = pixelAt(x, y);
    if (!t) { onEmpty(x, y); continue; }
    if (t === p || t.element === "flash") continue;
    if (onHit(t) === "stop") break;
  }
  removePixel(p);
}
function rayFlash(x, y, p, color, temp) {
  const f = createPixel("flash", x, y);
  if (!f) return;
  if (color) f.c = parseColor(color);
  if (temp !== undefined) f.temp = temp;
  f.delay = Math.abs((y - p.y) + (x - p.x)) / 8;
}
def("flash", { runsWhenNew: true, color: "#fffdcf", category: "states", state: "gas", density: 1, temp: 40, glow: true, hidden: true, movable: true,
  tick(p) {
    let done = true;
    if (p.delay) { const frac = p.delay % 1; if (!(tick - p.start > (p.delay || 1) && rand() < 1 - frac)) done = false; }
    if ((rand() < 0.75 && done) || (p.alpha !== undefined && p.alpha < 0.05)) { removePixel(p); return; }
    if (p.delay) p.alpha = Math.max(0, 1 - (tick - p.start) / p.delay);
  },
  render(p) { const a = p.alpha ?? 1; return p.c.map(v => v * a); } });
const rayShiftSelect = name => () => {
  const d = prompt("Direction to cast the " + pretty(name) + " (up, down, left, right):", UI.elementProp?.dir || "down");
  if (d && RAY_DIRS[d.trim().toLowerCase()]) UI.elementProp = { dir: d.trim().toLowerCase() };
};
def("heat_ray", { runsWhenNew: true, color: ["#ff0000", "#ff5e00"], category: "energy", state: "gas", density: 1, temp: 3500, glow: true, movable: true, onShiftSelect: rayShiftSelect("heat_ray"),
  tick(p) {
    castRay(p, (x, y) => rayFlash(x, y, p, "#ff0000", 3500),
      t => { if (E(t).state === "gas") return; if (t.element === "heat_ray") { t.temp = 3500; return "stop"; } if (!E(t).insulate) t.temp += 100; tempCheck(t); return "stop"; },
      (x, y) => { if (isEmpty(x, y - 1)) createPixel("smoke", x, y - 1); });
  }, desc: "Casts a beam that heats what it hits by 100°." });
def("freeze_ray", { runsWhenNew: true, color: ["#00ffff", "#a8ffff"], category: "energy", state: "gas", density: 1, temp: -270, glow: true, movable: true, onShiftSelect: rayShiftSelect("freeze_ray"),
  tick(p) {
    castRay(p, (x, y) => rayFlash(x, y, p, "#00ffff", -100),
      t => {
        if (E(t).state === "gas") return;
        if (isEmpty(t.x, t.y - 1)) createPixel("cold_fire", t.x, t.y - 1);
        if (t.element === "freeze_ray") { t.temp = -100; return "stop"; }
        if (!E(t).insulate) t.temp -= 25;
        tempCheck(t); return "stop";
      },
      (x, y) => { if (isEmpty(x, y - 1)) createPixel("cold_fire", x, y - 1); });
  }, desc: "Casts a beam that cools what it hits by 25°." });
def("god_ray", { runsWhenNew: true, color: ["#fffba0", "#fff6c2"], category: "energy", state: "gas", density: 1, glow: true, movable: true, onShiftSelect: rayShiftSelect("god_ray"),
  tick(p) {
    castRay(p, (x, y) => rayFlash(x, y, p),
      t => {
        if (t.burning) t.burning = false;
        if (t.element === "god_ray") return "stop";
        if (E(t).state !== "gas" && isEmpty(t.x, t.y - 1)) createPixel("bless", t.x, t.y - 1);
        elements.bless.toolFn(t);
      },
      (x, y) => { if (isEmpty(x, y - 1)) createPixel("bless", x, y - 1); });
  }, desc: "Casts a beam that blesses everything in its path." });

// An explosion is a pixel that goes off on the tick after it appears. If another blast reaches it
// first it turns to fire instead, so big piles of explosives don't all detonate at once.
def("explosion", { runsWhenNew: true, color: ["#ffb48f", "#ffd991", "#ffad91"], category: "energy", state: "gas", density: 1000, temp: 300, glow: true, movable: true,
  onShiftSelect() {
    const r = parseInt(prompt("Enter a radius from 1 to 100. (Default 10)", UI.elementProp?.radius || 10));
    if (!isNaN(r)) UI.elementProp = { radius: clamp(r, 1, 100) };
  },
  tick(p) { const r = p.radius ?? 10, f = p.fire, h = p.heat; removePixel(p); explodeAt(p.x, p.y, r, f, h); }, desc: "Explodes (radius 10). Shift-select to set the radius." });
def("cook", { color: ["#ff9f55", "#a15d31"], category: "energy", tool: true, toolFn(p) { p.temp += UI.shift ? 1 : 0.5; tempCheck(p); }, desc: "Slowly heats pixels (cooks food)." });
def("incinerate", { color: ["#cc5a00", "#e070ff"], category: "energy", tool: true, toolFn(p) { p.temp += 10000; ignite(p); tempCheck(p); }, desc: "Sets everything ablaze." });
def("room_temp", { color: ["#b1c96d", "#acc95c"], category: "energy", tool: true, toolFn(p) { p.temp = (p.temp + settings.airTemp) / 2; tempCheck(p); }, desc: "Brings pixels to room temperature." });

// ============================================================
//  WEAPONS
// ============================================================
// Bombs fall like powder and explode when they touch something above or below.
function contactBomb(p) {
  const hits = n => n === undefined || (n && n.element !== p.element && E(n).state !== "gas");
  if (hits(pixelAt(p.x, p.y + 1)) || (pixelAt(p.x, p.y - 1) && hits(pixelAt(p.x, p.y - 1)))) { explodeNow(p); return; }
  BEHAVIORS.POWDER(p);
}
def("bomb", { color: "#524c41", category: "weapons", density: 1300, tick: contactBomb, desc: "Explodes on contact." });
def("tnt", { color: "#c92a2a", behavior: "WALL", category: "weapons", density: 1630, burn: 100, burnTime: 1, burnInto: "explosion", tempHigh: 600, stateHigh: "explosion", conduct: 1, onCharge: explodeNow,
  onCreate(p) { if ((p.x + p.y) % 3 === 0) p.c = [240, 240, 240]; }, desc: "Explodes when ignited or shocked." });
def("c4", { color: "#f2edd5", behavior: "STURDY", category: "weapons", density: 1630, conduct: 1, onCharge: explodeNow, breakInto: "explosion", desc: "Explodes when shocked or hit by another explosion." });
def("grenade", { color: "#5e5e5e", category: "weapons", density: 1300, explosionFire: ["metal_scrap", "fire", "fire", "fire"], tick: contactBomb, conduct: 1, onCharge: explodeNow, desc: "Explodes on contact, throwing shrapnel." });
def("dynamite", { color: ["#de5050", "#c23636", "#e66363"], behavior: "POWDER", category: "weapons", density: 1300, tempHigh: 600, stateHigh: "explosion", breakInto: "explosion", conduct: 1, onCharge: explodeNow, desc: "Explodes when heated or shocked." });
def("gunpowder", { color: ["#242424", "#383838", "#525252"], behavior: "POWDER", category: "weapons", density: 1700, burn: 100, burnTime: 1, burnInto: "explosion", tempHigh: 600, stateHigh: "explosion", conduct: 1, onCharge: explodeNow });
def("firework", { color: "#c44f45", behavior: "POWDER", category: "weapons", density: 2000, conduct: 1, burn: 100, burnTime: 1000,
  onCharge(p) { p.launched = true; },
  tick(p) {
    if (p.burning || p.temp > 1000) p.launched = true;
    if (!p.launched) return;
    p.burning = false;
    p.fuel = (p.fuel ?? randInt(25, 60)) - 1;
    const ox = p.x, oy = p.y;
    if (p.fuel <= 0 || !tryWalk(p, p.x + (rand() < 0.1 ? randInt(-1, 1) : 0), p.y - 1)) {
      const col = pick([[255, 70, 70], [80, 255, 120], [90, 140, 255], [255, 230, 80], [255, 120, 255], [255, 255, 255]]);
      const x = p.x, y = p.y; removePixel(p);
      for (let i = 0; i < 40; i++) {
        const a = rand() * Math.PI * 2, s = 0.5 + rand();
        const sp = createPixel("firework_spark", x + Math.round(Math.cos(a) * 2), y + Math.round(Math.sin(a) * 2), { vx: Math.cos(a) * s, vy: Math.sin(a) * s });
        if (sp) sp.c = col.slice();
      }
      return;
    }
    if (isEmpty(ox, oy) && rand() < 0.7) createPixel(rand() < 0.5 ? "fire" : "smoke", ox, oy);
  }, desc: "Launches when lit or shocked." });
def("firework_spark", { color: "#ffffff", category: "states", state: "gas", density: 0, glow: true, temp: 300, immovable: true,
  tick(p) {
    p.fx = (p.fx ?? p.x) + p.vx; p.fy = (p.fy ?? p.y) + p.vy; p.vy += 0.06;
    const nx = Math.round(p.fx), ny = Math.round(p.fy);
    if (nx !== p.x || ny !== p.y) { if (isEmpty(nx, ny)) movePixel(p, nx, ny); else { removePixel(p); return; } }
    if (tick - p.start > 25 + randInt(0, 10)) removePixel(p);
  } });
def("nuke", { color: "#534636", category: "weapons", density: 1500, explosionFire: ["plasma", "plasma", "plasma", "plasma", "radiation"], tick: contactBomb, desc: "A massive explosion that leaves radiation." });
def("h_bomb", { color: "#533636", category: "weapons", density: 1600, explosionFire: ["plasma", "plasma", "plasma", "plasma", "fire"], tick: contactBomb });
def("dirty_bomb", { color: "#415336", category: "weapons", density: 1400, explosionFire: "radiation", tick: contactBomb });
def("emp_bomb", { color: "#418273", category: "weapons", density: 1400,
  tick(p) {
    const below = pixelAt(p.x, p.y + 1);
    if (below === null) { BEHAVIORS.STURDY(p); return; }
    const r = 40, x0 = p.x, y0 = p.y; removePixel(p);
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      if (dx * dx + dy * dy > r * r) continue;
      const t = pixelAt(x0 + dx, y0 + dy); if (!t) continue;
      t.charge = 0; t.chargeCD = 30;
      if (["battery", "light_bulb", "led_r", "led_g", "led_b", "sensor", "e_cloner", "pressure_plate"].includes(t.element)) changePixel(t, "metal_scrap");
    }
    for (let i = 0; i < 20; i++) emit({ x: x0, y: y0 }, "electric");
  } });
def("nitro", { color: "#47c900", behavior: "LIQUID", category: "weapons", density: 1600, burn: 100, burnTime: 1, burnInto: "explosion", breakInto: "explosion", conduct: 1, onCharge: explodeNow,
  tick(p) { const below = pixelAt(p.x, p.y + 1); if (below === null) p.fall = (p.fall || 0) + 1; else { if (p.fall > 8 && below?.element !== "nitro") { explodePixel(p); return; } p.fall = 0; } }, desc: "Explodes on impact." });
def("greek_fire", { color: ["#4a4a35", "#5e4f3a"], behavior: "LIQUID", category: "weapons", density: 1300, burn: 100, burnTime: 600, burnInto: null, noExtinguish: true, burnTemp: 900, tempHigh: 100, stateHigh: "fire", viscosity: 0.3 });
// Fireball: a burning rock that falls like a powder, sheds flames, and explodes (radius 8)
// when it lands on anything that isn't a gas. Water cools it into rock.
def("fireball", { color: ["#782828", "#783b28", "#784b28"], category: "weapons", state: "solid", density: 1600, temp: 600, glow: true, movable: true,
  burning: true, burn: 100, burnTime: 170, burnInto: ["rock", "rock", "steam"], tempLow: -100, stateLow: "rock", explosionRadius: 8, cooldown: 8,
  reactions: { water: { elem1: "rock", elem2: "steam" } },
  tick(p) {
    if (rand() < 0.25 && isEmpty(p.x, p.y - 1)) { const f = createPixel("fire", p.x, p.y - 1); if (f) f.temp = p.temp; }
    if (rand() < 0.25) p.c = parseColor(pick(["#782828", "#783b28", "#784b28"]));
    const below = pixelAt(p.x, p.y + 1);
    if (below === undefined || (below && below.element !== p.element && E(below).state !== "gas")) { explodeNow(p); return; }
    BEHAVIORS.POWDER(p);
  }, desc: "A falling ball of fire that explodes on impact." });
def("rocket", { color: "#cecece", category: "weapons", density: 1400, explosionRadius: 9,
  tick(p) { p.fuel = (p.fuel ?? randInt(40, 90)) - 1; const ox = p.x, oy = p.y; if (p.fuel <= 0 || !tryWalk(p, p.x, p.y - 1)) { explodePixel(p); return; } createPixel(rand() < 0.6 ? "fire" : "smoke", ox, oy); } });
def("cold_bomb", { color: "#43646e", category: "weapons", density: 1300, explosionRadius: 10, explosionFire: "cold_fire", tick: contactBomb });
def("hot_bomb", { color: "#6e4343", category: "weapons", density: 1300, explosionRadius: 15, explosionFire: "plasma", explosionHeat: 2000, tick: contactBomb });
def("antimatter_bomb", { color: "#5e1a5e", category: "weapons", density: 1300, explosionRadius: 20, explosionFire: "antimatter", tick: contactBomb });
def("party_popper", { color: ["#ff3d6e", "#ffde3d", "#3dd2ff"], category: "weapons", density: 1300, explosionRadius: 15, explosionFire: ["confetti", "light", "light", "smoke"], tick: contactBomb });
def("flashbang", { color: "#666040", category: "weapons", density: 1300, explosionRadius: 20, explosionFire: "light", tick: contactBomb });
def("smoke_grenade", { color: "#6b6b6b", behavior: "POWDER", category: "weapons", density: 1300,
  tick(p) { if (elemAt(p.x, p.y + 1) !== null) { p.fuel = (p.fuel ?? 150) - 1; emit(p, "smoke", 0.9, [[0, -1], [1, -1], [-1, -1], [1, 0], [-1, 0]]); if (p.fuel <= 0) changePixel(p, "metal_scrap"); } } });
def("landmine", { color: "#4b4b31", behavior: "STURDY", category: "weapons", density: 1300,
  tick(p) { const a = pixelAt(p.x, p.y - 1); if (a && a.element !== "landmine" && E(a).state !== "gas" && (E(a).behavior !== "WALL" || a.element === "body")) explodeNow(p); }, desc: "Explodes when stepped on." });
def("tornado", { color: "#a0a0a0", category: "weapons", state: "gas", density: 1.2, immovable: true, glow: false,
  tick(p) {
    p.life = (p.life ?? 400) - 1; if (p.life <= 0) { removePixel(p); return; }
    if (rand() < 0.3) { p.dir = p.dir || pick([-1, 1]); if (!tryWalk(p, p.x + p.dir, p.y)) p.dir = -p.dir; }
    if (elemAt(p.x, p.y + 1) === null) tryWalk(p, p.x, p.y + 1);
    for (let i = 0; i < 25; i++) {
      const dx = randInt(-5, 5), dy = randInt(-20, 1);
      const t = pixelAt(p.x + dx, p.y + dy);
      if (!t || t === p || t.element === "tornado") continue;
      const te = E(t);
      if (te.behavior === "WALL" && rand() > 0.02) continue;
      if ((te.hardness ?? 0) >= 1) continue;
      const tx = t.x + (dx > 0 ? -1 : 1) * (rand() < 0.5 ? 1 : 0) + randInt(-1, 1), ty = t.y - 1;
      if (isEmpty(tx, ty)) movePixel(t, tx, ty);
    }
  }, render(p) { const v = 140 + randInt(-30, 30); return [v, v, v]; } });
def("earthquake", { color: ["#bda38a", "#a1856b"], category: "weapons", state: "gas", density: 1.2, immovable: true,
  tick(p) {
    p.life = (p.life ?? 150) - 1; if (p.life <= 0) { removePixel(p); return; }
    const b = pixelAt(p.x, p.y + 1);
    if (b === null) movePixel(p, p.x, p.y + 1); else if (b && (E(b).hardness ?? 0) < 1 && rand() < 0.5) swapPixels(p, b);
    for (let i = 0; i < 12; i++) {
      const t = pixelAt(p.x + randInt(-6, 6), p.y + randInt(-6, 6));
      if (!t || t === p || (E(t).hardness ?? 0) >= 1) continue;
      const tx = t.x + randInt(-1, 1), ty = t.y + randInt(-1, 1);
      if (isEmpty(tx, ty)) movePixel(t, tx, ty);
      else if (rand() < 0.1 && E(t).breakInto !== undefined) changePixel(t, E(t).breakInto, false);
    }
  } });
def("tsunami", { color: ["#2167ff", "#1a54d9"], category: "weapons", state: "gas", density: 1.2, immovable: true,
  tick(p) {
    p.life = (p.life ?? 60) - 1; if (p.life <= 0) { removePixel(p); return; }
    p.dir = p.dir || (p.x < W / 2 ? 1 : -1);
    for (let i = 0; i < 4; i++) { const w = createPixel("water", p.x - p.dir, p.y - i); if (w) w.dir = p.dir; }
    if (!tryWalk(p, p.x + p.dir, p.y)) { const t = pixelAt(p.x + p.dir, p.y); if (t && (E(t).hardness ?? 0) < 0.5 && E(t).behavior !== "WALL") swapPixels(p, t); else removePixel(p); }
  } });
// Blaster: a bolt that drops 3 cells per tick, erasing 90% of what is in its way and leaving
// flashes, heat rays and sparks behind. When blocked it explodes (radius 20) and adds 10,000°
// to everything within 15 cells.
const BLASTER_TRAIL = ["flash", "heat_ray", "electric"];
def("blaster", { color: ["#ff0000", "#ff4d00", "#ff7700"], category: "weapons", state: "solid", density: 100000000, temp: 10000, hardness: 1, glow: true, movable: true,
  maxSize: 3, cooldown: 8,
  tick(p) {
    for (let i = 0; i < 3; i++) {
      let skip = false;
      const below = pixelAt(p.x, p.y + 1);
      if (below) {
        if (below.element === "blaster") skip = true;
        if (rand() < 0.9 && E(below).hardness !== 1) removePixel(below);
      }
      const ox = p.x, oy = p.y;
      let moved;
      if (isEmpty(p.x, p.y + 1)) { movePixel(p, p.x, p.y + 1); createPixel(pick(BLASTER_TRAIL), ox, oy); moved = true; }
      else moved = tryMove(p, p.x, p.y + 1);
      if (!moved && !skip) {
        removePixel(p);
        explodeAt(p.x, p.y, 20, ["plasma", "heat_ray", "flash"]);
        for (let dx = -15; dx <= 15; dx++) for (let dy = -15; dy <= 15; dy++) {
          if (dx * dx + dy * dy > 225) continue;
          const t = pixelAt(p.x + dx, p.y + dy);
          if (!t) continue;
          if (!E(t).insulate) t.temp += 10000;
          tempCheck(t);
        }
        return;
      }
      if (p.del) return;
    }
  }, desc: "Fires a bolt straight down that tears through almost anything and explodes." });

// ============================================================
//  GASES
// ============================================================
def("smoke", { color: "#383838", behavior: "GAS", category: "gases", density: 0.1, temp: 114, tempHigh: 1000, stateHigh: "fire", tick: fade(0.05), reactions: { water: { elem1: null, chance: 0.2 } } });
def("hydrogen", { color: "#558bcf", behavior: "GAS", rise: 0.5, category: "gases", density: 0.08, burn: 100, burnTime: 2, burnInto: ["fire", "steam", "explosion"], explosionRadius: 2, noChain: true, tempLow: -253, stateLow: "liquid_hydrogen",
  reactions: { oxygen: { elem1: "water", elem2: null, tempMin: 500 } } });
def("oxygen", { color: "#99c7ff", behavior: "GAS", rise: 0, category: "gases", density: 1.29, tempLow: -183, stateLow: "liquid_oxygen", reactions: { fire: { elem1: "fire", chance: 0.3, temp1: 200 } } });
def("nitrogen", { color: "#b8d1d4", behavior: "GAS", rise: 0, category: "gases", density: 1.25, tempLow: -196, stateLow: "liquid_nitrogen", extinguish: true });
def("helium", { color: "#a69494", behavior: "GAS", rise: 0.8, category: "gases", density: 0.18, conduct: 0.3, render(p) { return p.charge || p.chargeCD ? [255, 120, 80] : p.c; } });
def("carbon_dioxide", { color: "#2f2f2f", behavior: "GAS", rise: -0.4, category: "gases", density: 1.98, tempLow: -78, stateLow: "dry_ice", extinguish: true,
  reactions: { plant: { elem1: "oxygen", chance: 0.05 }, water: { elem1: null, elem2: "seltzer", chance: 0.1 } } });
def("bubble", { placeChance: 0.2, color: "#afdbff", behavior: "GAS", rise: 0.8, category: "gases", density: 1.2,
  tick(p) {
    const a = pixelAt(p.x, p.y - 1);
    if (a && E(a).state === "liquid" && !a.drag && a._r === undefined) {
      if (rand() < 0.56) swapPixels(p, a);
    } else if (!a && rand() < 0.12) removePixel(p);
  },
  reactions: { fire: { elem1: null } } });
def("ammonia", { color: "#bab6a9", behavior: "GAS", rise: 0.2, category: "gases", density: 0.73, burn: 20, tempLow: -33, stateLow: "water", reactions: { plant: { elem2: "plant", func(p, n) { n.g = (n.g || 0) + 3; removePixel(p); }, chance: 0.1 } } });
def("propane", { color: "#cfcfcf", behavior: "GAS", rise: -0.2, category: "gases", density: 2.0, burn: 100, burnTime: 5, burnInto: ["fire", "carbon_dioxide"], fireColor: ["#00ffff", "#00b8ff"], tempHigh: 470, stateHigh: "fire" });
def("methane", { color: "#9f9f9f", behavior: "GAS", rise: 0.4, category: "gases", density: 0.65, burn: 100, burnTime: 3, burnInto: ["fire", "carbon_dioxide"], fireColor: ["#00ffff", "#00b8ff"], tempHigh: 580, stateHigh: "fire" });
def("acid_gas", { color: ["#c5ff94", "#b7ff74"], behavior: "GAS", rise: 0.3, category: "gases", density: 1.63, acid: 0.02, tick: (p, e) => { acidTick(p, e); if (!p.del && rand() < 0.003) removePixel(p); }, tempLow: 30, stateLow: "acid" });
def("dioxin", { color: "#b8b8b8", behavior: "GAS", rise: 0, category: "gases", density: 1.83, tick: fade(0.002), reactions: { body: { elem2: "cancer", chance: 0.005 }, plant: { elem2: "dead_plant", chance: 0.05 }, cell: { elem2: "cancer", chance: 0.1 } } });
def("chlorine", { color: "#a5ff00", behavior: "GAS", rise: -0.1, category: "gases", density: 3.2, tempLow: -34, stateLow: "bleach",
  reactions: { water: { elem1: "bleach", elem2: null, chance: 0.05 }, plant: { elem2: "dead_plant", chance: 0.05 }, body: { func(p, n) { n.panic = 20; }, chance: 0.1 }, sodium: { elem1: "salt", elem2: null } } });
def("neon", { color: "#bababa", behavior: "GAS", rise: 0, category: "gases", density: 0.9, conduct: 0.9, chargeCD: 3,
  render(p) { return p.charge || p.chargeCD ? [255, 50, 50] : p.c; }, glowCharged: true });
def("smog", { color: ["#989398", "#b3a9b3"], behavior: "GAS", rise: 0, category: "gases", density: 590, tick: fade(0.001), reactions: { water: { elem2: "dirty_water", chance: 0.05 } } });
def("stench", { color: "#6ab066", behavior: "GAS", rise: 0, category: "gases", density: 1.2, tick: fade(0.003), reactions: { fragrance: { elem1: null, elem2: null }, body: { func(p, n) { n.panic = 10; }, chance: 0.05 } } });
def("fragrance", { color: "#967bb6", behavior: "GAS", rise: 0.1, category: "gases", density: 1.2, tick: fade(0.003), reactions: { stench: { elem1: null, elem2: null } } });
def("ozone", { color: "#80a4ff", behavior: "GAS", rise: 0.2, category: "gases", density: 2.14, tick(p) { if (rand() < 0.0005) changePixel(p, "oxygen"); } });
function cloudTick(spawn, ch) {
  return function (p) {
    // Clouds drift along a band instead of flattening against the ceiling.
    if (rand() < 0.045) {
      const dx = Math.sin(tick / 140) > 0 ? 1 : -1;
      if (isEmpty(p.x + dx, p.y)) movePixel(p, p.x + dx, p.y);
    }
    if (spawn && rand() < ch && isEmpty(p.x, p.y + 1)) {
      if (spawn === "lightning") { if (rand() < 0.03) createPixel("lightning", p.x, p.y + 1); else createPixel("water", p.x, p.y + 1); }
      else createPixel(spawn, p.x, p.y + 1);
    }
  };
}
def("cloud", { ignoreAir: true, movable: true, color: ["#d5dce6", "#e1e6ed"], category: "gases", state: "gas", density: 0.4, tick: cloudTick("water", 0.003), tempLow: 0, stateLow: "snow_cloud", tempHigh: 100, stateHigh: "steam" });
def("rain_cloud", { ignoreAir: true, movable: true, color: ["#8096c8", "#586a99"], category: "gases", state: "gas", density: 0.5, tick: cloudTick("water", 0.035), tempLow: 0, stateLow: "snow_cloud" });
def("snow_cloud", { ignoreAir: true, movable: true, color: ["#7e8691", "#bcc3cd"], category: "gases", state: "gas", density: 0.55, temp: -10, tick: cloudTick("snow", 0.025), tempHigh: 30, stateHigh: "rain_cloud" });
def("hail_cloud", { ignoreAir: true, movable: true, color: ["#7e8691", "#a4b1bf"], category: "gases", state: "gas", density: 0.6, temp: -10, tick: cloudTick("hail", 0.006) });
def("hail", { color: "#c5e9f0", behavior: "POWDER", category: "states", density: 850, temp: -10, tempHigh: 10, stateHigh: "water" });
def("thunder_cloud", { ignoreAir: true, movable: true, color: ["#3a3d47", "#2d3038"], category: "gases", state: "gas", density: 0.6, tick: cloudTick("lightning", 0.01) });
def("acid_cloud", { ignoreAir: true, movable: true, color: ["#637865", "#4c5c4e"], category: "gases", state: "gas", density: 0.6, tick: cloudTick("acid", 0.006) });
def("fire_cloud", { ignoreAir: true, movable: true, color: ["#8a4b30", "#5c3826"], category: "gases", state: "gas", density: 0.6, tick: cloudTick("fire", 0.02) });
def("color_smoke", { color: ["#ff5555", "#ffaa55", "#ffff55", "#55ff55", "#55ffff", "#5555ff", "#ff55ff"], behavior: "GAS", rise: 0.3, category: "gases", density: 1.1, tick: fade(0.004) });
def("spray_paint", { color: ["#ff0000", "#00ff00", "#0000ff"], behavior: "GAS", rise: -0.2, category: "gases", density: 1.3,
  tick(p) { const n = neighbors4(p).find(n => n.element !== "spray_paint" && E(n).state !== "gas"); if (n) { n.c = parseColor(UI.paintColor); n.painted = true; removePixel(p); } else if (rand() < 0.01) removePixel(p); },
  onCreate(p) { p.c = parseColor(UI.paintColor); }, desc: "Paints surfaces it touches the paint color." });

// ============================================================
//  FOOD
// ============================================================
const food = (name, o) => def(name, Object.assign({ category: "food", behavior: "POWDER", density: 1000 }, o));
food("meat", { color: ["#9e4839", "#ba6449", "#d2856c"], behavior: "SUPPORT", tempHigh: 100, stateHigh: "cooked_meat", tempLow: -18, stateLow: "frozen_meat", burn: 15, burnTime: 200, burnInto: "cooked_meat", cookInto: "cooked_meat",
  tick(p) { if (tick - p.start > 3000 && rand() < 0.0005) changePixel(p, "rotten_meat"); }, reactions: { salt: { elem1: "cured_meat", elem2: null, chance: 0.1 } } });
food("cooked_meat", { color: ["#ae7d5b", "#a36d47", "#8f5a3a"], behavior: "STURDY", category: "states", tempHigh: 300, stateHigh: "ash", burn: 10, burnTime: 200, burnInto: "ash" });
food("rotten_meat", { color: ["#b8b165", "#b89765"], behavior: "STURDY", category: "states", tempHigh: 300, stateHigh: "ash", tick(p) { if (rand() < 0.002) emit(p, "stench"); if (rand() < 0.0003) emit(p, "fly"); } });
food("frozen_meat", { color: "#7e5a5a", behavior: "STURDY", category: "states", temp: -18, tempHigh: 0, stateHigh: "meat" });
food("cured_meat", { color: ["#be5c4b", "#c8846f"], behavior: "STURDY", category: "states", tempHigh: 100, stateHigh: "cooked_meat" });
food("flour", { color: "#f0e5d5", density: 600, tempHigh: 400, stateHigh: "fire", burn: 40, burnTime: 20, reactions: { water: { elem1: "dough", elem2: null }, milk: { elem1: "dough", elem2: null }, egg: { elem1: "batter", elem2: null } } });
food("egg", { color: "#e0d3ae", behavior: "STURDY", tempHigh: 400, stateHigh: "ash", cookInto: "cooked_egg", breakInto: "yolk", tick(p) { if (p.temp > 70 && rand() < 0.05) changePixel(p, "cooked_egg", false); } });
food("cooked_egg", { color: ["#fffdf2", "#f7d457"], behavior: "STURDY", category: "states", tempHigh: 400, stateHigh: "ash" });
food("yolk", { color: ["#ffc72b", "#ffad0a"], behavior: "LIQUID", density: 1027, viscosity: 0.6, tempHigh: 70, stateHigh: "cooked_egg" });
food("dough", { color: "#c49c66", behavior: "STURDY", tempHigh: 95, stateHigh: "bread", cookInto: "bread", reactions: { yeast: { elem2: null, func(p, n) { removePixel(n); emit(p, "dough"); }, chance: 0.1 } } });
food("batter", { color: "#e3cd9d", behavior: "LIQUID", category: "states", viscosity: 0.9, density: 1200, tempHigh: 90, stateHigh: "cake" });
food("cake", { color: ["#f5d6a6", "#fcf2e0"], behavior: "STURDY", category: "states", tempHigh: 400, stateHigh: "ash" });
food("bread", { color: "#c4935b", behavior: "STURDY", tempHigh: 176, stateHigh: "toast", cookInto: "toast", breakInto: "crumb" });
food("toast", { color: ["#9e6a33", "#7a5021"], behavior: "STURDY", tempHigh: 400, stateHigh: "fire", burn: 30, burnInto: "ash", breakInto: "crumb" });
food("crumb", { color: "#b68d5b", category: "states", density: 400, burn: 30 });
food("butter", { color: "#fff7a8", behavior: "STURDY", tempHigh: 33, stateHigh: "melted_butter" });
food("melted_butter", { color: "#ffe560", behavior: "LIQUID", category: "states", density: 911, temp: 40, tempLow: 25, stateLow: "butter", burn: 10, tempHigh: 250, stateHigh: "smoke" });
food("cheese", { color: "#ffc61a", behavior: "STURDY", tempHigh: 54, stateHigh: "melted_cheese", tick(p) { if (tick - p.start > 9000 && rand() < 0.0002) changePixel(p, "rotten_cheese"); } });
food("melted_cheese", { color: "#ffb31a", behavior: "LIQUID", category: "states", viscosity: 0.9, density: 1100, temp: 60, tempLow: 50, stateLow: "cheese", tempHigh: 300, stateHigh: "smoke" });
food("rotten_cheese", { color: "#ab9a4f", behavior: "STURDY", category: "states", tick(p) { if (rand() < 0.002) emit(p, "stench"); } });
food("chocolate", { color: "#4d2511", behavior: "STURDY", tempHigh: 36, stateHigh: "melted_chocolate" });
food("melted_chocolate", { color: "#3b1d0d", behavior: "LIQUID", category: "states", viscosity: 0.85, density: 1325, temp: 40, tempLow: 30, stateLow: "chocolate", tempHigh: 300, stateHigh: "smoke" });
food("grape", { color: ["#6b1f8a", "#4f1666", "#8a2fa8"], tempHigh: 100, stateHigh: "raisin", breakInto: "juice", reactions: { yeast: { elem1: "wine", chance: 0.01 } } });
food("raisin", { color: "#3b0e30", category: "states", tempHigh: 400, stateHigh: "ash" });
food("wine", { color: "#5c0a20", behavior: "LIQUID", category: "states", density: 990, burn: 30, tempHigh: 78, stateHigh: ["alcohol_gas", "steam"] });
food("spice", { color: ["#b84a1a", "#c97a2a", "#802d0e"], density: 800, burn: 10 });
food("herb", { color: ["#39913b", "#4fb34d"], density: 300, burn: 20, tempHigh: 150, stateHigh: "dead_plant" });
food("lettuce", { color: ["#a3e05a", "#73c13c"], behavior: "POWDER", density: 500, tempHigh: 100, stateHigh: "dead_plant", breakInto: "juice" });
food("cucumber", { color: ["#3d7a1f", "#4e8f2a"], behavior: "STURDY", category: "states", tempHigh: 100, stateHigh: "dead_plant", reactions: { vinegar: { elem1: "pickle", chance: 0.05 }, salt_water: { elem1: "pickle", chance: 0.02 } } });
food("pickle", { color: ["#6b8a1a", "#7d9a26"], behavior: "STURDY", tempHigh: 100, stateHigh: "dead_plant", breakInto: "juice" });
food("tomato", { color: ["#e3200b", "#c71a08"], behavior: "STURDY", tempHigh: 100, stateHigh: "sauce", breakInto: "sauce" });
food("sauce", { color: "#ab1300", behavior: "LIQUID", density: 1030, viscosity: 0.7, tempHigh: 260, stateHigh: ["smoke", "salt"] });
food("pumpkin", { color: ["#ff8000", "#e87400"], behavior: "STURDY", density: 600, tempHigh: 100, stateHigh: "cooked_pumpkin", breakInto: "pumpkin_seed" });
food("cooked_pumpkin", { color: "#d16d0b", behavior: "STURDY", category: "states", tempHigh: 400, stateHigh: "ash" });
food("pumpkin_seed", { color: "#e8dcc0", category: "states", tick(p) { if (onSoil(p) && rand() < 0.002) { changePixel(p, "vine"); } } });
food("corn", { color: ["#f8d223", "#d6ba2a", "#f7f5ba"], behavior: "STURDY", tempHigh: 180, stateHigh: "popcorn", breakInto: "flour" });
food("popcorn", { color: ["#ffffff", "#fff8d6"], category: "food", density: 50, tempHigh: 500, stateHigh: "ash", onCreate(p) { for (let i = 0; i < 3; i++) tryMove(p, p.x + randInt(-1, 1), p.y - 1); } });
food("potato", { color: ["#d99857", "#c48549"], behavior: "STURDY", tempHigh: 100, stateHigh: "baked_potato", breakInto: "mashed_potato", tick(p) { if (onSoil(p) && rand() < 0.0005) { createPixel("plant", p.x, p.y - 1, { g: randInt(2, 5) }); } } });
food("baked_potato", { color: "#a8682a", behavior: "STURDY", category: "states", tempHigh: 400, stateHigh: "ash", breakInto: "mashed_potato" });
food("mashed_potato", { color: "#f2e8c4", behavior: "STURDY", category: "states", tempHigh: 400, stateHigh: "ash" });
food("yeast", { color: ["#ad9166", "#9a7f4e"], density: 1200, tempHigh: 100, stateHigh: "dead_bug" });
food("wheat", { color: ["#f1b569", "#edb864", "#d4a24f"], behavior: "STURDY", density: 769, burn: 40, burnTime: 20, burnInto: "ash", breakInto: "flour", tempHigh: 300, stateHigh: "fire" });
food("rice", { color: "#f5f5ed", density: 750, tempHigh: 100, stateHigh: "cooked_rice", reactions: { water: { elem1: "cooked_rice", elem2: null, tempMin: 70 } } });
food("cooked_rice", { color: "#fffef2", behavior: "STURDY", category: "states", tempHigh: 400, stateHigh: "ash" });
food("candy", { color: ["#ff4f6e", "#ffc94f", "#6eff4f"], behavior: "STURDY", density: 1500, tempHigh: 186, stateHigh: "caramel" });
food("coffee_bean", { color: ["#3d2817", "#4a301c"], density: 650, tempHigh: 300, stateHigh: "fire", burn: 10, breakInto: "coffee_ground" });
food("coffee_ground", { color: "#2b1a0e", category: "states", density: 600, burn: 10, reactions: { water: { elem1: "coffee", elem2: null, tempMin: 60 } } });
food("coffee", { color: "#24100a", behavior: "LIQUID", category: "states", density: 1003, temp: 80, tempHigh: 100, stateHigh: "steam", tempLow: 0, stateLow: "ice", reactions: { milk: { elem1: "latte", elem2: null } } });
food("latte", { color: "#b38a62", behavior: "LIQUID", category: "states", density: 1010, tempHigh: 100, stateHigh: "steam" });
food("nut", { color: ["#a67c52", "#8a6340"], density: 650, tempHigh: 400, stateHigh: "fire", burn: 10, breakInto: "nut_oil" });
food("nut_oil", { color: "#e3c27b", behavior: "LIQUID", density: 910, burn: 40, burnTime: 200, burnInto: "smoke", tempHigh: 400, stateHigh: "fire" });
food("baking_soda", { color: "#f8f8f8", density: 2200, reactions: { vinegar: { elem1: "foam", elem2: "carbon_dioxide" }, acid: { elem1: "carbon_dioxide", elem2: "salt_water" } } });
food("yogurt", { color: "#f7f0e1", behavior: "STURDY", density: 1050, tempHigh: 100, stateHigh: "steam", tempLow: -5, stateLow: "frozen_yogurt" });
food("frozen_yogurt", { color: "#e6e0d1", behavior: "STURDY", category: "states", temp: -10, tempHigh: 0, stateHigh: "yogurt" });
food("ice_cream", { color: ["#fff5e8", "#ffb3c6", "#7a4a2a"], behavior: "STURDY", temp: -10, tempHigh: 15, stateHigh: "cream" });
food("beans", { color: ["#8a3a1e", "#6b2a14"], density: 800, tempHigh: 100, stateHigh: "cooked_beans", tick(p) { if (onSoil(p) && rand() < 0.002) { changePixel(p, "vine"); } } });
food("cooked_beans", { color: "#a85432", category: "states", tick(p) { if (rand() < 0.0005) emit(p, "stench"); } });

// ============================================================
//  MACHINES
// ============================================================
def("wire", { color: "#4d0a03", behavior: "WALL", category: "machines", density: 8960, conduct: 1, insulate: false, chargeCD: 5, tempHigh: 1085, stateHigh: "molten_copper", desc: "Conducts electricity." });
def("battery", { color: "#9c6c25", behavior: "WALL", category: "machines", density: 4449, hardness: 0.8, tempHigh: 1455, stateHigh: ["molten_steel", "explosion", "acid_gas"],
  tick(p) { for (const n of neighbors4(p)) chargePixel(n); }, desc: "Powers adjacent conductors every tick." });
function clonerTick(chance, needCharge) {
  return function (p) {
    if (!p.clone) {
      for (const n of neighbors4(p)) { const ne = E(n); if (!ne.isCloner && !ne.tool && n.element !== "wire") { p.clone = n.element; p.temp = n.temp; break; } }
      return;
    }
    if (needCharge) return;
    cloneAround(p, chance);
  };
}
// fill every empty side with the cloned element, at the cloner temperature
function cloneAround(p, chance) {
  for (const [dx, dy] of ADJ4) {
    if (!isEmpty(p.x + dx, p.y + dy) || (chance < 1 && rand() > chance)) continue;
    const c = createPixel(p.clone, p.x + dx, p.y + dy);
    if (c) c.temp = p.temp;
  }
}
def("cloner", { color: "#dddd00", behavior: "WALL", category: "machines", hardness: 1, isCloner: true, tick: clonerTick(1), desc: "Clones the first element that touches it." });
def("slow_cloner", { color: "#888800", behavior: "WALL", category: "machines", hardness: 1, isCloner: true, tick: clonerTick(0.05) });
def("e_cloner", { color: "#dd8800", behavior: "WALL", category: "machines", hardness: 1, isCloner: true, conduct: 1, tick: clonerTick(0, true), onCharge(p) { if (p.clone) cloneAround(p, 1); }, desc: "Clones only when charged." });
def("floating_cloner", { color: "#c6c600", category: "machines", hardness: 1, isCloner: true, state: "solid",
  tick(p, e) { clonerTick(0.2)(p); if (rand() < 0.05) tryWalk(p, p.x + randInt(-1, 1), p.y + randInt(-1, 1)); } });
def("sensor", { color: "#bebfa3", behavior: "WALL", category: "machines", conduct: 1,
  tick(p) { const hit = neighbors4(p).some(n => !E(n).conduct && n.element !== "sensor"); if (hit) for (const n of neighbors4(p)) if (E(n).conduct && n.element !== "sensor") chargePixel(n); }, desc: "Sends a charge when something touches it." });
def("heater", { color: "#881111", behavior: "WALL", category: "machines", insulate: true, tick(p) { for (const n of neighbors4(p)) if (n.element !== "heater") n.temp += 2; }, desc: "Heats neighbors." });
def("cooler", { color: "#111188", behavior: "WALL", category: "machines", insulate: true, tick(p) { for (const n of neighbors4(p)) if (n.element !== "cooler") n.temp -= 2; }, desc: "Cools neighbors." });
def("super_heater", { color: "#dd1111", behavior: "WALL", category: "machines", insulate: true, tick(p) { for (const n of neighbors4(p)) if (n.element !== "super_heater") n.temp += 10; } });
def("freezer", { color: "#1111dd", behavior: "WALL", category: "machines", insulate: true, tick(p) { for (const n of neighbors4(p)) if (n.element !== "freezer") n.temp -= 10; } });
def("burner", { color: "#d6baa9", behavior: "WALL", category: "machines", tick(p) { if (rand() < 0.5 && isEmpty(p.x, p.y - 1)) createPixel("fire", p.x, p.y - 1); }, desc: "Emits a constant flame." });
def("pipe", { color: "#414c4f", behavior: "WALL", category: "machines", hardness: 0.8,
  tick(p) {
    if (!p.stored) {
      const n = pixelAt(p.x + randInt(-1, 1), p.y + randInt(-1, 1));
      if (n && n !== p && n.element !== "pipe" && E(n).state !== "solid" && !E(n).immovable && rand() < 0.3) { p.stored = n.element; p.stemp = n.temp; removePixel(n); }
      return;
    }
    const [dx, dy] = pick(ADJ4);
    const t = pixelAt(p.x + dx, p.y + dy);
    if (t && t.element === "pipe" && !t.stored) { t.stored = p.stored; t.stemp = p.stemp; p.stored = null; }
    else if (t === null && rand() < 0.2 && neighbors4(p).filter(n => n.element === "pipe").length <= 1) { const np = createPixel(p.stored, p.x + dx, p.y + dy); if (np) np.temp = p.stemp; p.stored = null; }
  },
  render(p) { return p.stored ? mix(p.c, elements[p.stored]._colors[0], 0.6) : p.c; }, desc: "Carries liquids, gases and powders to its open ends." });
def("filter", { color: "#599fc2", behavior: "WALL", category: "machines", hardness: 0.8,
  tick(p) { for (const [dx, dy] of ADJ4) { const n = pixelAt(p.x + dx, p.y + dy); if (n && E(n).state === "liquid" && isEmpty(p.x - dx, p.y - dy) && dy <= 0 && rand() < 0.3) { movePixel(n, p.x - dx, p.y - dy); break; } } }, desc: "Lets liquids pass through, blocks everything else." });
def("gate", { color: "#454545", behavior: "WALL", category: "machines", conduct: 1,
  onCharge(p) { p.open = tick; }, render(p) { return tick - (p.open ?? -99) < 15 ? [30, 30, 30] : p.c; },
  tick(p) { if (tick - (p.open ?? -99) < 15) { const a = pixelAt(p.x, p.y - 1); if (a && E(a).state !== "solid" && isEmpty(p.x, p.y + 1)) movePixel(a, p.x, p.y + 1); } }, desc: "Lets things fall through while charged." });
def("mixer", { color: ["#b1a87c", "#b8b7a7"], behavior: "WALL", category: "machines",
  tick(p) { const a = pixelAt(p.x + randInt(-2, 2), p.y + randInt(-2, 2)), b = pixelAt(p.x + randInt(-2, 2), p.y + randInt(-2, 2)); if (a && b && a !== b && a !== p && b !== p && !E(a).immovable && !E(b).immovable && E(a).behavior !== "WALL" && E(b).behavior !== "WALL") swapPixels(a, b); } });
def("grinder", { color: "#7a7a7a", behavior: "WALL", category: "machines", hardness: 1,
  tick(p) { for (const n of neighbors4(p)) { const ne = E(n); if (ne.breakInto !== undefined && n.element !== "grinder" && rand() < 0.1) changePixel(n, ne.breakInto, false); } }, desc: "Grinds things into pieces." });
def("fuse", { color: "#825d38", behavior: "WALL", category: "machines", burn: 100, burnTime: 15, burnInto: null, tempHigh: 200, stateHigh: "fire", conduct: 1, onCharge(p) { ignite(p); } });
def("e_wall", { color: "#4f4f4f", behavior: "WALL", category: "machines", hardness: 1, conduct: 1, noVariance: true, render(p) { return p.charge || p.chargeCD ? [140, 140, 50] : p.c; } });
def("pusher", { color: "#7d7275", behavior: "WALL", category: "machines",
  tick(p) { for (const [dx, dy] of ADJ4) { const n = pixelAt(p.x + dx, p.y + dy); if (n && n.element !== "pusher" && E(n).behavior !== "WALL" && isEmpty(n.x + dx, n.y + dy) && rand() < 0.3) movePixel(n, n.x + dx, n.y + dy); } }, desc: "Pushes pixels away." });
let portalCache = { tick: -1, list: [] };
def("portal_in", { color: "#ff9a00", behavior: "WALL", category: "machines", hardness: 1, conduct: 1,
  tick(p) {
    if (portalCache.tick !== tick) { portalCache = { tick, list: pixels.filter(q => q.element === "portal_out" && !q.del) }; }
    if (!portalCache.list.length) return;
    for (const n of neighbors4(p)) {
      if (n.element === "portal_in" || E(n).behavior === "WALL") continue;
      const out = pick(portalCache.list);
      const d = randomEmptyNeighbor(out, ADJ4);
      if (d) { movePixel(n, out.x + d[0], out.y + d[1]); break; }
    }
    if (p.charge) for (const o of portalCache.list) for (const n of neighbors4(o)) if (E(n).conduct && n.element !== "portal_out") chargePixel(n);
  } });
def("portal_out", { color: "#00a2ff", behavior: "WALL", category: "machines", hardness: 1, conduct: 1 });
for (const [n, c] of [["led_r", [255, 0, 0]], ["led_g", [0, 255, 0]], ["led_b", [0, 0, 255]]]) {
  def(n, { color: toHex(c.map(v => v * 0.3)), behavior: "WALL", category: "machines", conduct: 1, density: 2500, breakInto: "glass_shard", tempHigh: 1500, stateHigh: "molten_glass", onCharge(p) { p.lit = tick; },
    render(p) { return tick - (p.lit ?? -99) < 8 ? c : p.c; }, glowLit: true });
}
def("light_bulb", { color: "#a8a897", behavior: "WALL", category: "machines", conduct: 1, density: 2500, breakInto: "glass_shard", tempHigh: 1500, stateHigh: "molten_glass",
  onCharge(p) { p.lit = tick; for (const [dx, dy] of ADJ4) createPixel("light", p.x + dx, p.y + dy); }, render(p) { return tick - (p.lit ?? -99) < 8 ? [255, 255, 180] : p.c; }, glowLit: true });
def("pressure_plate", { color: "#8a8a84", behavior: "WALL", category: "machines", conduct: 1,
  tick(p) { const a = pixelAt(p.x, p.y - 1); if (a && E(a).behavior !== "WALL" && a.element !== "pressure_plate") for (const n of neighbors4(p)) if (E(n).conduct && n.element !== "pressure_plate") chargePixel(n); } });

// ============================================================
//  SPECIAL
// ============================================================
def("random", { color: ["#3e5f8a", "#a334ec", "#ea96f9", "#a6ecf6", "#70ebc8", "#d9286b", "#7eed91", "#a18b30"], category: "special",
  onCreate(p) { const opts = Object.values(elements).filter(e => !e.hidden && !e.tool && e.category !== "states" && e.category !== "tools" && !e.placeOnce && e.name !== "random" && e.name !== "human"); changePixel(p, pick(opts).name); }, desc: "Becomes a random element." });
def("text", { color: "#ffffff", category: "special", placeOnce: true, onPlace(x, y) { UI.placeText(x, y); }, desc: "Writes text with wall pixels." });
def("void", { color: "#262626", behavior: "WALL", category: "special", hardness: 2, tick(p) { for (const n of neighbors4(p)) if (n.element !== "void" && (E(n).hardness ?? 0) < 2) removePixel(n); }, desc: "Deletes anything that touches it." });
def("sun", { color: "#ffffbd", behavior: "WALL", category: "special", fixedTemp: 5504, glow: true, hardness: 1, tick(p) { if (rand() < 0.01) emit(p, "light"); }, desc: "Extremely hot." });
def("torch", { color: "#d68542", behavior: "WALL", category: "special", temp: 600, tempLow: -273, stateLow: "wood", tick(p) { if (isEmpty(p.x, p.y - 1)) { const f = createPixel("fire", p.x, p.y - 1); if (f) f.temp = Math.max(p.temp, 600); } p.temp = Math.max(p.temp, 600); } });
def("spout", { color: "#606378", behavior: "WALL", category: "special", hardness: 1, tick(p) { emit(p, "water", 0.5, [[0, 1], [1, 0], [-1, 0]]); } });
def("filler", { color: "#ae4cd9", behavior: "WALL", category: "special", tick(p) { for (const [dx, dy] of ADJ4) if (isEmpty(p.x + dx, p.y + dy)) createPixel("filler", p.x + dx, p.y + dy); }, desc: "Fills any empty space." });
def("lattice", { color: "#cb4cd9", behavior: "WALL", category: "special", hardness: 0.5, onCreate(p) { if ((p.x + p.y) % 2) removePixel(p); } });
def("balloon", { color: ["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff", "#ffa500"], behavior: "ANTIPOWDER", category: "special", density: 0.164, state: "solid", noVariance: true, burn: 100, burnTime: 1, burnInto: "helium", breakInto: "helium", tempHigh: 120, stateHigh: "helium" });
def("udder", { color: "#ecb3f7", behavior: "WALL", category: "special", tick(p) { if (rand() < 0.1 && isEmpty(p.x, p.y + 1)) createPixel("milk", p.x, p.y + 1); } });
def("antipowder", { color: "#ebd5a1", behavior: "ANTIPOWDER", category: "special", density: 1850 });
def("antifluid", { color: "#d1dbde", behavior: "ANTILIQUID", category: "special", state: "liquid", density: 1000 });
def("art", { color: "#ffffff", behavior: "WALL", category: "special", onCreate(p) { p.c = parseColor(UI.paintColor); }, desc: "A wall in the paint color." });
def("rainbow", { color: ["#ff0000", "#ff8800", "#ffff00", "#00ff00", "#00ffff", "#0000ff", "#ff00ff"], behavior: "WALL", category: "special",
  render(p) { const h = ((p.x + p.y) * 4 + tick * 3) % 360; return hsl(h, 100, 60); } });
function hsl(h, s, l) { s /= 100; l /= 100; const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l); const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return [f(0) * 255, f(8) * 255, f(4) * 255]; }
def("static", { color: ["#ffffff", "#000000"], behavior: "WALL", category: "special", render() { const v = rand() * 255; return [v, v, v]; } });
// Sample a diagonal band in quarter-cell steps. The clock belongs to the
// simulation, so adjoining strokes line up and pause/step works as expected.
const stripePalettes = new Map();
function borderColor(p, time = tick) {
  const [r, g, b] = p.c;
  const key = (r << 16) | (g << 8) | b;
  let palette = stripePalettes.get(key);
  if (!palette) {
    const base = mix([18, 25, 45], p.c, .16);
    const shine = mix(p.c, [235, 255, 255], .45);
    const stops = [base, base, base, base, mix(base, p.c, .38), p.c, shine, p.c, mix(base, p.c, .4), base];
    palette = Array.from({ length: 40 }, (_, i) => mix(stops[i >> 2], stops[((i >> 2) + 1) % 10], (i % 4) / 4));
    if (stripePalettes.size >= 128) stripePalettes.clear();
    stripePalettes.set(key, palette);
  }
  return palette[((p.x + p.y) * 4 + Math.floor(time * (p.borderSpeed ?? 1))) % 40];
}
def("border", { color: "#00ffff", behavior: "WALL", category: "special", hardness: 1, insulate: true, noVariance: true,
  render: borderColor, desc: "Draw a solid, insulating barrier. Choose a stripe color and speed for each stroke." });
def("gray_goo", { color: "#c0c0c0", behavior: "STURDY", category: "special", density: 21450,
  tick(p) { if (rand() < 0.1) { const [dx, dy] = pick(ADJ4); const n = pixelAt(p.x + dx, p.y + dy); if (n && n.element !== "gray_goo" && (E(n).hardness ?? 0) < 1 && E(n).state !== "gas") changePixel(n, "gray_goo"); } if (rand() < 0.002) changePixel(p, "dust"); },
  desc: "Self-replicating nanobots that consume everything." });
def("malware", { color: ["#43ff00", "#00ff4b"], behavior: "STURDY", category: "special", density: 2000,
  tick(p) { const n = pixelAt(p.x + randInt(-1, 1), p.y + randInt(-1, 1)); if (n && E(n).category === "machines" && rand() < 0.1) changePixel(n, pick(Object.values(elements).filter(e => e.category === "machines")).name); if (rand() < 0.003) removePixel(p); } });
def("virus", { color: "#cc00ff", behavior: "STURDY", category: "special", density: 600,
  tick(p) { if (p.orig && rand() < 0.003) { changePixel(p, p.orig); return; } if (rand() < 0.06) { const n = pixelAt(p.x + randInt(-1, 1), p.y + randInt(-1, 1)); if (n && n.element !== "virus" && E(n).category !== "special" && E(n).state !== "gas") { const o = n.element; changePixel(n, "virus"); n.orig = o; } } } });
def("ice_nine", { color: "#ccffff", behavior: "WALL", category: "special", temp: -100, hardness: 0.5,
  tick(p) { const n = pixelAt(p.x + randInt(-1, 1), p.y + randInt(-1, 1)); if (n && n !== p && ["water", "salt_water", "sugar_water", "dirty_water", "steam", "ice", "snow", "seltzer", "blood"].includes(n.element) && rand() < 0.4) changePixel(n, "ice_nine"); }, desc: "Freezes all water it touches." });
def("strange_matter", { color: ["#a1ff5e", "#5eff9a", "#e3ff5e"], behavior: "POWDER", category: "special", density: 50000,
  tick(p) { if (rand() < 0.15) { const n = pixelAt(p.x + randInt(-1, 1), p.y + randInt(-1, 1)); if (n && n !== p && n.element !== "strange_matter" && (E(n).hardness ?? 0) < 2) changePixel(n, "strange_matter"); } } });
def("antimatter", { color: "#bf32c9", behavior: "GAS", rise: 0, category: "special", density: 1,
  tick(p) { for (const n of neighbors4(p)) if (n.element !== "antimatter" && (E(n).hardness ?? 0) < 2) { removePixel(n); if (rand() < 0.2) explosionQueue.push({ x: p.x, y: p.y, r: 2, fire: "plasma" }); removePixel(p); return; } } });
def("warp", { color: "#3a0045", behavior: "WALL", category: "special", hardness: 2,
  tick(p) { for (const n of neighbors4(p)) { if (n.element === "warp" || E(n).behavior === "WALL") continue; for (let i = 0; i < 10; i++) { const x = randInt(0, W - 1), y = randInt(0, H - 1); if (isEmpty(x, y)) { movePixel(n, x, y); break; } } } }, desc: "Teleports anything that touches it." });
def("midas_touch", { color: ["#ffea00", "#ffd000"], behavior: "POWDER", category: "special", density: 1000,
  tick(p) { for (const n of neighbors4(p)) if (n.element !== "midas_touch" && n.element !== "gold" && (E(n).hardness ?? 0) < 1.5 && E(n).state !== "gas") { changePixel(n, E(n).state === "liquid" ? "molten_gold" : "gold"); if (rand() < 0.3) { changePixel(p, "gold"); return; } } } });
def("loopy", { color: "#eb4034", category: "special", state: "solid", density: 1500,
  tick(p) { if (tryMove(p, p.x, p.y + 1)) return; if (p.y >= H - 1 || pixelAt(p.x, p.y + 1)) { const x = p.x; if (isEmpty(x, 0)) movePixel(p, x, 0); } }, desc: "Falls forever, looping back to the top." });
def("snake", { color: "#54c750", category: "special", state: "solid", density: 1500, noVariance: true,
  tick(p) {
    if (p.g === undefined) { p.g = 8; p.dx = 1; p.dy = 0; }
    if (p.tail) { p.life = (p.life ?? p.tail) - 1; if (p.life <= 0) removePixel(p); return; }
    if (rand() < 0.5) return;
    if (rand() < 0.1) { const d = pick(ADJ4); if (d[0] !== -p.dx || d[1] !== -p.dy) { p.dx = d[0]; p.dy = d[1]; } }
    const nx = p.x + p.dx, ny = p.y + p.dy, ox = p.x, oy = p.y;
    if (!isEmpty(nx, ny)) { const t = pixelAt(nx, ny); if (t && E(t).category === "food") { removePixel(t); p.g++; } else { const d = pick(ADJ4); p.dx = d[0]; p.dy = d[1]; return; } }
    if (isEmpty(nx, ny)) { movePixel(p, nx, ny); createPixel("snake", ox, oy, { tail: p.g, g: 0 }); }
  } });

// ---------- shared reactions ----------
const WET = ["water", "salt_water", "sugar_water", "dirty_water", "seltzer", "soda", "juice", "milk", "vinegar", "blood", "poison", "vaccine", "antidote", "coffee"];
for (const w of WET) {
  elements[w].wetsSoil = true;
  elements.sand.reactions = elements.sand.reactions || {};
  elements.sand.reactions[w] = { elem1: "wet_sand", elem2: null };
  elements.dirt.reactions = elements.dirt.reactions || {};
  elements.dirt.reactions[w] = { elem1: "mud", elem2: null, chance: 0.5 };
}
// Share contact with hot rock, but retain each solution's freezing point,
// evaporation products, density and reactions with other materials.
for (const name of ["water", "salt_water", "sugar_water", "dirty_water", "seltzer"]) {
  elements[name].waterBased = true;
  elements.magma.reactions[name] = elements.magma.reactions.water;
}
elements.dirt.reactions.dead_plant = { elem2: "dirt", chance: 0.01 };
// fire is put out by water-like liquids and spreads into oxygen
for (const n of ["water", "salt_water", "sugar_water", "dirty_water", "soda", "juice", "milk", "seltzer", "foam", "steam", "carbon_dioxide"]) {
  elements[n].extinguish = true;
}
// fire turns to smoke when it touches something that puts it out
elements.fire.reactions = { oxygen: { chance: 0.1, elem2: null }, smoke: { chance: 0.1, elem2: null } };
for (const n of ["water", "salt_water", "sugar_water", "dirty_water", "seltzer", "soda", "foam", "steam", "carbon_dioxide", "nitrogen"]) {
  elements.fire.reactions[n] = { elem1: "smoke" };
}
