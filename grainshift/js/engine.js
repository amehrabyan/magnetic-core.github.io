"use strict";
// ============================================================
//  Sandbox engine: grid, pixels, physics, heat, fire, power
//  Movement, heat, burning, electricity and explosions follow
//  the same rules as the original game.
// ============================================================

const elements = {};
const CATEGORIES = ["land", "liquids", "life", "powders", "solids", "energy", "weapons", "gases", "food", "machines", "special"];

let W = 0, H = 0;
let grid = [];          // flat array, x + y*W -> pixel | null
let pixels = [];        // live pixel list
let tick = 0;
let explosionQueue = [];
const settings = {
  tps: 30, view: 1, units: "C", airTemp: 20, airDensity: 1.225, absZero: -273.15, heatLoss: false, burning: true,
  border: "solid", bg: "#0c1020", fancy: true, canvasSize: "medium", resetWarning: true, invertScroll: true, showTicks: false, limitless: false,
  pixelSize: 6,
};

const rand = Math.random;
const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = a => a[Math.floor(rand() * a.length)];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const ADJ4 = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const ADJ8 = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
const DIAG = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
const adjShuffle = ADJ4.map(c => c.slice()), diagShuffle = DIAG.map(c => c.slice());

function def(name, o) { o.name = name; elements[name] = o; return o; }

// ---------- color helpers ----------
function parseColor(c) {
  if (Array.isArray(c)) return c;
  if (c[0] === "#") {
    if (c.length === 4) c = "#" + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
    const n = parseInt(c.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = c.match(/\d+/g);
  return [+m[0], +m[1], +m[2]];
}
const toHex = c => "#" + c.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function pickColor(e, from) {
  const base = from ? parseColor(pick([].concat(from))) : pick(e._colors);
  if (e.noVariance) return base.slice();
  const v = (rand() - 0.5) * (e.variance ?? 14);
  return [clamp(base[0] + v, 0, 255), clamp(base[1] + v, 0, 255), clamp(base[2] + v, 0, 255)];
}

// ---------- grid access ----------
const inBounds = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
function pixelAt(x, y) {
  if (x < 0 || y < 0 || x >= W || y >= H) return undefined;
  return grid[x + y * W];
}
const isEmpty = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !grid[x + y * W];
const elemAt = (x, y) => { const p = pixelAt(x, y); return p ? p.element : null; };
const E = p => elements[p.element];

function initGrid(w, h, withFrame = settings.border === "destroyable") {
  W = w; H = h;
  if (typeof relations !== "undefined") relations.clear();
  grid = new Array(W * H).fill(null);
  pixels = [];
  explosionQueue = [];
  if (withFrame) addFrame();
}

// A breakable rim uses real cells, so the ordinary editing tools, blasts
// and collisions all see exactly the same openings.
function addFrame() {
  for (let x = 0; x < W; x++) {
    createPixel("canvas_edge", x, 0);
    createPixel("canvas_edge", x, H - 1);
  }
  for (let y = 1; y < H - 1; y++) {
    createPixel("canvas_edge", 0, y);
    createPixel("canvas_edge", W - 1, y);
  }
}
const onEdge = p => p.x === 0 || p.y === 0 || p.x === W - 1 || p.y === H - 1;
function padGrid(delta) {
  W += 2 * delta;
  H += 2 * delta;
  grid = new Array(W * H).fill(null);
  for (const p of pixels) {
    if (p.del) continue;
    p.x += delta;
    p.y += delta;
    grid[p.x + p.y * W] = p;
  }
}
function setBorderMode(mode) {
  if (mode === settings.border) return;
  if (mode === "destroyable") {
    // Surround even a completely full pool without displacing any material.
    padGrid(1);
    addFrame();
  } else if (settings.border === "destroyable") {
    for (const p of pixels) if (p.element === "canvas_edge" && onEdge(p)) removePixel(p);
    // Keep the extra space if a player has built in a hole in the frame.
    if (W > 2 && H > 2 && !pixels.some(p => !p.del && onEdge(p))) padGrid(-1);
  }
  settings.border = mode;
}

function createPixel(name, x, y, props) {
  if (!inBounds(x, y) || grid[x + y * W]) return null;
  const e = elements[name];
  if (!e) return null;
  const p = { element: name, x, y, temp: e.temp ?? settings.airTemp, start: tick, c: pickColor(e) };
  if (e.properties) Object.assign(p, structuredClone(e.properties));
  if (props) Object.assign(p, props);
  if (e.burning) { p.burning = true; p.burnStart = tick; }
  grid[x + y * W] = p;
  pixels.push(p);
  if (e.onCreate) e.onCreate(p);
  return p;
}

function deletePixel(x, y) {
  const p = pixelAt(x, y);
  if (p) { p.del = true; grid[x + y * W] = null; }
}
const removePixel = p => { if (!p.del) deletePixel(p.x, p.y); };

// Turn a pixel into another element. "explosion" and null are special.
function changePixel(p, name, changeTemp = true) {
  if (p.del) return;
  if (Array.isArray(name)) name = pick(name);
  if (name === null || name === undefined) { if (name === null) removePixel(p); return; }
  if (name === "explosion") { explodePixel(p); return; }
  const e = elements[name];
  if (!e) return;
  const old = p.element;
  if (old === "border") delete p.borderSpeed;
  p.element = name;
  p.c = pickColor(e);
  p.start = tick;
  if (changeTemp && e.temp !== undefined) p.temp = e.temp;
  if (e.burning) { p.burning = true; p.burnStart = tick; }
  else if (p.burning && !e.burn) { p.burning = false; }
  for (const k of ["g", "dir", "dx", "dy", "panic", "life", "clone", "dead", "h", "fuel", "launched", "flow", "drop", "painted"]) delete p[k];
  if (e.properties) Object.assign(p, structuredClone(e.properties));
  if (e.onCreate && old !== name) e.onCreate(p);
}

// Blow up right now (contact bombs, fireballs, explosives that get shocked).
function explodeNow(p) {
  if (p.del) return;
  const e = E(p);
  removePixel(p);
  explodeAt(p.x, p.y, e.explosionRadius ?? 10, e.explosionFire, e.explosionHeat);
}
// Turn a pixel into an explosion pixel that detonates next tick with the source's radius.
function explodePixel(p) {
  if (p.del || p.element === "explosion") return;
  const e = E(p);
  p.element = "explosion";
  p.start = tick;
  p.burning = false;
  p.radius = e.explosionRadius ?? 10;
  p.fire = e.explosionFire;
  p.heat = e.explosionHeat;
  p.c = pickColor(elements.explosion);
}

function movePixel(p, x, y) {
  grid[p.x + p.y * W] = null;
  p.x = x; p.y = y;
  grid[x + y * W] = p;
}
function swapPixels(a, b) {
  const ax = a.x, ay = a.y;
  a.x = b.x; a.y = b.y; b.x = ax; b.y = ay;
  grid[a.x + a.y * W] = a; grid[b.x + b.y * W] = b;
}

const isFluid = e => e.state === "liquid" || e.state === "gas";
// Which states a pixel may sink into, by density (same table as the original).
const DENSITY_SWAPS = { solid: { liquid: true, gas: true }, liquid: { liquid: true, gas: true }, gas: { gas: true } };

// ---------- reactions (they happen when one pixel tries to move into another) ----------
function reactPixels(p1, p2) {
  const r = E(p1).reactions[p2.element];
  if (r.tempMin !== undefined && p1.temp < r.tempMin) return false;
  if (r.chance !== undefined && rand() > r.chance) return false;
  if (r.tempMax !== undefined && p1.temp > r.tempMax) return false;
  if (r.charged && !p1.charge && !p2.charge) return false;
  if (r.y && (p1.y < r.y[0] || p1.y > r.y[1])) return false;
  const color = c => parseColor(Array.isArray(c) ? pick(c) : c).map(v => clamp(v + (rand() - 0.5) * 14, 0, 255));
  if ("elem1" in r) setElem(p1, r.elem1);
  if (r.temp1 && !p1.del) { p1.temp += r.temp1; tempCheck(p1); }
  if (r.color1 && !p1.del) p1.c = color(r.color1);
  if ("elem2" in r) setElem(p2, r.elem2);
  if (r.temp2 && !p2.del) { p2.temp += r.temp2; tempCheck(p2); }
  if (r.color2 && !p2.del) p2.c = color(r.color2);
  if (r.burn2 && !p2.del) ignite(p2);
  if (r.func) r.func(p1, p2);
  return "elem1" in r || "elem2" in r;
}
function tryReact(p, t) {
  const pr = E(p).reactions;
  if (pr && pr[t.element] && reactPixels(p, t)) return true;
  if (p.del || t.del) return true;
  const tr = E(t).reactions;
  if (tr && tr[p.element] && !tr[p.element].oneway && reactPixels(t, p)) return true;
  return p.del || t.del;
}
function setElem(p, v) {
  if (p.del) return;
  if (Array.isArray(v)) v = pick(v);
  if (v === null) removePixel(p);
  else if (v !== undefined && v !== p.element) changePixel(p, v, true);
}

// Move into empty space, react with what's there, or sink into a lighter fluid.
function tryMove(p, x, y) {
  if (p.del) return false;
  if (p.drag) return true;
  if (x < 0 || y < 0 || x >= W || y >= H) {
    const b = settings.border;
    if ((b === "void" || b === "destroyable") && (E(p).hardness ?? 0) < 1) { removePixel(p); return true; }
    if (b !== "loop" && !(b === "loopx" && y >= 0 && y < H)) return false;
    // Wrap both axes in one move, including a diagonal through a corner.
    x = ((x % W) + W) % W;
    y = ((y % H) + H) % H;
    if (grid[x + y * W]) return false;
    movePixel(p, x, y);
    return true;
  }
  // A one-cell diagonal Border is a continuous barrier. Do not squeeze
  // between its two touching corners, even if the destination is empty.
  if (x !== p.x && y !== p.y && grid[x + p.y * W]?.element === "border" &&
      grid[p.x + y * W]?.element === "border") return false;
  const t = grid[x + y * W];
  if (!t) { movePixel(p, x, y); return true; }
  if (t.element === p.element && !E(p).reactions?.[p.element]) return false;
  if (tryReact(p, t)) return true;
  const e = E(p), te = E(t);
  if (y > p.y && !t.drag && t._r === undefined && te.movable && te.name === "ice" && e.state === "liquid" && e.density > te.density) {
    swapPixels(p, t);
    return true;
  }
  if (y > p.y && !t.drag && t._r === undefined && e !== te && te.movable && DENSITY_SWAPS[e.state]?.[te.state] && e.density > te.density) {
    if (rand() < (e.density - te.density) / (e.density + te.density)) { swapPixels(p, t); return true; }
  }
  return false;
}
// Movement for creatures: empty cells or gases only.
function tryWalk(p, x, y) {
  const t = pixelAt(x, y);
  if (t === undefined) return false;
  if (!t) { movePixel(p, x, y); return true; }
  if (tryReact(p, t)) return !p.del && false;
  if (E(t).state === "gas" && E(t).movable) { swapPixels(p, t); return true; }
  return false;
}
const isOpen = (x, y) => { const t = pixelAt(x, y); return t === null || (t && E(t).state === "gas"); };

// Lighter-than-air pixels float up (chance grows with the density difference).
function doAirDensity(p, e) {
  const d = e.density, air = settings.airDensity;
  if (d < air && e.movable && e.state === "gas" && !e.ignoreAir && rand() < (air - d) / (air + d)) tryMove(p, p.x, p.y - 1);
}

// ---------- behaviors ----------
const BEHAVIORS = {
  WALL() { },
  POWDER(p) {
    if (tryMove(p, p.x, p.y + 1)) return;
    if (rand() < 0.5) { if (!tryMove(p, p.x + 1, p.y + 1)) tryMove(p, p.x - 1, p.y + 1); }
    else if (!tryMove(p, p.x - 1, p.y + 1)) tryMove(p, p.x + 1, p.y + 1);
  },
  STURDY(p) { tryMove(p, p.x, p.y + 1); },
  // falls straight down unless wedged between two solid neighbours
  SUPPORT(p) {
    const l = pixelAt(p.x - 1, p.y), r = pixelAt(p.x + 1, p.y);
    const holds = n => n && !DENSITY_SWAPS[E(p).state]?.[E(n).state];
    if (holds(l) && holds(r)) return;
    tryMove(p, p.x, p.y + 1);
  },
  LIQUID(p, e) {
    // A stream stays together in free fall. Only accelerate into empty cells
    // so even a one-cell ledge or reactive surface always gets a contact.
    const thin = e.flowRate === 1;
    const below = isEmpty(p.x, p.y + 1);
    if (tryMove(p, p.x, p.y + 1)) {
      if (below) {
        p.drop = (p.drop || 0) + 1;
        if (thin && p.drop >= 3 && isEmpty(p.x, p.y + 1)) movePixel(p, p.x, p.y + 1);
      }
      return;
    }
    // The front of a falling stream slows on impact. The connected jet
    // behind it is still moving and must not be pulled sideways into the pool.
    const ahead = pixelAt(p.x, p.y + 1);
    if (p.drop && ahead?.element === p.element && ahead.drop && !ahead.drag && ahead._r === undefined) return;
    if (thin && p.drop >= 4) p.splash = tick;
    if (p.drop) p.drop = 0;
    if (!thin && rand() > e.flowRate) return;
    const dir = p.flow || (rand() < 0.5 ? 1 : -1);
    if (tryMove(p, p.x + dir, p.y + 1) || tryMove(p, p.x - dir, p.y + 1)) return;
    const pressure = elemAt(p.x, p.y - 1) === p.element;
    for (let side = 0; side < 2; side++) {
      const d = side ? -dir : dir;
      const x = p.x;
      // Follow the pool surface to its lower edge, even across a wide shelf.
      // On solid ground a shallow puddle can stop once it is a few cells
      // from a ledge. Only move across empty cells on the way there.
      if (!pressure && isEmpty(x + d, p.y)) {
        let foundDrop = false;
        const rim = settings.border === "destroyable" && p.y === H - 2;
        for (let tx = x + d; tx >= 0 && tx < W; tx += d) {
          // Look through the rest of the draining stream so that the next
          // drop can follow it. Actual movement below still requires space.
          const next = grid[tx + p.y * W];
          if (next && !(rim && next.element === p.element)) break;
          const floor = pixelAt(tx, p.y + 1);
          if (floor === null || (rim && (tx === 0 || tx === W - 1))) {
            foundDrop = true;
            break;
          }
          // Follow the rim all the way to an opening, even for the last
          // shallow layer. A patch or another wall still stops the search.
          if (Math.abs(tx - x) >= 4 && floor?.element !== p.element && floor?.element !== "canvas_edge") break;
        }
        if (!foundDrop) continue;
      }
      if (tryMove(p, x + d, p.y)) {
        if (p.del || p.element !== e.name || p.x !== x + d) return;
        p.flow = d;
        // Stop at the first drop. Never jump across a barrier or another fluid.
        for (let i = 1; thin && i < (pressure ? 2 : 4) && !isEmpty(p.x, p.y + 1) && isEmpty(p.x + d, p.y); i++) {
          movePixel(p, p.x + d, p.y);
        }
        return;
      }
    }
  },
  GAS(p) {
    shuffle(adjShuffle);
    for (const [dx, dy] of adjShuffle) if (tryMove(p, p.x + dx, p.y + dy)) return;
    shuffle(diagShuffle);
    for (const [dx, dy] of diagShuffle) if (tryMove(p, p.x + dx, p.y + dy)) return;
  },
  ANTIPOWDER(p) {
    if (tryMove(p, p.x, p.y - 1)) return;
    const d = rand() < 0.5 ? -1 : 1;
    if (!tryMove(p, p.x + d, p.y - 1)) tryMove(p, p.x - d, p.y - 1);
  },
  ANTILIQUID(p) {
    for (const dx of shuffle([1, 0, -1])) if (tryMove(p, p.x + dx, p.y - 1)) return;
    const d = rand() < 0.5 ? -1 : 1;
    if (!tryMove(p, p.x + d, p.y)) tryMove(p, p.x - d, p.y);
  },
  FLY(p, e) {
    if (rand() > (e.speed ?? 0.5)) return;
    if (p.dir === undefined) p.dir = rand() < 0.5 ? -1 : 1;
    if (rand() < 0.05) p.dir = -p.dir;
    const dy = randInt(-1, 1) + (p.y < 4 ? 1 : 0);
    if (!tryWalk(p, p.x + p.dir, p.y + dy)) p.dir = -p.dir;
  },
  CRAWL(p, e) {
    if (isOpen(p.x, p.y + 1) && !(e.climb && hasSolidSide(p))) { tryMove(p, p.x, p.y + 1); return; }
    if (rand() > (e.speed ?? 0.3)) return;
    if (p.dir === undefined) p.dir = rand() < 0.5 ? -1 : 1;
    if (rand() < 0.02) p.dir = -p.dir;
    if (tryWalk(p, p.x + p.dir, p.y)) return;
    if (p.del) return;
    if (tryWalk(p, p.x + p.dir, p.y - 1)) return;
    if (e.climb && tryWalk(p, p.x, p.y - 1)) return;
    p.dir = -p.dir;
  },
  SWIM(p, e) {
    const inWater = n => n && E(n).state === "liquid";
    if (!ADJ4.some(([dx, dy]) => inWater(pixelAt(p.x + dx, p.y + dy)))) {
      p.dry = (p.dry || 0) + 1;
      BEHAVIORS.POWDER(p);
      if (p.dry > 200 && e.dryInto !== undefined) changePixel(p, e.dryInto);
      return;
    }
    p.dry = 0;
    if (rand() > (e.speed ?? 0.4)) return;
    if (p.dir === undefined) p.dir = rand() < 0.5 ? -1 : 1;
    if (rand() < 0.04) p.dir = -p.dir;
    const t = pixelAt(p.x + p.dir, p.y + randInt(-1, 1));
    if (t && E(t).state === "liquid") { if (!tryReact(p, t)) swapPixels(p, t); }
    else { if (t) tryReact(p, t); p.dir = -p.dir; }
  },
};
function hasSolidSide(p) {
  for (const dx of [1, -1]) {
    const t = pixelAt(p.x + dx, p.y);
    if (t && E(t).state === "solid") return true;
  }
  return false;
}

// ---------- burning ----------
function ignite(p) {
  if (!p.burning && E(p).burn && !E(p).noBurn) { p.burning = true; p.burnStart = tick; }
}
function doBurning(p, e) {
  if (!settings.burning) return;
  if (p.burnStart === undefined) p.burnStart = tick;
  if (!e.insulate) p.temp += 1;
  if (p.temp < 0) { p.burning = false; return; }
  for (const [dx, dy] of ADJ4) {
    const n = pixelAt(p.x + dx, p.y + dy);
    if (!n) continue;
    const ne = E(n);
    if (ne.burn !== undefined && !n.burning && Math.floor(rand() * 100) < ne.burn) ignite(n);
    if (ne.extinguish && !e.burning && !e.noExtinguish) { p.burning = false; return; }
  }
  const bt = e.burnTime ?? 200;
  if (tick - p.burnStart > bt && Math.floor(rand() * 100) < (e.burn || 10) && !(e.burnTime === undefined && (e.hardness ?? 0) >= 1)) {
    const makesFire = e.burnInto === undefined;
    changePixel(p, makesFire ? "fire" : e.burnInto);
    if (!p.del && makesFire && e.fireColor) p.c = pickColor(elements.fire, e.fireColor);
  } else if (rand() < 0.1 && !e.isFire && e.fireElement !== null) {
    const fy = isEmpty(p.x, p.y - 1) ? p.y - 1 : isEmpty(p.x, p.y + 1) ? p.y + 1 : null;
    if (fy !== null) {
      const f = createPixel(e.fireElement || "fire", p.x, fy);
      if (f) { f.temp = p.temp; if (e.fireColor) f.c = pickColor(elements[f.element], e.fireColor); }
    }
  }
}

// ---------- heat ----------
function doHeat(p, e) {
  if (e.fixedTemp !== undefined) p.temp = e.fixedTemp;
  if (settings.heatLoss && p.temp !== settings.airTemp) {
    for (const [dx, dy] of ADJ4) if (isEmpty(p.x + dx, p.y + dy)) { p.temp = (settings.airTemp + p.temp * 10) / 11; break; }
  }
  // average temperature with the right and bottom neighbours
  for (let i = 0; i < 2; i++) {
    const x = p.x + (i === 0 ? 1 : 0), y = p.y + (i === 0 ? 0 : 1);
    if (x >= W || y >= H) continue;
    const n = grid[x + y * W];
    if (!n || n.temp === p.temp) continue;
    const ne = E(n);
    if (ne.insulate) continue;
    // Resolve the contact before heat exchange can boil the drop or freeze
    // the melt. This also covers stationary and side-by-side pixels.
    if ((e.name === "magma" && (ne.waterBased || ne.name === "ice")) ||
        (ne.name === "magma" && (e.waterBased || e.name === "ice"))) {
      tryReact(p, n);
      return;
    }
    // Slow the exchange through ice so it bobs to the surface before melting.
    if (e.name === "ice" || ne.name === "ice") {
      const delta = (p.temp - n.temp) * 0.008;
      if (e.fixedTemp === undefined) p.temp -= delta;
      if (ne.fixedTemp === undefined) n.temp += delta;
      tempCheck(n);
      continue;
    }
    const avg = (p.temp + n.temp) / 2;
    p.temp = avg; n.temp = avg;
    if (ne.fixedTemp !== undefined) n.temp = ne.fixedTemp;
    if (e.fixedTemp !== undefined) p.temp = e.fixedTemp;
    tempCheck(n);
  }
}
function tempCheck(p) {
  if (p.del) return;
  if (p.temp < settings.absZero) p.temp = settings.absZero;
  const e = E(p);
  if (e.name === "sand" && p.temp >= 700 && p.temp < e.tempHigh) toState(p, "sandstone");
  else if (e.tempHigh !== undefined && p.temp >= e.tempHigh) toState(p, e.stateHigh);
  else if (e.tempLow !== undefined && p.temp <= e.tempLow) toState(p, e.stateLow);
}
function toState(p, s) {
  if (Array.isArray(s)) s = pick(s);
  if (s === undefined) return;
  if (s === null) { removePixel(p); return; }
  changePixel(p, s, false);
}

// ---------- electricity ----------
function chargePixel(p, amount = 1) {
  const con = E(p).conduct;
  if (con !== undefined && rand() < con && !p.charge && !p.chargeCD) { p.charge = amount; p.chargeTick = tick; }
}
function doElectric(p, stepN) {
  if (p.chargeTick === tick && !stepN) return;
  if (p.charge) {
    const e = E(p);
    if (e.onCharge) { e.onCharge(p); if (p.del) return; }
    p.charge = Math.round((p.charge - 0.2) * 100) / 100;
    for (const [dx, dy] of ADJ4) {
      const n = pixelAt(p.x + dx, p.y + dy);
      if (!n || n.charge || n.chargeCD) continue;
      const con = E(n).conduct;
      if (con === undefined) continue;
      if (rand() < con) { n.charge = 1; n.chargeTick = tick; doElectric(n, (stepN || 2) - 1); }
      else if (!E(n).insulate) { n.temp += p.charge / 4; tempCheck(n); }
    }
    if (p.charge <= 0) {
      p.charge = 0;
      const con = E(p).conduct ?? 0;
      p.chargeCD = Math.round(4 + 4 * (1 - con)) || 4;
    }
  } else if (p.chargeCD) p.chargeCD--;
}

// ---------- per-tick update ----------
function updatePixel(p) {
  const e = E(p);
  p.done = tick;
  if (e.tick) { e.tick(p, e); if (p.del || p.element !== e.name) return; }
  // grouped pixels move as one structure (see moveRelations) instead of on their own
  if (e.behavior && p._r === undefined && !p.drag) { BEHAVIORS[e.behavior](p, e); if (p.del || p.element !== e.name) return; }
  if (e.movable && e.state === "gas") { doAirDensity(p, e); if (p.del || p.element !== e.name) return; }
  if (p.burning) { doBurning(p, e); if (p.del || p.element !== e.name) return; }
  if (!e.insulate || e.fixedTemp !== undefined) doHeat(p, e);
  tempCheck(p);
  if (p.del) return;
  if (p.charge || p.chargeCD) doElectric(p);
}

function blocksFlow(e, n, below) {
  if (!n) return false;
  if (n.element === e.name) return true;
  const other = E(n);
  return other.flowRate && (!below || other.density >= e.density) &&
    !e.reactions?.[n.element] && !other.reactions?.[e.name];
}

// Recheck the local movement, reaction and heat paths on every tick. A drain,
// a hot neighbor or a lighter liquid underneath immediately wakes the cell.
function settledLiquid(i, p, e) {
  if (p.burning || p.charge || p.chargeCD || p.drop || settings.heatLoss ||
      p.temp >= e.tempHigh || p.temp <= e.tempLow || p.temp < settings.absZero ||
      e.fixedTemp !== undefined || e.reactions?.[p.element]) return false;
  if (!p.x || p.x === W - 1 || p.y === H - 1) return false;
  const below = grid[i + W], right = grid[i + 1];
  return below?.temp === p.temp && right?.temp === p.temp &&
    blocksFlow(e, below, true) && blocksFlow(e, grid[i + W - 1], true) &&
    blocksFlow(e, grid[i + W + 1], true) && blocksFlow(e, grid[i - 1], false) &&
    blocksFlow(e, right, false);
}

// At an exposed edge, pressure from a deeper column displaces liquid along
// the connected row. Take one pixel from the top of each contributing column
// so the pool can widen without leaving holes, adding volume or crossing walls.
function spreadPool(edge, dir, rate) {
  const y = edge.y, row = y * W;
  const reach = Math.ceil(12 + 36 * rate);
  let target = edge.x + dir;
  for (let source = edge.x; Math.abs(source - target) <= reach; source -= dir) {
    if (source < 0 || source >= W || target < 0 || target >= W) break;
    if (grid[row + target] || grid[row + target + W] === null) break;
    const base = grid[row + source];
    if (base?.element !== edge.element || base.drop || base._r !== undefined || base.drag) break;
    let top = base;
    while (top.y > 0) {
      const next = grid[source + (top.y - 1) * W];
      if (next?.element !== edge.element || next.drag || next._r !== undefined || next.start === tick) break;
      top = next;
      if (top.drop) break;
    }
    if (top === base) continue;
    if (top.drop >= 4 && rate === 1) {
      base.splash = tick;
      base.flow = dir;
    }
    movePixel(top, target, y);
    top.drop = 0;
    top.flow = dir;
    target += dir;
  }
}

function levelPools() {
  // Reverse scan direction each tick to keep a central pour symmetrical.
  const dir = tick % 2 ? -1 : 1;
  for (let i = dir > 0 ? W : grid.length - 1; i >= W && i < grid.length; i += dir) {
    const p = grid[i];
    if (!p || p.drop || (grid[i - 1] && grid[i + 1]) || grid[i + W] === null) continue;
    const rate = E(p).flowRate;
    if (!rate || p.start === tick || p.drag || p._r !== undefined || (rate < 1 && rand() > Math.sqrt(rate))) continue;
    if (p.x > 0 && !grid[i - 1]) spreadPool(p, -1, rate);
    if (p.x < W - 1 && !grid[i + 1]) spreadPool(p, 1, rate);
  }
}

// Process free-falling columns bottom up, then shuffle the remaining active
// particles. A full pool no longer allocates or shuffles a copy of every cell.
const activePixels = [];
function step() {
  if (pixels.some(p => p.del)) pixels = pixels.filter(p => !p.del);
  const list = activePixels;
  list.length = 0;
  for (let i = pixels.length ? grid.length - 1 : -1; i >= 0; i--) {
    const p = grid[i];
    if (!p) continue;
    const e = E(p);
    if (p.start === tick && !e.runsWhenNew) continue;
    if (e.flowRate && p._r === undefined && !p.drag) {
      if (grid[i + W] === null) { updatePixel(p); continue; }
      if (settledLiquid(i, p, e)) {
        // Movement can sleep, but foam still pops, soda bubbles and cement sets.
        if (e.tick) { p.done = tick; e.tick(p, e); }
        continue;
      }
    }
    list.push(p);
  }
  shuffle(list);
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    // new pixels wait a tick, except elements whose tick acts right away (rays, flashes, explosions)
    if (!p.del && p.done !== tick && (p.start !== tick || elements[p.element].runsWhenNew)) updatePixel(p);
  }
  if (pixels.length) levelPools();
  if (typeof moveRelations === "function") moveRelations();
  let guard = 0;
  while (explosionQueue.length && guard++ < 400) {
    const ex = explosionQueue.shift();
    explodeAt(ex.x, ex.y, ex.r, ex.fire, ex.heat);
  }
  explosionQueue.length = 0;
  tick++;
}

// ---------- explosions ----------
function breakPixel(p) {
  const e = E(p);
  if (e.onBreak) e.onBreak(p);
  if (e.breakInto === undefined) return;
  const r = Array.isArray(e.breakInto) ? pick(e.breakInto) : e.breakInto;
  if (r === null) removePixel(p); else changePixel(p, r);
}
function explodeAt(cx, cy, r, fire = "fire", heat) {
  fire = fire || "fire";
  const power = r / 10;
  const pickFire = () => Array.isArray(fire) ? pick(fire) : fire;
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
    if (dx * dx + dy * dy > r * r) continue;
    const x = cx + dx, y = cy + dy;
    if (!inBounds(x, y)) continue;
    let damage = 1 - (rand() + Math.floor(Math.sqrt(dx * dx + dy * dy)) / r);
    if (damage < 0) damage = 0;
    damage *= power;
    const p = grid[x + y * W];
    if (!p) {
      if (damage < 0.02) { }
      else if (damage < 0.2) createPixel("smoke", x, y);
      else createPixel(pickFire(), x, y);
      continue;
    }
    const e = E(p);
    if (heat) p.temp += heat;
    if (e.hardness) damage = e.hardness < 1 ? damage * Math.pow(1 - e.hardness, e.hardness) : 0;
    if (damage > 0.9) { changePixel(p, pickFire()); continue; }
    if (damage > 0.25) {
      if (e.breakInto !== undefined || e.onBreak) breakPixel(p);
      else changePixel(p, pickFire());
      continue;
    }
    if (damage > 0.75 && e.burn) ignite(p);
    p.temp += damage * r * power;
    tempCheck(p);
  }
}

// ---------- serialization (undo / saves) ----------
// Save whatever state an element keeps on its pixels, apart from bookkeeping
// that only matters within a tick. A list of fields to keep would silently
// drop the state of any element that is missing from it.
const TRANSIENT = new Set(["del", "done", "drag", "chargeTick", "splash"]);
function serialize() {
  const saved = [];
  for (const p of pixels) {
    if (p.del) continue;
    const o = {};
    for (const k in p) {
      const v = p[k];
      // Resting liquid has a drop of zero. Leave it out to keep saves small.
      if (v !== undefined && !TRANSIENT.has(k) && (v || k !== "drop")) o[k] = v;
    }
    saved.push(o);
  }
  return { W, H, tick, border: settings.border, p: saved };
}
const isColor = c => Array.isArray(c) && c.length === 3 && c.every(Number.isFinite);
// Check a save from outside the game before it replaces the current drawing.
function isSave(s) {
  return Number.isInteger(s?.W) && Number.isInteger(s.H) && s.W > 0 && s.H > 0 &&
    s.W <= 2000 && s.H <= 2000 && s.W * s.H <= 1e6 && Array.isArray(s.p);
}
function deserialize(s) {
  // New saves include the rim itself, including any gaps cut through it.
  const mode = ["solid", "void", "loop", "loopx", "destroyable"].includes(s.border) ? s.border : "solid";
  const previous = settings.border;
  settings.border = mode;
  initGrid(s.W, s.H, false);
  tick = Number.isInteger(s.tick) ? s.tick : 0;
  for (const o of s.p) {
    if (!o || !Object.hasOwn(elements, o.element) || !Number.isInteger(o.x) || !Number.isInteger(o.y) ||
        !inBounds(o.x, o.y) || grid[o.x + o.y * W]) continue;
    const p = Object.assign({ start: tick - 1 }, o);
    // Repair damaged pixels, which would otherwise stop the renderer.
    if (!isColor(p.c)) p.c = pickColor(E(p));
    if (!Number.isFinite(p.temp)) p.temp = E(p).temp ?? settings.airTemp;
    if (p.con && !isColor(p.con.c)) delete p.con;
    for (const k of ["stored", "clone", "orig"]) if (p[k] && !Object.hasOwn(elements, p[k])) delete p[k];
    // Older saves did not mark a snake's tail, so each piece became a new head.
    if (p.element === "snake" && p.g === 0) p.tail ??= 8;
    if (p.element === "border") {
      // Unpainted borders in older saves used the placeholder gray.
      if (p.borderSpeed === undefined && !p.painted && p.c.every(channel => channel === 85)) p.c = pickColor(elements.border);
      if (![0, .5, 1, 2, 3, 4].includes(p.borderSpeed)) p.borderSpeed = 1;
    }
    if (p.burning) p.burnStart ??= tick;
    grid[p.x + p.y * W] = p;
    pixels.push(p);
    if (p._r !== undefined && typeof relations !== "undefined") { if (!relations.has(p._r)) relations.set(p._r, new Set()); relations.get(p._r).add(p); nextRelation = Math.max(nextRelation, p._r + 1); }
  }
  if (!s.border) setBorderMode(previous);
}

// ---------- element finalization ----------
const MOVING_BEHAVIORS = new Set(["POWDER", "STURDY", "SUPPORT", "LIQUID", "GAS", "ANTIPOWDER", "ANTILIQUID", "FLY", "CRAWL", "SWIM"]);
function finalizeElements() {
  // viscosity in elements.js is a 0..1 "stickiness"; convert to the original's units
  for (const e of Object.values(elements)) if (e.viscosity !== undefined && e.viscosity < 1) e.viscosity = Math.pow(1 / (1 - e.viscosity), 4);
  // physical properties matched to the original game
  if (typeof MATCHED_PROPS !== "undefined") {
    const known = v => v === null || v === "explosion" || elements[v];
    for (const [name, props] of Object.entries(MATCHED_PROPS)) {
      const e = elements[name];
      if (!e) continue;
      for (const [k, v] of Object.entries(props)) {
        if (Array.isArray(v)) { const ok = v.filter(known); if (ok.length) e[k] = ok.length === 1 ? ok[0] : ok; }
        else if (["stateHigh", "stateLow", "burnInto", "breakInto"].includes(k)) { if (known(v)) e[k] = v; }
        else e[k] = v;
      }
    }
  }
  if (typeof MAX_SIZES !== "undefined") for (const [n, m] of Object.entries(MAX_SIZES)) if (elements[n]) elements[n].maxSize = m;
  if (typeof PLACE_COOLDOWNS !== "undefined") for (const n of PLACE_COOLDOWNS) if (elements[n]) elements[n].cooldown = 8;
  if (typeof EXPLOSION_RADII !== "undefined") for (const [n, r] of Object.entries(EXPLOSION_RADII)) if (elements[n]) elements[n].explosionRadius = r;
  // auto-create molten forms
  for (const name of Object.keys(elements)) {
    const e = elements[name];
    if (e.tempHigh !== undefined && e.stateHigh === undefined && (e.state === "solid" || !e.state) && !e.tool) e.stateHigh = "molten_" + name;
    const sh = e.stateHigh;
    if (typeof sh === "string" && sh.startsWith("molten_") && !elements[sh]) {
      // molten_iron is based on iron even when rust is what points at it
      const srcName = elements[sh.slice(7)] ? sh.slice(7) : name;
      const src = elements[srcName];
      const melt = src.tempHigh ?? e.tempHigh;
      const base = parseColor(Array.isArray(src.color) ? src.color[0] : src.color);
      def(sh, {
        color: [toHex(mix(base, [255, 110, 0], 0.6)), toHex(mix(base, [255, 170, 40], 0.6)), toHex(mix(base, [255, 70, 0], 0.65))],
        behavior: "LIQUID", state: "liquid", category: "states", hidden: true, viscosity: 10000,
        density: (src.density ?? 2000) * 0.9, temp: melt, tempLow: melt - 100, stateLow: srcName,
        conduct: src.conduct, glow: true, desc: "Molten " + pretty(srcName) + ".",
      });
    }
  }
  for (const name of Object.keys(elements)) {
    const e = elements[name];
    e.category ??= "states";
    if (!e.state) e.state = e.behavior === "LIQUID" || e.behavior === "ANTILIQUID" ? "liquid" : e.behavior === "GAS" ? "gas" : "solid";
    e.density ??= e.state === "gas" ? 1.2 : e.state === "liquid" ? 1000 : 1500;
    e.color ??= "#ff00ff";
    e._colors = [].concat(e.color).map(parseColor);
    e.movable ??= MOVING_BEHAVIORS.has(e.behavior) && !e.immovable;
    if (e.behavior === "LIQUID") {
      // Thin liquids share a pour speed. Syrups and pastes spread more slowly
      // but still move often enough to see their edges leveling out.
      const viscosity = e.viscosity || 1;
      e.flowRate = clamp(Math.pow(12 / viscosity, 0.3), 0.12, 1);
    }
  }
}

function checkElementRefs() {
  const bad = [];
  const ok = v => v === null || v === undefined || v === "explosion" || elements[v];
  for (const [n, e] of Object.entries(elements)) {
    for (const k of ["stateHigh", "stateLow", "burnInto", "breakInto", "fireElement"]) {
      for (const v of [].concat(e[k])) if (!ok(v)) bad.push(`${n}.${k} -> ${v}`);
    }
    if (e.reactions) for (const [o, r] of Object.entries(e.reactions)) {
      if (!elements[o]) bad.push(`${n}.reactions.${o}`);
      for (const k of ["elem1", "elem2"]) for (const v of [].concat(r[k])) if (!ok(v)) bad.push(`${n}.reactions.${o}.${k} -> ${v}`);
    }
  }
  return bad;
}

const pretty = n => n.split("_").map(s => s[0].toUpperCase() + s.slice(1)).join(" ");
const tempStr = t => settings.units === "F" ? Math.round(t * 9 / 5 + 32) + "°F" : settings.units === "K" ? Math.round(t + 273.15) + "K" : Math.round(t) + "°C";
